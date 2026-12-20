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
| **Form** | Profile presets (drum, empire, bell, globe, tulip, pleated, hexagon), height, top and bottom radius, profile curve, bulge, pleats and pleat depth, facets, wall thickness, mount height |
| **Material** | Colour, translucency, density/absorption, roughness, metalness (reflectivity), IOR, woven fabric texture (normal map) with thread density |
| **Lining** | Optional opaque inner lining (for example gold inside a black shade) |
| **Perforation** | Dots, diamonds, stars, slots or spiral; columns, rows, hole size, stagger, solid margins |
| **Light sources** | 1–6 bulbs: ring radius, height in shade, vertical stagger, bulb radius (controls shadow softness), and per bulb on/off, colour temperature (K) and lumens |
| **Room** | Wall colour, floor wood tone, a dusk window with its own colour temperature |

Designs persist in `localStorage` and can be exported and imported as JSON. "save image" writes a PNG.

## Two render modes

- **Preview (realtime).** A rasterized approximation for fast editing. Shadowed point lights handle
  light through openings and perforations. An unshadowed light tinted by the shade, plus emissive glow,
  approximates diffuse transmission. A split-flux ambient term stands in for inter-reflection.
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
- Scene units are metres. Tone mapping is Khronos PBR Neutral, which keeps material colours faithful, with adjustable exposure. Press `H` to hide the editor for clean renders.

## Code map

```
src/main.js     renderer, camera, path tracer integration, state and persistence
src/lamp.js     lamp assembly: shade materials, bulbs and lights, stand
src/shade.js    parametric shade shell geometry, weave normal map, perforation alpha map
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
