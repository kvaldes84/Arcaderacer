# NPC Research Seed Registry

This registry is the source of truth for simulation-seed allocation across ArcadeRacer NPC research. A seed used for training, tuning, validation, exploratory comparison, or final evaluation must never later be described as an untouched holdout.

## Recorded experiment allocations

| Seed allocation | Purpose | Evidence / workflow | Status |
|---|---|---|---|
| `101,202,303,404,505,606,707,808` | Expert-data collection; subsets also used for Stage 6 parity, shadow, and paired checks | `npc-expert-data.yml`, Stage 6 shadow workflow | Consumed; never use as final holdout |
| `2101,2202,2303,2404,2505,2606,2707,2808,2909,3010,3111,3212` | Stage 7 traffic-intent dataset collection | `npc-traffic-intent-stage7.yml` | Consumed; never use as final holdout |
| `5001,5002,5003,5004` | Clone-seeded neuroevolution training; some early runs used subsets | Neuroevolution runs including 52909156331 and 52947038302 | Consumed; never use as final holdout |
| `6001,6002,6003,6004,6005,6006,6007,6008` | Clone-seeded neuroevolution validation | Neuroevolution runs including 52909156331 and 52947038302 | Consumed; never use as final holdout |
| `6101,6102,6103,6104,6105,6106,6107,6108` | Deterministic planner parameter tuning | Planner sweep run 52946363640 | Consumed; never use as final holdout |
| `6201,6202,6203,6204,6205,6206,6207,6208` | Deterministic planner validation | Planner sweep run 52946363640 | Consumed; never use as final holdout |
| `6301–6330` | Initial common-controller comparison | Comparison run 52947517665 | **Retired from holdout use.** The run completed all comparison simulations, but used stale controller artifacts; its results are invalid. Seed exposure still disqualifies this set from a future untouched holdout. |
| `7001,7002,7003,7004` | Independent neuroevolution repeat training | Neuroevolution run `52963006151`; independent evolution RNG 864210 | Consumed; repeat failed acceptance gate |
| `7101,7102,7103,7104,7105,7106,7107,7108,7109,7110` | Independent neuroevolution repeat validation | Neuroevolution run `52963006151`; independent evolution RNG 864210 | Consumed; repeat failed acceptance gate |

## Reserved allocation

| Seed allocation | Purpose | Status |
|---|---|---|
| `6401–6430` | Proposed final common-controller holdout, 30 independent seed clusters | **Reserved; no overlap found** in the audited NPC expert-data, Stage 6, Stage 7, neuroevolution, and planner workflow configurations/artifacts. Do not run until the frozen experiment manifest is committed. |

## Rules

1. Allocate disjoint simulation-seed sets for training, tuning, validation, exploratory comparison, and final holdout.
2. Record exact seed values, purpose, workflow/run ID, and status before launching an experiment.
3. Once a seed is used in any controller comparison, it is no longer eligible as an untouched holdout, even if the compared artifact or workflow is later judged invalid.
4. Final holdout seeds are read-only: do not tune, select, train, or adjust the experiment from their results.
5. If a seed set is exposed or contaminated, retire it and reserve a fresh set. Never silently relabel it.
6. Evolution RNG seeds (for example, `864209`) are recorded separately from simulation seeds.
7. Before releasing a reserved holdout, audit all prior workflow configurations and result artifacts for overlap, then freeze controller/checkpoint hashes, planner parameters, simulation version, scenarios, fitness definition, and acceptance rules. The current audit covered the recorded NPC research workflows and available successful neuroevolution artifacts; it found no use of `6401–6430`. This is a documented audit of the NPC research history reviewed here, not a claim that unrelated repository workflows could never have used those integers.

## Current evidence boundary

The corrected planner sweep (run `52946363640`) selected `racingLinePenalty=0.22`, `minTtc=0.8`, `passLookahead=49.3` on tuning data, but its validation comparison did not pass the fitness-improvement or safety non-inferiority gates. The default planner remains the reference; the selected override is not approved.

The corrected neuroevolution run `52947038302` and independent repeat `52963006151` both completed, but neither passed the fitness-improvement or safety non-inferiority gates against both the planner and clone. The repeat used training seeds `7001–7004`, validation seeds `7101–7110`, and evolution RNG `864210`; its evolved mean fitness was `-107.308138` versus `-90.851689` for the default planner and `-107.554641` for the clone. The paired 95% fitness interval was `[-51.817020, 11.131261]` versus the planner and `[-3.211894, 3.846026]` versus the clone. Its safe-corridor application rate was `4.3197%`. The checkpoint is rejected. Both neuroevolution runs therefore fail to support production integration.

All entries in this registry are research-only. Nothing here authorizes production planner changes, neural NPC activation, merging to `main`, or deployment.
