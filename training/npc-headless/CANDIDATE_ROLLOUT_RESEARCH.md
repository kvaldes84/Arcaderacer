# NPC candidate rollout research — Stage 9B

## Question

Does the deterministic NPC planner repeatedly rank a weaker lateral target above another target that already passes its hard-safety filter?

This stage tests that question before any neural model is considered.

## Method

1. The production `NpcPlanner` generates its normal candidate set and applies its existing collision/TTC safety checks.
2. Opt-in diagnostics record only the candidate evaluation data, relevant ego `Physics` state, and time-indexed obstacle forecasts.
3. The headless collector selects decision points with at least two planner-safe candidates.
4. Each safe candidate is evaluated independently using the production `Physics` class at the configured fixed timestep. Steering uses the same target-offset/reaction-gain relationship as `NpcDriver`.
5. Longitudinal speed is held constant and obstacle forecasts are frozen. This isolates the lateral target choice and keeps the experiment deterministic.
6. Candidate outcomes are kept as separate metrics: forecast contacts, barrier impacts, off-road time, minimum clearance, steering effort, settling error, and the planner's existing strategic cost. A candidate is reported as safety-dominating only if it is no worse on forecast contacts, barrier impacts, and off-road time, and strictly better on at least one safety measure (including minimum clearance). The alternative's increase in the planner's existing strategic cost is reported separately. This deliberately exposes the safety-versus-positioning trade-off instead of hiding it in an arbitrary weighted sum.

The evaluator never considers a candidate rejected by the planner. It reports traffic and racing-NPC collision/clearance outcomes separately; overall safety dominance requires no regression in either actor group. The collector evaluates 0.5-second, 1.0-second, and full-horizon counterfactuals to test whether more reliable near-term predictions expose a stronger signal. It does not feed its result back into gameplay.

## Known limitations

This is not a full independent `RaceSim` rollout. Other vehicles do not react to the candidate ego trajectory. The obstacle forecasts themselves are predictions made by the planner, not observed future truth. The model therefore cannot establish that a candidate is truly safer in interactive traffic.

The original expanded pilot contains 120 short three-second episodes: two seeds, five environment indices, four existing scenario families, and all three difficulties. Because aggregate counts were identical across environment indices, follow-up horizon-sensitivity runs use environment index 0 rather than repeating the same diagnostic trajectories. It produced 17,930 expert decisions; 16,975 had at least two planner-safe candidates. Of those, 13,475 (79.4%) had at least one alternative with better frozen-forecast safety metrics. However, the least-cost such alternative had a median clearance gain of only 0.057 m and a median increase of 1.126 in the planner's strategic cost; 21.2% of these alternatives increased planner cost by more than 10. The selected planner candidate had no predicted contact, barrier impact, or off-road time in 94.9% of records. All 130 selected-candidate contact records came from dense-traffic scenarios; 530 of 755 off-road records also came from dense traffic, with most of the remainder in traffic-lane-change scenarios. The pilot produced identical aggregate counts across environment indices, so those indices are not treated as independent environmental evidence. These short episodes and correlated decision records are diagnostic only; no neural model should be trained from them.

## Acceptance gates

- Full repository tests and the focused rollout regression test pass.
- The opt-in collector produces reproducible candidate records; default collection remains unchanged and does not invoke rollout evaluation.
- Held-out RaceSim episodes are used to compare predicted contacts/clearances with actual short-horizon outcomes.
- Safety-dominance rates and strategic-cost deltas are summarized per episode/seed and stratified by environment and scenario, not treated as independent per-frame observations.
- Any future ranker must be compared with the planner and deterministic rollout baseline on untouched seeds, with separate safety non-regression gates. A statistically ambiguous result is a no-go.

## Decision policy

If the deterministic rollout does not expose a repeatable, practically meaningful ranking gap, stop this neural candidate-ranking path. If it does, first determine whether the rollout can be used directly at runtime. A learned ranker is justified only if the deterministic rollout is too costly or too approximate and the learned model can reproduce its useful ranking without weakening the planner's safety filter.

