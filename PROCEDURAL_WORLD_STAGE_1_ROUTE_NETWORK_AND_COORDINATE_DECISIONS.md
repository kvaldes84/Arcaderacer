# Stage 1 — Route Network, Coordinate Contract and Cup Decisions

**Status:** Architecture decision record; implementation has not started.  
**Branch head reviewed:** a783fd9e85b18c6e4ca8a768d3c3dc8be22d583b

## 1. Decisions

### 1.1 One generated world; a shared road network with mode-selected paths

The world generator creates one persistent map and a connected road-corridor network. It does not generate a separate map for each mode.

The network contains:
- One validated canonical closed loop for Endless.
- Region-core road sections long enough to host a complete Cup heat in each of the five selectable environments.
- Multiple feasible connector corridors through the same geography, so Cup can connect its deterministically selected heat regions in their selected order.
- Suitable constrained road sections for Bump & Jump.

This is a road network for route planning, not a player-choice fork system. The player follows the route selected for the current mode/event. Alternate connector corridors exist so the planner can select a valid path; they do not introduce route-choice UI or split-road gameplay.

A single immutable loop order is insufficient for Cup. Cup selects three distinct environments from five without replacement, and the selection order is not guaranteed to match a fixed cyclic order. Forcing Cup to follow the Endless loop order would either change the established selection behavior or create backward travel/long detours. The more expandable solution is a shared map and connector graph with deterministic route assembly.

### 1.2 Cup uses event-specific continuous paths through the shared network

Cup retains its existing three-heat, five-racer, three-distinct-environment selection, elimination, result, scoring, ranking and tie-break rules.

The Cup event planner consumes the generated world and road network, the Cup event seed, the three selected region intents, and the current ruleset's active heat distance and marker layout. It selects one continuous event route through the shared network. Each selected environment must contain a continuous heat-core section of at least the active elimination distance. Connector roads may pass through other geographic areas, but they do not count toward a heat's elimination-marker distance.

Do not build a separate Cup environment engine, fixed course, or independently generated scenery map. Cup's route is a deterministic traversal of the shared network.

### 1.3 Cup connector timing: after results, before next heat countdown

Recommended lifecycle:
1. The current heat runs normally in its selected geographic core.
2. RaceDirector resolves the sole winner and emits the existing authoritative heatEnd event.
3. Existing result recording and heat-ranking presentation occur unchanged.
4. When the player continues from the heat-ranking screen, the player enters a controllable, unscored geographic transfer leg on the shared connector route.
5. The transfer ends at the next heat's selected core entry.
6. The normal next-heat countdown begins; only then does the next heat's elimination distance start.

This preserves the established ranking screen and makes the transition a real journey rather than a visual handoff. The transfer is not a fourth heat, does not award points, does not advance elimination markers and does not alter the next heat's active progression. It preserves player control and chase-camera presentation. Do not hide a teleport behind a loading screen or fade.

Maintain separate progress values:
- Event/world route station: advances through heat cores and transfer connectors for route sampling.
- Heat-local race distance: resets for each heat and alone drives markers, scoring distance and elimination timing.
- Transfer-leg progress: advances only while the unscored connector is being driven.

The world route station must not be confused with heat-local distance.

### 1.4 Endless and Bump & Jump route policies

- Endless uses the canonical generated closed loop. Its simulation station is monotonically increasing forever; only the spatial path parameter wraps over the loop circumference.
- Bump & Jump uses the shared world, region data, route-frame and terrain services, but its specialized road pieces, bridge/gap logic, hazards, enemies, debris, jump, collision and destruction rules remain mode-owned. Its simulation and hazard distances remain route-local. No Cup or Endless pacing is imposed.

## 2. World coordinate and route-frame contract

### 2.1 World coordinates

Use a right-handed, Y-up world coordinate system compatible with Three.js:
- X: east/west.
- Y: elevation.
- Z: north/south.
- Positive Z: north.
- World distances are metres.
- The world origin is a deterministic map-local origin, not a moving player origin.

