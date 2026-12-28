# Procedural World Framework
## Master architecture and staged execution plan

**Status:** Stages 0–3 complete; Stage 4 geographic route planner in progress (Stage 4D quality profiling and corrections).  
**Target:** All game modes use one deterministic procedural geographic-world foundation and mode-specific route adapters.  
**Production baseline:** `4b654543a98bfcc1c5d8dfa38ef856d49c1bb6f2`  
**Working branch:** `architecture/geographic-route-planner`

---

## 1. Product direction

Arcade Racer will evolve from a road-first environment presentation model into a **geography-first procedural racing-world framework**.

The generator creates a coherent geographic world containing, at minimum:

- A persistent coastline and ocean.
- A city in a geographically plausible lowland or coastal basin.
- A southern arid/desert region.
- A forested mountain range with climbable and descendable slopes.
- A high-altitude snowy/alpine region, normally above the forest belt.

These are connected parts of one world, not five unrelated environment packages. The forest should form a plausible elevation/vegetation belt around the snowy mountain where the generated climate and terrain support it. The coastline follows the generated landmass. The city, desert, mountain, valleys, water and major landmarks have persistent world-space locations.

The road is generated **through** that geography. The road does not create the geography, and the environment is not switched around the road.

This is not a photorealistic open-world conversion. It is a procedural geographic model plus a streamed playable representation, designed for a stylized browser arcade racer and a no-cost development approach.

All modes must consume the shared world-generation foundation. They retain separate gameplay rules and may use different route constraints.

## 2. Locked design principles

1. **World first, route second, presentation third, mode rules alongside.** Geographic data is the source of truth.
2. **One coordinate contract.** Route station (distance traveled) is not world position. All route-following render systems use the authoritative route frame/provider.
3. **Persistent geography.** Coastlines, city districts, mountain ranges, lakes and major landmarks are anchored in world coordinates. They approach, pass, recede and become occluded through actual movement.
4. **Spatial transitions only.** Region boundaries are gradual geographic/ecological fields. Whole environment roots must not be faded as a substitute for real spatial continuity.
5. **Determinism.** A world seed and stable content IDs reproduce the same world and routes. Separate deterministic sub-seeds allow controlled variation without changing unrelated systems.
6. **Shared foundations, isolated mode behavior.** Cup, Endless and Bump & Jump use the same world and route contracts but retain their own rules, hazard systems, scoring and pacing.
7. **No unnecessary open-world rendering.** The macro world is lightweight data. Detailed geometry and instances are streamed only around and ahead of the player.
8. **No conventional fixed-track conversion.** Preserve the procedural racing identity. Endless specifically uses a generated closed-loop route through the persistent world, with monotonically increasing simulation distance and no finish, forced stop, teleport, lap reset or mandatory lap presentation. Do not introduce player-choice forks or fixed handcrafted courses.
9. **No handling redesign.** Vehicle physics and collision behavior remain unchanged unless a separately approved requirement makes a narrow adaptation unavoidable.
10. **Evidence-based completion.** Code, automated tests, browser checks and live visual acceptance are distinct gates. Never claim visual acceptance from automated checks.

## 3. Geographic model

The world model is logically divided into the following data layers. They may be implemented as small independent modules; this is not a mandate for one monolithic manager.

### 3.1 World descriptor

A deterministic world descriptor owns:

- World seed and generator version.
- World bounds / macro-cell addressing.
- Landmass identity and coastline contours.
- Elevation and slope fields.
- Hydrology and drainage / valley structure where needed.
- Climate bands and environmental fields.
- Major region footprints and allowed adjacency.
- City footprint, districts and approach corridors.
- Mountain range, foothills, passes, valleys and alpine summit zones.
- Persistent landmarks and stable world IDs.

The generator must produce all required anchor regions in every valid world seed. Variation changes their shape, location, scale and detail—not whether a required region exists.

### 3.2 Geographic fields

The world must expose renderer-independent samplers for:

