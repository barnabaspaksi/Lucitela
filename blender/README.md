# Lucitela for Blender

A Blender add-on that brings Lucitela lamp designs into Blender as
physically based Cycles scenes, keeps them editable there, and sends them
back to Lucitela (or to any glTF tool).

![Linen drum, rendered in Blender Cycles from blender/samples/linen-drum.json](../docs/blender/linen-drum.png)
![Black shade with gold lining and star perforations](../docs/blender/black-gold-stars.png)

Both images were rendered headless from the sample JSON files with
`scripts/render_design.py` (256 samples, CPU, about 2 minutes each).

## Install

Blender 4.2 LTS or newer (tested on Blender 5.3).

1. Zip the add-on folder: `cd blender && zip -r lucitela.zip lucitela_blender`
   (or `blender --command extension build --source-dir blender/lucitela_blender`).
2. In Blender: *Edit → Preferences → Get Extensions → ⌄ → Install from Disk…*
   and pick the zip. (Older Blender: *Add-ons → Install…*.)

## Use

* **File → Import → Lucitela design (.json)**: a design exported from
  Lucitela's "export" button. Options: build the standard room, add the
  camera, render samples, fast light through shade.
* **File → Import → Lucitela glTF (.glb/.gltf)**: a glTF with the design in its
  extras is rebuilt parametrically; any other glTF is imported as is.
* **Add → Lucitela lamp**: a new lamp with the default design.
* **Sidebar (N) → Lucitela**: every Lucitela parameter (form, material,
  lining, perforation, light sources, per-bulb on/off, kelvin and lumens,
  room, exposure), with *Apply preset* for the seven profile presets. Changes
  rebuild the lamp live. Turn *Live update* off before editing the generated
  meshes by hand, so a slider doesn't overwrite your edits.
* **File → Export → Lucitela design (.json)**: writes the design back for
  Lucitela to import.
* **File → Export → Lucitela glTF**: the lamp as glTF for other tools, with
  the design embedded so it can come back.

Rendering: the importer sets up Cycles, AgX and the exposure. Press F12.
Use a GPU (*Preferences → System → Cycles Render Devices*) for fast renders.

## How a design becomes a Blender scene

| Lucitela | Blender |
|---|---|
| Shade profile | Mesh built from the profile (`geometry.py`), plus a *Solidify* modifier that adds the wall thickness inwards: a real closed shell, as in Lucitela's path tracer. Facet and pleat folds are marked sharp. |
| Material colour, translucency, roughness, IOR | Mix of an opaque Principled BSDF (colour, metalness) and a rough dielectric transmission BSDF, weighted by translucency × (1 − metalness). |
| Density / absorption | *Volume Absorption* inside the wall: Beer–Lambert, with the attenuation distance set so that at density 1 one wall thickness tints light to the material colour. |
| Woven texture | Procedural plain weave (over/under) driving a bump, scaled to the thread density in threads/cm. |
| Lining | Second material on the inner surface (Solidify material offset). |
| Perforation | Mask image packed in the .blend, drawn in metric cell space. It cuts the surfaces and the wall volume, so holes are clear rather than tinted. Coordinates come from object space, so the mask lines up on the inner and outer surfaces and inside the wall. |
| Bulbs | Point lights with the bulb's real radius (soft shadows), `watts = lumens / 683` and the kelvin colour normalised to unit luminance. |
| Room | Wood floor, walls, ceiling, and a dusk window (mesh emitter with its own kelvin and luminance in cd/m²). |
| Exposure | `log2(683 × exposure)` stops: three.js renders cd/m² directly, Blender renders cd/m² ÷ 683. |

### "Fast light through shade" (on by default)

Lucitela's path tracer lets direct-light shadow rays pass through translucent
walls instead of refracting them (README: *Known approximations*). Without
that, a bulb inside a closed glass or paper shell only reaches the room
through refraction caustics, which converge very slowly in any path tracer.
The add-on does the same thing in Cycles: shadow rays see the wall as
transparent with the wall's transmittance (and still pick up the volume's
absorption colour), and refractive caustics are turned off so that light is
not counted twice. Turn it off in the sidebar for the strict, slow, fully
refractive solution.

## Tests

```bash
python -m unittest discover -s blender/tests -p "test_pure.py"     # no Blender needed
pip install bpy                                                     # Blender as a Python module
python -m unittest blender/tests/test_blender.py                    # or: blender -b -P blender/tests/test_blender.py
```

The Blender tests check, among other things, that an 800 lm bulb 1 m above a
white floor renders the luminance photometry predicts (within 3%), that the
Cycles absorption model is the one the material relies on, and that a design
survives JSON → Blender → JSON and JSON → Blender → glTF → Blender unchanged.

Render a design headless:

```bash
blender -b -P blender/scripts/render_design.py -- blender/samples/linen-drum.json out.png --samples 256
```

## Layout

```
blender/
  lucitela_blender/        the add-on (also a Blender 4.2+ extension: blender_manifest.toml)
    schema.py              interchange format: fields, defaults, aliases, JSON Schema   (no bpy)
    photometry.py          kelvin → RGB, lumens → watts, exposure                       (no bpy)
    geometry.py            parametric shade profile and presets                         (no bpy)
    perforation.py         perforation mask                                             (numpy)
    materials.py           Cycles node trees
    build.py               lamp, stand, bulbs, room, camera, render settings
    addon.py               properties, operators, sidebar panels, menus
  samples/                 example designs
  scripts/                 headless render, JSON Schema generator
  tests/
```

The interchange format is documented in
[`docs/interchange/README.md`](../docs/interchange/README.md).

## Assumptions to reconcile with the web app

The web app's code was not available when the add-on was written. These are
derived from the Lucitela README and need checking against `src/`:

* **Key names and grouping** of the design JSON (`schema.py`). The reader is
  tolerant (flat or nested, camelCase or snake_case, aliases), but a real
  exported design should be added to `samples/` as a test fixture.
* **Profile maths** for `curve`, `bulge`, `pleats`, `facets` (`geometry.py`)
  versus `src/shade.js`.
* **Perforation shapes**, sizing and the spiral offset (`perforation.py`).
* **Density → absorption** mapping (attenuation distance = thickness / density).
* **Bulb placement**: `light.height` read as a fraction of shade height,
  `stagger` as metres between alternate bulbs; a two-hemisphere disc emitter in
  the app versus a spherical light of the same radius here.
* **Stand and room geometry**: approximations (pole, base, three-arm spider;
  a 5 × 5 × 2.7 m room), not copies of `lamp.js` and `room.js`.
* **Kelvin**: analytic CIE 1931 fit, not tables. Differences are in the third
  decimal.
* **Exposure** default: the samples use 0.12 to 0.15, which reads like the
  app's mood shots; the app's default may differ.
* glTF materials are a plain-PBR fallback; tools that understand the design
  JSON should rebuild from it.
