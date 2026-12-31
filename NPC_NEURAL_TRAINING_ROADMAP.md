# NPC Neural-Policy Research Roadmap

**Status:** Stage 2 complete. Research-only; production NPC behavior remains unchanged.

## Objective
Determine whether a compact learned tactical policy can improve opponent anticipation and lane-choice consistency while preserving the deterministic production safety layer. No neural model is assumed to be better until paired measurements establish an improvement.

## Stage gates

### Stage 1 — Headless baseline
**Status: complete.** The Node adapter reuses the production Cup RaceSim, Physics, NPC drivers/planner, traffic and collision handling, with deterministic RoadPatternEngine road samples. It records baseline metrics without changing decisions. Known limitation: it does not reproduce Endless-specific lifecycle orchestration.

### Stage 2 — Controlled scenario fixtures
**Status: complete.**
- [x] Deterministic planner-level fixtures for abrupt traffic lane changes.
- [x] Side-by-side opponent and closing traffic.
- [x] Player lateral feints.
- [x] Passing corridor opening and full blockage.
- [x] Curved-road line bounds and speed-differential passing intent.
- [x] Execute all five fixtures in CI; tune incorrect expectations and confirm deterministic outcomes.
- [ ] Add full RaceSim scenario injection only where decision-level fixtures reveal gaps that cannot be tested at planner level.
- [x] Record fixture scope and limitations; planner-level outcomes are not full-physics collision metrics.

These fixtures exercise the production NpcPlanner with explicit snapshots. They are not full physics simulations and cannot establish collision-rate or gameplay-quality improvements by themselves.

### Stage 3 — Observation and action contract
**Status: complete.** A versioned fixed-order numeric observation schema and separate tactical action label are implemented and tested. Inputs include normalized ego state, personality, road-relative geometry, nearby traffic/racers, relative motion, and existing pass commitments. Outputs are maneuver class plus a preferred legal corridor center; they are not steering, throttle, or brake commands. No planner labels leak into observation inputs. See `NPC_NEURAL_OBSERVATION_ACTION_CONTRACT.md`.

### Stage 4 — Expert-data collection
**Status: baseline collection complete; data-quality expansion in progress.** A deterministic collector wraps production Cup `NpcPlanner.plan` calls and records versioned observations with separate expert labels. Dataset v3 produced 68,244 decisions across 100 episodes, five seeds, all five environments, and four scenario families. All six personalities are represented. The first audit found a 1.55% bounded-target label rate overall and 4.34% in dense traffic; those cases are tagged for handling during training. Dataset v4 now contains 323,786 decisions across 480 episodes, eight seeds, all three difficulties, five environments, and four scenario families. The raw planner target is preserved separately for diagnostics. A seed-grouped split assigns four seeds to training and two each to validation and test; all six personalities and all maneuver classes are represented in every split. The streaming validator is being added to enforce these conditions before the dataset is accepted. Next: pass final CI and inspect validator output, then freeze the training dataset. Split by episode seed and scenario family, never random adjacent frames.

### Stage 5 — Offline training experiments
**Status: complete.** The selected single-thread v1 CPU model achieved 76.29% held-out maneuver accuracy, 0.708 macro-F1, and 0.187 corridor-target MAE versus 0.542 for a constant-mean baseline. Defend recall remained weak at 33.04%, falling to 12.69% in player-feint scenarios. A temporal-feature v2 trial modestly improved defend recall but reduced overall accuracy, worsened corridor MAE, and produced different checkpoint hashes across repeat runs using the same dataset. V2 was rejected. V1 is retained for corridor-preference evaluation only; the maneuver-classification head will not control gameplay. See `NPC_NEURAL_TRAINING_STAGE_5.md` for the full results and reproducibility details.

### Stage 6 — Paired evaluation and robustness
**Status: in progress; no candidate benefit established.** Portable JavaScript inference matches PyTorch golden outputs, and shadow-mode metrics plus determinism snapshots are now asserted equal to the normal headless baseline. Initial four- and ten-seed paired runs were mixed and highly variable; confidence intervals crossed zero, so they do not establish an improvement. The next run uses twelve seeds excluded from the training, validation, and test dataset. The model remains restricted to selecting among already-safe planner candidates; the deterministic planner owns all maneuver decisions and safety checks. See `NPC_NEURAL_TRAINING_STAGE_6.md` for the measured results and acceptance criteria.

### Stage 7 — Browser feasibility and shadow mode
Only after offline gains, benchmark an appropriate browser runtime and model format on supported devices. Run the candidate in non-authoritative shadow mode first; production decisions remain deterministic. Check frame-time, memory, compatibility, and fallback behavior.

### Stage 8 — Optional gated integration
Integration is a separate product-risk gate. Keep deterministic collision prediction, emergency braking, and legal road bounds authoritative. Add a kill switch and immediate deterministic fallback. Protect Cup/Endless behavior with explicit tests; Bump & Jump remains excluded unless separately approved.

## Non-negotiable safeguards
- No production gameplay or deployment changes during research stages.
- No model controls raw steering, throttle, or collision resolution.
- No claims of improvement from training loss alone.
- Paired comparisons use identical scenario definitions, seeds, duration, and difficulty.
- A failed model is a valid result; retain the current deterministic AI.
- User live testing is required before any player-facing integration.
