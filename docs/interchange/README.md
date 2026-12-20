# Lucitela interchange format

How Lucitela designs travel to other tools (Blender today; anything that reads
glTF or JSON tomorrow) and back. There are two carriers:

1. **Design JSON** (`*.json`, `"format": "lucitela.design"`): the parametric
   design itself. Small, lossless, editable. This is the primary format.
2. **glTF 2.0** (`*.glb` / `*.gltf`): the built lamp as meshes, PBR materials
   and lights, for any 3D tool, **with the design JSON embedded in the root
   node's `extras.lucitela`** so a Lucitela-aware tool can rebuild the
   parametric lamp exactly instead of working from triangles.

> **Status: draft, needs reconciling with the app.** The web app's source was
> not available when this was written, so every key name below was derived from
> the Lucitela README. The single place to change them is
> [`blender/lucitela_blender/schema.py`](../../blender/lucitela_blender/schema.py)
> (`FIELDS`, `GROUP_ALIASES`); the JSON Schema here is generated from it with
> `python blender/scripts/write_json_schema.py`.

## Units and conventions

| Quantity | Unit | Notes |
|---|---|---|
| Lengths | metres | Scene units, as in the app. |
| Colours | sRGB hex `#rrggbb` | Converted to linear for rendering. `[r,g,b]` in 0..1 and `0xRRGGBB` integers are also read. |
| Bulb output | lumens | Isotropic: candela = lm / 4π. |
| Colour temperature | kelvin | Planck × CIE 1931 → linear sRGB, normalised to luminance 1, so kelvin never changes brightness. |
| Window | cd/m² | Luminance of the window opening. |
| Exposure | linear multiplier | three.js `toneMappingExposure`, applied before AgX. |
| Up axis | +Z in the JSON's mental model (height), glTF is +Y up as usual | Only matters for the glTF carrier, where the exporter converts. |

## Design JSON

Canonical layout (all groups optional; missing keys take the defaults below):

```json
{
  "format": "lucitela.design",
  "version": 1,
  "name": "Linen drum",
  "form":        { "preset": "drum", "height": 0.30, "topRadius": 0.19, "bottomRadius": 0.19, "curve": 0, "bulge": 0,
                   "pleats": 0, "pleatDepth": 0, "facets": 0, "thickness": 0.0015, "mountHeight": 1.15 },
  "material":    { "color": "#efe1c6", "translucency": 0.75, "density": 0.5, "roughness": 0.9, "metalness": 0,
                   "ior": 1.5, "weave": true, "threadDensity": 18 },
  "lining":      { "enabled": false, "color": "#c9a24a", "metalness": 1, "roughness": 0.3 },
  "perforation": { "pattern": "none", "columns": 24, "rows": 6, "holeSize": 0.45, "stagger": true,
                   "marginTop": 0.12, "marginBottom": 0.12 },
  "light":       { "count": 1, "ringRadius": 0, "height": 0.45, "stagger": 0, "bulbRadius": 0.03,
                   "bulbs": [ { "on": true, "kelvin": 2700, "lumens": 800 } ] },
  "room":        { "enabled": true, "wallColor": "#d9d1c4", "floorTone": "#8a5a3b", "window": true,
                   "windowKelvin": 11000, "windowLuminance": 8 },
  "render":      { "exposure": 0.12 },
  "extras":      { }
}
```

Machine-readable: [`lucitela-design.schema.json`](lucitela-design.schema.json)
(JSON Schema 2020-12; each property also lists the alternative spellings the
reader accepts under `x-lucitela-aliases`).

