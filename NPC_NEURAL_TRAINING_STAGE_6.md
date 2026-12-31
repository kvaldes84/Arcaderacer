# NPC Neural Training — Stage 6: Safe-Corridor Shadow Evaluation

**Status:** Candidate rejected. JavaScript/PyTorch parity, exact shadow-mode parity, and the twelve-seed evaluation are complete. Targeted traces confirmed severe scenario sensitivity. Research-only; no production gameplay decisions are changed.

## Objective
Determine whether the v1 model's corridor-preference regression head can usefully rank the production planner's already-safe candidate corridors. The maneuver-classification head is diagnostic only and is not used to choose follow, pass, defend, or yield.

## Scope and boundaries
- Evaluate the renderer-free Cup RaceSim path first.
- Do not change player controls, scoring, elimination, pacing, road generation, physics, collision resolution, or Bump & Jump.
- Do not treat this Cup harness as proof of Endless behavior; Endless-specific traffic lifecycle remains a separate coverage gap.
- The production NpcPlanner remains authoritative for braking, defense, pass commitments, collision checks, legal road bounds, and all physics.
- The learned model may only suggest a corridor preference. It cannot issue steering, throttle, brake, or collision commands.

## Stage 6 work

### 6.1 Opt-in planner diagnostics
NpcPlanner.plan(state, { includeDiagnostics: true }) exposes the evaluated safe candidate offsets and their costs/TTC values. The default call returns the original result shape and does not allocate diagnostics. Regression tests assert that enabling diagnostics does not change the selected target, brake amount, maneuver, defense, or pass commitment.

### 6.2 Portable JavaScript inference
Export the trained PyTorch v1 checkpoint into a portable JSON weight format. A dependency-free JavaScript implementation mirrors the trained network's linear, LayerNorm, ReLU, and output-head operations. PyTorch golden outputs are generated from real production observation vectors.

Parity acceptance:
- 64 or more real observations from the production collector.
- Maximum absolute maneuver-logit difference below 0.0002.
- Maximum absolute corridor-output difference below 0.0001.
- Reject the export if schema version or feature count differs from the trained model metadata.

### 6.3 Non-invasive shadow mode
For every NPC planner decision:
1. Build the exact v1 observation used by the expert-data collector.
2. Run the model and convert its bounded corridor fraction to a road-relative offset.
3. Ask the production planner for opt-in safe-candidate diagnostics.
4. Record the model preference and the nearest comparable safe candidate.
5. Return the untouched production planner result.

The shadow run must reproduce the normal headless simulation's gameplay metrics and determinism snapshot for the same seed. Shadow mode measures coverage and preference differences; it is not a gameplay improvement claim.

### 6.4 Research-only candidate mode
A separate offline candidate mode may replace only targetOffset, and only when all conditions hold:
- The production planner is not braking.
- The NPC is not defending.
- There is no committed pass.
- The selected candidate is in the planner's explicitly safe candidate set.
- Candidate cost and minimum-TTC remain within conservative tolerances of the planner-selected candidate.

If any condition fails, the original planner result is retained. The candidate mode does not alter maneuver classification, pass state, braking, collision handling, or physics.

### 6.5 Paired evaluation
Run baseline and candidate simulations with identical seeds, difficulty, duration, and road generation. Report:
- Traffic collisions and traffic-vehicle contacts.
- Barrier impacts and off-road sample rate.
- Brake sample rate.
- Distance and mean speed.
- Number of model decisions, eligible decisions, safe alternatives, and actual corridor changes.
- Mean model preference difference and selected-candidate risk/cost deltas.

A candidate is not accepted if safety worsens. A model that rarely changes corridor selection or produces no measurable benefit is also not accepted.


## Initial paired results

The first four-seed, 30-second NORMAL-difficulty candidate run used broad limits (cost increase ≤1.0, TTC loss ≤0.1 seconds). It was rejected:
- Mean brake sample rate increased by 4.75 percentage points.
- Mean distance decreased by 0.4785 km.
- Mean speed decreased by 3.9878.
- Mean NPC-to-traffic collisions increased by 0.25 per run.

A second four-seed run used strict limits (cost increase ≤0.05, no TTC loss, maximum target shift 0.5 road units). It also showed no improvement:
- Mean brake sample rate increased by 3.45 percentage points.
- Mean distance decreased by 0.2716 km.
- Mean speed decreased by 2.2633.
- Mean collision-count delta was zero on average, but individual seed outcomes varied.
- Mean traffic-vehicle contacts increased by 0.75 per run.

