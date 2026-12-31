# NPC Neural Training — Stage 7: Clone-Seeded Neuroevolution

**Status:** Closed-loop neuroevolution is verified, but the first all-environment candidate was rejected. A materially larger and corrected experiment is configured and awaiting its full validation run. Research-only; no production merge, deployment, or player-facing activation is authorized.

## Objective

Determine whether evolutionary search can improve the existing v1 behavior-cloned tactical network. The unchanged clone remains an explicit candidate and baseline. Evolution is not accepted based on training fitness alone.

## Closed-loop implementation

The implementation uses the validated Stage 6 model artifact and the existing JavaScript neural inference path.

1. Validate the v1 model identity, 186-feature contract, tensor shapes, and finite weights.
2. Seed generation zero with the exact clone plus mutated copies of its shared backbone and corridor-preference head. Freeze the unused maneuver-classification head because candidate simulation does not consume it.
3. Evaluate each candidate in production Cup `RaceSim`, using production physics, `RoadPatternEngine`, traffic, `NpcPlanner`, and collision handling.
4. The neural model only ranks candidate corridors already marked safe by `NpcPlanner`. It cannot bypass planner braking, pass commitments, TTC checks, collision checks, or road bounds.
5. Rank candidates using measured simulation fitness, retain a small elite set, use two-way tournament selection among the top half, and mutate actual model weights.
6. Save the best model, reload it through the validated inference loader, and require exact held-out simulation replay.
7. Compare the evolved checkpoint with the unchanged clone and deterministic planner on identical held-out cases.

## Audit of the completed expanded experiment

Workflow run 20 completed successfully as a real simulation experiment: 4 generations, population 6, 2 training seeds, all 5 environments, baseline and lane-change scenarios, and 20 seconds per case. It executed 480 training simulations, 422,574 neural decisions, and 19,583 applied safe-corridor changes. The corridor application rate was 4.63% of neural decisions.

The held-out matrix contained 20 cases (2 seeds × 5 environments × 2 scenarios). Mean raw per-case fitness was 322.47 for the planner, 297.71 for the clone, and 272.20 for the evolved policy. The existing risk-adjusted aggregate was 206.24, 187.67, and 168.53 respectively. The evolved candidate therefore lost to both baselines. It averaged 2.3 traffic collisions per case versus 1.8 for the planner, and had safety regressions in 12 of 20 cases. Barrier impacts and off-road rate did not increase in this run. **The candidate was rejected.** Checkpoint reload and exact replay passed.

This run also exposed design weaknesses that are being corrected:
- Its population of 6 and four generations were only a loop-verification scale, not a credible search budget.
- 95% of the 32,641 evolvable parameters were mutated in each offspring, a very disruptive mutation regime.
- The 25% worst-case fitness component could over-weight the weakest case and reward excessive caution.
- The distance metric summed distance across all NPCs, while also rewarding final active-NPC count. That made progress depend on population size and partially double-counted survival.
- The five environments were both training and validation environments, so there was no unseen-environment test.
- Validation used only two seeds per environment/scenario and did not report confidence intervals.
- The corridor safety layer was active in every candidate run. The model was never evaluated as an unshielded controller, which is intentional for safety; its influence must be measured separately from the shield.

## Corrected next experiment

The latest research configuration uses:
- **Population:** 50.
- **Generations:** 10.
- **Training seeds:** 3 (5001–5003).
- **Validation seeds:** 8 (6001–6008), disjoint from training.
- **Training environments:** 0–3; environment 4 is held out from evolution.
- **Training scenarios:** baseline, traffic lane change, and dense traffic.
- **Validation environments:** all five.
- **Validation scenarios:** all four, including player-feint, which is excluded from training.
- **Difficulty and horizon:** NORMAL, 20 simulated seconds per case.
- **Expected training budget:** 18,000 actual simulation runs (50 × 10 × 3 × 4 × 3), before baseline/validation/reload runs.
- **Mutation:** 5% per-parameter mutation probability; Gaussian sigma decays from 0.012 to 0.003 across generations.
- **Selection:** two-way tournament among the top half, two elite copies per generation. The global best remains preserved.
- **Evolvable parameters:** 32,641 in the shared backbone and corridor output head; maneuver head frozen.

All candidates in a generation receive the same training seed/environment/scenario/difficulty matrix. The clone, planner, and evolved checkpoint receive identical validation cases.

## Fitness and safety evaluation

Fitness v2 uses mean distance per initially spawned NPC, not total distance summed across the field, and normalized active-NPC ratio rather than raw active count. It also penalizes collisions, contacts, barrier impacts, off-road samples, braking, stopped samples, near-edge samples, and sustained spin samples. Worst-case fitness remains reported but no longer contributes 25% of the selection score; candidate selection uses mean case fitness to avoid making the weakest case dominate.

The weights are provisional design tradeoffs, not empirically calibrated truths. Reports preserve each component separately for every candidate and generation so alternative collision/progress weightings can be replayed offline. Candidate ranking must be checked for sensitivity to these weights before any result is accepted. Distance is still a throughput proxy, not lap time or race placement. Edge-clearance and spin metrics are included to detect wall-hugging and spinning behavior; they are not substitutes for full player-facing race outcomes.

The safety corridor remains mandatory. It modifies the model's preferred offset by allowing it to choose only among candidates already judged safe by the production planner. Training and validation record neural decisions, eligible decisions, safe alternatives, applied offsets, and application rate. Running the network without this safety layer as a live controller is not part of this experiment. Shadow-mode raw preferences can be compared with the planner without applying unsafe actions.

The final validation gate uses paired percentile bootstrap confidence intervals over seed clusters (5,000 resamples). The gate is applied only after evolution; it does not control parent selection. A candidate must show a positive 95% lower confidence bound for fitness improvement against both planner and clone, and a non-positive 95% upper bound for safety regressions (collisions, contacts, barriers, off-road, stopped, near-edge, and spin rates) against both baselines. If confidence intervals overlap the acceptance boundary, the result is inconclusive, not a pass.

## Remaining validity limits

- `RaceSim`, `Physics`, `NpcPlanner`, and `RoadPatternEngine` are the same core simulation systems used by the browser game, but this is a renderer-free headless harness. Browser scheduling, rendering, device performance, and live gameplay behavior are not yet validated.
- Current validation includes unseen seeds, one unseen environment, and one unseen scenario family. Broader difficulty and longer-horizon validation remain necessary.
- Fitness still needs comparison against simpler deterministic planner-parameter tuning. Evolution is not justified if a small planner sweep gives equal or better results at lower cost.
- No full race placement/lap-time objective exists in this headless NPC harness yet.

## Release boundary

- Research branch and artifacts only.
- Do not merge, deploy, or enable neural NPCs in production without explicit user permission after training and evaluation are complete.
- Cup and Endless production behavior remain unchanged; Bump & Jump remains excluded.
- The deterministic planner and its safety checks remain authoritative.
- AI simulations do not replace required live player testing.
