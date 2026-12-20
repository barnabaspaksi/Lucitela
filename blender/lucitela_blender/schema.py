"""Lucitela design interchange schema (``lucitela.design`` v1).

This module is pure Python (no ``bpy``) so it can be unit tested and reused by
other tools. It is the single source of truth for:

* the canonical design JSON layout (groups, keys, defaults, ranges, units),
* reading designs written with other key spellings (camelCase, snake_case,
  a flat lil-gui style state object, or known aliases),
* writing the canonical JSON back,
* the JSON Schema published in ``docs/interchange``.

ASSUMPTION: the Lucitela web app source was not available when this was
written. Group and key names are derived from the README. When the app's
``state`` object is published, reconcile it by editing ``FIELDS`` and
``GROUP_ALIASES`` below; nothing else in the add-on hard-codes key names.
"""

from __future__ import annotations

import copy
import re
from dataclasses import dataclass, field
from typing import Any

FORMAT = "lucitela.design"
VERSION = 1
MAX_BULBS = 6

FORM_PRESETS = ("drum", "empire", "bell", "globe", "tulip", "pleated", "hexagon", "custom")
PERFORATION_PATTERNS = ("none", "dots", "diamonds", "stars", "slots", "spiral")


@dataclass(frozen=True)
class Field:
    group: str
    key: str
    kind: str  # float | int | bool | color | enum
    default: Any
    min: float | None = None
    max: float | None = None
    unit: str = ""
    doc: str = ""
    aliases: tuple[str, ...] = ()
    items: tuple[str, ...] = ()  # enum values


