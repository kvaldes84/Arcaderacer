# NPC Neural-Policy Research Roadmap

**Status:** Clone-seeded and planner-anchored residual-evolution candidates have all failed the held-out acceptance gate. The latest risk-aware run showed a small inconclusive mean gain and failed safety non-inferiority. The research direction is shifting to planner decision-value diagnostics before any further neural evolution. No production merge, deployment, or player-facing activation is authorized.

## Objective

Determine whether a learned tactical policy can improve NPC driving over the deterministic production planner. No algorithm is assumed to be better until complete closed-loop training and paired held-out measurements establish an improvement.

## Completed foundations

### Stage 1 — Headless baseline
**Complete.** The Node adapter reuses production Cup `RaceSim`, `Physics`, NPC drivers/planner, traffic and collision handling, with deterministic `RoadPatternEngine` road samples. It is renderer-free and does not reproduce all browser runtime behavior.

### Stage 2 — Controlled scenario fixtures
**Complete.** Deterministic fixtures cover abrupt traffic lane changes, side-by-side opponents and closing traffic, player lateral feints, passing corridors opening/closing, and curved-road line bounds. Full-physics scenario families now include baseline, player-feint, traffic-lane-change, and dense-traffic.

### Stage 3 — Observation and action contract
**Complete.** Versioned observation schema v1 uses 186 numeric features. The learned policy provides maneuver logits and a bounded preferred corridor fraction. It cannot command raw steering, throttle, braking, speed, collision response, or physics. The deterministic planner's safety layer remains authoritative.

### Stage 4 — Expert-data collection
**Complete for the v4 baseline.** 323,786 expert decisions across 480 episodes, eight seeds, five environments, three difficulty levels, four scenario families, and six personalities. Seed-grouped train/validation/test splits prevent adjacent-frame leakage.

### Stage 5 — Behavior-cloned driving policy
**Complete.** The v1 CPU MLP was trained reproducibly from expert planner decisions. The corridor head is retained as a research starting point. The maneuver-classification head is frozen in neuroevolution because the candidate simulation does not consume it.

### Stage 6 — Initial learned-policy evaluation
**Complete; direct candidate rejected.** PyTorch/JavaScript inference parity and non-invasive shadow parity passed. Initial held-out runs showed high variance and no statistically persuasive benefit. The clone is not approved for gameplay.

## Active research

### Stage 7A — Clone-seeded neuroevolution
**Complete; two candidate runs rejected.** Earlier runs evolved the full shared backbone and corridor head of a behavior-cloned planner policy. The clone itself was below the deterministic planner, and the evolved policies did not pass held-out fitness or safety gates. These results remain in the history and are not being reclassified.

### Stage 7B — Planner-anchored residual evolution
**First full run complete; candidate rejected. Risk-aware follow-up configured.**

The revised method keeps the deterministic planner as the actual baseline and uses the planner-trained neural clone only as a fixed feature extractor:

1. Retain the planner-clone backbone weights; freeze all backbone and maneuver-head tensors.
2. Reset the corridor output head to zero. This makes the initial neural residual exactly zero, so its target is the planner's chosen target offset.
3. Evolve only the 65 output-head parameters. The model proposes a bounded residual around the planner target, not an absolute driving target.
4. Keep the planner's hard-safety and safe-candidate filtering authoritative. The residual can select only a planner-approved safe candidate, within the configured cost, TTC, and lateral-delta limits.
5. Keep an immutable zero-residual planner-equivalent candidate in every generation. Evolution cannot remove the known-good fallback.
6. Verify exact held-out parity between the zero-residual controller and the deterministic planner before interpreting any evolved result.
7. Compare the evolved candidate against both the planner and the earlier absolute-output clone using paired seed-cluster statistics. Fitness improvement and safety non-inferiority remain mandatory.

This is a more controlled experiment than mutating the entire clone. It removes the clone's approximation error from the starting action, reduces the search space from 32,641 parameters to 65, and makes “no improvement” a valid result: the planner-equivalent anchor remains available rather than forcing a changed neural policy.

**Run 52992113555 (RNG 864303) completed.** Training used seeds 8201–8204, 10 generations, 50 individuals, and 24,000 simulations. The zero-residual anchor matched the deterministic planner exactly. On 200 held-out cases across ten seeds, evolved mean fitness was −90.442 versus planner −94.265 (paired mean delta +3.823), but the 95% seed-cluster interval was [−21.846, +30.790]. Safety non-inferiority failed: mean traffic vehicle contacts increased by 0.20 per case, barrier impacts by 0.025, and near-edge sample rate by 0.0111. The evolved controller applied 7,703 candidate offsets (4.28% of decisions). Checkpoint reload and exact replay passed. The candidate is rejected; this is not evidence of a reliable improvement.

**Stage 7C — Risk-aware progressive residual evolution (next).** The first run selected individuals by arithmetic mean fitness alone despite large lower-tail failures. The next controlled experiment changes the selection objective, not the held-out acceptance gate:
- Rank and select by mean training fitness penalized by the gap to the mean of the worst 20% of training cases (risk weight 0.5).
- Continue reporting raw mean fitness separately; held-out comparisons remain unchanged and are not used for evolutionary selection.
- Reduce mutation sigma from 0.04→0.01 to 0.02→0.005 and per-parameter mutation rate from 25% to 10%, testing smaller, sparser residual changes.
- Keep the frozen planner feature extractor, 65-parameter residual head, immutable zero-residual anchor, planner safety filter, and exact anchor parity check.
- Use fresh training seeds 8401–8404 and fresh held-out seeds 8501–8510. RNG seed 864304. Do not reuse prior validation seeds for tuning.
- Compare the risk-aware candidate to the planner and clone using the same paired seed-cluster fitness and seven-metric safety gate.

