# NPC Neural Training — Stage 5

**Status:** V1 baseline trained and audited; V2 temporal-feature experiment in progress. This stage remains isolated from the live game.

## Goal

Train a small, reproducible neural policy to approximate the existing NPC planner's tactical decisions. This is an imitation-learning experiment, not evidence of improved gameplay. A model that cannot generalize to held-out seeds is rejected.

## Model contract

- Input: 210 numeric features (18 ego features plus 12 × 16 obstacle features) from observation schema v2.
- Head 1: four-way maneuver classification: follow, pass, defend, yield.
- Head 2: one bounded road-relative preferred corridor center in [-1, 1].
- Two additional per-obstacle inputs describe steering change and lateral-velocity change since that observing NPC's previous planner decision. These temporal deltas are intended to expose player feints and traffic lane-change reversals.
- No steering, throttle, braking, speed, collision, or physics outputs.
- targetWasClamped examples remain available for maneuver classification but are masked from corridor regression loss.

## Initial model

A compact CPU-friendly multi-task MLP:
- Shared layers: 186 → 128 → 64.
- Classification head: 64 → 4.
- Corridor preference head: 64 → 1 with tanh.
- AdamW optimizer, class-weighted cross entropy, Smooth L1 corridor loss, early stopping on validation loss.
- Input features are already normalized by the observation contract; no scaler is fitted on validation or test data.

## V1 baseline results (observation schema v1)

The first CPU-only model trained successfully on 323,786 decisions. On the held-out test seeds it achieved 76.23% maneuver accuracy and 0.719 macro-F1, compared with 55.00% for the majority-class baseline. Corridor-target MAE was 0.190 versus 0.542 for a constant-mean baseline. The model had 32,901 parameters, a 137 KB checkpoint, and 0.085 ms p95 single-sample CPU latency.

The main weakness was defend classification: 40.24% recall overall and only 19.67% in the player-feint scenario. Defend recall was 64.21% in dense traffic. Accuracy was similar across all five environments, so the weakness is scenario-related rather than environment-specific. The model is not approved for gameplay integration.

## V2 temporal-feature experiment

V2 keeps the same model architecture and grouped train/validation/test seeds, but expands each obstacle row with two temporal features:
- Steering change since the same observing NPC's previous planner decision.
- Lateral-velocity change over that interval.

History is tracked separately for each observing NPC and each actor. Entity IDs are used only as internal lookup keys and are never included in model input. This targeted change is intended to improve recognition of rapid player feints and traffic lane-change motion.

The first experiment compares against simple majority-class and mean-offset baselines. Metrics include accuracy, macro-F1, per-class precision/recall, confusion matrix, corridor MAE/median/p95, model size, CPU single-sample latency, and held-out breakdowns by scenario family, difficulty, environment, and personality. V2 must improve the weak player-feint/defend behavior without degrading other groups.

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