The map orientation is a coordinate convention, not a requirement that the road travel north. The route may turn in any horizontal direction.

### 2.2 Distinct distance and position concepts

| Concept | Meaning | May wrap/reset? |
|---|---|---|
| World position | Persistent X/Y/Z map coordinate | No |
| Route station | Distance along the selected route, measured by route arc length | Mode-specific; Endless simulation station never resets |
| Path station | Periodic coordinate used to sample the Endless loop | Wraps at loop length |
| Heat distance | Active Cup heat progress used by markers and scoring | Resets at each heat |
| Transfer progress | Progress along an unscored Cup connector | Resets per transfer |
| Lateral offset | Player/NPC lane displacement from route centerline | Simulation state; does not define world X |
| Tile address | Stable spatial key for a map/render layer and LOD | Never tied to a recycled mesh slot |

Never use a generic variable named distance where its semantic owner is ambiguous at an integration boundary.

### 2.3 Full 3D route frame

The current RoadFrameSampler derives tangent and lateral normal only in the X/Z plane and applies vertical offset along world Y. That is adequate for the present shallow station-Z path but is not a complete frame for a genuinely 3D route.

The target route provider returns a continuous centerline P(s) in X/Y/Z, parameterized by arc length, plus a full orthonormal frame:
- T: 3D unit tangent.
- N: lateral unit normal.
- U: road-surface up / binormal, perpendicular to T and N.
- Grade and heading as derived descriptors.
- Curvature vector or signed curvature, plus curvature derivative.
- Explicit road bank/roll and crossfall.
- Road width and cross-section profile.

Road-attached points are P(s) + lateral*N + vertical*U. Road mesh, shoulders, markings, barriers, vehicle bases, roadside infrastructure, effects and camera must use this same frame.

Use a rotation-minimizing / parallel-transport frame to avoid arbitrary twisting on long curves and near straight/inflection regions. Apply authored banking as an explicit roll around T; do not rely on an unstable Frenet normal as the only frame definition. Validate orthogonality, handedness and continuity. Keep physics in route-local station/lateral coordinates wherever possible; transform presentation through the route frame.

Route station is true centerline arc length, not simply world Z or a spline's arbitrary parameter. Route sampling must support closed-loop periodic spatial sampling while retaining monotonic simulation station.

## 3. Route topology and geography

### 3.1 Region cores and connector graph

Each required environment has a stable region footprint and identity, recognizable core area, continuous Cup-capable road-core path, one or more feasible entry/exit anchors, and compatible transition corridors to neighboring geographic subregions.

Connector graph edges are actual spatial corridors with terrain, elevation, climate, drainage, geology, vegetation, road-suitability, landmark and route-rhythm constraints. The graph must be sufficiently connected to support all possible three-region Cup selections in their selected order. It need not contain a direct edge for every pair: a path through valid intermediate corridors is acceptable.

The graph must not solve connectivity by moving a coastline, flattening a mountain, creating impossible grades, or placing incompatible biomes directly together.

### 3.2 Required topology

Every valid generated world contains a persistent coastline and ocean, a city in a plausible coastal/lowland basin or connected lowland, a southern arid/desert region, a forested mountain system with foothills/valleys/climb/descent, and a snowy/alpine zone at high elevation with forest forming a plausible lower-elevation belt around it.

The Endless route must pass through the core identity of all five regions. The mountain journey should allow forested ascent, subalpine transition, alpine/snow core, and forested descent. Forest and Snow remain separately qualifying Cup heat cores even though they belong to one larger mountain system.

A useful generated topology is a coastal lowland and urban basin, a southern dryland/desert, and a forested mountain arc whose high ridges contain the alpine region. This is a relationship constraint, not a fixed hand-authored map.

### 3.3 Route planner responsibilities

