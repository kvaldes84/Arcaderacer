# Stage 3 — Route-frame and road-geometry integration audit

**Status:** COMPLETE — automated, browser-smoke and required user visual gates passed on 2026-12-28.  
**Scope:** Establish the authoritative 3D route-frame presentation boundary for the existing Z-stationed Cup/Endless route provider. This stage does not activate the generated geographic route or replace the route-local gameplay simulation.

## 1. Authoritative frame and cross-section

- `RoadFrameTable` owns sampled rotation-minimizing/parallel-transport frames, cubic Hermite centerline interpolation, derivative-consistent tangent sampling, loop residual-twist correction and seam validation.
- Table construction validates array dimensions, finite values, station ordering, loop declarations and orthonormal basis inputs. Source arrays are defensively copied into private storage.
- `RoadFrameSampler` delegates to an installed frame table and retains the compatibility path for the existing road provider.
- `RoadCrossSectionProfile` owns road width, shoulders, crown, crossfall and surface-thickness queries independently of route-frame bank.
- `RoadFrameTransform` centralizes reusable Object3D frame placement and orientation.

## 2. Consumer disposition

| Consumer | Stage 3 disposition |
|---|---|
| Track road mesh, underside, snow overlay, shoulders, edge strips, barriers, posts, lane markings, gates and segment anchors | Migrated to shared route-frame/cross-section sampling. |
| Chase camera | Migrated to route-frame heading and orientation; player-relative height and original immediate longitudinal tracking preserved. |
| Player, Cup racers, traffic and pickups | Visible transforms use the shared frame; gameplay station/lateral state remains route-local. |
| Road-relative effects, dust, collision effects and Locked In presentation | Spawn/movement anchors use sampled road frame where applicable; generic effect simulation remains world-coordinate agnostic. |
| City buildings/frontages and sidewalks | Road-relative anchors use frame basis; banking clearance compensation preserves horizontal service space. |
| Forest/Desert/Snow composition | Road-aligned placement/orientation uses sampled frame metrics; snowbanks and ground-drift ribbons clear the actual road/snow surface. |
| Snow weather lifecycle | Fallback/live camera source transitions re-anchor prior pose to avoid artificial one-frame wind-velocity spikes. |
| Bump & Jump | Dedicated legacy planar frame path retained. Its hazard scheduling, enemies, jump, collision, debris and destruction behavior are not converted by this stage. |
| RaceSim, Physics and NPC route decisions | Intentionally remain in route-station/lateral simulation coordinates. This is the approved simulation/render boundary, not an unfinished world-space physics rewrite. |
| Large ground plane, ForestTerrain, coastline and environment-specific terrain | Explicitly deferred to the geographic terrain/streaming stages. These systems must not be used as evidence that arbitrary non-Z routes are ready. |

## 3. Automated evidence

The repository's `npm test` suite includes focused route-frame, cross-section, transform, camera, environment-composition, road-pattern, world-generation, gameplay and Bump & Jump regression checks.

- Source validation and headless self-check passed on current PR head `4e5c7fd58d75ea638f30f658ef54e63910e1ed97`, run `52292421029`.
- App/game regression and Playwright Chromium Cup smoke passed on the same head, run `52292421044`.
- The full `npm test` command includes `chase-camera-framing-check.js`, `road-frame-sampler-check.js`, `road-frame-table-check.js`, `road-cross-section-profile-check.js`, `road-frame-transform-check.js`, `road-pattern-engine-check.js`, `self-check.js`, all three Bump & Jump checks and the remaining project regression suite.
- Chromium smoke is automated regression coverage; it is not represented as a complete race, mobile-device performance test or substitute for live user review.

## 4. User visual evidence

- User reported all environments ran smoothly during the preview review.
- User identified the chase camera as too zoomed out. The longitudinal follow lag and vertical anchor mismatch were corrected and covered by dedicated tests.
- User subsequently confirmed: **“The camera is now correct.”**
- The corrected camera was therefore accepted for the Stage 3 visual gate. No production deployment was made as part of this verification.

## 5. Activation boundary and next stage

- Cup and Endless continue to use the current Z=station RoadPatternEngine route provider.
- The generated geographic map is not yet a playable route; no non-Z route is activated.
- Stage 4 begins macro route planning: feasible world-space corridors, route topology, environment-core capacity, transition corridors and closed-loop route construction. It must consume the deterministic Stage 2 world data and produce validated route data without changing active gameplay until later integration gates.
- Tile size, map extent, tile budgets, route circumference and curvature limits remain unapproved until feasibility and renderer/device profiling provide evidence.

**Stage 3 gate: passed.**
