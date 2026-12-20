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

### Stage 1 — Flag, config, and debug tools
- Work branch: feature/locked-in-stage1.
- In progress. Scaffolding only; gameplay behavior unchanged.
- Telemetry scaffold fields: activation count, duration total, collision exits, bonus total, and finish-position impact samples by player/NPC.
- Debug state records expose state, bonus, gap factor, time-to-next-step, and force/reset controls. These are not authoritative simulation state until Stage 3.
- Test status: pending automated validation and user gate.

## Test results
- Baseline test suite not yet run in this session.

## Open issues
- Need confirm whether external multiplayer/replay/leaderboard services exist.
- Need identify lowest-spec target device before Stage 6.
- Fast-forward support is full-field only; no isolated NPC-only runner currently exists.
- Need confirm actual GitHub Pages workflow/deployment target before release stages.

## Rollback notes
- Stage 1 is isolated on feature/locked-in-stage1. Do not merge or deploy before Gate 1 passes.
- Removing the Stage 1 branch or disabling the feature flag restores the existing game behavior; no baseline speed code is changed in this stage.

## Next step
- Complete Stage 1 feature flag, tuning config, telemetry/debug scaffolding, automated checks, and present Gate 1.
