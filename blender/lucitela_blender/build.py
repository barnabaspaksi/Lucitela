"""Build a Lucitela lamp (and optionally its room) in the current Blender scene."""

from __future__ import annotations

import json
import math

import bmesh
import bpy
from mathutils import Vector

from . import geometry, materials, photometry
from .schema import active_bulbs, hex_to_linear

ROOT_TAG = "lucitela_root"
ROOM_TAG = "lucitela_room"


# --------------------------------------------------------------------------- small utils

def _collection(name: str, parent=None) -> bpy.types.Collection:
    col = bpy.data.collections.get(name)
    if col is None:
        col = bpy.data.collections.new(name)
        (parent or bpy.context.scene.collection).children.link(col)
    return col


def _link(obj, col, parent=None):
    col.objects.link(obj)
    if parent is not None:
        obj.parent = parent
    return obj


def _remove_object_tree(obj):
    for child in list(obj.children):
        _remove_object_tree(child)
    data = obj.data
    bpy.data.objects.remove(obj, do_unlink=True)
    if data is not None and data.users == 0:
        if isinstance(data, bpy.types.Mesh):
            bpy.data.meshes.remove(data)
        elif isinstance(data, bpy.types.Light):
            bpy.data.lights.remove(data)
        elif isinstance(data, bpy.types.Camera):
            bpy.data.cameras.remove(data)


def _cylinder(name, radius, depth, segments=32, location=(0, 0, 0)):
    me = bpy.data.meshes.new(name)
    bm = bmesh.new()
    bmesh.ops.create_cone(bm, cap_ends=True, segments=segments, radius1=radius, radius2=radius, depth=depth)
    bmesh.ops.translate(bm, verts=bm.verts, vec=Vector(location))
    for f in bm.faces:
        f.smooth = True
    bm.to_mesh(me)
    bm.free()
    return me


def _orient(obj, target):
    direction = Vector(target) - obj.location
    obj.rotation_euler = direction.to_track_quat("-Z", "Y").to_euler()


# --------------------------------------------------------------------------- shade

def shade_mesh(design: dict, name: str) -> bpy.types.Mesh:
    verts, faces, uvs, sharp_edges = geometry.build_grid(design["form"])
    me = bpy.data.meshes.new(name)
    me.from_pydata(verts, [], faces)
    uv_layer = me.uv_layers.new(name="UVMap")
    for poly, quad in zip(me.polygons, uvs):
        for li, uv in zip(poly.loop_indices, quad):
            uv_layer.data[li].uv = uv
    me.shade_smooth() if hasattr(me, "shade_smooth") else [setattr(p, "use_smooth", True) for p in me.polygons]
    if sharp_edges:
        key = {tuple(sorted(e)): True for e in sharp_edges}
        for e in me.edges:
            if tuple(sorted(e.vertices)) in key:
                e.use_edge_sharp = True
    me.validate()
    return me


def _add_shade(design, col, root, prefix, fast_shadows):
    form = design["form"]
    shell, lining = materials.build_shade_materials(design, prefix, fast_shadows)
    me = shade_mesh(design, f"{prefix} shade")
    me.materials.append(shell)
    me.materials.append(lining or shell)
    obj = _link(bpy.data.objects.new(f"{prefix} shade", me), col, root)
    obj.location = (0, 0, form["mountHeight"])
    mod = obj.modifiers.new("Wall thickness", "SOLIDIFY")
    mod.thickness = form["thickness"]
    mod.offset = -1.0  # grow inwards: the designed profile is the outer surface
    mod.use_rim = True
    mod.use_even_offset = True
    mod.use_quality_normals = True
    mod.material_offset = 1  # inner surface -> slot 1 (lining, or the shell again)
    mod.material_offset_rim = 0
    obj["lucitela_role"] = "shade"
    return obj


# --------------------------------------------------------------------------- bulbs and stand

