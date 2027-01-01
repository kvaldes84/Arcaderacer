# NPC candidate rollout research — Stage 9B

## Question

Does the deterministic NPC planner repeatedly rank a weaker lateral target above another target that already passes its hard-safety filter?

This stage tests that question before any neural model is considered.

## Method

1. The production `NpcPlanner` generates its normal candidate set and applies its existing collision/TTC safety checks.
2. Opt-in diagnostics record only the candidate evaluation data, relevant ego `Physics` state, and time-indexed obstacle forecasts.
3. The headless collector selects decision points with at least two planner-safe candidates.
4. Each safe candidate is evaluated independently using the production `Physics` class at the configured fixed timestep. Steering uses the same target-offset/reaction-gain relationship as `NpcDriver`.
5. Longitudinal speed is held constant and obstacle forecasts are frozen. This isolates the lateral target choice and keeps the experiment deterministic.
6. Candidate outcomes are kept as separate metrics: forecast contacts, barrier impacts, off-road time, minimum clearance, steering effort, settling error, and the planner's existing strategic cost. A candidate is reported as safety-dominating only if it is no worse on forecast contacts, barrier impacts, and off-road time, and strictly better on at least one safety measure (including minimum clearance). The alternative's increase in the planner's existing strategic cost is reported separately. This deliberately exposes the safety-versus-positioning trade-off instead of hiding it in an arbitrary weighted sum.

The evaluator never considers a candidate rejected by the planner. It does not feed its result back into gameplay.

## Known limitations

This is not a full independent `RaceSim` rollout. Other vehicles do not react to the candidate ego trajectory. The obstacle forecasts themselves are predictions made by the planner, not observed future truth. The model therefore cannot establish that a candidate is truly safer in interactive traffic.

The initial smoke sample used one seed, one environment, and the baseline scenario. The expanded pilot uses two seeds across all five environments, all four existing scenario families, and all three difficulties, with short three-second episodes. These records remain a diagnostic pilot, not evidence of generalization. No neural model should be trained from them.

## Acceptance gates

- Full repository tests and the focused rollout regression test pass.
- The opt-in collector produces reproducible candidate records; default collection remains unchanged and does not invoke rollout evaluation.
- Held-out RaceSim episodes are used to compare predicted contacts/clearances with actual short-horizon outcomes.
- Safety-dominance rates and strategic-cost deltas are summarized per episode/seed and stratified by environment and scenario, not treated as independent per-frame observations.
- Any future ranker must be compared with the planner and deterministic rollout baseline on untouched seeds, with separate safety non-regression gates. A statistically ambiguous result is a no-go.

## Decision policy

If the deterministic rollout does not expose a repeatable, practically meaningful ranking gap, stop this neural candidate-ranking path. If it does, first determine whether the rollout can be used directly at runtime. A learned ranker is justified only if the deterministic rollout is too costly or too approximate and the learned model can reproduce its useful ranking without weakening the planner's safety filter.