**Macro planner**
- Selects valid region/core traversal and connector corridors.
- Solves route connectivity and closed-loop topology.
- Respects terrain, elevation, hydrology, climate, road suitability, landform visibility and map boundaries.
- Ensures all mandatory region cores and capacity constraints are satisfied.

**Micro road-shape planner**
- Places road centerline geometry inside the approved corridor.
- Composes straights, sweepers, S-bends, chicanes, crest/sag sequences, mountain ascent/descent curves, ridge traverses and other road grammar.
- Optimizes arcade driving rhythm, visibility, passing opportunity and environmental reveal.
- Cannot override macro geography or exceed road-class feasibility constraints.

Road classes are data-driven profiles (coastal highway, urban arterial, forest valley, mountain ascent/descent, alpine pass, desert highway/canyon, transition connector, bridge/tunnel, etc.). Each defines inherited defaults and justified overrides for width, shoulders, grade, curvature, banking, crossfall, sight distance, surface, drainage and roadside envelope.

## 4. Capacity and map-size derivation

### 4.1 Verified Cup capacity

The current repository ruleset has five racers, five marker intervals, one game mile per marker, and one winner after the final marker resolves.

- One game mile: 1,609.34 m.
- Active heat progression: 5 × 1,609.34 = **8,046.70 m**.
- Five selectable environment cores: 5 × 8,046.70 = **40,233.50 m minimum qualifying road-core length**.

Each of Coast, Desert, Forest, City and Snow must independently provide at least 8,046.70 m of continuous recognizable core road. Forest and Snow must be separate qualifying stretches; a single combined mountain road cannot be counted twice.

This is a minimum capacity floor, not the Endless loop circumference. Add connector roads, transfer routes, start approach, runout, route closure/rhythm allowance and any route-network paths needed for Cup. Recalculate from the data-driven ruleset; do not hardcode 8,046.70 m into the world generator.

Cup route capacity for a particular event is three configured active heat-core lengths plus connectors between its three selected cores plus event approach/runout. Connector distance is not counted as heat progress.

### 4.2 Endless loop length

The canonical Endless loop must include all five qualifying region cores plus its actual transition corridors and closure/rhythm allowance. Its final circumference is derived from the generated route and validated content, not selected as a guessed number.

A map seed is rejected if any required core is too short, a connector lacks its intermediate landscape sequence, the loop cannot close, or the camera-visible map field lacks sufficient road-free geography.

### 4.3 Map extent and non-road geography

Do not derive map width from route circumference using a fixed ratio. Derive the map bounds from:
1. The spatial footprint of the complete road network and its terrain/roadside safety corridors.
2. The union of camera-visible world-space frusta along the route, including views through bends and camera sway.
3. Road-free terrain, water, skyline, mountain, city, vegetation and landmark areas that contribute to those views.
4. Prefetch and LOD transition margins.
5. Boundary and route-closure safety margins.

A road-free tile inside the camera's relevant view must render at an appropriate LOD if it contributes visible geography. Road proximity is never the visibility criterion.

The existing camera has a 1,050 m fog far distance and a 1,800 m camera far plane; these are current renderer facts, not final world-streaming radii. The new view envelope must be derived from the actual camera/frustum and atmosphere settings after presentation design is measured.

The earlier 10–12 km map-width and 24–30 km loop suggestions remain withdrawn. The earlier 2,012 m / 2,414 m transition values are only prior gameplay pacing references; they are not universal geographic lengths. Each connector length must express its own landform/ecology sequence and remain readable at actual racing speed.

## 5. Geometry and terrain validation

### 5.1 Road and terrain constraints

Use data-driven road-class envelopes. Provisional design guidance remains:
- Sustained grade target around 6–8%.
- Short exceptional grade around 10–12% only when justified by the geography and road class.
- Existing 22 m road width is a compatibility baseline, not a universal immutable width.
- The current road-pattern catalog includes steeper local patterns; those values do not automatically become acceptable macro-world road limits.

