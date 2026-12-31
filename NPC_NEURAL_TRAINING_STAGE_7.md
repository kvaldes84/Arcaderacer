# NPC Neural Training — Stage 7: Traffic Intent Prediction

**Status:** Planned. This stage replaces the rejected planner-imitation candidate with a more direct prediction task. Research-only; no production gameplay decisions are changed.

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

## Dataset coverage and quality gates

Collect across multiple seeds, all five environments, all three difficulties, and controlled scenario families:
1. abrupt traffic lane changes,
2. traffic changing lanes while racing NPCs are side-by-side,
3. traffic approaching from front and rear,
4. player lateral feints,
5. blocked/aborted lane changes and safe corridors opening/closing,
6. curved roads and speed differentials.

Split strictly by seed before training. No seed or episode may appear in more than one split. Report class balance, displacement distributions, reset exclusions, horizon availability, and scenario coverage. Do not freeze the dataset until all classes and scenarios have adequate representation.

## Exploratory dataset finding and correction

The first exploratory collection produced 5,104 samples across two seeds, two environments, and four scenario families. With a 1.0-unit class threshold, 4,906 samples were `stay`, 100 were `left`, and 98 were `right` (about 96% stay). The controlled lane-change scenario commanded only one traffic vehicle and held the target for 0.8 seconds, which was insufficient for a useful class balance.

The current exploratory revision therefore:
- Commands four opposing traffic lane changes and holds their targets for 2.2 seconds so the 1.0- and 1.5-second labels capture actual movement.
- Uses a 0.65-unit direction threshold aligned with the production planner's committed-lane-change threshold.
- Adds plan-timer, urgent-replan-timer, reaction-gain, and risk-profile inputs, bringing the traffic-intent observation to 190 features.
- Versions the updated dataset and observation schema separately so earlier exploratory records cannot be mixed silently.

The next report must show left/right representation and scenario-level counts before any training dataset is frozen. Class weighting alone is not an acceptable substitute for insufficient positive examples.

## Model and evaluation

Start with a compact CPU-friendly multi-task model:
- three-way intent classification at the primary horizon,
- continuous lateral-displacement regression at all three horizons,
- optional probability calibration if the raw classifier is overconfident.

Compare against simple baselines (stay prediction, current lateral velocity extrapolation, and the existing deterministic planner's predicted traffic trajectory). Evaluate per horizon, class, scenario, difficulty, and personality. Report confusion matrices, macro-F1, balanced accuracy, regression MAE, and calibration.

A model is not useful merely because it predicts the existing planner's target offset. It must predict actual future traffic movement more accurately than simple deterministic baselines on unseen seeds, especially in the lane-change and player-feint scenarios.

## Safety boundary and next gate

The model remains offline and non-authoritative. Do not connect it to the live game during dataset collection or training. If held-out prediction results are strong, Stage 8 will test whether using the prediction as an advisory trajectory input improves planner decisions in paired simulations. The planner's collision prediction, TTC checks, emergency braking, legal road bounds, and physics remain authoritative.

End the experiment if the model fails to beat simple baselines or if its predictions are unstable across seeds. No browser runtime, production integration, or Bump & Jump work is part of this stage.
