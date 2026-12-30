# ArcadeRacer — Adaptive Racing Intelligence and NPC Driving

## Project status
- Started: 2026-12-30
- Production baseline branch: `main`
- Production baseline commit: `cac3d9a2af474ffd6fafc6d816225848414ef070`
- Working branch: `feature/adaptive-npc-driving`
- Scope: ordinary racing NPC intelligence in Cup and Endless; Bump & Jump remains isolated.

## Verified repository baseline

### Repository and release state
- Default branch is `main`.
- Open unrelated draft PRs at baseline: #205 (Geographic Route Planner) and #203 (Coast-to-Desert geographic journey). Neither is part of this project.
- Baseline main CI passed on `cac3d9a2af474ffd6fafc6d816225848414ef070`: source validation, app/game validation, browser Cup smoke test, asset lifecycle check, and GitHub Pages deployment.
- The baseline contains no dedicated NPC-driving benchmark. NPC checks are embedded in `tests/self-check.js` and `tests/racer-contact-check.js`; the separate `test:locked-in-sim` script measures race pacing rather than driving decisions.

### Existing ownership
- `src/ai/NpcPlanner.js`: candidate lateral-position scoring, traffic/racer prediction, swept collision checks, passing target selection, defensive positioning.
- `src/ai/NpcDriver.js`: plan cadence, target tracking, steering, throttle and brake execution.
- `src/race/RaceSim.js`: Cup opponent and traffic orchestration, race pacing, collision and scoring integration.
- `src/traffic.js`: Endless civilian traffic, using the shared NPC driver/planner.
- `src/ai/YoYoGovernor.js`: competitive speed-target governor, separate from path planning.
- Bump & Jump uses dedicated enemy, collision and hazard systems; it does not use the ordinary racing NPC driver.

Earlier NPC work on branches `coordinate-npc-passing-gaps` and `feat-npc-defensive-personalities` is already represented in the current main implementation. Those branches are substantially behind main and are not suitable bases for this project.

## Baseline behavior and findings

1. Racing NPCs currently evaluate nine evenly spaced lateral target positions. A viable opening between sample positions can be missed.
2. The planner predicts other vehicles using current speed and a short lateral-motion forecast. It does not model a full tactical intent or uncertainty-aware trajectory.
3. If no candidate satisfies the strict safety gate, the planner holds the current lane and requests a panic brake. The driver applies at least `CONFIG.NPC.panicBrake` (0.45).
4. A passing target can be recorded even when the selected position is not actually clear of that target. In that case the current lane can become the stored pass offset, and the pass-commitment penalty can reinforce an ineffective commitment.
5. Cup traffic planning is synchronized before movement, but Cup racing NPCs are planned and moved sequentially inside `RaceSim.step`. Later NPCs can observe earlier NPCs after their movement for that same fixed step.
6. Curvature currently influences a preferred lateral racing line. Road grade/elevation is not part of the planner's decision inputs.
7. Vehicle dimensions are used for collision envelopes, but the racing-NPC road-position limit uses a mostly fixed margin rather than the individual vehicle half-width.
8. Four personalities (cautious, balanced, aggressive, defensive) exist. Their differences are limited, with personality chiefly affecting defensive-positioning strength; they do not yet express distinct passing and line-selection strategies.
9. Traffic and racing NPCs share the planner but have intentionally different policies. Civilian traffic reacts to civilian traffic only; do not silently change that established rule.

These findings identify credible mechanisms for excessive braking, missed gaps and abandoned passing. They are code-path findings, not yet measured claims about their frequency in live gameplay.

## Design direction

Improve the existing planner/driver rather than replacing it with a parallel AI stack.

- Build one consistent pre-movement racing-opponent snapshot per fixed simulation step.
- Generate candidate driving corridors from usable road width and vehicle occupancy, supplementing the existing broad candidates with obstacle-derived gap centers.
- Continue using swept vehicle-envelope checks, but distinguish a blocked path from a safe path with a short time-to-contact.
- Commit to a pass only when a viable passing corridor is selected. Reassess or release commitments when that corridor is no longer viable.
- Use graduated risk-based braking instead of applying the same panic brake to every no-safe-candidate result.
- Give profiles meaningful differences in passing preference, clearance preference, line stability and defensive behavior. Profiles must never grant speed bonuses or collision immunity.
- Keep race pacing and Locked In rules separate and unchanged during the initial intelligence work so measured changes can be attributed to driving decisions.
- Extend road awareness only where the current route representation supports it and where the change can be tested without altering vehicle physics.
- Keep Cup and Endless on the shared ordinary-racing AI path. Keep Bump & Jump completely outside the integration.

## Measurement and acceptance

Add deterministic decision tests and test-only telemetry for:
- Brake requests and brake magnitude in controlled scenarios.
- Cases where a safe passing corridor exists.
- Passing commitment validity and release behavior.
- Speed-target preservation through safe gaps.
- Predicted collision and TTC behavior.
- Deterministic behavior across repeated identical inputs.
- Profile-specific decisions without arbitrary speed differences.
- Order-independent decisions from a shared snapshot.

Automated tests validate decision logic and regression safety; they do not establish realistic driving quality. Live player validation remains required.

## Staged execution

1. Baseline and decision-test coverage.
2. Shared snapshots, corridor candidates and passing-commitment corrections.
3. Graduated speed response and meaningful personality policies.
4. Road/vehicle awareness refinements supported by current route data.
5. Cup and Endless integration, performance and regression review.
6. Browser smoke testing and user live gameplay validation.
7. Final review, merge and GitHub Pages deployment.

## Preservation and deployment constraints
- Preserve Cup scoring, elimination, heat progression and race pacing.
- Preserve Endless procedural gameplay and traffic rules.
- Preserve player manual control.
- Do not change Bump & Jump enemy/hazard behavior.
- Do not change RoadPatternEngine or the deterministic forward-generated road spine.
- Do not use Cloudflare for this work. Ordinary game deployment uses GitHub Pages.
