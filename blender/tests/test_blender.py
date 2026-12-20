"""Tests that run inside Blender (or with the `bpy` module).

  blender -b --python-exit-code 1 -P blender/tests/test_blender.py
  python -m unittest blender/tests/test_blender.py     # with `pip install bpy`
"""

import json
import math
import os
import sys
import tempfile
import unittest

HERE = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, os.path.dirname(HERE))

try:
    import bpy
except ImportError:  # pragma: no cover
    bpy = None

SAMPLES = os.path.join(os.path.dirname(HERE), "samples")


def _fresh():
    bpy.ops.wm.read_factory_settings(use_empty=True)
    import lucitela_blender

    try:
        lucitela_blender.register()
    except ValueError:  # already registered in this process
        pass


def _render_center_pixel(scene, size=8):
    scene.render.resolution_x = scene.render.resolution_y = size
    scene.render.resolution_percentage = 100
    scene.render.image_settings.file_format = "OPEN_EXR"
    scene.view_settings.view_transform = "Standard"
    scene.view_settings.exposure = 0.0
    fd, path = tempfile.mkstemp(suffix=".exr")
    os.close(fd)
    scene.render.filepath = path
    bpy.ops.render.render(write_still=True)
    img = bpy.data.images.load(path)
    px = list(img.pixels)
    c = (size // 2 * size + size // 2) * 4
    bpy.data.images.remove(img)
    os.remove(path)
    return px[c:c + 3]


def _black_world(scene):
    w = bpy.data.worlds.new("black")
    w.use_nodes = True
    w.node_tree.nodes["Background"].inputs["Color"].default_value = (0, 0, 0, 1)
    scene.world = w


def _ortho_camera(scene, z, scale=0.01):
    cam = bpy.data.objects.new("cam", bpy.data.cameras.new("cam"))
    cam.data.type = "ORTHO"
    cam.data.ortho_scale = scale
    cam.location = (0, 0, z)
    scene.collection.objects.link(cam)
    scene.camera = cam


def _plane(name, z, size, mat):
    me = bpy.data.meshes.new(name)
    s = size / 2
    me.from_pydata([(-s, -s, z), (s, -s, z), (s, s, z), (-s, s, z)], [], [(0, 1, 2, 3)])
    me.materials.append(mat)
    ob = bpy.data.objects.new(name, me)
    bpy.context.scene.collection.objects.link(ob)
    return ob


@unittest.skipIf(bpy is None, "needs Blender / bpy")
class Physics(unittest.TestCase):
    def setUp(self):
        _fresh()

    def test_bulb_lumens_give_correct_illuminance(self):
        """800 lm isotropic bulb 1 m above a white Lambertian floor: L = (lm/4pi)/1m^2/pi cd/m2."""
        from lucitela_blender import build, materials, photometry, schema

        sc = bpy.context.scene
        sc.render.engine = "CYCLES"
        sc.cycles.samples = 64
        sc.cycles.use_denoising = False
        sc.cycles.max_bounces = 0
        _black_world(sc)
        white = materials.wall_material("white", "#ffffff")
        white.node_tree.nodes["Principled BSDF"].inputs["Roughness"].default_value = 1.0
        white.node_tree.nodes["Principled BSDF"].inputs["Specular IOR Level"].default_value = 0.0
        _plane("floor", 0.0, 4.0, white)
        design = schema.default_design()
        design["form"]["mountHeight"] = 1.0 - design["light"]["height"] * design["form"]["height"]
        design["light"]["bulbRadius"] = 0.002
        design["light"]["bulbs"][0].update(lumens=800.0, kelvin=6504.0)
        col = bpy.data.collections.new("t")
        sc.collection.children.link(col)
        (bulb,) = build._add_bulbs(design, col, None, "t")
        self.assertAlmostEqual(bulb.location.z, 1.0)
        # luminance of the light's colour times power is the flux
        r, g, b = bulb.data.color
        lum = 0.2126 * r + 0.7152 * g + 0.0722 * b
        self.assertAlmostEqual(photometry.blender_watts_to_lumens(bulb.data.energy * lum), 800.0, places=2)
        _ortho_camera(sc, 0.5)
        px = _render_center_pixel(sc)
        measured = 0.2126 * px[0] + 0.7152 * px[1] + 0.0722 * px[2]
        expected = photometry.luminance_to_radiance(800.0 / (4 * math.pi) / 1.0 / math.pi)
        self.assertAlmostEqual(measured / expected, 1.0, delta=0.03)

    def test_cycles_volume_absorption_model(self):
        """Cycles Volume Absorption has sigma_a = density * (1 - color); materials.py relies on it."""
        from lucitela_blender import materials

        sc = bpy.context.scene
        sc.render.engine = "CYCLES"
        sc.cycles.samples = 4
        sc.cycles.use_denoising = False
        _black_world(sc)
        _plane("emitter", -1.0, 10.0, materials.emission_material("e", (1, 1, 1), 1.0))
        me = bpy.data.meshes.new("slab")
        import bmesh

        bm = bmesh.new()
        bmesh.ops.create_cube(bm, size=1.0)
        bmesh.ops.scale(bm, vec=(10, 10, 1), verts=bm.verts)
        bm.to_mesh(me)
        mat = bpy.data.materials.new("v")
        mat.use_nodes = True
        nt = mat.node_tree
        nt.nodes.clear()
        tr = nt.nodes.new("ShaderNodeBsdfTransparent")
        va = nt.nodes.new("ShaderNodeVolumeAbsorption")
        va.inputs["Color"].default_value = (0.25, 0.25, 0.25, 1)
        va.inputs["Density"].default_value = 2.0
        out = nt.nodes.new("ShaderNodeOutputMaterial")
        nt.links.new(tr.outputs[0], out.inputs["Surface"])
        nt.links.new(va.outputs[0], out.inputs["Volume"])
        me.materials.append(mat)
        sc.collection.objects.link(bpy.data.objects.new("slab", me))
        _ortho_camera(sc, 3.0)
        px = _render_center_pixel(sc)
        self.assertAlmostEqual(px[1], math.exp(-2.0 * 0.75 * 1.0), places=4)


@unittest.skipIf(bpy is None, "needs Blender / bpy")
class RoundTrip(unittest.TestCase):
    def setUp(self):
        _fresh()

    def _load(self, name):
        from lucitela_blender import schema

        with open(os.path.join(SAMPLES, name)) as fh:
            return schema.normalize(json.load(fh))[0]

    def test_json_round_trip_through_properties(self):
        from lucitela_blender import addon

        for name in ("linen-drum.json", "black-gold-stars.json", "flat-state-example.json"):
            design = self._load(name)
            root = addon.create_lamp(bpy.context, design, room=False)
            back = addon.design_from_props(root.lucitela_design)
            self.assertEqual(json.loads(json.dumps(back)), json.loads(json.dumps(design)), name)

    def test_edit_rebuilds_lamp(self):
        from lucitela_blender import addon

        root = addon.create_lamp(bpy.context, self._load("linen-drum.json"), room=False)
        root.lucitela_design.light.count = 4
        bulbs = [o for o in root.children if o.get("lucitela_role") == "bulb"]
        self.assertEqual(len(bulbs), 4)
        root.lucitela_design.form.facets = 6
        shade = next(o for o in root.children if o.get("lucitela_role") == "shade")
        self.assertTrue(any(e.use_edge_sharp for e in shade.data.edges))

    def test_lining_on_inner_surface(self):
        from lucitela_blender import addon

        root = addon.create_lamp(bpy.context, self._load("black-gold-stars.json"), room=False)
        shade = next(o for o in root.children if o.get("lucitela_role") == "shade")
        self.assertTrue(shade.material_slots[1].material.name.endswith("lining"))
        dg = bpy.context.evaluated_depsgraph_get()
        me = shade.evaluated_get(dg).to_mesh()
        # faces using the lining must lie inside the faces using the shell
        r = {0: [], 1: []}
        for p in me.polygons:
            c = p.center
            r[p.material_index].append(math.hypot(c.x, c.y) / max(1e-6, (c.z / 0.32)))
        outer = [p for p in me.polygons if p.material_index == 0 and abs(p.normal.z) < 0.9]
        inner = [p for p in me.polygons if p.material_index == 1]
        self.assertTrue(inner)
        avg = lambda ps: sum(math.hypot(p.center.x, p.center.y) for p in ps) / len(ps)  # noqa: E731
        self.assertLess(avg(inner), avg(outer))
        shade.evaluated_get(dg).to_mesh_clear()

    def test_gltf_round_trip_restores_design(self):
        from lucitela_blender import addon

        design = self._load("black-gold-stars.json")
        root = addon.create_lamp(bpy.context, design, room=False)
        with tempfile.TemporaryDirectory() as tmp:
            path = os.path.join(tmp, "lamp.glb")
            addon.export_gltf(bpy.context, root, path)
            self.assertGreater(os.path.getsize(path), 1000)
            # The design is in the root node's extras.
            with open(path, "rb") as fh:
                blob = fh.read()
            n = int.from_bytes(blob[12:16], "little")
            gltf = json.loads(blob[20:20 + n])
            extras = [nd["extras"]["lucitela"] for nd in gltf["nodes"] if "lucitela" in nd.get("extras", {})]
            self.assertEqual(len(extras), 1)
            self.assertFalse(any("lucitela_design" in nd.get("extras", {}) for nd in gltf["nodes"]))
            self.assertEqual(extras[0]["format"], "lucitela.design")
            self.assertEqual(len(gltf["extensions"]["KHR_lights_punctual"]["lights"]), 3)

            _fresh()
            res = bpy.ops.import_scene.lucitela_gltf(filepath=path, room=False)
            self.assertEqual(res, {"FINISHED"})
            roots = [o for o in bpy.data.objects if o.get("lucitela_root")]
            self.assertEqual(len(roots), 1)
            back = addon.design_from_props(roots[0].lucitela_design)
            self.assertEqual(json.loads(json.dumps(back)), json.loads(json.dumps(design)))

    def test_operators_json(self):
        with tempfile.TemporaryDirectory() as tmp:
            out = os.path.join(tmp, "out.json")
            self.assertEqual(bpy.ops.import_scene.lucitela_json(filepath=os.path.join(SAMPLES, "linen-drum.json")),
                             {"FINISHED"})
            self.assertEqual(bpy.ops.export_scene.lucitela_json(filepath=out), {"FINISHED"})
            with open(out) as fh:
                self.assertEqual(json.load(fh), json.loads(json.dumps(self._load("linen-drum.json"))))


if __name__ == "__main__":
    argv = [sys.argv[0]] + (sys.argv[sys.argv.index("--") + 1:] if "--" in sys.argv else [])
    unittest.main(argv=argv)
