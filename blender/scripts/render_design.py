"""Headless: build a Lucitela design in Blender and render it with Cycles.

  blender -b -P blender/scripts/render_design.py -- DESIGN.json OUT.png [--samples 128] [--size 960x640] [--blend OUT.blend]

Also works with the `bpy` Python module:  python blender/scripts/render_design.py DESIGN.json OUT.png
"""

import argparse
import json
import os
import sys

HERE = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, os.path.dirname(HERE))  # blender/ -> import lucitela_blender

import bpy  # noqa: E402

import lucitela_blender  # noqa: E402


def main(argv):
    ap = argparse.ArgumentParser()
    ap.add_argument("design")
    ap.add_argument("out")
    ap.add_argument("--samples", type=int, default=128)
    ap.add_argument("--size", default="960x640")
    ap.add_argument("--blend", default=None)
    ap.add_argument("--exact", action="store_true", help="disable the fast-shadow approximation")
    a = ap.parse_args(argv)

    bpy.ops.wm.read_factory_settings(use_empty=True)
    lucitela_blender.register()
    from lucitela_blender import addon, schema

    with open(a.design, encoding="utf-8") as fh:
        design, warnings = schema.normalize(json.load(fh))
    for w in warnings:
        print("lucitela:", w)
    addon.create_lamp(bpy.context, design, fast_shadows=not a.exact, samples=a.samples)
    sc = bpy.context.scene
    sc.render.resolution_x, sc.render.resolution_y = (int(v) for v in a.size.split("x"))
    sc.render.resolution_percentage = 100
    sc.render.filepath = os.path.abspath(a.out)
    sc.render.image_settings.file_format = "PNG"
    sc.cycles.device = "CPU"
    if a.blend:
        bpy.ops.wm.save_as_mainfile(filepath=os.path.abspath(a.blend))
    bpy.ops.render.render(write_still=True)
    print("lucitela: wrote", a.out)


if __name__ == "__main__":
    argv = sys.argv[sys.argv.index("--") + 1:] if "--" in sys.argv else sys.argv[1:]
    main(argv)
