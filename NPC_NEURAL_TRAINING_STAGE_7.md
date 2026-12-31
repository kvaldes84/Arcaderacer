# NPC Neural Training — Stage 7: Clone-Seeded Neuroevolution

**Status:** Closed-loop prototype verified; first candidate rejected on held-out evaluation. Expanded all-environment/scenario training is in progress. Research-only. No production merge, deployment, or player-facing activation is authorized.

## Objective

Test whether evolutionary search can improve the existing v1 behavior-cloned tactical network. The unchanged clone is retained as a generation-zero candidate; the population is not initialized from random weights.

## Real closed-loop implementation

The implementation lives in `training/npc-headless/neuroevolution.js` and uses the existing production-simulation research adapter.

1. **Seed loading:** Load the validated exported `npc-tactical-policy-v1` artifact from the Stage 6 workflow. Validate model identity, schema version, 186-feature input, all 12 tensors, exact tensor shapes, and finite values.
2. **Population:** Include the unchanged clone and mutated copies of its real network weights.
3. **Simulation:** Every individual is loaded through the same JavaScript inference implementation used by the Stage 6 candidate harness. The policy is evaluated in production Cup RaceSim with production physics, road generation, traffic, planner diagnostics, and collision handling.
4. **Action boundary:** The neural model can only rank corridors already marked safe by NpcPlanner. It cannot bypass braking, defense, pass commitments, TTC checks, collision checks, or road bounds.
5. **Fitness:** Score is computed from measured simulation outcomes: NPC distance, surviving NPC count, traffic collisions, traffic-vehicle contacts, barrier impacts, off-road sample rate, and brake sample rate.
6. **Selection:** Rank by measured fitness, retain elites, and choose parents using tournament selection.
7. **Mutation:** Apply seeded Gaussian mutations to actual floating-point model weights and biases. Record parameter counts, parent IDs, origin, and SHA-256 weight fingerprints.
8. **Persistence:** Save the best evolved policy as JSON, reload it through the production research inference loader, and rerun held-out RaceSim scenarios. The held-out results must match exactly after reload.

## First research configuration

The evolutionary search mutates the shared backbone and corridor-preference output head only. The maneuver-classification head is frozen because the research candidate path does not consume that output; mutating parameters that cannot affect measured driving would waste the search budget. The initial proof run used six generations, population eight, four training seeds, and four disjoint validation seeds in the baseline scenario on environment 0. It completed 192 real simulation runs, executed 250,105 neural decisions, and applied 10,179 safe-corridor changes. The best training fitness was 878.47. On held-out seeds, the evolved candidate scored 756.91 versus 752.48 for the clone and 766.78 for the deterministic planner. It therefore improved slightly over the clone but fell 9.87 points below the planner, with 0.5 additional traffic collisions per run on average and a small off-road-rate regression. **The candidate was rejected.** The saved checkpoint was reloaded and reproduced all four held-out simulation results exactly.

The next training configuration expands to all five environments and two full-simulation scenario families (baseline and traffic lane changes), with four generations, population six, two training seeds, two disjoint validation seeds, and 20 simulated seconds per case. Fitness is risk-adjusted (75% mean case score, 25% worst-case score) and applies stronger collision, contact, barrier, and off-road penalties. The report includes per-case comparisons and counts any per-case safety regression. Each candidate is evaluated across every configured training case; the original clone and evolved best are evaluated on the same held-out matrix alongside the deterministic planner baseline.

The workflow is deliberately manual/research-scoped and uploads only research artifacts. It does not invoke any production deployment workflow.

## Evidence required

A run is considered operational only if its report demonstrates:
- all population members were evaluated in actual RaceSim runs;
- measured fitness values drove ranking and parent selection;
- generations contain changed weights, distinct hashes, and complete lineage records;
- actual neural decisions and applied safe-corridor changes occurred;
- a best checkpoint was saved, reloaded, and replayed identically;
- held-out comparisons against the unchanged clone and deterministic planner are reported.

A candidate is not accepted because generation fitness increases. It must improve held-out performance without safety regression or brittle seed-specific behavior. Additional environment, difficulty, scenario, and longer-horizon coverage is required before this stage can be considered complete.

## Safety and release boundary

- Research code and artifacts remain isolated from the production branch.
- No merge, production deployment, or player-facing activation without explicit user permission.
- Bump & Jump remains excluded.
- The deterministic planner and its safety checks remain authoritative.
- AI simulations do not replace required live player testing.
