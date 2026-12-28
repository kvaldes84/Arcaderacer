# Stage 1 — Mode Architecture Decisions and Acceptance Addendum

**Status:** COMPLETE — mode architecture decisions and acceptance requirements finalized; implementation has not started.  
**Applies to:** `PROCEDURAL_WORLD_FRAMEWORK_MASTER_PLAN.md`  
**No gameplay code is authorized or changed by this document.**

## 1. Global foundation: shared world, shared capabilities, mode-specific route policies

"Global" means that every mode consumes the same generated geographic world, region graph, world-coordinate contract, route-frame provider, terrain/region samplers, and world-streaming/presentation services. There must not be separate environment-transition engines for Cup and Endless.

It does **not** mean every mode must follow the same route, visit regions in the same order, use the same route length, or trigger transitions under the same gameplay conditions. Those are mode policies applied to shared services. This is necessary to preserve Cup elimination and Bump & Jump gameplay while ensuring they are not excluded from the world foundation.

The world model owns what exists and where it exists. A mode adapter owns the route intent and the event/lifecycle rules governing when its route advances.

## 2. Endless — generated closed-loop world route

The user's revised Endless direction supersedes the earlier prohibition on loops as applied to Endless. Endless is to use a generated, continuous **closed-loop road route** through the persistent geographic world, allowing the player to travel indefinitely around the generated world.

Required architecture:

- The generated world contains all required geographic anchors: coastline, city, southern desert, forested mountain and alpine snow region.
- The Endless route is a single continuous loop through the world and its valid region connections. It must not be a short repeated road segment with scenery swaps.
- Route station remains monotonically increasing for scoring, distance, traffic, difficulty and gameplay timing. It must never reset at the loop seam.
- World-space route sampling is periodic over a generated loop length: the end of the route joins the beginning geometrically and geographically, while the simulation's route station continues increasing.
- Loop closure must be seamless in centerline position, tangent/heading, lateral frame, grade, curvature, road width, surface, roadside infrastructure, terrain and scenery streaming.
- The loop must have no finish, forced stop, teleport, lap reset or mandatory lap presentation. No lap HUD/scoring mechanic is implied by the word "loop".
- The loop length and route composition must be selected from gameplay variety, environmental visibility, camera range, browser performance and repetition tolerance; do not choose an arbitrary short circumference.
- Stable geographic landmarks remain world-anchored. Repeated visits should feel like returning to the same place, not like the map has shifted. Road-pattern, traffic and suitable encounter variation may use a deterministic loop index without moving persistent geography.
- The system must recover/reconstruct streamed tiles when the player completes repeated circuits without unbounded memory, object growth or cumulative coordinate drift.

Endless acceptance tests must run across multiple complete loop traversals and verify station monotonicity, seam continuity, deterministic reconstruction, scenery identity, no teleport/reset, bounded pools/memory and stable performance.

## 3. Cup — shared world with elimination-gated heat progression

### Verified current Cup behavior

Repository source confirms:

- Cup consists of three heats and five racers (player plus four NPCs).
- Three distinct environments are selected for a Cup; one fixed environment is assigned to each heat.
- `Game.beginHeat()` calls `Track.setFixedEnvironment(environmentIndex)` and activates a road-pattern path for that one environment.
- `RaceDirector` resolves marker eliminations and ends the heat when the elimination rules leave one winner (or the configured final marker resolves).
- `Game.handleHeatEnd()` records the result; the heat ranking screen is shown; `afterHeatResult()` starts the next heat.
- The next heat currently changes the fixed environment at heat start. It does not drive through a geographic transition corridor. This is a hard environment change, not a world-space journey.
- Cup points, full heat rankings and cumulative standings are separate from the heat winner/elimination result and must remain intact.

### Target Cup architecture

- Cup must use the exact same generated world descriptor, geographic region graph, route-frame/coordinate services, terrain samplers, region fields and streaming system as Endless.
- Cup must not retain a separate fixed-environment rendering or transition implementation as its long-term world architecture.
- The three-heat structure, five-racer roster, marker-based elimination, sole heat winner, heat ranking screen, points, tie-breaks, cumulative standings and deterministic heat restart behavior remain unchanged unless separately approved.
- Each heat retains its selected geographic route intent; the existing rule of three distinct environment selections per Cup is retained provisionally.
- The shared world and region graph provide real geographic continuity between the selected heat regions. A heat-to-heat environment change must be represented by the shared spatial route/world-transition system, not by swapping environment roots or materials.
- The environment progression is tied to the Cup heat lifecycle, not to an unrelated distance timer. The critical event is the heat being resolved to its sole winner by the elimination system.
- Cup's deterministic event seed must govern environment selection, heat route intent and route generation so replaying/restarting the same Cup reproduces the same geography and sequence.

### Cup transition timing — decision recorded

The selected design is a controllable, unscored transfer leg after the existing heat-ranking screen and before the next heat countdown.

1. RaceDirector resolves the sole winner and emits the existing heatEnd event.
2. Game records the result and presents the existing heat-ranking screen unchanged.
3. When the player continues, the Cup route adapter advances along a deterministic connector through the shared world network. The player remains in control; this leg does not run a race simulation, award points, advance markers or count toward heat distance.
4. At the next selected environment's core entry, the normal countdown begins.
5. Heat-local distance starts at zero at the core entry; the event/world route station continues through the connector.

