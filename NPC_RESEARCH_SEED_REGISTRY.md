# NPC Research Seed Registry

This registry is the source of truth for simulation-seed allocation across ArcadeRacer NPC research. A seed used for training, tuning, validation, exploratory comparison, or final evaluation must never later be described as an untouched holdout.

## Recorded experiment allocations

| Seed allocation | Purpose | Evidence / workflow | Status |
|---|---|---|---|
| `101,202,303,404,505,606,707,808` | Expert-data collection; subsets also used for Stage 6 parity, shadow, and paired checks | `npc-expert-data.yml`, Stage 6 shadow workflow | Consumed; never use as final holdout |
| `2101,2202,2303,2404,2505,2606,2707,2808,2909,3010,3111,3212` | Stage 7 traffic-intent dataset collection | `npc-traffic-intent-stage7.yml` | Consumed; never use as final holdout |
| `5001,5002,5003,5004` | Clone-seeded neuroevolution training | Runs 52909156331 and 52947038302 | Consumed |
| `6001–6008` | Clone-seeded neuroevolution validation | Runs 52909156331 and 52947038302 | Consumed |
| `6101–6108` | Deterministic planner parameter tuning | Run 52946363640 | Consumed |
| `6201–6208` | Deterministic planner parameter validation | Run 52946363640 | Consumed |
| `6301–6330` | Stale common-controller comparison | Run 52947517665 | Retired from holdout use; artifact mismatch invalidated conclusions but simulations exposed seeds |
| `7001–7004` | Independent neuroevolution repeat training | Run 52963006151 | Consumed; candidate rejected |
| `7101–7110` | Independent neuroevolution repeat validation | Run 52963006151 | Consumed; candidate rejected |
| `8001–8004` | Gated trajectory residual v2 early-stopping validation | Run 52987753013 | Consumed; candidate rejected |
| `8005–8008` | Gated trajectory residual v2 movement-gate calibration | Run 52987753013 | Consumed; candidate rejected |
| `8009–8016` | Gated trajectory residual v2 final test | Run 52987753013 | Consumed; candidate rejected |
| `8201–8204` | Planner-anchored residual evolution training | Runs 52992113555 and 53040514870 | Consumed; second run is a same-seed risk-objective diagnostic, not independent evidence |
| `8301–8310` | Planner-anchored residual evolution held-out validation | Run 52992113555 | Consumed; first planner-anchored candidate failed acceptance |
| `8401–8404` | Risk-aware progressive planner-anchored evolution training | Run pending | Reserved for next run; consume on launch |
| `8501–8510` | Risk-aware progressive planner-anchored evolution validation | Run pending | Reserved for next run; consume on launch |

## Reserved allocation

| Seed allocation | Purpose | Status |
|---|---|---|
| `6401–6430` | Proposed common-controller holdout, 30 independent seed clusters | Reserved; do not use until a complete frozen common-comparison manifest is committed |

## Evolution RNG allocations

| RNG seed | Experiment | Status |
|---|---|---|
| `864209` | Corrected clone-seeded neuroevolution | Consumed |
| `864210` | Independent clone-seeded neuroevolution repeat | Consumed |
| `864302` | Gated trajectory residual v2 | Consumed |
| `864303` | First planner-anchored residual evolution | Run 52992113555 | Consumed; candidate failed acceptance |
| `864304` | Risk-aware progressive planner-anchored evolution | New workflow run on `research/npc-planner-anchored-evolution` | Reserved; consume on launch |

## Rules

1. Allocate disjoint simulation-seed sets for training, tuning, validation, exploratory comparison, and final holdout.
2. Record exact seed values, purpose, workflow/run ID, and status before launching an experiment.
3. Once a seed is used in any controller comparison, it is no longer eligible as an untouched holdout, even if the compared artifact or workflow is later judged invalid.
4. Final holdout seeds are read-only: do not tune, select, train, or adjust the experiment from their results.
5. If a seed set is exposed or contaminated, retire it and reserve a fresh set. Never silently relabel it.
6. Evolution RNG seeds are recorded separately from simulation seeds.
7. Audit NPC research workflow configurations and artifacts before describing any seed set as untouched. This registry records the known NPC research allocations; it does not claim that unrelated repository workflows could never have used the same integers.

## Current evidence boundary

The deterministic production planner remains the reference baseline. Previous clone-seeded neuroevolution and trajectory-residual candidates failed their held-out acceptance gates. The planner-anchored residual experiment is research-only and has no production approval.

No registry entry authorizes production planner changes, neural NPC activation, merging to `main`, or deployment.
