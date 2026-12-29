# Forward-Generated Route Spine — Source Consumer Map

**Status:** Source-level map established from the current repository.  
**Authority:** Companion to `FORWARD_ROUTE_SPINE_ARCHITECTURE_SPEC.md`. This document supersedes the geography-oriented migration recommendations in `PROCEDURAL_WORLD_STAGE_1_CONSUMER_MAP.md`.  
**Scope:** Cup and Endless route-spine integration; Bump & Jump isolation.

## 1. Stable coordinate boundary

Keep simulation state in route-local coordinates wherever possible:

- Route station / distance `s`.
- Lateral offset `d`.
- Vehicle speed, steering and physics state.
- Cup marker progress, elimination state, race results and scoring.
- Endless distance, score, timer and marker progress.
- Traffic/NPC longitudinal and lane state.

The route provider maps `s` to a world-space centerline and frame. Presentation code must use that frame rather than independently rebuilding X/Y/Z positions. This keeps AI, physics and scoring independent from the rendering coordinate system.

## 2. Source-to-target responsibility map

| Source | Verified current responsibility / dependency | Target contract |
|---|---|---|
| `src/road/RoadPatternEngine.js` | Seeded pattern selection; environment weights; bounded fixed-capacity sample ring; bounded pattern metadata; sampled X/Y/heading/grade/curvature arrays; forward integration. | Sole route-topology authority. Bounded storage is implemented; deterministic checkpoint/restore and deeper grammar compatibility work remain. |
| `src/road/RoadPatternCatalog.js` | Pattern definitions, curve/grade profiles, environment weights and global envelope constants. | Data-only road grammar. Add compatibility, entry/exit, visibility, recovery and optional bank metadata; keep validation separate from generation. |
| `src/road/RoadExperienceCatalog.js` | Environment-specific phased pattern multipliers, including forest mountain-pass phases. | Retain as the environment experience layer. Make profiles explicit session configuration and validate every phase/transition. |
| `src/road/RoadPatternPath.js` | Legacy active-provider facade; can now hold a Game-owned `RoadRouteSession` while older consumers still call `roadX`/`roadY`. | Transitional only. Game owns/disposes the actual session; migrate remaining Track/traffic road queries to explicit dependencies and retire the global facade after regression coverage. |
| `src/world/RoadFrameSampler.js` | Shared frame sampler with frame revision and separate geometry revision; consumes rolling frame tables. | Implemented. Preserve geometry only for same-session rolling-window replacement; invalidate on provider replacement/clear. |
| `src/world/RoadFrameTable.js` | Builds/interpolated sampled frames; supports non-zero-origin rolling windows, inherited transport frames and tangent padding. | Rolling-window support and overlap validation are implemented. Keep the loop path unused for Cup/Endless. |
| `src/world/RoadFrameTransform.js` | Converts route-frame coordinates into object transforms. | Standard placement path for vehicles, props, traffic, pickups, effects and camera targets. |
| `src/world/RoadCrossSectionProfile.js` | Data-driven road cross-section/surface profile. | Retain as the shared road width, surface height and crossfall authority; road mesh and road-surface placement must consume the same profile. |
| `src/world/ChaseCameraFraming.js` | Pure chase-camera framing math used by the current camera migration. | Retain its tested player-relative framing behavior; adapt only the frame source, not the approved framing composition. |
| `src/world/LegacyRoadFrameSampler.js` | Legacy frame path used for specialized Bump & Jump geometry. | Preserve for Bump & Jump; do not migrate it as part of this feature. |
| `src/track.js` | Owns road meshes, snow overlay, shoulders, barriers, posts, dashes, gates, ground/theme, road-relative terrain segments and segment recycling. Uses the temporary active-provider facade for legacy roadX/roadY and the shared rolling frame table. Exposes its authoritative cross-section profile. | Cup/Endless terrain segments now sample the session's `(s,d)` field and shared road surface. Bump & Jump continues using the unchanged `ForestTerrain` generator. Remaining road-coordinate calls need explicit session injection. |
| `src/game.js` | Owns mode lifecycle and now creates/disposes a dedicated route session per Cup heat and Endless run; advances rolling frame windows; passes the session directly to ChaseCamera; keeps a temporary facade for remaining legacy consumers. | Session ownership and deterministic Cup/Endless lifecycle are implemented. Continue migrating Track/traffic/environment consumers through explicit dependencies. B&J entry clears the session and remains isolated. |
| `src/camera.js` | Chase camera accepts an explicit route session for Cup/Endless frame and environment sampling; special legacy B&J handling remains. | Direct session injection is implemented. Preserve smoothing, framing, FOV and special B&J behavior. |
| `src/traffic.js` | Stores traffic in route distance/lane coordinates; uses road queries and frame transforms for model placement. | Keep AI and traffic simulation route-local. Use the shared route frame for rendered model placement and adapt road-boundary queries without changing passing/avoidance policy. |
| `src/race/RaceSim.js`, `src/race/RaceDirector.js` | Own Cup racer/traffic simulation, route progress, marker eliminations, race result and heat-end event. | Keep simulation route-local. Supply route-query adapters only where required. Do not couple race rules to pattern selection or scenery. |
| `src/physics.js` | Owns speed, steering, lateral movement and collision response. | Retain route-local physics. Do not introduce geographic/world coordinate calculations into the physics model. |
| `src/EnvironmentScenery.js` | Owns environment prop families, city blocks, coast/cliff surfaces, horizon profiles, transitions and roadside scenery updates. Several placements resolve from road position. | Keep environment presentation and object pools. Replace road-following ad hoc placements with deterministic `(s,d)` field sampling and shared frame transforms. Coast and other broad landforms remain road-relative environmental composition, not persistent map geography. |
| `src/ForestTerrain.js` | Samples a lateral terrain offset from road edge and world Z; builds forest terrain geometry in station rows. | Evolve into a deterministic broad terrain-field sampler over `(s,d)`, retaining a road corridor alignment contract. |
| `src/SnowWeatherSystem.js` and snow composition | Weather and ground effects use environment/route context; road direction is partly estimated from route samples. | Use route frame for orientation and deterministic environment fields for local weather/exposure. Preserve existing weather behavior unless a tested integration requires a change. |
| `src/effects.js`, pickup presentation in `src/game.js` | Effects receive world XYZ from call sites; pickups are positioned from route/race state. | Keep effect simulation generic. Convert route-local spawn positions through the shared frame at call sites. |
| `src/world/WorldPlan.js`, geographic catalogs | Existing distance/environment plan and geographic descriptors/transitions; not required for forward road topology. | Do not use as Cup/Endless route authority. Audit each remaining consumer; retire only after proving no required environment schedule or presentation dependency remains. |
| `src/world/WorldSeed.js` | Versioned seed normalization, namespace derivation and deterministic RNG helpers. | Reuse for route, terrain, scenery and traffic seed domains; do not implement a second seed mixer. |
| `src/world/DeterministicNoise2D.js` | Shared deterministic lattice/value/fractal 2D noise primitives extracted without changing the existing world-field algorithm. | Reuse for road-relative terrain/environment fields; keep seed domains explicit and deterministic. |
| `src/world/RoadRelativeFieldSampler.js` | `(s,d)` field sampler with independent broad/detail/feature seed domains and Coast/Desert/Forest/City/Snow landform/ecology profiles. | Session-owned field sampling is integrated into bounded terrain segment meshes; scenery density/placement and weather use remain future consumers. |
| `src/world/RoadRouteSession.js` | Game-owned route engine, rolling frame window, cross-section profile, deterministic environment schedule and road-relative field sampler. | Current Cup/Endless route-session owner. Field sampler feeds Track's bounded segment terrain geometry; continue explicit consumer migration and dispose on mode/heat lifecycle changes. |
| `src/world/WorldFieldSampler.js` | Deterministic geographic field sampling tied to a generated world descriptor and X/Z bounds; now imports the shared noise primitives. | Keep its descriptor/map contract out of Cup/Endless road terrain. The generic noise extraction is complete in `DeterministicNoise2D.js`. |
| `src/world/ProceduralWorldGenerator.js`, `WorldGeographyGraph.js`, `WorldCoordinates.js`, `WorldDescriptorValidator.js`, `WorldSchema.js` | Merged geographic-world foundation modules. | Keep as existing infrastructure/reference; no new route-spine dependency on persistent map topology, region graph or geographic route planning. Reuse only narrowly suitable utilities; do not delete without a dependency audit. |
| `src/bump-jump/**` | Dedicated mountain path, road zones/pieces, hazards, enemies, debris, collision and jump systems. | Preserve route and gameplay ownership. No new pattern-engine provider. Do not alter hazard timing, collision, jump or enemy behavior. |

