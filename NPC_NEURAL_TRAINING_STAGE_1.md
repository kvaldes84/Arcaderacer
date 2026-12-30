# NPC Neural-Policy Research: Headless Baseline (Stage 1)

**Status:** isolated research infrastructure; no production gameplay behavior changed.

## Purpose

Establish a repeatable, renderer-free evaluation entry point before creating training observations, expert labels, or a learned policy. The adapter runs the existing production Cup simulation in Node and reuses RaceSim, Physics, NpcDriver, NpcPlanner, production traffic/contact code, and the deterministic RoadPatternEngine. It does not implement substitute physics or an alternative NPC.

## Boundary

- Research code lives under training/npc-headless/; checks live under tests/.
- No renderer, DOM, audio, browser input, menu, or application-shell dependency is imported by the adapter.
- No model, ONNX dependency, runtime inference, production feature flag, or gameplay integration is introduced.
- No Cup, Endless, or Bump & Jump production behavior is changed.
- Bump & Jump is intentionally outside this first Cup-based harness.
- This is an evaluation adapter, not yet a general-purpose RL environment.

## Current coverage

Each seeded run constructs production RaceSim with a seeded RoadPatternEngine supplying road-center X samples. The production fixed-step loop advances traffic, NPC drivers, vehicle physics, and collision handling without creating a renderer or browser APIs.

The adapter observes, but does not modify, NPC control outputs. It records brake-command sample rate, off-road sample rate, barrier impacts, NPC-to-traffic collision events, traffic-to-traffic contact events, aggregate NPC distance and speed, and a full deterministic simulation snapshot.

Run the deterministic test: `npm run test:npc-headless`.

Run a multi-seed baseline: `npm run benchmark:npc-headless`.

Or choose the run duration and seeds: `node training/npc-headless/benchmark.js --seconds=60 --seeds=11,22,33,44,55`.

Benchmark output is JSON. Compare candidate policies using identical seeds, durations, difficulty, and scenario definitions. Do not compare different seed sets as paired experiments.

## Important limitations

1. Cup simulation is reusable, but is not the entire game simulation. This adapter represents current production Cup RaceSim traffic/racer interactions. It does not yet reproduce Endless-specific traffic lifecycle or all world/route-session orchestration.
2. Default seeded traffic does not guarantee targeted abrupt lane changes, dense side-by-side packs, or controlled player-feint cases. Add explicit deterministic scenario fixtures before training.
3. NPC traffic collisions are counted from production trafficCollision events; traffic-to-traffic contacts are reported separately. Barrier impacts are counted from production physics serials. RaceSim intentionally does not physically resolve NPC-to-NPC racer contacts, so the metrics do not claim to cover that category.
4. The harness does not yet export observation/action datasets. Observation schema, expert demonstrations, rewards, and policy training are subsequent milestones.
5. No training-speed claim is made. Benchmark the actual CI/Colab environment before choosing training batch sizes or parallelism.

## Stage 1 acceptance criteria

- [x] Headless Node entry point uses production simulation and physics.
- [x] Road curvature is supplied by the deterministic production road-pattern engine.
- [x] No renderer, DOM, browser, audio, or application-shell dependency is imported by the adapter.
- [x] Metrics are collected without changing NPC decisions.
- [x] Repeated same-seed test asserts identical metrics and simulation snapshots.
- [ ] Execute the new test and full project test suite in CI before merging.
- [ ] Add targeted controlled traffic scenario fixtures before training or making policy-quality claims.

## Next stage

Add seeded fixtures for abrupt traffic lane changes, multiple NPCs side-by-side with traffic closing from ahead/behind, player lateral feints, passing corridors opening/closing, and curved-road/speed-differential variants. Each fixture must define its initial state, controlled events, expected safety properties, and measurable outcomes. Freeze the observation schema and begin expert-data collection only after those fixtures are repeatable.
