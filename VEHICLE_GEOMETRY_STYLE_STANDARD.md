# Vehicle Geometry and Shared Stylization Standard

This document retains the common proportion rules for vehicle projects that use factory-derived dimensions. Those rules do not control the new IROC preview model: IROC is a stylized arcade coupe, not an attempt to reproduce a particular production Camaro.

## 1. Optional shared style pass

For future vehicles that still use fixed design references, these are the common style-pass factors:

| Parameter | Factor |
|---|---:|
| Body width at every station, including roof | ×1.05 |
| Front and rear overhang | ×0.92 each, preserving their factory split |
| Wheel diameter | ×1.12 |
| Tire width | ×1.15 |
| Track | ×1.03 |
| Coupe roof height | ×1.00 |
| Bronco II roof height only | ×1.02 |

When applying these factors, rebuild wheel arches to preserve tyre clearance. Keep the vehicle's natural tumblehome when widening its roof and beltline. IROC is not subject to these factory-dimension multipliers.

## 2. Post-style targets retained for other vehicle projects

These ratios remain relevant only to their respective planned factory-inspired models. They do not define the IROC model.

| Vehicle | Width / L | Height / L | Wheelbase / L | Wheel diameter / L | Relative length |
|---|---:|---:|---:|---:|---:|
| 1988 Ferrari F40 | 0.469 | 0.255 | 0.589 | 0.159 front / 0.168 rear | 0.908 |
| 1989 Mustang GT 5.0 | 0.404 | 0.290 | 0.595 | 0.157 | 0.935 |
| 1986 Ford Bronco II | 0.450 | 0.440 | 0.626 | 0.196 | 0.824 |

The Bronco receives the only roof-height adjustment. The Ferrari retains the wider rear tyre/wheel package. No Camaro/IROC factory ratio table is maintained.

## 3. Component-first modelling principles

Before creating meshes for a vehicle based on a real design, establish its intended generation and the major visual components: body shell, fascia, grille/openings, headlamps, windshield, side/rear glazing, roof structure, mirrors, rear lights, spoiler, wheels, tyres, arches, and running trim.

Use the established player-car model conventions: a compact low-poly shell, small groups of box-built trim pieces, shared sloped coupe-glass geometry, connected cabin beams, common wheel geometry, four steering pivots, the existing shadow and the Bump & Jump ground reticle. Prioritize silhouette and recognizable large forms over tiny surface details.

No badges, logos, manufacturer marks, or real licence plates.

## 4. IROC model

IROC is a Camaro IROC-Z-inspired arcade coupe. It is not a 1987 Camaro replica and does not use the former 17-station body loft, fixed factory dimensions, or exact post-style ratio targets.

Its visual cues are intentionally broad: a long, nearly level hood that flows into the front nose as one continuous low-poly shell, a wide planted body, sloped coupe greenhouse with dark T-top panels, four rectangular headlamps and a small grille mounted directly on the nose face, dark lower ground effects, simple five-spoke wheels, a wide rear lamp panel and a modest rear spoiler. Do not add a separate painted fascia backing block or a disconnected hood slab. Build it with the same simple geometry and component approach as the existing player cars. Keep the model deliberately light and avoid excessive ornamentation.

The model factory is \`src/vehicles.js\` (\`createIROC\`). The Garage Showcase label is simply \`IROC\`. Its dimensions are allowed to follow the established game chassis scale rather than a designer-imposed factory dimension sheet.

## 5. Acceptance

Automated checks verify the expected player-car structure, four wheel pivots, steering/spin animation, driver-window anchor, shadow, reticle, stop lamp, unchanged shared physics, and a deliberately modest triangle count. CI success does not count as visual approval. The owner must inspect the live Garage Showcase before the next vehicle-model task proceeds.

The user-facing preview is not a gameplay vehicle selection. Task F and persistent vehicle selection remain separate work and must not be added as part of this model rebuild.
