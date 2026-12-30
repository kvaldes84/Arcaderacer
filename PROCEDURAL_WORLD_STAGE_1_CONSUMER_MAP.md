> **SUPERSEDED ARCHITECTURE NOTE — 2026-12-28**  
> This consumer inventory records the earlier geography-first/A* migration direction. Its source observations may be useful, but its target responsibilities are no longer authoritative. Use [FORWARD_ROUTE_SPINE_CONSUMER_MAP.md](./FORWARD_ROUTE_SPINE_CONSUMER_MAP.md) and [FORWARD_ROUTE_SPINE_ARCHITECTURE_SPEC.md](./FORWARD_ROUTE_SPINE_ARCHITECTURE_SPEC.md) for current implementation decisions. Do not implement persistent geographic map fields, A* route planning, closed-loop Endless, or Cup geographic connector legs from this document.  
>
# Stage 1 — Route and World Consumer Inventory

**Status:** source-level consumer inventory complete. Runtime, browser, performance and visual acceptance remain later implementation-stage gates. This document records verified source dependencies; it does not claim runtime or visual acceptance.

## 1. Coordinate model today

The current public road API is route-station based:

- `roadX(distance)` returns lateral road displacement.
- `roadY(distance)` returns road elevation.
- World Z is effectively the route station/distance.
- `sampleRoadPosition()`, `sampleRoadFrame()` and `sampleRoadPoint()` exist, but the live systems are not yet consistently routed through a full X/Y/Z frame.
- Physics and most collision/AI state use route distance plus lateral offset, which is a useful simulation coordinate model to preserve.

The target architecture must keep route station and world position distinct. Simulation can remain in route-local coordinates; all 3D presentation must transform through one authoritative route frame.

## 2. Verified consumers and migration responsibility

| System | Current dependency | Target responsibility |
|---|---|---|
| `src/track.js` | Builds road/snow geometry, shoulders, edge strips, barriers, posts, dashes, gates and recycled segment transforms from station-Z rows and `roadX/roadY`. Forest terrain and ground/theme transition logic also live here. | Build every road cross-section from the authoritative route frame. Roadside hardware, terrain, gates and recycled segments must share the same sampled frame. Split geographic terrain/region sampling from road construction. |
| `src/camera.js` | Camera position and look target use `roadX(distance)`, `roadY(distance)`, and `z = distance`; camera up is fixed world Y. | Place and orient camera using route tangent, lateral normal and grade. Keep camera smoothing/arcade response while removing forward-Z assumptions. |
| `src/game.js` | Places player and Cup NPCs with X from `roadX`, Y from `roadY`, Z from route distance. Starts/resets Cup and Endless, selects fixed environments, updates track/camera/effects and manages B&J. | Central render-transform adapter maps simulation station/lateral/height to world positions. Mode lifecycle creates/releases shared world/route sessions without altering scoring, elimination or input. |
| `src/traffic.js` | Traffic simulation stores `z/distance/lane`; rendering places vehicles with `roadX/roadY` and Z. AI receives `roadX` as road geometry query. | Preserve station/lane simulation and collision logic. Adapt traffic AI's road-query contract and render transforms to the route frame. |
| `src/race/RaceSim.js` and `src/race/RaceDirector.js` | Racers, traffic, pickups, markers and collision logic use route distance and lateral state. NPC driving queries road X. RaceDirector owns marker eliminations and heat winner. | Keep route-local simulation. Supply a route-aware road/lane query adapter where AI needs world geometry. Keep elimination events independent from visual region progression; Cup adapter listens to the authoritative heatEnd/winner event. |
| `src/road/RoadPatternEngine.js` and `RoadPatternPath.js` | Generate X/Y arrays along station; environment profile weighting is distance-cycle based. | Retain local driving-rhythm patterns as subordinate constraints. Macro route/world geography controls path placement; pattern engine must not override terrain, region or route feasibility. |
| `src/EnvironmentScenery.js` | Uses a road-point resolver for coastline/cliff geometry, city block Z rings, roadside prop pools, snow/forest composition and opacity-based environment transitions. Coastline currently regenerates relative to road position. | Separate persistent world-anchored geography from route-relative roadside objects. Stream tile detail from stable world IDs. Eliminate opacity-based package switching on migrated paths. |
| `src/ForestTerrain.js` | Generates terrain patches from station-Z rows and road-relative lateral offsets. | Sample generated world elevation and terrain fields in world coordinates; route frame defines the road cut/fill corridor. |
| `src/bump-jump/BumpJumpRoadSystem.js` | Dedicated road pieces, bridges/gaps and hazard zones are planned using warning Z, roadXBase and roadY. | Preserve B&J station-based hazard timing and specialized pieces. Adapt piece geometry, bridge/deck orientation and render transforms to shared route frames without changing hazard triggers. |
| `src/bump-jump/EnemyField.js` | Enemies and hazard logic use player distance, enemy Z and lateral lanes; AI uses road-space and offscreen distance. | Keep difficulty/spawn/collision logic route-local; adapt enemy rendering and road-boundary queries to the common route frame. |
| `src/bump-jump/SemiDebrisField.js` | Debris objects render through roadX/roadY and route Z. | Keep drop scheduling station-relative; render debris through route frame and terrain/ground sampling. |
| `src/bump-jump/JumpCamera.js` | Uses player world position but also compares enemy Z and roadX against world X, assuming forward Z. | Rework camera target/orbit basis from route tangent and lateral normal; preserve jump choreography and phase timing. |
| `src/effects.js` and pickup presentation in `src/game.js` | Effects receive world X/Y/Z from call sites; pickups are updated from race/route events. | Call sites provide route/world frame positions. Keep effect simulation independent and ensure particles/pickups follow the correct world transform. |
| `src/physics.js` | Owns speed, lateral movement, steering and collision response; no direct world-coordinate dependency was found in source scan. | Retain as route-local vehicle dynamics. Avoid introducing world-coordinate math into physics unless a specific collision requirement proves necessary. |
| Weather and environment composition | Snow/wind/weather are currently tied to active environment/scenery composition and transition progress. | Derive weather from world climate, altitude, exposure and local conditions; preserve existing effects where compatible. |
| Mode lifecycle in `src/game.js` | Cup fixes one environment per heat; Endless uses a three-mile environment timer and 640m blend; B&J sets a selected environment and owns its separate road system. | Use shared world/route services with Cup heat-event, Endless loop-station and B&J region-scope policies. Clean up/reset world sessions on start, restart, next heat, pause/resume and return-to-title. |