F = Field
FIELDS: tuple[Field, ...] = (
    # --- form -------------------------------------------------------------
    F("form", "preset", "enum", "drum", items=FORM_PRESETS, doc="Profile preset the form started from.", aliases=("profile", "shape")),
    F("form", "height", "float", 0.30, 0.05, 1.5, "m", "Shade height.", ("shadeHeight",)),
    F("form", "topRadius", "float", 0.14, 0.0, 1.0, "m", "Radius of the top opening.", ("radiusTop", "rTop")),
    F("form", "bottomRadius", "float", 0.19, 0.0, 1.0, "m", "Radius of the bottom opening.", ("radiusBottom", "rBottom")),
    F("form", "curve", "float", 0.0, -1.0, 1.0, "", "Profile curvature: 0 straight, >0 flares at the bottom, <0 flares at the top.", ("profileCurve",)),
    F("form", "bulge", "float", 0.0, -0.5, 1.0, "", "Outward bulge at mid height (semicircular profile), as a fraction of the shade height.", ()),
    F("form", "pleats", "int", 0, 0, 96, "", "Number of pleats around the shade (0 = none).", ("pleatCount",)),
    F("form", "pleatDepth", "float", 0.0, 0.0, 0.3, "", "Pleat depth as a fraction of the local radius.", ()),
    F("form", "facets", "int", 0, 0, 24, "", "Number of flat facets (0 = round, 6 = hexagon).", ("sides",)),
    F("form", "thickness", "float", 0.0015, 0.0002, 0.02, "m", "Wall thickness of the closed shell.", ("wallThickness",)),
    F("form", "mountHeight", "float", 1.25, 0.2, 2.5, "m", "Height of the shade's bottom rim above the floor.", ("mount",)),
    # --- material ---------------------------------------------------------
    F("material", "color", "color", "#efe3cc", doc="Shade colour (sRGB hex). Also the absorption colour of the wall volume.", aliases=("colour", "shadeColor")),
    F("material", "translucency", "float", 0.75, 0.0, 1.0, "", "Fraction of light that is transmitted rather than reflected (dielectric transmission weight).", ("transmission",)),
    F("material", "density", "float", 0.5, 0.0, 1.0, "", "Absorption density. 1 means light crossing one wall thickness head-on is tinted to exactly `color`.", ("absorption",)),
    F("material", "roughness", "float", 0.85, 0.0, 1.0, "", "Microfacet roughness (reflection and transmission).", ()),
    F("material", "metalness", "float", 0.0, 0.0, 1.0, "", "Metalness / reflectivity.", ("metallic", "reflectivity")),
    F("material", "ior", "float", 1.5, 1.0, 2.5, "", "Index of refraction.", ()),
    F("material", "weave", "bool", True, doc="Woven fabric normal detail on/off.", aliases=("fabric", "texture")),
    F("material", "threadDensity", "float", 18.0, 1.0, 80.0, "threads/cm", "Thread count of the weave.", ("threads",)),
    # --- lining -----------------------------------------------------------
    F("lining", "enabled", "bool", False, doc="Opaque inner lining on/off.", aliases=("lining", "useLining")),
    F("lining", "color", "color", "#c9a24a", doc="Lining colour (sRGB hex).", aliases=("liningColor",)),
    F("lining", "metalness", "float", 1.0, 0.0, 1.0, "", "Lining metalness.", ("liningMetalness",)),
    F("lining", "roughness", "float", 0.3, 0.0, 1.0, "", "Lining roughness.", ("liningRoughness",)),
    # --- perforation ------------------------------------------------------
    F("perforation", "pattern", "enum", "none", items=PERFORATION_PATTERNS, doc="Cut-out pattern.", aliases=("perforation", "holes")),
    F("perforation", "columns", "int", 24, 1, 128, "", "Holes around the shade.", ("cols",)),
    F("perforation", "rows", "int", 6, 1, 64, "", "Rows of holes.", ()),
    F("perforation", "holeSize", "float", 0.45, 0.02, 0.95, "", "Hole size as a fraction of its cell.", ("size",)),
    F("perforation", "stagger", "bool", True, doc="Offset every other row by half a cell.", aliases=()),
    F("perforation", "marginTop", "float", 0.12, 0.0, 0.45, "", "Solid band at the top, fraction of height.", ()),
    F("perforation", "marginBottom", "float", 0.12, 0.0, 0.45, "", "Solid band at the bottom, fraction of height.", ()),
    # --- light sources (shared) --------------------------------------------
    F("light", "count", "int", 1, 1, MAX_BULBS, "", "Number of bulbs.", ("bulbCount", "bulbs")),
    F("light", "ringRadius", "float", 0.0, 0.0, 0.5, "m", "Radius of the ring the bulbs sit on.", ()),
    F("light", "height", "float", 0.45, 0.0, 1.0, "", "Bulb height inside the shade, fraction of shade height from the bottom rim.", ("heightInShade", "bulbHeight")),
    F("light", "stagger", "float", 0.0, 0.0, 0.3, "m", "Vertical offset between alternate bulbs.", ("verticalStagger",)),
    F("light", "bulbRadius", "float", 0.03, 0.002, 0.1, "m", "Physical bulb radius; controls shadow softness.", ()),
    # --- room ---------------------------------------------------------------
    F("room", "enabled", "bool", True, doc="Build the standard room around the lamp."),
    F("room", "wallColor", "color", "#d9d1c4", doc="Wall colour (sRGB hex).", aliases=("wall",)),
    F("room", "floorTone", "color", "#8a5a3b", doc="Wood floor base tone (sRGB hex).", aliases=("floor", "floorColor")),
    F("room", "window", "bool", True, doc="Dusk window on/off.", aliases=("windowEnabled",)),
    F("room", "windowKelvin", "float", 11000.0, 1500.0, 20000.0, "K", "Colour temperature of the dusk window.", ("windowTemperature", "windowK")),
    F("room", "windowLuminance", "float", 8.0, 0.0, 5000.0, "cd/m2", "Luminance of the window opening.", ("windowNits",)),
    # --- render -------------------------------------------------------------
    F("render", "exposure", "float", 1.0, 0.01, 16.0, "x", "Linear exposure multiplier applied before AgX (three.js toneMappingExposure).", ("toneMappingExposure",)),
)
del F

