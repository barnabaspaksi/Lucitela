"""Parametric shade profile (pure Python, no bpy).

The shade is a surface of revolution r(t, theta), z(t) = t * height, with
t in [0, 1] from the bottom rim to the top rim. The wall thickness is added
inwards in Blender with a Solidify modifier, so the result is a real closed
shell, as in Lucitela's path traced mode.

ASSUMPTION: src/shade.js was not available. The profile maths below follows the
README's parameter list; the exact curves Lucitela uses for `curve`, `bulge`,
`pleats` and `facets` must be checked against shade.js and aligned here.
"""

from __future__ import annotations

import math

# Parameter sets for the README's profile presets (form group only).
PRESETS: dict[str, dict] = {
    "drum": dict(height=0.30, topRadius=0.19, bottomRadius=0.19, curve=0.0, bulge=0.0, pleats=0, pleatDepth=0.0, facets=0),
    "empire": dict(height=0.30, topRadius=0.11, bottomRadius=0.21, curve=0.0, bulge=0.0, pleats=0, pleatDepth=0.0, facets=0),
    "bell": dict(height=0.30, topRadius=0.10, bottomRadius=0.22, curve=0.7, bulge=0.0, pleats=0, pleatDepth=0.0, facets=0),
    "globe": dict(height=0.34, topRadius=0.06, bottomRadius=0.08, curve=0.0, bulge=0.30, pleats=0, pleatDepth=0.0, facets=0),
    "tulip": dict(height=0.30, topRadius=0.20, bottomRadius=0.10, curve=-0.6, bulge=0.05, pleats=0, pleatDepth=0.0, facets=0),
    "pleated": dict(height=0.30, topRadius=0.12, bottomRadius=0.20, curve=0.0, bulge=0.0, pleats=40, pleatDepth=0.06, facets=0),
    "hexagon": dict(height=0.30, topRadius=0.13, bottomRadius=0.19, curve=0.0, bulge=0.0, pleats=0, pleatDepth=0.0, facets=6),
}


def profile_mix(t: float, curve: float) -> float:
    """0..1 blend from bottom to top radius. curve>0 flares at the bottom (bell), <0 at the top (tulip)."""
    if curve >= 0:
        return 1.0 - (1.0 - t) ** (1.0 + 3.0 * curve)
    return t ** (1.0 - 3.0 * curve)


def radius_at(form: dict, t: float, theta: float) -> float:
    rb, rt, h = form["bottomRadius"], form["topRadius"], form["height"]
    r = rb + (rt - rb) * profile_mix(t, form["curve"])
    # Bulge: semicircular bump, amplitude a fraction of the height.
    r += form["bulge"] * h * math.sqrt(max(0.0, 1.0 - (2.0 * t - 1.0) ** 2))
    n = int(form["facets"])
    if n >= 3:
        # Regular polygon with its corners on the circle of radius r.
        sector = 2.0 * math.pi / n
        a = (theta % sector) - sector / 2.0
        r *= math.cos(math.pi / n) / math.cos(a)
    p = int(form["pleats"])
    if p > 0 and form["pleatDepth"] > 0:
        # Triangle wave: crest (0) on the outer fold, valley (1) on the inner fold.
        x = (theta * p / (2.0 * math.pi)) % 1.0
        tri = 1.0 - abs(2.0 * x - 1.0)
        r *= 1.0 - form["pleatDepth"] * tri
    return max(r, 1e-4)


def segment_counts(form: dict) -> tuple[int, int, list[int]]:
    """Angular and vertical segment counts and the angular indices of sharp creases."""
    base = 160
    n, p = int(form["facets"]), int(form["pleats"]) if form["pleatDepth"] > 0 else 0
    if p > 0:
        per = max(2, math.ceil(base / p / 2) * 2)  # even, so a valley lands on a vertex
        segs = p * per
        sharp = [i for i in range(segs) if i % (per // 2) == 0]
    elif n >= 3:
        per = max(1, math.ceil(base / n))
        segs = n * per
        sharp = [i for i in range(segs) if i % per == 0]
    else:
        segs, sharp = base, []
    rings = 48 if (form["bulge"] or form["curve"]) else 12
    return segs, rings, sharp


def build_grid(form: dict):
    """Vertices, quad faces and per-face-corner UVs of the open shade surface.

    UVs: u = theta / 2pi (seam at +X), v = t = z / height. The material
    reconstructs the same (u, v) from object coordinates, so perforations line
    up on the outer surface, inner surface and inside the wall volume.
    """
    segs, rings, sharp = segment_counts(form)
    h = form["height"]
    verts = []
    for j in range(rings + 1):
        t = j / rings
        for i in range(segs):
            th = 2.0 * math.pi * i / segs
            r = radius_at(form, t, th)
            verts.append((r * math.cos(th), r * math.sin(th), t * h))
    faces, uvs = [], []
    for j in range(rings):
        for i in range(segs):
            i2 = (i + 1) % segs
            a, b = j * segs + i, j * segs + i2
            c, d = (j + 1) * segs + i2, (j + 1) * segs + i
            faces.append((a, b, c, d))  # counter-clockwise seen from outside
            u0, u1 = i / segs, (i + 1) / segs
            v0, v1 = j / rings, (j + 1) / rings
            uvs.append(((u0, v0), (u1, v0), (u1, v1), (u0, v1)))
    sharp_edges = [(j * segs + i, (j + 1) * segs + i) for i in sharp for j in range(rings)]
    return verts, faces, uvs, sharp_edges


def mean_radius(form: dict) -> float:
    samples = [radius_at(form, t / 8, 0.0) for t in range(9)]
    return sum(samples) / len(samples)


def slant_length(form: dict) -> float:
    n, L = 32, 0.0
    prev = (radius_at(form, 0, 0), 0.0)
    for k in range(1, n + 1):
        t = k / n
        cur = (radius_at(form, t, 0), t * form["height"])
        L += math.dist(prev, cur)
        prev = cur
    return L