Curvature is speed-aware. Use a design lateral-acceleration envelope per road class and target speed:
R_min = v_target² / a_lateral_design.

The current configured maximum speed is 76 m/s. For scale only, at 76 m/s a 0.35 g design envelope implies a radius of about 1,680 m, while 0.50 g implies about 1,180 m. These are illustrative calculations, not approved handling/physics targets. Final envelopes must be judged against camera sight distance, arcade feel and current vehicle behavior; do not change physics as a side effect.

Also validate grade-change rate and vertical-curve smoothness, crest/sag visibility and camera sightline, terrain slope separately from road grade, cut/fill and retaining-wall feasibility, crossfall/drainage and banking transitions, road-to-terrain clearance, curvature derivative and reverse-curve spacing, shoulder/barrier/cliff/water setbacks, passing envelopes, bridge/tunnel feasibility and landmark sightlines.

### 5.2 Endless seam acceptance tolerances

Use the following initial engineering targets for the periodic route seam. They are test tolerances, not claims about current geometry or a substitute for visual acceptance:

| Quantity | Initial seam target |
|---|---:|
| Centerline position | ≤ 0.01 m |
| Elevation | ≤ 0.01 m |
| Tangent / heading angular difference | ≤ 0.05° |
| Lateral/up frame angular difference | ≤ 0.05° |
| Grade difference | ≤ 0.0001 (absolute ratio) |
| Signed curvature difference | ≤ 0.00001 m⁻¹ |
| Curvature-derivative difference | ≤ 0.0000001 m⁻² |
| Road width / cross-section edge position | ≤ 0.01 m |
| Terrain seam vertex height mismatch | ≤ 0.01 m |

Additionally require identical surface/marking profile identity, continuous texture/UV phase, matching terrain normals/no cracks, stable content IDs/no scenery relocation, and no weather/lighting/audio change caused solely by crossing the seam. Run numeric tests at multiple offsets on both sides of the seam, not only at the exact endpoints. Visual live testing remains mandatory.

## 6. Tile architecture and profiling contract

Tiles are spatial addressing/streaming units, not mutually exclusive biome objects. A tile may contain several independently composed layers: terrain/LOD, vegetation, rock/geology, water/coast, snow/ice, buildings/structures, landmarks/set pieces, roadside infrastructure and atmosphere/weather context.

Road segments, terrain render tiles, content cells and world-map cells have independent addressing. A coastal tile may contain beach, dunes, scrub, cliff, ocean and infrastructure where suitability permits. A mountain tile may contain forest, exposed rock, snow patches and landmarks. Do not force one biome label to own all content.

Each content descriptor requires suitability fields, compatible/prohibited neighbors, density/spacing, asset/geometry recipe, stable seed namespace, LOD/impostor, collision/occlusion, shadow, resource-cost record and quality fallback.

### Mandatory profiling methodology

Before locking tile dimensions, macro-field resolution, content density, view radius, LOD distances or per-family budgets, profile the actual Three.js/WebGL renderer on representative desktop and mobile browsers.

Profile isolated tiles and camera-visible mixed neighborhoods at low/medium/high quality:
- Lowland/empty terrain.
- Coast, beach, dune, cliff and ocean.
- Desert scrub, mesa and canyon.
- Forest at low/medium/dense canopy.
- Mountain slope, exposed rock and alpine snow.
- City residential, commercial and dense core.
- Transition mosaics.
- Landmark/set-piece zones.
- Mixed worst cases: city edge plus trees; forested mountain plus rock/snow; coastal cliff plus water and props.