This preserves the current elimination and ranking lifecycle while ensuring the geographic transition is experienced as movement through the world. It avoids changing marker timing, hiding a teleport, or placing a long transfer underneath the ranking UI. This is the technical design decision for Stage 1; it does not require a separate product clarification.

## 4. Bump & Jump — shared foundation without gameplay homogenization

Bump & Jump is also a consumer of the shared world and route-coordinate foundation. Its dedicated road pieces, hazards, enemy field, debris, jump, collision and destruction behavior remain mode-owned. It may use a selected geographic region/route constraint where appropriate. The common foundation must not force Bump & Jump into Cup elimination flow or Endless closed-loop pacing.

## 5. Shared transition contract

A single global geographic transition capability must support different mode triggers and intents:

- Endless: route position along the closed-loop world route determines geographic progression.
- Cup: heat lifecycle determines when the event advances to the next selected geographic route intent; the actual connector and presentation must remain spatially continuous.
- Bump & Jump: mode route policy determines its selected geographic scope; no new automatic biome rotation is assumed.

All transitions use the same world fields, region graph, route frame, persistent anchors and streaming services. No mode may implement a parallel environment opacity crossfade as a substitute.

## 6. Stage 1 acceptance additions

Stage 1 is not complete until the architecture specification includes:

1. A formal closed-loop route model for Endless, including periodic world sampling with monotonically increasing route station.
2. A defined loop-closure algorithm and numerical tolerances for position, heading, frame, grade, curvature, road width and terrain continuity.
3. A world-region traversal plan proving the loop can pass through all five required geographic identities with plausible connectors.
4. A Cup event lifecycle diagram from heat start through marker elimination, sole-winner resolution, heat result, transition and next heat start.
5. A documented Cup transfer timing decision and acceptance criteria.
6. Deterministic seed ownership for world generation, Cup environment selection, heat routes, Endless loop generation and repeat traversal variation.
7. Mode-specific acceptance tests proving that shared geography is global while mode rules remain isolated.
8. Updated migration and rollback plan for the existing fixed-environment Cup path and distance-rotating Endless path.

## 7. Current source references inspected

- `src/game.js`: Cup environment selection, `beginHeat`, `handleHeatEnd`, `afterHeatResult`, `startEndless`.
- `src/scoring/CupState.js`: three-heat result aggregation, points and standings.
- `src/scoring/CupEnvironmentRotation.js`: three distinct environments selected without replacement.
- `src/race/RaceDirector.js`: marker eliminations, sole-winner resolution and `heatEnd` event.
- `src/race/RaceSim.js`: racer/traffic simulation state and distance-based simulation.
- `src/EnvironmentTransitionController.js`: current distance-based environment rotation with fixed-environment bypass.
- `src/world/WorldPlan.js`: current distance/environment-sequence model; not a global map.
- `src/track.js`: road geometry, segment recycling and environment theme/transition presentation.
- `src/camera.js`: camera position/look direction derived from roadX/roadY and station Z.


## 8. Deterministic seed ownership and replay contract

The world/route system uses hierarchical, domain-separated seeds so one subsystem's content changes do not reshuffle unrelated systems:

- **World seed:** creates the persistent geographic descriptor, macro-region placement, coastline, terrain, climate and stable landmark IDs.
- **Mode session seed:** identifies a Cup event, Endless run or Bump & Jump run. It derives mode-specific seeds without mutating the world generator's random stream.
- **Cup event seed:** deterministically selects the three distinct heat-region intents and derives each heat route seed. Restarting the same heat reproduces its world, route and deterministic content; starting a genuinely new Cup may create a new seed.
- **Endless loop seed:** creates the closed-loop route and persistent world. The monotonically increasing loop index derives deterministic variation for eligible traffic/road encounters without relocating geographic anchors.
- **Bump & Jump seed:** derives its specialized hazard/enemy scheduling while using the shared world seed and route-frame provider.
- **Generator/schema version:** stored with seed identity so future generator changes do not silently claim to reproduce an older world layout.

The existing Cup code currently chooses three distinct environments before creating the CupState seed, using an independent random function. Stage 6 integration must move that selection under the Cup event seed so environment selection and route geometry are replayable together. This is a migration requirement, not a change to the three-heat design.

## 9. Performance and validation baseline (what is and is not known)

The current repository has an automated frame-rate architecture test that asserts a 12-segment road ring, sufficient road distance beyond fog, a 60 FPS adaptive-quality target, resolution reduction under a simulated 30 FPS sample, and reuse of traffic simulation objects. This is a structural/budget test; it is not a measured real-device performance benchmark.

The existing `npm test` suite includes road-frame, distance-based WorldPlan, frame-rate, environment composition, road-pattern, vehicle, Cup-related and Bump & Jump checks. The Playwright browser smoke test uses Chromium with SwiftShader, enters Endless, and exercises current distance-timed environment transitions. These tests do not yet prove geographic map generation, a closed-loop seam, Cup geographic connectors or long-session world streaming.

No defensible measured desktop/mobile frame-time, draw-call, GPU-memory or heap baseline has yet been recorded for the proposed geographic framework. Stage 1 will define the measurement procedure and budgets only after inspecting the actual target browser/device profile and current renderer instrumentation; Stage 7 will provide the acceptance measurements. Do not invent a performance baseline from the existing unit tests.

## 10. Companion source inventory

The detailed route/world consumer map and migration responsibilities are recorded in `PROCEDURAL_WORLD_STAGE_1_CONSUMER_MAP.md`. It is a companion to this mode architecture addendum and the master plan.