BULB_FIELDS: tuple[Field, ...] = (
    Field("bulb", "on", "bool", True, doc="Bulb switched on.", aliases=("enabled",)),
    Field("bulb", "kelvin", "float", 2700.0, 1000.0, 12000.0, "K", "Colour temperature.", ("temperature", "k", "cct")),
    Field("bulb", "lumens", "float", 800.0, 0.0, 10000.0, "lm", "Luminous flux.", ("lm", "flux")),
)

GROUPS = ("form", "material", "lining", "perforation", "light", "room", "render")
GROUP_ALIASES = {
    "form": ("form", "shape", "profile", "geometry"),
    "material": ("material", "mat", "shadeMaterial"),
    "lining": ("lining",),
    "perforation": ("perforation", "perforations", "holes"),
    "light": ("light", "lights", "lighting", "bulbs"),
    "room": ("room", "environment"),
    "render": ("render", "view"),
}


def camel_to_snake(name: str) -> str:
    return re.sub(r"(?<!^)(?=[A-Z])", "_", name).lower()


def _norm_key(name: str) -> str:
    """Comparison key: case, '_' and '-' insensitive."""
    return re.sub(r"[_\-\s]", "", str(name)).lower()


def default_design() -> dict:
    d: dict = {"format": FORMAT, "version": VERSION, "name": "Untitled lamp"}
    for g in GROUPS:
        d[g] = {}
    for f in FIELDS:
        d[f.group][f.key] = f.default
    d["light"]["bulbs"] = [default_bulb() for _ in range(MAX_BULBS)]
    return d


def default_bulb() -> dict:
    return {f.key: f.default for f in BULB_FIELDS}


def _coerce(f: Field, value: Any, warnings: list[str]) -> Any:
    try:
        if f.kind == "float":
            v = float(value)
        elif f.kind == "int":
            v = int(round(float(value)))
        elif f.kind == "bool":
            if isinstance(value, str):
                v = value.strip().lower() in ("1", "true", "yes", "on")
            else:
                v = bool(value)
            return v
        elif f.kind == "color":
            return color_to_hex(value)
        elif f.kind == "enum":
            v = str(value).lower()
            if v not in f.items:
                warnings.append(f"{f.group}.{f.key}: unknown value {value!r}, using {f.default!r}")
                return f.default
            return v
        else:  # pragma: no cover
            return value
    except (TypeError, ValueError):
        warnings.append(f"{f.group}.{f.key}: cannot read {value!r}, using default")
        return f.default
    if f.min is not None and v < f.min:
        warnings.append(f"{f.group}.{f.key}: {v} clamped to {f.min}")
        v = type(v)(f.min)
    if f.max is not None and v > f.max:
        warnings.append(f"{f.group}.{f.key}: {v} clamped to {f.max}")
        v = type(v)(f.max)
    return v


def color_to_hex(value: Any) -> str:
    """Accept '#rrggbb', '#rgb', 0xRRGGBB ints, or [r,g,b] in 0..1 (sRGB)."""
    if isinstance(value, str):
        s = value.strip().lstrip("#")
        if len(s) == 3:
            s = "".join(c * 2 for c in s)
        int(s[:6], 16)
        return "#" + s[:6].lower()
    if isinstance(value, int):
        return f"#{value & 0xFFFFFF:06x}"
    if isinstance(value, dict):
        value = [value.get("r", 0), value.get("g", 0), value.get("b", 0)]
    r, g, b = (max(0, min(255, round(float(c) * 255))) for c in list(value)[:3])
    return f"#{r:02x}{g:02x}{b:02x}"


def hex_to_srgb(h: str) -> tuple[float, float, float]:
    h = color_to_hex(h).lstrip("#")
    return tuple(int(h[i : i + 2], 16) / 255.0 for i in (0, 2, 4))  # type: ignore[return-value]


