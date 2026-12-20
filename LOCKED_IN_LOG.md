# Locked In — Project Log

## Active specification and defaults
- Applies to Elimination Cup race vehicles (player and NPCs). Endless mode has no opponent-racer field and remains unchanged.
- Feature flag: Settings > Enable Locked In Catch-up; stored per browser/device in localStorage key `neon-run-locked-in`. Default OFF. It takes effect on the next heat; no redeploy is required to toggle it.
- Flag OFF: original NPC pacing path remains active, including the legacy 97% NPC floor.
- Flag ON: player and NPCs share a 100% base top-speed ceiling. The Locked In bonus is top-speed-only and does not alter acceleration or collision slowdown.
- State machine: Idle, Pending, Active, Decaying, Cooldown.
- Pass confirmation: 0.5 seconds continuously behind the directly relevant vehicle; standard Pending delay: 3 seconds.
- Race-start grace: 5 seconds. Grid order begins as a candidate relationship and must remain stable for 0.5 seconds before Pending begins.
- Bonus: +1 percentage point at activation, then +1 pp for each five continuous collision-free seconds; player cap +8 pp; NPC cap +5 pp in EASY/NORMAL/HARD defaults (each difficulty cap is separately configurable).
- Gap: distance to the closest vehicle ahead in race position divided by the vehicle's current speed. Effective bonus factor is linear: 0 at or below 0.5 seconds, ramps to 1.0 at 3 seconds, stays 1.0 from 3 through 6 seconds, and is 0 outside the 0–6 second catch-up window.
- Leader: vehicle in first place cannot receive an effective bonus; ties preserve the car that was already ahead.
- First place: a vehicle with stored bonus enters Decaying and loses 1 pp per second until zero. Losing first while decaying re-enters the standard pass-confirmation plus 3-second Pending path.
- Collision: only contact causing the game's speed penalty or crash animation ends Locked In. Collision immediately clears the bonus and starts a six-second cooldown. A new pass must be confirmed; if it occurs during cooldown, activation follows as soon as cooldown ends; if it occurs after cooldown, the 0.5-second pass confirmation is followed by immediate re-entry (no extra 3 seconds).
- Collision re-starting during Cooldown restarts the six-second timer.
- Optional feature flags are explicitly centralized and OFF: slipstream, near-miss boost chips, NPC personalities, hidden dynamic difficulty. NOS is out of scope.

## Config tuning guide
- `pendingSeconds`: increase to delay activation after a pass; decrease to activate sooner.
- `collisionCooldownSeconds`: increase to lengthen post-impact recovery; decrease to shorten it.
- `passConfirmationSeconds`: increase to require a more established pass; decrease to qualify sooner.
- `stepSeconds`: increase to slow bonus stacking; decrease to stack faster.
- `initialBonusPP` / `stepBonusPP`: increase to make each step stronger; decrease to weaken it.
- `playerCapPP` / `npcCaps`: increase to permit a higher maximum bonus; decrease to limit it. NPC values are independently tunable by EASY/NORMAL/HARD.
- `catchUpWindowSeconds`: increase to allow help at larger deficits; decrease to restrict help to nearer rivals.
- `gapZeroBonusAtSeconds`: increase to suppress assistance until farther behind; decrease to make assistance begin closer to the vehicle ahead.
- `gapFullBonusAtSeconds`: increase to require a larger gap before full assistance; decrease to reach full assistance sooner.
- `raceStartGraceSeconds`: increase to delay activation after race start; decrease to allow earlier activation.
- `decayPPPerSecond`: increase to shed bonus faster on taking first; decrease to retain it longer.
- `enabled`: configuration default only; runtime setting in the game is the actual feature toggle.

