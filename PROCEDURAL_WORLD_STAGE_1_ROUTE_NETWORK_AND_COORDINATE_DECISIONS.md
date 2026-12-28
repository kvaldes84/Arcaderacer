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


## 11. Deterministic identity, seed ownership and generation order

A world instance owns a world seed and generator/schema version. The world descriptor is immutable after generation; mode sessions select routes and content policies over that descriptor rather than mutating its geography.

Use domain-separated deterministic seeds:
- World seed + generator version: macro geography, coastline, elevation, climate and region layout.
- Stable region ID: region-specific feature families and connector candidate generation.
- Route seed + stable route/segment ID: macro route and local road-pattern composition.
- Tile seed: world seed + generator version + tile coordinates + layer/content-family namespace.
- Feature seed: world seed + stable feature ID + content-family namespace.
- Cup event seed: selected three-region order and deterministic event route; derive each heat and transfer leg from stable heat/connector IDs.
- Endless loop index: encounter/traffic variation only; it must not move persistent world features.
- Bump & Jump run seed: hazard/enemy scheduling, independently from the world generator stream.

Never use one sequential random stream for the whole world. A change to tree placement must not reshuffle the coastline, road route, city blocks or Cup environment selection.

Stable identity rules:
- World identity includes the seed and generator/schema version.
- Region, connector, route segment, landmark and content feature IDs are deterministic and independent of generation order.
- A tile key includes world ID, spatial coordinates, content layer and LOD. Pool-slot index is never part of a persistent content ID.
- Content placement is order-independent: deriving tile B before tile A must not change either result.
- All LODs derive from the same canonical feature identities so changing LOD does not reroll the landscape.
- Generator-version changes are explicit; do not claim that a new generator reproduces an old world unless compatibility is actually preserved.

The world seed may be reused across modes within a world instance. Persisting one identical generated map across separate launches is not currently a product requirement; that choice remains a future save/profile policy, not a reason to couple world generation to a mode seed.

## 12. Full source sweep — additional findings

The wider source sweep found further station-relative content and transient world-axis dependencies:

- DesertComposition, ForestComposition and SnowComposition all allocate scenery slots in distance/station rings. Their current object positions are generated from road points and road yaw. These are reusable composition recipes, not persistent map placement. Their profiles and geometry families may be retained, but placement must be driven by stable world tile/content IDs.
- ForestComposition also applies shader wind to vegetation. Wind direction/strength must eventually come from spatial exposure/weather fields; shader animation may remain a presentation layer.
- SnowComposition owns the SnowWeatherSystem and supplies wind exposure by route distance. This resolver must be replaced by spatial world sampling. Its lake/shore/rock/tree slots must become world anchored where they represent geography.
- Desert, Forest and Snow composition profiles are currently sampled by distance from a composition origin. They can inform content style but cannot remain the authoritative source of region boundaries or geographic feature identity.
- BumpJumpDestructionController advances detached shards and sparks along world Z. On a curved route, transient debris must receive initial world velocity/orientation from the route frame and then continue in world space; it must not keep treating global +Z as road-forward.
- VehicleBreakup uses local model Z to identify front/rear vehicle parts and wheels. Those are vehicle-local geometry semantics and should remain unchanged. Only the detached pieces' world transform/initial velocity needs route-frame conversion.
- RoadPieces contains station-Z geometry for specialized B&J road features. Keep its hazard and gap scheduling route-local; orient its rendered geometry using the shared route frame.
- RoadExperienceCatalog and RoadPatternPath are road-experience/profile helpers, not geographic world providers. Their pattern-cycle distance remains subordinate to route intent.
- RaceDirector, RaceSim, LockedIn, CupState, TimeBank, difficulty progression, score/high-score services and HUD primarily consume gameplay distance. They should remain route-local and must not be converted to world XYZ.
- Physics, input, gamepad, menu navigation, vehicle catalog/model geometry and vehicle selection did not reveal a need for geographic world coordinates in their gameplay responsibilities. Vehicle mesh front/rear axes remain local model space.
- Main and renderer setup own application/scene boot and global rendering resources. The scene renderer's fixed lighting and camera configuration require world-presentation integration, but menu/showcase cameras and vehicle showroom geometry are separate from the racing route and should not be routed through the world frame.

The remaining direct station-Z assumptions are concentrated in Track, Game, Traffic, scenery compositions, ForestTerrain, SnowWeatherSystem, Bump & Jump road pieces, Bump & Jump jump camera and transient B&J destruction effects. The route-local simulation modules are intentionally not treated as defects.

