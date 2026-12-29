# Locked-In Project Decisions

This file is the concise source of truth for durable Arcade Racer constraints. Detailed implementation history and evidence remain in the procedural framework master plan and execution log.

## Product and development
- Browser-first OutRun-style arcade racer inspired by the presentation and driving rhythm of Horizon Chase 2.
- No-cost development approach. Prefer free/open-source tools and assets with compatible licenses.
- Architecture must scale from the current demo toward a substantial long-lived game: modular, deterministic where needed, testable, performant, and extensible.
- The assistant is the sole coder. The user is the product owner/tester and does not need to write code.
- Research and inspect before implementation. Use measured evidence, not speculative tuning. Do not use AI gameplay simulations as a substitute for real gameplay tests.
- Routine implementation, validation, merge and deployment decisions are delegated to the assistant when agreed acceptance criteria are met. Pause for genuine user testing or a material scope/risk decision.

## Gameplay modes — protected boundaries
- **Cup:** preserve the existing five-racer elimination, scoring, ranking and lifecycle. Three distinct, non-repeating environments per cup, one per heat. Each heat uses five one-mile marker intervals (8,046.70 m). Preserve the three-second location screen before each heat.
- **Endless:** continuous distance-based play and environment rotation. No conventional track selection, laps, forks, alternate player routes, teleport/reset or finish line.
- **Bump & Jump:** isolated specialized mode. Preserve its one-crash/restart loop, jump, hazards, enemies, debris, collisions and destruction rules. Do not alter it during unrelated road/world refactors.

## Procedural road and world architecture
- The existing environment-aware RoadPatternEngine remains responsible for gameplay road patterns and road recycling/pooling.
- Geographic routing is a composable macro-geography layer, not a replacement for road-pattern generation or driving rhythm.
- Intended pipeline: geographic macro-route → spatially realized subregions → road-pattern composition → streamed/recycled runtime road sections.
- The active Cup/Endless gameplay road provider remains the existing Z-station system until every dependent consumer is explicitly adapted and validated.
- No arbitrary non-Z geographic route may enter gameplay until rendering, road boundaries, collision, physics, traffic/NPC AI, scenery, effects, camera and recycling all support it.
- Geographic planner success alone does not authorize production integration.
- Stage 4 geographic route planning must satisfy geometry, vertical smoothness, terrain/water/earthwork, Cup capacity, topology, seed robustness, route pacing, memory and generation-time requirements before Stage 5/6.
- Do not weaken feasibility constraints merely to increase acceptance rate.

## Vehicles and presentation
- Player-selectable cars: Main (default), GT, F40, IROC and Bronco II.
- One shared saved selected-car ID across modes; no per-mode selection.
- Player car variants are visual-only apart from geometry-aligned hitboxes; preserve the established physics balance.
- Keep approved menu, vehicle showcase, mobile/desktop layout and environment presentation behavior unless a task explicitly changes them.

## Release and backend
- Ordinary game releases use the GitHub Pages workflow.
- Cloudflare API/Worker deployment is reserved for leaderboard backend changes or diagnosis; do not use it for ordinary game deploys.
- Do not merge or deploy a feature until its acceptance criteria and relevant checks pass.
- Live gameplay acceptance requires an actual playable preview. Do not claim gameplay validation from source tests or synthetic simulations.

## Current project checkpoint — 2026-12-28
- Stages 1–3 of the procedural-world framework are complete; Stage 3 is merged through PR #204.
- Stage 4 Geographic Route Planner is in progress on architecture/geographic-route-planner, draft PR #205. It is diagnostic and not connected to gameplay.
- Current branch workflow and source changes must continue to respect all mode and road-system boundaries above.
- Current strict Stage 4D run 52372631741 passed standard syntax, full game/app regression and real-browser Cup smoke, but its strict geographic quality step failed. The old run is still completing its multi-seed diagnostic; detailed logs must be retrieved before choosing the next code change.
- Stage 4D remains blocked. Do not begin Stage 5/6, merge PR #205 or deploy.
