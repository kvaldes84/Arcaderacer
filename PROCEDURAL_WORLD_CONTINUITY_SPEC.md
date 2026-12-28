# Procedural World & Geographic Continuity
## Historical architecture specification — Endless first

> **Status and scope notice (December 2026):** This is a historical specification for the earlier Endless-first geographic-transition vertical slice. Its X/Z-only frame, distance-cycle WorldPlan and Endless-only integration scope are not the target architecture for the current global procedural-world initiative. The current authority is PROCEDURAL_WORLD_FRAMEWORK_MASTER_PLAN.md and its Stage 1 specifications, especially PROCEDURAL_WORLD_STAGE_1_ROUTE_NETWORK_AND_COORDINATE_DECISIONS.md. Retain this document as historical implementation context and a record of reusable work; do not treat conflicting mode scope or coordinate details here as current requirements.

## Product objective

Replace the rejected environment-package crossfade with a deterministic procedural world in which the road travels through connected geography. The player should perceive a journey through places, not a handoff between five scene packages.

The game remains an endless procedural arcade racer. This is not an open-world conversion, a fixed-track system, or a change to vehicle handling.

## Verified repository baseline

The Stage 1 audit inspected main commit e494b5fc53397a46ab48ffc8d7249d95c575ac53.

- The existing road path is sampled by route distance. Its current world-space representation uses lateral X, elevation Y and forward Z equal to route distance.
- RoadPatternEngine generates X/Y samples from environment-weighted road patterns; it does not plan a route through persistent geography.
- Track owns 12 recycled road segments of 120 m each, with a 22 m road width and 4 m geometry sampling.
- EnvironmentScenery uses bounded instance pools and dedicated Coast, Desert, Forest and Snow compositions.
- Coastline beach, cliff and ocean geometry are regenerated relative to the current road frame.
- City buildings are generated in paired rows alongside road-distance slots.
- Forest terrain and dedicated environment compositions use road-relative placement.
- Environment packages and horizon profiles are switched by the transition controller; their opacity is blended.
- Cup and Bump & Jump have separate mode paths and remain outside the initial scope.

## Design decision: route station is not world position

Introduce a monotonic route station S, measured in meters traveled, and a world-space route frame:

- P(S) = (X, Y, Z): world-space road centerline position.
- T(S): normalized forward tangent in the X/Z plane.
- N(S): normalized lateral road normal in the X/Z plane.
- Grade(S): vertical change per route meter.
- Heading(S): route orientation in the X/Z plane.
- Curvature(S): heading change per route meter.

Road-attached points are derived from P(S) + N(S) × lateralOffset + worldUp × verticalOffset.

The current compatibility adapter maps X to the existing roadX sample, Y to the road centerline elevation, and Z to S. New route providers can later return a genuinely curved X/Z path without changing scenery, landmark, traffic or camera consumers that use the frame contract.

The frame sampler is renderer-independent and accepts caller-owned output objects. Runtime consumers should reuse output objects to avoid per-frame allocations. The initial integration preserves the existing ground alignment.

## World-generation layers

1. WorldPlan — owns the run seed, environment cycle, transition boundaries and deterministic transition selection.
2. GeographicTransitionCatalog — defines directed, valid connections between environment identities. A connection is a journey profile, not a fade duration.
3. GeographicRegionCatalog — defines reusable region types and their environmental affinities, elevation bands, ground, vegetation, geology and wind exposure.
4. RoutePlanner — combines macro geographic route intent (broad route bends and elevation journey) with local RoadPatternEngine patterns. Macro route intent must not be replaced by local pattern weighting.
5. GeographicField — samples terrain, ground, vegetation, geology, water and urban footprint from world coordinates. It is independent of the current roadside object pool.
6. LandmarkSystem — owns persistent world-coordinate anchors and their introduction, approach, passage, recession and occlusion lifecycle.
7. EnvironmentalConditions — derives temperature, precipitation, wind, visibility and surface state from geography, elevation and authored weather profiles.
8. WorldContentStreamer — streams deterministic world cells around the player, reusing bounded pools and stable content IDs.
9. Presentation adapters — road, terrain, scenery, weather, lighting, audio and camera consume the same world context.

These are logical boundaries, not a requirement for one large manager. Keep modules small and data-driven.

## Geographic continuity rules

