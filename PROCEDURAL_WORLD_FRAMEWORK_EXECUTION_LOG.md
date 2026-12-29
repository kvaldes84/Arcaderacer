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


### Stage 4A — Route-planner contracts and capacity model (2026-12-28)

- Created `PROCEDURAL_WORLD_STAGE_4_GEOGRAPHIC_ROUTE_PLANNER_SPEC.md` before implementation. It defines a renderer-independent macro-route planner and explicitly keeps generated routes inactive in Cup/Endless until later mode integration gates.
- Added `src/world/WorldRoutePlannerContracts.js`: explicit versioned planner configuration, current Cup marker-derived heat capacity, three-region deterministic Cup route requests, directed connector resolution, unique five-region Endless Hamiltonian cycle candidates and per-environment capacity reports.
- Current Cup minimum is derived from five markers × 1,609.34 m = 8,046.70 m; lead-in/runout are separate explicit values. No map bounds, tile dimensions, planning resolution, curvature radius or production feasibility limit is silently selected.
- Planner feasibility thresholds are required configuration inputs; route sample spacing may not be coarser than the supplied search-cell resolution. These are route-planning parameters, not renderer tile sizes.
- Added `tests/world-route-planner-contracts-check.js` and registered it in `npm test`. Coverage includes all 60 ordered Cup triples, 12 unique Endless cycle candidates, deterministic ordering, heat capacity, undersized-region rejection and invalid configuration.
- Stage 4A contracts and deterministic route-request tests are implemented. Stage 4B spatial search/core/Cup transfer planning and Stage 4C isolated Endless cycle assembly are now implemented in the current branch; current-head validation and Stage 4D profiling remain in progress.


### Stage 4B — Spatial core/connector network implementation (2026-12-28)

- Added `src/world/WorldRouteSearch.js`: deterministic spatial planning grid sampled from WorldFieldSampler; traversability constraints for land mask, road suitability, terrain slope and water clearance; A* with no diagonal corner-cutting; seeded neighbor tie ordering; soft elevation/climate progression costs; bounded search expansion; path simplification with continuous field revalidation; route resampling; grade-run, curvature and actual climate/region profile reporting.
- Reused typed-array scratch buffers for both region and geology weights during grid construction and continuous route validation to avoid per-sample allocation churn.
- Added explicit `minimumLandMask`, `maximumSearchExpansions` and `corePortalInsetFraction` configuration. All physical feasibility limits and search resolution are explicit inputs. Bridge routing is deliberately rejected until bridge structures are implemented.
- Added `src/world/WorldRouteNetworkPlanner.js`: validates the world descriptor, builds five continuous region-core corridors, verifies Cup capacity before connector work, and attempts up to 20 directed Cup transfer alternatives using geographic transition intent. A direct connector may be absent when the graph still provides a valid shortest transfer path through intermediate connector/core sections; the planner rejects only when any ordered region pair is unreachable.
- Core portals now try four deterministic axes through each region footprint (major, minor and two diagonals) at the configured inset. The selected axis and rejected portal attempts are retained for diagnostics; every accepted core must still meet full Cup capacity including join allowance.
- Added/expanded tests for route clearance, deterministic adaptive portal selection, shortest Cup transfer paths, all 60 ordered Cup triples, separate Cup/Endless connector sets, and topology candidate accounting. The strict quality profile, 4-inset portal sweep and multi-seed profile are exposed as explicit `npm run profile:route-quality`, `npm run profile:route-portals` and `npm run profile:route-multiseed` commands rather than being repeated in every default regression run.
- The network regression uses an explicit 120 km × 120 km test world, 1,000 m planning grid and 500 m route samples. Those are test fixture values only; no production world extent, planning resolution or tile size has been selected.
- The earlier Stage 4B validation results apply to the prior direct-connector implementation only. Current source/app validation for the latest topology and adaptive-portal changes is pending; earlier runs exposed and drove fixes for endpoint-clearance handling, floating-point portal comparisons, missing test clearance configuration and cycle connector intersections.



### Stage 4C — Closed Endless loop assembly and frame seam (2026-12-28)

