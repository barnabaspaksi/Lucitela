"""Cycles materials for the shade, lining, stand and room."""

from __future__ import annotations

import math

import bpy

from . import geometry, perforation
from .schema import hex_to_linear


# --------------------------------------------------------------------------- helpers

def _new_material(name: str) -> bpy.types.Material:
    mat = bpy.data.materials.get(name) or bpy.data.materials.new(name)
    if not getattr(mat, "use_nodes", True):  # Blender < 5 needs this; 5.x always uses nodes
        mat.use_nodes = True
    mat.node_tree.nodes.clear()
    return mat


class _Graph:
    """Tiny helper to keep node-building code readable."""

    def __init__(self, mat):
        self.nt = mat.node_tree
        self.x = 0

    def node(self, kind, loc=None, **inputs):
        n = self.nt.nodes.new(kind)
        if loc:
            n.location = loc
        for k, v in inputs.items():
            self.set(n, k, v)
        return n

    def set(self, node, name, value):
        sock = node.inputs.get(name) if isinstance(name, str) else node.inputs[name]
        if sock is None:  # input missing in this Blender version
            return
        if isinstance(value, bpy.types.NodeSocket):
            self.nt.links.new(value, sock)
        else:
            if isinstance(value, (tuple, list)) and len(value) == 3 and len(sock.default_value) == 4:
                value = (*value, 1.0)
            sock.default_value = value

    def math(self, op, a, b=0.0, loc=None, clamp=False):
        n = self.node("ShaderNodeMath", loc)
        n.operation = op
        n.use_clamp = clamp
        self.set(n, 0, a)
        self.set(n, 1, b)
        return n.outputs[0]

    def mix_shader(self, fac, a, b, loc=None):
        n = self.node("ShaderNodeMixShader", loc)
        self.set(n, 0, fac)
        self.nt.links.new(a, n.inputs[1])
        self.nt.links.new(b, n.inputs[2])
        return n.outputs[0]

    def output(self, surface=None, volume=None, loc=(1400, 0)):
        o = self.node("ShaderNodeOutputMaterial", loc)
        if surface is not None:
            self.nt.links.new(surface, o.inputs["Surface"])
        if volume is not None:
            self.nt.links.new(volume, o.inputs["Volume"])
        return o


def _shade_uv(g: _Graph, form: dict):
    """(u, v) of the shade reconstructed from object coordinates.

    Works on both shell surfaces and inside the wall volume, where mesh UVs
    are not available: u = atan2(y, x) / 2pi (wrapped to 0..1), v = z / height.
    """
    tc = g.node("ShaderNodeTexCoord", (-1600, 0))
    sep = g.node("ShaderNodeSeparateXYZ", (-1400, 0))
    g.nt.links.new(tc.outputs["Object"], sep.inputs[0])
    ang = g.math("ARCTAN2", sep.outputs["Y"], sep.outputs["X"], (-1200, 100))
    u = g.math("FRACT", g.math("ADD", g.math("DIVIDE", ang, 2 * math.pi, (-1050, 100)), 1.0, (-900, 100)), 0.0, (-750, 100))
    v = g.math("DIVIDE", sep.outputs["Z"], form["height"], (-1200, -100))
    comb = g.node("ShaderNodeCombineXYZ", (-600, 0))
    g.set(comb, "X", u)
    g.set(comb, "Y", v)
    return u, v, comb.outputs[0]


def _perforation_image(design: dict, name: str):
    """Pack the perforation mask into the .blend as an 8-bit PNG image."""
    if design["perforation"]["pattern"] == "none":
        return None
    m = perforation.mask(design)
    h, w = m.shape
    img = bpy.data.images.get(name)
    if img is None or tuple(img.size) != (w, h):
        if img is not None:
            bpy.data.images.remove(img)
        img = bpy.data.images.new(name, w, h, alpha=False, float_buffer=False)
    # Set the colour space first: changing it later regenerates the buffer.
    img.colorspace_settings.name = "Non-Color"
    import numpy as np

    rgba = np.empty((h, w, 4), np.float32)
    rgba[..., 0] = rgba[..., 1] = rgba[..., 2] = m
    rgba[..., 3] = 1.0
    img.pixels.foreach_set(rgba.ravel())
    img.update()
    img.pack()  # keep the mask inside the .blend
    return img


def _mask_socket(g: _Graph, img, uv_vec, loc):
    if img is None:
        return 1.0
    tex = g.node("ShaderNodeTexImage", loc)
    tex.image = img
    tex.extension = "REPEAT"
    tex.interpolation = "Linear"
    g.nt.links.new(uv_vec, tex.inputs["Vector"])
    return tex.outputs["Color"]


