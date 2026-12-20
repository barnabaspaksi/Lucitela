"""Colour temperature and photometric unit conversions (pure Python).

Kelvin to colour follows the same recipe the Lucitela README describes for
``src/kelvin.js``: Planck's law integrated against the CIE 1931 2-degree
colour-matching functions, converted to linear sRGB (Rec.709 primaries, D65)
and normalised to unit luminance, so changing kelvin never changes brightness.

ASSUMPTION: kelvin.js was not available. The CMFs here use the analytic
multi-lobe fit of Wyman, Sloan and Shirley (2013), which matches the tabulated
CIE 1931 data to well under 1% in chromaticity. If kelvin.js uses tables the
two may differ in the third decimal.

Lumens to Blender watts uses the convention of Blender's own glTF add-on
(``PBR_WATTS_TO_LUMENS = 683``): a point light of P watts in Blender emits
P * 683 lumens. This keeps a lamp exported to glTF from Blender and imported
back through KHR_lights_punctual (candela) consistent.
"""

from __future__ import annotations

import math

LUMENS_PER_WATT = 683.0  # Blender glTF add-on convention

_H = 6.62607015e-34
_C = 2.99792458e8
_KB = 1.380649e-23

_XYZ_TO_SRGB = (
    (3.2404542, -1.5371385, -0.4985314),
    (-0.9692660, 1.8760108, 0.0415560),
    (0.0556434, -0.2040259, 1.0572252),
)


def _g(x: float, mu: float, s1: float, s2: float) -> float:
    t = (x - mu) / (s1 if x < mu else s2)
    return math.exp(-0.5 * t * t)


def cie1931(lam_nm: float) -> tuple[float, float, float]:
    """CIE 1931 2-degree CMFs, Wyman-Sloan-Shirley multi-lobe fit."""
    x = (1.056 * _g(lam_nm, 599.8, 37.9, 31.0) + 0.362 * _g(lam_nm, 442.0, 16.0, 26.7)
         - 0.065 * _g(lam_nm, 501.1, 20.4, 26.2))
    y = 0.821 * _g(lam_nm, 568.8, 46.9, 40.5) + 0.286 * _g(lam_nm, 530.9, 16.3, 31.1)
    z = 1.217 * _g(lam_nm, 437.0, 11.8, 36.0) + 0.681 * _g(lam_nm, 459.0, 26.0, 13.8)
    return x, y, z


def planck(lam_nm: float, kelvin: float) -> float:
    lam = lam_nm * 1e-9
    return (2 * _H * _C**2) / (lam**5 * (math.exp(_H * _C / (lam * _KB * kelvin)) - 1.0))


def kelvin_to_xyz(kelvin: float) -> tuple[float, float, float]:
    X = Y = Z = 0.0
    for lam in range(380, 781, 5):
        p = planck(lam, kelvin)
        x, y, z = cie1931(lam)
        X += p * x
        Y += p * y
        Z += p * z
    return X / Y, 1.0, Z / Y


def kelvin_to_linear_rgb(kelvin: float) -> tuple[float, float, float]:
    """Linear sRGB colour of a blackbody, normalised to luminance Y = 1.

    Out-of-gamut negative channels (below ~1500 K) are clipped and the result
    renormalised, so luminance stays exactly 1.
    """
    kelvin = max(500.0, float(kelvin))
    X, Y, Z = kelvin_to_xyz(kelvin)
    rgb = [max(0.0, m[0] * X + m[1] * Y + m[2] * Z) for m in _XYZ_TO_SRGB]
    lum = 0.2126 * rgb[0] + 0.7152 * rgb[1] + 0.0722 * rgb[2]
    return tuple(c / lum for c in rgb)  # type: ignore[return-value]


def lumens_to_candela(lumens: float) -> float:
    """Isotropic source: cd = lm / 4pi (as in the Lucitela README)."""
    return lumens / (4.0 * math.pi)


def lumens_to_blender_watts(lumens: float) -> float:
    """Power of a Blender point light emitting ``lumens``.

    With the light's colour normalised to unit luminance, P [W] * 683 = flux [lm].
    """
    return lumens / LUMENS_PER_WATT


def blender_watts_to_lumens(watts: float) -> float:
    return watts * LUMENS_PER_WATT


def luminance_to_area_watts(nits: float, area_m2: float) -> float:
    """Power of a one-sided Lambertian Blender area light with luminance ``nits`` (cd/m2).

    A Lambertian emitter of radiance L over area A emits pi * A * L.
    """
    return math.pi * area_m2 * nits / LUMENS_PER_WATT


def luminance_to_radiance(nits: float) -> float:
    """Luminance (cd/m2) to Blender radiance (emission strength), 683 lm/W convention."""
    return nits / LUMENS_PER_WATT


def exposure_to_stops(linear: float) -> float:
    """Lucitela exposure (three.js toneMappingExposure) to Blender view exposure in stops.

    three.js with physical light units renders luminance in cd/m2 straight into
    the frame buffer. In Blender, with the 683 lm/W convention above, a surface
    of 1 cd/m2 has a scene-linear value of 1/683. So the same picture needs
    log2(683) = 9.42 extra stops on top of Lucitela's exposure multiplier.
    """
    return math.log2(max(1e-6, linear) * LUMENS_PER_WATT)