- Ground elevation and local slope.
- Region / biome influence.
- Temperature and altitude-related climate.
- Moisture / aridity.
- Water presence, shoreline distance and water level.
- Vegetation suitability and density.
- Geology / rock family.
- Urban footprint and district identity.
- Wind exposure and weather suitability.

Fields must be continuous where the real world would be continuous. Discrete labels may be derived from continuous fields for asset selection, but must not create visible hard seams.

### 3.3 Region graph and valid adjacency

A directed, data-driven region graph defines valid geographic connections and route intents. It must support multiple valid connections where geography allows them, rather than hardcoding one universal environment cycle.

Initial region families include:

- Coastal beach / backshore / dunes / coastal scrub / headland.
- Coastal lowlands / countryside / foothills.
- Urban core / industrial district / suburbs / urban fringe.
- Southern desert scrub / arid upland / mesa / canyon / dry foothills.
- Forest lowlands / wooded foothills / montane forest.
- Subalpine forest / alpine transition / snowy summit / mountain pass.
- Mountain descent / forest valley / lower lowlands.

Adjacency must be validated against elevation, climate, hydrology and geography. For example, a tropical beach cannot directly adjoin a high alpine summit without plausible intervening terrain and climate zones.

The current Coast → Desert → Forest → City → Snow → Coast order may remain a useful authored route preference, but it is not the world topology and must not be treated as the only possible graph.

### 3.4 Persistent geographic anchors

Major geographic features have stable world coordinates and identities. They are not parented to the current road or recycled road-segment slots. Their rendered detail may be streamed, but their geographic identity and location remain stable.

## 4. Route model

### 4.1 Coordinate contract

The route system must distinguish:

- **Route station S:** monotonically increasing distance traveled along the road.
- **World centerline P(S):** world-space position (X, Y, Z).
- **Tangent T(S):** normalized forward direction.
- **Lateral normal N(S):** normalized sideways direction, orthogonal to T(S).
- **Grade(S):** vertical change per unit route distance.
- **Heading(S):** world-space route orientation.
- **Curvature(S):** heading change per unit route distance.
- **Lateral offset L:** simulation-space lane/player offset from the route centerline.

A road-attached world point is derived from the route frame and lateral/vertical offsets. Road mesh cross-sections, shoulders, markings, barriers, roadside furniture, player, NPCs, traffic, pickups, effects and camera must agree on this contract.

### 4.2 Geographic route planning

The route planner consumes the world descriptor and region graph. It selects a continuous route through terrain that is actually drivable.

It considers:

- Region connectivity and destination intent.
- Elevation, slope and maximum sustainable grade.
- Road curvature and curvature continuity.
- Mountain passes, ridges, valleys and canyon constraints.
- Coastline setbacks, bridges and urban access.
- Terrain collision / cut-fill tolerance.
- Sight distance and camera readability.
- Driving rhythm, passing opportunities and arcade fairness.
- Mode-specific route length, difficulty and content constraints.

Macro route decisions determine where the road travels geographically. Local road-pattern building blocks determine the driving rhythm within those constraints. Local road patterns must not override geography or create impossible terrain intersections.

### 4.3 Endless closed-loop continuity

Endless uses a generated, continuous closed-loop road route through the persistent geographic world. This supersedes the earlier no-loop constraint for Endless. The world route must visit all required geographic identities through valid connectors and close seamlessly at its origin. Simulation route station remains monotonically increasing; only world-space sampling is periodic over the generated loop length. The loop has no finish, forced stop, teleport, route-station reset, lap reset or mandatory lap presentation. The route must be sufficiently long and varied to avoid a short repetitive circuit. Its circumference is selected from gameplay variety, environmental visibility, camera range, performance and repetition tolerance—not guessed in advance. Stable landmarks remain anchored to the world; deterministic route/traffic encounter variation may use the loop index without moving the geography. Repeated traversal must not accumulate coordinate drift, leak pooled objects or reset scoring/difficulty progression.

### 4.4 Route generation modes

