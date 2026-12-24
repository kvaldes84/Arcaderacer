# Player Vehicle Baseline Audit

Audit date: 2026-12-23  
Repository baseline: `main` before adding the four player models

## 1. Existing visual model architecture

The current player car is created by `createCar(CONFIG.COLORS.PLAYER, 0)` in `src/vehicles.js`. It is a procedural low-poly mesh; there are no external model files, textures, logos, or license plates.

- Root: `THREE.Group`, local origin `(0, 0, 0)`, forward axis `+Z`; initial scale `(1,1,1)`.
- Body: child `THREE.Group`, local origin `(0,0,0)`; body and cabin parts are children of this group.
- Wheel pivots: four separate `THREE.Group` objects parented directly to the root, not the sprung body. Each pivot owns a tire node exposed as `pivot.userData.tire`; front pivots are flagged with `pivot.userData.front`.
- Current part names: the existing root, body group, wheel pivots, mesh parts, shadow, and jump target have empty Three.js `name` properties. Runtime access is through `userData`, not node-name lookup. This is the compatibility baseline to preserve.
- Runtime metadata: `userData.wheels`, `body`, `profile`, `shadow`, `jumpTarget`, shadow base values, motion state, and Bump & Jump owned-resource tracking.
- Four wheel pivots are ordered by X side then rear/front iteration. Their local positions are X = ±0.9604, Y = 0.43, Z = +1.15 (front) and −1.17 (rear). The axle-center distance is 2.32 units. Tire radius is 0.39 and tire width is 0.30.
- Default style profile: body scale `[1.00, 0.94, 1.04]`, cabin scale `[1.00, 0.94, 0.98]`, wheel track factor 0.98, wheelbase factor 1.00, roof factor 1.00. NPC styles 1–3 use other profile multipliers; they do not have separate player physics.

The default mesh uses shared low-poly `BoxGeometry`, custom indexed hull/glazing quads, cylinder tire/hub geometry, torus wheel-arch/rim geometry, a circular shadow, and the same jump-target rings used in Bump & Jump.

## 2. Baseline geometry / scale / origin

- Scene units are used as approximate metres for vehicle dimensions.
- Root transform at creation: position `(0,0,0)`, rotation `(0,0,0)`, scale `(1,1,1)`.
- During driving the root is positioned at road height plus `CONFIG.CAR.ROOT_GROUND_OFFSET` = 0.11. The body is animated inside the root; wheel pivots stay attached to the root.
- The Showcase currently creates the default player model, raises it to `0.09 + ROOT_GROUND_OFFSET`, rotates it by −0.34 radians, and applies a uniform 1.12 display scale. This showroom scale is presentation-only and is not the driving scale.
- The measured default geometry bounds (body plus wheels, excluding ground shadow and jump reticle) are **2.2974 wide × 1.4236 high × 4.3992 long**. Its rendered mesh geometry is **3,598 triangles across 61 mesh instances**, using both `MeshStandardMaterial` and `MeshBasicMaterial`. The audit counts rendered mesh instances, not only unique geometry objects. The hard maximum for each new model is therefore **4,497 triangles** (25% over the default, rounded down). The repeatable measurement is emitted by `tests/vehicle-model-audit.js`.

Measured default geometry bounds are X = −1.1487 to +1.1487, Y = 0.0400 to 1.4636, and Z = −2.1792 to +2.2200. The bounding-box size is 2.2974 × 1.4236 × 4.3992. The root and body-group origins are both `(0,0,0)`.

## 3. Collision envelope baseline

Collision is currently configuration-based rather than derived from the player mesh:

| Use | Existing player dimensions |
|---|---:|
| Off-road / barrier half-width | 1.07 |
| Bump & Jump player half-width | 1.07 |
| Near-miss body width | 2.15 (half-width 1.075) |
| Standard and Bump & Jump half-length | 2.10 |
| Bump & Jump player vertical collision height | 1.65 |
| Cup racer-to-racer lateral envelope | 2.15 total |
| Cup racer-to-racer longitudinal envelope | 4.20 total |

Task F must not introduce per-model collision dimensions. Selecting a player car changes only its rendered model; every selected model retains the exact existing player collision envelope and all shared physics constants. This preserves identical collision behaviour across the five selectable visuals. Other racers and traffic keep their existing collision envelopes.

## 4. Physics baseline (must remain identical)

The player uses `Physics` from `src/physics.js`; there is no per-car mass, inertia, engine, gearing, or suspension-physics value. Acceleration, braking, drag, steering, off-road response, and impact response come from the shared configuration.

