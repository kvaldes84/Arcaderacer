# NPC Deterministic Planner Parameter Baseline

**Status:** Research-only comparator; no production planner settings are changed.

## Purpose

Determine whether a small deterministic parameter sweep can match or outperform clone-seeded neuroevolution at much lower complexity. This is a required baseline before investing further in a learned policy.

## Scope

The sweep changes only the configuration of racing NPC planners inside the renderer-free Cup `RaceSim` harness. Civilian traffic planner configuration, production defaults, player behavior, physics, road generation, collision handling, and game modes are unchanged.

Three existing planner parameters are tested:
- `racingLinePenalty`: 0.85×, 1.0×, 1.15× the current value.
- `minTtc`: 0.85×, 1.0×, 1.15× the current value.
- `passLookahead`: 0.85×, 1.0×, 1.15× the current value.

This yields 27 deterministic configurations, including the unchanged baseline. Each configuration uses identical tuning cases: eight tuning seeds, all five environments, all four controlled scenario families, NORMAL difficulty, and 20 simulated seconds. The expected search budget is 4,320 tuning simulations (27 × 8 × 5 × 4).

The configuration with the highest mean tuning fitness is selected. The selected configuration is then compared with the unchanged planner on eight separate validation seeds, again covering all five environments and four scenario families (160 paired validation cases per controller). Validation seeds are never used to select the configuration.

## Measurements

The sweep uses the same fitness v2 definition as neuroevolution:
- Mean distance per initially spawned NPC and active-NPC ratio.
- Traffic collisions, traffic-vehicle contacts, barrier impacts, off-road rate, braking, stopped rate, near-edge rate, and spin rate.

The report preserves fitness spread, component means, per-case validation deltas, and paired percentile bootstrap intervals grouped by seed. The safety comparison includes collisions, contacts, barrier impacts, off-road, stopped, near-edge, and spin rates.

This is a bounded three-parameter search, not a global optimization of the planner. It does not tune personality parameters, NPC profiles, physics, or traffic behavior. If the selected configuration performs well, it must be independently repeated on another untouched seed set before any production proposal.

## Interpretation

- A tuning-set win is not acceptance evidence; it is used only to select one configuration.
- A validation fitness interval with a lower 95% bound above zero indicates supported improvement on the measured validation seed clusters.
- Safety non-inferiority requires every listed safety metric's upper 95% bound to be no greater than zero.
- With eight seed clusters, bootstrap intervals may be coarse and the result may be inconclusive. More independent seeds are preferable to relaxing safety criteria.
- Any planner-sweep result must be compared directly with the clone and evolved policy on a common untouched test set before selecting an approach.

## Release boundary

No production planner configuration is changed. Do not merge this research into `main` or deploy any NPC behavior change without completing the research program and receiving the user's explicit permission.