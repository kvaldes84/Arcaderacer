# Forward Route Spine — Session API and Test Contracts

**Status:** Historical pre-integration API proposal. The runtime implementation now exists; this document is not the current source-of-truth contract.  
**Current authority:** `src/world/RoadRouteSession.js`, `src/road/RoadPatternEngine.js`, `FORWARD_ROUTE_SPINE_CONSUMER_MAP.md`, and `ENVIRONMENT_TRANSITIONS_LOG.md`.

> **Current runtime summary (2026-12-29):** Cup creates one fixed-environment route session per heat. Endless uses a deterministic repeating six-segment cycle — City, Coast, Desert, Forest uphill, Snow, Forest downhill — with three-mile segments; a run may start at any segment. Geographic transition half-width is 1,207 m. The active frame window is 600 m behind and `3,600 m + CONFIG.ROAD.FOG_FAR` ahead (4,650 m at the current 1,050 m draw horizon), with 64 m frame overlap; generator samples are spaced at 4 m and retained in a bounded buffer. Scenery pools begin at the draw horizon and remain within the generated frame window. The route-based Coast water plane is fixed for each Coast journey and derived from the lowest road elevation across that segment and its transition corridor; it does not follow individual road samples. Bump & Jump's legacy Coast path derives clearance from the ocean-facing road edge and grade. Bump & Jump remains outside this route system.
>
> The proposal below contains superseded fields and provisional values, including version fields that are not part of the current runtime config and an earlier 1,800 m ahead window. Treat it as design history only; do not implement from it without reconciling against the current source and approved architecture.

## 1. Design intent

The route session is the explicit owner of one Cup heat or one Endless run's generated road state. It composes the existing `RoadPatternEngine` with shared road-frame sampling and a bounded active route window.

Do not add a generic world manager, map graph, second spline engine or global route registry. The session is a focused owner for route generation, frame sampling and streaming lifetime.

## 2. Configuration contract

A session is created with a validated immutable configuration:

```js
{
  mode: 'CUP' | 'ENDLESS',
  seed: 0,                         // unsigned 32-bit integer
  generatorVersion: 'road-spine-v1',
  patternCatalogVersion: 'road-patterns-v1',
  environmentSchedule: [
    {
      startStation: 0,
      endStation: Infinity,        // fixed heat profile, or finite/cyclic schedule rules
      environmentId: 'coast',
      experienceProfileId: null,
      blendInMeters: 0,
      blendOutMeters: 0
    }
  ],
  sampleStepMeters: 4,             // provisional; validate against measured geometry error
  chunkLengthMeters: 120,          // initial alignment with existing Track segment length; profile before locking
  activeBehindMeters: 600,         // provisional active window, not a final device budget
  activeAheadMeters: 1800          // provisional; reconcile with camera/fog and measured runtime needs
}
```

The example values are starting integration values, not final performance budgets. The configuration validator must reject invalid seeds, unknown environment/profile IDs, overlapping or unordered schedule entries, invalid transition widths and nonpositive sample/chunk/window dimensions.

For Endless, the existing three-mile environment span and 640 m blend remain the initial compatibility schedule. For Cup, each heat uses one fixed environment profile. Both schedules are explicit inputs rather than hidden callbacks into global mode state.

## 3. Public session contract

The target public surface is:

```js
const session = new RoadRouteSession(config);

// Ensure the route and frame data needed by all current consumers exists.
session.ensureRange(startStation, endStation);

// Sample the authoritative centerline.
session.samplePosition(station, out);

// Sample the shared transported 3D frame.
session.sampleFrame(station, out);

// Sample a road-relative point or road surface.
session.sampleRoadPoint(station, lateralOffset, verticalOffset, out);
session.sampleRoadSurface(station, lateralOffset, out);

// Read local generation metadata without exposing the entire history.
session.getPatternAt(station, out);
session.getEnvironmentAt(station);

// Advance the retained route window and recycle data behind the player.
session.advanceWindow(playerStation);

// Release owned buffers and references at mode/session end.
session.dispose();
```

### Method semantics