def bulb_positions(design: dict) -> list[tuple[float, float, float]]:
    """Bulb centres in lamp space (metres). Ring in XY, height from the floor."""
    L, form = design["light"], design["form"]
    n = L["count"]
    base_z = form["mountHeight"] + L["height"] * form["height"]
    out = []
    for k in range(n):
        a = 2 * math.pi * k / n
        dz = 0.0
        if n > 1 and L["stagger"]:
            dz = L["stagger"] / 2 * (1 if k % 2 else -1)
        r = L["ringRadius"] if n > 1 else 0.0
        out.append((r * math.cos(a), r * math.sin(a), base_z + dz))
    return out


def _add_bulbs(design, col, root, prefix):
    lights = []
    for b, pos in zip(active_bulbs(design), bulb_positions(design)):
        rgb = photometry.kelvin_to_linear_rgb(b["kelvin"])
        peak = max(rgb)
        ld = bpy.data.lights.new(f"{prefix} bulb {b['index'] + 1}", "POINT")
        # Unit-luminance colour scaled into 0..1 for Blender's colour picker; the
        # peak goes into the power, so luminous flux is exactly b['lumens'].
        ld.color = tuple(c / peak for c in rgb)
        ld.energy = photometry.lumens_to_blender_watts(b["lumens"]) * peak
        ld.shadow_soft_size = design["light"]["bulbRadius"]
        if hasattr(ld, "use_soft_falloff"):
            ld.use_soft_falloff = False  # physically correct inverse-square near the bulb
        ld["lucitela_lumens"] = b["lumens"]
        ld["lucitela_kelvin"] = b["kelvin"]
        ob = _link(bpy.data.objects.new(ld.name, ld), col, root)
        ob.location = pos
        ob.hide_render = ob.hide_viewport = not b["on"]
        ob["lucitela_role"] = "bulb"
        ob["lucitela_bulb_index"] = b["index"]
        lights.append(ob)
    return lights


def _add_stand(design, col, root, prefix):
    form = design["form"]
    metal = materials.metal_material(f"{prefix} stand", (0.04, 0.035, 0.03), 0.3)
    socket_z = min(b[2] for b in bulb_positions(design)) - 0.035
    objs = []
    base = _cylinder(f"{prefix} base", 0.15, 0.022, 64, (0, 0, 0.011))
    pole = _cylinder(f"{prefix} pole", 0.009, socket_z, 24, (0, 0, socket_z / 2))
    sock = _cylinder(f"{prefix} socket", 0.018, 0.05, 24, (0, 0, socket_z + 0.01))
    for me in (base, pole, sock):
        me.materials.append(metal)
        objs.append(_link(bpy.data.objects.new(me.name, me), col, root))
    # Three-arm spider to the top rim.
    top_z = form["mountHeight"] + form["height"] - 0.004
    r_top = geometry.radius_at(form, 1.0, 0.0) - form["thickness"] * 1.5
    for k in range(3):
        a = 2 * math.pi * k / 3 + math.pi / 2
        me = _cylinder(f"{prefix} spider {k + 1}", 0.0018, max(0.01, r_top), 8)
        me.materials.append(metal)
        ob = _link(bpy.data.objects.new(me.name, me), col, root)
        ob.location = (r_top / 2 * math.cos(a), r_top / 2 * math.sin(a), top_z)
        ob.rotation_euler = (0.0, math.pi / 2, a)
        objs.append(ob)
    harp = _cylinder(f"{prefix} harp", 0.003, top_z - socket_z, 8, (0, 0, (top_z + socket_z) / 2))
    harp.materials.append(metal)
    objs.append(_link(bpy.data.objects.new(harp.name, harp), col, root))
    for o in objs:
        o["lucitela_role"] = "stand"
    return objs


# --------------------------------------------------------------------------- lamp