- Added `src/world/WorldRouteLoopAssembler.js` and `tests/world-route-loop-assembler-check.js`.
- The loop assembler consumes the isolated Endless connector set rather than the Cup transfer alternatives. The planner enumerates 12 unique region orders and attempts cycle-specific connector sets in deterministic geometric-lower-bound order until one passes core/connector intersection checks. The loop assembler then performs definitive join, capacity, self-intersection and frame-seam validation. The selected route is not yet proven to be the shortest actual loop among all 12; this limitation is recorded rather than hidden.
- Each core and connector is trimmed by the explicit `coreJoinBlendLengthMeters`; cubic-Hermite curves bridge every route junction using endpoint tangents sampled from the adjacent corridors. Each curve is continuously re-sampled and revalidated against land, road suitability, slope, water, grade and region-core constraints.
- The active Cup core length is rechecked after removing both join blends from each region core. The loop is rejected if any remaining core cannot host the full configured heat distance.
- Assembles a closed centerline with exact position closure and monotonic spatial station, then builds a `RoadFrameTable` using a separately configured frame-sample spacing.
- Validates loop position, tangent and lateral-frame seam. The resulting frame table uses rotation-minimizing parallel transport and does not change the active Cup/Endless route provider.
- Added separate `frameSampleSpacingMeters` and explicit `coreJoinBlendLengthMeters` configuration. Frame sampling may be finer than macro corridor samples but not coarser; join blend must span at least two frame samples.
- Source validation passed with the full route loop test on revision `54befc4cb267fdae7edc78ee1244e260112aec14` (run `52297245004`). App/game regression and Chromium Cup smoke were running on that revision; a follow-up route-ID identity-only fix is being validated on the current head.
- Stage 4D remains: multi-seed route quality, loop length distributions, route intersections, core capacity margin, generation time and memory profiling across multiple explicit bounds/resolutions. No production map size or planner resolution has been chosen.


### Stage 4D — Current profiling and robustness work (2026-12-28)

- Stage 4D is still IN PROGRESS. The camera correction from Stage 3 has been visually accepted; no new user test is required at this stage because the geographic route planner is not yet connected to live gameplay.
- The first strict profile of the earlier single-cycle topology exposed an extreme maximum frame curvature (minimum local radius about 17.8 m at the current 76 m/s game speed), despite much lower percentile curvature. This is a route-quality defect, not an accepted production result. The profile now reports the exact route section and neighboring points at the maximum-curvature station so the source can be identified before any curvature limit is selected.
- That same 120 km × 120 km, 250 m-grid profile produced a 395.9 km loop, 1.27 million expanded nodes, approximately 280.1 seconds of route-planning time and about 358 MB additional RSS. This is not acceptable as a browser runtime default. The profile also showed individual core lengths from about 8.1 km to 38.9 km and connector lengths up to about 109.5 km; world scale, portal placement and transfer pacing therefore require further profiling before production settings are selected.
- A three-seed profile previously showed only one of three seeds producing a complete route under its initial portal configuration. Four deterministic portal orientations are now attempted per core; the updated multi-seed profile includes per-axis rejection diagnostics. Acceptance rate and generation cost still need remeasurement.
- Latest code changes are under automated Source and App/game validation. No PR merge, GitHub Pages deployment or production change has been made. Bump & Jump and Cloudflare/leaderboard systems remain untouched.


## Stage 4D baseline profiling checkpoint — 2026-12-28

### Validation
- Current standard source checks passed.
- Full game/application regression suite passed.
- Chromium browser smoke passed: renderer initialized and Cup, Endless and Bump & Jump launched without uncaught runtime errors.
- Stage 4D strict route-quality profile and three-case multi-seed profile completed in CI run `52341177519`.
- The profiling commands exited successfully, but their current assertions are diagnostic/permissive: the multi-seed script only requires at least one accepted case. The profile result is **not** Stage 4 acceptance.

### Strict profile — seed 87231, 120 km × 120 km bounds, 250 m planning grid
- A complete closed loop was assembled: 395,918 m circumference.
- Five core lengths: Coast 38,934 m; City 8,092 m; Forest 25,411 m; Snow 9,482 m; Desert 16,004 m.
- City has only 45.5 m of Cup-capacity margin above the 8,046.70 m heat requirement.
- Selected Endless connectors total 292,258 m; individual selected connector lengths range from 21,762 m to 109,488 m.
- Maximum Cup transfer path is 162,706 m; median is 68,212 m.
- The selected loop has zero detected crossings, touches, overlaps or road-separation conflicts. Portal heading mismatch is approximately 2.1e-8 radians; position, tangent and lateral-frame seam errors are zero.
- Water clearance and road suitability pass the configured thresholds. Maximum water clearance minimum is 93.83 m; minimum road suitability is 0.589.
- Maximum sustained road grade is 8%; maximum vertical deviation/cut is 14.34 m; maximum fill is 9.53 m; no exceptional-grade run was required.
- The route is **not drivable-quality yet**: maximum selected-loop frame curvature is 0.05634 m⁻¹ (minimum radius 17.75 m); maximum raw connector curvature is 0.24544 m⁻¹. Frame curvature P99 is 0.00570 m⁻¹. The worst frame-curvature location is in the Snow-to-Desert section.
- Maximum grade change is 0.258 per 100 m. This is currently measured but not constrained by the vertical-alignment configuration; its hotspot and a suitable limit still require investigation.
- Planning took 313.3 s; loop assembly took 2.95 s; total generation took 316.3 s. Memory delta was approximately 153 MB heap, 19 MB external/array buffers and 385 MB RSS.