Capture CPU generation time and allocation; geometry vertex/index bytes; material/texture counts and estimated bytes; draw calls; triangles; instances; shadow casters; tile activation latency and worst hitch; frame time; resource growth; disposal/reuse; and active tile counts by LOD. Use renderer.info for render/memory counters, explicit buffer/texture size accounting for estimates, performance.now for CPU/frame timing, and GPU timer-query extensions only when available and valid. Label unavailable GPU timing as unavailable; do not substitute estimates as measurements. Record browser, OS, device/GPU, viewport, DPR, quality tier, camera pose, seed, warm/cold cache and run duration.

Profile combined neighborhoods because draw calls, instancing, overdraw, transparency, shadows and occlusion are not purely additive. Use results to choose tile size, subdivision, content-cell density, prefetch, LOD thresholds and budgets. Do not lock any of those values from the existing 120 m road segment size or an unmeasured desktop/mobile assumption.

Performance targets remain 60 FPS on desktop/capable mobile and a stable 30 FPS fallback on lower-end mobile. These correspond to 16.7 ms and 33.3 ms frame budgets; they are targets, not measured baselines.

## 7. Streaming and visibility

At each update:
1. Query a spatial index for tiles intersecting the camera visibility envelope plus prefetch margin.
2. Reject tiles outside the camera frustum.
3. Select terrain/content LOD by screen-space error and distance.
4. Apply conservative landform/terrain occlusion.
5. Retain renderer-level object frustum culling.
6. Activate road, terrain and content layers independently.

Prefetch must use vehicle speed, camera direction, expected route, curvature and worst-case tile activation latency. A starting derivation is:
prefetch distance ≥ visible forward path distance + (maximum travel speed × measured worst-case activation latency) + safety margin.
This is a formula to populate from profiling, not a fixed radius.

Keep recently visible tiles briefly through camera sway and bends. Do not discard a tile merely because it is no longer road-adjacent. Do not render all detailed world tiles at once. Distant mountains, coastlines, skylines and landmarks need stable low-cost horizon representations.

## 8. Source audit findings incorporated

Verified source-level dependencies on the current architecture branch:

- src/track.js: road/snow/shoulder/edge/barrier/post/dash geometry is generated from station-Z rows and roadX/roadY; segment groups are positioned at roadX/roadY/Z without route-frame rotation. The 5,000 m ground plane is recentered around the player and updated as a road-relative surface. Forest terrain is generated per road segment. Sky/fog/ground colors and horizon placement are changed by environment theme; the horizon group is moved with route distance.
- src/camera.js: chase-camera X/Y/Z and look target use roadX, roadY and route distance as Z. It uses world-up and only adds special grade anticipation for the forest-mountain profile.
- src/game.js: player/NPC/pickup/effect transforms are built directly from roadX/roadY/station-Z. Cup heat initialization fixes an environment and activates a local road-pattern path. Heat ranking is shown before afterHeatResult() starts the next heat. This supports the recommended post-results transfer leg without changing RaceDirector's heat-end trigger.
- src/traffic.js, src/ai/NpcDriver.js, src/ai/NpcPlanner.js, src/race/RaceSim.js: simulation is route-distance/lane based, while rendering and road-query interfaces assume lateral X and forward Z. Preserve simulation and replace the road query/render transform boundary.
- src/EnvironmentScenery.js: coastline and cliffs are rebuilt relative to the current road point; city blocks and roadside props recycle in distance rings; environment compositions and opacity transitions are managed together. Persistent geographic features must be separated from road-relative infrastructure and pool slots.
- src/ForestTerrain.js: forest terrain is generated as road-relative patches and has approximately 180 m reach; it is not a complete regional terrain field.
- src/SnowWeatherSystem.js: ground drift samples road points and derives yaw from X/Z deltas; airborne flakes are camera-relative billboards. Wind exposure is currently sampled by route distance. The target must separate world-space wind/climate from camera-relative particle presentation.
- src/renderer.js and src/track.js: scene lighting is globally fixed; sky gradient/fog and ground color are environment-switched. World climate/altitude/weather should inform atmospheric presentation, while a global lighting model remains coherent across the map.
- src/bump-jump/BumpJumpRoadSystem.js, BumpJumpMountainPath.js, EnemyField.js, SemiDebrisField.js, JumpCamera.js, CollisionSystem.js and RoadPieces.js: hazard timing, enemies, collisions and jump phases are primarily route-local; B&J road pieces and jump-camera visibility/orbit calculations have direct Z/roadX assumptions. Preserve route-local gameplay and migrate geometry/camera presentation through the shared route frame. Do not rewrite the collision model into world-space.
- src/effects.js: effects store world XYZ supplied by call sites; update call sites to supply frame-transformed positions rather than teaching generic particle simulation about route geometry.
- src/hud.js: distance display is mode progress, not a world-coordinate consumer. Keep it bound to heat/run progress; do not expose world station as player distance.
- src/world/RoadFrameSampler.js: existing sampler is a useful compatibility scaffold but computes tangent/normal in X/Z only and uses world Y for vertical offsets. It must evolve to a full 3D rotation-minimizing frame before it can support arbitrary geographic routes, banking and crossfall.
- src/road/RoadPatternEngine.js and RoadPatternCatalog.js: current local road patterns are station-sampled and environment-weighted, with a limited heading envelope. Retain them as micro road grammar; they must not define macro map topology.
- Existing tests cover the legacy frame, distance-based WorldPlan, road patterns, environment composition and B&J rules. They do not yet validate a global map, arbitrary X/Z routes, full 3D frame roll, route graph connectivity, closed-loop seams, camera-visible road-free tiles or repeated world streaming.
- tests/frame-rate-budget-check.js is structural. It asserts a 12-segment road ring and adaptive-resolution behavior and exercises traffic object reuse; it does not measure real device frame time, GPU cost or heap growth. Existing Playwright smoke uses Chromium/SwiftShader and does not run complete races or certify visual world continuity.

