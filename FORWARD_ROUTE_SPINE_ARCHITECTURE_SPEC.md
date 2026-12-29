# Forward-Generated Procedural Road Spine — Architecture Specification

**Status:** Architecture baseline approved for implementation planning; no gameplay code changed by this specification.  
**Authority:** This document supersedes the geography-first / A* route-network architecture described in earlier Procedural World Framework documents on this branch.  
**Target modes:** Elimination Cup and Endless.  
**Explicit exclusion:** Bump & Jump remains on its existing dedicated road, mountain-path, hazard and gameplay systems.  
**Working branch:** `architecture/procedural-world-framework`

---

## 1. Executive decision

Arcade Racer will use a **deterministic, forward-generated road spine** for Cup and Endless. The existing `RoadPatternEngine` remains the one and only authority for road topology and pattern composition. It will be evolved into a production-capable route generator rather than replaced by a geographic route planner or a second spline generator.

The route is generated from a seed, mode configuration and environment experience profile. It is sampled as a continuous centerline parameterized by route station `s`. Road geometry, terrain, scenery, traffic, vehicles, camera and effects consume the same route-frame contract.

The architecture is:

```text
World/session configuration
(mode, seed, environment schedule, experience profile)
                    |
                    v
       RoadPatternEngine + data-driven grammar
                    |
                    v
          Continuous road spine P(s)
                    |
                    v
       Shared RoadFrameTable / sampler
                    |
          +---------+----------+
          |         |          |
          v         v          v
      Road mesh  Terrain    Roadside / world fields
          |         |          |
          +---------+----------+
                    |
                    v
       Gameplay placement and bounded streaming
```

The road spine is a forward route, not a map network. The game remains a continuously generated arcade racer. There are no fixed courses, forks, player-selected branches, geographic A* route planning, or required loop closure.

### Non-negotiable architecture rules

1. `RoadPatternEngine` is the single route-topology authority.
2. No parallel spline-based or geographic route generator may compete with it.
3. Interpolation may smooth or sample generated geometry; it may not decide route topology.
4. All route-attached systems use one shared spatial frame and road-surface contract.
5. Generation is deterministic and domain-separated.
6. Endless retains bounded active memory and advances continuously.
7. Cup and Endless share the route foundation but own separate session configuration and lifecycle.
8. Bump & Jump gameplay and road generation remain isolated from this feature.
9. Existing physics, scoring, Cup elimination, traffic rules and mode UX are preserved unless a narrowly necessary integration adjustment is separately justified.
10. No gameplay implementation begins until the source-to-target migration contracts and test baseline are established.

---

## 2. Verified repository baseline

The following findings are from the current `architecture/procedural-world-framework` source at the time this document was written.

### 2.1 Existing road-pattern engine

- `src/road/RoadPatternEngine.js` already composes reusable curve and grade profiles, chooses patterns using environment weights, tracks recent pattern history, integrates heading/elevation, and exposes position/heading/grade/curvature samples.
- The engine uses `ROAD_PATTERN_STEP = 4` metres and typed arrays for generated samples.
- It supports fixed-environment generation and a distance-based `environmentAt` callback with transition blending.
- Pattern selection currently avoids recent duplicate IDs and some repeated families, and applies heading/elevation envelope checks.
- `src/road/RoadPatternCatalog.js` contains the existing base road catalog and environment weight profiles.
- `src/road/RoadExperienceCatalog.js` adds phased experience profiles, including a forest mountain-pass profile.
- `src/road/RoadPatternPath.js` stores one module-global active path. `Game.beginHeat()` and `Game.startEndless()` replace that global path.

### 2.2 Existing route and frame integration

