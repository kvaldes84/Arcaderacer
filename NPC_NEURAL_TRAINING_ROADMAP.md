# NPC Neural-Policy Research Roadmap

**Status:** Stage 2 fixture implementation complete; CI validation pending. Research-only; production NPC behavior remains unchanged.

## Objective
Determine whether a compact learned tactical policy can improve opponent anticipation and lane-choice consistency while preserving the deterministic production safety layer. No neural model is assumed to be better until paired measurements establish an improvement.

## Stage gates

### Stage 1 — Headless baseline
**Status: complete.** The Node adapter reuses the production Cup RaceSim, Physics, NPC drivers/planner, traffic and collision handling, with deterministic RoadPatternEngine road samples. It records baseline metrics without changing decisions. Known limitation: it does not reproduce Endless-specific lifecycle orchestration.

### Stage 2 — Controlled scenario fixtures
**Status: fixture implementation complete; CI validation pending.**
- [x] Deterministic planner-level fixtures for abrupt traffic lane changes.
- [x] Side-by-side opponent and closing traffic.
- [x] Player lateral feints.
- [x] Passing corridor opening and full blockage.
- [x] Curved-road line bounds and speed-differential passing intent.
- [ ] Execute and tune all fixtures in CI; resolve any failing expectations.
- [ ] Add full RaceSim scenario injection only where decision-level fixtures reveal gaps that cannot be tested at planner level.
- [ ] Record baseline results and fixture limitations.

These fixtures exercise the production NpcPlanner with explicit snapshots. They are not full physics simulations and cannot establish collision-rate or gameplay-quality improvements by themselves.

### Stage 3 — Observation and action contract
Freeze a compact, versioned observation schema only after Stage 2 passes. Include normalized relative position/speed, predicted traffic motion, available corridor geometry, road curvature, rival positions/intent, and the current planner's safety assessment. Define a small tactical action set (e.g. candidate corridor preference / pass intent), not direct steering or throttle.

### Stage 4 — Expert-data collection
Collect deterministic state/action pairs from the existing production planner across scenario families, seeds, difficulty profiles, bends, traffic density, and vehicle dimensions. Validate coverage, class balance, and leakage. Split by scenario/seed families, not random adjacent frames.

### Stage 5 — Offline training experiments
Start with a small imitation-learning model in a reproducible, no-cost environment. Pin dependencies and seeds; record training configuration, dataset version, validation metrics, model size, and inference cost. Compare against a simple non-neural baseline as well as the production planner. No online self-play or reward-driven RL until supervised evaluation is trustworthy.

### Stage 6 — Paired evaluation and robustness
Evaluate baseline and candidate on identical held-out scenario seeds and full headless RaceSim runs. Measure collision rates, barrier impacts, off-road rate, unnecessary braking, progress/speed, pass success, and decision stability. Test unseen scenario combinations and failure cases. Require meaningful improvements without safety regressions.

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