def build_lamp(design: dict, root: bpy.types.Object | None = None, *, fast_shadows: bool = True,
               with_stand: bool = True) -> bpy.types.Object:
    """Create (or rebuild in place) a lamp from a canonical design dict."""
    name = design.get("name") or "Lucitela lamp"
    if root is None:
        col = _collection(f"Lucitela · {name}")
        root = bpy.data.objects.new(f"Lucitela · {name}", None)
        root.empty_display_type = "PLAIN_AXES"
        root.empty_display_size = 0.2
        col.objects.link(root)
    else:
        col = root.users_collection[0]
        for child in list(root.children):
            _remove_object_tree(child)
    prefix = root.name
    root[ROOT_TAG] = True
    # The design travels with the object: glTF export with extras writes it as node extras.
    try:
        root["lucitela"] = design
    except (TypeError, ValueError, OverflowError):  # e.g. nulls in preserved extras
        root["lucitela"] = json.dumps(design, separators=(",", ":"))

    _add_shade(design, col, root, prefix, fast_shadows)
    _add_bulbs(design, col, root, prefix)
    if with_stand:
        _add_stand(design, col, root, prefix)
    return root


def find_lamp_root(obj):
    while obj is not None:
        if obj.get(ROOT_TAG):
            return obj
        obj = obj.parent
    return None


# --------------------------------------------------------------------------- room, camera, render

ROOM = dict(width=5.0, depth=5.0, height=2.7, back=1.4)  # metres; lamp at the origin


def build_room(design: dict) -> bpy.types.Collection:
    """The standard room: wood floor, painted walls and ceiling, a dusk window.

    ASSUMPTION: room.js was not available. Room size, window size and window
    position are guesses that give a similar composition to the README's
    description, not a copy of Lucitela's room.
    """
    r = design["room"]
    col = bpy.data.collections.get("Lucitela · room")
    if col is not None:
        for o in list(col.objects):
            _remove_object_tree(o)
    else:
        col = _collection("Lucitela · room")
    W, D, H, back = ROOM["width"], ROOM["depth"], ROOM["height"], ROOM["back"]
    y0, y1 = back - D, back

    def quad(name, pts, mat):
        me = bpy.data.meshes.new(name)
        me.from_pydata(pts, [], [(0, 1, 2, 3)])
        me.materials.append(mat)
        ob = bpy.data.objects.new(name, me)
        ob[ROOM_TAG] = True
        col.objects.link(ob)
        return ob

    wood = materials.wood_material("Lucitela · floor", r["floorTone"])
    wall = materials.wall_material("Lucitela · wall", r["wallColor"])
    ceil = materials.wall_material("Lucitela · ceiling", "#eeeae4")
    x0, x1 = -W / 2, W / 2
    # normals face into the room
    quad("Floor", [(x0, y0, 0), (x1, y0, 0), (x1, y1, 0), (x0, y1, 0)], wood)
    quad("Ceiling", [(x0, y0, H), (x0, y1, H), (x1, y1, H), (x1, y0, H)], ceil)
    quad("Back wall", [(x0, y1, 0), (x1, y1, 0), (x1, y1, H), (x0, y1, H)], wall)
    quad("Front wall", [(x0, y0, 0), (x0, y0, H), (x1, y0, H), (x1, y0, 0)], wall)
    quad("Left wall", [(x0, y0, 0), (x0, y1, 0), (x0, y1, H), (x0, y0, H)], wall)
    quad("Right wall", [(x1, y0, 0), (x1, y0, H), (x1, y1, H), (x1, y1, 0)], wall)

    if r["window"] and r["windowLuminance"] > 0:
        ww, wh = 1.1, 1.4
        # A mesh emitter rather than an area light: it is visible to the camera as
        # the bright window opening and Cycles still samples it as a light.
        rgb = photometry.kelvin_to_linear_rgb(r["windowKelvin"])
        pane = materials.emission_material("Lucitela · dusk window", rgb, photometry.luminance_to_radiance(r["windowLuminance"]))
        cy, cz = -0.6, 1.0 + wh / 2
        ob = quad("Dusk window", [(x0 + 0.004, cy - ww / 2, cz - wh / 2), (x0 + 0.004, cy + ww / 2, cz - wh / 2),
                                  (x0 + 0.004, cy + ww / 2, cz + wh / 2), (x0 + 0.004, cy - ww / 2, cz + wh / 2)], pane)
        frame = materials.metal_material("Lucitela · window frame", (0.9, 0.9, 0.88), 0.5)
        fm = bpy.data.meshes.new("Window frame")
        bm = bmesh.new()
        t, d = 0.05, 0.03
        for (cy, cz, sy, sz) in ((0, wh / 2 + t / 2, ww + 2 * t, t), (0, -wh / 2 - t / 2, ww + 2 * t, t),
                                 (ww / 2 + t / 2, 0, t, wh), (-ww / 2 - t / 2, 0, t, wh), (0, 0, 0.03, wh)):
            res = bmesh.ops.create_cube(bm, size=1.0)
            bmesh.ops.scale(bm, vec=(d, sy, sz), verts=res["verts"])
            bmesh.ops.translate(bm, vec=(x0 + d / 2, -0.6 + cy, 1.0 + wh / 2 + cz), verts=res["verts"])
        bm.to_mesh(fm)
        bm.free()
        fm.materials.append(frame)
        fo = bpy.data.objects.new("Window frame", fm)
        fo[ROOM_TAG] = True
        col.objects.link(fo)
    return col


