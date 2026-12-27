# Desert Environment Composition

## Baseline and design
Baseline main: 18417d19b4cae2f7b1c55538e7e1c6b41708b7a5. Existing Desert used generic cactus/mesa/shrub pools and one static mesa horizon; it had no regional controller or dedicated infrastructure. EnvironmentScenery owns shared lifecycle; ForestComposition is the fixed-pool procedural precedent.

Production design: five regions (Open Mesa Country, Canyon Passages, Rocky Plateaus, Desert Settlement, Dry Valley); three deterministic layers (geology, vegetation, human infrastructure); smooth profile weighting; road-relative placement; fixed instanced pools; explicit lifecycle. Generic Desert scatter is hidden while the new composition is active. The distant skyline uses three depth bands.

## Implementation
- Added `src/DesertComposition.js` with deterministic regional profiles, seeded placement, and fixed instance pools.
- Added six geological archetypes (mesa, butte, spire, ridge, boulder, canyon wall), three vegetation archetypes (armed cactus, yucca, scrub), and four human-infrastructure archetypes (service station, shed, utility pole, fence).
- Built compound low-poly geometries with per-part vertex colors and world-scale dimensions appropriate to each archetype.
- Canyon passages use closer geological placement and a higher canyon-wall composition weight; other regions retain more open geological spacing.
- Three fixed layers use 150 geology stations, 240 vegetation stations, and 100 infrastructure stations, each with two roadside positions.
- Regional profiles blend over the end of each 620 m zone. Placement is deterministic and recycled within bounded pools.
- Integrated reset, update, road alignment, environment activation/deactivation, and disposal through EnvironmentScenery.
- Replaced the single-band Desert horizon with three silhouette depth bands (11, 15, and 19 instances).
- Added automated profile normalization, regional identity, geometry, grounding, road-clearance, recycling, lifecycle, and horizon checks.
- No road-generation, mode, physics, traffic, hazard, leaderboard, or external-service changes.

## Release record
- Pull request: #194 — merged by squash.
- Merge commit: 3596331d2fd3fc05d14fb7daef67ea24c42ada49.
- PR head validation: Source validation and full App/Game validation passed; browser smoke passed.
- Post-merge main validation: Source validation run 52176013968 passed; App/Game validation run 52176013990 passed, including the browser smoke test.
- GitHub Pages build/deployment runs 52176012139 and 52176145599: build and deploy succeeded.
- Production URL: https://kvaldes84.github.io/Arcaderacer/
- No Cloudflare services or leaderboard configuration changed.

## Milestone status
- Stage 1 — Repository audit: complete.
- Stage 2 — Creative direction and architecture: complete.
- Stage 3 — Procedural regional system: complete.
- Stage 4 — Content and horizon integration: complete.
- Stage 5 — Automated regression and browser smoke: passed on PR head.
- Stage 6 — Merge and GitHub Pages deployment: complete.
- Remaining acceptance gate: user live visual review and physical-device performance verification.
