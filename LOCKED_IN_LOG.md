# Locked In — Project Log

## Current specification and defaults
- Feature: Locked In trailing-car rubber banding; all racers eventually use a 100% baseline under the feature flag.
- Feature flag: `neon-run-locked-in-enabled`; default OFF. Runtime override: URL query `?lockedIn=1` or `?lockedIn=0`; developer overlay toggle persists to localStorage and requires no redeploy.
- Legacy behavior when OFF: preserve existing race pacing, including current NPC pacing floor of 97% and existing governor behavior.
- Pending delay: 3 s; collision cooldown: 6 s; bonus step: +1 percentage point per 5 s; player cap: +8 pp; NPC caps EASY/NORMAL/HARD: +6/+5/+4 pp; catch-up window: 6 s; gap factor ramps linearly from 0 at 0.5 s behind to 1 at 3 s behind; leader decay: 1 pp/s; race-start grace: 5 s.
- Optional features all OFF: slipstream, near-miss boost chips, NPC personalities, hidden dynamic difficulty. NOS excluded.
- State machine target: Idle, Pending, Active, Decaying, Cooldown.
- Stage 1 is scaffolding only: no race-speed or gameplay changes.

## Decisions and assumptions
- Repository confirmed as `kvaldes84/Arcaderacer`, default branch `main`; project is a static HTML/JavaScript Three.js r180 game with DOM-free deterministic RaceSim.
- Runtime feature toggle uses localStorage plus URL override. URL override takes precedence; overlay toggle persists localStorage. This is the safest no-redeploy control compatible with browser/PWA/Electron.
- Existing `RacePaceGovernor` is retained untouched in Stage 1. The feature OFF path must not affect it.
- NPC difficulty caps are provisional defaults: EASY 6, NORMAL 5, HARD 4 pp, keeping NORMAL at requested 5 pp and allowing difficulty adjustment. Revisit only with user feedback.
- Existing `RaceSim.fastForward` advances the entire active field, not an isolated NPC-only simulation. Stage 1 will not expose a button that mutates a live race; NPC-only fast-forward is recorded unsupported unless a safe isolated simulator is added.
- No evidence yet of multiplayer, replay, or external leaderboard services; verify in Stage 5. Existing cup results and local best score are in-repo.

## Config effects and tuning direction
- Increase pendingSeconds to delay activation after being passed; decrease to activate sooner.
- Increase collisionCooldownSeconds to keep a collision-exiting racer out longer; decrease to shorten recovery.
- Increase stepSeconds to slow bonus stacking; decrease to stack faster.
- Increase bonusStepPP to strengthen each clean-time step; decrease to weaken it.
- Increase playerBonusCapPP / NPC difficulty cap to allow a larger maximum top-speed advantage; decrease to limit it.
- Increase catchUpWindowSeconds to allow assistance farther behind; decrease to prevent deep-gap assistance.
- Increase gapFullBonusAtSeconds to reach full bonus only at a larger deficit; decrease to reach it sooner. Increase gapZeroBonusAtSeconds to suppress assistance until farther behind; decrease to allow assistance closer to the car ahead.
- Increase leaderDecayPPPerSecond to shed bonus faster after reaching first; decrease to retain it longer.
- Increase raceStartGraceSeconds to postpone all assistance after race start; decrease to enable it earlier.

## Stage history
### Stage 0 — Intake
- Confirmed repository and admin write access; inspected project tree, package scripts, race simulation, config, and CI workflow.
- Engine/platform: browser JavaScript + Three.js r180; PWA and Electron desktop packaging are configured. npm test runs headless self-check and app-shell checks.
- Build/deploy: GitHub Actions source validation and GitHub Pages deployment are configured; actual lowest-spec device and deployment state to be checked in later stages.
- No code changed on main.

### Stage 2 — Equal baseline (technical)
- Prepared on feature/locked-in-stage2; no merge or deployment.
- RaceSim accepts an explicit equalBaseline option. When enabled, NPC pacing floor becomes 1.0, making the NPC target speed clamp exactly to the shared 100% maximum. When disabled, the existing 0.97 floor is retained.
- Game passes the runtime feature flag into RaceSim at each heat start. A toggle change takes effect on the next heat/race; this is documented to avoid changing physics mid-heat.
- Added regression coverage for flag-on 100% NPC targets and flag-off 97% floor.
- Added a focused regression test for flag-on target speed and flag-off legacy floor; corrected the assertion before finalizing.
- Test status: both GitHub Actions checks passed (syntax/self-check and application validation) on Stage 2 branch head `da85deb4a729c1e2b4d9c325b503fc555b4aa0b9`. User Gate 2 remains queued until Gate 1 passes. This work is separate from the Gate 1 branch and must not be merged/deployed before Gate 1 passes.

### Stage 1 — Flag, config, and debug tools
- Work branch: feature/locked-in-stage1.
- Implemented on feature/locked-in-stage1: runtime feature toggle (default OFF, localStorage persistence, URL override), tuning defaults, optional-feature flags, telemetry counters, and per-vehicle debug display with Force/Reset controls.
- Debug Force/Reset only changes the diagnostic record; it intentionally does not change vehicle speed or simulate gameplay until Stage 3.
- Automated validation: both GitHub Actions checks passed (syntax-and-self-check and validate) on commit c53e84e2b8588da4ed3e735610300bdd33e05f75.
- Gate 1 gameplay confirmation is blocked because the repository has no separate preview/staging deployment. The branch is unmerged and not deployed; production was not touched.
- Found existing open PR #45 (feature/locked-in-catchup), which contains a separate, much larger Locked In implementation. It was left untouched pending a spec audit; it includes an AI simulation test script that the new spec explicitly excludes from balance decisions.
- Telemetry scaffold fields: activation count, duration total, collision exits, bonus total, and finish-position impact samples by player/NPC.
- Debug state records expose state, bonus, gap factor, time-to-next-step, and force/reset controls. These are not authoritative simulation state until Stage 3.
- Test status: automated checks passed; user-visible game gate remains pending a safe preview route.

## Test results
- Baseline test suite not yet run in this session.

## Open issues
- Need confirm whether external multiplayer/replay/leaderboard services exist.
- Need identify lowest-spec target device before Stage 6.
- Fast-forward support is full-field only; no isolated NPC-only runner currently exists.
- Need confirm actual GitHub Pages workflow/deployment target before release stages.
- Gate 1 requires a safe preview URL; current workflows validate PRs but do not publish PR previews.

## Rollback notes
- Stage 1 is isolated on feature/locked-in-stage1. Do not merge or deploy before Gate 1 passes.
- Removing the Stage 1 branch or disabling the feature flag restores the existing game behavior; no baseline speed code is changed in this stage.

## Next step
- Stage 1 implementation and CI are complete; Gate 1 is awaiting user verification on the immutable preview. Stage 2 implementation and CI are complete on its separate draft branch; wait for Gate 1 before presenting Gate 2.