The hypothesis is that penalizing the worst training cases will reduce the brittle candidates that improved average score while creating severe regressions in a subset of seeds/scenarios. This is a testable hypothesis, not an assumed outcome.



**Run 53067570548 (RNG 864304) — fresh risk-aware follow-up complete; candidate rejected.** Training used fresh seeds 8401–8404 and 24,000 simulation runs (10 generations × 50 individuals × 48 cases). Held-out evaluation used 200 paired cases across ten fresh seeds (8501–8510), five environments, and four scenario families. The zero-residual anchor again matched the deterministic planner exactly. The evolved policy's mean held-out fitness was −112.962 versus planner −117.023 (paired mean delta +4.061; 95% seed-cluster interval [−10.888, +19.186]) and versus clone −115.006 (delta +2.044; interval [−14.343, +18.407]). Neither gain was statistically supported. The seven-metric safety gate also failed: versus planner, traffic collisions increased by 0.015/case and off-road sample rate by 0.000104; versus clone, traffic collisions increased by 0.030/case, vehicle contacts by 0.310/case, near-edge rate by 0.000975, and spin rate by 0.000683. Other safety metrics improved, but every metric must meet non-inferiority. The candidate had 77 per-case safety regressions versus planner and 129 versus clone; neural offsets were applied 4,831 times (2.70% of eligible/all decisions as defined by the report). Checkpoint reload and exact replay of all 200 held-out runs passed. The candidate is rejected. Lower-tail training selection and smaller/sparser mutations did not produce statistically supported improvement or satisfy safety non-inferiority. Do not simply increase simulation budget.

**Research decision after Stage 7B:** Stop the current planner-residual neuroevolution line rather than spending another 24,000-run budget on a small output head without evidence that its ranking decisions contain useful signal. The next work should be deterministic planner decision-value diagnostics: measure where the planner's selected safe candidate is actually worse than another already-safe candidate under short-horizon deterministic rollout, and quantify how often those ranking gaps occur. This aligns with the separate candidate-value-ranking design in PR #226. Keep the hard safety filter authoritative. Only consider a learned value/ranking model if diagnostics show a repeatable, material ranking opportunity that the deterministic baseline cannot cheaply resolve. This is a research direction, not a production change.

### Historical Stage 7A experiment details

**Closed-loop prototype verified; candidate rejected; corrected larger run configured.**

Two real-simulation runs have confirmed the closed-loop mechanics, checkpoint persistence, and exact replay. The first narrow run and the subsequent five-environment/two-scenario run both produced candidates that failed held-out comparison. The expanded run executed 480 training simulations and 20 held-out cases; its evolved candidate scored below both the clone and planner and increased traffic collisions. It was rejected.

The experiment design has been revised:
1. Increase search to population 50 and ten generations.
2. Replace the previous 95% per-parameter mutation probability with 5%, and decay Gaussian mutation sigma from 0.012 to 0.003.
3. Retain two elites and use tournament selection among the top half.
4. Use 32,641 evolvable parameters (shared backbone plus corridor head); freeze the unused maneuver head.
5. Normalize progress as mean distance per spawned NPC and survival as active-NPC ratio, avoiding total-field-distance and raw-survivor-count double rewards.
6. Add stopped, near-edge, and spin indicators to fitness and safety reporting.
7. Train on environments 0–3 and three scenario families; hold environment 4 and player-feint out of evolution.
8. Validate on eight disjoint seeds across all five environments and all four scenario families.
9. Report fitness and safety component distributions and use paired bootstrap confidence intervals over seed clusters.
10. Apply the statistical non-inferiority/benefit gate only at final acceptance, not during evolution.

The planned training budget is 18,000 real simulation runs, before validation and checkpoint replay. Every candidate receives identical training cases. The unchanged clone and deterministic planner remain paired baselines.

**Acceptance requirements:**
- The unchanged clone is included in the real-simulation population and baseline comparisons.
- Every population member receives measured RaceSim fitness; no synthetic fitness is used by the training workflow.
- Generations record fitness spread, lineage, changed parameter counts, hashes, simulation counts, neural decisions, and applied safe-corridor offsets.
- The best checkpoint reloads through the validated inference loader and reproduces held-out results exactly.
- Held-out comparisons use identical cases for planner, clone, and evolved policy.
- The evolved candidate must show statistically supported improvement against both baselines and no statistically supported safety regression across collisions, contacts, barriers, off-road, stopped, near-edge, and spin metrics.
- Unseen-environment and unseen-scenario performance must hold up.
- If the candidate does not pass, retain the deterministic planner and assess whether simpler planner tuning is more effective.

### Stage 8 — Learn traffic intent, not planner imitation
See `NPC_NEURAL_TRAINING_STAGE_8.md`. A separate research track predicts nearby traffic's future lateral intent from current and recent motion signals. Generate labels from observed future actor trajectories in deterministic headless scenarios. Split by seed and scenario to prevent leakage. Evaluate by horizon and scenario, especially abrupt lane changes, side-by-side traffic, and player feints. Keep this track separate from tactical driving-policy evolution until each is independently evaluated.

### Stage 9 — Offline decision-value and robustness evaluation
Compare candidates against the production planner on larger untouched seed sets, all five environments, difficulty levels, and controlled traffic scenarios. Report paired distributions and confidence intervals. Compare against a simpler planner-parameter sweep. Cup-only findings do not establish Endless behavior; add separate Endless coverage before considering cross-mode use.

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