| Parameter | Baseline |
|---|---:|
| Acceleration | 34 |
| Braking | 65 |
| Drag | 8 |
| Maximum speed | 76 |
| Steering | 19 |
| High-speed steering factor | 0.50 |
| Off-road drag | 35 |
| Collision speed loss | 24 |
| Collision spin | 2.8 |
| Body half-width (barrier basis) | 1.07 |
| Barrier impact speed loss | 14 |
| Barrier impact spin | 1.8 |
| Barrier impact cooldown | 0.65 s |
| Lateral response | 10 |
| Maximum lateral speed | 13.5 |
| Wheel radius (default) | 0.39 |
| Wheel centre height (default) | 0.43 |
| Root ground offset | 0.11 |

`Physics.update` uses the same fixed-step integration for the player regardless of visual style. It clamps speed to the configured maximum, applies steering/lateral response, and enforces the same road/barrier constraints. No mass parameter exists in the current physics model.

## 5. Lights, shadow, and driver-bubble anchor

- Headlights and taillights are separate emissive `MeshStandardMaterial` parts. The existing default taillights remain emissive; there is no separate dynamic brake-light part/logic in the default player model today.
- Default shadow: `CircleGeometry(1.65, 20)`, flat dark `MeshBasicMaterial`, opacity 0.27; local Y = 0.04; scale is approximately `(1.029, 1.5, 1)` for style 0.
- The Bump & Jump driver bubble currently uses a single fixed local anchor `(-1.12, 1.22, 0.2)` transformed from the player root. New models will need their own driver-window anchor metadata so the bubble remains at the correct window position.

## 6. Existing fleet models

- Cup rivals use `createCar(livery, style)`; styles 0–3 are variants of the same low-poly sports-coupe base.
- Civilian traffic uses separate procedural SUV, pickup, box-truck, and semi models or the sedan/coupe/sport-sedan/wagon profile variants.
- Traffic fleet dimensions are centralized in `TRAFFIC_FLEET` in `src/config.js`; traffic models use each fleet entry's width/length collision dimensions.
- The player car is currently the same visual model in Cup, Endless, and Bump & Jump.

## 7. Showcase baseline

`src/ui/VehicleShowcase.js` currently:
- Creates one dedicated lightweight scene, independent of the driving scene.
- Shows only the default player model, labelled **DEFAULT VEHICLE** (index 01).
- Uses the existing dedicated background, turntable, hemisphere light, warm key light, cyan rim light, camera framing, and drag-to-rotate handling.
- Automatically rotates one full turn in 10 seconds when not being dragged.
- Does not currently choose a vehicle; the existing screen is a preview-only shell. Driving selection is explicitly deferred to Task F.

## 8. Audit safeguards

The player physics configuration is treated as immutable during Tasks B–E. New models may provide geometry-matched dimensions, wheel radii/positions, and a driver-window anchor only. The final selection integration must compare the physics table above against every selected model and verify that no gameplay stat or mode-specific selection has been introduced.


## 8. Component-by-component modelling and visual review

All subsequent player models must follow `VEHICLE_COMPONENT_BLUEPRINT.md`. This expands the original baseline audit into a required exterior inventory, assembly order, adjacency rules, component metadata map, and component-level test expectations. It requires a distinct visual review gate for each vehicle before starting the next model.

The Camaro correction specifically addresses the component failures found during the first visual review: rear hatch perimeter framing and sail panels, T-top structural rails and centre bar, rear-cabin silhouette, flush front lamps, non-overlapping rear lamp components, and a consistent four-wheel detail assembly.

## 9. Task F — shared player vehicle selection

- One central vehicle catalogue defines the default car and the four approved player models.
- A fresh install selects the default car. The one selected ID is saved in local storage and restored on the next session.
- The Garage Showcase is the only selection interface. Browsing is preview-only; the explicit Select Vehicle action changes the saved selection.
- The Game player model is the single player reference used by Cup, Endless, and Bump & Jump. Changing the selection replaces that shared visual root; there are no per-mode vehicle settings.
- All five models use the same Physics class and unchanged CONFIG.CAR values. The Task A collision envelope is also shared unchanged; no model-specific hitboxes or vehicle performance values are introduced.
- Cup opponents and Bump & Jump pursuers may randomly use the four new models. The civilian Traffic fleet remains unchanged and does not use these player models.
- Automated checks cover saved selection, model runtime compatibility, wheel animation, shared physics invariance, opponent randomization, and exclusion from civilian traffic.
- Live acceptance remains required in every mode: verify the selected model, wheel animation, lights, driver bubble, jumps, bumps, and collision response. Record any mode that fails to display the selected model.