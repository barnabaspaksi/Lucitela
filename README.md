# Lucitela

*Weaving light and shadow.* Lucitela is a browser-based lamp design studio. You design a lampshade
and see how it shapes the light in a room. The room is lit physically: what you see comes from the
shade's form, material and bulbs, not from a hand-tuned "glow".

## Run it

```bash
npm install
npm run dev        # http://localhost:5173
npm run build      # static build in dist/
```

Requires a WebGL2 browser. A discrete GPU makes the path tracer converge in seconds rather than minutes.

## What you can design

| Area | Controls |
|---|---|
| **Form** | Profile presets (drum, empire, bell, globe, tulip, pleated, hexagon, saucer, barrel, lantern), shade skin on/off, height, top and bottom radius, profile curve, bulge, pleats and pleat depth, facets, wall thickness, mount height |
| **Material** | Colour, translucency, density/absorption, roughness, metalness (reflectivity), IOR, woven fabric texture (normal map) with thread density |
| **Lining** | Optional opaque inner lining (for example gold inside a black shade) |
| **Ribs & rings** | Meridional ribs following the profile (count, width, thickness, twist into spirals), rings and rims, placed inside or outside the skin, with their own material (steel wire, brass, cane, rattan…) |
| **Basket weave** | Two opposing helical strand families in a plain over/under weave: strands per direction, strand angle, width, thickness, over/under depth, binding rims, material. The editor shows the resulting openness |
| **Perforation** | Dots, diamonds, stars, slots or spiral; columns, rows, hole size, stagger, solid margins |
| **Light sources** | 1–6 bulbs: ring radius, height in shade, vertical stagger, bulb radius (controls shadow softness), and per bulb on/off, colour temperature (K) and lumens |
| **Room** | Wall colour, floor wood tone, a dusk window with its own colour temperature |

Designs persist in `localStorage` and can be exported and imported as JSON; designs saved by older versions load with the newer settings at their defaults (structures off, skin on). "save image" writes a PNG.

## Stick structures

Ribs, rings and woven strands are real swept geometry with an elliptical cross-section, sitting
just inside or outside the skin (or forming the shade on their own when the skin is off). In the
path tracer they physically occlude, reflect and (for translucent materials) transmit light, so the
gaps in a weave project woven light patterns across the room, and ribs behind a glowing skin show
as darker structural lines. Each weave strand undulates over and under the strands of the other
family: at every crossing one strand is out and the other is in.

Presets: *Nelson saucer* and *Nelson spiral* (white wire frame inside a polymer skin), *Basket
weave* (open rattan barrel), *Black cane lattice*, *Cane over linen* and *Brass cage*.

## Two render modes

- **Preview (realtime).** A rasterized approximation for fast editing. Shadowed point lights handle
  light through openings and perforations. An unshadowed light tinted by the shade, plus emissive glow,
  approximates diffuse transmission. A split-flux ambient term stands in for inter-reflection. Weave
  gaps and open cages cast true shadow-mapped patterns. Ribs behind a skin show through a
  rib-shadow mask on the glow plus a silhouette overlay.
- **Path traced (progressive).** Unbiased Monte Carlo path tracing via
  [`three-gpu-pathtracer`](https://github.com/gkjohnson/three-gpu-pathtracer). The shade is a real
  closed shell with wall thickness. Light refracts and scatters through it (rough dielectric
  transmission), is absorbed in its volume (Beer–Lambert attenuation coloured by the material), reflects
  off metal and linings, escapes through alpha-cut perforations, and bounces around the room. Each bulb
  is a pair of hemispherical disc emitters with the bulb's real radius, so shadow softness is physical.
  The image refines continuously and restarts whenever you change something.

## Physical units

- Bulb output is in **lumens**, converted to candela for an isotropic source (cd = lm / 4π).
- Colour temperature uses **Planck's law** integrated against the CIE 1931 colour-matching functions,
  converted to linear sRGB and normalised to unit luminance, so changing Kelvin doesn't change brightness.
- A **white balance** setting (in Kelvin) divides every emitter by the white point's colour. Because
  light transport is linear, this is an exact von Kries adaptation of the final image, like a camera's WB.
- Scene units are metres. Tone mapping defaults to Khronos PBR Neutral, which keeps material colours faithful; AgX and ACES are available. Exposure is adjustable. Press `H` to hide the editor for clean renders.

## Code map

```
src/main.js     renderer, camera, path tracer integration, state and persistence
src/lamp.js     lamp assembly: shade materials, bulbs and lights, stand
src/shade.js    parametric shade shell geometry, weave normal map, perforation alpha map
src/structure.js  ribs, rings and over/under basket weave as swept tubes; preview rib mask
src/room.js     room, wood floor texture, dusk window area light
src/kelvin.js   blackbody colour temperature to linear RGB
src/presets.js  form, material and full-look presets, default state
src/ui.js       lil-gui editor
scripts/capture.mjs  headless smoke test and screenshots (Playwright)
```

## Known approximations

- Diffuse translucency (paper, fabric) is modelled as very rough dielectric transmission. Direct-light
  shadow rays pass through translucent walls without scattering, which slightly sharpens light-cone edges.
- RGB rendering, not spectral.
- The realtime preview is intentionally approximate. Use path traced mode to judge light and mood.

[`docs/engine-decision.md`](docs/engine-decision.md) explains why this is a web app rather than a
Blender or Rhino plugin.

Licensed under GPL-3.0.