| Method | Required behavior |
|---|---|
| `ensureRange(start,end)` | Validate finite ordered stations; generate forward through `end`; retain enough route/frame data to serve the requested active interval. The session may expand the active interval only within configured limits. |
| `samplePosition(s,out)` | Return finite world `x,y,z` and authored bank metadata from the one centerline provider. No consumer-specific integration. |
| `sampleFrame(s,out)` | Return center, tangent, lateral, up, heading, grade, curvature and bank using the active transported frame window. |
| `sampleRoadPoint(s,d,h,out)` | Apply the frame contract `P + N*d + U*h`. |
| `sampleRoadSurface(s,d,out)` | Apply the shared cross-section profile and return position plus surface orientation/slope data needed by vehicle and geometry consumers. |
| `getPatternAt(s,out)` | Return the active pattern ID/family, pattern-local progress and relevant environment/profile IDs. Must not expose a growing sequence array. |
| `getEnvironmentAt(s)` | Return the canonical numeric environment index at station `s`, preserving the existing route-provider interface. |
| `advanceWindow(playerStation)` | Maintain the configured behind/ahead range, advance generation and release obsolete samples/chunks/frame data. Generator boundary state is retained. |
| `dispose()` | Idempotently release owned buffers and references. Sampling after disposal must fail clearly. |

No public method returns the full generated route or an unbounded pattern history. Test-only sequence inspection must be bounded by a requested station interval.

## 4. Internal responsibilities

### 4.1 RoadPatternEngine

Keep the engine responsible for:

- Pattern selection and pattern profile evaluation.
- Curvature/grade/bank state integration.
- Deterministic route-domain random state.
- Current pattern and bounded compatibility history.
- Emitting continuous centerline samples in route-station order.
- Capturing/restoring a compact generator boundary checkpoint.

The engine must not own Track meshes, Three.js objects, terrain, environment scenery or mode lifecycle.

### 4.2 RoadRouteSession

The session owns:

- Immutable mode/seed/version/environment configuration.
- One RoadPatternEngine instance.
- The active route sample/chunk window.
- The active RoadFrameSampler and rolling RoadFrameTable window.
- The shared road cross-section profile reference/version.
- Generator checkpoint state at the current forward frontier.
- Disposal and debug/test metadata.

### 4.3 Rolling frame window

The current `buildRoadFrameTable()` API builds from station zero to a finite end station. It cannot be used unchanged as an ever-growing Endless table.

Implementation must extend the frame-table construction path to support a finite `startStation` plus an initial transported frame state. A new window must inherit the prior window's final tangent/lateral/up/bank state and include a deliberate overlap interval. The overlap must produce matching centerline/frame samples before the old window is released. The table builder samples before/after each station to estimate tangents, so the retained provider window must include tangent-step padding on both ends; the overlap must be wider than the tangent sampling support. The initial frame is seeded once from a stable world-up basis, then every later window inherits the prior window's terminal transported frame.

Do not rebuild each window from an unrelated world-up basis: that can introduce frame twist or a visible roll discontinuity. Do not build one complete table for the entire Endless run.

### 4.4 Bounded route samples

Use fixed-size route chunks or an equivalent bounded ring. The session retains the active behind/ahead window and the current generator frontier. The generator's compact state survives recycling; old sample arrays and pattern history do not.

A request older than the retained window is not silently approximated. Runtime consumers must request the active window; deterministic historical inspection/replay creates a fresh session and replays from its seed.

### 4.5 Deterministic checkpoints

A checkpoint contains the minimum state required to continue generation exactly:

- Next route station / sample index.
- Centerline position.
- Heading, grade/elevation and bank state.
- Current pattern identity, direction, length and progress.
- Bounded recent pattern/family compatibility history.
- Route-domain RNG state.
- Generator/catalog version.

Checkpoint restore must reject incompatible generator or catalog versions. The session does not persist checkpoints to local storage as part of this feature.

## 5. Game integration contract

### Game ownership

`Game` owns at most one active Cup/Endless `RoadRouteSession` at a time.

- Cup heat start creates a new session using a deterministic heat seed and fixed environment schedule.
- Restarting the same heat recreates the same session and sequence.
- Next heat disposes the previous session before creating the next.
- Endless start creates one run session using the existing environment schedule.
- Endless reset recreates the run session from its original run seed.
- Return to title and mode switch dispose the current session.
- Bump & Jump start does not create, clear or sample the Cup/Endless session.

### Consumer injection

Track and route-dependent presentation consumers receive the session/provider through explicit setters or constructor dependencies. Prefer one provider reference passed down from Game over imports of a module-global active path.

A transitional compatibility facade may expose existing `roadX`/`roadY` helpers, but those helpers must resolve to the active Cup/Endless session only when the caller is in those modes. The dedicated Bump & Jump resolver remains separate.

### Simulation/render boundary

RaceSim, Physics, NPC lane decisions, traffic longitudinal state, marker progress and scoring remain route-local. Their state is not rewritten into world XYZ. Presentation transforms and any road-query operation that genuinely needs geometry are adapted through the session's shared route frame.

## 6. Deterministic seed contract

