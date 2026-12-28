# Procedural World & Geographic Continuity — Execution Log

## Current status

Stage 1 complete. Stage 2 foundation merged to main in commit 4b654543a98bfcc1c5d8dfa38ef856d49c1bb6f2. Stage 3 is being developed on feature/coast-desert-geographic-journey. No Stage 3 code has been merged or deployed.

## Approved product direction

Replace the rejected fade-based Endless transition with Procedural World & Geographic Continuity. The goal is a continuous geographic journey, not a smoother visual handoff. The game remains procedural and endless; no fixed tracks, forks, laps, new modes or handling changes are introduced.

## Stage 1 — Existing-system audit

Inspected main commit e494b5fc53397a46ab48ffc8d7249d95c575ac53, including Track, EnvironmentScenery, EnvironmentTransitionController, RoadPatternEngine, RoadPatternPath, ForestTerrain, CONFIG, package scripts and CI workflows.

Verified findings:
- RoadPatternEngine generates road lateral X and elevation Y against forward route distance; current world Z equals route distance.
- The road has 12 recycled 120 m segments, is 22 m wide and uses 4 m geometry sampling.
- Coastline surfaces and cliffs are rebuilt relative to the current road point and road normal.
- City building rows are generated alongside road-distance slots.
- Dedicated Forest, Desert and Snow compositions use the road point resolver and bounded recycling pools.
- EnvironmentScenery activates outgoing/incoming packages and changes opacity during transitions.
- Existing road pattern selection is environment-weighted but has no geographic region or landmark constraints.
- The current route representation cannot independently express persistent geographic features and a route moving through/away from them.
- Cup and Bump & Jump have distinct mode paths that must remain isolated.

Baseline automation:
- Main Source validation run 52201900571: passed, including JavaScript syntax, local module import checks and npm test.
- Main App/game validation run 52201900481: passed, including npm install, syntax checks, npm test, Chromium installation and the real-browser Cup smoke test.
- These are automated baseline results, not visual acceptance of Endless transitions.
- PR #201 was rejected during live gameplay review because its staged opacity crossfades still looked like separate environment packages being switched. Its fade-based design is superseded and must not be tuned as the new solution.

## Stage 2 — World-generation foundation

Objectives:
- Add a renderer-independent road-frame contract separating route station from world position.
- Add reusable geographic region descriptors.
- Add directed transition profiles for the five connections in the current Endless cycle.
- Add a deterministic WorldPlan that validates the route graph, computes profile windows and returns normalized region influence weights.
- Add unit tests for road frames, deterministic seeds, transition coverage, region normalization and invalid route connections.
- Preserve current visual behavior while introducing the new contract.

Implementation currently committed to the feature branch:
- Added RoadFrameSampler and the RoadPatternEngine position-sampling adapter.
- Added the geographic region catalog and five directed transition profiles.
- Added WorldPlan with deterministic domain seeds, variable profile windows and normalized region weights.
- Integrated the road-frame sampler into Track's existing EnvironmentScenery road-point resolver while preserving the prior road-surface vertical offset.
- Added road-frame and world-plan tests to npm test.
- Updated the legacy transition log to clearly mark PR #201 as visually rejected and superseded.

Execution audit:
- Initial Source validation passed syntax and import checks; the new RoadFrameSampler test passed.
- Initial WorldPlan test exposed an overly strict exact floating-point midpoint assertion (0.5000000000000001 vs 0.5). The implementation result is within numerical precision; the assertion was corrected to a 1e-12 tolerance.
- Full regression and App/game browser validation are being rerun on the corrected commit.
- No visual changes are intended in this stage.

## Stage 3 — First complete geographic journey

Implementation audit established the initial route model: route station remains the simulation coordinate, while the route-frame API exposes world position and orientation. The first Coast → Desert route intent uses a smooth 180 m inland sweep and 30 m elevation rise, with an equal return offset reserved for Snow → Coast so the five-environment cycle closes without unbounded lateral drift. Other transitions remain neutral until their geographic journeys are implemented.

### Stage 3 implementation audit and corrections

The initial branch was not a working geographic journey. A repository-level audit found that the call to `Track.setGeographicJourney()` had been inserted inside `Game.returnToTitle()`, where it referenced local variables that do not exist in that method. `Game.startEndless()` never configured the journey, so the new world field was not active during the race. This was corrected: Endless now creates the world plan and road path, derives the first Coast → Desert window and shoreline from the active road path, then configures the track before the run resets.