def srgb_to_linear(c: float) -> float:
    return c / 12.92 if c <= 0.04045 else ((c + 0.055) / 1.055) ** 2.4


def hex_to_linear(h: str) -> tuple[float, float, float]:
    return tuple(srgb_to_linear(c) for c in hex_to_srgb(h))  # type: ignore[return-value]


def _lookup(container: dict, f: Field, flat: bool = False):
    names = {_norm_key(n) for n in (f.group + f.key, *f.aliases)}
    # In a flat state object a bare key such as "color" belongs to the first
    # group that defines it (material before lining, form before light).
    if not flat or FIRST_OWNER.get(f.key) is f:
        names.add(_norm_key(f.key))
    for k, v in container.items():
        if _norm_key(k) in names and not isinstance(v, dict):
            # A list is only a value for colours ([r,g,b]); 'bulbs' lists are handled separately.
            if isinstance(v, list) and f.kind != "color":
                continue
            return True, k, v
    return False, None, None


def _find_group(data: dict, group: str):
    for alias in GROUP_ALIASES[group]:
        for k, v in data.items():
            if _norm_key(k) == _norm_key(alias) and isinstance(v, dict):
                return k, v
    return None, None


def normalize(data: dict) -> tuple[dict, list[str]]:
    """Read any supported design dict into the canonical v1 layout.

    Returns ``(design, warnings)``. Keys that are not understood are kept under
    ``design['extras']['unmapped']`` so that a round trip through Blender does
    not lose information.
    """
    warnings: list[str] = []
    if not isinstance(data, dict):
        raise ValueError("A Lucitela design must be a JSON object")
    # Unwrap common envelopes: {"design": {...}}, {"state": {...}}, glTF extras {"lucitela": {...}}
    for wrapper in ("lucitela", "design", "state"):
        inner = data.get(wrapper)
        if isinstance(inner, dict) and len(data) <= 3:
            data = inner
            break

    fmt = data.get("format")
    if fmt not in (None, FORMAT):
        warnings.append(f"format is {fmt!r}, expected {FORMAT!r}; reading anyway")
    ver = data.get("version", VERSION)
    if isinstance(ver, (int, float)) and ver > VERSION:
        warnings.append(f"design version {ver} is newer than this add-on ({VERSION}); unknown keys are kept")

    design = default_design()
    design["name"] = str(data.get("name", design["name"]))
    used: dict[int, set] = {}  # id(container) -> keys consumed

    def mark(container, key):
        used.setdefault(id(container), set()).add(key)

    groups = {}
    for g in GROUPS:
        gk, gv = _find_group(data, g)
        groups[g] = gv
        if gk is not None:
            mark(data, gk)

    for f in FIELDS:
        found = False
        if groups[f.group] is not None:
            found, k, v = _lookup(groups[f.group], f)
            if found:
                mark(groups[f.group], k)
        if not found:  # flat state object
            found, k, v = _lookup(data, f, flat=True)
            if found:
                mark(data, k)
        if found:
            design[f.group][f.key] = _coerce(f, v, warnings)

    # Bulbs: light.bulbs | bulbs | lights (list of dicts)
    bulb_list = None
    for container in (groups["light"] or {}, data):
        for k, v in container.items():
            if _norm_key(k) in ("bulbs", "lights", "sources") and isinstance(v, list):
                bulb_list, _ = v, mark(container, k)
                break
        if bulb_list is not None:
            break
    if bulb_list is not None:
        if len(bulb_list) > MAX_BULBS:
            warnings.append(f"{len(bulb_list)} bulbs given, only {MAX_BULBS} are supported")
        for i, b in enumerate(bulb_list[:MAX_BULBS]):
            if not isinstance(b, dict):
                continue
            for bf in BULB_FIELDS:
                ok, _, v = _lookup(b, bf)
                if ok:
                    design["light"]["bulbs"][i][bf.key] = _coerce(bf, v, warnings)
        # If no explicit count, the list length is the count.
        count_given = any(
            _lookup(c, FIELDS_BY_KEY[("light", "count")])[0] for c in (groups["light"] or {}, data)
        )
        if not count_given and bulb_list:
            design["light"]["count"] = max(1, min(MAX_BULBS, len(bulb_list)))

    # Preserve what we did not understand.
    unmapped: dict = {}
    for k, v in data.items():
        if k in ("format", "version", "name", "extras") or k in used.get(id(data), ()):
            continue
        unmapped[k] = copy.deepcopy(v)
    for g, gv in groups.items():
        if gv is None:
            continue
        for k, v in gv.items():
            if k not in used.get(id(gv), ()):
                unmapped.setdefault(g, {})[k] = copy.deepcopy(v)
    extras = copy.deepcopy(data.get("extras", {})) if isinstance(data.get("extras"), dict) else {}
    if unmapped:
        extras["unmapped"] = unmapped
        warnings.append("kept unmapped keys: " + ", ".join(sorted(_flatten_keys(unmapped))))
    if extras:
        design["extras"] = extras
    return design, warnings


