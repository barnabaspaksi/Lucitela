"""Perforation alpha mask (numpy, no bpy).

Mirrors Lucitela's "alpha-cut perforations": a mask in shade UV space where
1 is solid wall and 0 is a hole. Hole shapes are drawn in metric space (cell
width = mean circumference / columns, cell height = slant height / rows), so
a dot stays round on a shade that is wider than it is tall.

ASSUMPTION: the exact shapes and the spiral offset in shade.js are unknown;
these are reasonable readings of the README's pattern names.
"""

from __future__ import annotations

import math

import numpy as np

from . import geometry


def mask(design: dict, width: int = 2048, height: int = 1024, supersample: int = 2) -> np.ndarray:
    """Return a (height, width) float32 array in [0, 1], row 0 = v = 0 (bottom rim)."""
    perf, form = design["perforation"], design["form"]
    if perf["pattern"] == "none":
        return np.ones((height, width), np.float32)

    W, H = width * supersample, height * supersample
    u = (np.arange(W, dtype=np.float32) + 0.5) / W
    v = (np.arange(H, dtype=np.float32) + 0.5) / H
    U, V = np.meshgrid(u, v)

    cols, rows = int(perf["columns"]), int(perf["rows"])
    mb, mt = perf["marginBottom"], perf["marginTop"]
    band = max(1e-3, 1.0 - mb - mt)
    wm = 2 * math.pi * geometry.mean_radius(form) / cols
    hm = geometry.slant_length(form) * band / rows

    vb = (V - mb) / band * rows  # row coordinate
    inside_band = (vb >= 0) & (vb < rows)
    row = np.floor(vb)
    cx = U * cols
    if perf["pattern"] == "spiral":
        cx = cx + row * 0.25
    elif perf["stagger"]:
        cx = cx + (row % 2) * 0.5
    px = (cx - np.floor(cx) - 0.5) * wm
    py = (vb - row - 0.5) * hm
    s = perf["holeSize"] * min(wm, hm) * 0.5  # half size in metres

    pat = perf["pattern"]
    if pat in ("dots", "spiral"):
        hole = px * px + py * py < s * s
    elif pat == "diamonds":
        hole = np.abs(px) / max(1e-6, perf["holeSize"] * wm * 0.5) + np.abs(py) / max(1e-6, perf["holeSize"] * hm * 0.5) < 1.0
    elif pat == "stars":
        r = np.hypot(px, py)
        phi = np.arctan2(px, py)  # tip pointing up
        f = np.abs(((phi * 5 / (2 * math.pi)) % 1.0) * 2 - 1)  # 1 at tips, 0 between
        hole = r < s * (0.42 + 0.58 * f**1.6)
    elif pat == "slots":
        hw = 0.22 * perf["holeSize"] * wm
        hh = max(hw, 0.5 * perf["holeSize"] * hm)
        dy = np.maximum(np.abs(py) - (hh - hw), 0)
        hole = px * px + dy * dy < hw * hw
    else:
        hole = np.zeros_like(U, bool)

    solid = ~(hole & inside_band)
    m = solid.astype(np.float32)
    if supersample > 1:
        m = m.reshape(height, supersample, width, supersample).mean(axis=(1, 3))
    return m


def open_area_fraction(m: np.ndarray) -> float:
    return float(1.0 - m.mean())