## Stage 9C — observed forecast validation

The collector can optionally sample a planner forecast and compare it with the continuing production RaceSim episode at later sample frames. It records absolute lateral and world-longitudinal prediction errors separately for traffic and racing NPCs, by forecast horizon interval, plus missing actors, traffic respawns, and sample-time offsets. Respawned traffic is excluded from ordinary prediction-error statistics rather than counted as a large forecast miss. The comparison accounts for RaceSim's update order: traffic is advanced before racing-NPC planning, while racing NPCs move afterward, so racer forecasts are sampled one fixed step ahead of traffic forecasts. Sampling is opt-in through `--forecast-validation-output`; `--forecast-validation-every` controls the decision sampling interval. No candidate is forced and the live planner continues to control the NPC normally.

This validates the quality of the planner's obstacle forecasts under actual actor responses. It does not validate alternative candidate outcomes, because the NPC follows its ordinary replanning policy and other actors respond normally. A safety-dominance opportunity is actionable only if forecast errors are small enough in the relevant scenarios and separate controlled RaceSim experiments confirm the candidate's effect.

### Stage 9C pilot findings

The first actor-separated validation run produced 761 complete forecast records across 24 episodes (two seeds, three difficulties, four scenario families; environment index 0), each comparing up to the planner's 2.8-second forecast horizon. No actors were missing. Traffic respawns were identified separately: 586 actor-respawn events caused 2,276 forecast samples to be excluded from ordinary error metrics.

Across the 761 records, the median per-record mean absolute traffic error was 0.35 m laterally and 0.53 m longitudinally. For racing-NPC obstacles, the corresponding medians were 0.97 m laterally and 9.01 m longitudinally. Racing-NPC prediction error is therefore materially worse than traffic prediction error, particularly for longitudinal position.

This is not a pass for candidate ranking. The Stage 9B median clearance gain (0.057 m) is smaller than the observed median traffic lateral forecast error (0.35 m), and racer forecasts are substantially less reliable. The current frozen-forecast ranking signal is therefore below the measured forecast uncertainty. Do not train a neural ranker from these results. Improve or bound forecast uncertainty and validate dense-traffic cases before considering a controlled candidate-selection experiment.

## Stage 9D — paired RaceSim intervention

A restricted research-only intervention now applies the least-cost candidate that safety-dominates the planner choice on both traffic and racing-NPC forecast metrics, but only when its 1.0-second planner-cost increase is at most 20 units. The intervention changes only the selected lateral target for that decision; it does not bypass the planner's safe-candidate filter or change speed/braking/pass decisions.

The paired harness runs baseline and treatment episodes from identical seeds, difficulty, environment, and scenario settings. The pilot focuses on traffic-lane-change and dense-traffic scenarios, where Stage 9B found most forecast safety issues. It compares actual NPC traffic contacts and collision events, barrier impacts, off-road seconds, average speed, and distance. This is a headless NPC-policy experiment, not a substitute for required player gameplay testing.

A positive result requires repeatable paired reductions in actual contacts/barrier/off-road outcomes without material speed or distance loss, across both seeds and difficulty settings. Predicted rollout metrics alone are not sufficient. The experiment remains research-only and does not alter the production planner.

### Stage 9D initial paired result and tighter gate

The first paired pilot ran 12 baseline/treatment pairs (two seeds, three difficulties, traffic-lane-change and dense-traffic scenarios) with the broad 20-unit safety-dominance override. It applied 1,878 overrides. Actual NPC traffic contacts and collision events showed no net reduction; barrier impacts were zero in both arms. Off-road time fell by only 0.37 seconds total across the 12 pairs, while the treatment produced some substantial speed/distance regressions in individual pairs. This does not validate the broad override policy.

The follow-up gate is narrower: override only when the candidate reduces predicted contact count, or reduces predicted off-road time by at least 0.05 seconds over the 1-second rollout, while remaining no worse on both actor groups and staying within the 20-unit planner-cost limit. This excludes tiny clearance-only changes. A second paired RaceSim run will determine whether that targeted signal produces actual benefit.