def _flatten_keys(d: dict, prefix: str = "") -> list[str]:
    out = []
    for k, v in d.items():
        if isinstance(v, dict) and v:
            out += _flatten_keys(v, f"{prefix}{k}.")
        else:
            out.append(prefix + k)
    return out


FIELDS_BY_KEY = {(f.group, f.key): f for f in FIELDS}
FIRST_OWNER: dict = {}
for _f in FIELDS:
    FIRST_OWNER.setdefault(_f.key, _f)
del _f


def active_bulbs(design: dict) -> list[dict]:
    """Bulbs that exist (index < count), with their index, on or off."""
    n = design["light"]["count"]
    return [dict(b, index=i) for i, b in enumerate(design["light"]["bulbs"][:n])]


def json_schema() -> dict:
    """JSON Schema (draft 2020-12) for the canonical layout."""

    def prop(f: Field) -> dict:
        p: dict = {"description": f.doc + (f" Unit: {f.unit}." if f.unit else ""), "default": f.default}
        if f.kind == "float":
            p["type"] = "number"
        elif f.kind == "int":
            p["type"] = "integer"
        elif f.kind == "bool":
            p["type"] = "boolean"
        elif f.kind == "color":
            p.update(type="string", pattern="^#[0-9a-fA-F]{6}$")
        elif f.kind == "enum":
            p.update(type="string", enum=list(f.items))
        if f.min is not None:
            p["minimum"] = f.min
        if f.max is not None:
            p["maximum"] = f.max
        if f.aliases:
            p["x-lucitela-aliases"] = list(f.aliases)
        return p

    props: dict = {
        "format": {"const": FORMAT},
        "version": {"const": VERSION},
        "name": {"type": "string"},
        "extras": {"type": "object", "description": "Free-form data preserved on round trips."},
    }
    for g in GROUPS:
        gp = {f.key: prop(f) for f in FIELDS if f.group == g}
        if g == "light":
            gp["bulbs"] = {
                "type": "array",
                "maxItems": MAX_BULBS,
                "description": "Per-bulb settings; only the first `count` entries are used.",
                "items": {
                    "type": "object",
                    "properties": {bf.key: prop(bf) for bf in BULB_FIELDS},
                    "additionalProperties": True,
                },
            }
        props[g] = {"type": "object", "properties": gp, "additionalProperties": True}
    return {
        "$schema": "https://json-schema.org/draft/2020-12/schema",
        "$id": "https://github.com/barnabaspaksi/Lucitela/docs/interchange/lucitela-design.schema.json",
        "title": "Lucitela design",
        "description": "Canonical interchange format for a Lucitela lamp design. Units are SI: metres, kelvin, lumens.",
        "type": "object",
        "required": ["format", "version"],
        "properties": props,
        "additionalProperties": True,
    }