- `RoadPatternEngine.samplePosition(s)` currently returns `x`, `y`, and `z = s`; the road is therefore a forward corridor with lateral curvature and elevation, not a route through a geographic map.
- `src/world/RoadFrameSampler.js` and `src/world/RoadFrameTable.js` already provide useful renderer-independent 3D frame sampling and rotation-minimizing frame-table construction.
- `src/world/RoadFrameTransform.js` centralizes road-relative object transforms for consumers that use it.
- `src/track.js` samples the active pattern path for Cup/Endless road position and geometry, while retaining separate legacy/Bump & Jump paths.
- Track road geometry is recycled in a bounded ring, but the road-pattern engine's generated sample arrays and sequence history are not bounded by that ring.

### 2.3 Existing mode ownership

- `Game.beginHeat()` derives a heat seed from the Cup seed and heat number, activates a fixed-environment road pattern, then initializes the existing RaceSim and heat lifecycle.
- Cup currently selects three distinct environments before Cup creation; that selection is not yet owned by the Cup seed.
- `Game.startEndless()` activates one road-pattern engine with the existing three-mile environment cycle and 640 m transition blend.
- Endless distance, scoring, timer, markers and traffic remain mode-progress systems; they must not be confused with a world map coordinate or reset by a route-generation boundary.
- Bump & Jump has dedicated `BumpJumpRoadSystem`, `BumpJumpMountainPath`, road zones, road pieces, hazards, enemies, debris and jump camera systems. Its current road-frame compatibility path is explicitly separate.

### 2.4 Important limitations to resolve

1. **Unbounded generator history:** the pattern engine expands typed arrays as distance grows and retains every pattern sequence entry. The road mesh ring being bounded does not bound generator memory.
2. **Global route ownership:** `RoadPatternPath.js` exposes one mutable module-global active path. This creates cross-session and cross-mode coupling and complicates isolated tests.
3. **Sequential RNG coupling:** the engine uses a single mutable RNG stream. Adding a random draw to one pattern decision can perturb all later pattern choices and variations.
4. **Incomplete composition contract:** current selection has useful repetition guards, but no comprehensive data-driven entry/exit compatibility grammar or explicit pacing budget.
5. **Spatial authority is partial:** the route provider, road-frame sampler/table, track geometry, terrain, scenery, camera and gameplay consumers do not yet all operate through one explicit session-owned route context.
6. **Station integration:** the current centerline integration advances primarily in world Z while sampling heading and grade. The production spine must define route station as distance along the generated centerline and integrate all three world axes consistently.
7. **Environment coupling:** environment weights are sampled by route distance. The new contract must make environment experience schedules explicit session data and avoid hidden reliance on global active state.
8. **Terrain is primarily road-relative:** existing forest terrain and coastline geometry are tied to the current road resolver. The new system needs deterministic broad fields sampled relative to road station and lateral offset, not a persistent geographic map.

These are architectural limitations, not evidence that the current road generator is unusable. The generator is the correct foundation to retain.

---

## 3. Route-spine contract

### 3.1 Canonical station and position

The route provider exposes a monotonically increasing station `s`, measured in metres along the road centerline.

For every station, the provider can sample:

- Centerline position `P(s) = (x,y,z)`.
- Unit forward tangent `T(s)`.
- Lateral direction `N(s)`.
- Road up direction `U(s)`.
- Heading and grade.
- Horizontal, vertical and spatial curvature.
- Banking angle, where authored by a pattern profile.
- Active pattern identity and environment experience identity for diagnostics/tests.

Station is not world Z. The legacy implementation currently uses `z=s`; that is a compatibility detail to migrate away from, not a permanent coordinate rule.

The route provider must be the only authority for the centerline. Consumers must not independently reconstruct road position from trigonometric formulas or their own curvature integration.

### 3.2 Arc-length integration

The evolved engine integrates the centerline using route station as distance along the road, not simply as forward-Z displacement.

At each sample interval, the generated heading and grade determine the forward tangent and the next centerline point. Integration must preserve the intended station distance within a documented numerical tolerance. The integration step remains a tunable quality/performance parameter; the existing 4 m value is a starting point, not an immutable requirement.

The implementation may use midpoint integration or another stable method after comparison against actual renderer cost and curvature error. It must not add a separate spline route authority.

### 3.3 Continuity