The stricter 12-pair pilot applied only 48 overrides, all in dense-traffic scenarios; traffic-lane-change episodes produced none. Actual traffic contact/collision deltas across the six dense-traffic pairs were +1, +1, -2, 0, +1, and -2 (net -1). Off-road time changed by +0.233, -0.083, -0.183, -0.200, and -0.150 seconds (net -0.383 s); barrier impacts remained zero. Speed effects were inconsistent, including both substantial gains and losses. This remains insufficient evidence of a repeatable improvement. The next validation expands to six seeds while retaining the same narrow override rule.

The expanded follow-up matrix uses six seeds (77, 91, 101, 202, 303, 404), all three difficulties, environment index 0, and the two targeted scenario families (traffic-lane-change and dense-traffic), with eight simulated seconds per paired episode.

## Stage 9E — isolated single-decision counterfactuals

The repeated-policy A/B experiment can create cascading differences across many NPC decisions. Stage 9E isolates one decision per paired episode: a baseline run records eligible planner decisions, selects the strongest predicted contact/off-road reduction under the same 20-unit cost cap, then a second run with the identical seed and scenario applies exactly that one target-offset override. Both runs capture per-step outcome metrics, and the comparison uses the one-second window after the selected decision. A pre-decision metric parity check verifies that the paired runs had not diverged before the intervention.

This is the more direct test of whether a candidate selected by the frozen-forecast evaluator produces an actual local benefit. It compares actual traffic contacts/collisions, player contacts, barrier impacts, off-road time, average speed, and distance. A candidate is not considered validated unless the intervention is applied at the matching decision and the pre-decision parity check passes.

### Stage 9E single-decision pilot findings

Across the six-seed matrix, 17 of 36 episodes contained an eligible single-decision intervention; 16 were dense-traffic cases and one was traffic-lane-change. All 17 interventions were applied at the matching decision, all pre-decision parity checks passed, and all 17 one-second outcome windows were complete.

Fifteen interventions were selected for predicted contact reduction, but only one produced an actual reduction in NPC traffic contacts/collision events in the following one-second RaceSim window; the other fourteen showed no change. The two interventions selected for predicted off-road reduction both reduced actual off-road time (by 0.0833 s and 0.1500 s). Player contacts and barrier impacts did not change in this single-decision sample.

Interpretation: frozen-forecast contact predictions are mostly false positives in the actual one-second RaceSim window. Off-road prediction has a more promising directional signal, but two cases are not enough to validate it. Stage 9F therefore isolates off-road-only candidate selection for a larger paired sample; contact-risk neural training remains blocked.

### Stage 9F initial off-road-only pilot

The six-seed off-road-only single-decision pilot found 15 eligible interventions, all in dense-traffic episodes. All 15 were applied with pre-decision parity. In 9 cases the baseline actually went off-road during the one-second outcome window (0.0833–0.2167 s); all 9 treatment windows reduced off-road time to zero. The other 6 baseline windows had zero off-road time and remained at zero. No targeted episode introduced new off-road time. Traffic contacts/collisions and barrier impacts did not increase; player-contact events fell by one. Mean NPC speed and distance did not regress in aggregate.

The rollout overestimated the size of the off-road reduction (mean predicted 0.602 s versus mean observed 0.089 s), but its direction was correct whenever the baseline had an actual off-road event. This is a promising deterministic off-road-correction signal, not enough data for neural training. Expand the seed sample before deciding whether to build a dedicated learned value model or retain a deterministic correction.

The independent confirmation cohort uses six additional seeds (505, 606, 707, 808, 909, 1001) with the same difficulty, environment, scenario, and outcome-window matrix; it is kept separate from the initial six-seed result.

Across both independent six-seed cohorts, the offroad-only single-decision test produced 23 eligible interventions. Eleven baseline windows contained actual off-road time, and all eleven treatment windows reduced it to zero; the other twelve baseline windows had no off-road time and remained at zero. No intervention increased off-road time. The combined observed reduction was 1.6332 seconds across the 23 one-second windows. The rollout predicted 12.2333 seconds of reduction, so it substantially overestimated magnitude while correctly identifying all observed off-road events. This supports further deterministic off-road validation, not neural training.