Derive seeds using a stable hash/mixer with explicit domain strings and numeric indices. Avoid a shared RNG across unrelated systems.

Required domains:

- `route-pattern-selection`
- `route-pattern-variation`
- `terrain-field`
- `scenery-placement`
- `landmark-placement`
- `traffic-scheduling`
- `encounter-variation`

Cup:
- One event seed is created for a new Cup.
- The three distinct environment IDs are selected from that event seed.
- Each heat seed is derived from the event seed plus heat index and generator version.
- Heat restart reuses the same heat seed.

Endless:
- One run seed is created at run start.
- Restart reuses the same seed only when the game's existing restart semantics mean restarting the same run; a new run may create a new seed.
- Environment rotation is derived from route station and configured schedule, not random draws.

The exact hash implementation can reuse the repository's existing deterministic seed utilities where their semantics are suitable. Do not duplicate a second inconsistent hash implementation.

## 7. Required tests and acceptance assertions

### 7.1 New focused unit tests

| Test | Required assertion |
|---|---|
| Route-session configuration | Invalid mode, seed, schedule, profile, window and version inputs fail clearly. |
| Session isolation | Two sessions with different seeds/configs do not share mutable generator, frame or buffer state. |
| Determinism | Same generator version + seed + config produces identical pattern metadata and sampled centerline values. |
| Seed variation | A controlled multi-seed set produces more than one valid sequence without violating safety limits. |
| Arc-length integration | Measured polyline distance over sampled intervals matches route station within an explicit numerical tolerance. |
| Pattern compatibility | Prohibited duplicate/family sequences and invalid entry/exit combinations are rejected by the composer. |
| Pattern envelope | Sampled heading, grade, curvature, elevation and bank remain inside catalog-declared limits. |
| Frame continuity | Tangent/lateral/up remain finite, normalized and mutually orthogonal across curves, grades and bank transitions. |
| Frame-window shift | Old/new window overlap positions and frames match within defined tolerances; no roll/twist jump at the boundary. |
| Deterministic replay | Recreating a session and replaying to a requested chunk/station reproduces the same chunk samples and pattern IDs. |
| Domain separation | Additional scenery/traffic random draws do not alter route pattern output. |
| Bounded memory | After a long synthetic forward run, active sample/chunk/frame counts stay within configured bounds and old chunks are released. |
| Disposal | Disposed sessions release references and reject subsequent sampling; repeated disposal is safe. |
| Cup environment selection | Three distinct environment IDs are derived from the event seed and remain stable on heat restart. |
| Endless schedule | Existing three-mile environment order and 640 m blend are preserved; route station and generator state remain continuous. |

Tests must report the actual configured tolerances and sample counts. Avoid arbitrary loose tolerances that conceal geometry defects.

### 7.2 Integration tests

- Track road mesh, shoulders, barriers, markings and segment transforms sample the same route/frame provider.
- Player, Cup NPCs and traffic remain aligned to the road surface through curves, grades and bank.
- Chase camera preserves established framing while following route tangent/grade.
- Environment scenery and terrain use deterministic `(s,d)` fields and remain continuous across chunk boundaries.
- Pickups/effects use the same route-frame transform.
- Cup start/restart/next-heat lifecycle creates and disposes the correct session without changing elimination/scoring/results.
- Endless start/reset/long run retains the same session semantics and bounded memory.
- Bump & Jump road geometry, hazards, enemy scheduling, debris, jump, collision and camera regression tests remain unchanged and pass.

### 7.3 Baseline and browser gates

Before implementation:
1. Run `npm test` on the clean current-main baseline.
2. Run `npm run test:browser`.
3. Record exact commit, workflow run IDs, failures and test environment.
4. Separate pre-existing failures from feature failures.

During implementation:
- Run focused tests for every batch.
- Run the complete suite after each integration stage.
- Use Playwright browser smoke for functional integration.
- Use actual user preview gameplay for road quality, visibility, handling feel and environmental identity.

The Chromium/SwiftShader smoke test is not a physical-device performance benchmark. Do not claim desktop/mobile GPU or frame-time acceptance without measurements on those devices.

## 8. Initial measurable budgets

The first implementation should use conservative, configurable limits and report measurements rather than hard-code unsupported claims.

Track these metrics:

- Active route sample count and allocated bytes.
- Active route chunk count and retained frame-table sample count.
- Pattern history length.
- Generation time per chunk and worst-case generation frame time.
- Route sampling time per frame.
- Geometry allocations/disposals and active object counts.
- Heap usage over a sustained Endless run.
- Frame-time distribution on Chromium smoke and real target devices when available.

