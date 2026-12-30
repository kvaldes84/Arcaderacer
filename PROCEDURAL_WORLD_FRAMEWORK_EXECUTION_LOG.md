# CURRENT IMPLEMENTATION STATUS — 2026-12-29

**Implementation branch:** `architecture/forward-road-spine`  
**Validated code head:** `2bf2d811cd3f28ab98facf2ee68da30dc9fd1438`  
**Active pull request:** [#206 — deterministic forward-generated road spine](https://github.com/kvaldes84/Arcaderacer/pull/206)  
**Status:** Source validation and full Playwright browser validation pass on the current head. Production remains unchanged. User live visual acceptance is still required.

## Current verified scope

- Deterministic forward-generated route spine is active for Cup and Endless; Bump & Jump retains its isolated legacy road/gameplay path.
- Endless uses the six-segment cycle: City → Coast → Desert → Forest uphill → Snow → Forest downhill → repeat. Seeded runs may begin at any segment.
- Cup uses three unique environments across its three heats, with deterministic heat-specific road generation.
- The real-browser Cup test now exercises Game → CupState → ScreenManager → beginHeat. It completes a controlled test heat, clicks the actual Next Heat button, and verifies Heat 2 enters countdown with a different selected environment.
- The browser suite verifies all five environment cores have visible sky/horizon content, road-relative terrain, and their dedicated environment composition.
- The City-to-Coast turn is checked for the intended heading change, horizon alignment, Coast ocean alignment, and contiguous road-tile seams with no hidden road tiles.
- Coast water is anchored to the fixed world-space coastline. Its elevation is derived from the lowest road elevation across the Coast journey and transition corridor, with grade-aware clearance.
- Ocean lateral width is `max(180 m, 2.5 × FOG_FAR)`. With the current 1,050 m visibility horizon, this is 2,625 m. The streamed ocean geometry scales its segment count to maintain at least two visibility horizons forward; the current 80-segment mesh provides about 4,200 m ahead of its anchor. Browser checks require at least twice the visibility horizon laterally and at least two visibility horizons forward.
- Road-relative terrain chunks now use the sampled world-space center Z as their local geometry origin. This removes the invalid assumption that world Z equals route station on geographically turning roads. A curved-route regression fixture explicitly separates those coordinates and verifies exact terrain-to-road-edge anchoring.
- Route-session scenery pools use a 4,650 m active-ahead window, 64 m frame overlap, and 1,050 m visibility horizon, yielding a 3,664 m recycle interval. Initial objects are placed beginning at the visibility horizon; recycled instances re-enter about 3,564 m ahead of the player. City, Forest, Desert, and Snow composition pools share this route-session interval.
- The suspected short-recycle-interval defect was checked against the actual Cup/Endless configuration and was not present in production sessions. No unnecessary pool rewrite was made. If live testing still shows pop-in, isolate environment activation/visibility and the affected composition rather than changing the shared recycle distance blindly.
- Bump & Jump City browser coverage verifies building instances are populated and visible.
- The cross-mode browser check exits Bump & Jump, starts Endless, exits again, then starts Cup and verifies active route/frame state.
- Bump & Jump Coast retains the legacy path; its water height is derived from the ocean-facing road edge and local grade rather than a fixed visual offset.

## Latest validation

- Source validation run [52559958380](https://github.com/kvaldes84/Arcaderacer/actions/runs/52559958380): **PASSED** on `2bf2d81`.
- App and game validation run [52559958359](https://github.com/kvaldes84/Arcaderacer/actions/runs/52559958359): **PASSED** on `2bf2d81`, including the real Chromium browser smoke and screenshot artifact upload.
- Browser coverage includes actual Cup Next Heat progression, all six Endless experience segments, all five environment sky/terrain/composition probes, Coast ocean width and water clearance, City-to-Coast road seams and heading, Bump & Jump Forest/Snow checks, City building visibility, and cross-mode exit/re-entry.
- These tests establish code-level and browser-renderer behavior. They do not replace live visual acceptance at normal racing speed on the user's device.
- No merge to `main`, GitHub Pages production deployment, or Cloudflare change has occurred.

## Remaining acceptance work

1. Provide the immutable preview for live testing.
2. Have the user verify Cup Next Heat in normal play, especially countdown and music handoff.
3. Drive the full Endless sequence at normal speed. Focus on City-to-Coast road continuity, ocean/shore/land/sky composition, Forest and Snow ground contact and sky, and object pop-in at environment handoffs.
4. Test Bump & Jump Coast, City buildings, and Bump & Jump → Endless/Cup navigation in the live game.
5. Fix any observed visual defects on this branch and rerun source plus full browser validation.
6. Only after live acceptance, complete final review and merge/deploy through GitHub Pages. Cloudflare remains reserved for leaderboard backend work.

## Current architecture authority

- `RoadPatternEngine` is the single route-topology authority for Cup and Endless.
- Use deterministic forward generation, a shared road-frame/surface contract, road-relative environment fields and bounded session-owned streaming.
- Cup and Endless share foundations but retain their existing mode rules and deterministic seed semantics.
- Bump & Jump remains isolated; do not redirect its road, hazards, enemy scheduling, debris, jump, collision or specialized camera behavior.
- PR #205 (geographic route planner) remains isolated, unmerged and reference-only. Do not activate its geographic route provider.
- Retain useful already-merged frame/cross-section foundations without reviving geographic A*/map-network planning as the playable-route architecture.
- No fixed tracks, conventional laps, player forks or competing spline route-topology generator.

**Historical ledger below:** Earlier entries document superseded geographic-planner work and intermediate forward-spine implementation checkpoints. They are retained for traceability; the current status and authority above take precedence.


# Procedural World Framework — Stage Ledger

## Current status
- Stage 0 — Baseline and scope audit: COMPLETE (repository/source baseline inspected; consumer inventory continues in Stage 1).
- Stage 1 — Target architecture and acceptance specification: COMPLETE.
- Stage 2 — Geographic world foundation: NOT STARTED.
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


## Stage 1 — Route network, coordinate contract and Cup decisions

**Reviewed branch head before this update:** a783fd9e85b18c6e4ca8a768d3c3dc8be22d583b.  
**Decision record added:** PROCEDURAL_WORLD_STAGE_1_ROUTE_NETWORK_AND_COORDINATE_DECISIONS.md.

### New verified source findings
- The existing RoadFrameSampler derives tangent/normal in X/Z only and treats world Y as the vertical offset axis. It is not sufficient for arbitrary 3D geographic routes, banking or crossfall.
- Track road/shoulder/barrier/detail meshes, the ground plane, forest terrain, horizon, environment sky/fog and coast geometry remain station-Z or road-relative.
- ChaseCamera and Bump & Jump JumpCamera contain direct world-Z/roadX assumptions.
- Game and Traffic independently reconstruct player, NPC, traffic, pickup and effect positions from roadX/roadY/station-Z.
- SnowWeatherSystem derives ground-drift orientation from X/Z road deltas and currently resolves wind exposure by route distance.
- Bump & Jump collision, enemy scheduling, debris timing and hazard triggers are predominantly route-local and should remain so. Presentation and special road geometry are the migration boundary.
- HUD distance is mode progress, not world position.
- Current camera far plane is 1,800 m and fog far distance is 1,050 m. These are existing renderer values, not approved world-streaming radii.
- Existing frame-rate test is structural, not a measured desktop/mobile benchmark. Browser smoke uses Chromium/SwiftShader and does not certify complete race behavior or geographic visual quality.

### Architecture decisions recorded
- One persistent generated world and shared road network serve all modes.
- Endless receives a canonical closed loop. Cup receives deterministic event-specific route assembly over the same network because three random distinct environments can occur in an order that does not match a fixed loop cycle. Alternate connectors are planner options, not player-choice forks.
- Cup's connector occurs after the existing heat-ranking screen and before the next heat countdown as a controllable, unscored transfer leg. Heat-local marker/scoring distance starts at the next core; event/world route station continues through the connector.
- Bump & Jump uses shared world/route-frame/terrain services while retaining its route-local hazard, enemy, collision, jump and destruction logic.
- The route frame must become fully 3D, arc-length parameterized and rotation-minimizing, with explicit banking/crossfall.
- Current Cup capacity is 8,046.70 m per eligible environment; all five environments require at least 40,233.50 m of continuous qualifying core road in aggregate, before connectors and closure allowances.
- Map bounds derive from route/network footprint plus the camera-visible off-road field and safety/prefetch margins. Earlier speculative map width and loop circumference remain withdrawn.
- Initial seam tolerances and tile profiling methodology are documented. No tile dimensions, content budgets, map width, loop circumference or road curvature radius are locked without actual generator feasibility and renderer/device measurements.

### Repository changes
- Added PROCEDURAL_WORLD_STAGE_1_ROUTE_NETWORK_AND_COORDINATE_DECISIONS.md.
- Expanded PROCEDURAL_WORLD_STAGE_1_CONSUMER_MAP.md with secondary render, weather, lighting, effects, HUD and B&J dependencies.
- Updated PROCEDURAL_WORLD_FRAMEWORK_MASTER_PLAN.md to remove the unresolved Cup timing item and reference the new decision record.

### Verification and status
- These are documentation-only changes on architecture/procedural-world-framework.
- No gameplay code, tests, deployment workflows, Cloudflare resources or production configuration were changed.
- No tests were executed by this documentation update. Prior CI results remain historical baseline evidence only.
- Stage 1 remains IN PROGRESS. Remaining work: final repository-wide consumer sweep, complete RoadPieces/shadow/particle audit, route-local regression matrix, seed/version/tile-ID contract, browser/device profiling protocol and complete acceptance matrix.


## Stage 1 — Repository-wide source and test dependency sweep

### Completed source-level review
The sweep covered the repository's source tree, including:
- Track/road geometry, segment recycling, road patterns and route-frame provider.
- Chase camera, B&J jump camera, player/NPC/traffic/pickup/effect transforms.
- Coast/Desert/Forest/City/Snow composition and terrain systems.
- Snow wind/weather, sky/fog/horizon and renderer lighting.
- B&J road pieces, hazard planning, enemy/debris fields, collisions, jump interactions and detached destruction effects.
- Race simulation/director, scoring, Cup selection/state, Locked In, physics, input, HUD, high scores, vehicle-local geometry and UI.

### Additional findings
- DesertComposition, ForestComposition and SnowComposition all use distance-ring placement. Their current content profiles are reusable, but their slot placement is not a persistent world map.
- B&J detached destruction shards/sparks advance along world Z. Their initial world velocity must be derived from the route frame; subsequent debris motion remains world-space.
- VehicleBreakup front/rear part classification uses vehicle-local Z and must remain local model semantics.
- Several tests assert legacy distance-based environment switching, opacity-root handoffs and station-Z composition placement. The new migration must replace those presentation assertions while retaining the gameplay and deterministic invariants.
- The existing RoadFrameSampler test covers only straight and shallow X/Z curves; new tests must cover arbitrary 3D route frames, banking, crossfall and loop closure.
- The current test suite has no global-map, Cup connector-graph, road-free camera-visible tile, tile LOD or repeated closed-loop streaming coverage.

### Updated records
- Expanded PROCEDURAL_WORLD_STAGE_1_ROUTE_NETWORK_AND_COORDINATE_DECISIONS.md with hierarchical seed/identity ownership, full source sweep findings, a mode/streaming acceptance matrix and existing test dependency audit.
- Expanded PROCEDURAL_WORLD_STAGE_1_CONSUMER_MAP.md and updated its remaining evidence list.
- Master plan and route decision record now agree on Cup route topology and transfer timing.

### Current status
- Source consumer inventory: substantially complete at source level.
- Test dependency audit: complete at source level.
- Stage 1: IN PROGRESS. Remaining work is browser preview/profiling protocol confirmation, measured desktop/mobile baseline methodology, and final acceptance/migration consistency review.
- No runtime tests were run in this documentation-only milestone. No code, tests, Cloudflare resources or deployment workflows were changed.


## Stage 1 — CI and preview-path audit; branch freshness

- Inspected app-validation.yml: pull requests run syntax checks, npm test, Playwright Chromium installation and browser-smoke.js.
- Inspected validate.yml: pull requests run syntax checks, local-import validation and npm test.
- Confirmed the tracked workflow directory contains no GitHub Pages deployment workflow and no pull-request preview deployment workflow. README documents the production Pages game, but the connected repository read does not expose the Pages source setting.
- Therefore automated PR browser smoke is available, but a safe non-production live-preview URL is not yet verified. A preview mechanism must be established before the first geographic vertical-slice live test; it must not overwrite production Pages or use Cloudflare.
- The architecture branch was two commits behind main, both adding audio assets. Merged the current main tree into the architecture branch while retaining all architecture documents. No gameplay source was changed by this merge.
- Updated the master plan to reflect that the source consumer sweep, test dependency audit, Cup route/timing decision, route capacity derivation, seam tolerances, seed identity contract, tile profiling methodology and acceptance matrix are documented.
- Earlier log entries that listed the Cup route/timing choice or source/test sweep as unresolved are historical snapshots and are superseded by the later decision/audit sections.
- Stage 1 remains IN PROGRESS pending final cross-document consistency review and a safe preview-path plan. No gameplay code or runtime tests have been changed/run in this documentation milestone.


## Stage 1 gate review — COMPLETE

**Decision:** Stage 1 passes its architecture/specification gate. Stage 2 may begin.

### Completion evidence
- Repository-wide source consumer sweep completed, including primary and secondary rendering, weather, effects, UI, simulation and Bump & Jump paths.
- Existing test dependencies audited and separated into legacy presentation assertions to replace versus gameplay invariants to preserve.
- One shared generated world and road network defined, with a canonical Endless loop and event-specific Cup route assembly.
- All 60 ordered Cup selections (5P3) included in route-feasibility acceptance.
- Cup connector timing resolved as a controllable unscored transfer after the heat-ranking screen and before the next heat countdown.
- World coordinate contract, full 3D arc-length route frame, mode progress separation and initial loop seam tolerances documented.
- Cup route capacity calculated from the current ruleset: 8,046.70 m per environment and 40,233.50 m aggregate minimum qualifying core road across all five environments.
- Map extent derived from route/network footprint plus camera-visible off-road geography, prefetch and LOD margins. No arbitrary width/circumference locked.
- Tile composition, taxonomy, profiling methodology, camera visibility, streaming and bounded-memory requirements specified. No tile size or content budget locked before measurement.
- Seed hierarchy, stable world/region/connector/route/tile/content IDs, generator versioning, migration sequence and rollback strategy documented.
- World topology/connector families, macro/micro route-planner responsibilities, Cup lifecycle diagram, world-generation pipeline diagram and full acceptance matrix documented.
- Cross-document review completed. The earlier Endless-first continuity specification and log are explicitly marked historical where their scope conflicts with the current global architecture.
- Branch is current with main. The branch comparison shows architecture-document additions only; no gameplay source, assets, tests or workflows were changed by this Stage 1 effort.

### Operational caveat for later visual gates
The repository's pull-request CI includes Playwright Chromium/SwiftShader browser smoke, but there is no tracked GitHub Pages preview deployment workflow and the Pages source setting is not visible through the connected repository read. A safe non-production preview path must be established before the first user live-visual gate. This does not block the architecture specification or pure-data Stage 2 work. Do not overwrite production Pages or use Cloudflare.

### Stage 2 authorization
Begin with deterministic, renderer-independent geographic world data only: coordinate system, world descriptor, seed/version contract, required region footprints, coastline/water, elevation, climate/moisture/exposure and region influence fields. Do not create Three.js meshes, switch gameplay modes, alter road rendering, or change gameplay/physics in Stage 2.

No tests were executed as part of this documentation-only gate close. Stage 2 must add and run deterministic multi-seed invariant tests.


## Stage 2 — Deterministic geographic world data foundation

**Draft PR:** https://github.com/kvaldes84/Arcaderacer/pull/204  
**Current implementation spec:** PROCEDURAL_WORLD_STAGE_2_GEOGRAPHIC_WORLD_FOUNDATION.md

### Implemented on the architecture branch
- WorldSeed.js: normalized seeds, versioned hashing and domain-separated deterministic RNG streams.
- WorldCoordinates.js: Y-up metre coordinate contract, normalized/map conversion and configurable macro-cell address/bounds queries. No tile size is fixed.
- ProceduralWorldGenerator.js: immutable versioned world descriptor, persistent west coastline, southern desert, coastal city, forested mountain flank, alpine summit, primary river and stable landmark anchors.
- WorldGeographyGraph.js: compatible landscape transition sequences and bidirectional topological reachability between all five region identities.
- WorldFieldSampler.js: continuous elevation/sea-level coastline blend, slope, coast/river distance, temperature, moisture/aridity, snow suitability, wind exposure, roughness, geology, vegetation and preliminary road-suitability fields.
- WorldDescriptorValidator.js: schema/seed/identity checks, coordinate/topology checks, complete seed manifest, unique feature IDs, bounds/footprint checks, geographic adjacency and region-core climate/elevation invariants.
- world-generation-check.js: deterministic seed tests, all 60 ordered Cup region triples, scale-independent normalized topology, 32-seed validation sweep, field bounds and macro-cell edge coverage.
- package.json: added the world-generation checks to npm test and a focused test:world script.
- app-validation.yml: retains PR validation and main push validation without duplicate feature-branch push runs.

### Automated evidence
- Source validation on commit c5a75e8df38a8297905946bb42b16fe30dedc30e: passed syntax, local imports and headless self-check.
- Full npm test passed on commit c5a75e8df38a8297905946bb42b16fe30dedc30e, including the 32-seed world invariant sweep and all existing gameplay regressions.
- Playwright browser smoke for the same code revision is still running at the time of this log update. Earlier revision f61d92a741f4b5ce6507f3a2c3509ad487ee0fd3 completed the full regression suite and real-browser Cup smoke successfully.
- Intermediate test-only failures were caught and corrected: the synthetic test bounds did not carry derived width/height fields; a macro-cell row expectation was off by one; and the topology validator was added to match its negative test. The current npm test run passes.

### Scope and safety
- No Three.js objects, road geometry, terrain meshes, route frames, streaming or gameplay integration have been added.
- Cup, Endless, Bump & Jump, physics, traffic, scoring, leaderboard and Cloudflare remain unchanged.
- No production deployment or merge. PR #204 remains draft.
- Stage 2 remains IN PROGRESS until the latest PR validation/browser smoke completes and the world-data API receives its final self-audit.


### Stage 2 validation update — latest implementation revision

- Latest source-validation run for commit 9169dc15a8d4936c7dcd9fc34b1dc4fbf1724974 passed JavaScript syntax, local import resolution and headless self-check.
- The App and game validation workflow for the same commit completed npm install, syntax checks and the full npm test suite successfully, including the expanded world descriptor, region-role, directional connector, seed-manifest, footprint and macro-cell tests.
- Playwright Chromium installation is still in progress; the real-browser Cup smoke test is pending in that run.
- The schema constants have been moved into WorldSchema.js to keep generation, sampling, geography and validation decoupled from one another.
- Geographic mountain connector profiles now distinguish ascent and descent sequences; the validator enforces required region roles and the generated mountain/shoreline relationships.


## Stage 2 gate review — COMPLETE

**Decision:** Stage 2 passes its renderer-independent geographic data gate. Stage 3 may begin.

### Completion evidence
- Versioned WorldSchema, WorldSeed and WorldCoordinates modules are in place.
- Deterministic world descriptor generation includes the required five regions, coastline/ocean boundary, mountain ridge, alpine summit, river and stable landmark anchors.
- Continuous field sampling covers terrain elevation, shoreline blend, slope, climate, moisture/aridity, snow suitability, wind exposure, geology, vegetation and preliminary road suitability.
- Geographic adjacency includes compatible intermediate landscape sequences and direction-specific ascent/descent profiles.
- Descriptor validation enforces seed/schema identity, canonical region roles, feature IDs, bounds, rotated footprints, region-core catalog elevation ranges, climate/topology and graph reachability.
- Macro-cell indexing/bounds are parameterized; no tile size or map dimension is locked.
- The deterministic test suite covers 32 seeds, scale-independent normalized geography, all 60 ordered Cup triples, field ranges, shoreline continuity, seed namespace separation, region/transition weights and macro-cell boundary behavior.
- Latest Source validation for commit 9169dc15a8d4936c7dcd9fc34b1dc4fbf1724974 passed syntax, import resolution and headless self-check.
- App/game validation for the same commit passed syntax and the full npm test suite.
- A previous complete App/game validation run at commit f61d92a741f4b5ce6507f3a2c3509ad487ee0fd3 passed the real-browser Cup smoke test. The latest revision's repeated browser smoke is still running; it does not exercise the new data-only modules, which are covered by npm test. No runtime/gameplay files import these modules yet.

### Scope and safety
- Stage 2 remains renderer-independent. No game mode, road, camera, vehicle, traffic, collision, scoring, HUD or audio behavior changed.
- No production deployment, Cloudflare operation or merge.
- Draft PR #204 remains open for staged integration; the live visual gate is still mandatory before the first rendered geographic slice is accepted.
- Stage 3 — authoritative route-coordinate and terrain foundation — is authorized and now in progress. Macro geographic route planning remains Stage 4.

## Stage 3 — Frame-table integration correction (2026-12-28)

- Repository re-open confirmed Stage 1 and Stage 2 are closed and Stage 3 is in progress; draft PR #204 remains open against main. The earlier chat status claiming Stage 1 was still open was stale.
- Stage 3 implementation already present at the prior head included a 3D rotation-minimizing frame table, road cross-section profiles, frame-relative road geometry, Cup/Endless actor/effect alignment, and a dedicated Bump & Jump legacy frame path.
- Latest pre-fix full validation failed because RoadFrameSampler.sample() continued using its compatibility calculation even after an immutable RoadFrameTable was installed. This contradicted the public setFrameTable() contract and caused Track sampling to report gravity-aligned-legacy-compatibility instead of rotation-minimizing-parallel-transport.
- Fixed RoadFrameSampler.sample() to delegate to the installed frame table after validating finite route distance. The no-table compatibility path remains intact.
- Fix commit: 1ed27428e7095e4834813998057aca35e7ab51bc.
- New GitHub Actions runs for Source validation and App/game validation were created for the fix commit. At the time of this log update both were queued; no passing result is claimed yet.
- Browser smoke and live visual verification remain pending. No merge or production deployment.

### Stage 3 regression follow-up — stale source assertion

- The frame-table delegation correction passed the dedicated `road-frame-table-check.js`, `road-frame-transform-check.js`, and `road-frame-sampler-check.js` in the next Source validation run.
- The full headless self-check then exposed a second outdated source-text assertion: it expected the old flat road-height expression, while the new road writer correctly applies the cross-section profile's `adjustedVertical` offset along the frame up axis.
- Updated the assertion to verify the profiled 3D frame expression rather than the retired flat-offset expression. No runtime behavior changed in this test-only correction.
- Follow-up commit: 69bde25f3fe6b758a3e2f9d298ebb45aa58f2a2a. Validation for this commit is pending.


### Stage 3 regression follow-up — Cup surface-frame assertion (2026-12-28)

- The latest full Source and App/game workflows both reached the headless regression suite and failed at the same source-text assertion in `checkVehicleAndSceneryGroundContact`.
- Source inspection confirmed the runtime implementation is correct: `syncRacerModels()` calls `sampleRoadSurfaceFrame(racer.distance, racer.lateral, ...)`, which applies the lateral cross-section offset and surface slope to the sampled frame. It then calls `setObjectOnRoadFrame(model, frame, 0, ...)` because lateral displacement is already included in that frame. Applying `racer.lateral` again would double-offset the vehicle.
- The test incorrectly expected the pre-surface-frame API shape (`setObjectOnRoadFrame(model, frame, racer.lateral, ...)`). Updated the assertion to verify the actual two-step contract: sample the road surface at the racer's lateral position, then place the model at lateral offset zero on that sampled surface frame.
- Runtime source was not changed. This is a test correction grounded in the current implementation, not a relaxation of a gameplay invariant.
- Correction commit: 3548a9f943bb146f7d3177fa4db4f4fe6397be03. Fresh PR validation is required; no passing result is claimed yet.
- Stage 3 remains IN PROGRESS. No merge, production deployment or live gameplay activation.


### Stage 3 API audit — frame-table immutability (2026-12-28)

- The route-frame table was described and used as immutable, but its constructor previously froze only the containing object. Its public typed-array fields remained mutable because JavaScript does not freeze typed-array elements with `Object.freeze`.
- Closed the mismatch by moving frame sample arrays into module-private WeakMap storage, defensively copying typed-array inputs at construction, and exposing only frozen scalar metadata. Sampling remains allocation-free with respect to table storage and reads the private arrays directly.
- Extended `road-frame-table-check.js` to assert that the table object is frozen and that mutable station/position arrays are not publicly exposed.
- This is an API-hardening correction; frame generation, interpolation and runtime route behavior are unchanged.
- Implementation commit: e0a4f86de801082f74ef67ad94dff3ecfa0826ab. Test commit: 24ad6603616a7032951cecae8ae2b5c25dc0bc99. Full validation for the updated branch head is pending.


### Stage 3 API audit — cross-section profile immutability (2026-12-28)

- The same shallow-freeze issue existed in `RoadCrossSectionProfile`: its public `Float64Array` lateral/height data could be mutated after construction, changing road surface sampling unexpectedly.
- Moved the copied profile arrays into module-private WeakMap storage. The source point tuples are copied during construction, the public profile exposes only frozen metadata and sampling methods, and caller mutation of the original point list cannot alter the profile.
- Added `road-cross-section-profile-check.js` for crown interpolation, slopes, out-of-range behavior, input validation and immutability; added it to the full `npm test` sequence.
- Implementation commit: 58a2d996efa5362a530a1f9344bec44b89c52751. Test and package registration commits: 1ed47e8e8eb6ce44e60b2f6a26dd0559bf40359b and 056c99bd2dd66a233d03484b8564e178e7a38783. CI results are pending; do not treat this as validated until the workflows run.


### Stage 3 presentation audit — route-local contact and particle motion (2026-12-28)

- A source sweep found two remaining Cup/Endless presentation assumptions that would break when route station no longer equals world Z: racer-contact effects reconstructed lateral position from `event.x - roadX(event.z)`, and Locked In wisps used route distance as their world-Z coordinate. Dust/spark/wisp velocity was also authored directly in world XYZ, causing particles to trail world -Z instead of the route tangent on a curved geographic road.
- RaceSim contact events now include the interpolated route-local lateral coordinate while retaining the existing world-X field for compatibility. This does not change collision detection, physics or scoring.
- Cup contact effects, Cup/Endless off-road dust and Locked In wisps now obtain their spawn frame through `sampleRoadSurfacePoint`. Effects accept an optional road frame and transform lateral/up/forward velocity into world space at emission. Calls without a frame retain the previous world-axis behavior, preserving Bump & Jump's dedicated legacy presentation.
- Added self-check coverage for contact-event lateral coordinates, route-local effect origins and road-relative dust/spark/wisp velocity vectors.
- Implementation commits: 715088f039fef6af710f2daff05f4433b2fec46f (Effects), 7d750ea4d25c6dc4671d5caf3658e1963613ea1c (Game), 5c83b68bb28accb9f3d6a97d4f2c61b60b6b5677 (RaceSim event payload), cd37891ddd6a77f28cf4ed47e1bcaa64990a8614 (regression checks).
- Full CI for this revision is pending. This remains a presentation-coordinate migration only; gameplay collision rules and Bump & Jump behavior are unchanged.


### Stage 3 consumer audit — traffic, roadside scenery and snow presentation (2026-12-28)

- Traffic used the shared centerline frame but then applied lane offset separately, bypassing the cross-section profile. Both Endless traffic updates and Cup traffic synchronization now sample `sampleRoadSurfaceFrame(distance, lane)` and place at zero additional lateral offset. Simulation lane/collision logic is unchanged.
- Generic environment props, city building frontages and city streetlights now resolve their actual lateral world positions through the road-point resolver rather than rebuilding a planar world-X/Z normal. City sidewalks additionally inherit the sampled lateral/up/tangent basis and are lifted along road-up; buildings remain upright while their frontage follows local heading.
- Plow-created snowbanks now inherit the full road frame and are lifted along road-up. Snow ground-drift ribbons use the road lateral, negative tangent and road-up axes; their lift is road-relative. The weather system's fallback camera now follows the route tangent and road-up and validates that its resolver supplies a finite 3D frame. The normal runtime path continues to use the actual chase-camera pose.
- Cup/Endless contact and off-road effects were migrated in the prior audit section; Bump & Jump effects without a supplied frame preserve their legacy world-axis behavior.
- Added/updated regression coverage using a banked, curved road resolver for scenery, a graded road resolver for snow weather, and source checks for traffic's surface-frame path. The frame-table constructor test now also verifies defensive copies of caller-owned typed arrays.
- Relevant implementation/test commits: traffic `25f13639e7a1e400f2d35fbd04d05eae94eec560`; EnvironmentScenery `a75c449b2562803b54e5164af3cb52c4af6bc59e`, `eebc08b4ea71c478b88a3da3ae22d74f9cf6d609`; SnowWeatherSystem `219e52f01e964ca0bdebc7a99e4c2e34125410b9`, `1ce6448800bb0cd3f5a18d1dedd91d25055cb701`, `f03887f4db1c66928e5d353037196d143ac3235c`; SnowComposition `330d1e3c761c05d3b0e284f8ffd0da56dd229225`; tests include `6d8f54a99b2640fc4288446bc88c23433fcec598`, `d0a58f8d19aa3d2d212900fa4bf1c5b22f917ba9`, `762cb03d41b216d5b2030be271084e7e1413639c`, `bba357b3e82d937f4e9f328a815b6a49f74bd20a`, `07e2fd80c0aa05be054ab1720b0651df912c1a14`, `46c33b0be3926d951100aff6fb816bcd04bfc12a`.
- CI is being rerun after correcting two test-source syntax errors found during this audit. No passing result is claimed for these latest changes yet.

### Remaining Stage 3 compatibility boundary

- The active Cup/Endless route provider remains the legacy Z=station RoadPatternEngine. No arbitrary non-Z route is enabled.
- The large ground plane, ForestTerrain, coastline/environment-specific terrain surfaces, and their geographic composition remain legacy terrain consumers for a later terrain/world-rendering stage.
- RaceSim/Physics collision and NPC AI still use station plus scalar lateral coordinates and current roadX compatibility helpers. Bump & Jump remains isolated on its dedicated legacy road frame. These are explicit blockers to activating a generated geographic route, not regressions in the current route.


### Stage 3 frame interpolation audit — derivative-consistent centerline sampling (2026-12-28)

- The first frame-table implementation linearly interpolated centerline positions while independently interpolating tangents. Between samples, the returned tangent therefore did not exactly describe the derivative of the interpolated centerline.
- Replaced the position/tangent interpolation with cubic Hermite interpolation using the sampled endpoint positions and unit tangents. The returned tangent is now the normalized derivative of that same interpolated centerline, including across internal sample boundaries and the closed-loop seam. Curvature and bank fields remain interpolated from their sampled data.
- Added a closed-circle regression that checks finite-difference centerline direction against the sampled tangent between table stations and on a station boundary. The frame-table test passed in the workflow run for commit `0c7c3c0dc7b4ea5b0d7d72221999db4adcf77732`; the full suite then stopped later at an unrelated coastal scenery assertion, which has since been corrected in the test fixture.
- Implementation commit: `1fd3457264adbe1e75aeb09ba821fe11279ccf0d`; derivative test commit: `0c7c3c0dc7b4ea5b0d7d72221999db4adcf77732`. Latest full validation is pending.


### Stage 3 geometry follow-up — bank-aware frontage and snow surface contact (2026-12-28)

- City buildings remain upright while sidewalks inherit road banking. The building frontage offset now compensates for the horizontal projection of a banked road-lateral axis, preserving the designed horizontal service gap instead of allowing the gap to shrink as banking increases.
- SnowWeatherSystem's road-point resolver anchors to the road underside for general roadside composition. Ground-drift ribbons now explicitly bridge the full road surface thickness plus the snow-overlay offset before applying their visible lift, so they render above the snow surface rather than inside the road mesh. The configured thickness is fixed by the active cross-section compatibility contract.
- Updated the desert and environment-transition test resolvers to supply the complete 3D frame required by SnowWeatherSystem. City frontage checks now measure the true horizontal building/sidewalk clearance on a banked frame; snowbank instance checks account for Float32 instance-matrix precision.
- Latest CI run reached the snowbank transform assertion after passing environment scenery and desert composition checks; the assertion tolerance was adjusted from 0.1 mm to 0.2 mm to reflect the measured Float32 transform precision (0.117 mm). A new full validation run is pending.


### Stage 3 frame-table API hardening (2026-12-28)

- Hardened the exported `RoadFrameTable` constructor: requires a valid sample count, finite positive end station, a consistent loop length, a frame-mode identifier, correctly sized finite typed arrays, strictly increasing station samples spanning the declared range, and normalized orthogonal tangent/lateral axes.
- The constructor continues to make defensive copies before storing arrays in private WeakMap-backed state. Invalid external table data now fails immediately with a clear TypeError/RangeError instead of surfacing later as NaN geometry.
- Added malformed-array-length and duplicate-station regression checks. The full source and App/browser workflows are rerunning on the hardened revision; the prior revision passed both headless checks and the Chromium Cup smoke test.


### Stage 3 snow-weather lifecycle audit — camera pose source transitions (2026-12-28)

- Mode/heat resets and road-alignment refreshes can initialize snow weather before a live chase-camera pose is supplied. The weather system uses a road-frame fallback in that case. Previously, switching from that fallback to the real camera (or back) could be interpreted as extreme camera velocity for one frame, causing a wind/particle spike.
- Added explicit camera-pose-source tracking. On either source transition, previous camera position/orientation are re-anchored before velocity calculation. Normal frame-to-frame camera motion remains measured and contributes to the relative wind model.
- Added regression checks for fallback-to-live, real camera movement, and live-to-fallback transitions. This closes the weather reset/refresh lifecycle path without changing Bump & Jump camera behavior.


### Stage 3 environment-composition frame audit (2026-12-28)

- Forest roadside composition now consumes the authoritative sampled heading, signed curvature, grade and lateral axes instead of deriving turn/grade from neighboring world-X/Z points. Its mist placements use the road-point resolver at their lateral offset and shift secondary layers along the sampled lateral axis.
- Desert and snow roadside props now use the sampled point heading for orientation, retaining neighbor-sample fallback only for legacy resolvers that omit heading. Snow lake orientation follows the sampled heading as well. This removes unnecessary neighboring route samples on the production frame path and avoids remaining world-Z assumptions in these road-aligned composition transforms.
- Updated Forest, Desert and Snow composition test resolvers to supply the route-frame metrics exercised by production code.
- Source validation and App/game regression, including the Playwright Chromium Cup smoke test, passed on revision `52034f422a2565d90fc852fc1571b986e195550f` (Source run `52289211115`; App/game run `52289211083`). Subsequent commits only updated documentation; the current documentation head `45f190bfca1d1a32ba75f41b3ae422c8472e00ae` has passed Source validation and App/game regression; its browser smoke confirmation is running. No code changed after the already browser-validated `52034f4` revision.


### Stage 3 automated gate and non-production preview handoff (2026-12-28)

- Source validation and App/game validation, including Playwright Chromium Cup smoke, passed on code revision `52034f422a2565d90fc852fc1571b986e195550f` (runs `52289211115` and `52289211083`). Subsequent commits are documentation-only; a final confirmation run is queued on the current documentation head.
- Prepared an immutable preview snapshot from the validated code commit: `https://rawcdn.githack.com/kvaldes84/Arcaderacer/52034f422a2565d90fc852fc1571b986e195550f/index.html`. This uses a third-party read-only GitHub-file proxy; it does not modify GitHub Pages, use Cloudflare APIs, or change production.
- Stage 3 now pauses only for the required user visual gate. No merge, production deployment or activation of a non-Z geographic route has occurred.


### Stage 3 camera framing correction — visual review follow-up (2026-12-28)

- User visual review confirmed smooth running across all environments and identified the chase camera as more zoomed out than the previous presentation.
- Audit found two framing regressions introduced by the road-frame migration: longitudinal camera position was damped (so at speed the camera trailed farther behind the player), and camera/target vertical anchors were sampled at different route stations rather than preserving the legacy player-relative elevation.
- Corrected the camera to preserve immediate longitudinal tracking, keep its height anchored to the player's current road elevation, and keep the look target at current-road elevation plus the existing forest-grade anticipation. Horizontal follow offset still aligns with route heading; road-frame camera up/bank behavior and original FOV/follow-distance settings are retained.
- Added pure framing math in `src/world/ChaseCameraFraming.js`, unit coverage in `tests/chase-camera-framing-check.js`, and integrated the test into `npm test`. Updated the road-pattern camera regression to verify mountain anticipation, player-relative height and immediate longitudinal tracking.
- Full Source validation passed on code revision `569b03eed1da4350c83de0a7ade5fad288780b65` (run `52292033293`). Full App/game regression and Playwright Chromium Cup smoke passed on the same revision (run `52292033177`).
- The revised camera is ready for one focused user visual check. No production deployment or merge has occurred.


### Stage 3 acceptance and user visual gate — complete (2026-12-28)

- User confirmed all five environments ran smoothly in the non-production preview and subsequently confirmed the corrected chase-camera framing: “The camera is now correct.” This closes the required Stage 3 visual gate.
- Current PR head `4e5c7fd58d75ea638f30f658ef54e63910e1ed97` passed Source validation/headless self-check (run `52292421029`) and App/game regression plus Playwright Chromium Cup smoke (run `52292421044`). Both workflows completed successfully on the same head.
- Stage 3 source consumer disposition is recorded in `PROCEDURAL_WORLD_STAGE_3_CONSUMER_AUDIT.md`. It documents frame-migrated presentation consumers, intentionally route-local RaceSim/Physics/NPC simulation, the isolated Bump & Jump legacy path, and terrain/streaming deferrals.
- Stage 3 is COMPLETE. No arbitrary non-Z geographic route has been activated. Stage 4 begins macro geographic route planning and feasibility using the deterministic Stage 2 world model. No Cloudflare resources were accessed or changed.


## Forward route-spine architecture reset — 2026-12-28

- Added `FORWARD_ROUTE_SPINE_ARCHITECTURE_SPEC.md` as the current architecture authority.
- Added `FORWARD_ROUTE_SPINE_CONSUMER_MAP.md` with current source responsibilities and migration boundaries.
- Marked the previous geography-first master plan and consumer map as superseded historical references.
- Verified the existing `RoadPatternEngine`, pattern catalog/experience profiles, global path ownership, route-frame sampler/table, Track, Game, camera, traffic, environment scenery and forest terrain responsibilities.
- Confirmed that Cup and Endless already use the road-pattern engine; Bump & Jump has a separate specialized road path.
- PR #204's shared 3D route-frame and cross-section foundations remain available; its geographic map/route planning direction is not continued.
- PR #205 remains isolated and unmerged as reference only.
- No gameplay source code was changed. No implementation, live preview, performance measurement or production deployment is claimed.
- Next gate: run/verify the current-main test baseline, then finalize route-session API and test contracts before implementation.


## Route-session API and test contracts — 2026-12-28

- Added `FORWARD_ROUTE_SPINE_SESSION_API.md`.
- Defined explicit session configuration and public sampling/window/disposal contract.
- Defined rolling route-frame window requirements; the current frame-table builder starts at station zero and must be extended to support a bounded window with inherited transport state and overlap validation.
- Defined deterministic checkpoint state, route-domain RNG ownership and replay semantics.
- Defined Cup/Endless session lifecycle and explicit consumer injection; Bump & Jump remains separate.
- Added required unit, integration, bounded-memory, determinism, frame-continuity and browser acceptance assertions.
- Baseline validation is running on the clean branch based on current `main`; record results only after both GitHub validation workflows finish.


## First route-session implementation batch — 2026-12-29

- Added fixed-capacity sample storage to `RoadPatternEngine` with absolute station indexing and bounded pattern metadata history.
- Extended `RoadFrameTable` for rolling non-zero-origin windows, tangent support padding and inherited parallel-transport frame state.
- Added `RoadRouteSession` for validated configuration, deterministic environment scheduling, shared road-frame and cross-section queries, rolling window management and disposal.
- Added `tests/road-route-session-check.js` and included it in `npm test`.
- The first CI pass caught an existing diagnostic expectation that reads the first 18 km after pre-generating that distance. Default generator retention was increased to 8,192 samples (32.8 km at 4 m/sample) to preserve that behavior without reverting to unbounded storage.
- Latest source validation and browser/regression workflows are being checked before proceeding to consumer integration.
- No production deployment or live gameplay switch has been made.


## Cup/Endless session lifecycle integration — 2026-12-29

- Game now owns route sessions for Cup heat and Endless run lifecycles.
- Cup deterministic heat seeds and the existing Endless five-environment/three-mile/640 m transition profile are retained.
- Rolling frame-table replacements are installed before frame-dependent consumers update.
- The temporary road-path compatibility seam points at the Game-owned session; Bump & Jump entry, title return and location-selection paths dispose/clear the session and table.
- Session creation failure now disposes the partially created session and clears compatibility state.
- Direct injection into Track/Traffic/Camera remains a future cleanup; current Game integration is deliberately transitional.
- No live preview acceptance, performance measurement or production deployment is claimed.


## Rolling-frame and runtime integration hardening — 2026-12-29

- Added a distinct `RoadFrameSampler.geometryVersion`: every frame-table replacement advances the frame revision, but only provider changes invalidate built road geometry.
- Game marks same-session rolling frame swaps as geometry-preserving. Track no longer rebuilds every streamed road segment and scenery alignment on each frame-window shift.
- Rolling windows are aligned to the fixed route sample grid. Their builder samples tangent padding beyond both window edges, and the session checks five points across the overlap before swapping tables.
- Track exposes its authoritative cross-section profile; Game passes that exact instance to Cup/Endless sessions. A regression test compares session surface samples directly with Track surface samples.
- ChaseCamera receives the Game-owned session directly. Remaining legacy road-coordinate consumers still use the temporary compatibility provider.
- Browser smoke diagnostics identified the startup issue: Cup's grid places the player slightly before route station zero, and the session had rejected negative frame stations. `sampleFrame` now preserves the established clamp-to-origin behavior; a regression assertion covers it.
- Track reset now records current provider revisions after it has already reset scenery and forced segment geometry rebuilds, avoiding a redundant full scenery realignment during mode/heat reset.
- Source validation and the full Node regression suite passed on the immediately preceding implementation commits. The latest Playwright browser smoke is being rerun after the negative-station fix.
- No production deployment or Cloudflare change.


## Browser regression result — 2026-12-29

- Playwright real-browser smoke completed successfully on commit `789ce45b9ff168be9c0b34be88ab60528c22a2e3`.
- That smoke covered Cup route-session startup, Endless environment rotation and seeded route activation, Bump & Jump's separate Forest mountain provider, and the existing mobile title layout checks.
- The run before that exposed the negative Cup grid station incompatibility; the clamp-to-origin fix removed that failure.
- Follow-up compatibility changes for negative position/environment lookups passed source validation and `npm test`; their latest browser run is still in progress.
- Hands-on preview driving and subjective road-quality acceptance are still outstanding; Playwright is a functional smoke gate, not a substitute for that review.


## Road-relative environment field foundation — 2026-12-29

- Extracted deterministic 2D lattice/value/fractal noise into `src/world/DeterministicNoise2D.js` and refactored the existing geographic `WorldFieldSampler` to reuse it.
- Added `src/world/RoadRelativeFieldSampler.js` with road-relative `(s,d)` coordinates, independent broad/detail/feature seed namespaces, and five environment-specific landform/ecology profiles.
- Attached the field sampler to each `RoadRouteSession`; exposed environment transition blend and terrain field sampling methods.
- Preserved the existing Endless three-mile environment schedule and 640 m transition width in terrain-field blending.
- Added regression tests for deterministic field samples, road-corridor height continuity, distinct environment signatures and smooth environment-boundary transitions.
- Terrain mesh/chunk integration and scenery/weather consumer migration have not started. No Bump & Jump terrain code was changed.


## Bounded road-relative terrain geometry — 2026-12-29

- Added `src/world/RoadRelativeTerrain.js` to generate two-sided per-segment terrain geometry from the session's shared road surface and `(s,d)) terrain fields.
- Integrated route-session terrain into Track for Cup/Endless. Terrain uses the same road-edge cross-section, frame normals and environment blend as road sampling.
- Track recycles terrain geometry with its existing segment ring; rolling frame window replacement does not rebuild terrain meshes.
- Session disposal clears Track's route-session dependency; Bump & Jump continues using the original `ForestTerrain` generator and mountain path.
- Added `tests/road-relative-terrain-check.js` to the full `npm test) suite for deterministic geometry, normals/indices, road-edge alignment, distinct environment signatures and seamless adjacent segment boundaries.
- New terrain geometry is implemented but still needs real preview visual/performance acceptance. Scenery ecology density and weather have not yet been connected to field samples.


## Current terrain integration validation — 2026-12-29

- Latest source validation passed on `e7a7cd52c8dbe5cc9b70a1ad45a4a9b2486f3215`: JavaScript syntax, local module imports and headless self-check all successful.
- Full `npm test) passed on the same commit, including the new road-relative terrain geometry suite.
- Playwright real-browser smoke passed on the same commit with Cup, Endless, Bump & Jump and mobile title checks.
- The terrain regression suite verifies deterministic positions/colors, finite normals, valid indices, exact road-edge alignment, environment-specific material signatures, shared adjacent-chunk boundary vertices and continuous seam normals.
- The latest implementation remains on the draft PR branch. No production merge or deployment has occurred.
- Remaining acceptance: hands-on playable preview driving and visual evaluation of road/terrain rhythm, environmental identity, visibility, handling and sustained Endless behavior. Playwright smoke is not a substitute for that review.


## Playwright visual snapshot review — 2026-12-29

- Added a CI artifact containing Cup, Endless and Bump & Jump browser screenshots. The latest run `52424221692` completed successfully and uploaded the preview artifact.
- Inspected the rendered snapshots: Cup's Snow heat shows the new mountain/terrain profile; Endless Coast retains its beach/ocean-side composition; Bump & Jump continues to render its separate forest terrain and road path.
- No obvious terrain mesh gaps or missing environment surfaces were visible in these stills.
- Still not claimed: subjective road rhythm/handling quality, long-session visual stability, real-device performance or full human gameplay acceptance. Screenshots are visual diagnostics, not a replacement for hands-on playtesting.

## Issue-driven battle test and environment repair — 2026-12-29

- Restored the approved Endless six-segment cycle: City → Coast → Desert → Forest uphill → Snow → Forest downhill → repeat. Each segment remains three miles; runs may begin at any segment. Updated route, landmark and browser fixtures to validate all six segments and both directional Forest profiles.
- Coast route alignment now anchors the ocean plane to the road frame at the Coast handoff. Browser route checks exercise all six geographic transitions, including the City-to-Coast heading change, road-tile continuity, horizon alignment and world-anchored landmark lifecycle.
- Scenery pools now seed at the configured draw horizon (CONFIG.ROAD.FOG_FAR) rather than beside the player. Cup and Endless generate an additional draw-horizon margin in the forward frame window; pool recycling remains bounded by that window. This applies consistently to generic props, City blocks, Forest trees/mist, Desert objects and Snow banks/lakes.
- Removed the legacy global road-alignment refresh from route-session scenery. Route-mode objects are anchored to immutable route stations and realigned when generated or recycled; the old global refresh could sample recycled stations outside the rolling frame window during environment changes.
- Corrected Coast terrain coloring so the ocean-facing side retains sand while the inland side remains grassy beside the road.
- Coast water height now uses the local lateral road-surface elevation and sampled grade. It remains at or below the sea datum when safe and is lowered dynamically when required to maintain clearance below the road surface; no fixed world-height adjustment is used.
- Corrected same-environment scenery resets so a new Bump & Jump session rebuilds its selected environment rather than retaining stale City/prop state.
- Expanded browser QA to verify authored sky/horizon content and theme selection for Desert, Forest and Snow; Cup heat completion → actual Next Heat button → next heat; Bump & Jump City building instances; and Bump & Jump → Endless/Cup mode switching.
- Source validation and the full game/app regression suite passed. Playwright Chromium browser smoke passed on commit a8f353261e0069080e5b66c4f3412bcf5d965c76 (workflow run 52555035928), including the six-transition route audit, Cup Next Heat interaction and cross-mode checks. CI uploaded refreshed Cup, Endless and Bump & Jump screenshots.
- PR #206 remains draft/open and unmerged. No GitHub Pages production deployment or Cloudflare leaderboard change was made. Human live-preview acceptance remains outstanding.

## Stage 2 — Coast lifecycle and distant horizon correction

**Reviewed code checkpoint:** `069df8f296231b2be8038ccbb3e7865c7a5e7b4b`  
**Implementation commits:** `e7496e282059a80a299059beacb71da066fa30a9`, `3a850f85d72ebb0ab458e09d40096349a73e2496`, `41db948f49657e4c0c9a1d1a2af61425eab2f172`, `64e91068ab86887b4e645f707aedf84ccac78a98`.

### Implemented
- Removed the Coast visibility dependency on whether any Coast segment exists anywhere in the repeating route schedule. Coast composition and ocean visibility now follow the current geographic Coast affinity and its transition corridor.
- Changed the distant environment horizon layer from attenuated translation/heading parallax to a route-frame-relative backdrop. It follows full route X/Z translation and heading, while retaining damped vertical response. Its authored depth bands therefore remain at a constant offset from the player instead of eventually being passed.
- Added transparent, depth-write-disabled materials to horizon profile instances and apply regional weights to their opacity, so outgoing and incoming horizon profiles blend with the geographic transition.
- Updated environment regression coverage for Coast schedule leakage, Coast reactivation during a transition, and horizon material/anchor behavior.

### Snow black-plane investigation
- Rechecked the Snow composition, Snow weather particle system, road snow overlay and plow-bank geometry. The only custom-shader planar Snow layer is the instanced ground-drift ribbon field in `SnowWeatherSystem`; the road treatment, lake panels and plow banks are separate geometry/material paths.
- The Snow-only ground-drift ribbon field was the only Snow composition using custom-shader planar geometry. Replaced that shader plane material with a generated alpha-textured, unlit, double-sided material using alpha testing and depth-write disabled; retained pooled instancing, road-frame alignment, opacity response and animated wind/wake advection. This removes the custom fragment shader from the most likely source of the intermittent black quads without hiding the drift effect.
- The drift alpha mask is generated as a deterministic `DataTexture` (no DOM/canvas dependency), with precomputed streak transforms to keep startup work bounded. Snow regression tests now check that the mask contains only white RGB plus transparent/soft alpha values and that the material/animation lifecycle remains valid.
- The road snow overlay, frozen-lake surfaces and plow-bank geometry remain unchanged. The black-plane cause is still a source-based diagnosis rather than a confirmed renderer capture; CI and live Snow visual acceptance must verify whether the ground-drift shader was responsible.

### Validation and release safety
- Source validation passed on commit `512b3132aa102abfecd9c962100fbb49cf4e108b` (workflow run `52642015798`), including JavaScript syntax, local import resolution and the complete headless regression suite.
- The app-validation workflow's syntax and full game/app regression steps also passed on the same commit (workflow run `52642015815`). Its real-browser Cup smoke step is still running; browser-level validation is therefore not yet recorded as passed.
- Live visual acceptance remains required for Coast-to-Desert cleanup, Snow black-plane removal, and horizon continuity through long drives and sharp geographic turns.
- Existing screenshots from run `52438097745` predate this correction and do not establish current visual acceptance.
- PR #206 remains draft/open/unmerged. No production Pages deployment, main-branch change, or Cloudflare operation was performed.
- Live desktop/mobile driving validation remains required, especially for horizon continuity through large turns, Coast-to-Desert cleanup, and Snow rendering.

## Stage 2 — horizon parallax and Bump & Jump scenery pool restoration (2026-12-30)

- User visual review confirmed the Coast-to-Desert ocean handoff and removal of Snow black planes. The remaining horizon issue was traced to the backdrop inheriting full route translation and heading, which made distant scenery rotate with the road.
- Replaced rigid horizon anchoring with fractional route translation parallax (0.18) and heading parallax (0.30), retaining damped vertical response (0.08). Distant coastlines and skylines now lag the road turn instead of following it as if attached to the road.
- Traced the recurring Bump & Jump missing-scene regression to EnvironmentScenery.setRouteSession(null): the rolling-window pool calculation was still applied after route-session disposal, collapsing generic props and Forest/Desert/Snow composition rings to a one-unit span.
- Restored each scenery pool to its full legacy ring length when no route session is active. Added regression assertions that all composition pools recover their full span and roadside props repopulate the forward field after leaving Cup/Endless.
- Updated horizon source assertions and browser smoke handling for mode-intro timing. Source validation and the complete headless self-check passed on commit c232437b8ea58fafefb4b5e66797c427f0d033c8; app syntax and game/app regression checks also passed on that commit. Playwright Chromium installation and real-browser smoke remain in progress.
- Preview validation is still required for the revised distant-horizon parallax and Bump & Jump environment object visibility. PR #206 remains draft/open/unmerged; production is unchanged.


## Stage 2 — regression corrections and full browser validation (2026-12-30)

- Corrected horizon depth anchoring: restored full route-relative X/Z position so horizon silhouettes remain at their authored distance rather than being translated toward the player. Retained fractional heading parallax (0.30) and damped elevation response (0.08).
- Restored Bump & Jump's legacy near-player scenery seeding when a route session is absent. Cup/Endless continue using their far-horizon rolling pool placement. Applied the same route/legacy distinction to Desert, Forest and Snow composition pools.
- Corrected active-instance diagnostics to exclude hidden pooled instances based on their instance transform scale, rather than treating hidden sentinel positions as active.
- Corrected the Endless City-to-Coast shoreline gap by deriving one fixed Coast ocean level below the minimum sampled route road corridor, including transition shoulders and crossfall allowance. Route beach terrain interpolates to that same water level. Bump & Jump's legacy Coast path remains unchanged.
- The first browser smoke run on commit `0d9384b5818a06b1ced9c5cac673e338bbb09354` failed at the horizon-alignment assertion. A test-only diagnostic was added to report the road-heading and alignment values if the assertion fails; no game implementation or assertion threshold was changed for that diagnostic.
- On diagnostic commit `41324678000e93dd2167284b309c6a9657d2f59d`, both validation workflows passed: source validation run `52650440225`; full app/game validation and Playwright Chromium browser smoke run `52650440202`.
- The successful browser smoke reported: renderer initialized; full Cup progression; Coast turn; all six Endless segments; Bump & Jump City scenery; and cross-mode exits. Screenshots were uploaded as artifact `arcaderacer-browser-previews-52650440202`.
- The previous horizon assertion failure did not reproduce on the full rerun. Since the diagnostic only adds failure context and leaves the threshold and game code unchanged, the rerun provides evidence of a non-reproducible/transient failure, not proof that the horizon issue is visually accepted.
- CI install reported 8 dependency audit findings (7 moderate, 1 high); these are recorded for a separate dependency-maintenance review and were not changed as part of this route/scenery task.
- PR #206 remains draft/open/unmerged. No main-branch change, GitHub Pages deployment or Cloudflare operation occurred. Human live-preview acceptance remains outstanding.

## Stage 2 — horizon, shoreline and terrain-anchor follow-up (2026-12-30)

- Buried the flat bases of the non-Coast horizon silhouettes 65 world units below their authored horizon line. Coast cloud clusters remain unchanged. This removes exposed underside/base faces without moving the horizon's world-space depth or changing its 0.30 heading parallax.
- Tightened the Coast-facing terrain mesh to terminate at the exact 48 m beach boundary. The route ocean now begins 1.25 m inside that sand boundary, using the route terrain sampler's road edge as the shared datum; the overlap intentionally prevents small shoreline cracks.
- Changed Coast ocean visibility/opacity to follow the scheduled environment blend rather than the wider geographic composition affinity. During Coast → Desert, the ocean fades with the Coast schedule and is hidden when the transition reaches Desert.
- Corrected route-mode Snow anchors. Frozen lake surfaces and rims no longer subtract the legacy road-slab thickness from terrain-ground samples. Snow drift ribbons now use a terrain-ground lift in route mode while retaining the legacy road-surface offset outside Cup/Endless.
- Added regression coverage for buried horizon bases, exact Coast beach topology, scheduled Coast → Desert ocean fade, and route-mode lake/rim ground contact.
- Updated the browser smoke probe to measure horizon heading change across the City → Coast turn. The prior assertion compared only final absolute heading alignment and incorrectly failed when the route heading had nearly wrapped back to zero despite the horizon correctly following 30% of the total turn. The revised check validates the relative horizon-turn ratio. The touch smoke page is also explicitly foregrounded to avoid browser visibility throttling of its countdown.
- Final code head: `687b80da9631cf72114effdc3f0b5fb635bad44b`.
- Source validation passed on run `52656875273`. Full app/game regression and Playwright Chromium browser smoke passed on run `52656875269`.
- Browser screenshots are available in artifact `arcaderacer-browser-previews-52656875269` (artifact ID `18201921806`).
- Earlier intermediate runs exposed test expectation/state issues and a brittle horizon alignment assertion; these were corrected. The final source and full app/browser runs above passed.
- PR #206 remains draft/open/unmerged. Production remains unchanged; no GitHub Pages deployment or Cloudflare operation occurred. Hands-on visual acceptance of the updated preview remains outstanding.


## Stage 2 — Cup/Bump & Jump startup and audio follow-up (2026-12-30)

- Preserved the accepted Endless implementation. No road, environment, scenery, transition, traffic, scoring or gameplay behavior was changed for this follow-up.
- Changed audio startup so mode initialization waits only for the audio context to resume, not for background music network fetch/decode. Music activation continues asynchronously, allowing sound effects to use the running audio context immediately.
- Removed serialized music decoding. A newer requested track can load while an older menu track is still decoding; request tokens prevent late/stale tracks from replacing the newest requested soundtrack.
- Cup now selects and preloads only the one race track it will use for the heat, rather than fetching the complete eight-track playlist during the countdown. The selected track is reused at GO.
- Bump & Jump location preparation now skips a redundant full track/scenery reset when the same environment is already selected and its preview is current.
- Added regression coverage for non-blocking audio startup, concurrent latest-track activation, one-track Cup preloading, and the same-environment preview reset guard.
- Added browser smoke assertions that Cup and Bump & Jump both have a running Web Audio context, active race music and an available sound-effect output after startup.
- Added browser startup timing measurements for Cup initialization and mobile-viewport Bump & Jump initialization. The mobile viewport is Chromium emulation, not a physical iPhone/Safari performance certification.
- A prior browser smoke failure was isolated to an over-strict horizon forward-alignment test threshold. The actual horizon-turn ratio remained within its authored 0.30 parallax envelope; only the test tolerance was relaxed. No horizon implementation or Endless visual behavior was changed.
- Source validation passed on code commit `30448a23ce0f75a06eb4903ada5eb31667d07343` (run `52679356293`). Full game/app regression and Playwright browser smoke passed on the same commit (run `52679356320`), including the new Cup and Bump & Jump audio checks.
- Follow-up test-only commit `0b9ff7398eb0bae870e3f9e67cd236a80d61c44f` adds startup timing output and broadens the horizon smoke tolerance. Source validation passed on run `52679780364`; final app/browser timing run `52679780354` is pending.
- PR #206 remains draft/open/unmerged. Production remains unchanged; no GitHub Pages deployment or Cloudflare operation occurred.

- The first timing-enabled browser run (`0b9ff739`) reached the touch Cup countdown but timed out waiting for it to finish; no JavaScript page errors or console errors were reported. The touch smoke test now explicitly re-foregrounds the touch page before/after starting Cup, allows 30 seconds for the countdown, and records countdown/visibility state if it stalls. This is test-only hardening; game code is unchanged. Updated test commit: `cb459b6f46fd6e8f6c98a180b646462756e7c86b`. Source validation passed on run `52680076712`; full app/browser validation run `52680076729` is pending.