| Key | Type | Default | Range | Unit | Meaning |
|---|---|---|---|---|---|
| `form.preset` | enum | `"drum"` | drum, empire, bell, globe, tulip, pleated, hexagon, custom |  | Profile preset the form started from (a label; the numbers below define the shape). |
| `form.height` | number | 0.3 | 0.05 to 1.5 | m | Shade height. |
| `form.topRadius` | number | 0.14 | 0 to 1 | m | Radius of the top opening. |
| `form.bottomRadius` | number | 0.19 | 0 to 1 | m | Radius of the bottom opening. |
| `form.curve` | number | 0 | -1 to 1 |  | Profile curvature: 0 straight, >0 flares at the bottom (bell), <0 at the top (tulip). |
| `form.bulge` | number | 0 | -0.5 to 1 |  | Outward bulge at mid height (semicircular), fraction of the shade height. |
| `form.pleats` | integer | 0 | 0 to 96 |  | Number of pleats (0 = none). |
| `form.pleatDepth` | number | 0 | 0 to 0.3 |  | Pleat depth, fraction of the local radius. |
| `form.facets` | integer | 0 | 0 to 24 |  | Flat facets (0 = round, 6 = hexagon); corners lie on the profile circle. |
| `form.thickness` | number | 0.0015 | 0.0002 to 0.02 | m | Wall thickness; the profile is the outer surface, thickness grows inwards. |
| `form.mountHeight` | number | 1.25 | 0.2 to 2.5 | m | Height of the bottom rim above the floor. |
| `material.color` | colour | `"#efe3cc"` |  |  | Shade colour; also the absorption colour of the wall. |
| `material.translucency` | number | 0.75 | 0 to 1 |  | Transmitted fraction (dielectric transmission weight). |
| `material.density` | number | 0.5 | 0 to 1 |  | Absorption: at 1, light crossing one wall thickness head-on is tinted to exactly `color` (Beer–Lambert). |
| `material.roughness` | number | 0.85 | 0 to 1 |  | Microfacet roughness, reflection and transmission. |
| `material.metalness` | number | 0 | 0 to 1 |  | Metalness / reflectivity. |
| `material.ior` | number | 1.5 | 1 to 2.5 |  | Index of refraction. |
| `material.weave` | boolean | true |  |  | Woven fabric normal detail. |
| `material.threadDensity` | number | 18 | 1 to 80 | threads/cm | Weave thread count. |
| `lining.enabled` | boolean | false |  |  | Opaque inner lining. |
| `lining.color` | colour | `"#c9a24a"` |  |  | Lining colour. |
| `lining.metalness` | number | 1 | 0 to 1 |  | Lining metalness. |
| `lining.roughness` | number | 0.3 | 0 to 1 |  | Lining roughness. |
| `perforation.pattern` | enum | `"none"` | none, dots, diamonds, stars, slots, spiral |  | Cut-out pattern. |
| `perforation.columns` | integer | 24 | 1 to 128 |  | Holes around the shade. |
| `perforation.rows` | integer | 6 | 1 to 64 |  | Rows of holes. |
| `perforation.holeSize` | number | 0.45 | 0.02 to 0.95 |  | Hole size, fraction of its cell. |
| `perforation.stagger` | boolean | true |  |  | Offset alternate rows by half a cell. |
| `perforation.marginTop` | number | 0.12 | 0 to 0.45 |  | Solid band at the top, fraction of height. |
| `perforation.marginBottom` | number | 0.12 | 0 to 0.45 |  | Solid band at the bottom, fraction of height. |
| `light.count` | integer | 1 | 1 to 6 |  | Number of bulbs. |
| `light.ringRadius` | number | 0 | 0 to 0.5 | m | Radius of the ring the bulbs sit on. |
| `light.height` | number | 0.45 | 0 to 1 |  | Bulb height in the shade, fraction of shade height from the bottom rim. |
| `light.stagger` | number | 0 | 0 to 0.3 | m | Vertical offset between alternate bulbs. |
| `light.bulbRadius` | number | 0.03 | 0.002 to 0.1 | m | Physical bulb radius; controls shadow softness. |
| `light.bulbs[].on` | boolean | true |  |  | Bulb switched on. |
| `light.bulbs[].kelvin` | number | 2700 | 1000 to 12000 | K | Colour temperature. |
| `light.bulbs[].lumens` | number | 800 | 0 to 10000 | lm | Luminous flux. |
| `room.enabled` | boolean | true |  |  | Build the standard room. |
| `room.wallColor` | colour | `"#d9d1c4"` |  |  | Wall colour. |
| `room.floorTone` | colour | `"#8a5a3b"` |  |  | Wood floor base tone. |
| `room.window` | boolean | true |  |  | Dusk window. |
| `room.windowKelvin` | number | 11000 | 1500 to 20000 | K | Window colour temperature. |
| `room.windowLuminance` | number | 8 | 0 to 5000 | cd/m² | Window luminance. |
| `render.exposure` | number | 1 | 0.01 to 16 | × | three.js `toneMappingExposure`. |