## 13. Stage 1 test and evidence matrix

| Area | Automated acceptance | Browser / profiling evidence | User live verification |
|---|---|---|---|
| World generation | Required region anchors, spatial relationships, climate/elevation invariants, deterministic seed/version, invalid-seed rejection | Developer top-down map generated from the same descriptor | Map geography reads as one coherent place |
| Cup capacity | Ruleset-derived heat length; all five cores meet capacity; changing marker/ruleset data recalculates capacity without world-generator edits | Capacity report for each generated seed | Each selected environment supports a full heat without premature region exit |
| Cup route graph | Enumerate all 60 ordered three-environment selections (5P3); each accepted world can plan a continuous route with valid connectors | Inspect route and connector overlays on the generated map | Travel between heats feels like real geographic movement |
| Cup lifecycle | heatEnd alone triggers result flow; connector does not award score/points or advance markers; heat distance starts at core entry | Browser walkthrough of result → transfer → countdown | Transfer is controllable, unscored and does not disrupt the ranking screen |
| Endless loop | Periodic world sampling; monotonic simulation station; seam tolerances; multiple repeated traversals; deterministic reconstruction | Browser route trace, tile counts, memory/resource trend and frame-time capture | No visible seam, teleport, scenery shift or repetitive short-loop feel |
| Route geometry | Full 3D frame orthogonality/handedness, grade, curvature, bank, crossfall, road-width and terrain-clearance constraints | Road/terrain debug overlays and camera-view capture | Road feels readable and connected at racing speed |
| Tile composition | Suitability, neighbor compatibility, deterministic content IDs, no invalid placements | Isolated tile and mixed-neighborhood profile per LOD/quality tier | No biome clutter, mismatched props or abrupt density boundaries |
| Visibility/streaming | Road-free visible tile inclusion, off-frustum detail rejection, conservative occlusion, prefetch bounds, LOD edge continuity | Actual renderer counters, CPU/GPU timing where available, allocation/resource trends | No missing scenery or tile/LOD popping through bends and camera sway |
| Bump & Jump | Existing hazard, enemy, jump, collision and destruction tests remain unchanged; route-frame adapters are tested separately | Browser mode smoke and visual inspection | B&J gameplay remains unchanged while geography follows the route |
| Regression/lifecycle | Start, restart, pause/resume, return-to-title, mode-switch and resource-disposal tests | Desktop and mobile browser smoke; long-session repeated-loop run | User tests the first complete migrated journey and each mode at designated gates |

All 60 ordered Cup environment triples are required because selection is three distinct environments without replacement and order affects connector feasibility. A world seed is not accepted merely because one randomly sampled Cup order works.

## 14. Evidence boundaries

- Source inspection proves code relationships, not runtime behavior.
- Unit/invariant tests prove deterministic logic and numerical constraints, not immersion.
- Chromium/SwiftShader smoke is useful for interaction/regression but does not represent a physical mobile GPU.
- Renderer counters and estimated buffer bytes are not a substitute for measured GPU time or device memory.
- Profiling results must name the actual device/browser and distinguish measured values from estimates.
- AI-generated driving simulations are not a substitute for user live gameplay verification.
- No feature is visually accepted until the user has driven the required preview/live build and confirmed the intended experience.


## 15. Existing test-suite dependency audit

The existing tests encode both reusable gameplay invariants and legacy presentation assumptions. They must not all be deleted or blindly preserved.

**Tests that currently encode the legacy environment-transition model**
- environment-transition-controller-check validates distance-boundary transition windows.
- environment-transition-scenery-check validates outgoing/incoming environment-root visibility and staged handoff.
- browser-smoke explicitly drives the five distance-based environment boundaries and expects the old transition controller.
- world-plan-check validates the five-entry distance/environment cycle and transition weights.

These remain useful baseline regression tests until the old path is removed. At migration, replace their presentation assertions with spatial region-field, connector-route, persistent-landmark, climate-progression and camera-visible geography tests. Retain any independent deterministic validation that remains applicable.

**Composition tests that encode road-distance placement**
- desert-composition-check, forest-composition-check and snow-composition-check verify distance-ring slot counts, road-relative transforms and same-distance reset determinism.
- Their geometry/profile and deterministic behavior assertions may be retained, but placement assertions must migrate to stable world tile/content IDs, spatial suitability, order-independent generation and pool-slot independence.

