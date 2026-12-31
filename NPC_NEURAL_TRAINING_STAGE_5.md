# NPC Neural Training — Stage 5

**Status:** Complete. V1 baseline trained, evaluated, and selected for the next offline evaluation stage. This stage remains isolated from the live game.

## Goal

Train a small, reproducible neural policy to approximate the existing NPC planner's tactical decisions. This is an imitation-learning experiment, not evidence of improved gameplay. A model that cannot generalize to held-out seeds is rejected.

## Model contract

- Input: 186 numeric features (18 ego features plus 12 × 14 obstacle features) from observation schema v1.
- Head 1: four-way maneuver classification: follow, pass, defend, yield.
- Head 2: one bounded road-relative preferred corridor center in [-1, 1].
- No steering, throttle, braking, speed, collision, or physics outputs.
- targetWasClamped examples remain available for maneuver classification but are masked from corridor regression loss.

## Initial model

A compact CPU-friendly multi-task MLP:
- Shared layers: 186 → 128 → 64.
- Classification head: 64 → 4.
- Corridor preference head: 64 → 1 with tanh.
- AdamW optimizer, class-weighted cross entropy, Smooth L1 corridor loss, early stopping on validation loss.
- Input features are already normalized by the observation contract; no scaler is fitted on validation or test data.

## V1 baseline results

The validated CPU run trained on 323,786 decisions. On held-out seeds:
- Maneuver accuracy: 76.23%; macro-F1: 0.719.
- Majority-class accuracy baseline: 55.00%.
- Corridor-target MAE: 0.190 versus 0.542 for a constant-mean baseline.
- Per-class recall: follow 84.63%, pass 92.26%, defend 40.24%, yield 76.72%.
- Model: 32,901 parameters, 137 KB checkpoint, 0.085 ms p95 single-sample CPU latency.

The weakness is defend classification, particularly player-feint scenarios where defend recall was 19.67%. Dense-traffic defend recall was 64.21%; performance was comparatively stable across environments. These are imitation metrics, not evidence of improved driving.

A separate temporal-feature v2 experiment added per-actor steering and lateral-velocity deltas. It performed worse than v1: 74.56% accuracy, 0.696 macro-F1, 0.196 corridor MAE, and 14.02% defend recall in player-feint scenarios. V2 is rejected and its code remains isolated on the research branch; it is not part of this baseline release.

## Selected use for Stage 6

The maneuver-classification head is not reliable enough to control follow/pass/defend/yield decisions. Stage 6 will evaluate only the v1 corridor-preference regression head as a suggestion for choosing among the production planner's already-safe candidate corridors. The existing planner remains authoritative for maneuver selection, braking, legal road bounds, collision checks, and physics.

## Data separation

Use the seed-grouped split from the validated dataset summary. No seed may appear in more than one split:
- Train: 101, 202, 303, 606.
- Validation: 505, 808.
- Test: 404, 707.

The test split is evaluated only after early stopping and model selection are complete. The split map is emitted by the Node validator and consumed by Python; it is not independently re-invented in the training script.

## Compute and cost

Training runs on the standard ubuntu-latest CPU runner with no GPU. The repository is public, so standard GitHub-hosted runners are free; the current standard Linux runner provides four CPUs and 16 GB RAM. PyTorch is pinned to its stable CPU package, with Python 3.12. No Colab account, GPU allocation, paid service, or user-written Python is required.

## Safety and acceptance

- The trained model is an offline artifact only.
- The deterministic production planner remains the sole gameplay controller.
- Reject the experiment if test performance is materially worse than simple baselines or if any maneuver class is poorly represented.
- Do not claim the model improves NPC behavior from imitation accuracy alone.
- No production integration, browser runtime, or Bump & Jump work occurs in this stage.