Pattern definitions must describe smooth entry and exit behavior. At minimum:

- Position is continuous.
- Tangent/heading is continuous.
- Grade and elevation are continuous.
- Curvature changes are bounded and visually readable.
- Banking enters and exits without abrupt roll.
- Road cross-section and width remain compatible with existing physics/collision dimensions.

Pattern transitions must be evaluated after sampling the final route, not only by checking the authored control points.

### 3.4 Pattern composition and pacing

The engine chooses patterns through a data-driven grammar with:

- Pattern identity and family.
- Length range.
- Curve profile and directionality.
- Grade/elevation profile.
- Optional bank profile.
- Intensity and visibility classification.
- Environment eligibility and weighting.
- Entry/exit compatibility tags.
- Minimum recovery distance and sequence cooldowns.
- Safety limits and validation metadata.

The composer must consider the recent sequence, current heading/grade/elevation state, pattern compatibility, upcoming environment schedule and experience pacing.

A valid road sequence should alternate challenge and recovery. It should not produce long runs of maximum-intensity turns, repeated identical profiles, blind crests immediately followed by severe direction changes, or combinations that remove fair passing opportunities.

No fixed numerical difficulty caps are invented in this document. Existing limits are audited against actual handling and camera behavior; final values are recorded only after measured route and gameplay validation.

---

## 4. Road-pattern catalog

The existing catalog is retained as the initial authored inventory. It is not a mandate to use every pattern at equal frequency.

### 4.1 Core patterns

| Family | Existing patterns / intended variations |
|---|---|
| Straight | Straight, recovery straight, long open straight |
| Sweepers | Gentle sweeper, double sweeper, long-radius directional sweeper |
| Turns | Medium turn, sharp turn, tightening turn, opening turn |
| Direction changes | S-bend, rolling S-bend, chicane |
| Elevation | Uphill, downhill, hill crest, valley dip, rolling hills |
| Combined | Climbing curve, descending curve, cresting turn |

### 4.2 Mountain / highland extensions

The current catalog also includes mountain ascent/descent, steep and very-steep variants, climbing/descending sweepers, ridge traverse, mountain crest and mountain valley patterns.

These remain available for evaluation and refinement. Extreme variants are not automatically enabled simply because they exist in source. Each must pass route feasibility, camera visibility, arcade handling and actual gameplay tests before receiving meaningful environment weight.

### 4.3 Future pattern extension

New patterns are data definitions, not new route engines. A future pattern must provide its geometry profile and compatibility metadata and pass the same validator. New pattern families must not require mode-specific copies of the generator.

Hairpins, switchbacks, intersections, forks, loops, corkscrews, jumps, gaps and major width changes are not part of this implementation baseline. Any later addition requires a separate design justification and explicit approval where it materially changes driving mechanics.

---

## 5. Five environment experience identities

Environment identity is expressed through road rhythm, pattern weighting, elevation cadence, scenery fields and transitions. The environments do not become separate road generators.

| Environment | Road experience | Dominant pattern tendencies | Restraints |
|---|---|---|---|
| Coast | Open, flowing, fast and readable; long sightlines and relaxed recovery sections | Straights, gentle/double sweepers, rolling hills, occasional medium turns | Keep sharp direction changes rare; preserve the feeling of an open coastal drive |
| Desert | Expansive, rhythmic and slightly more exposed; long runs punctuated by broad bends and landform-driven elevation | Long straights, sweepers, medium turns, rolling hills, selected climbing/descending curves | Avoid arbitrary tight sequences; use broad terrain forms and clear approach visibility |
| Forest | More enclosed and technical, with a deliberate mountain-pass arc where the profile calls for it | S-bends, medium turns, chicanes in moderation, climbs, descents, crests, ridge and valley patterns | Manage sight distance, avoid consecutive blind/high-intensity sections, include recovery zones |
| City | Structured, confident and rhythmic; controlled changes of direction with urban scenery cadence | Straights, medium turns, sweepers, selected chicanes and short elevation changes | No intersections, junctions or implied player-choice forks; keep lane readability and passing space |
| Snow | Broad mountain-flow identity with visible elevation changes and controlled corner sequences | Sweepers, medium turns, rolling hills, climbs/descents, crests and selected S-bends | Avoid excessive steep grades or abrupt crest-to-turn combinations; preserve visibility against snow/sky contrast |