**Route-frame and road-system tests**
- road-frame-sampler-check currently verifies a straight route and a shallow X/Z curve; it does not exercise 3D tangent, vertical curvature, transported frame, banking, crossfall, closed-loop periodicity or seam tolerances.
- road-pattern-engine-check validates local pattern curvature/grade/profile weighting and legacy camera behavior. Retain it as micro-pattern and compatibility coverage; add macro corridor feasibility and world-route integration tests separately.
- road-system-check contains B&J station-Z road-zone and road-piece behavior. Preserve those gameplay invariants while testing the new geometry adapter independently.
- frame-rate-budget-check checks a fixed 12-segment road ring, adaptive resolution and traffic-object reuse. It is not a tile benchmark and should not be expanded into a fake performance claim.

**Bump & Jump regression tests**
- bump-jump-destruction-check includes assumptions about debris movement in world Z and camera focus. Preserve destruction timing, impact behavior, cleanup and camera-focus choreography; adapt transient debris initial velocity/orientation to the route frame.
- bump-jump-jump-check verifies jump camera phases and assumes the current straight-Z chase pose. Keep phase/FOV/blend assertions and add curved/graded route-frame camera cases.
- bump-jump-mountain-road-check validates the current distance-sampled mountain elevation provider. Retain B&J gameplay elevation behavior while routing its presentation through the shared provider.
- road-pieces-check and road-hazard-planner-check validate B&J gap/clear-line and hazard feasibility. Their station-local scheduling remains valid.

**Simulation and product tests**
- locked-in-simulation, race simulation/director, scoring, high-score, physics, input, vehicle geometry and selection tests mostly assert route-local gameplay or vehicle-local geometry. They should remain unchanged unless a narrowly scoped adapter contract requires a test addition.
- Tests for front/rear vehicle part identity use vehicle-local Z and must not be converted to world-route coordinates.

The migration must preserve route-local tests and add new presentation tests; it must not weaken gameplay coverage merely because the renderer coordinate model changes.


## 16. CI, browser smoke and live-preview workflow

Current tracked automation was inspected:

- app-validation.yml runs on pull requests and pushes to main. It checks JavaScript syntax, runs npm test, installs Playwright Chromium and runs tests/browser-smoke.js.
- validate.yml runs syntax, local-import validation and npm test on pull requests to main. It does not run the browser smoke.
- The browser smoke starts a local HTTP server and launches headless Chromium with SwiftShader. It is automated browser regression coverage, not a public preview build and not a physical-device test.
- The tracked workflow directory contains no GitHub Pages deployment workflow and no pull-request preview deployment workflow.
- README documents the GitHub Pages production game, but the repository connection does not expose the Pages source setting. Therefore the current production Pages deployment mechanism and a safe branch-preview URL are not verified by this audit.

Operational consequence:
- PR CI can provide syntax, test-suite and automated browser smoke evidence.
- A user live visual gate still requires a non-production preview path. Before the first geographic vertical-slice live test, define and verify a safe preview deployment that cannot replace the production game.
- Do not repurpose or overwrite the production Pages site for preview testing. Do not use Cloudflare for game hosting or preview.
- This is a later delivery-workflow prerequisite, not a reason to weaken the live visual gate.

## 17. Branch freshness and code-scope verification

The architecture branch was behind main by two commits, both adding audio assets. The branch was updated with a merge commit that preserves the seven architecture documents and includes the current main tree. No source-code changes were introduced by that merge.

The branch remains a documentation-only architecture effort. The comparison against the common baseline lists only the architecture documents; no gameplay source, assets, tests or workflows were changed by the Stage 1 documentation work.


## 18. Region placement and connector-graph coverage contract

### 18.1 Relative geographic placement

The generator must produce a coherent coastal mountain region, not five disconnected scenery islands:

- Coast: a persistent shoreline along a meaningful edge/arc of the landmass, with ocean, beach/backshore, dunes or cliffs, coastal scrub and inland coastal hills where geography supports them.
- City: on a plausible lowland/coastal plain, estuary or sheltered basin with connected urban fringe and transport corridors. It must have a recognizable core, suburbs and outskirts rather than a roadside row of buildings.
- Desert: in the southern portion of the generated map, with arid lowlands/uplands and suitable mesas, canyons or exposed rock. Its climate and geology must be supported by the world fields.
- Forested mountain: an interior mountain arc/range with foothills, forested slopes, valleys, ridges and at least one drivable ascent/descent corridor.
- Alpine snow: high-elevation terrain within that mountain system. Snowfield/alpine rock occupies the upper elevation/climate zone; subalpine and montane forest form the lower belt. Snow must not be an isolated white biome tile directly adjoining unrelated lowland.