### Multi-seed profile
- 1 of 3 cases produced a complete route; 2 were rejected with `CORE_NETWORK_REJECTED`.
- Seed 87231 (120 km bounds, 250 m grid) was accepted.
- Seed 87232 (140 km bounds, 500 m grid) failed to produce a feasible Forest core portal pair.
- Seed 87233 (160 km bounds, 750 m grid) failed Coast and Forest core portal planning.
- The current three cases vary seed, world bounds and grid resolution simultaneously, so they do not isolate the effect of any one variable. The matrix needs to be expanded and structured.
- A 1/3 pass rate is not acceptable for a production world generator. Do not weaken terrain, Cup capacity, grade, water-clearance or topology constraints to improve this rate.

### Code-review findings
1. The A* path search stores one best state per grid node and does not include incoming direction/turn cost. Path simplification uses straight line-of-sight shortcuts, then `samplePolyline` linearly interpolates those segments. This preserves feasibility but can leave tangent discontinuities at grid corners, explaining the extreme curvature spikes.
2. `WorldRouteSearch` currently stores connector-avoidance edge caches in a strong `Map` keyed by temporary `WorldRouteAvoidanceIndex` objects. Those keys retain each index and its spatial buckets for the life of the search object. Replace object-keyed retention with a `WeakMap` while keeping the small numeric core cache in a normal `Map`; verify memory reduction against this baseline.
3. `fitWorldRoadVerticalAlignment` enforces grade magnitude and exceptional-grade run distance, but does not enforce a vertical-curve/grade-change-rate limit. The reported 0.258 per 100 m needs station-level diagnosis and a deliberate constraint.
4. The 120 km test world produces a 395.9 km loop and connectors as long as 109.5 km. This is a route-scale/pacing concern, not a production map-size decision. No production bounds or planning resolution are approved.
5. The City core capacity margin of 45.5 m is fragile. Establish a defensible capacity safety margin before treating the core catalog as robust.

### Repository changes
- Corrected `tests/world-route-search-check.js`: the restrictive search-budget fixture had omitted the required `minimumRoadSeparationMeters` setting. It now supplies 35 m; the production configuration contract was not weakened.
- Added a Stage 4D CI profile step. It is now gated behind the `run-route-profiles` label on PR #205 so ordinary documentation updates do not repeat the multi-minute profiling run.
- Updated PR #205's description to distinguish attempted direct connectors from reachable multi-hop transfers, and to state that the first feasible Endless cycle is not claimed to be globally shortest.

### Status and next work
Stage 4D remains **IN PROGRESS** and is not ready for gameplay integration. Next: correct temporary avoidance-index retention; diagnose and smooth horizontal curvature with field/topology revalidation; add a measured vertical-curve constraint; improve core portal/seed robustness; reduce route scale and generation cost; then expand the seed/resolution matrix and require robust acceptance. Cup and Endless active route providers remain unchanged. Bump & Jump remains unchanged. No production merge or deployment occurred.


## Stage 4D follow-up — connector cache lifetime correction

- Commit: `6d2159458ba0c9c3b52e34e84e0710dab6fddbc1`.
- Changed temporary connector-avoidance edge-validation caches from a strong `Map` to a `WeakMap`; numeric core-region caches remain in a normal `Map`.
- Rationale: the prior strong object-keyed cache retained each temporary avoidance index and its spatial buckets for the lifetime of the search instance. Weak keys align cache lifetime with the temporary index lifetime.
- Standard CI on this commit passed source validation and app/game validation, including syntax checks, regression suite and browser Cup smoke. The route-profile step was skipped in that run because the PR label was not present when that workflow execution evaluated its condition; the profile comparison remains outstanding.
- No memory improvement is claimed until a repeat profile reports heap, external/array-buffer and RSS measurements against the 385 MB baseline.
- Curvature investigation confirms that A* has no incoming-heading state or turn cost, simplification uses straight-line shortcuts, and corridor sampling linearly interpolates those vertices. This is a geometry-quality defect, not a terrain-clearance defect. The next correction must address path heading continuity and sampled-curve feasibility together, while preserving portal tangents and all existing terrain, water, earthwork, road-separation and self-intersection constraints.


