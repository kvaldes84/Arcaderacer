# NPC Neural-Policy Research Roadmap

**Status:** Clone-seeded neuroevolution prototype implemented on an isolated research branch. No production merge, deployment, or player-facing activation is authorized.

## Objective

Determine whether a learned tactical policy can improve NPC driving over the deterministic production planner. No algorithm is assumed to be better until complete closed-loop training and paired held-out simulation measurements establish an improvement.

## Completed foundations

### Stage 1 — Headless baseline
**Complete.** The Node adapter reuses production Cup RaceSim, Physics, NPC drivers/planner, traffic and collision handling, with deterministic RoadPatternEngine road samples. It records baseline metrics without changing decisions. It does not reproduce Endless-specific lifecycle orchestration.

### Stage 2 — Controlled scenario fixtures
**Complete.** Deterministic planner-level fixtures cover abrupt traffic lane changes, side-by-side opponents and closing traffic, player lateral feints, passing corridors opening/closing, and curved-road line bounds. These fixtures test planner decisions, not full-physics collision outcomes.

### Stage 3 — Observation and action contract
**Complete.** Versioned fixed-order observation schema v1 uses 186 numeric features. The learned policy provides maneuver logits and a bounded preferred corridor fraction. It cannot command raw steering, throttle, braking, speed, collision response, or physics. The deterministic planner's safety layer remains authoritative.

### Stage 4 — Expert-data collection
**Complete for the v4 baseline.** 323,786 expert decisions across 480 episodes, eight seeds, five environments, three difficulty levels, four scenario families, and six personalities. Seed-grouped train/validation/test splits prevent adjacent-frame leakage.

### Stage 5 — Behavior-cloned driving policy
**Complete.** The v1 CPU MLP was trained reproducibly from expert planner decisions. It achieved 76.29% held-out maneuver accuracy, 0.708 macro-F1, and 0.187 corridor-target MAE. The weak defend recall means its maneuver head is not suitable as an authority. The corridor head is retained only as a research starting point.

### Stage 6 — Initial learned-policy evaluation
**Complete; direct candidate rejected.** PyTorch/JavaScript inference parity and non-invasive shadow parity passed. Twelve unseen-seed paired runs found high variance and no statistically persuasive benefit; one seed regressed sharply. The v1 clone is not approved for gameplay. This rejection does not prevent using its weights as an initialization for neuroevolution.

## Active research

### Stage 7 — Clone-seeded neuroevolution
**Closed-loop prototype verified; first candidate rejected on held-out results. Expanded all-five-environment and lane-change-scenario training is in progress.**

The existing validated v1 driving clone is the generation-zero starting point. The evolutionary loop must be closed and evidence-backed:

1. Load the actual v1 exported network artifact and validate model ID, feature count, schema, tensor set, and finite weights.
2. Create a population containing the unchanged clone and mutated copies of its actual weight tensors.
3. Run every candidate through the production headless Cup RaceSim. NpcPlanner, production physics, RoadPatternEngine, traffic and collision handling execute normally.
4. Candidate output may only rank an explicitly safe corridor already evaluated by the production planner. The deterministic safety layer is never bypassed.
5. Calculate fitness only from measured simulation results: distance, surviving NPC count, traffic collisions, traffic contacts, barrier impacts, off-road rate, and braking rate.
6. Rank candidates by fitness, retain elites, select parents by tournament, and mutate actual neural weights to produce the next generation.
7. Record each generation's population size, fitness distribution, parent lineage, changed parameter counts, weight hashes, simulation-run count, actual neural decision count, and applied candidate-offset count.
8. Save the best evolved model and a complete report. Reload the saved model and rerun held-out scenarios to verify persistence and repeatability.

The research workflow downloads the previously validated Stage 6 clone artifact. The seed model is not replaced by a randomly initialized network. The training and validation seed sets are disjoint. The first configuration is deliberately modest (six generations, population eight, four training seeds, four held-out validation seeds) so the complete loop can be exercised and audited before increasing compute.

**Acceptance requirements:**
- The unchanged clone is evaluated in the real simulation.
- Every population member receives measured simulation fitness; no synthetic fitness is used by the training workflow.
- Every generation has actual selection and weight mutation, with parent IDs and parameter/hash evidence.
- Candidate neural decisions are observed in the running simulation, and applied safe-corridor changes are counted.
- The best checkpoint reloads and produces repeatable inference outputs.
- Held-out paired results are reported against the unchanged clone and deterministic planner.
- Any safety regression, unstable seed sensitivity, or lack of meaningful held-out benefit rejects the evolved candidate.

The first single-environment run completed 192 real simulation runs and verified checkpoint reload/replay, but the evolved candidate scored below the deterministic planner on held-out seeds and regressed collision/off-road metrics. It was rejected. The next run expands coverage to all five environments and controlled traffic lane changes with a worst-case-weighted fitness function. The prototype is not a production controller and cannot authorize production integration. A positive training score alone is not acceptance.

### Stage 8 — Learn traffic intent, not planner imitation
See NPC_NEURAL_TRAINING_STAGE_8.md. A separate research track predicts nearby traffic's future lateral intent from current and recent motion signals. Generate labels from observed future actor trajectories in deterministic headless scenarios. Split by seed and scenario to prevent leakage. Evaluate by horizon and scenario, especially abrupt lane changes, side-by-side traffic, and player feints. Keep this track separate from tactical driving-policy evolution until each is independently evaluated.

### Stage 9 — Offline decision-value and robustness evaluation
Compare accepted research candidates against the production planner on a larger, untouched set of seeds, all five environments, difficulty levels, and controlled traffic scenarios. Report per-seed distributions and confidence intervals. Cup-only findings do not establish Endless behavior; add separate Endless coverage before considering cross-mode use. Reject candidates with safety regressions or brittle scenario sensitivity.

### Stage 10 — Browser feasibility and optional gated integration
Only after repeatable offline gains, benchmark an appropriate browser runtime and model format on supported devices. Any future integration requires explicit user authorization and live player testing. Keep collision prediction, emergency braking, and legal road bounds authoritative; add a kill switch and deterministic fallback. Bump & Jump remains excluded unless separately approved.

## Non-negotiable safeguards

- Research stays on isolated branches and research-only workflow artifacts.
- No neural-NPC research change may be merged into production, deployed, or enabled for players without the user's explicit permission.
- No model controls raw steering, throttle, braking, or collision resolution.
- No claims of improvement from training loss or generation fitness alone.
- Paired comparisons use identical scenario definitions, seeds, duration, and difficulty.
- A failed model is a valid result; retain the current deterministic AI.
- AI simulation is not a substitute for required live player testing.