The strict candidate filter reduces the amount of neural influence, but the small paired sample is not enough to determine whether the changes are repeatable. The candidate is not accepted.

## Twelve-seed unseen evaluation

The strict candidate filter was evaluated on twelve 45-second seeds that do not appear in the training, validation, or test dataset. The shadow run covered six of those seeds and the workflow asserted exact equality of both baseline metrics and determinism snapshots.

Mean candidate-minus-baseline deltas:
- Brake sample rate: -1.321 percentage points.
- Off-road sample rate: -0.562 percentage points.
- Barrier impacts: -0.917 per run.
- NPC-to-traffic collisions: -0.833 per run.
- Traffic-vehicle contacts: +1.167 per run.
- Distance: +0.1893 km.
- Mean speed: +1.0006.

Median deltas were smaller: brake sample rate -0.095 percentage points, off-road rate 0, barrier impacts 0, collisions -1, traffic contacts 0, distance +0.0546 km, and mean speed +0.3426.

The results are highly variable. Approximate 95% paired t-intervals cross zero for all principal outcomes: brake sample rate (-7.35 to +4.71 percentage points), barrier impacts (-2.85 to +1.01), collisions (-1.99 to +0.32), distance (-0.90 to +1.28 km), and mean speed (-3.60 to +5.60). The average improvement is therefore not statistically persuasive.

There are also meaningful outliers. Seed 1708 regressed sharply (brake sample rate +20.72 percentage points, distance -4.02 km, mean speed -16.38), while seeds 909 and 1901 showed unusually large improvements. This scenario sensitivity is unacceptable evidence for integration, even though every selected corridor passed the planner's local safety filter.

**Decision:** Do not accept the v1 corridor candidate. Do not proceed to browser feasibility or live shadow integration. The deterministic planner remains the production controller.

## Shadow-mode parity

For seeds 101 and 202, the shadow-mode metrics matched the ordinary headless baseline exactly. The benchmark is being strengthened to assert both exact metric equality and exact determinism-snapshot equality automatically for every shadow seed. This is a required invariant: a non-authoritative model must not change simulation outcomes.

## Expanded evaluation

A ten-seed, 30-second run has completed using strict limits. It mixed four training seeds, two validation seeds, two held-out test seeds, and two previously unseen seeds, so it is useful as a sensitivity check but not a clean held-out evaluation.

Mean candidate-minus-baseline deltas were: brake sample rate -0.172 percentage points, off-road sample rate -0.05 percentage points, barrier impacts 0, traffic collisions -0.10 per run, traffic-vehicle contacts +2.6 per run, distance +0.0504 km, and mean speed +0.4197. The medians were less favorable: brake sample rate +0.236 percentage points, distance -0.0209 km, and mean speed -0.1745. Variation was high; the 95% paired confidence intervals for distance (-0.367 to +0.468 km), mean speed (-3.061 to +3.901), and collision-count delta (-0.973 to +0.773) all cross zero. The apparent mean improvement is therefore not statistically persuasive and is sensitive to individual seeds.

The twelve-seed unseen evaluation is complete. Mean active-NPC-count delta was -0.167 (median 0), with extreme opposing outcomes: seed 909 changed from 2 active NPCs in baseline to 4 in candidate, while seed 1708 changed from 4 to 2. Seed 1708 also lost 4.02 km of NPC distance and 16.38 mean speed units; seed 909 gained 3.59 km and 13.07 speed units. The traces show that even small repeated target-offset changes can produce large downstream differences. The candidate is rejected as unstable; no Stage 7 browser feasibility or live integration will proceed.

## Acceptance gates
- [x] Full npm test passes, including planner diagnostic invariance.
- [x] PyTorch/JavaScript parity passes on real observation samples.
- [x] Shadow-mode metrics match the normal baseline on the initial paired seeds; the expanded workflow now asserts exact metric and determinism-snapshot equality for every shadow seed.
- [x] Candidate mode is restricted to already-safe corridors and skips braking, defense, and committed-pass states; a direct safe-candidate filter contract test is included in the full suite.
- [ ] Paired held-out-seed evaluation shows a measurable benefit without safety regression. **Failed:** twelve unseen seeds showed high variance, no statistically reliable improvement, and a severe seed-specific regression.
- [x] Research report documents limitations, including Cup-only coverage.

## Decision after Stage 6
- **Reject the v1 corridor candidate.** Retain the deterministic planner as the sole production controller.
- Do not proceed to browser feasibility or player-facing integration for this model.
- Continue research only with the revised traffic-intent prediction objective in Stage 7.
- No player-facing integration or deployment is authorized by this stage. Any future integration requires a separate safety review and live player testing.