- Major geographic features are anchored in world coordinates, not attached to the current road offset.
- The road is planned through geographic regions. Geography constrains route intent; road-pattern selection supplies local driving rhythm.
- Environment changes are expressed as spatial fields and overlapping region influence, not opacity changes on complete environment roots.
- Terrain, roadside content, distant silhouettes, landmarks and atmospheric conditions must agree about where the player is.
- Roadside infrastructure that genuinely follows the road (guardrails, signs, lane furniture) remains road-relative.
- A shoreline, mountain range, lake, urban district or major landmark is geographically anchored and does not move with the road.
- Landmark visibility follows approach/passage/recession. Occlusion should be produced by intervening terrain or structures where feasible.
- The world remains deterministic from the run seed and stable region/cell identity. Recycled objects reconstruct their original content rather than receiving new random identities.
- Do not load an entire corridor. Generate ahead only as needed by camera visibility and the bounded streaming budget.

## Directed transition journeys in the current Endless rotation

The existing order remains Coast → Desert → Forest → City → Snow → Coast.

| Connection | Geographic journey | Macro route intent |
|---|---|---|
| Coast → Desert | Coastal lowland, inland coastal hills, dry foothills, arid upland | Leave shoreline through a broad inland sweep |
| Desert → Forest | Arid upland, open upland, dry grassland, wooded foothills, forest mountain edge | Enter cooler, wetter wooded highlands |
| Forest → City | Forest rural edge, countryside, suburban fringe, urban outskirts | Approach an urban district through its outskirts |
| City → Snow | Urban/industrial edge, rural uplands, mountain forest, alpine transition | Sustained ascent into a nearby alpine region |
| Snow → Coast | Alpine pass, mountain descent, mountain forest, warm lowlands, coastal headland | Long descent toward a lower coastal climate |

The graph is directed. Coast → Snow is intentionally not registered as a direct connection. Future environment-order changes must provide valid geographic connections rather than falling back to generic blending.

## Transition lengths

The current profile lengths are initial design values, not universal constants:
- Standard journeys: approximately 2,012 m.
- Major elevation journeys: approximately 2,414 m.

Each journey is centered on the existing three-mile environment boundary. Every profile must be shorter than the environment span so adjacent journeys cannot overlap. Tune lengths only after live visual review, not to suit implementation convenience.

## Streaming and performance

- Keep road geometry recycling and fixed-size pools.
- Treat world cells and landmarks as deterministic data; instantiate only within a bounded active window.
- Separate content identity from pool-slot identity.
- Keep terrain and geography sampling independent of mesh creation.
- Reuse shared materials and instancing where practical.
- Avoid per-frame allocations in route and world sampling.
- Do not build all transition geometry up front.
- Track object counts, draw calls, geometry rebuilds, frame time and memory during long sessions.
- Use camera visibility and route look-ahead to determine content lead distance; do not assume 120 m road segments are the correct geographic tile size.

## Mode isolation

- Initial integration is Endless only.
- Cup environment selection, deterministic heat restart, road-pattern sequence and presentation remain unchanged.
- Bump & Jump road, hazards, mountain path, enemies, jumps, collisions and scoring remain unchanged.
- Shared compatibility adapters must be behavior-preserving and covered by regression tests.

## Seven-stage execution plan

1. Existing-system audit — complete. Repository architecture inspected; main-branch source and app/game CI both passed.
2. World-generation foundation — in progress. Establish route-frame contract, directed region/transition registries, deterministic world plan and automated invariants.
3. First complete geographic journey — Coast → Desert vertical slice, including route intent, world-anchored shoreline/landforms, ground/vegetation/geology fields, distant landmarks and camera continuity. Then require live visual verification.
4. Expand directed journeys — Desert → Forest, Forest → City, City → Snow and Snow → Coast using the same registries and field systems.
5. Environmental continuity — coordinate elevation, temperature, snow line, snow accumulation, wind, precipitation, visibility, lighting, surface treatment and audio.
6. Long-session and device audit — repeated environment cycles, deterministic seeds, recycling, performance, mobile/desktop and failure recovery.
7. Integration, regression and release — Cup/B&J isolation, full test suite, browser smoke, production build, GitHub Pages deployment and live verification.

## Acceptance standard

A transition passes only when:
- The road visibly and logically travels through the geography.
- Coast, city, mountains and landmarks remain in stable world locations and recede or approach through movement and occlusion.
- Terrain, road, vegetation, structures, skyline and atmosphere tell the same geographic story.
- No environment-package fade, abrupt palette replacement, scenery pop or floating geometry is visible at normal racing speed.
- The road remains readable, fair and interesting.
- Repeated runs are deterministic for the same seed while supporting controlled variation across seeds.
- Streaming remains bounded and Cup/Bump & Jump remain unchanged.

Automated tests and browser smoke cannot certify visual immersion. The player must verify the first complete geographic journey before the remaining journeys are expanded.
