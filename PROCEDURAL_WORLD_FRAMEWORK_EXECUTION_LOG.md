# Procedural World Framework — Stage Ledger

## Current status
- Stage 0 — Baseline and scope audit: COMPLETE (repository/source baseline inspected; consumer inventory continues in Stage 1).
- Stage 1 — Target architecture and acceptance specification: IN PROGRESS.
- Stages 2–8: NOT STARTED.
- No code implementing the new full-world framework has been written.
- No merge or production deployment has occurred for this project.

## Authority and direction
The approved direction is a geography-first procedural world framework shared by Cup, Endless and Bump & Jump. Each mode uses a route adapter and retains its existing gameplay rules. The world must contain a persistent coastline, city, southern desert, forested mountain and alpine snow region. The road is generated through the geography; it does not create or carry the geography.

## Baseline
- Repository: kvaldes84/Arcaderacer
- Baseline commit: 4b654543a98bfcc1c5d8dfa38ef856d49c1bb6f2
- Default branch: main
- Working architecture branch: architecture/procedural-world-framework
- PR #203: open, draft, unmerged; Coast → Desert implementation rejected by user during live visual verification.
- Prior corrective branch: fix/coast-desert-true-geographic-turn; do not assume it contains accepted gameplay implementation.
- Existing procedural-world foundation: RoadFrameSampler, GeographicRegionCatalog, GeographicTransitionCatalog and WorldPlan are present on main. They are a scaffold for continuity, not a global geographic map generator.
- Recorded baseline CI: App and game validation run 52205827588 — success; Source validation run 52205827600 — success. Playwright browser smoke covers title/menu navigation, current Endless transition boundaries, Cup preparation/countdown/results UI and Bump & Jump launches at desktop/mobile viewports. It does not run complete races or certify live geographic visual continuity.

## Stage 0 — Baseline and scope audit
### Inspected
- User-provided project instruction, game-design observations and road-feature master instruction.
- Repository metadata, branch list, open PRs and baseline workflow results.
- Existing world scaffold and tests.
- Track, road pattern engine/path, camera, game update/render path, traffic, environment scenery, forest terrain, snow weather, mode-specific Bump & Jump module inventory and CI workflows.

### Verified findings
- WorldPlan is distance/environment-cycle based; it does not generate geographic world footprints.
- Region catalog contains descriptors/affinities/elevation ranges, not generated map geometry or a global field.
- Road station currently maps to world Z. RoadPatternEngine supplies lateral/elevation samples, not a full X/Z geographic route.
- Track road, snow overlay and road-edge geometry are sampled in station-Z rows and lateral X offsets.
- Camera, player/NPC render positions, traffic and pickup/effect paths contain direct roadX/roadY/station-Z assumptions.
- RoadFrameSampler is present but does not yet govern all road and vehicle presentation.
- EnvironmentScenery contains opacity-based root transitions. Coastline geometry is rebuilt relative to the current road resolver, not fixed as a global world-space coastline.
- ForestTerrain is road-relative.
- Bump & Jump has dedicated road and mountain-path modules; its behavior must be preserved while it adopts shared world/route foundations.
- Existing automated tests passing does not establish live visual acceptance.

### Outstanding Stage 0/Stage 1 audit items
- Complete a line-by-line consumer map of Track, player/NPC, traffic, camera, pickups/effects, collision, terrain/scenery/weather and mode lifecycle.
- Identify every world-Z/station assumption, including secondary systems not yet enumerated.
- Establish measurable performance baseline and determine the available real-browser preview/live-test workflow.
- Reconcile the prior road-pattern specification's mode-exclusion language with the new approved requirement that all modes use the shared world framework, while preserving Bump & Jump gameplay isolation.

## Stage 1 — Target architecture and acceptance specification
### Verified mode findings (repository source)
- Cup has three heats and five racers. Three distinct environments are selected for a Cup; each heat sets one fixed environment and activates a road-pattern path for that environment.
- `RaceDirector` resolves marker eliminations and emits `heatEnd` when the elimination sequence leaves one winner (or the configured final marker resolves). `Game.handleHeatEnd()` records the result, then the heat-ranking flow leads to `afterHeatResult()` and the next heat.
- Cup currently changes its fixed environment at the next heat start; it does not drive a geographic connector between heat environments.
- Cup points, full rankings, tie-breaks and cumulative standings are owned by `CupState` and must remain intact.
- Endless currently rotates its five environments on a distance timer, with 640m transition distance, and is not a route around a generated map.
- The user has now specified that Endless should use a generated road-track loop through the world that can be traveled indefinitely. This supersedes the earlier no-loop constraint for Endless. Route station must remain monotonic; the spatial route closes seamlessly; no lap reset or finish is implied.
- The global foundation is shared world/geography/region/route-frame/streaming capability. Mode adapters provide route intent and lifecycle triggers; this is not a separate environment system per mode.

