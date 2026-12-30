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

## Road geometry and elevation decision

- NPC path planning operates in route-station and road-lateral coordinates. Those coordinates remain valid through horizontal curves and elevation changes.
- NPC vehicle models are positioned through `sampleRoadSurfaceFrame` and `setObjectOnRoadFrame`, which use the full 3D road frame, including grade and curvature. Road elevation therefore remains part of vehicle/world alignment.
- The planner uses horizontal road curvature to bias its preferred racing line and now calculates the usable lateral boundary from each vehicle's actual half-width.
- The current vehicle physics does not model grade-dependent gravity or traction. Adding an arbitrary uphill/downhill speed multiplier would create a new AI-only handling rule and could make NPCs unfairly slower than the player. No such multiplier is introduced. Grade-aware speed control should be reconsidered only alongside a validated grade-aware physics or visibility model.

## Implementation increment — current branch

- Added predicted obstacle-envelope corridor centers alongside the existing broad candidate search.
- Preserved the current lane when every candidate path predicts an actual collision; when all paths are collision-free but marginal in TTC, select the least-risk path and scale braking across a 2.2-second conflict horizon.
- Passing commitments now require a safe, adequately clear corridor. Existing commitments are reassessed when the target changes speed or the committed corridor becomes blocked; the stored pass offset follows the newly selected corridor.
- Cup racing NPCs and Endless traffic now freeze peer passing commitments before planning. All drivers coordinate against the same pre-movement positions and passing-intent snapshot, avoiding sequential update-order observations.
- Added data-driven cautious, balanced, aggressive, defensive, technical and opportunistic profiles. Profiles alter passing thresholds, clearance preference, line stability and defensive weighting, not speed ceilings.
- Defensive awareness now considers any faster rival closing from behind, scales defensive intent by race position, and uses a vehicle-width-aware separation target.
- Vehicle-specific widths and lengths are used in road-boundary limits, racer/traffic collision envelopes and front/rear surface-gap TTC prediction.
- Swept collision checks honor NPC reaction-delay and lane-change transition breakpoints, so predicted steering cannot take effect before the driver's reaction window.
- Safe side-by-side vehicles do not trigger braking solely because their longitudinal centers are close when their lateral collision envelopes remain separated.
- Added deterministic tests for narrow corridor discovery, blocked-pass rejection, graduated braking, safe side-by-side traffic, passing reassessment, profile behavior, rival defense, vehicle-width road limits and collision envelopes, repeatability and shared Cup/Endless passing-intent snapshots.
- Source validation and the full headless regression suite passed on commit `2eaa6e08ea017ec6bfa893eb7b50808872ac36ec`.
- Real-browser smoke and asset-lifecycle validation also passed on that code. Coverage includes full Cup progression, a Coast turn, all six Endless environments, Bump & Jump City, cross-mode exits, mobile Cup route/results layout, uncaught runtime errors and repeated-mode renderer resource growth.
- No human live-driving validation or physical-device test has been performed. Production deployment and player acceptance remain pending.

## Measurement limitation

The baseline repository did not expose runtime counters for NPC braking duration, lost speed while a clear corridor existed, pass abandonment, or contradictory plan changes. Historical live-frequency reductions therefore cannot be calculated reliably from the repository. The new deterministic tests measure repeatable decision outcomes (clear-gap pass/no-brake, blocked-path brake, pass reassessment, rival defense, vehicle-envelope safety, and snapshot consistency). These are logic checks, not proof of realistic driving quality; live player validation remains required.
