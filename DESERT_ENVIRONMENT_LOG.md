# Desert Environment Composition

## Baseline and design
Baseline main: 18417d19b4cae2f7b1c55538e7e1c6b41708b7a5. Existing Desert used generic cactus/mesa/shrub pools and one static mesa horizon; it had no regional controller or dedicated infrastructure. EnvironmentScenery owns shared lifecycle; ForestComposition is the fixed-pool procedural precedent.

Production design: five regions (Open Mesa Country, Canyon Passages, Rocky Plateaus, Desert Settlement, Dry Valley); three deterministic layers (geology, vegetation, human infrastructure); smooth profile weighting; road-relative placement; fixed instanced pools; explicit lifecycle. Existing generic Desert scatter is hidden while the new composition is active. The distant skyline now has three depth bands.

## Implementation
- Added `src/DesertComposition.js` with deterministic regional profiles, seeded placement, five geological forms, three vegetation archetypes, and four infrastructure archetypes.
- Added compound low-poly geometry with per-part vertex colors, including mesa strata, cactus arms, yucca leaves, settlement buildings, utility poles, and fence sections.
- Added asset-specific world-scale ranges so vegetation and structures remain readable at road scale.
- Three fixed instance layers use 150 geology stations, 240 vegetation stations, and 100 human-infrastructure stations, each with two roadside positions.
- Integrated reset, update, road alignment, environment activation/deactivation, and disposal through EnvironmentScenery.
- Replaced the single-band Desert horizon with three silhouette depth bands (11, 15, and 19 instances).
- Added automated profile, determinism, geometry, grounding, clearance, recycling, lifecycle, and horizon tests.
- No road-generation, mode, physics, traffic, hazard, leaderboard, or external-service changes.

## Milestone status
- Stage 1 — Repository audit: complete.
- Stage 2 — Creative direction and architecture: complete.
- Stage 3 — Procedural regional system: implemented.
- Stage 4 — Content and horizon integration: implemented.
- Stage 5 — Full regression, browser, and performance validation: in progress.
- Stage 6 — Merge, Pages deployment, and user live verification: pending.

## Acceptance gates
- Five regional profiles have normalized weights and smooth transitions.
- Fixed pools and deterministic generation; no per-frame scene-node creation.
- Roadside placement remains clear of the drivable corridor and uses shared road-height sampling.
- Vegetation and structures use world-space scales appropriate to their archetypes.
- Desert composition and horizon activate/deactivate cleanly without affecting other environments.
- Full Node regression and browser smoke checks pass.
- Live visual review and physical-device performance remain user verification gates.