## 3. Required integration order and status

1. **DONE:** Route-session/provider contract and bounded generator foundation; temporary compatibility facade retained for unmigrated consumers.
2. **PARTIAL:** Deterministic route generation and bounded sample/pattern history implemented; compact generator checkpoint/restore remains.
3. **DONE:** Shared rolling frame-table windows, tangent padding, inherited transport and overlap validation.
4. **PARTIAL:** Track uses the shared frame table and authoritative cross-section; explicit session injection into remaining Track road queries and terrain chunks remains.
5. **PARTIAL:** ChaseCamera receives the session directly; player/NPC/traffic legacy queries still use the compatibility facade.
6. **IN PROGRESS:** Shared deterministic noise primitives and road-relative `(s,d)` field sampler implemented and attached to sessions; terrain mesh, weather and scenery integration remains.
7. **DONE:** Cup and Endless session ownership, deterministic Cup heat seeds and five-environment Endless schedule integrated.
8. **AUTOMATED PASS:** Bump & Jump remains isolated; Node and Playwright regression checks passed. Hands-on preview acceptance remains pending.

Do not migrate every consumer in one unreviewable rewrite. Each integration batch must have focused tests and a clear rollback boundary.

## 4. High-risk coupling points

- Track road mesh, shoulders, barriers, edge strips, posts, dashes and gates must use matching station samples and cross-sections or visible seams and alignment drift will appear.
- The route frame must remain continuous when the active frame-table window advances.
- Camera orientation must follow the frame without losing the established behind-car composition.
- Traffic and NPC AI currently query road displacement in a legacy X-oriented way; adapt the query contract while retaining lane and passing decisions.
- Scenery and terrain must not use a separate curve integration or independently estimate road heading.
- Cup heat restart must recreate the same route seed and sequence.
- Endless chunk recycling must not retain all prior engine arrays/history.
- Bump & Jump's legacy path, road zones and specialized geometry must not be accidentally routed through the new provider.