Additional corrections and implementation:
- Added an explicit geographic-journey clear lifecycle. Cup heat startup, location preview, Bump & Jump startup and return-to-title clear the Endless-only field so it cannot affect other modes.
- The coastline and spatial region field now use one shared seeded shoreline curve. The curve is anchored exactly at the journey entry and then recedes behind a broad inland headland over the following 900 m.
- Corrected the coastline beach/ocean offset contract. The previous anchored geometry subtracted the road-to-shore offset twice, displacing the beach and water from the intended shoreline.
- Coast roadside props remain streamed during the journey and their density is weighted by coast and inland-hill regions instead of disappearing as a complete environment package.
- Desert geology, transitional scrub and human structures now use separate regional weights. Human structures remain restricted to the destination desert; inland hills and dry foothills introduce geology and scrub progressively.
- The existing ground plane now samples spatial region weights in world coordinates and adds low-amplitude inland relief. Its larger mesh is updated at an 8 m distance interval rather than every render frame.
- Added a reusable, world-space GeographicLandmarkSystem. The coastal headland, inland ridge and desert mesa field are positioned from the transition catalog's landmark beats and remain fixed in world space while the player approaches and passes them.
- The geographic theme override is restricted to the first Coast → Desert transition. Later cycle repeats must receive their own geographic window rather than reusing the first shoreline anchor; full-cycle expansion remains future work.

New tests added:
- `tests/geographic-field-check.js`: shared shoreline curve, deterministic region weights and natural coast recession.
- `tests/geographic-landmark-check.js`: catalog-driven landmark placement, visibility lifecycle and cleanup.

### Self-audit follow-up

The first subdivided ground-plane implementation exposed a compatibility issue: the previous coast-ground remap assumed a single X segment. Applying that remap to a subdivided mesh collapsed the seaward half of the terrain. The remap was corrected to transform the complete grid from the coastline edge toward the inland extent, preserving the mesh topology in both the geographic and legacy coast paths.

Coastal beach vegetation was also moved from road-relative placement to the same world-space shoreline curve as the beach mesh. This ensures the outgoing beach props recede with the coast rather than following the road inland. The geographic journey test checks this alignment and the shoreline surface height.

### Validation results

- Source validation run `52210767510`: passed syntax checks, local module-import verification and headless self-check.
- App/game validation run `52210767481`: passed installation, syntax checks, the complete `npm test` regression suite, Chromium installation and real-browser smoke test.
- The browser smoke test exercises the Coast → Desert geographic field in a real browser context, including destination scenery activation, overlapping horizons, exact shoreline alignment, the isolated high-resolution terrain mesh, unchanged legacy ground mesh, three world-space landmarks, route-offset progression, the full 1,200 m coastline release and landmark retirement.
- The first run of the new journey test exposed only a test-tolerance issue caused by Float32 instance-matrix storage at large world coordinates. The tolerance was corrected to 0.01 m; the complete suite then passed.
- A further isolation audit found that the high-resolution terrain mesh must not replace the shared base ground in other modes. The implementation now uses a dedicated Endless-only mesh and restores the original ground path immediately on release; the browser test verifies the original ground remains at its baseline vertex count and visibility outside the geographic journey.

Stage 3 was rejected during live visual verification on 2026-12-27. PR #203 remains draft and unmerged. No production deployment has been performed. The live result did not meet the geographic-turn or transition-continuity acceptance criteria; see the corrective audit below.


Coast → Desert vertical slice. Must include a world-anchored coastline, route intent that moves inland, continuous terrain/ground/vegetation/geology fields, persistent distant landmarks and bounded streaming. Stop for live visual verification after the complete journey is playable.

## Stage 4 — Expand directed journeys

Implement Desert → Forest, Forest → City, City → Snow and Snow → Coast through data-driven profiles and reusable systems. No pair-specific fade implementations.

## Stage 5 — Environmental continuity

Coordinate elevation, temperature, snowline, snow accumulation on existing objects, wind, precipitation, visibility, lighting, road/ground surface states and audio.

## Stage 6 — Long-session and device audit