## Stage 4D implementation and standards audit — 2026-12-28

### Scope and architecture review
- Rechecked the project instruction, design observations, procedural road feature specification, master plan, consumer map, current source and CI profile workflow.
- The active geographic-world work remains consistent with the accepted long-term direction: geography is authoritative; routes are planned through it; presentation is streamed from stable world coordinates; Cup, Endless and Bump & Jump retain distinct gameplay ownership. No fixed tracks, forks, lap resets or conventional track-selection system are being introduced.
- The procedural road-pattern catalog remains the local driving-rhythm layer beneath macro geographic routing. Initial gameplay activation remains Cup and Endless only. Bump & Jump road generation, hazards, enemy logic, jump and collision behavior remain excluded and untouched.
- Stage 4 remains diagnostic and isolated. No Cup/Endless route provider has been switched, and no production deployment or merge is authorized until Stage 4 quality gates and subsequent visual/integration gates are met.

### Verified implementation corrections
- The avoidance-index cache lifetime correction is present in current source: numeric core caches use a Map; temporary connector-avoidance indexes are WeakMap keys. Memory improvement is not yet established until the current-head profile completes.
- The current WorldRouteSearch source now uses eight incoming-heading states per grid node plus a dedicated start state. A nonnegative turn penalty is applied during A* expansion. This supersedes the earlier node-only search described in the initial Stage 4D audit. The turn penalty is currently hard-coded at 0.65 and is not yet part of the versioned planner configuration.
- The heading-aware search does not itself produce a continuous curvature-controlled road. The current pipeline still simplifies via straight line-of-sight shortcuts and emits a piecewise-linear sampled polyline. Terrain and avoidance checks are applied, but curvature continuity and a drivable curvature envelope are not enforced. This remains a blocking defect.
- The vertical alignment code measures maximumGradeChangePer100m but does not constrain it. No defensible vertical-curve limit has yet been selected or enforced. This remains a blocking quality gap.

### Validation audit
- Run 52345797330 completed successfully on its then-current source revision. Standard syntax, regression and Chromium Cup smoke steps passed. The Stage 4D profile commands also exited successfully, but their assertions were permissive and did not represent Stage 4 acceptance.
- Its measured accepted case remained poor quality: 395.9 km loop; selected connectors 21.8–109.5 km; minimum Cup core margin 45.5 m; maximum selected-loop curvature 0.05634 m^-1; maximum raw connector curvature 0.24544 m^-1; grade-change metric 0.258 per 100 m; planning 322.3 s; additional RSS about 291 MB. This run predates the current incoming-heading A* patch and must not be used to claim that patch's performance.
- The same multi-seed script accepted only 1 of 3 cases. It varied seed, world bounds and planning resolution simultaneously and only asserted acceptedCount >= 1. Its successful exit is diagnostic only and is not a robustness pass.
- Run 52347547404 targets the current heading-aware source revision. At the time of this entry, syntax, full game/application regression and Chromium Cup smoke steps had passed; its Stage 4D profile step was still running. Its results must be recorded separately when complete.

### Process corrections
- The master plan's working-branch reference is corrected to architecture/geographic-route-planner.
- Stage 4D must not be considered passed merely because a profile process exits zero. Diagnostic success, route-quality acceptance, seed robustness and runtime performance are separate results and must be reported separately.
- Next technical work: complete the current-head profile; implement curvature-aware route fitting with continuous terrain/avoidance/topology revalidation; enforce a justified vertical-curve constraint; establish Cup core safety margin and route-scale/pacing criteria; then run a controlled seed/bounds/resolution matrix. Do not relax geographic, terrain, water, grade, earthwork, capacity or topology constraints to inflate acceptance.

### Status
Stage 4D remains **IN PROGRESS / BLOCKED**. No live user test is appropriate yet because these routes are not connected to gameplay. No production integration, merge or deployment has occurred.


## Stage 4D heading-aware A* regression and CI diagnostic correction — 2026-12-28

