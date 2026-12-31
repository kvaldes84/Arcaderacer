# NPC Neural-Policy Observation and Action Contract

**Status:** Stage 3 implementation candidate; research-only. This contract is versioned and must pass its deterministic tests before expert-data collection begins.

## Design boundary

The learned component is a tactical advisor, not a vehicle controller. It may suggest a maneuver class and a preferred road-relative corridor center. It may not command steering, throttle, braking, speed, collision response, or physics. The production deterministic planner remains responsible for legal road bounds, predicted collision checks, TTC, braking, and final corridor selection.

The observation is built from the same decision snapshot shape consumed by `NpcPlanner.plan`. It is a pure read-only transformation and does not call or mutate the simulation. IDs and presentation data are used only to make actor ordering deterministic; they are never included in model features.

## Observation schema v1

The exported `createNpcObservation(state)` returns:
- `schemaVersion`: integer, currently 1.
- `egoFeatures`: fixed-order numeric vector.
- `obstacleFeatures`: fixed-size matrix with one row per configured possible obstacle; unused rows are zero-padded and have `active=0`.

All numeric inputs are finite. Values are dimensionless normalized fractions, using production configuration constants as scales. The exact feature order is exported by `NPC_EGO_FEATURES` and `NPC_OBSTACLE_FEATURES`; changing order or meaning requires a schema-version increment and a new dataset.

### Ego vector order

1. Speed / configured maximum car speed.
2. Road-relative lateral position / road half-width.
3. Lateral velocity / maximum lateral speed.
4. Current steering value, clamped to [-1, 1].
5. Driver target offset / usable half-width.
6. Usable half-width / road half-width.
7. Vehicle half-width / road half-width.
8. Vehicle half-length / NPC lookahead distance.
9. Road curvature delta / configured curve scale.
10. Driver reaction delay / NPC lookahead seconds.
11. Pass-commitment flag.
12. Committed pass offset / usable half-width (zero if no commitment).
13–18. One-hot personality: cautious, balanced, aggressive, defensive, technical, opportunistic.

### Obstacle row order

1. Active mask.
2. Is civilian traffic.
3. Is racing opponent.
4. Is the player.
5. Relative longitudinal distance / NPC lookahead distance at maximum speed.
6. Relative lateral position / road half-width.
7. Relative speed / configured maximum car speed.
8. Obstacle lateral velocity / maximum lateral speed.
9. Obstacle steering, clamped to [-1, 1].
10. Obstacle target-offset delta / road half-width.
11. Obstacle half-width / road half-width.
12. Obstacle half-length / NPC lookahead distance.
13. Obstacle pass-commitment flag.
14. Obstacle committed pass offset relative to ego lateral position / road half-width.

Actors are ordered by absolute longitudinal distance, then signed distance, then stable ID. IDs are not emitted. Inactive traffic and eliminated racers are excluded. Current Cup capacity is derived from configured traffic count plus the other racers in the Cup ruleset (12 rows). If the configured capacity is exceeded, extraction fails loudly rather than silently discarding an actor.

## Expert action label

`createNpcExpertAction(plan, usableHalfWidth)` returns:
- `actionSchemaVersion`: integer, currently 2.
- `targetWasClamped`: diagnostic boolean indicating that the expert planner's fallback target was outside the legal range and the label was bounded before storage.
- `maneuver`: one of `follow`, `pass`, `defend`, `yield`.
- `preferredTargetOffsetFraction`: planner target offset divided by legal usable half-width, bounded to [-1, 1].

The action label is stored separately from the observation and includes `actionSchemaVersion: 2`. Planner outputs must never be copied into input features; this prevents target leakage.

The learned output is a *preference*, not an instruction. Out-of-range expert fallback targets are clamped into the legal range and tagged with `targetWasClamped`; the collector retains this diagnostic so data quality can be measured. Any future integration must map it to a candidate preference inside the existing planner and re-run the deterministic safety evaluation. Unsafe or out-of-bounds choices are rejected. If the model is unavailable, invalid, late, or uncertain, the current deterministic planner runs unchanged.

## Training and evaluation implications

- Dataset records must include schema version, scenario family, seed, difficulty, and a separate expert action.
- Split train/validation/test by scenario family and seed, not adjacent frames.
- Fit any additional standardization only on training data and persist those statistics with the model.
- Report action-class balance and corridor-target error separately.
- The existing planner's labels are imitation targets, not proof that a learned model improves it. Paired held-out evaluation remains mandatory.
- This schema currently represents Cup's configured traffic/racer capacity. Endless-specific orchestration must be audited before extending the data domain to Endless.
- Bump & Jump is excluded.

## Acceptance criteria

- [x] Stable, versioned feature ordering and fixed obstacle capacity.
- [x] No IDs, names, visual properties, or planner target labels in observation inputs.
- [x] Finite-value validation, deterministic ordering, zero padding, and no input mutation.
- [x] Expert action labels remain separate and restricted to tactical preference.
- [x] Unit tests and full project CI pass; source, regression, browser, and asset lifecycle checks passed on PR #220.
