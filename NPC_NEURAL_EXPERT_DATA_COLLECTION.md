# NPC Expert-Data Collection (Stage 4)

**Status:** Implementation candidate; research-only.

## Purpose
Collect reproducible observation/action pairs from the existing production NPC planner. This creates supervised imitation-learning data; it does not alter gameplay and does not claim that a neural policy will outperform its expert.

## Data source
The collector wraps each racing NPC's existing `NpcPlanner.plan` call in the production Cup `RaceSim`. It records the observation immediately before the decision and the planner's result as the separate expert action. The original planner result is returned unchanged to the live simulation. No alternate driving logic is used.

## Scenario families
- `baseline`: ordinary seeded Cup traffic and opponents.
- `player-feint`: deterministic left/center/right player steering sequence.
- `traffic-lane-change`: one civilian traffic vehicle is assigned a controlled lane transition.
- `dense-traffic`: traffic is repositioned into a deterministic, denser set of road-relative lanes and distances.

Every episode is also parameterized by seed, difficulty, and one of the five configured environments. Research episodes deterministically rotate the six personality labels across the four NPC slots while preserving each NPC's seeded reaction, risk, and vehicle attributes; this prevents a small seed set from accidentally omitting a personality. This is controlled training/evaluation input, not a substitute for required live player testing.

## Record structure
Each JSONL record contains:
- Dataset v3, observation v1, and action v2 schema versions.
- Episode metadata: seed, difficulty, environment, scenario family, simulation time, and decision ordinal.
- The v1 observation feature arrays.
- The separate expert maneuver and preferred corridor-center label, with a diagnostic flag for bounded fallback targets.

No entity IDs, names, vehicle models, or cosmetic properties enter the model observation. Episode metadata is used for reproducibility and grouped train/validation/test splitting.

## Usage
`node training/npc-headless/collect-expert.js --seeds=101,202 --seconds=30 --difficulties=NORMAL --environments=0,1,2,3,4 --scenarios=baseline,player-feint,traffic-lane-change,dense-traffic --output=artifacts/npc-expert-data.jsonl`

The collector streams JSONL to disk and prints a compact summary with sample count, maneuver balance, personality coverage, and the frequency of expert targets that needed legal-range clamping. Do not commit generated datasets to the source repository. Store them as workflow artifacts or other controlled research outputs.

The dedicated `.github/workflows/npc-expert-data.yml` workflow runs a multi-seed, all-environment baseline on the research branch and can also be started manually from GitHub Actions. It uses a standard CPU runner; no GPU or user-written Python is required. Standard GitHub-hosted runners are free for public repositories. The initial model is intentionally small enough to train and evaluate on CPU before considering any accelerator.

## Data quality gates before training
- All records must use one compatible observation/action schema version.
- Repeated same-seed episodes must produce byte-equivalent records.
- All feature values must be finite and within documented normalization expectations.
- Each scenario family, environment, difficulty, and personality must have adequate coverage.
- Report maneuver class balance, personality coverage, corridor target distribution, and target-clamp rate; avoid allowing the dominant class to hide poor minority-class behavior. Investigate a high clamp rate before training.
- Split by episode seed and scenario family, never by randomly splitting adjacent frames.
- Keep a held-out test set untouched until model selection is complete.

## Limitations
- This first collector uses Cup RaceSim and its current configured traffic/racer population. Endless-specific traffic lifecycle is not represented.
- Controlled player feints are scripted inputs used to diversify observations; they do not replace user testing.
- The existing planner supplies the expert labels. Imitation learning approximates this planner; it cannot be assumed to exceed it.
- Scenario-level collision rates and full-run paired evaluation remain separate validation stages.
- Bump & Jump remains excluded.

## Acceptance
- [ ] Deterministic collection test passes for every scenario family.
- [ ] Collector output schema, metadata, and action labels are validated.
- [ ] Full source, game regression, and browser CI pass.
- [ ] A small baseline collection has measured sample count and class balance before scaling dataset generation.