def _weave_normal(g: _Graph, design: dict, u, v):
    mat, form = design["material"], design["form"]
    if not mat["weave"]:
        return None
    td = mat["threadDensity"] * 100.0  # threads per metre
    nu = max(1, round(2 * math.pi * geometry.mean_radius(form) * td))
    nv = max(1, round(geometry.slant_length(form) * td))
    x = g.math("MULTIPLY", u, float(nu), (-450, -400))
    y = g.math("MULTIPLY", v, float(nv), (-450, -550))
    checker = g.math("MODULO", g.math("ADD", g.math("FLOOR", x, 0, (-300, -400)), g.math("FLOOR", y, 0, (-300, -550)), (-150, -450)), 2.0, (0, -450))
    warp = g.math("SINE", g.math("MULTIPLY", g.math("FRACT", x, 0, (-150, -300)), math.pi, (0, -300)), 0, (150, -300))
    weft = g.math("SINE", g.math("MULTIPLY", g.math("FRACT", y, 0, (-150, -650)), math.pi, (0, -650)), 0, (150, -650))
    # height = warp where checker == 0, weft where checker == 1 (plain weave over/under)
    hgt = g.math("ADD", g.math("MULTIPLY", warp, g.math("SUBTRACT", 1.0, checker, (150, -500)), (300, -350)),
                 g.math("MULTIPLY", weft, checker, (300, -600)), (450, -450))
    bump = g.node("ShaderNodeBump", (600, -450), Strength=0.35, Distance=0.00025)
    g.set(bump, "Height", hgt)
    return bump.outputs["Normal"]


# --------------------------------------------------------------------------- shade

def build_shade_materials(design: dict, prefix: str, fast_shadows: bool = True):
    """Return (shell_material, lining_material) for the shade.

    The shell is a rough dielectric with Beer-Lambert absorption in the wall
    volume. Perforations are cut with the alpha mask in both the surfaces and
    the volume, so holes are fully clear.

    fast_shadows: shadow rays pass through translucent walls with the wall's
    transmittance instead of being blocked by refraction. This is exactly the
    approximation Lucitela's path tracer makes ("Direct-light shadow rays pass
    through translucent walls without scattering") and makes a bulb inside a
    closed shade converge in seconds. Refractive caustics are then disabled in
    the render settings to avoid counting that light twice.
    """
    m, form = design["material"], design["form"]
    img = _perforation_image(design, f"{prefix} perforation")

    shell = _new_material(f"{prefix} shell")
    g = _Graph(shell)
    u, v, uv = _shade_uv(g, form)
    mask = _mask_socket(g, img, uv, (-400, 300))
    normal = _weave_normal(g, design, u, v)

    color = hex_to_linear(m["color"])
    metal = m["metalness"]
    trans = m["translucency"] * (1.0 - metal)

    opaque = g.node("ShaderNodeBsdfPrincipled", (400, 300), **{
        "Base Color": color, "Metallic": metal, "Roughness": m["roughness"], "IOR": m["ior"]})
    dielectric = g.node("ShaderNodeBsdfPrincipled", (400, -100), **{
        "Base Color": (1.0, 1.0, 1.0), "Metallic": 0.0, "Roughness": m["roughness"], "IOR": m["ior"],
        "Transmission Weight": 1.0})
    if normal is not None:
        g.set(opaque, "Normal", normal)
        g.set(dielectric, "Normal", normal)
    surf = g.mix_shader(trans, opaque.outputs[0], dielectric.outputs[0], (750, 100))

    if fast_shadows:
        per_interface = math.sqrt(max(0.0, trans))  # two interfaces per wall crossing
        lp = g.node("ShaderNodeLightPath", (600, 500))
        tr = g.node("ShaderNodeBsdfTransparent", (750, 400), Color=(per_interface,) * 3)
        surf = g.mix_shader(lp.outputs["Is Shadow Ray"], surf, tr.outputs[0], (950, 200))

    clear = g.node("ShaderNodeBsdfTransparent", (950, 400), Color=(1.0, 1.0, 1.0))
    surf = g.mix_shader(mask, clear.outputs[0], surf, (1150, 200))

    # Beer-Lambert: transmittance over attenuation distance d equals `color`.
    # sigma_a = -ln(color) / d, with d = thickness / density.
    # Cycles Volume Absorption uses sigma_a = density * (1 - color) (verified
    # numerically in tests/test_blender.py), so encode sigma_a that way.
    volume = None
    if m["density"] > 0 and trans > 0:
        d = form["thickness"] / max(m["density"], 1e-4)
        sigma = [-math.log(min(max(c, 1e-4), 1.0)) / d for c in color]
        smax = max(sigma)
        if smax > 0:
            vcol = tuple(1.0 - s / smax for s in sigma)
            va = g.node("ShaderNodeVolumeAbsorption", (1150, -200), Color=vcol)
            g.set(va, "Density", g.math("MULTIPLY", mask, smax, (950, -250)) if img else smax)
            volume = va.outputs[0]
    g.output(surf, volume)

    lining = None
    if design["lining"]["enabled"]:
        L = design["lining"]
        lining = _new_material(f"{prefix} lining")
        g = _Graph(lining)
        _, _, uv = _shade_uv(g, form)
        mask = _mask_socket(g, img, uv, (-400, 300))
        p = g.node("ShaderNodeBsdfPrincipled", (400, 0), **{
            "Base Color": hex_to_linear(L["color"]), "Metallic": L["metalness"], "Roughness": L["roughness"]})
        clear = g.node("ShaderNodeBsdfTransparent", (700, 200))
        g.output(g.mix_shader(mask, clear.outputs[0], p.outputs[0], (900, 0)))

    for mat in (shell, lining):
        if mat is not None:
            mat["lucitela_role"] = "shell" if mat is shell else "lining"
    return shell, lining


