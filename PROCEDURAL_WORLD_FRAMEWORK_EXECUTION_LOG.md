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
- Recorded baseline CI: App and game validation run 52205827588 — success; Source validation run 52205827600 — success. The browser workflow is a Cup smoke test and does not certify visual geographic continuity.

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
### Deliverables
- PROCEDURAL_WORLD_FRAMEWORK_MASTER_PLAN.md (target architecture, principles, staged plan and global acceptance criteria).
- This execution ledger.
- Next: complete consumer inventory, architecture dependency map, migration/rollback plan, performance budget and test matrix before any new world-generation implementation.

## Mandatory stage gates
See the master plan for all Stage 0–8 objectives and acceptance criteria. No stage may be skipped or marked complete without evidence. Live visual acceptance is a separate required gate; no merge/deploy before it.