The shared route provider supports constraints, not duplicated road engines:

- Cup: deterministic event/heat seeds and the current three-heat, five-racer elimination and cumulative-scoring rules are retained. Three distinct environment/region intents remain selected for the Cup provisionally, one per heat. The heat remains in its selected region while elimination is active; the heat-winner/heatEnd lifecycle governs advancement toward the next heat's geographic route intent. The transition must use the shared spatial world system, not a fixed-environment package swap. Recommended timing is after the existing heat-ranking screen: the player drives an unscored, controllable connector leg before the next heat countdown. Heat-local marker/scoring distance resets at the next core entry; event/world route station continues through the connector.
- Endless: one generated closed-loop route through the persistent world and valid region graph; simulation distance continues monotonically over repeated circuits, with no finish or lap reset.
- Bump & Jump: uses the shared world and route coordinate foundations while retaining its specialized road pieces, hazards, enemy logic, jump rules and collision behavior. Its route may be constrained to a selected environment/region where needed.

A shared world does not require all modes to use identical route lengths, pattern weights, road pieces or pacing.

## 5. Streaming and presentation

The world descriptor is not itself a giant rendered mesh. A bounded streamer creates the playable representation around the route and camera.

Responsibilities include:

- Terrain tiles / patches and LOD.
- Road segments and road-attached infrastructure.
- Biome-appropriate vegetation and geology.
- City blocks, skyline and distant silhouettes.
- Persistent landmarks with approach / pass / recede / occlusion behavior.
- Water and shoreline geometry.
- Weather and environmental effects.
- Lighting, fog, atmosphere and surface treatment.
- Stable IDs and deterministic reconstruction when pooled objects are reused.

Use bounded pools, shared materials, instancing where suitable, deterministic tile seeds and no per-frame allocation in hot sampling paths. Geographic tile size must be chosen from visual scale, camera visibility, terrain sampling and performance evidence—not copied blindly from the existing 120 m road-segment size.

Environmental appearance is derived from geography, altitude, climate and local conditions. Snow line, snow accumulation, wind exposure, precipitation, fog and surface states must agree with the world model.

## 6. Game-mode integration boundaries

The world generator and route frame are shared services. Game modes are consumers through explicit adapters.

- Preserve Cup scoring, elimination, heat flow, three distinct environment selections across its three heats (provisional), and deterministic restart behavior. Use the shared world transition capability at the heat-winner lifecycle boundary; do not change marker timing or winner logic.
- Preserve Endless distance progression and uninterrupted forward play on a generated closed-loop world route. Route station never resets when the world-space path closes.
- Preserve Bump & Jump hazards, enemies, semi behavior, jump, destruction, scoring and its specialized road-piece behavior.
- Preserve vehicle physics, collision envelopes and input behavior.
- Keep mode-specific reset/start/return paths deterministic and clear world/route state correctly.
- Do not deploy or modify Cloudflare. Game deployment remains GitHub Pages.

If a legacy system cannot safely consume the new route frame immediately, use a behavior-preserving adapter and migrate it deliberately. Do not maintain two competing sources of truth indefinitely.

## 7. Staged project plan and mandatory gates

### Stage 0 — Baseline and scope audit
**Status: COMPLETE (repository and source baseline; full consumer inventory to be finalized in Stage 1).**

- Inspect project instructions, game-design observations and road-system specification.
- Inspect current main branch, open PRs, branches, world/road/scenery/mode systems, tests and deployment workflows.
- Record baseline commit, existing automation results and known rejected work.
- Map all current assumptions that route station equals world Z.
- Identify mode-specific route providers and integration risks.

**Completion evidence:** repository state recorded; source and test architecture inspected; current world scaffold distinguished from the proposed full map framework.

### Stage 1 — Target architecture and acceptance specification
**Status: COMPLETE.**

