# Stage 10 — Balance, QA and future-proofing

## Implemented

- The existing five Bump & Jump difficulty profiles are now immutable data in `CONFIG.BUMP_JUMP.LEVELS`. The original 20% progression boundaries and aggression multipliers are preserved.
- Difficulty stage selection now reads each level's configured progress boundary, so future levels can use non-uniform intervals without rewriting the progression algorithm.
- Opponent planning cadence, prediction, reaction ranges, steering gains, lane candidates, obstacle avoidance, acceleration and braking tuning are centralized under `CONFIG.BUMP_JUMP.ENEMIES`.
- Per-opponent rendering resources are explicitly released when Bump & Jump opponents are removed or the mode resets. Repeated heavy-vehicle wheel-arch geometry and shadow material are shared instead of allocated for each spawn.
- Existing opponent counts, semi speed, debris frequency, pursuit rules, collision behavior and offscreen cleanup values remain unchanged.

## Automated validation

- Source validation: **passed**.
- App and game validation: **passed**.
- Full headless self-check and app-shell regression suite: **passed**.
- Three-minute, 60 Hz opponent-field soak at configured player top speed: **passed**.
  - Peak active opponents: **8**.
  - Active opponents at the end of the 180-second run: **4**.
  - The test checks that scene objects and opponent-pool entries stay synchronized, then checks that reset replaces the old population with only the two-car opening batch.
- Resource lifecycle checks: **passed**.
  - Per-instance geometry and materials are disposed on cleanup.
  - Shared geometry and materials are not disposed with an individual vehicle.
  - Heavy-vehicle wheel-arch geometry and shadow material are reused.
- Existing Cup and Endless regression tests passed. No Cup or Endless gameplay rules were changed.

## Final live-test checklist

- [ ] Play Bump & Jump for several miles and confirm opponent batches remain 2 / 3 / 4 per mile.
- [ ] Confirm pursuit, side bumps, semi rear impacts, debris avoidance and jump interactions still behave as expected.
- [ ] Restart Bump & Jump repeatedly and check for visual glitches or progressive slowdown.
- [ ] Confirm Cup and Endless still behave as before.
- [ ] Confirm stability and fairness on the target browser/device.

## Known limitations

- The spawn soak is a deterministic headless test of the opponent field and lifecycle. It does not run a rendered WebGL session or measure actual browser heap, GPU memory, frame rate, or mobile thermal behavior.
- The soak forces opponents off-screen so cleanup can be exercised consistently. Vehicles that remain visible in real gameplay are intentionally retained until they leave view and satisfy the existing cleanup delay.
- Automated regression checks cannot establish subjective difficulty fairness or replace live visual/mobile testing. Those remain the final acceptance gate.