These are relative placement and ecological constraints, not fixed coordinates or a single hand-authored map orientation. Shape, coastline, ridge direction, city position, valleys and landmark placement may vary deterministically by seed.

### 18.2 Connector corridor families

Every generated connector is a spatial corridor with its own landscape sequence. Candidate families include:

| Connection intent | Required intermediate landscape examples |
|---|---|
| Coast ↔ City | Backshore/coastal lowland, estuary or coastal plain, transport/industrial fringe, suburbs, urban approach |
| Coast ↔ Desert | Coastal scrub, inland coastal hills, dry foothills, arid coastal plain/upland |
| Coast ↔ Forest | Coastal lowland, countryside, wooded foothills, forest valley |
| City ↔ Forest | Urban fringe, suburbs/countryside, rural upland, wooded foothills, forest valley |
| City ↔ Desert | Urban/industrial fringe, southern lowland, dry grassland, arid scrub |
| Forest ↔ Alpine Snow | Montane forest, upper forest, subalpine woodland, alpine transition, snow/rock core |
| Alpine Snow ↔ Forest descent | Alpine pass/upper slope, subalpine forest, montane forest, forest valley |
| Forest ↔ Desert | Forest valley, dry foothills, dry grassland, arid upland |
| Alpine Snow ↔ Desert | Mountain descent, forested valley, dry foothills, arid upland, desert |
| Desert ↔ Coast | Desert margin, arid lowland, coastal dryland, dunes/coastal scrub, shoreline approach |

A generated graph need not create a unique direct road for every row or every region pair. It must provide a physically and geographically valid path between every ordered pair of required region cores. Reverse travel is represented by a validated directed edge/profile; do not assume a steep ascent is automatically a safe descent in reverse.

### 18.3 Graph validation and route search

For every accepted world seed:
- All five required region cores are present and connected to the road network.
- The directed core/connector graph is strongly connected for the five required region identities, or otherwise proves equivalent reachability for every ordered core pair.
- Every one of the 60 ordered Cup triples (5P3) can be assembled into one continuous event route.
- Every route uses valid connector sequences and respects terrain/grade/curvature/visibility constraints.
- The selected heat core is explicitly identified; transit through another environment does not silently count as that environment's heat.
- No route plan requires a teleport, a hard environment switch, a road through prohibited terrain or a visible player-choice fork.
- Connector candidates have stable IDs and deterministic cost/quality scores. The planner can select alternatives without changing the world seed or moving persistent landmarks.
- Endless has a validated canonical cycle through all five cores. It may use a different connector selection from Cup but uses the same generated map and road network.

The route planner should use constrained graph search/multi-objective scoring rather than a hard-coded five-environment sequence. Candidate scoring should account for geographic plausibility, road feasibility, route length, transition readability, landmark composition, driving rhythm and connector reuse. The generator rejects a seed when the graph cannot satisfy both Endless closure and all Cup route-order requirements.


## 19. Lifecycle and generation flow diagrams

### Cup heat and transfer lifecycle

```mermaid
flowchart TD
    A[Heat core entry] --> B[Normal countdown]
    B --> C[Active elimination heat]
    C --> D[RaceDirector resolves sole winner]
    D --> E[Record heat result]
    E --> F[Existing heat-ranking screen]
    F --> G{More heats remain?}
    G -- No --> H[Final Cup standings]
    G -- Yes --> I[Player continues]
    I --> J[Controllable unscored connector leg]
    J --> K[Next selected heat core entry]
    K --> B
```

The connector is not part of either heat's marker distance. The event/world route station advances through it; heat-local distance begins at zero at the next core entry.

### World-to-route generation pipeline

```mermaid
flowchart TD
    A[World seed and generator version] --> B[Deterministic world descriptor]
    B --> C[Geographic fields and region footprints]
    C --> D[Region and connector graph]
    D --> E[Road suitability and terrain constraints]
    E --> F[Macro route planner]
    F --> G[Route capacity and topology validation]
    G --> H[Micro road-shape planner]
    H --> I[3D arc-length route and road frames]
    I --> J[Endless canonical loop]
    I --> K[Cup event route assembly]
    I --> L[Bump & Jump constrained route adapter]
    B --> M[World-space tile/content streamer]
    I --> M
    M --> N[Camera-visible terrain, content and atmosphere]
```

A route is not accepted before its geographic topology and capacity pass validation. Rendering is downstream of the world descriptor and route plan; it must not invent or move geography to accommodate the road.