## Decisions and assumptions
- Existing PR #45 was used as the primary implementation base because it already covered state management, vehicle speed limits, collision hooks, telemetry results, player presentation, and reduced-motion settings. Rather than overwrite the actively changing PR branch, work continues on `feature/locked-in-spec-alignment`, based on PR #45's then-current head commit `7de2f5cc4a7dda2014bfc7bdbb8f247177c32805`.
- The new spec supersedes the previous PR's meter-based gap taper, same-lane gap corridor, difficulty-scaled low NPC caps, and immediate crossover-to-Pending behavior.
- The specification defines Passed as another car having been ahead for at least 0.5 seconds. Adopted the latest PR #45 anti-stall adjustment: only the configured last two opening-grid starters receive an initial candidate; each still needs 0.5 seconds of stable lead, then the normal three-second Pending and five-second grace. Other vehicles qualify through actual passes. This preserves the user's later PR edits while limiting the special case.
- "Vehicle directly ahead" is interpreted as the nearest living racer ahead in longitudinal race position, independent of lateral lane. Gap factor uses the requesting vehicle's current speed.
- Ties are resolved using the previous fixed-step race order; stable roster order is only the final fallback when both current and prior positions tie.
- NPC speed caps default to 5 pp at each difficulty until user playtesting provides a reason to tune difficulty differences. The values are separately configurable; later AI-simulation-driven experimental values in PR #45 were not adopted.
- Existing race engine only supports full-field headless fast-forward used after player elimination. No separate isolated NPC-only racer mode exists. No NPC-only fast-forward debug action is exposed; AI-only balance simulations and win-rate targets have been removed from CI and will not be used for tuning.
- The synthesized game audio has an engine layer but no separate ambient bed, so the existing engine tone is made clearer with the effective bonus; there is no ambient layer to lower.
- Player presentation is intentionally player-only. NPCs receive the speed mechanics but no screen/HUD/audio effects; their wisps remain unused.
- No external multiplayer, replay, or online leaderboard integration was found in the current repository tree. Existing cup standings are held in game state; the Endless best score uses localStorage. Verify any external services with the owner at Stage 5.

## Branch and stage history
### Stage 0 — Intake
- Repository: `kvaldes84/Arcaderacer`; default branch `main`; GitHub access includes repository write/admin permissions.
- Architecture: browser JavaScript + vendored Three.js r180, deterministic fixed-step race simulation in `src/race/RaceSim.js`, five-racer Elimination Cup, PWA shell, and Electron desktop package.
- CI: JavaScript syntax/import checks and `npm test` (self-check plus app-shell regression checks).
- No source changes on main.

### PR #45 audit
- PR #45 contained the majority of the feature implementation: controller, player/NPC speed-limit hooks, collision markers, result telemetry, player banner/audio/effects, reduced-motion setting, and extensive unit checks.
- Gaps identified against current spec: meters and lateral-lane filtering instead of seconds/directly-ahead position; wrong gap window/taper; NPC caps below requested defaults; missing five-second grace and stable 0.5-second pass confirmation; collision flags set for non-penalized traffic contact/wall contact; debug overlay lacked authoritative per-racer controls; wisp timer used an unavailable `dt` in the HUD method.
- PR #45 is left open and unmodified by this work. Spec alignment is developed in a separate successor branch. Later owner edits through PR #45 head a302a01e52ab13d973108398b52be322cd586106 were reviewed: the no-lateral-gap approach is already superseded by our direct-ahead seconds logic; the two-starter grid exception and Pending retarget logic were incorporated; experimental NPC caps, hard-difficulty risk change, and AI-simulation helper changes were not adopted because they conflict with the user-defined cap defaults or rely on AI-only balance testing.
- Previous PR's 100-race AI simulation harness and CI balance thresholds were explicitly removed. No AI-only balance simulations will be run.

### Stage 1 — Flag, config, and debug tools
- Settings toggle remains OFF by default, persists per device, and applies at the next heat without redeployment.
- Added authoritative per-racer Force/Reset controls to the existing developer overlay; overlay displays state, stored/effective bonus, gap seconds/factor, timer, and telemetry counters.
- NPC-only accelerated race control is not exposed because the engine does not have an isolated NPC-only runner; the existing full-field completion path is not a safe diagnostic action.
- Test gate: implementation and automated checks are green; user confirmation remains pending a safe branch preview.

### Stage 2 — Equal baseline
- With the flag ON, RaceSim sets the NPC baseline ceiling to 100%; the effective Locked In bonus can raise the cap above 100%.
- With the flag OFF, legacy NPC pace targets and 97% floor are retained.
- Test gate: pending user confirmation after Stage 1.