The existing road ring and frame-rate budget test are starting constraints, not proof that a particular terrain/scenery budget is safe. Final values must be set from measured renderer behavior.

## 9. Implementation readiness gate

The route-session architecture is ready for implementation only when:

- This API is reconciled against the current Track/Game call graph.
- The rolling frame-window extension is specified and testable.
- The deterministic generator checkpoint state is fully enumerated.
- The current-main `npm test` and browser baseline has completed and is recorded.
- Every high-risk consumer has a migration batch and regression test.
- Bump & Jump isolation has explicit before/after test coverage.

No gameplay code changes are authorized by this document alone. Once the baseline and API gate pass, proceed to the route-session implementation stage without requiring routine approval.


## 10. Existing test migration notes

The current `tests/road-pattern-engine-check.js` verifies useful behavior (seed determinism, environment weighting, pattern envelopes, profile pacing, boundary continuity and camera integration), but it also depends on two legacy interfaces:

- It calls `RoadPatternEngine.getSequence()` and reads the complete accumulated sequence.
- It activates and clears the module-global `RoadPatternPath` provider to test Track/camera behavior and Bump & Jump override precedence.

During migration:

1. Preserve the current behavioral assertions for pattern determinism, environment weights, grade/curvature limits and camera framing.
2. Replace full-history reads with bounded station-range queries such as `getPatternAt(s)` or `getPatternSequence(start,end)`.
3. Move Cup/Endless Track and camera integration assertions to explicit `RoadRouteSession` instances.
4. Keep any compatibility-facade test only as a temporary migration test; do not let it become the production route ownership contract.
5. Keep Bump & Jump precedence tests against its dedicated road-zone/provider path. Bump & Jump must not need a Cup/Endless session to run or pass.
6. Retain the existing `road-system-check.js` Bump & Jump geometry/hazard assertions and all unrelated tests. Add a cross-mode isolation test that runs a Cup/Endless session lifecycle and verifies the Bump & Jump provider/geometry remains unchanged.

Do not weaken existing tests or delete Bump & Jump coverage to simplify the route refactor.



## 10. First implementation batch — bounded generator and rolling frame window

**Implemented on the architecture branch; integration into live Cup/Endless consumers remains pending.**

- `RoadPatternEngine` now uses a fixed-capacity sample ring instead of growing typed arrays indefinitely. It retains an absolute sample index and rejects historical reads once they fall outside the retained window.
- Pattern metadata history is capped by `maxRetainedPatterns`; current and nearby pattern lookups use bounded metadata.
- `RoadFrameTable` now supports non-zero `startStation` windows and accepts an inherited initial frame. Tangent estimation retains provider-side padding beyond the table boundary.
- Initial frame orientation is anchored at station zero. Subsequent rolling windows de-bank the inherited frame before continuing parallel transport, then reapply authored banking once.
- Added `RoadRouteSession` with immutable validated configuration, deterministic environment scheduling, generator ownership, bounded rolling frame windows, shared cross-section sampling and idempotent disposal.
- Added `road-route-session-check.js` and wired it into `npm test`. It covers seed determinism, rolling-frame overlap continuity, surface sampling, five-environment schedule wrapping, long-run bounded storage and disposal.
- The initial test pass exposed a compatibility constraint: the existing road-pattern test deliberately samples the full first 18 km after generation. The default ring was increased from 4,096 to 8,192 samples (32.8 km at the current 4 m generator step) so existing diagnostics remain valid while long Endless runs still have fixed memory. Small configured rings remain available for focused bounded-memory tests.
- Current stage is still **session foundation only**. Game/Track/traffic/camera/terrain consumers have not yet been migrated to explicit session injection; do not claim live gameplay is using the new session yet.


### Environment identity helper

`getEnvironmentIdAt(s)` returns the stable string ID (coast/desert/forest/city/snow); `getEnvironmentAt(s)` returns the corresponding canonical numeric index for existing consumers.

## 11. Cup and Endless lifecycle integration — initial migration

- `Game` now creates one `RoadRouteSession` for each Cup heat and one for each Endless run.
- Cup heat seeds remain derived from the Cup event seed and heat index; heat restarts therefore recreate the same route.
- Endless creates an explicit five-environment repeating schedule using the established three-mile environment span and 640 m pattern-profile transition.
- Game owns and disposes the session on heat replacement, mode switch, Bump & Jump entry and return to title.
- Game advances the rolling frame window as the player progresses and installs each replacement table into the shared frame sampler before road/vehicle/camera consumers update.
- The chase camera receives the Game-owned session directly and samples its frame table without consulting global route state. Existing `roadX`/`roadY` consumers (including Track and traffic paths) still resolve the same session through the narrow `RoadPatternPath` compatibility seam. This is transitional; remaining direct consumer injection is a later migration.
- Bump & Jump clears the session and frame table before activating its independent road path. No Bump & Jump route logic was redirected.
- Actual gameplay preview acceptance has not yet been performed. CI browser smoke is not a substitute for road-feel and long-session preview testing.


