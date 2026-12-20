# Lucitela engine decision

**Recommendation: build Lucitela as a standalone web app** with three.js, using a realtime rasterized preview plus a progressive, unbiased path tracer (`three-gpu-pathtracer`) for accurate light and shadow. Blender/Cycles stays available as an optional offline "hero render" export later (glTF). It is not the core.

## Options compared

| | Web app (three.js + three-gpu-pathtracer) | Blender (Cycles + Python add-on) | Rhino / Grasshopper |
|---|---|---|---|
| Physical accuracy | Unbiased GPU path tracing: GGX microfacet, rough transmission, IOR, volume attenuation, area/point/spot lights, multiple bounces, caustics through openings. Converges in seconds to a minute. | Best in class: spectral-ish Cycles, true translucent BSDF, light-path tricks, IES profiles. | Weak natively (Rhino Render/Cycles port). Grasshopper is excellent for *geometry*, not light. |
| Interactivity | Live parametric editing at 60 fps (preview), and the path tracer restarts on every change. Our UI is built for lamp design. | Blender UI is heavy for non-3D users. Add-on panels work, but the user lives inside Blender. | Good parametric loop, but no live physically based light. |
| Effort | Medium. We own the UI and material mapping. Path tracer, BVH and PBR materials come off the shelf. | Low to medium for a power-user add-on. High to make it feel like a focused product. | Medium. Needs a commercial licence and plugins. |
| Distribution | A URL. Runs on any WebGL2 browser, shareable, easy to add saving, sharing, and later commerce or fabrication export. | Users must install Blender (free) and the add-on. Desktop only. | Rhino licence (~€1k) per user. Niche audience. |

## Why the web app wins for Lucitela

- **The product is the design loop.** The user tweaks shade form, material and bulbs and sees mood change. A focused, immediate UI matters more than the last few percent of render fidelity, and a path tracer that keeps refining in place gives the "true" result within seconds.
- **Accuracy is sufficient for the stated requirements.** Form and shape, reflectivity (metalness/roughness), colour (tinted transmission and volume attenuation), translucency (rough dielectric transmission through a real shell with thickness), perforation (alpha-cut holes cast light patterns), size, and multiple bulbs (point lights with physical radius, Kelvin to blackbody RGB, lumens) are all physically modelled by the path tracer.
- **Distribution and future features** (furniture, saving and sharing designs, fabrication export of the shade pattern, AI "agentic" design assistance) are far easier on the web.

## Known gaps and mitigations

- **True diffuse translucency** (paper, fabric) is approximated by very rough dielectric transmission. This is visually close. A dedicated diffuse-transmission lobe can be added to the shader later.
- **No spectral rendering.** RGB with a blackbody-to-sRGB conversion from the CIE 1931 colour-matching functions is accurate enough for colour temperature.
- **Performance on weak GPUs.** The path tracer scales its resolution and the preview stays realtime.
- **Escape hatch:** export the scene as glTF for Blender/Cycles if a client needs print-quality renders or IES-accurate photometry.

Rhino/Grasshopper is not recommended. Blender is a good *secondary* renderer but not a product foundation.