### Environment transition behavior

- Cup assigns one of its three distinct selected environments to each heat. The environment's road profile is fixed for that heat, while the heat's pattern sequence is deterministic and reproducible.
- Endless retains the existing distance-based environment rotation and gradual profile blending unless later gameplay evidence justifies a carefully scoped pacing adjustment.
- The transition schedule is explicit input to the route session. The route generator must not own mode lifecycle or mutate mode state.
- Transition boundaries must not reset route station, generator state, road frame, traffic progress or Endless scoring.

---

## 6. Determinism and generation domains

### 6.1 Session seed ownership

Each route session receives an immutable configuration:

- Mode identifier.
- Session seed.
- Generator/schema version.
- Environment schedule/profile.
- Pattern catalog version.
- Quality/detail profile where generation must differ by platform.

Cup derives a stable event seed and per-heat route seeds. The three distinct environment selections must be derived from the Cup event seed rather than an unrelated random call. Restarting the same heat reproduces its route sequence.

Endless receives one run seed. Restarting a run with the same seed reproduces its road pattern and deterministic environmental composition.

### 6.2 Domain separation

Use independent deterministic random domains for:

- Route pattern selection.
- Pattern parameter variation.
- Terrain fields.
- Scenery placement.
- Landmark placement.
- Traffic scheduling.
- Optional encounter variation.

A scenery change must not reshuffle the road. A new traffic variation must not change terrain. Adding a random draw to one domain must not perturb another.

Within the route domain, deterministic chunk generation must preserve continuity by carrying the exact generator boundary state (position, heading, grade/elevation, bank, compatibility history and route RNG state) from the preceding chunk.

### 6.3 Chunk determinism

Chunks are generated forward from the session's route generator. A chunk is identified by session seed, generator version and chunk index.

The active session retains only the generator's current boundary state and the bounded set of chunks needed by the active/near-future road, terrain and camera windows. Old geometry and sample buffers are recycled or released. The route can be deterministically reconstructed by replaying from the session seed and chunk index when required; gameplay does not need to retain the entire generated history.

Do not claim arbitrary chunk generation is independent of preceding route state: continuity requires the predecessor boundary state. If a future implementation introduces sparse checkpoints, their replay and compatibility contract must be deterministic and versioned.

---

## 7. Shared spatial authority

### 7.1 Pipeline

`RoadPatternEngine` emits route-spine samples. A session-owned route provider exposes those samples. `RoadFrameTable` / `RoadFrameSampler` derive the stable 3D frame from the same provider. All route-attached geometry and objects use that frame.

The frame table may be built for the active route window and refreshed as streaming advances. Overlap samples between successive windows must match exactly within tolerance so frame transport does not restart or twist at chunk boundaries.

### 7.2 Road-attached placement

A road-relative world point is computed from:

`P(s,d,h) = P(s) + N(s) * d + U(s) * h`

where:

- `s` is route station.
- `d` is lateral offset from the centerline.
- `h` is vertical offset from the road surface.

Road mesh cross-sections, shoulders, markings, barriers, roadside furniture, player, NPCs, traffic, pickups, effects and camera must use this contract or a documented adapter that resolves through it.

### 7.3 Banking and cross-section

- Use stable rotation-minimizing frame transport.
- Banking is an authored/derived road-frame property, not a second geometry transform independently computed by each consumer.
- The existing road width and collision dimensions remain unchanged for this feature.
- Road surface height and slope are shared by road geometry, terrain contact and road-relative object placement.
- Geometry construction must use valid indexed BufferGeometry, correct normals and stable UVs.

### 7.4 Terrain and environment fields

Terrain and scenery are generated from deterministic road-relative fields using:

- `s`: station along the road.
- `d`: lateral distance from road centerline.
- Environment identity/profile and domain seed.

This is not a narrow strip of flat ground. Fields must support broad landforms, multi-scale elevation, shoulders, embankments, cuttings, ridges, valleys and distant horizon composition on both sides of the road.

The road remains the composition anchor; terrain should not independently invent a conflicting road or route. Field samplers must be deterministic and continuous across chunk boundaries. The five existing environment identities remain visually distinct through terrain shape, scenery families, landmarks, atmosphere and road rhythm.

---

## 8. Streaming, memory and ownership

### 8.1 Bounded runtime memory

The route session must not retain all samples and pattern records for the full Endless distance.

- Keep a bounded active/near-future sample window.
- Recycle road and terrain chunk buffers where practical.
- Dispose geometry/material resources when ownership ends.
- Bound pattern history to the amount required for composition.
- Keep compact generator boundary state, not an ever-growing history array.
- Avoid retaining obsolete frame tables or chunk references.
- Add a long-duration test that proves memory and object counts stabilize after warm-up.

### 8.2 Explicit ownership

Replace the global active-path singleton with an explicit route-session/provider owned by the active game session. Track and other consumers receive the active provider through a clear dependency boundary.

Cup and Endless sessions must not leak state into each other. A new session must dispose or release the previous route resources. Bump & Jump must not activate, clear or accidentally sample the Cup/Endless route provider.

A temporary compatibility adapter may preserve existing `roadX` / `roadY` call sites during migration, but it must resolve through the session provider for Cup/Endless and preserve the dedicated Bump & Jump path.

---

## 9. Repository module disposition

| Existing module | Decision | Responsibility / migration |
|---|---|---|
| `src/road/RoadPatternEngine.js` | **Retain and evolve** | Sole route-topology generator; arc-length integration, deterministic session state, bounded generation, compatibility-aware composition |
| `src/road/RoadPatternCatalog.js` | **Retain and extend** | Data-only pattern definitions, environment weights, safety/compatibility metadata |
| `src/road/RoadExperienceCatalog.js` | **Retain and refine** | Environment-specific phased experience profiles and transition pacing |
| `src/road/RoadPatternPath.js` | **Replace global ownership** | Become a compatibility facade or be retired after explicit session provider integration |
| `src/world/RoadFrameSampler.js` | **Retain and promote** | Shared frame sampling over the route provider |
| `src/world/RoadFrameTable.js` | **Retain and integrate** | Stable frame table for the active route window; overlap continuity and validation |
| `src/world/RoadFrameTransform.js` | **Retain and standardize** | Shared transforms for route-attached objects |
| `src/world/RoadCrossSectionProfile.js` | **Retain and integrate** | One data-driven road cross-section/surface contract shared by road mesh, vehicle placement and road-relative consumers; do not create a parallel width/surface model |
| `src/world/ChaseCameraFraming.js` | **Retain where compatible** | Keep its validated player-relative chase-camera framing math while adapting the source frame to the route session |
| `src/world/LegacyRoadFrameSampler.js` | **Retain for B&J compatibility** | Do not force B&J onto new route-frame behavior as part of this feature |
| `src/world/WorldPlan.js` | **Do not use as route topology authority** | Audit existing consumers; retire from Cup/Endless road generation if no longer needed |
| `src/world/WorldSeed.js` | **Retain and reuse** | Use its versioned seed normalization, namespace derivation and RNG helpers for independent route/terrain/scenery/traffic domains; do not add a competing seed hash |
| `src/world/WorldFieldSampler.js` | **Do not reuse as-is** | It currently requires a generated geographic world descriptor and X/Z map bounds. Its deterministic noise ideas may be extracted into a generic road-relative field utility, but do not import the geographic field contract |
| `src/world/ProceduralWorldGenerator.js`, `WorldGeographyGraph.js`, `WorldCoordinates.js`, `WorldDescriptorValidator.js`, `WorldSchema.js` | **Retain as existing infrastructure/reference; no route dependency** | Do not expand persistent map topology or region graph planning for this feature. Reuse only a small utility with a clear road-spine fit; do not delete these modules without a separate consumer/dependency audit |
| Geographic region/transition catalogs and map-planner documents | **Historical/reference only for this feature** | Do not build A*, region graphs, persistent geographic map footprints or route networks for Cup/Endless |
| `src/track.js` | **Retain and adapt** | Own road mesh/recycling/render construction; sample one explicit route provider; preserve B&J geometry path |
| `src/game.js` | **Adapt session lifecycle only** | Own route-session creation/disposal and deterministic Cup/Endless configuration; preserve gameplay rules |
| `src/camera.js` | **Adapt consumer** | Use shared route frame; preserve chase-camera composition and smoothing |
| `src/traffic.js` and NPC rendering | **Adapt consumers** | Keep AI/simulation lane and distance logic; use route frame for world placement |
| `src/EnvironmentScenery.js` | **Adapt environment presentation** | Sample deterministic `(s,d)` fields and place scenery against the shared road frame |
| `src/ForestTerrain.js` and other terrain helpers | **Evolve into field samplers** | Support broad deterministic terrain fields while sharing road-edge and road-surface definitions |
| Bump & Jump road/hazard/enemy/jump modules | **Preserve unchanged** | No new road-pattern integration or gameplay changes |