## 12. Direct chase-camera injection

- `ChaseCamera` now accepts a `RoadRouteSession` through `setRouteSession()`.
- Cup/Endless chase-camera frame sampling and Forest experience identity resolve directly from the injected session.
- Bump & Jump continues through its dedicated legacy-frame branch with no Cup/Endless session attached.
- The compatibility path remains for other existing route consumers; it is not yet removed.


## 13. Rolling-window geometry invalidation

- Rolling frame windows are aligned to the route's fixed sample grid, so overlapping station samples use the same centerline/frame interpolation intervals.
- `RoadFrameSampler.version` tracks every frame-table replacement; a separate `geometryVersion` tracks only route-provider changes that require geometry rebuild.
- Game marks same-session rolling frame-table replacement with `preserveGeometry: true`.
- Track invalidates road/terrain geometry and refreshes scenery alignment only when the geometry revision changes, not on every rolling-window shift.
- This avoids rebuilding all streamed road segments every time the player advances beyond the frame overlap threshold. New-session replacement and provider clearing still invalidate geometry.
- Added regression coverage that verifies rolling table replacement advances the frame revision without advancing the geometry revision.


## 14. Shared road cross-section integration

- Track now exposes its authoritative `RoadCrossSectionProfile` through `getRoadCrossSectionProfile()`.
- Game passes that exact profile instance into each Cup/Endless `RoadRouteSession`; the session no longer uses a separate default profile in gameplay.
- Session road-surface sampling and Track road-surface sampling are covered by a direct equality regression test.
- Road width and surface thickness remain governed by the existing Track profile and are not independently redefined by the session.


## 15. Legacy diagnostics compatibility

- `seed` exposes the normalized unsigned session seed.
- `getSequence()` exposes only the bounded retained pattern metadata window; it is not a complete history.
- `getGeneratedDistance()` exposes the absolute generator frontier.
- `samplePosition`, `sampleFrame` and environment lookup clamp finite negative grid stations to station zero, matching the existing road-provider behavior for grid actors positioned just before the start line.


## 16. Road-relative field foundation

- Extracted deterministic lattice/value/fractal 2D noise into `DeterministicNoise2D.js`; the existing geographic `WorldFieldSampler` now reuses those primitives without requiring geographic descriptors in the new road field path.
- Added `RoadRelativeFieldSampler`, which samples by route station `s` and lateral offset `d`, with independent broad/detail/feature seed namespaces.
- Added five data-driven landform/ecology profiles: Coast, Desert, Forest, City and Snow.
- The road corridor mask returns zero terrain-height offset at/inside the road-edge boundary, then smoothly introduces terrain beyond the corridor.
- Added smooth environment blending for both finite and repeating schedules; Endless retains the existing three-mile boundaries and established 640 m transition width.
- `RoadRouteSession` owns the field sampler and exposes `getEnvironmentBlendAt()` and `sampleTerrainField()`.
- Regression coverage verifies deterministic fields, distinct environment signatures, zero road-corridor offset and continuous field height across environment boundaries.
- Track now consumes the field sampler through bounded per-segment terrain geometry for Cup/Endless. Scenery density/placement and weather are not yet field-driven. Bump & Jump remains on the separate legacy ForestTerrain generator.


## 17. Bounded terrain mesh integration

- Added `RoadRelativeTerrain.js` to build two-sided terrain strips per existing Track segment using route-session `sampleRoadSurface(s,d)` and `sampleTerrainField(s,d)`.
- Terrain vertices begin at the authoritative road-edge cross-section, use the same surface normal and frame as the road, and extend outward through a fixed lateral column profile.
- Environment-specific vertex colors blend through the same field transition weights as terrain height.
- Track injects the active route session and builds/recycles terrain only when a segment is created or recycled; rolling frame-table shifts do not rebuild the terrain mesh.
- Cup/Endless use the new road-relative terrain. On session disposal, Track clears the session and returns to the existing ForestTerrain path for Bump & Jump.
- Added deterministic geometry, valid-index/normal, road-edge alignment, environment distinction and adjacent-segment seam regression tests.
- Visual terrain quality, performance under real browser gameplay and environment-specific scenery integration remain acceptance/follow-on work.
