# NPC Candidate Value Research — Stage 9

**Status:** design and feasibility review only. No production code, runtime behavior, or planner decisions are changed. This research starts from `main` on `research/npc-candidate-value-ranking` and is independent of the rejected Stage 8 residual experiments.

## Why this is the next question

The deterministic planner already generates multiple lateral target candidates, predicts obstacle motion, computes collision/TTC risk, and chooses the lowest-cost safe candidate. The two Stage 8 residual models failed to improve the deterministic trajectory predictor. The next plausible learning task is therefore not to predict another trajectory or output a free-form offset, but to estimate the relative value of the legal candidate actions the planner already considers.

This hypothesis is not yet proven. A neural ranker may simply reproduce the existing cost function, and a deterministic short-horizon rollout may be more accurate, cheaper, and easier to audit. The first experiment must compare both before committing to a learned model.

## Relevant implementation findings

In `src/ai/NpcPlanner.js`, `plan()`:
- Builds a candidate-offset set from the current/committed/preferred offsets, a broad lateral grid, and forecast corridor centers.
- Evaluates every candidate against projected traffic and racer frames.
- Checks sampled and swept collision intervals, time-to-collision, passing clearance, coordination, line preference, lateral change, and hysteresis.
- Separates `bestSafe` from `bestAny`; it chooses a safe candidate when one exists and only falls back to a least-risk candidate if no safe option exists.
- Currently retains only the best candidate and returns its target, brake, TTC, and pass metadata. Per-candidate diagnostics are local to the planning call.

In `src/ai/NpcDriver.js`, the selected target is converted into steering through the driver's reaction gain. `src/physics.js` contains the production lateral and speed dynamics and can be instantiated for isolated rollout experiments. `RaceSim` has no general snapshot/restore or clone facility, so counterfactual branches must not pretend to be full independent RaceSim runs.

## Proposed experiment sequence

### 9A — Candidate diagnostics, no decision changes

Add opt-in research diagnostics on an isolated branch only. For each planning call, record:
- Observation/episode identity and exact simulation seed.
- Every generated candidate offset.
- Existing cost components and total cost.
- Hard-safety result, collision flag/time, minimum TTC, and pass-clearance status.
- The selected candidate and the deterministic planner configuration/version.

When diagnostics are disabled, the production planner's return shape and decision path must remain byte-for-byte behaviorally equivalent. Tests must verify that diagnostics do not change candidate ordering, selected offsets, braking, or pass commitments.

### 9B — Deterministic counterfactual candidate rollout baseline

For each candidate, clone only the ego vehicle's `Physics` state and simulate its lateral response to that candidate using the production steering/reaction equations. Reuse the already computed obstacle forecasts from the same frozen planning snapshot. Do not mutate the live RaceSim or other actors.

Record rollout outcomes:
- Minimum predicted longitudinal/lateral clearance.
- Any physical-envelope overlap and first overlap time.
- Barrier contact and off-road exposure.
- Lateral travel/steering effort and time to settle near target.
- Pass completion/clearance at the end of the forecast, where applicable.

The existing planner's hard-safety filter remains authoritative. Rollout metrics may rank only candidates already marked safe. A candidate rejected by the hard-safety filter must never be revived by a rollout or model score.

Before training anything, compare the deterministic rollout ordering with the current cost ordering on paired held-out episodes. If deterministic rollout is clearly better, prefer the simpler rollout implementation and stop the neural branch.

### 9C — Conditional learned value model

Only if 9B demonstrates a meaningful ranking gap and the rollout is too costly or too approximate for direct use, train a small model to predict the rollout outcome vector for each already-safe candidate. Use candidate-relative features and the same frozen obstacle forecast. Train with seed-grouped episodes and pairwise/listwise comparisons within the same planning state.

The model must predict measurable outcome components, not imitate the planner's chosen action or regress the planner's total hand-authored cost. Keep safety metrics separate from efficiency/smoothness metrics. Use a fixed, documented lexicographic selection policy over predicted outcomes, with safety first. Compare against both the existing planner cost and deterministic rollout baseline.

## Dataset and leakage controls

- Collect complete candidate sets, not only the selected candidate.
- Keep all candidates from a planning state and episode in the same split.
- Split by simulation seed; never split adjacent candidate rows independently.
- Record schema, planner/config hash, physics version, candidate-generation version, and exact rollout settings.
- Reserve fresh seed groups before collection. Do not reuse any seed recorded as consumed in `NPC_RESEARCH_SEED_REGISTRY.md`.
- Freeze model/checkpoint and selection policy before the final test split is evaluated once.
- Report per-environment, scenario, difficulty, and seed-cluster results. Include candidate count and hard-safe candidate rate so sparse safe sets cannot hide failure.

## Acceptance gates

1. Diagnostics parity: enabled/disabled runs produce identical planner decisions and gameplay metrics.
2. Rollout validity: independent unit tests cover candidate cloning, physics stepping, obstacle interpolation, collision envelopes, barrier limits, and deterministic replay.
3. Candidate safety: no candidate outside the existing hard-safe set can be selected.
4. Ranking benefit: candidate ordering improves held-out rollout outcome metrics over the current cost ranking, with paired seed-cluster uncertainty reported.
5. Practical value: measured compute and memory costs are acceptable at actual NPC replan frequency and realistic field density.
6. If a learned ranker is tested, it must outperform both current cost ranking and deterministic rollout on the primary held-out metric without safety regressions.
7. No production integration, browser activation, merge to `main`, or deployment without a later explicit authorization after the research gates and required live player test.

## Stop conditions

Stop if the deterministic planner already ranks candidates as well as the rollout, if the model only reproduces the current cost function, if gains depend on a small subset of seeds/scenarios, if the safe-candidate set is frequently empty, or if runtime overhead is not justified.

**Current decision:** investigate and validate candidate diagnostics/rollout feasibility first. Do not begin neural training until the deterministic baselines establish a real, measurable gap.