The table is a target disposition, not authorization to delete modules. Any retirement requires a consumer audit and tests proving no remaining dependency.

---

## 10. Mode integration boundaries

### Elimination Cup

- Preserve three heats, five racers, marker elimination, heat results, cumulative points, tie-breaks, rankings and existing race pacing.
- Keep one selected environment per heat and three distinct environments per Cup.
- Derive selection and route sequence from the Cup event seed.
- Restarting a heat with the same event seed reproduces the same road sequence.
- Do not introduce geographic connectors, map traversal or unscored transfer legs.

### Endless

- Preserve continuous procedural generation, distance-based scoring, timer and existing environment rotation.
- The route spine continues forward indefinitely; there is no loop seam or lap concept.
- Environment profile blending remains smooth and does not reset generator state.
- Memory remains bounded through forward chunk streaming and recycling.
- Long-run pattern variety must remain sufficient without retaining all historical patterns.

### Bump & Jump

- No change to road pattern generation, specialized road pieces, hazards, enemy placement, debris, jump behavior, scoring or collision.
- Do not replace its dedicated road provider with the new Cup/Endless route spine.
- Shared utility changes are allowed only when proven behavior-preserving with B&J regression tests; prefer a compatibility boundary over modifying B&J internals.

---

## 11. Validation and QA contract

### 11.1 Generator and grammar tests

- Same seed/configuration/version produces the same sampled route and pattern sequence.
- Different seeds provide meaningful variation without invalid geometry.
- Every pattern's entry/exit and sampled curvature/grade remain within its declared constraints.
- Compatibility rules prevent prohibited sequences.
- Environment weights and experience phases influence pattern composition as intended.
- Cup environment selection is deterministic and contains three distinct environments.
- Endless environment transitions do not reset route state.
- New content in scenery/traffic domains does not perturb route output.

### 11.2 Geometry and frame tests

- Position, tangent, heading, grade, curvature and banking continuity.
- Arc-length integration error.
- Road-frame orthogonality and stability.
- Frame-table overlap continuity when the active window advances.
- Road surface and cross-section alignment.
- Tight turns, sweepers, S-bends, elevation changes and bank transitions.
- No NaN/Infinity, abrupt reversals, invalid normals or unintended self-intersections within the active forward corridor.
- Terrain and scenery remain aligned across chunk boundaries.

### 11.3 Runtime and regression tests

- Bounded route samples, pattern history and chunk pools in a long Endless run.
- Deterministic regeneration after chunk recycling.
- No resource leaks when switching Cup, Endless, title/menu and Bump & Jump.
- Cup and Endless smoke tests.
- Bump & Jump regression tests, including its specialized road pieces and collision behavior.
- Existing full `npm test` suite and browser smoke test.
- Desktop and mobile browser performance measurement; the existing structural FPS budget test is not a substitute for measured device performance.