- Complete dependency/consumer inventory for road geometry, player, camera, NPCs, traffic, pickups, effects, scenery, terrain, weather, collision and mode lifecycle (see `PROCEDURAL_WORLD_STAGE_1_CONSUMER_MAP.md`).
- Define world descriptor, geographic fields, region graph, persistent anchors, route-frame API, geographic route planner, closed-loop Endless route model, streaming, LOD and mode adapters.
- Define the generated closed-loop Endless route, including world-space seam closure, monotonic route station, region coverage and repeated-traversal streaming.
- Define world-seed and route-seed lifecycle, determinism/versioning and save/replay implications.
- Define migration sequence, rollback strategy, performance budgets and automated/live acceptance criteria.
- Explicitly identify systems retained, adapted and replaced.

**Gate:** architecture review and testable specification complete before implementation.

### Stage 2 — Geographic world foundation
**Status: COMPLETE — deterministic geographic data foundation and invariant tests pass.**
- Implement deterministic world descriptors and macro-cell coordinates.
- Generate required coastline, city, southern desert, forested mountain and alpine snow identities in every valid seed.
- Implement continuous terrain/elevation, coastline/water, climate and region fields.
- Implement and validate geographic adjacency and mandatory anchor-region invariants.
- Add deterministic generation and multi-seed invariant tests.
- Current implementation specification: PROCEDURAL_WORLD_STAGE_2_GEOGRAPHIC_WORLD_FOUNDATION.md.
- Current code is in draft PR #204; no gameplay mode switches to the new world yet.

**Gate:** repeatable world data; required regions present; geographic and climate relationships valid; no rendering dependency in core generation.

### Stage 3 — Authoritative route-coordinate and terrain foundation
**Status: COMPLETE — merged into main through PR #204; camera framing visually accepted.**
- Current detailed specification: `PROCEDURAL_WORLD_STAGE_3_ROUTE_FRAME_AND_ROAD_GEOMETRY_SPEC.md`.
- Implement the authoritative route-frame/provider contract.
- Separate route station from world-space position throughout the new route API.
- Implement route sampling, tangent/normal, heading, grade and curvature with numerical continuity.
- Build road cross-sections from the route frame.
- Audit and adapt road surface, shoulders, markings, barriers, posts and segment recycling.
- Preserve legacy straight-Z providers through explicit compatibility adapters.
- Keep physics state in route/lateral coordinates where possible; transform only presentation coordinates unless a necessary physics migration is separately justified.

**Gate:** geometric continuity, road width, normals, frame orthogonality and legacy provider regression all pass.

### Stage 4 — Geographic route planner (IN PROGRESS)
- Stage 4 specification: `PROCEDURAL_WORLD_STAGE_4_GEOGRAPHIC_ROUTE_PLANNER_SPEC.md`.
- Stage 4A defines deterministic route requests, explicit feasibility limits, Cup heat-capacity requirements, all 60 ordered Cup triple connectors, 12 unique Endless cycle candidates and per-region capacity reports.
- Stage 4B builds deterministic terrain-aware A* corridors, five region-core roads and all 20 directed connector roads; it rejects incomplete networks and undersized core capacity.
- Stage 4C now assembles a canonical Endless loop with Hermite-blended joins, post-blend Cup capacity validation and a closed RoadFrameTable with verified position/tangent/lateral seam. Stage 4D multi-seed profiling remains.
- Implement valid region-graph traversal and macro route intent.
- Generate drivable routes through the world using terrain, elevation, curvature, sight-distance and gameplay constraints.
- Integrate local road-pattern building blocks without allowing them to violate macro geography.
- Implement deterministic route generation and the seamless closed-loop Endless route through the generated world.
- Add route quality tests over many deterministic seeds.
- Ensure routes visibly climb and descend the forest mountain and connect to the alpine region where the chosen route intends to do so.

**Gate:** generated routes remain continuous, drivable, geographically plausible and repeatable.