## 9. Migration and rollback

Migrate in dependency order:
1. Add pure deterministic world-map data and top-down developer visualization; no gameplay consumer changes.
2. Add route graph, region cores, connector validation and capacity reports.
3. Upgrade route provider/frame to full 3D arc-length sampling while retaining a legacy straight-Z adapter.
4. Migrate road geometry and roadside hardware to the shared frame.
5. Migrate camera and player/NPC/traffic render transforms; retain route-local simulation and AI interfaces through adapters.
6. Migrate terrain, coastline, city, landmarks, water, weather, sky/lighting and tile streaming.
7. Integrate Endless canonical loop.
8. Integrate Cup event route and unscored transfer legs.
9. Integrate Bump & Jump route provider and specialized geometry/camera presentation last.

Use feature flags/provider selection for each migration layer. Keep the existing provider as a behavior-preserving fallback until its replacement passes targeted tests and live verification. Do not let two providers drive the same active object. Roll back only the affected layer/mode; do not discard the generated map or unrelated completed services. Remove compatibility code only after all consumers have migrated and regression coverage proves it unused.

## 10. Stage 1 closure checklist

Stage 1 may close only when:
- The branch source inventory has no remaining unexplained direct world-Z/station assumptions.
- Secondary weather, sky, lighting, diagnostics, effects, UI and all B&J render paths are documented.
- Cup's shared-network route strategy and transfer timing are recorded (this document).
- World coordinate, full 3D route frame and mode progress separation are specified.
- Capacity and map-bound derivation are data-driven.
- Seam tolerances and geometry validation are specified.
- Tile composition, profiling methodology and camera-visible streaming rules are specified.
- Seed/version/ID ownership, migration and rollback are fully documented.
- Automated, browser, profiling and user live-visual acceptance matrix is complete.
- Master plan, consumer map and execution log agree on the same decisions.

No tile dimensions, detailed content budgets, route curvature radius, map width or loop circumference are approved by this document. They require generator feasibility and renderer/device measurements in later implementation stages.