### 11.4 Actual playable acceptance

Automated tests and AI-generated gameplay simulations are not substitutes for actual game testing.

At the designated preview gate, the prompter will test:

- Road variety and rhythm.
- Readability and anticipation.
- Environment-specific road identity.
- Road, terrain, scenery and horizon continuity.
- Vehicle and NPC alignment through curves and elevation.
- Cup deterministic heat restart.
- Endless long-session continuity.
- Bump & Jump unchanged behavior.

Do not claim live visual acceptance until the actual preview has been tested.

---

## 12. Staged implementation plan

1. **Architecture contract and baseline:** finish exact source consumer mapping, establish test baseline and define route-session/provider APIs. No gameplay change.
2. **Route-spine evolution:** evolve `RoadPatternEngine` for arc-length integration, compatibility-aware composition, deterministic checkpoints and bounded active samples. Preserve the old provider behind a migration adapter.
3. **Shared frame integration:** make the route provider feed `RoadFrameSampler` / `RoadFrameTable`; validate transforms and overlap continuity.
4. **Road geometry and streaming:** migrate road mesh/recycling and shared road-surface sampling without changing B&J.
5. **Terrain and environment fields:** implement deterministic road-relative `(s,d)` fields and five environment identities, with chunk-safe composition.
6. **Cup and Endless integration:** explicit session ownership, deterministic Cup seeds, unchanged Cup/Endless gameplay lifecycle and environment schedule.
7. **Holistic QA and preview:** run complete automated/browser checks, measure performance, then provide the actual playable preview for user testing.
8. **Release readiness:** fix defects, rerun all checks, update the project record and prepare production deployment.
9. **Production release:** merge and deploy through the existing GitHub Pages workflow after all acceptance gates pass; verify the production build. No Cloudflare API, Worker or D1 work is permitted or needed.

Work in meaningful batches. Do not request routine approval for implementation choices already covered here. Pause at the actual live-play acceptance gate and if a material scope/risk change is discovered.

---

## 13. Explicitly rejected directions

The following previous proposals are no longer the target architecture for this feature:

- Geographic A* route-network planning as the playable route authority.
- Persistent world-map topology and macro-region graph traversal.
- A closed-loop Endless world route.
- Geographic connectors or transfer legs between Cup heats.
- A second spline route generator competing with `RoadPatternEngine`.
- Replacing the existing procedural road with fixed tracks or authored courses.

The previous geographic route-planner branch and documents may be retained as historical reference. They are not to be merged into the active route provider. Reuse an isolated idea only if it directly supports the forward-generated road-spine architecture and does not reintroduce competing route topology.

---

## 14. Architecture acceptance gate

The architecture stage passes when:

- Every relevant current source consumer is mapped to the route provider/frame contract.
- The route-session API and ownership model are explicit.
- Deterministic chunk boundary state and replay semantics are defined.
- Memory ownership and bounds are explicit.
- Pattern grammar and environment profiles are data-driven.
- Cup, Endless and Bump & Jump boundaries are explicit.
- Test coverage and live-preview acceptance criteria are mapped to repository tests/workflows.
- All previous geography-first instructions are clearly marked as superseded.
- No gameplay code has been changed prematurely.

**Current implementation status (2026-12-29):** the bounded route-session foundation and initial Cup/Endless lifecycle integration are implemented on `architecture/forward-road-spine`. Automated source validation, full Node regression and Playwright browser smoke have passed on implementation commits. A deterministic road-relative terrain-field sampler is attached to sessions and now drives bounded per-segment terrain meshes for Cup/Endless; Bump & Jump retains its separate legacy ForestTerrain path. Hands-on visual/handling acceptance remains pending. Hands-on preview acceptance, sustained Endless gameplay evaluation and production deployment remain pending.