## 3. Simulation/render boundary

The preferred migration strategy is:

1. Keep speed, route station, lateral lane offset, time, scoring, elimination markers and hazard scheduling in simulation coordinates.
2. Introduce one route provider that maps station to world-space centerline position, tangent, lateral normal, grade and curvature.
3. Introduce one transform helper for route-local lateral/vertical offsets.
4. Migrate road geometry first, then camera and player/NPC/traffic, then scenery/terrain, then pickups/effects and B&J presentation.
5. Preserve compatibility adapters for existing straight-Z and B&J road providers while each consumer is migrated.
6. Remove old competing transform paths only after all consumers and regression tests use the common provider.

## 4. High-risk dependencies

- Track segment mesh geometry and all paired roadside hardware must use identical station samples and route frames or seams/width drift will appear.
- Camera orientation must follow tangent and grade without destabilizing the established behind-car view.
- Traffic/NPC AI currently assumes road lateral displacement can be queried as X. A route-aware interface must preserve lane and passing decisions.
- B&J bridge/gap pieces are built with station-Z geometry and need careful transformation; hazard timing must remain unchanged.
- Coastline geometry must cease following/rebuilding around the current road and become a persistent world-space land/water boundary.
- City and roadside scenery pools currently recycle by route distance. Stable world-tile identity is required so the closed-loop Endless route does not cause incorrect reuse or world drift.
- The current forest terrain and ground composition are road-relative and cannot serve as the complete terrain model.

## 5. Evidence and remaining checks

Source-level inspection has verified the dependencies above in the named files. This is not yet a complete runtime call graph. Remaining Stage 1 checks:

- Search all modules for direct `position.z = distance`, `roadX`, `roadY`, `roadXBase`, `worldZ`, and station-Z assumptions, including lesser-used UI/effect/diagnostic modules.
- Inspect all B&J render sync paths and weather/sky/lighting lifecycle.
- Inspect tests to identify which current assertions encode straight-Z assumptions and which can be retained as route-local invariants.
- Establish reproducible desktop/mobile frame-time, draw-call, active-object and memory baselines before selecting budgets.
- Verify the available preview/browser automation workflow and define the live user test scenarios.


## 6. Secondary consumer audit — current branch

The following source-level checks extend the primary inventory. The full coordinate and route decisions are in PROCEDURAL_WORLD_STAGE_1_ROUTE_NETWORK_AND_COORDINATE_DECISIONS.md.