### Stage 5 — World streaming and environmental presentation
- Implement bounded geographic tile/patch streaming, stable world IDs, deterministic reconstruction and LOD.
- Integrate terrain, coastline, ocean, city, desert, forest, mountain, snow, vegetation, geology and landmarks.
- Ensure features remain world-anchored while roadside infrastructure follows the route frame.
- Integrate altitude/climate-driven weather, snowline, wind, precipitation, visibility and road-surface treatment.
- Remove fade-based environment package transitions from any path migrated to the world system.
- Measure draw calls, active instances, geometry rebuilds, memory and frame time.

**Gate:** coherent visual journey without crossfade shortcuts, visible seams, floating objects or unbounded allocation.

### Stage 6 — Shared game-mode adapters
- Integrate Cup with deterministic world and route seeds, preserving the three-heat elimination lifecycle and adding shared spatial heat-to-heat geographic progression.
- Integrate Endless with a generated closed-loop route, persistent world identity and seamless repeated traversal.
- Integrate Bump & Jump with the shared world and route frame while preserving its specialized road and gameplay systems.
- Audit start, restart, heat advance, pause, return-to-menu and mode switching.
- Add explicit mode-isolation and deterministic reset tests.

**Gate:** all modes use the shared world foundation; no approved gameplay behavior regresses.

### Stage 7 — Holistic integration and quality assurance
- Run full automated tests and source/import validation.
- Run real-browser smoke and visual instrumentation on desktop and mobile layouts.
- Audit long sessions, repeated world extensions, deterministic replay, recycling, memory and performance.
- Inspect road geometry, terrain intersections, landmarks, horizon, camera, vehicle/NPC alignment, weather and environment transitions.
- Verify Cup, Endless and Bump & Jump independently.
- Fix and retest every feature-related failure.
- Present the first required live visual gate before claiming immersion/quality acceptance.

**Gate:** release candidate passes technical checks and user live gameplay/visual verification.

### Stage 8 — Release and production verification
- Complete final code review and update all project records.
- Confirm all acceptance evidence and known limitations.
- Merge the completed work to main after the required live gate.
- Deploy through the existing GitHub Pages workflow only.
- Verify production commit, workflow and live game behavior.
- Do not use Cloudflare for this project.

**Gate:** production deployment verified and all stages recorded complete.

## 8. Global acceptance criteria

The framework is not complete until all are true:

### Geographic integrity
- Every generated world contains a coastline, city, southern desert, forested mountain and alpine snow region.
- Region placement, adjacency, elevation, climate and water relationships are plausible.
- Forest-to-alpine progression is geographically coherent.
- Major features have persistent world-space anchors and do not move with the road.

### Route integrity
- The route is generated through the world rather than generating a world around a road.
- Road station and world position are independent.
- Road, markings, shoulders, barriers, scenery, vehicles, traffic, pickups, effects and camera share one authoritative route frame.
- Road curvature, grade, width, normals and segment joins remain continuous.
- Routes are deterministic for a fixed seed and meaningfully varied across seeds.
- Endless uses a finite spatial loop through the generated world but has no finish, lap reset/UI, teleport or hard reset; simulation route station remains monotonic and world-space closure is seamless.

### Mode integrity
- Cup, Endless and Bump & Jump all use the shared world-generation foundation.
- Existing mode rules and approved gameplay behavior remain intact.
- Bump & Jump's specialized road pieces, hazards and jump/collision systems remain functional.
- Mode start/reset/exit paths do not leak world or route state.

### Presentation and performance
- No environment-package opacity fade is used to fake geographic transition.
- No obvious tile seams, asset popping, floating scenery, terrain holes or incorrect occlusion.
- Landmarks approach, pass and recede naturally.
- Weather and surface state agree with altitude and region.
- Performance remains within a documented budget on supported desktop and mobile browsers.
- Streaming and pools remain bounded over long sessions.

### Evidence
- Automated tests, browser tests and user live tests are reported separately.
- No visual acceptance is inferred from source inspection or automated simulation.
- Every stage has an explicit completion record and evidence.

## 9. Known current-state findings (verified on baseline)