### Stage 1 design documents updated
- `PROCEDURAL_WORLD_FRAMEWORK_MASTER_PLAN.md` revised for the Endless closed-loop route and Cup heat-boundary geographic progression.
- `PROCEDURAL_WORLD_STAGE_1_MODE_ARCHITECTURE.md` added with the verified Cup lifecycle, Endless loop contract, shared transition contract, seed ownership, validation baseline and acceptance additions.
- `PROCEDURAL_WORLD_STAGE_1_CONSUMER_MAP.md` added with source-level route/world consumer inventory and migration responsibilities.
- `PROCEDURAL_WORLD_STAGE_1_MAP_DRIVEN_ROUTE_SPEC.md` added after the architecture review identified that a world descriptor plus closed loop was not sufficiently precise. It now requires a layered geographic map, region footprints/connectivity graph, road-suitability layer, macro/micro route planners, one loop through all five regions, explicit spatial connector stretches and a generator-backed top-down developer map.

### Remaining Stage 1 work
- Continue the full consumer inventory and coordinate dependency map across secondary render/effect/weather/diagnostic modules; the primary track, camera, game, traffic, race simulation/director, road pattern, scenery, terrain and Bump & Jump dependencies are now documented in `PROCEDURAL_WORLD_STAGE_1_CONSUMER_MAP.md`.
- Define numeric closed-loop geometry/terrain seam tolerances, minimum route variety requirements and performance budgets.
- Resolve the Cup route strategy: region-specific sections of the same global loop versus a deterministic event-specific continuous route through the same map. Both must transition via the shared spatial connectors after the sole-winner heatEnd event; do not assume the implementation until compared against heat length and result-screen pacing.
- Define map coordinate scale/extent and field resolution strategy from world circumference, camera scale and browser performance rather than arbitrary values.
- Finish the map/route feasibility algorithm, top-down developer map specification, full consumer audit, numeric acceptance tolerances and migration/rollback plan. Existing `frame-rate-budget-check.js` asserts a 12-segment ring and a 60 FPS adaptive-quality target, but it is not a measured device benchmark. No real desktop/mobile frame-time, draw-call or heap baseline is currently recorded.
- Define Cup transition presentation timing. Current interpretation is that the heat stays in one selected region during elimination and the shared geographic transition advances after `heatEnd` establishes the sole winner. The user must clarify whether the connector is driven after the winner is decided before the next heat flow, or presented as the next heat's opening route.
- Complete seed ownership, migration/rollback plan, and automated/browser/live acceptance matrix before any new world-generation implementation.

## Mandatory stage gates
See the master plan for all Stage 0–8 objectives and acceptance criteria. No stage may be skipped or marked complete without evidence. Live visual acceptance is a separate required gate; no merge/deploy before it.


## Stage 1 — Route capacity and tile profiling expansion
- Added PROCEDURAL_WORLD_STAGE_1_TERRAIN_TILE_AND_CAPACITY_SPEC.md.
- Corrected the earlier provisional map-scale proposal: 10–12 km map width and 24–30 km circumference are not accepted as locked values because they were not derived from Cup capacity and transition geography.
- Verified current Cup ruleset source: five racers, three heats, five marker intervals (aliveAfterMarker [5,4,3,2,1]), one game mile per marker. Current heat marker progression is therefore 8,046.7 m; approach/runout and connectors are additional.
- Every selectable environment must support a complete current-format Cup heat unless selection policy changes.
- Expanded road constraints into context-sensitive road classes, grade/vertical geometry, speed-aware curvature, width/cross-section, terrain feasibility and roadside envelopes.
- Added composable tile taxonomy and mandatory profiling across isolated tile types, LODs and mixed camera-visible neighborhoods. Tile size, density, streaming radius and content budgets remain unapproved until actual renderer/device profiling.
- Specified camera-frustum visibility, distance/LOD, conservative occlusion and route-aware prefetch. Visible non-road tiles must render; road adjacency is not a visibility criterion.
- No gameplay code changed. No merge or deployment. Stage 1 remains in progress pending remaining consumer audit, profiling methodology completion, route/map sizing calculations and acceptance matrix.
