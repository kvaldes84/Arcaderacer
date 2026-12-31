# NPC Neural Training — Stage 7: Traffic Intent Prediction

**Status:** Completed. Full dataset collection, validation, seed-stratified splitting, and automated regression checks passed. This stage replaces the rejected planner-imitation candidate with a more direct prediction task. Research-only; no production gameplay decisions are changed.

## Why the objective is changing

The v1 network learned to imitate the deterministic planner's selected corridor. In paired simulation, its suggestions were usually very small and did not produce a reliable improvement; a small number of scenarios showed severe regressions. A local safety filter prevented obviously unsafe candidate selection but did not guarantee good overall driving.

The next experiment should learn something the planner does not already know: how nearby traffic is likely to move over the next one to two seconds. The model will predict traffic's future lateral motion, while the existing NpcPlanner continues to choose every maneuver and enforce all safety rules.

## Prediction target

For each active traffic vehicle, predict its road-relative lateral displacement at:
- 0.5 seconds,
- 1.0 second,
- 1.5 seconds.

The primary classification target at 1.0 second is currently aligned with the production planner's 0.65-unit committed-lane-change threshold:
- `stay`: absolute lateral displacement below 0.65 road units,
- `left`: lateral displacement at or below -0.65,
- `right`: lateral displacement at or above +0.65.

This threshold is provisional and must be checked against the observed displacement distribution before the dataset is frozen. The regression outputs preserve continuous displacement information for all three horizons.

## Observation and label collection

- Reuse production RaceSim, traffic drivers, Physics, and deterministic road generation.
- Treat each active traffic vehicle as the observation subject, with its current speed, lateral position, lateral velocity, steering, target offset, pass state, driver plan timer, urgent-replan timer, reaction gain, risk profile, and surrounding traffic/racers represented in a fixed-shape versioned observation. The current v3 observation schema contains 190 numeric features (22 ego features plus 12 × 14 neighbor features).
- Use the current production observation helper where its semantics fit; the dedicated traffic-intent schema currently adds plan-timer, urgent-replan-timer, reaction-gain, and risk features to the 186-feature base.
- Capture at a fixed sampling interval (initial target: 10 Hz), not every render frame.
- Keep actor identity only in collector bookkeeping; never expose IDs or names as model features.
- Label samples from the same traffic actor's actual future road-relative lateral position at each horizon.
- Reject samples where the actor is reset/recycled or cannot be matched continuously across the full horizon. Preserve valid samples through ordinary braking and blocked lane changes because those are part of the actual future trajectory.
- Keep prediction labels separate from inputs. Do not leak future target offsets or future physics state into observations.

## Existing deterministic prediction baseline

The production NpcPlanner already projects each traffic vehicle's lateral trajectory by integrating its current steering, lateral velocity, target offset, reaction gain, and vehicle limits. This existing deterministic projector is the primary baseline. The learned model must beat it on actual future-position error for held-out actors and seeds; beating a naive stay-put baseline is not sufficient.

The neural output must never replace the planner's collision checks or legal-road constraints. In later offline evaluation, it may only supply an alternative predicted lateral trajectory to the existing candidate-risk calculations. The deterministic projector remains the immediate fallback.

The observation record also stores the current production deterministic lateral-projector prediction at each horizon. The projector was extracted unchanged from NpcPlanner into `src/ai/NpcTrajectoryPredictor.js`, so the planner and collector use the same implementation rather than a duplicated approximation. The extraction has a parity test against the former inline math. Each horizon is evaluated from a fresh projector at time zero, preserving the planner's fixed integration-step grid. Dataset version 4 records the baseline-predictor version and the validator measures its MAE, alongside a simple lateral-velocity extrapolation baseline.

## Dataset coverage and quality gates

Collect across multiple seeds, all five environments, all three difficulties, and controlled scenario families:
1. abrupt traffic lane changes,
2. traffic changing lanes while racing NPCs are side-by-side,
3. traffic approaching from front and rear,
4. player lateral feints,
5. blocked/aborted lane changes and safe corridors opening/closing,
6. curved roads and speed differentials.

Split strictly by seed before training. No seed or episode may appear in more than one split. Report class balance, displacement distributions, reset exclusions, horizon availability, and scenario coverage. Do not freeze the dataset until all classes and scenarios have adequate representation.

The revised v3 exploratory collection produced 5,016 samples. The class distribution is 4,772 `stay`, 136 `left`, and 108 `right` (4.9% lane movement overall). Left/right counts are close, but `stay` remains dominant. This confirms that the controlled four-vehicle lane-change scenario produces both directions, but it is not enough to freeze a training dataset.

The full collection completed in run `52903381906` and artifact `18305211037`. It uses twelve seed groups (2101, 2202, 2303, 2404, 2505, 2606, 2707, 2808, 2909, 3010, 3111, and 3212), all five environments, all three difficulties, all four scenario families, 15 seconds per episode, and a 0.3-second sample interval. The validated dataset contains 243,956 samples. The dataset is split strictly by seed (6 train / 3 validation / 3 test): train 2303/2404/2707/2808/3111/3212 (121,609 rows); validation 2101/2606/3010 (61,172); test 2202/2505/2909 (61,175). The full distribution is 93.93% stay, 2.17% left, and 3.90% right. The test split is 93.97% stay and contains 3,686 movement samples at the 1.0-second threshold (6.03%).

## Model and evaluation

Start with a compact CPU-friendly multi-task model:
- three-way intent classification at the primary horizon,
- continuous lateral-displacement regression at all three horizons,
- optional probability calibration if the raw classifier is overconfident.

Compare against simple baselines (stay prediction, current lateral velocity extrapolation, and the existing deterministic planner's predicted traffic trajectory). Evaluate per horizon, class, scenario, difficulty, and personality. Report confusion matrices, macro-F1, balanced accuracy, regression MAE, and calibration.

A model is not useful merely because it predicts the existing planner's target offset. It must predict actual future traffic movement more accurately than simple deterministic baselines on unseen seeds, especially in the lane-change and player-feint scenarios.

## Safety boundary and next gate

The model remains offline and non-authoritative. Do not connect it to the live game during dataset collection or training. If held-out prediction results are strong, Stage 8 will test whether using the prediction as an advisory trajectory input improves planner decisions in paired simulations. The planner's collision prediction, TTC checks, emergency braking, legal road bounds, and physics remain authoritative.

Full-dataset validator results: baseline intent accuracy 95.7841% (dominated by the stay class); deterministic-projector MAE 0.05798, 0.11874, and 0.19156 road units at 0.5, 1.0, and 1.5 seconds. Velocity-only extrapolation is materially worse at 0.11919, 0.29578, and 0.47143. On the untouched three-seed test split, the deterministic projector MAE is 0.04733, 0.12011, and 0.20781 respectively. Dense-traffic error is highest, reaching 0.16888 at 1.0 second and 0.27207 at 1.5 seconds. These results justify testing residual prediction, but do not establish that a neural model can improve the predictor.

End the experiment if the model fails to beat simple baselines or if its predictions are unstable across seeds. No browser runtime, production integration, or Bump & Jump work is part of this stage.