### Reading rules (robustness)

A reader should be forgiving, so a design written by an older or newer app
still opens. The Blender reader:

* accepts the canonical nested layout, **or a flat state object** (lil-gui
  style, all keys at the top level), or a mix;
* matches keys ignoring case, `_` and `-` (`topRadius`, `top_radius`,
  `TopRadius`), plus the aliases in the schema (`radiusTop`, `lm`,
  `temperature`, `wallThickness`, ...). In a flat object a bare key shared by
  two groups (`color`, `roughness`, `height`, ...) belongs to the first group
  that defines it (shade material before lining, form before light);
* unwraps `{"design": {...}}`, `{"state": {...}}` and `{"lucitela": {...}}`;
* clamps out-of-range values and reports a warning;
* **keeps every key it does not understand** under `extras.unmapped` and
  writes it back on export, so a round trip through Blender never loses data.

Writers should emit the canonical layout.

## glTF profile

A Lucitela glTF is an ordinary glTF 2.0 file that any tool can open, plus:

| Where | What |
|---|---|
| Root node of the lamp, `extras.lucitela` | The full design JSON object (above). This is what makes the file round-trippable. |
| Shade mesh | The closed shell (outer surface, inner surface and rims), UVs: `u = θ/2π` (seam on +X), `v = z / height`. Material 0 = shell, material 1 = lining (or shell again). |
| Bulbs | `KHR_lights_punctual` point lights at the bulb centres. `color` = linear RGB of the colour temperature scaled so its largest channel is 1; `intensity` (cd) = `lumens / 4π × max channel`, i.e. `intensity × luminance(color) = lumens / 4π`. Per-light `extras` carry `lucitela_lumens` and `lucitela_kelvin`. |
| Materials | Plain glTF PBR as a fallback for tools that know nothing about Lucitela. Not authoritative: the design JSON is. |

Blender's glTF add-on maps `KHR_lights_punctual` candela to watts with
683 lm/W (its "Standard" lighting mode). The Lucitela add-on uses the same
constant everywhere, so a light keeps its lumens whichever way it travels.

## What the Lucitela web app needs to add

All small, and none of it changes how the app renders:

1. **Design JSON export**: the app already exports and imports JSON. Either
   make its shape match the canonical layout above (add `"format":
   "lucitela.design", "version": 1`), or leave it as it is and fix the key
   names in `schema.py` so Blender reads it. A test fixture of a real exported
   design in `blender/samples/` would lock this in.
2. **Design JSON import**: tolerate unknown keys and keep them (Blender may add
   `extras`), and fill missing keys with defaults.
3. **glTF export** (new, optional but valuable for non-Blender tools): use
   three.js `GLTFExporter` on the lamp group (shade, stand and bulbs, not the
   room), with `root.userData.lucitela = designJSON` so it lands in
   `extras.lucitela`. Export bulbs as `PointLight`s with `intensity =
   lumens / 4π` (three's physical units are candela) and the kelvin colour
   divided by its max channel with the intensity multiplied by it, as above.
4. **Reconcile the maths** in `blender/lucitela_blender/geometry.py` (profile
   curve, bulge, pleats, facets), `perforation.py` (hole shapes, spiral
   offset), `photometry.py` (kelvin CMFs) and the material mapping (`density`
   to attenuation distance) with `src/shade.js`, `src/kelvin.js` and
   `src/lamp.js`, so both renderers build the same lamp from the same numbers.
