# NPC Neural Training — Stage 7: Clone-Seeded Neuroevolution

**Status:** The 50-member, 10-generation closed-loop run completed and its evolved candidate failed the held-out acceptance gate. A code audit then found that the clone-relative safety gate omitted near-edge and spin confidence intervals; this was corrected and the full run is being repeated. Research-only; no production merge, deployment, or player-facing activation is authorized.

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

## Expanded experiment — completed run and audit

The expanded workflow run 52909156331 completed successfully before the safety-gate audit. It evaluated 50 individuals over 10 generations, 36 shared training cases per individual, and 18,000 actual training simulations. The run recorded 15,831,719 neural decisions and 510,920 applied candidate corridor offsets. The saved checkpoint reloaded through the production inference loader and reproduced all 160 held-out simulation results exactly.

Training fitness improved from a generation-zero best of -51.648830 to a final best of -40.311747. This is training-set progress only; it is not evidence of generalization. The final generation population standard deviation was 5.530331, and the global best's worst training case was -548.246270, showing that mean fitness concealed a difficult outlier case.

On the first expanded held-out matrix (8 seed clusters × 5 environments × 4 scenarios = 160 cases per controller):
- Planner mean fitness: -105.934788.
- Clone mean fitness: -101.731047.
- Evolved mean fitness: -101.985348.
- Evolved-minus-planner fitness: +3.949440; paired 95% CI [-9.083374, 17.925744].
- Evolved-minus-clone fitness: -0.254301; paired 95% CI [-14.073701, 11.121881].
- Safety regression was observed in 65/160 cases versus the planner and 37/160 versus the clone.
- The evolved controller applied 5,164 offsets across held-out runs; its application rate was 3.585% of neural decisions.

The candidate did not demonstrate a statistically supported fitness improvement against either baseline. Safety non-inferiority was also not established. Notably, mean stopped-sample rate and off-road rate were higher than both baselines, and several safety confidence intervals crossed the non-regression boundary. **The evolved candidate is rejected.**

### Audit correction

A source audit found that the acceptance gate compared seven safety metrics against the planner but only five against the clone. The report text claimed all seven were required against both baselines, so the implementation did not fully match its stated acceptance rule. The clone-relative gate now also includes near-edge and spin sample rates, and a regression test asserts that all seven metrics are present. The corrected full 18,000-simulation workflow is being rerun; the earlier report must not be treated as passing the corrected gate.

The planner sweep also redundantly evaluated its default configuration twice. The sweep now reuses the separately measured default baseline when that exact grid entry is reached, and reports explicit simulation counts. The corrected planner workflow is running.

## Current research direction

The next comparison will use one untouched common holdout seed set for four controllers: unchanged deterministic planner, selected planner parameter configuration, supervised clone, and evolved checkpoint. It will cover all five environments and all four scenario families, with 30 independent seed clusters. Three fitness profiles (base, safety-heavy, and progress-weighted) will be applied to the same raw measurements to assess ranking sensitivity without using alternate weights to retrain or select the evolved model.

The planner override implementation must be present and verified before the common comparison is trusted. The neural candidate remains research-only and will not be considered for production unless it demonstrates repeatable improvement and safety non-inferiority on independent validation, then passes live player testing.

## Remaining validity limits

- The renderer-free harness uses production Cup `RaceSim`, physics, `NpcPlanner`, and `RoadPatternEngine`, but it does not model browser scheduling, rendering, device performance, or the full range of human driving behavior.
- The current training/validation setup covers NORMAL difficulty and 20-second cases. EASY/HARD and longer horizons remain to be evaluated.
- Fitness is still a throughput/safety proxy, not race placement or lap time. The weights are provisional and need sensitivity analysis.
- One evolutionary random seed does not establish repeatability of the search process. If a candidate eventually looks promising, repeat evolution with independent RNG seeds and larger held-out seed sets.
- AI simulation does not replace required live player testing.

## Release boundary

- Research branches and artifacts only.
- Do not merge into `main`, deploy, or enable neural NPCs in production without explicit user permission after training and evaluation are complete.
- Cup and Endless production behavior remain unchanged; Bump & Jump remains excluded.
- The deterministic planner and its safety checks remain authoritative.