# --------------------------------------------------------------------------- stand and room

def metal_material(name: str, color=(0.05, 0.05, 0.05), roughness=0.35):
    mat = _new_material(name)
    g = _Graph(mat)
    p = g.node("ShaderNodeBsdfPrincipled", (0, 0), **{"Base Color": color, "Metallic": 1.0, "Roughness": roughness})
    g.output(p.outputs[0], loc=(300, 0))
    return mat


def emission_material(name: str, rgb, radiance: float):
    """Emitter whose rendered value is ``radiance * rgb`` (Cycles: strength 1 = radiance 1)."""
    mat = _new_material(name)
    g = _Graph(mat)
    e = g.node("ShaderNodeEmission", (0, 0), Color=tuple(rgb), Strength=radiance)
    g.output(e.outputs[0], loc=(300, 0))
    return mat


def wall_material(name: str, hex_color: str):
    mat = _new_material(name)
    g = _Graph(mat)
    p = g.node("ShaderNodeBsdfPrincipled", (0, 0), **{"Base Color": hex_to_linear(hex_color), "Roughness": 0.9})
    g.output(p.outputs[0], loc=(300, 0))
    return mat


def wood_material(name: str, hex_color: str):
    """Procedural wood planks around the base tone."""
    mat = _new_material(name)
    g = _Graph(mat)
    base = hex_to_linear(hex_color)
    tc = g.node("ShaderNodeTexCoord", (-1000, 0))
    mapping = g.node("ShaderNodeMapping", (-800, 0))
    g.nt.links.new(tc.outputs["Object"], mapping.inputs["Vector"])
    g.set(mapping, "Scale", (1.0, 6.0, 1.0))
    # plank-to-plank tone variation
    brick = g.node("ShaderNodeTexBrick", (-550, 200), Scale=1.0)
    brick.offset = 0.5
    g.set(brick, "Mortar Size", 0.004)
    g.set(brick, "Brick Width", 1.6)
    g.set(brick, "Row Height", 0.18)
    g.set(brick, "Color1", tuple(c * 0.8 for c in base))
    g.set(brick, "Color2", tuple(min(1.0, c * 1.15) for c in base))
    g.set(brick, "Mortar", tuple(c * 0.35 for c in base))
    g.nt.links.new(tc.outputs["Object"], brick.inputs["Vector"])
    # grain
    wave = g.node("ShaderNodeTexWave", (-550, -200), Scale=6.0, Distortion=6.0, Detail=3.0)
    wave.wave_type = "BANDS"
    wave.bands_direction = "Y"
    g.nt.links.new(mapping.outputs[0], wave.inputs["Vector"])
    mix = g.node("ShaderNodeMix", (-200, 0))
    mix.data_type = "RGBA"
    mix.blend_type = "MULTIPLY"
    g.set(mix, "Factor", 0.35)
    g.nt.links.new(brick.outputs["Color"], mix.inputs[6])
    g.nt.links.new(wave.outputs["Color"], mix.inputs[7])
    p = g.node("ShaderNodeBsdfPrincipled", (100, 0), **{"Roughness": 0.45, "Coat Weight": 0.3, "Coat Roughness": 0.25})
    g.nt.links.new(mix.outputs[2], p.inputs["Base Color"])
    g.output(p.outputs[0], loc=(400, 0))
    return mat