- Main branch baseline used for this plan: `4b654543a98bfcc1c5d8dfa38ef856d49c1bb6f2`.
- The current `WorldPlan` is a distance-based environment sequence with transition windows; it is not a global map generator.
- `GeographicRegionCatalog` describes region families and attributes but does not generate their world-space footprints.
- `GeographicTransitionCatalog` defines five directed journeys in the current environment cycle, not a flexible whole-world topology.
- `RoadFrameSampler` exists, but its current route provider remains compatible with Z = route station.
- `src/track.js` builds road/snow/roadside geometry from station-based Z rows and lateral X offsets.
- `src/camera.js`, `src/game.js` and `src/traffic.js` still position the camera, player/NPCs and traffic through `roadX(distance)`, `roadY(distance)` and Z = distance.
- `src/EnvironmentScenery.js` contains environment-root opacity transitions; coastline geometry is regenerated relative to the current road point, not a persistent global shoreline.
- `src/ForestTerrain.js` samples terrain from road-relative coordinates.
- Bump & Jump has dedicated modules under `src/bump-jump/` including its own mountain path and road system.
- The Playwright browser smoke exercises title/menu navigation, current Endless distance-based transition boundaries, Cup preparation/countdown/results UI, and Bump & Jump launches at desktop/mobile viewports. It does not run complete Cup/Endless/B&J races or certify live visual quality of geographic transitions.
- PR #203 is open, draft and unmerged. Its Coast → Desert implementation failed the user's live visual acceptance and is not approved for reuse as the solution.
- The existing world foundation and its tests are useful candidates for retention after review, not a reason to preserve a distance-based architecture.

## 10. Stage 1 mode architecture addendum

The detailed verified Cup lifecycle and Endless closed-loop route contract are recorded in `PROCEDURAL_WORLD_STAGE_1_MODE_ARCHITECTURE.md`. Shared-network topology, Cup transfer timing, full 3D route-frame requirements, seam tolerances, capacity/map sizing derivation, tile profiling and secondary consumer findings are recorded in `PROCEDURAL_WORLD_STAGE_1_ROUTE_NETWORK_AND_COORDINATE_DECISIONS.md` and `PROCEDURAL_WORLD_STAGE_1_CONSUMER_MAP.md`.

## 11. Scope and change control

This is a substantial architecture evolution, but it is not authorization to redesign unrelated gameplay. Preserve current vehicles, physics, race scoring, controls, UI, audio, leaderboards and progression unless a narrow integration change is essential and documented.

The architecture should be modular and data-driven, but avoid speculative abstractions that do not serve a concrete requirement. The design must be able to support future region types, world features, route intents, modes and presentation systems without a rewrite.

Do not silently skip stages. Do not mark a stage complete without deliverables and test evidence. Update the execution log at every milestone. The user should only be asked to perform live gameplay/visual checks or answer genuinely necessary product questions.


## 9. Route capacity, terrain constraints and tile visibility

Stage 1 is additionally governed by PROCEDURAL_WORLD_STAGE_1_TERRAIN_TILE_AND_CAPACITY_SPEC.md. This supersedes the earlier provisional 10–12 km map-width and 24–30 km loop suggestion as a locked sizing recommendation. Current Cup rules require five one-mile marker intervals per heat (8,046.7 m marker progression); every selectable environment must accommodate that active heat section, with lead-in/runout and geographic connectors budgeted separately. Connector lengths are geography-specific, not one universal constant. Total route circumference and map extent must be calculated from all environment core lengths, validated connector lengths, closure/rhythm allowance and the visible road-free geographic field.

Tile dimensions and content budgets must not be guessed or copied from road-segment dimensions. The specification requires composable geographic tile layers, a data-driven tile taxonomy, isolated and mixed-neighborhood profiling for representative tile families and LODs, and camera-field visibility for non-road tiles. The full map is generated as deterministic data; detailed geometry is streamed and rendered according to camera visibility, distance/LOD, conservative occlusion and prefetch. Road proximity is never a valid reason to omit visible terrain or scenery.