| System | Verified current dependency | Migration responsibility |
|---|---|---|
| Road mesh and segment transforms | Track road, snow overlay, shoulders, edges, barriers, posts and dashes are generated from station-Z rows and roadX/roadY. Segment groups are positioned at the road center but are not oriented by a full 3D route frame. | Build cross-sections and segment transforms from the same full 3D route frame. Keep road geometry and road-attached hardware sample-aligned. |
| Ground and terrain | Track owns a large recentered ground plane whose elevation and coast edge are updated from road station. ForestTerrain generates road-relative patches with approximately 180 m reach. | Replace these as the authoritative geography with world-coordinate terrain/elevation fields. Retain road corridor cut/fill as a local road-construction concern. |
| Sky, fog, horizon and lighting | Track changes sky gradient, fog color, ground color and horizon position on environment changes. The moon/horizon group is moved with route distance. Renderer lighting is fixed at scene level. | Use persistent world climate/altitude and atmospheric fields to drive sky/fog/weather. Keep global lighting coherent; do not make the horizon a player-following scenery substitute. |
| Snow weather | SnowWeatherSystem samples route points for ground drift, estimates road yaw from X/Z deltas, samples wind exposure by route distance and renders airborne flakes as camera-relative billboards. | Separate world-space wind/exposure/weather fields from route sampling. Ground drift follows world wind and terrain; airborne particles may remain camera-relative for stable presentation. |
| Effects and pickups | Generic effects store world XYZ supplied by Game call sites. Cup pickups and collision effects are positioned from roadX/roadY/station-Z. | Keep generic effects route-agnostic; transform spawn positions through the route frame at call sites. |
| HUD | HUD distance is a mode-progress display. It does not need geographic world coordinates. | Keep heat/run progress separate from event/world route station. Never display the Endless path parameter as a resettable lap/distance value. |
| Bump & Jump road pieces | BumpJumpRoadSystem plans hazards by route Z and positions special pieces using roadXBase/roadY. RoadPieces contain station-oriented geometry. | Preserve hazard scheduling and gameplay coordinates. Orient and place special road pieces through the shared route frame, with a compatibility adapter during migration. |
| Bump & Jump jump camera | JumpCamera uses world +Z as forward, roadX for lane/visibility tests and world-up for camera pose/orbit. | Derive camera forward/right/up from the route frame while preserving jump phase timing, choreography, visibility tests and reduced-motion behavior. |
| Bump & Jump collisions/enemies/debris | CollisionSystem, EnemyField and debris scheduling use longitudinal Z/distance and lateral lane coordinates. | Retain route-local collision and spawn logic. Transform only rendered vehicles/debris and road queries; do not rewrite collision rules into world space. |
| Road frame | RoadFrameSampler derives tangent and normal only in X/Z and applies vertical offset along world Y. | Evolve to a full 3D rotation-minimizing frame with explicit banking/crossfall. Preserve the existing sampler as a legacy straight-Z adapter until consumers migrate. |
| Road pattern engine | RoadPatternEngine and RoadPatternCatalog generate local X/Y road shape along station with environment weighting and a limited heading envelope. | Retain as micro road grammar under the geographic macro route planner. It must not determine map topology or move geography. |

## 7. Newly confirmed integration constraints

1. Route-local simulation is a useful existing boundary. RaceSim, traffic, NPC planning, B&J hazards and collisions should continue to use route progress/lane state wherever possible.
2. Render transforms must be centralized. Current Game, Traffic, Track and B&J code independently reconstruct world positions and yaw/pitch from roadX/roadY/Z; these are the main sources of transform drift during migration.
3. Camera migration is not just replacing its position formula. Both chase and jump cameras must use a full 3D route frame, while retaining their existing smoothing, FOV, anticipation, jump phases and player-relative composition.
4. World climate is not the same as the active environment index. Snow wind, snowline, fog, vegetation suitability and surface treatment must be sampled from spatial world fields.
5. The existing 12-segment road ring, 120 m road segments, 22 m width, 1,050 m fog range and 1,800 m camera far plane are legacy renderer values. None sets the new terrain tile dimensions or world extent.
6. The existing browser smoke path uses Chromium/SwiftShader and does not complete full races or establish real-device GPU/frame-time performance. It is useful regression coverage, not visual acceptance.
7. A full map streamer must query the camera-visible field, including off-road tiles. Current roadside prop rings and road-relative forest patches are not a substitute for that capability.

## 8. Audit status and remaining evidence

The repository-wide source sweep now includes all source modules in the current tree, including world/road helpers, all environment compositions, Bump & Jump road pieces, detached destruction effects, camera/weather systems, simulation, HUD, input, vehicles and UI.

The test-suite dependency audit is recorded in PROCEDURAL_WORLD_STAGE_1_ROUTE_NETWORK_AND_COORDINATE_DECISIONS.md. It distinguishes legacy distance/fade assertions that must be replaced during migration from route-local gameplay tests that must remain unchanged.

Remaining Stage 1 evidence work:
- Confirm the exact browser preview workflow and define the desktop/mobile profiling capture procedure.
- Establish a reproducible baseline on actual target browsers/devices before any tile size, view radius, LOD threshold or content budget is locked.
- Finish the complete acceptance matrix and verify consistency across the master plan, mode architecture, route decision record and execution log.
- No live visual acceptance is possible until a geographic vertical slice exists; that remains a later implementation gate.

The source audit does not claim that runtime behavior, performance or visual quality has been verified.
