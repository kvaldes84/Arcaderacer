# NPC Neural Training — Stage 5

**Status:** First offline training experiment in development. This stage remains isolated from the live game.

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

The first experiment compares against simple majority-class and mean-offset baselines. Metrics include accuracy, macro-F1, per-class precision/recall, confusion matrix, corridor MAE/median/p95, model size, CPU single-sample latency, and held-out breakdowns by scenario family, difficulty, environment, and personality. The first experiment showed weak defend-class recall, so the next audit uses these group breakdowns before changing features or loss weighting.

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
