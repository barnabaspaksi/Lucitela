"""Regenerate docs/interchange/lucitela-design.schema.json from lucitela_blender/schema.py."""

import json
import os
import sys

HERE = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, os.path.dirname(HERE))

from lucitela_blender import schema  # noqa: E402

out = os.path.join(os.path.dirname(os.path.dirname(HERE)), "docs", "interchange", "lucitela-design.schema.json")
with open(out, "w", encoding="utf-8") as fh:
    json.dump(schema.json_schema(), fh, indent=2)
    fh.write("\n")
print("wrote", out)