- Current-head validation run `52347547404` completed with failure in the strict route profile. JavaScript syntax, full game/application regression and Chromium smoke steps all passed, including startup of Cup, Endless and Bump & Jump.
- The strict profile failed with `NO_FEASIBLE_ENDLESS_CYCLE`. All 12 deterministic five-region cycle candidates were rejected while attempting their connectors; the logged candidate diagnostics show connector search totals of 200,001 or 225,267 expanded states and only one topology attempt before rejection.
- The current A* expansion counter counts node-heading states (up to eight per grid node), while the profile still configures `maximumSearchExpansions: 200000`. The observed 200,001 state counts are consistent with the search budget being reached. This is the leading cause to investigate; it does not yet prove that raising the budget will produce a valid non-intersecting route.
- The heading-aware change is therefore not accepted. Do not silently increase the budget without profiling the resulting time/memory and checking route topology and curvature. Evaluate a lower, configurable turn penalty and/or a search-budget contract that explicitly distinguishes expanded heading states from unique grid nodes. Keep the search deterministic.
- The combined CI profile command used `profile:route-quality && profile:route-multiseed`; strict-profile failure prevented the independent multi-seed diagnostic from running. Workflow commit `816f391da9cdcb664953cba6d2ebfcb861bc8169` separates the two steps and allows multi-seed diagnostics to run after a strict-profile failure, provided standard regression and browser smoke succeeded.
- This current run did not produce new curvature or memory measurements because it failed before loop assembly. The cache-lifetime memory improvement remains unverified. No new seed-robustness conclusion can be drawn from this run.

### Required next investigation
1. Confirm the search-budget exhaustion path from connector-level diagnostics, including which connector and candidate route order hit the cap.
2. Compare the incoming-heading implementation against a controlled lower turn-cost weight without changing terrain, water, grade, earthwork, capacity or topology constraints.
3. Decide whether the budget is defined in expanded heading states or unique grid nodes, document the contract, and set limits from measured generation cost rather than silently multiplying it.
4. Add a path-level regression that proves the turn-aware search reduces avoidable heading reversals while remaining deterministic and preserving portal heading constraints.
5. Re-run strict route profile and independent seed diagnostics. Stage 4D remains blocked until a valid closed route is assembled and all geometric, vertical, topology, capacity, robustness and performance checks pass.


## Stage 4D follow-up audit — turn-cost contract and geographic intent — 2026-12-28

### Turn-aware search correction
- The hard-coded 0.65 turn-cost weight was moved into the versioned route-planner configuration as `turnCostWeight`, with a provisional default of 0.2 and validation range [0, 2]. The lower value is a controlled tuning change intended to reduce search detours while retaining a measurable heading preference; it is not an approved final tuning value.
- Added a pure, exported turn-penalty calculation and tests proving straight movement has zero penalty and 45°, 90° and 180° turns receive increasing costs.
- Search diagnostics now report heading-state expansions separately from unique grid nodes, and budget failures include both counts and the configured state-expansion limit.
- A first standard test run on the intermediate commit failed because a stale out-of-scope `turnCostWeight` reference remained in corridor diagnostics. The reference was corrected to read the validated config; a second stale duplicate reference was removed. Latest correction commits: `567e0caa7a3ef60deb7af315d58ea9becb5543c5` and `32e0ba43e505b8d78ee278795e5cc0c02ae31fbb`.
- The failing run `52350112343` tested the intermediate commit before the final scope fix; its failure must not be attributed to the corrected current head. Current-head standard validation is being triggered by this documentation update; results are pending.

### Geographic-transition representation gap
- The directed geography graph lists intermediate via-regions such as inland coastal hills, dry foothills, alpine transition and mountain descent. However, the current field sampler only emits spatial weights for the five macro environment regions. Intermediate via-region affinity is derived from those five macro weights plus elevation-band fit and contributes a soft A* cost; it is not backed by persistent spatial subregion fields or a hard minimum path-coverage requirement.
- Consequently, a connector can be labelled with a plausible via sequence without the route being proven to traverse each intended subregion in a meaningful spatial way. This is a material gap against the project's real-world geographic continuity and immersion goals.
- Stage 4D acceptance must include explicit subregion realization and route-coverage checks. The architecture should add deterministic spatial fields/footprints or corridor bands for the intermediate geographic regions, then validate ordered coverage and minimum traversal length. Do not solve this by simply increasing the soft affinity penalty.