### Stage 3 — Core state machine and speed logic
- Incorporated later PR #45 owner changes for two-starter anti-stall seeding and retargeting Pending to a different rival that passes. Replaced meter/lane gap math with direct-ahead seconds calculation and the specified linear taper.
- Added 0.5-second pass confirmation, three-second Pending, five-second race grace, one-pp activation/stacking, caps, six-second collision cooldown, pass-required re-entry, leader decay, and anti-sandbag gap reset.
- Corrected collision classification so traffic contacts count only when their speed penalty actually applies; wall rebounds count because they trigger the visible impact spin even during penalty cooldown; racer contacts also end the mode because they trigger the existing crash/spark response.
- Added/updated focused unit checks for grid grace, pass confirmation, re-pass cancellation, stacking/caps, seconds gap scaling/window, collision cooldown/re-entry, leader decay, collision priority, and debug controls.
- Automated validation: GitHub Actions syntax/self-check and application validation passed on commit 881d5ee1822a9d3f16156794e682c1935ef1a5d9.

### Stage 4 — Multi-car and edge cases
- Controller chooses the nearest living racer ahead independent of lane, uses persistent tie ordering, and stores per-racer pass/collision state.
- Racer-pair collision flags both involved cars; speed penalties remain governed by the existing rear-end collision model.
- Added explicit unit checks for simultaneous collisions and tie resolution. User will run full-race integration tests. No AI-only race simulation is used.

### Stage 5 — Determinism, records, and data integrity
- Not started. Inspect the existing local Cup/Endless record paths and check replay/multiplayer/save integrations; if absent, record and skip.

### Stage 6 — Performance
- Not started. Need the user's lowest-spec target device; no frame-time/memory/allocation claims until measured.

### Stage 7 — Player presentation
- PR #45 supplies the player-only banner/sting, HUD indicator, edge vignette/peripheral blur/speed-lines, reduced-motion setting, engine-tone enhancement, collision break cue, pooled wisp particles, and camera shake reduction.
- Fixed the HUD update-time argument and changed presentation intensity/audio to use the effective gap-scaled bonus so decay fades along with the effective boost. Corrected the peripheral overlay opacity to scale from zero linearly with the effective bonus rather than retaining a visible minimum glow during decay.
- Remaining: user visual/audio confirmation and hazard-visibility check. Peripheral FX opacity now scales linearly from zero with effective bonus, eliminating the earlier nonzero glow floor during Decaying.

### Stage 8 — Staging and balance playtest
- Not started. A safe branch preview is being set up; playtesting and balance feedback come from the user only.

### Stage 9 — Production rollout
- Not started. Production approval remains explicitly required.

## Test results
- GitHub Actions passed both standard checks on commit 4c85799eb1655ea45db77da5aa03842ca9b79df8: JavaScript syntax and self-check, plus application and app-shell validation.
- The previous PR #45 100-race AI simulation workflow is not included. The newest grid / Pending-target reconciliation and final presentation opacity adjustment were committed after that green run and require one final CI rerun.
- No in-game behavior is considered user-verified until the applicable test gate is passed.

## Open issues
- Need CI result for current spec-alignment branch.
- Need provide a safe preview URL that does not alter the production GitHub Pages site.
- Need explicit confirmation of any external replay/multiplayer/online leaderboard service, if one exists outside the repository.
- Need lowest-spec device for Stage 6 profiling.
- Need explicit user testing of equal baseline and gameplay state transitions.
- Telemetry is stored in each heat result and logged to the browser console when developer mode is active; no server-side telemetry collector exists in the current repository.

## Rollback notes
- Current work is isolated on `feature/locked-in-spec-alignment`, branched from PR #45's then-current head and reconciled manually with later owner edits. It is not merged and has not been deployed to production.
- Original PR #45 remains open and unchanged; this branch is a spec-alignment successor.
- Disabling the Settings toggle and starting a new heat restores legacy NPC pacing. Removing this branch restores the original `main` code.
- Stage 1 and Stage 2 predecessor PRs (#47 and #48) are superseded and should be closed once this stacked implementation is validated.

## Next step
- Present Gate 1 on the immutable commit preview. Do not merge or deploy to production before the user passes.
