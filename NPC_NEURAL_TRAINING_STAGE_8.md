# NPC Neural Training — Stage 8: Traffic Trajectory Residual Prediction

**Status:** v1 offline evaluation complete and rejected; movement-gated v2 research is being prepared. This work remains isolated on `research/npc-trajectory-residual-model`; it does not change the production NPC planner or activate a neural controller.

## Motivation

Two independent clone-seeded neuroevolution runs failed the predefined fitness-improvement and safety non-inferiority gates. The evolved model's preferred lateral offsets were applied in only a small fraction of eligible decisions. The planner already has a strong deterministic trajectory projector, so another model that tries to choose planner corridors is not the next justified experiment.

Stage 7 produced a more direct prediction dataset: actual future lateral displacement of traffic actors at 0.5, 1.0, and 1.5 seconds, alongside the exact production deterministic projector's predictions. The initial Stage 8 question is narrow: can a small model learn systematic residual corrections to that projector on unseen seeds?

## Frozen data and leakage controls

- Source artifact: Stage 7 full dataset run `52903381906`, artifact `18305211037`.
- Dataset version 4; observation schema version 3; 190 observation features.
- The model receives the 190 current observation features plus the three current deterministic predictions (193 inputs total).
- Train seeds: `2303,2404,2707,2808,3111,3212`.
- Validation seeds: `2101,2606,3010`.
- Test seeds: `2202,2505,2909`.
- Split counts: 121,609 train; 61,172 validation; 61,175 test.
- The test split is used only after training/early stopping has selected a checkpoint. Test results are exploratory and must not be used to tune this model.
- The test split has only three independent seed clusters; bootstrap intervals are descriptive, not strong confirmatory evidence.

## Model design

A compact CPU-friendly multilayer perceptron receives the current observation and deterministic predictions. It predicts three residual corrections:

`actual future lateral displacement - deterministic predicted displacement`

The corrected prediction is deterministic baseline plus the learned residual. This is intentionally a residual learner, not a steering, throttle, brake, lane-choice, or autonomous driving policy. The deterministic predictor remains the reference and immediate fallback. No planner safety logic is changed.

The model is trained with a multi-horizon smooth-L1 loss, normalized from training data only. Early stopping selects an epoch using the validation split. The test split is evaluated once after checkpoint selection.

## Evaluation

Report, separately for all three horizons:
- MAE and RMSE against the unchanged deterministic predictor.
- Paired MAE improvement clustered by held-out seed.
- Per-seed and per-scenario results.
- Error on actual lane-movement samples, not only the dominant stay class.
- Stay/left/right classification accuracy and macro-F1 as secondary diagnostics.

A promising result must improve continuous prediction error, especially at 1.0 and 1.5 seconds, without hiding regressions in lane-change/dense-traffic scenarios or on individual held-out seeds. High overall classification accuracy alone is not meaningful because Stage 7 labels are approximately 94% stay.

## Next gate

If the three-seed test is promising, allocate a new untouched seed set and replicate the prediction result before any closed-loop test. Then perform paired headless simulations in which the neural trajectory is only an advisory prediction input to the existing planner's candidate-risk calculations. Compare against the deterministic projector on identical seeds, environments, scenarios, and simulation versions. Require improved driving outcomes and safety non-inferiority before considering any further step.

The reserved common-controller holdout `6401–6430` remains untouched and is not available for model tuning or this preliminary replication. No browser runtime, production integration, merge to `main`, or deployment is authorized by this research.


## v1 result — evaluated and rejected

Workflow run `52984635834`, artifact `18337054088`, checkpoint SHA-256 `3394175c5613a7119571c68e144dc9806b25e8e7c6877a704e14fa0a3510fa51`.

The model trained successfully, but failed the prediction-quality gate on its held-out Stage 7 test split:

| Horizon | Deterministic MAE | Neural residual MAE | Change |
|---|---:|---:|---:|
| 0.5 s | 0.04733 | 0.06137 | 29.7% worse |
| 1.0 s | 0.12011 | 0.16344 | 36.1% worse |
| 1.5 s | 0.20781 | 0.27362 | 31.7% worse |

The paired seed-cluster 95% intervals were negative at all horizons. All three held-out seeds and all four scenarios regressed. On actual movement samples, error improved slightly, but those samples were sparse; the unconditionally applied residual harmed the dominant stay-in-lane population. The checkpoint is rejected and must not be used by production.

## v2 rework — movement-gated residuals

The next experiment separates two questions:
1. Is this traffic actor likely to move laterally within each forecast horizon?
2. If movement is likely, what residual correction improves the deterministic projection?

The model therefore has a movement-classification head and a residual-regression head. Regression is trained on actual movement samples; each horizon's correction is applied only when its movement probability exceeds a threshold calibrated on a separate fresh-seed calibration split. A no-correction threshold preserves the exact deterministic fallback.

To prevent reusing the v1 test data for tuning, v2 fits on the Stage 7 train+validation partitions only. Fresh simulation seeds are partitioned into four early-stopping seeds, four calibration seeds, and eight untouched test seeds. The test split is evaluated once after checkpoint selection and gate calibration. Even a positive prediction result would require a separate paired closed-loop safety evaluation; this remains research-only.