### Search-budget and network-planning implications
- `maximumSearchExpansions` currently bounds heading-state expansions for each individual A* corridor attempt, not total work across the entire route network. The eight-state-per-node representation makes this materially different from the earlier node-only search budget.
- A separate network-wide expansion/time budget and accounting across core, directed-connector and Endless-cycle searches are still needed. The current network planner also recomputes connector paths for multiple cycle candidates; investigate reuse of validated connector alternatives and actual-route-length ranking before increasing search budgets.
- The profile workflow now runs strict and multi-seed diagnostics as separate steps. Run `52348872842` passed syntax, regression and browser smoke; strict route quality failed, and its independent multi-seed diagnostic was still running at the time of this entry. Its profile uses the older 0.65 turn cost and must not be used to judge the new 0.2 setting.

### Status
Stage 4D remains **IN PROGRESS / BLOCKED**. The turn-cost configuration fix is not accepted until current-head standard tests pass and a new strict profile demonstrates a feasible route. Curvature-controlled geometry, vertical-curve constraints, persistent geographic subregion fields, robust seed coverage, route pacing and browser-appropriate generation performance remain required before Stage 5.


## Stage 4D profile outcome — controlled seed matrix — 2026-12-28

- Run `52348872842` completed after the CI workflow was split. Standard syntax, full game/application regression and Chromium smoke passed. Both geographic profile steps failed, as expected for the current route quality.
- Strict profile: `NO_FEASIBLE_ENDLESS_CYCLE`. All 12 deterministic cycle candidates were rejected during connector planning. Connector diagnostics repeatedly reached the 200,000 heading-state expansion budget. No closed loop was assembled, so no current-head curvature or vertical-alignment measurements were produced.
- Multi-seed profile: **0 of 3 worlds accepted**. The script now correctly fails rather than treating one accepted case as sufficient.
  - Seed 87231, 120 km × 120 km, 250 m grid: no feasible Endless cycle; planning elapsed 242,268 ms; memory deltas approximately 13.9 MB heap, 66.1 MB external/array buffers and 223.9 MB RSS.
  - Seed 87232, 140 km × 140 km, 500 m grid: Forest core portal planning failed. One portal orientation found no corridor after 46,139 expansions; the other three orientations had no valid portal node.
  - Seed 87233, 160 km × 160 km, 750 m grid: Coast and Forest core planning failed. Coast's four portal orientations failed corridor planning; Forest had one smoothing-left-feasible-corridor failure and three orientations with no valid portal node.
- This matrix is still confounded because seed, world bounds and planning resolution all vary together. It proves the tested set is currently unreliable; it does not isolate which variable caused each rejection.
- The profile used the previous hard-coded 0.65 turn cost. It does not evaluate the new configurable 0.2 default. A fresh strict profile and controlled seed matrix are still required for the new configuration.
- The search algorithm and its configurable turn cost now change route output semantics. `WORLD_ROUTE_PLANNER_VERSION` was therefore incremented from 1 to 2 in commit `a5653a2bdd967a9d5e54dc67d56bc4d45f52ae7c`; the contract test now asserts version 2 and rejects version 1 configs. Current-head standard validation after this version bump is pending.

### Updated diagnosis
1. The four core portal orientations are insufficient for seed robustness. The planner needs a richer deterministic candidate set or route-aware world-anchor placement, with no relaxation of field feasibility.
2. A route candidate can fail during line-of-sight simplification/sampling even after A* found a path (`SMOOTHING_LEFT_FEASIBLE_CORRIDOR`). Smoothing must become a constrained curve-fitting stage that validates every sample and can request alternatives.
3. The current network planner repeatedly attempts connector searches across cycle permutations and reaches per-search state budgets. Add network-wide accounting and reuse/rank validated connector alternatives before simply raising limits.
4. A successful geographic transition needs spatially realized via-subregions, not just soft affinity scores derived from macro-region weights.

Stage 4D remains **IN PROGRESS / BLOCKED**. No gameplay integration, production merge or deployment has occurred.


## Stage 4D validation update — planner version 2 — 2026-12-28

- Current planner-version-2 standard validation completed successfully on run `52350969863`: JavaScript syntax, full game/application regression, Playwright Chromium installation and real-browser Cup smoke all passed. Source validation completed successfully on run `52350969888`, including the headless self-check.
- The earlier failed run `52350859006` / `52350859125` checked the intermediate PR merge commit before the corrected planner-version test was pushed. It failed because that earlier commit's contract test asserted an obsolete-version exception against `createWorldRoutePlannerConfig`, which intentionally creates a fresh current-version config. The test was corrected to call `validateWorldRoutePlannerConfig`, the API that validates persisted config versions. The current-head runs above passed.
- Geographic profile steps were skipped on `52350969863` because the `run-route-profiles` label was added after the workflow had already started and evaluated its job condition. A new workflow run must start with the label already present; no current-version-2 route profile result exists yet.
- The successful standard validation does not resolve Stage 4D blockers. The route profile must still test the new 0.2 turn-cost default, and the controlled seed/resolution matrix remains necessary.