Test multiple cycles, deterministic replay, object recycling, stable identities, memory/draw calls/frame time, desktop and mobile performance.

## Stage 7 — Integration, regression and release

Run full source and browser validation. Verify Cup and Bump & Jump isolation. Merge and deploy through GitHub Pages only after all automated gates pass. User live verification remains mandatory for visual acceptance.


## Stage 3 live-test rejection and corrective architecture (2026-12-27)

The prompter verified the preview and rejected the result for two visible defects:
1. Fade-out/fade-in environment transitions remain visible; the handoff does not read as one continuously traversed world.
2. The road shifts laterally away from the coast instead of making a true 90-degree turn inland.

Repository inspection on the tested PR head confirmed the design mismatch:
- `RoadPatternEngine.samplePosition()` still returns `z = route station`; `routeOffsetAt` only adds a scalar to X. It cannot rotate the route heading or produce a 90-degree turn.
- The ordinary pattern engine caps its local heading at 0.18 radians. A geographic 90-degree turn cannot be represented as an ordinary road-pattern offset.
- `Track` road and snow mesh generation, segment placement, roadside hardware, and multiple gameplay render positions still assume world Z equals route station.
- `EnvironmentTransitionController` and `EnvironmentScenery.setTransition()` retain the legacy opacity crossfade path. Existing tests validate that generic crossfade, but do not assert the required Coast → Desert live journey is free from it.
- `RoadFrameSampler` already derives a tangent and lateral normal from world-space positions, but only EnvironmentScenery's road-point resolver uses the frame. It is not yet the authoritative frame for the road mesh, player, camera and traffic rendering.

Conclusion: the previous 180 m lateral shift is not a road turn. Stage 3 is not accepted and must not be merged or deployed.

Corrective implementation direction:
- Introduce an Endless-only parametric geographic centerline that returns world X/Z and heading from route station. Coast → Desert must execute a smooth, sustained 90-degree inland turn with bounded curvature and continuous tangent/position at entry and exit.
- Preserve route station and lateral position as simulation coordinates. Convert them through one authoritative road-frame transform for rendering; do not alter vehicle handling or collision rules to create the visual turn.
- Make the road surface, snow overlay, shoulders, edge markings, barriers, posts, scenery, player, traffic, NPCs, pickups, effects and chase camera consume the same world-space road frame. Add explicit tests for world position, tangent, normal, road width and alignment across the turn.
- Keep the existing straight-Z provider as the default for Cup and Bump & Jump. The geographic provider must be enabled only in Endless and must be cleared on mode changes and resets.
- Replace the targeted geographic transition's package opacity crossfade with spatially authored world composition. The coastline, terrain and destination formations must coexist in world space and pass naturally relative to the moving camera. Do not use material opacity to conceal the environment swap. Retain legacy transition behavior only where not yet replaced, but do not allow it to run during the Coast → Desert corridor.
- Add a real-browser assertion or instrumentation test proving the Coast → Desert path does not invoke the generic crossfade and that the route heading changes by 90 degrees while all road-attached objects remain aligned.
- Keep PR #203 unmerged; implement the correction on `fix/coast-desert-true-geographic-turn`, then request a new live visual verification before acceptance.

No code or production deployment has been performed for this correction yet.


## Prompter clarification — required Coast → Desert experience (2026-12-27)

The prompter clarified the expected experience after the live rejection:
- The road must genuinely turn away from the beach, not merely drift laterally. Target is a sustained 90-degree inland route-heading change.
- Beach and ocean geometry must not fade out. They remain world-anchored and are left behind/occluded naturally as the road turns inland.
- The player must drive through newly authored transition terrain tiles. These tiles contain a spatially coherent mixture of outgoing coastal features and incoming dryland/desert features.
- Desert objects, geology, ground materials and distant formations become progressively more dominant from tile to tile. The destination is reached when the corridor itself is fully desert, not when a timer changes the active environment package.
- The geographic corridor must be long enough to show a legible progression; the prompter suggested at least about one mile and explicitly allowed a longer distance if real-world landscape research supports it.

