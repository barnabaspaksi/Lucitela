"""Tests that need no Blender:  python -m unittest discover -s blender/tests"""

import json
import math
import os
import sys
import unittest

HERE = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, os.path.dirname(HERE))

from lucitela_blender import geometry, photometry, schema  # noqa: E402

SAMPLES = os.path.join(os.path.dirname(HERE), "samples")


class Schema(unittest.TestCase):
    def test_default_is_canonical_and_stable(self):
        d = schema.default_design()
        d2, warnings = schema.normalize(d)
        self.assertEqual(d, d2)
        self.assertEqual(warnings, [])

    def test_samples_read_without_warnings(self):
        for name in ("linen-drum.json", "black-gold-stars.json"):
            with open(os.path.join(SAMPLES, name)) as fh:
                _, warnings = schema.normalize(json.load(fh))
            self.assertEqual(warnings, [], name)

    def test_flat_state_and_aliases(self):
        with open(os.path.join(SAMPLES, "flat-state-example.json")) as fh:
            d, warnings = schema.normalize(json.load(fh))
        self.assertEqual(d["form"]["preset"], "pleated")
        self.assertEqual(d["form"]["pleats"], 40)
        self.assertEqual(d["material"]["color"], "#f4efe6")
        self.assertEqual(d["lining"]["color"], schema.FIELDS_BY_KEY[("lining", "color")].default)  # bare "color" is the shade's
        self.assertEqual(d["light"]["bulbs"][0]["kelvin"], 2900)
        self.assertIn("_comment", d["extras"]["unmapped"])

    def test_snake_case_rgb_lists_and_clamping(self):
        d, warnings = schema.normalize({
            "form": {"top_radius": 0.1, "mount_height": 9},
            "material": {"color": [1, 0.5, 0]},
            "lights": [{"temperature": 3000, "lm": 500}, {"on": False}],
        })
        self.assertEqual(d["form"]["topRadius"], 0.1)
        self.assertEqual(d["form"]["mountHeight"], 2.5)
        self.assertTrue(any("clamped" in w for w in warnings))
        self.assertEqual(d["material"]["color"], "#ff8000")
        self.assertEqual(d["light"]["count"], 2)
        self.assertEqual(d["light"]["bulbs"][0], {"on": True, "kelvin": 3000.0, "lumens": 500.0})
        self.assertFalse(d["light"]["bulbs"][1]["on"])

    def test_unknown_keys_survive(self):
        d, _ = schema.normalize({"form": {"height": 0.2, "futureKnob": 3}, "camera": {"fov": 40}})
        self.assertEqual(d["extras"]["unmapped"], {"camera": {"fov": 40}, "form": {"futureKnob": 3}})
        d2, _ = schema.normalize(d)
        self.assertEqual(d2["extras"], d["extras"])

    def test_gltf_extras_envelope(self):
        d, _ = schema.normalize({"lucitela": {"format": "lucitela.design", "version": 1, "form": {"height": 0.4}}})
        self.assertEqual(d["form"]["height"], 0.4)

    def test_published_json_schema_is_current(self):
        path = os.path.join(os.path.dirname(os.path.dirname(HERE)), "docs", "interchange", "lucitela-design.schema.json")
        with open(path) as fh:
            self.assertEqual(json.load(fh), schema.json_schema(),
                             "regenerate with: python blender/scripts/write_json_schema.py")


class Photometry(unittest.TestCase):
    def test_kelvin_has_unit_luminance(self):
        for k in (1500, 2700, 4000, 6500, 10000):
            r, g, b = photometry.kelvin_to_linear_rgb(k)
            self.assertAlmostEqual(0.2126 * r + 0.7152 * g + 0.0722 * b, 1.0, places=9)

    def test_planckian_locus(self):
        # CIE 1931 chromaticity of a 6504 K blackbody is (0.3135, 0.3237).
        X, Y, Z = photometry.kelvin_to_xyz(6504)
        s = X + Y + Z
        self.assertAlmostEqual(X / s, 0.3135, delta=0.002)
        self.assertAlmostEqual(Y / s, 0.3237, delta=0.002)

    def test_warm_is_red_cool_is_blue(self):
        warm, cool = photometry.kelvin_to_linear_rgb(2700), photometry.kelvin_to_linear_rgb(9000)
        self.assertGreater(warm[0], warm[2])
        self.assertGreater(cool[2], cool[0])

    def test_units(self):
        self.assertAlmostEqual(photometry.lumens_to_candela(4 * math.pi), 1.0)
        self.assertAlmostEqual(photometry.lumens_to_blender_watts(683), 1.0)
        self.assertAlmostEqual(photometry.blender_watts_to_lumens(photometry.lumens_to_blender_watts(800)), 800)


class Geometry(unittest.TestCase):
    def test_presets_are_valid_forms(self):
        for name, p in geometry.PRESETS.items():
            d, warnings = schema.normalize({"form": dict(p, preset=name)})
            self.assertEqual(warnings, [], name)
            verts, faces, uvs, _ = geometry.build_grid(d["form"])
            self.assertEqual(len(faces), len(uvs))
            self.assertTrue(all(len(f) == 4 for f in faces))

    def test_hexagon_corners_on_circle(self):
        f = schema.default_design()["form"]
        f.update(facets=6, topRadius=0.2, bottomRadius=0.2)
        self.assertAlmostEqual(geometry.radius_at(f, 0.5, 0.0), 0.2)
        self.assertAlmostEqual(geometry.radius_at(f, 0.5, math.pi / 6), 0.2 * math.cos(math.pi / 6))

    def test_profile_end_radii(self):
        f = schema.default_design()["form"]
        f.update(curve=0.7, bulge=0.2)
        self.assertAlmostEqual(geometry.radius_at(f, 0.0, 0.0), f["bottomRadius"])
        self.assertAlmostEqual(geometry.radius_at(f, 1.0, 0.0), f["topRadius"])


class Perforation(unittest.TestCase):
    def test_masks(self):
        try:
            from lucitela_blender import perforation
        except ImportError:
            self.skipTest("numpy not installed")
        d = schema.default_design()
        self.assertEqual(perforation.mask(d, 256, 128).min(), 1.0)
        for pat in ("dots", "diamonds", "stars", "slots", "spiral"):
            d["perforation"]["pattern"] = pat
            m = perforation.mask(d, 512, 256)
            frac = perforation.open_area_fraction(m)
            self.assertTrue(0.005 < frac < 0.6, (pat, frac))
            # solid margins stay solid
            self.assertEqual(m[:10].min(), 1.0, pat)
            self.assertEqual(m[-10:].min(), 1.0, pat)


if __name__ == "__main__":
    unittest.main()