## Scope audit correction — preserve the existing road-pattern system — 2026-12-28

Reviewing the uploaded project brief against the Stage 3 consumer audit exposed a necessary guardrail: the geographic route planner must not quietly become a broad replacement for the established road-pattern/recycling architecture. The original feature scope explicitly preserves an endless procedural arcade racer, reusable road-pattern building blocks, Cup heat determinism and existing Endless distance/environment progression; it excludes fixed tracks, forks, alternate routes, conventional laps, new physics and Bump & Jump changes.

Accordingly, the route planner remains a diagnostic macro-geography substrate. It does not own driving rhythm, pattern selection, segment recycling, collision, physics, traffic, scoring or mode lifecycle. Existing RoadPatternEngine remains the active Cup/Endless road-generation system. Stage 3 deliberately left RaceSim/Physics and NPC AI on station plus scalar lateral coordinates, so a future non-Z route cannot be activated until those consumers and the complete rendering/streaming/recycling chain are explicitly adapted and tested.

The Stage 4 route geometry can still support the approved geographic-transition goal, but only as a composable layer: geographic macro-route -> spatially realized subregions -> road-pattern composition -> streamed/recycled runtime road sections. No diagnostic loop, map dimension or route length is an approved production track or world size. This is now recorded as a hard integration guard in the master plan.


## Stage 4D source and diagnostic-contract audit — 2026-12-28

- Current source uses eight deterministic core portal-axis orientations per region; older references to four orientations describe an earlier planner revision.
- Horizontal route fitting now uses clothoid-style curvature ramps and portal tangent preservation. The configured target is 0.002 m^-1, but the current checks are not yet a single strict envelope: the fitter permits 1.5% numerical tolerance, corridor sampling permits 5%, and assembled loop-frame validation permits 10%. Final-loop quality assertions must be reconciled with one explicit acceptance threshold.
- Vertical alignment smooths terrain targets with a five-sample weighted average and projects the profile to per-edge grade limits. It reports maximum grade change per 100 m but does not enforce a vertical-curve/grade-change-rate bound. The profile remains piecewise linear between samples; this is a distinct quality gap from horizontal curvature.
- The multi-seed diagnostic currently fixes all three cases at 120 km × 120 km and 250 m planning resolution, varying only seeds 87231–87233. It asserts `acceptedCount >= 1`, not 3/3. Its purpose is diagnostic seed comparison; a 1/3 result is not robustness acceptance. Older entries describing confounded bounds/resolutions or claiming that the script requires all seeds to pass are historical/stale and must not be repeated as current behavior.
- At the time of this audit, the workflow's multi-seed step used `always()` and was not gated on strict-profile success. This could spend a second expensive profile budget after strict failure and risk exhausting the 30-minute job timeout. The workflow has now been corrected: multi-seed profiling runs in a separate job with `needs: validate`, so it starts only after standard validation and the opt-in strict route profile both pass. The opt-in `run-route-profiles` label was removed after starting the current run so maintenance commits do not automatically trigger repeated geographic profiles. Re-add it only for deliberate profiling.
- Strict profile run `52372631741` on source SHA `9fb862e7995ea3616f409fa2f8e418a151b00f83` completed with failure. The exact failure code and corridor diagnostics are not yet available because the old workflow continues into its multi-seed step after strict failure. Syntax, full game/app regression, Chromium installation and real-browser Cup smoke passed. The current branch workflow has since been corrected to run multi-seed only in a separate job after strict validation succeeds.
- No gameplay provider has been switched; Cup/Endless remain on RoadPatternEngine and Bump & Jump remains isolated. Stage 4D remains IN PROGRESS / BLOCKED.


## Stage 4D CI isolation correction — 2026-12-28

- Workflow commit `3fdb902697fffea74cda2bc4452678ec12726c11` moved multi-seed diagnostics out of the 30-minute standard validation job into a separate `route-multiseed` job with `needs: validate` and its own 30-minute timeout.
- This makes the dependency explicit: multi-seed diagnostics can run only after the strict profile and all standard/browser checks in `validate` pass. A strict-profile failure no longer triggers another costly route-generation workload.
- The `run-route-profiles` label is currently absent. The active run `52372631741` retains its already-evaluated original conditions and is unaffected; new commits will run standard validation only until the label is deliberately re-added.


