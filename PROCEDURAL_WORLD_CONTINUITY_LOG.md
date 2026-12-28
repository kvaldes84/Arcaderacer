# Procedural World & Geographic Continuity — Execution Log

> **Status and scope notice (December 2026):** This is a historical specification for the earlier Endless-first geographic-transition vertical slice. Its X/Z-only frame, distance-cycle WorldPlan and Endless-only integration scope are not the target architecture for the current global procedural-world initiative. The current authority is PROCEDURAL_WORLD_FRAMEWORK_MASTER_PLAN.md and its Stage 1 specifications, especially PROCEDURAL_WORLD_STAGE_1_ROUTE_NETWORK_AND_COORDINATE_DECISIONS.md. Retain this document as historical implementation context and a record of reusable work; do not treat conflicting mode scope or coordinate details here as current requirements.

## Current status

Stage 1 complete. Stage 2 foundation implementation is on branch feature/procedural-world-geographic-continuity. No production code from this work has been merged.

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

Coast → Desert vertical slice. Must include a world-anchored coastline, route intent that moves inland, continuous terrain/ground/vegetation/geology fields, persistent distant landmarks and bounded streaming. Stop for live visual verification after the complete journey is playable.

## Stage 4 — Expand directed journeys

Implement Desert → Forest, Forest → City, City → Snow and Snow → Coast through data-driven profiles and reusable systems. No pair-specific fade implementations.

## Stage 5 — Environmental continuity

Coordinate elevation, temperature, snowline, snow accumulation on existing objects, wind, precipitation, visibility, lighting, road/ground surface states and audio.

## Stage 6 — Long-session and device audit

Test multiple cycles, deterministic replay, object recycling, stable identities, memory/draw calls/frame time, desktop and mobile performance.

## Stage 7 — Integration, regression and release

Run full source and browser validation. Verify Cup and Bump & Jump isolation. Merge and deploy through GitHub Pages only after all automated gates pass. User live verification remains mandatory for visual acceptance.
