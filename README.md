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

The editor is split into three panels. A **horizontal bar** across the top holds the design preset,
lamp type, mount and render mode. A **General** panel on the left holds the everyday settings that
shape the lamp. A separate **Fine tuning** panel on the right holds the rest, so general choices and
detail work stay visually apart. The fine-tuning panel has an icon strip for jumping
to Shape, Material, Constellation, Ribs, Weave, Mount, Light sources, Room and Render. Controls that don't apply to the current lamp are hidden; for
example, profile controls are hidden while a PH lamp or an orb constellation is selected, and
floor-stand height is hidden for a pendant. Settings of a feature that is switched off, such as rib
sizes with ribs off, are greyed out.

| Area | Controls |
|---|---|
| **Bar** | Design preset; lamp type: a *single shade*, *layered reflectors (PH)* or an *orb constellation*; mount; preview or path traced |
| General · Shape | Single shade: profile preset (drum, empire, bell, globe, tulip, pleated, hexagon, saucer, barrel, lantern, pattypan), height, top and bottom openings, slope/bulge, pattypan bump count and size, facets. Fine tuning: profile curve, pleats and pleat depth, wall thickness. PH: tier count (1–5), diameter, tier progression, tier depth, curve (logarithmic spiral or power law), profile curve in power-law mode, spacing, facets, and a live glare readout; fine tuning: inner opening, wall thickness, and per-tier overrides (diameter ×, depth ×, profile curve ×, facets, extra drop, material) so each tier can be shaped like a shade of its own |
| General · Constellation | Arms (3–6), each arm single or forked, orb radius, ellipsoid stretch, frosted orb colour. Orb count always equals the number of branch ends. Fine tuning: branch spread, arm length, roughness, metalness, translucency |
| General · Material | Single shade: skin on/off, material preset, colour, translucency; fine tuning: density/absorption, roughness, metalness, IOR, woven fabric texture and thread density; an optional opaque inner lining; perforation (dots, diamonds, stars, slots or spiral). PH: one material for all tiers (matte white, painted metal, opal glass, brushed brass or copper, aluminium, reflector colours) and matte white undersides |
| General · Glare shield & cone | PH only: the bottom glare-shield dish (diameter, dish depth, distance below the bulb, material) and the inner reflector cone (diameter, height, material) |
| General · Ribs & rings | Meridional ribs following the profile (count, twist into spirals, width, thickness), rings and rims, inside or outside the skin, with their own material (steel wire, brass, cane, rattan…). On a PH lamp they run over every tier |
| General · Basket weave | Two opposing helical strand families in a plain over/under weave: strands per direction, strand angle, width, thickness, over/under depth, binding rims, material; shows the resulting openness. On a PH lamp every tier is woven |
| **Mount** | Floor lamp (stand height) or pendant (drop from the ceiling, cord or rod; fine tuning: canopy diameter, cord colour), for any lamp. Up to 3 arms branch from the same stem; each arm has its own angle and bulge, and carries its own shade and bulb. Older saves load as a single arm |
| **Light sources** | 1–6 bulbs: colour temperature (K), lumens; fine tuning: height in the lamp, bulb radius (shadow softness), ring radius and vertical stagger for several bulbs, and per bulb on/off, colour temperature and lumens |
| **Room** | Wall colour, floor wood tone; fine tuning: a dusk window with its own colour temperature |
| **Render** | Preview or path traced, exposure, save image; fine tuning: tone mapping, white balance, and the path tracer's bounces, resolution and sample limit |
| **Save & load** | Export and import JSON, reset |

Designs persist in `localStorage` and can be exported and imported as JSON; designs saved by older versions load with the newer settings at their defaults (structures and PH tiers off, skin on, floor mount, round tiers without overrides, pattypan bumps off, constellation off, a single mount arm, and for PH lamps the power-law curve with the earlier geometric taper). A saved *Saucer pendant* look loads as *Nelson saucer*. A saved *Black orb constellation* loads as a dark frosted constellation. "save image" writes a PNG.

## Stick structures

Ribs, rings and woven strands are real swept geometry with an elliptical cross-section, sitting
just inside or outside the skin (or forming the shade on their own when the skin is off). In the
path tracer they physically occlude, reflect and (for translucent materials) transmit light, so the
gaps in a weave project woven light patterns across the room, and ribs behind a glowing skin show
as darker structural lines. Each weave strand undulates over and under the strands of the other
family: at every crossing one strand is out and the other is in.