## Stage 4D current profile transition — 2026-12-28

- Run `52372631741` strict quality step completed with **failure** on source SHA `9fb862e7995ea3616f409fa2f8e418a151b00f83`. Standard syntax, full regression, Chromium installation and real-browser Cup smoke passed.
- The old workflow definition then started its multi-seed step despite strict failure. That diagnostic is still running; exact strict failure diagnostics remain unavailable until the job completes and logs can be retrieved.
- The current branch workflow correction is already committed and separates multi-seed into a dependent job, so future runs will not repeat this wasteful behavior.


## Stage 4D acceptance hardening — 2026-12-28

- Seed-robustness gate strengthened in commit `4a68057893dd1e9e23ef1e9e4aa3bec39b603db9`: the controlled three-seed matrix now requires all 3 cases to produce valid routes. A 1/3 success can no longer pass the job. The matrix still isolates seed variation by holding map bounds and planning resolution constant.
- Strict single-seed profile instrumentation added in commit `a14d6c4c90f90d2c5fc422f7a498bbb58aeb4e71`: reports total elapsed time and process memory deltas (heap, external, array buffers and RSS) alongside cumulative route-search expansions. These are measurements only; no arbitrary performance threshold has been introduced before obtaining a clean baseline.
- The targeted strict run `52405510232` on the earlier source head `d09ff5ed4d4724777f7a9afe3e7fbb4010917251` had passed syntax, full game/app regression and real-browser Cup smoke and was still executing the strict route profile at last inspection. Its completion and diagnostic logs remain unconfirmed.
- The current branch head includes the two acceptance/profile changes above. No test result is claimed for these commits yet. The route profile run on the earlier head does not validate the newer commits.
- Vertical grade-change remains a measured-only metric. A vertical-curve/grade-rate acceptance limit and bounded smoothing implementation remain open; a defensible threshold must be derived from design speed and a stated vertical-acceleration envelope, then validated against route samples without relaxing terrain or earthwork constraints.
- No gameplay route provider has been switched. No production merge or deployment has occurred. Stage 4D remains IN PROGRESS / BLOCKED.


## Stage 4D self-intersection diagnosis and loop-erasure correction — 2026-12-29

- Strict profile run `52409881953` produced the first complete raw/simplified/fitted path-stage diagnostics for the recurring Endless `city>snow` connector failure.
- Across all 8 route-seed attempts, the same route geometry was returned (791,384 expanded heading states per attempt; 6,331,072 cumulative expansions for the rejected topology candidate).
- The raw A* path and simplified path each had one non-adjacent touch at approximately `(31,000, 14,250)`. The clothoid-fitted path converted that touch into one actual crossing. This disproves the earlier assumption that the crossing was necessarily created by A* crossing segments; the source path revisits a physical location and the fitter turns that contact into a crossing.
- Implemented deterministic repeated-grid-node loop erasure before simplification/fitting. The correction checks that loop removal preserves both portal headings and geographic via-intent affinity, audits the remaining raw path for non-adjacent contacts, and records removed-node diagnostics. Diagnostic mode now audits the pre-erasure, raw, simplified and fitted paths with open-corridor semantics.
- Added unit coverage for repeated-node, nested-loop, adjacent-duplicate and already-simple paths, plus integration assertions for loop-erasure metrics.
- Added complete structured failure JSON output and artifact retention so route diagnostics do not depend on potentially truncated GitHub Actions console output.
- Relevant commits: `6e3b478cc3c2ca090b56c18dd4fd47bd0c8b451a` (loop erasure), `f413b035ca78e063c2c8401b39748326be505b0f` (tests), `3cbcfdd3a2873624a5214cdf0514be8e69c97976` (structured diagnostics), `c8275e14134085e58dd6a47103c8a69f1947c825` (artifact upload), and `4d2c3d9a2bf02fc2398fd9a90d778abf3aec06f3` (network diagnostic propagation).
- These changes are committed but not yet validated by a complete latest-head workflow run. The route-profile label is temporarily absent while the combined changes are prepared; it will be restored for one final validation run.
- No production merge, deployment or gameplay route-provider switch has occurred. Stage 4D remains IN PROGRESS / BLOCKED pending the latest-head strict profile and multi-seed acceptance.