## 5. Existing test coverage to preserve and extend

Current repository test inventory includes:

- `tests/road-pattern-engine-check.js`
- `tests/road-frame-sampler-check.js`
- `tests/road-frame-table-check.js`
- `tests/road-frame-transform-check.js`
- `tests/road-cross-section-profile-check.js`
- `tests/road-system-check.js`
- `tests/environment-scenery-check.js`
- `tests/environment-transition-controller-check.js`
- `tests/environment-transition-scenery-check.js`
- `tests/world-generation-check.js` and `tests/world-plan-check.js` (their continued relevance must be audited; they must not force the rejected geographic route architecture)
- `tests/chase-camera-framing-check.js`
- Bump & Jump tests: destruction, jump, mountain road, road hazards and road pieces.
- `tests/browser-smoke.js`

The full `npm test` script also covers vehicle, score, controller, app-shell and audio checks. Do not delete or weaken unrelated coverage to make the route migration pass.

## 6. Evidence boundaries

The source map identifies responsibilities and dependencies. It does not claim:

- that the new architecture is implemented;
- that the road has been visually accepted;
- that performance has been measured on a physical desktop/mobile device;
- that current tests exercise long Endless sessions or full Cup races.

The most recent pre-reset CI run inspected was successful on the earlier branch head `9100ff31a9a3e721f12873480e5630114f64aef0`. That result is historical baseline evidence only; the architecture-document commits made after it require their own workflow verification.