Structures keep clear of the skin for every profile: they are offset along the true surface
normal and pushed clear of whatever the skin does under their full width (pleat grooves, facet
corners, waists from negative bulge). On pleated shades they are placed from the unpleated surface
and then kept clear of every pleat. The spider's rods bend inward to follow the inside of the shade
wherever a straight rod would cut through it.

Presets: *Nelson saucer* and *Nelson spiral* (white wire frame inside a polymer skin), *Basket
weave* (open rattan barrel), *Black cane lattice*, *Cane over linen* and *Brass cage*.

## PH layered lamps

Inspired by Poul Henningsen's PH 5 and the classic three-shade system. Each tier is a shell of
revolution. The default curve is a logarithmic spiral centred on the bulb, so light meets the shade
at a constant angle of incidence. A power-law profile, y dropping as s^curvature, remains available.
Whole-number PH shades follow a 3:2:1 diameter series; the tier-progression slider defaults to that
series, and 4–5 tiers continue it as 4:3:2:1 and 5:4:3:2:1. Tiers step down by the spacing and are
pushed apart if they would touch. The glare readout reports `phCoverage` and whether rays from the
bulb toward normal eye level are blocked. Seen from those angles the tiers, the bottom glare-shield
bowl and the inner reflector cone hide the bulb, and the light reaches the room mainly by bouncing
off the tier undersides. The path tracer computes this bounce exactly. The preview adds a
downward bounce light sized from how much of the bulb's light the stack intercepts and the
undersides' albedo. Older saves keep the power-law curve and the previous geometric taper.

Presets: *PH 5 classic* (white with a red reflector cone), *PH 5 hues* (graded greens, blue cone),
*PH 3-shade opal* (opal glass on a rod), *PH brass floor* and *PH copper 4-tier*.

## Pattypan squash

A saucer-like shade whose plan is a ring of equal bumps. Bump count and size are adjustable; height,
openings and slope work the same way as on a saucer. The bumps fade out at the top and bottom so the
openings stay circular.

## Orb constellations

Pendant clusters of frosted orbs or ellipsoids on a branching rod skeleton, in the manner of boutique
hotel chandeliers. Each orb holds a small bulb, so light comes from inside the glass in both render
modes. The skeleton is a simple set: 3–6 arms, each arm either a single tip or a two-way fork.
Every branch end carries an orb, so the bulb count always matches the structure. The orbs are
frosted, with a colour picker; spread, arm length, size, stretch and translucency are editable.
A saved *Black orb constellation* loads as a dark frosted constellation.

Preset: *Frosted constellation*.

## Two render modes

- **Preview (realtime).** A rasterized approximation for fast editing. Shadowed point lights handle
  light through openings and perforations. An unshadowed light tinted by the shade, plus emissive glow,
  approximates diffuse transmission. A split-flux ambient term stands in for inter-reflection. Weave
  gaps and open cages cast true shadow-mapped patterns. Ribs behind a skin show through a
  rib-shadow mask on the glow plus a silhouette overlay (only for ribs on the camera-facing side
  of the skin). Metal surfaces reflect a cube-map probe of the lit room, captured next to the lamp.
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
src/lamp.js     lamp assembly: shade materials, PH tiers, bulbs and lights, floor stand or pendant hardware
src/ph.js       PH tier layout and shell-of-revolution geometry
src/shade.js    parametric shade shell geometry, weave normal map, perforation alpha map
src/structure.js  ribs, rings and over/under basket weave as swept tubes; preview rib mask
src/orbs.js     branching skeleton layout for orb constellations
src/arms.js     multi-arm floor and pendant mount curves
src/room.js     room, wood floor texture, dusk window area light
src/kelvin.js   blackbody colour temperature to linear RGB
src/presets.js  form, material and full-look presets, default state
src/ui.js       multi-panel lil-gui editor
scripts/capture.mjs  headless smoke test and screenshots (Playwright)
scripts/check-saves.mjs  checks that v1–v7 saves still load and v8 designs round-trip
scripts/check-clearance.mjs  checks that ribs, rings, weaves and spider rods never pierce the skin
```

## Known approximations

- Diffuse translucency (paper, fabric) is modelled as very rough dielectric transmission. Direct-light
  shadow rays pass through translucent walls without scattering, which slightly sharpens light-cone edges.
- RGB rendering, not spectral.
- Every two-sided shell (shade wall, PH tier) is two single-material meshes: three-gpu-pathtracer
  0.0.28 does not support per-mesh material groups (see `shellPair` in `src/lamp.js`).
- The realtime preview is intentionally approximate. Use path traced mode to judge light and mood.

[`docs/engine-decision.md`](docs/engine-decision.md) explains why this is a web app rather than a
Blender or Rhino plugin.

Licensed under GPL-3.0.