## 12. Stage 1 route-network and coordinate decisions

The current decision record is PROCEDURAL_WORLD_STAGE_1_ROUTE_NETWORK_AND_COORDINATE_DECISIONS.md. It resolves the earlier Cup route/timing question and strengthens the coordinate contract.

Key decisions:
- One generated persistent world and shared connected road network serve all modes.
- Endless uses one canonical validated closed loop.
- Cup uses deterministic event-specific continuous paths through the same network. This is necessary because its three distinct selected environments may occur in an order that does not match the Endless loop order. Alternate connector corridors are planner options, not player-choice forks.
- The current Stage 4 planner attempts eight deterministic portal-axis orientations per region, plans directed Cup transfer alternatives independently from the Endless cycle connector set, and resolves all 20 ordered region pairs through the shortest feasible directed path. Only the selected Endless cycle's five connectors are subject to the closed-loop topology audit; inactive Cup alternatives cannot invalidate the loop.
- After the existing heat-ranking screen, the player drives a controllable, unscored connector leg to the next heat core. Heat-local distance and markers begin only at the next core; world route station advances through the connector.
- Bump & Jump adopts the shared world and full route-frame presentation boundary while retaining route-local hazard, enemy, collision, jump and destruction rules.
- The target route frame is fully 3D, arc-length parameterized and rotation-minimizing, with explicit bank/crossfall. The current X/Z-only RoadFrameSampler is a compatibility scaffold, not the final frame.
- Every selectable environment must contain at least 8,046.70 m of continuous Cup-capable core road under the current ruleset. The five cores therefore require at least 40,233.50 m of qualifying road in aggregate, before connectors and closure allowances.
- Map extent is derived from the spatial route/network footprint plus the union of camera-visible off-road geography, LOD and prefetch margins. No fixed map-width/circumference ratio is used.
- Initial loop seam tolerances and tile profiling methodology are specified. Tile size, content budgets, map width, loop circumference and road curvature radius remain unapproved pending generator feasibility and actual renderer/device measurements.

Stage 1 is COMPLETE. Its source consumer inventory, test dependency audit, route-network/Cup decisions, capacity derivation, seam tolerances, seed identity contract, tile profiling methodology and acceptance matrix are recorded in the Stage 1 decision/specification documents. Stage 2 is COMPLETE: deterministic geographic data foundation and invariant tests are implemented. Stage 3 is COMPLETE on `main` through PR #204, with the corrected camera framing accepted by the user. Stage 4 — Geographic route planner — is IN PROGRESS on `architecture/geographic-route-planner`: core routes, directed Cup transfer alternatives and an isolated Endless cycle are implemented, but Stage 4D has not passed. Historical pre-clothoid diagnostics measured a 395.9 km loop, connectors up to 109.5 km, selected-loop curvature of 0.0563 m⁻¹ (17.75 m radius), raw connector curvature of 0.2454 m⁻¹, a 0.258 grade-change metric per 100 m, a 45.5 m minimum Cup core margin, roughly 316 seconds of generation and approximately 385 MB additional RSS. These figures predate the current heading-aware/clothoid route implementation and must not be treated as current-head measurements. The strict profile on `9fb862e7995ea3616f409fa2f8e418a151b00f83` (run `52372631741`) completed with failure; detailed failure diagnostics are pending until the old workflow's multi-seed step completes and job logs become available. Current route curvature, vertical smoothness, core/seed robustness, map scale and generation cost remain unaccepted. All profile measurements are diagnostic, not approved production settings.

