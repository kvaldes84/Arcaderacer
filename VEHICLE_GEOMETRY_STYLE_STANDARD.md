# Vehicle Geometry and Shared Stylization Standard

This standard is the common geometric language for the four preview cars. It supplements `VEHICLE_COMPONENT_BLUEPRINT.md` and is mandatory for each model, including the Camaro, Ferrari F40, Mustang GT, and Bronco II.

## 1. Shared style pass

Apply these factors to factory reference dimensions before building/faceting any model. They are common multipliers, not individual visual tuning controls.

| Parameter | Factor |
|---|---:|
| Body width at every station, including roof | ×1.05 |
| Front and rear overhang | ×0.92 each, preserving their factory split |
| Wheel diameter | ×1.12 |
| Tire width | ×1.15 |
| Track | ×1.03 |
| Coupe roof height | ×1.00 |
| Bronco II roof height only | ×1.02 |

When shortening front and rear overhang, move the axles outward by the removed amount so the wheelbase grows accordingly. Rebuild the wheel arches after wheel diameter/track changes so tyre clearance is preserved. Keep the vehicle's natural tumblehome when widening its roof and beltline.

Apply the pass before any body facets or crease work. Never change multipliers per vehicle to make one model look more attractive.

## 2. Post-style proportion targets

All ratios are measured against the post-style vehicle length.

| Vehicle | Width / L | Height / L | Wheelbase / L | Wheel diameter / L | Relative length |
|---|---:|---:|---:|---:|---:|
| 1987 Camaro IROC-Z | 0.398 | 0.261 | 0.564 | 0.149 | 1.000 |
| 1988 Ferrari F40 | 0.469 | 0.255 | 0.589 | 0.159 front / 0.168 rear | 0.908 |
| 1989 Mustang GT 5.0 | 0.404 | 0.290 | 0.595 | 0.157 | 0.935 |
| 1986 Ford Bronco II | 0.450 | 0.440 | 0.626 | 0.196 | 0.824 |

Camaro front/rear track targets are 0.317L / 0.316L. The Bronco receives the only roof-height adjustment. The Ferrari retains the wider rear tyre/wheel package.

## 3. Component-first modelling

Before creating meshes, establish the exact model year, generation, trim, body configuration, and factory/optional equipment. Build a component inventory covering the main shell, fascia and bumpers, grille/openings, headlamps and auxiliary lamps, windshield, door/quarter glazing, rear glass, cabin pillars/rails, roof structure, mirrors, rear fascia, tail lamps, brake lamps, spoiler, wheels, tires, arches, trim, and runtime anchors.

Build the silhouette from measured stations/cross-sections with a consistent point count and a closed floor. The body surface must retain its main feature edges. Detail is separate geometry only after the large shell and glazing topology are correct. Glass requires complete frames and adjoining opaque body/cabin structure; lights need distinct housing, bezel, and lens placements. Build one canonical wheel assembly for all four corners, then apply axle-specific tire widths where required.

No badges, logos, manufacturer marks, or real licence plates.

## 4. Camaro station source and implementation

The 1987 Camaro IROC-Z follows the 17 mandatory longitudinal stations in the owner-provided `Camaro IROC-Z Remodel Brief`. The first five values in each row are the exact normalized station position, half-width, top height, beltline height, and sill height. Roof half-width is an additional model contour value used to construct the greenhouse. The source of truth is `src/vehicles/camaro-iroc-z.js`, in `RAW_STATIONS`.

The body is generated as a single faceted loft mesh, with separate physical glazing, roof T-top structure, pillars, sail panels, fascia parts, lights, trim and running gear. The 3D showcase's Geometry Check uses orthographic side/front/top cameras and reports actual mesh measurements against post-style ratios. Its visual-review record is revision keyed and is not equivalent to formal geometry acceptance while an explicit specification conflict remains unresolved.

## 5. Acceptance

A model must pass automated ratio, component, light, wheel-animation, anchor, shadow, physics-preservation, material-budget, and triangle-budget checks. The showcase's orthographic and turntable views are still subject to the owner's visual inspection. CI success does not count as visual approval. Do not start the next vehicle until the current model has been accepted at its visual gate.

Triangle budget is 4,497 per player vehicle (25% over the audited 3,598-triangle default). Shared player physics constants remain unchanged during the four visual-model tasks.