## Stage 9G — repeated off-road-only policy validation

The next paired experiment applies the offroad-only selector at every eligible NPC decision, rather than once per episode, using the independent second seed cohort and dense-traffic scenario. It tests whether the local off-road benefit persists when multiple NPCs repeatedly use the correction and interact with each other. The same hard-safety dominance requirement and 20-unit planner-cost cap remain in force.

### Stage 9G initial repeated-policy result

The offroad-only repeated policy without a cooldown applied 108 overrides across 18 paired dense-traffic episodes. Actual traffic contacts and collision events increased by 2, off-road time increased by 0.05 seconds, average speed fell by 20.93 m/s in aggregate, and total NPC distance fell by 668.97 m. Most overrides clustered in two episodes and caused substantial pace regressions. This shows that repeatedly applying a locally beneficial lateral correction can destabilize the wider multi-NPC behavior.

The follow-up reduces intervention strength in two ways: choose the lowest-strategic-cost qualifying offroad candidate, and impose a two-second per-NPC cooldown between overrides. This is still research-only; the repeated-policy result does not justify production activation.

### Stage 9G repeated offroad policy results

The correctly wired offroad-only repeated policy without a cooldown applied 108 overrides across 18 paired dense-traffic episodes. Actual traffic contacts/collision events increased by 2, off-road time increased by 0.05 seconds, average speed fell by 20.93 m/s in aggregate, and total NPC distance fell by 668.97 m.

A second version chose the lowest-cost qualifying offroad candidate and added a two-second per-NPC cooldown. It reduced interventions to 11, but actual traffic contacts/collision events increased by 4, off-road time increased by 0.50 seconds, average speed fell by 3.76 m/s in aggregate, and distance fell by 121.82 m. Neither repeated policy is acceptable; the local single-decision benefit does not transfer to repeated use.

## Stage 9H — current-edge gating analysis

The next analysis records the NPC's current lateral position relative to its usable road half-width and the planner's predicted off-road time for each single-decision target. It tests whether the successful one-shot corrections can be distinguished from false-positive opportunities by current edge proximity and absolute predicted risk. No repeated override policy will be advanced unless a selective gate avoids the observed interaction regressions.

### Stage 9H edge-risk analysis

Across the 23 exploratory single-decision targets, current lateral ratio alone did not separate actual off-road events reliably. The planner's absolute predicted off-road time was more informative: a threshold of 0.633 seconds or greater identified 10 of 11 actual off-road windows, with one false positive and one missed event (91% precision and 91% recall in this small exploratory sample). This threshold was selected from the exploratory data and is not considered validated.

## Stage 9I — held-out absolute-risk gate

The held-out validation uses six new seeds (1111, 1212, 1313, 1414, 1515, 1616). Both single-decision and repeated-policy comparisons require the planner's predicted one-second off-road time to be at least 0.63 s, a candidate reduction of at least 0.05 s, no regression in either actor group, and planner-cost increase no greater than 20. The repeated policy also retains the two-second per-NPC cooldown and least-cost candidate selection. This test determines whether the apparent off-road signal generalizes and whether a repeated correction can avoid the earlier interaction regressions.

### Stage 9I held-out result and research decision

The six-seed held-out cohort produced zero qualifying single-decision targets under the 0.63-second absolute predicted-risk threshold. The repeated-policy comparison therefore applied zero overrides and produced no outcome change. The threshold that looked selective in the exploratory 12-seed sample did not transfer to unseen seeds; it was overfit to the small exploratory sample.

Combined with the repeated offroad policies that regressed actual contacts, off-road time, speed, or distance, and the poor actual accuracy of frozen-forecast contact predictions, this fails the evidence gate for a learned candidate ranker. Do not train or activate a neural candidate model from this data. Keep the deterministic planner as the production NPC controller. Treat this research line as paused until a materially different, independently validated source of local action-value evidence is available.