def add_camera(design: dict, name="Lucitela · camera"):
    form = design["form"]
    cam = bpy.data.objects.get(name)
    if cam is None:
        cam = bpy.data.objects.new(name, bpy.data.cameras.new(name))
        _collection("Lucitela · room").objects.link(cam)
    cam.data.lens = 28
    cam.data.sensor_width = 36
    target_z = form["mountHeight"] * 0.72 + form["height"] * 0.5
    cam.location = (1.55, -2.85, 1.3)  # three-quarter view that shows the lamp, back wall and dusk window
    _orient(cam, (-0.45, 0.15, target_z))
    bpy.context.scene.camera = cam
    return cam


def configure_render(design: dict, scene=None, *, samples=256, fast_shadows=True):
    scene = scene or bpy.context.scene
    scene.render.engine = "CYCLES"
    scene.unit_settings.system = "METRIC"
    scene.unit_settings.scale_length = 1.0
    c = scene.cycles
    c.samples = samples
    c.use_denoising = True
    c.max_bounces = 16
    c.diffuse_bounces = 6
    c.glossy_bounces = 8
    c.transmission_bounces = 16
    c.volume_bounces = 2
    c.transparent_max_bounces = 32
    c.caustics_reflective = True
    c.caustics_refractive = not fast_shadows
    c.blur_glossy = 1.0
    c.sample_clamp_indirect = 20.0
    vs = scene.view_settings
    try:
        vs.view_transform = "AgX"
        vs.look = "None"
    except TypeError:  # very old Blender without AgX
        vs.view_transform = "Filmic"
    vs.exposure = photometry.exposure_to_stops(design["render"]["exposure"])
    if scene.world is None:
        scene.world = bpy.data.worlds.new("Lucitela · world")
    w = scene.world
    if not getattr(w, "use_nodes", True):
        w.use_nodes = True
    bg = w.node_tree.nodes.get("Background")
    if bg:
        bg.inputs["Color"].default_value = (0, 0, 0, 1)
    scene["lucitela_fast_shadows"] = fast_shadows


def build_scene(design: dict, *, room=True, camera=True, fast_shadows=True, samples=256):
    root = build_lamp(design, fast_shadows=fast_shadows)
    if room and design["room"]["enabled"]:
        build_room(design)
        if camera:
            add_camera(design)
    configure_render(design, samples=samples, fast_shadows=fast_shadows)
    return root