Research review:
- NPS descriptions of coastal dunes identify a natural sequence from exposed beach/foredune through more sheltered backdunes and increasingly established vegetation. Coastal dunes are a geomorphic system tied to beach sand supply, not disposable beach props.
- NPS coastal dune scrub descriptions document salt-tolerant shrub communities in backdunes, with plant diversity and structure increasing away from the exposed beach.
- U.S. Forest Service Southern California landscape descriptions identify broad mosaics: coastal scrub/chaparral, grasslands and woodland in foothills, then dry scrub, pinyon/juniper and exposed rock on the desert side. These are broad transition zones, not a universal sharp boundary.
- Sources: NPS coastal dune systems (https://www.nps.gov/subjects/geology/aeolian-landforms.htm); NOAA Coastal Dunes (https://repository.library.noaa.gov/view/noaa/35524/noaa_35524_DS1.pdf); NPS coastal dune scrub (https://irma.nps.gov/DataStore/FileSource/Get/2232001?filename=SFAN_PCM_Protocol_Narrative_v1.0_20160926.pdf); USFS southern California landscape mosaics (https://www.fs.usda.gov/psw/publications/documents/gtr-172/gtr-172-ch2.pdf).
- These references support the *sequence and intergradation* of landforms, not a universal transition distance. A fixed ecological mile measurement would be false precision.

Design decision for the game:
- Replace the current 2,012.3 m profile length with a **2,414 m (1.5 mile) initial corridor target**. This is a gameplay composition decision, not a claim about a universal real-world ecotone width. It provides room for a broad 90-degree road arc plus enough distance for several recognizable landscape tiles.
- Divide the corridor into deterministic, world-anchored streamed tiles/biome bands, nominally 150–200 m each (final spacing tuned to object scale and camera visibility). Tile boundaries must not be visible seams.
- Suggested progression: beach/backshore and foredune → secondary dunes and salt-tolerant scrub → coastal scrub/grassland → dry foothills with exposed rock and sparse shrubs → arid upland/desert scrub → fully established desert.
- Each tile samples normalized regional influence fields. Both outgoing and incoming asset families can coexist spatially; their densities, scale distributions, ground palette, terrain forms and distant silhouette composition change gradually. This is spatial placement/composition, not material opacity.
- Ocean/beach are world-space geography. Their geometry is not faded or retired on a distance timer. They naturally recede from view as the road's heading turns inland; where terrain blocks the view, normal depth/occlusion does the work.
- Desert becomes dominant only when the route physically reaches the desert region. At corridor end, the route and all streamed composition are already desert; there is no handoff event.

Critical architecture work before implementation:
1. Replace Endless's scalar X-offset route intent with a parametric world-space centerline (X/Z) whose tangent rotates continuously through 90 degrees. Preserve route station as simulation distance and lane offset as the gameplay lateral coordinate.
2. Make the same sampled route frame authoritative for road cross-sections, road markings, shoulders, barriers/posts, roadside scenery, player/NPC/traffic render transforms, pickups/effects, and chase-camera target/look direction. Audit every consumer currently assuming world Z equals route station. Do not alter physics/handling or Cup/B&J route providers.
3. Ensure road segment recycling and geometry sampling work across a curved centerline without seams, width changes, inverted normals, or detached edge hardware.
4. Replace Coast → Desert's generic opacity crossfade with a dedicated geographic composition path. It must not call `setTransitionOpacity`, must not hide the Coast package by timer, and must not swap the active scenery package midway through the corridor.
5. Implement deterministic tile generation with stable seed/identity, bounded object pools, world anchoring and region-driven density/asset selection. Keep beach/ocean anchored to the original coast; do not move them with the road.
6. Use terrain ridges/headlands, dune forms and distance/angle to naturally occlude the receding ocean. No transparency fade to simulate distance.
7. Add deterministic unit tests for the 90-degree heading, centerline continuity, curvature bounds, frame orthogonality, road-width invariance, tile region progression, ocean immobility, and Cup/B&J isolation. Add browser assertions that the targeted corridor never invokes opacity crossfade.
8. Run performance and recycling checks for repeated Endless cycles; avoid per-frame allocations and unbounded scene objects.

Acceptance is based on the live driving view: the player visibly turns inland; the beach remains a coherent place behind/alongside the route; intermediate tiles visibly evolve from coastal to arid; the fully desert scene is reached by driving into it; no fade-out/fade-in or sudden scenery swap occurs. PR #203 remains unmerged and production remains unchanged.