### Stage 3 completion record (2026-12-28)
- Implemented the immutable sampled 3D rotation-minimizing/parallel-transport route-frame table, including cubic Hermite centerline interpolation whose returned tangent is the derivative of that same interpolated centerline, closed-loop residual-twist correction and seam validation.
- Implemented the data-driven road cross-section profile and frame-relative road geometry.
- Migrated the sampler, track road/roadside geometry, camera, player/pickup/traffic presentation, road-relative effects, environment prop/city frontage anchors, city sidewalks, Forest/Desert/Snow road-aligned composition, plow snowbanks and snow-weather ground drift to the shared frame where specified.
- City building offsets preserve horizontal frontage clearance under banking; snow drift ribbons clear the actual road/snow surface; snow weather re-anchors on fallback/live camera source changes.
- Kept Bump & Jump on its dedicated legacy frame and retained the current Z=station RoadPatternEngine for active Cup/Endless gameplay. No arbitrary non-Z geographic route is enabled.
- RaceSim/Physics collision and NPC AI still use station plus scalar lateral coordinates. The large ground plane, ForestTerrain, coastline/environment terrain surfaces and geographic streaming remain later-stage work.
- The complete Source validation/self-check workflow and App/game regression checks, including the real-browser Cup smoke test, passed on code revision `52034f422a2565d90fc852fc1571b986e195550f` (Source run `52289211115`; App/game run `52289211083`). Subsequent commits updated documentation only; the current documentation head `45f190bfca1d1a32ba75f41b3ae422c8472e00ae` has passed Source validation and App/game regression; its browser smoke confirmation is running. No code changed after the already browser-validated `52034f4` revision. An immutable, non-production preview snapshot is available at `https://rawcdn.githack.com/kvaldes84/Arcaderacer/52034f422a2565d90fc852fc1571b986e195550f/index.html`. Current PR head `4e5c7fd58d75ea638f30f658ef54e63910e1ed97` passed Source validation (run `52292421029`) and App/game + Chromium Cup smoke (run `52292421044`). The user confirmed the corrected camera framing. See the Stage 3 consumer audit for exact dispositions and evidence.
- Stage 3 acceptance is complete: current-head Source validation, full App/game regression and Playwright Chromium Cup smoke passed; the user confirmed all environments ran smoothly and accepted the corrected camera framing. The consumer disposition and intentional deferrals are recorded in `PROCEDURAL_WORLD_STAGE_3_CONSUMER_AUDIT.md`.

Tile dimensions, content budgets, map width, loop circumference and curvature radius remain deliberately unapproved until generator feasibility and actual renderer/device measurements.

## Project-scope and integration guard (2026-12-28)

The approved procedural-road feature brief and Stage 3 consumer audit impose these non-negotiable boundaries on all later geographic-world work:

- The geographic planner is a **macro-geography planning substrate**, not a replacement for the existing environment-aware RoadPatternEngine or its procedural road recycling/pooling model.
- No fixed handcrafted course, finite track-selection system, forks, alternate routes, lap system, finish line, or mode redesign may be introduced. A generated geographic route may be used only as a continuous spatial context; it must not become a conventional track experience.
- Cup road generation remains procedural and deterministic per heat, with existing Cup lifecycle/scoring/elimination behavior preserved. The heat event distance remains its existing five-mile marker progression.
- Endless keeps its existing distance progression, scoring and environment-rotation behavior. Any future route traversal/streaming must preserve an endless continuous experience without a lap/reset event and must continue to use reusable road-pattern building blocks.
- Bump & Jump road generation, road pieces, hazards, enemy behavior and physics remain isolated and unchanged.
- No non-Z geographic route may be activated in gameplay until every dependent consumer is proven compatible. Stage 3 intentionally retained the Z-station RoadPatternEngine for active Cup/Endless and left RaceSim/Physics and NPC AI on station plus scalar lateral coordinates. Future integration must explicitly migrate or adapt these consumers, including collision, traffic, roadside boundaries, scenery, effects, camera and recycling, with regression evidence.
- The current route planner and its 120–160 km diagnostic worlds are not approved production map dimensions, route lengths, curvature targets or device budgets. No production provider switch is authorized by diagnostic success alone.

This guard narrows future integration: geographic macro routing, spatial subregion identity, road-pattern composition and renderer streaming must remain separate, composable layers. The geographic planner may inform where a road travels; the existing road-pattern system remains responsible for how the road drives and is generated/recycled.
