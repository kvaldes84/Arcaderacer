# Stage 1 — Map-Driven World and Closed-Loop Route Specification

**Status:** Stage 1 design requirement; implementation has not started.  
**Authority:** This document strengthens and clarifies the master plan and the Cup/Endless mode architecture. Where earlier wording described only a world descriptor plus route loop, this specification is the more complete target.

## 1. Product requirement

Arcade Racer must generate a coherent geographic map first, then generate a single continuous racing-road loop through that map.

The generated map must always contain five recognizable geographic identities:

1. Coastline and coastal terrain.
2. City / urban region.
3. Southern desert / arid lowlands.
4. Forested mountain system and foothills.
5. Snowy alpine region, preferably the high-elevation part of the forested mountain system.

The road loop must traverse all five identities and connect them through believable, drivable transition stretches. It must return continuously to its starting point. This is not a sequence of environment packages, a distance-triggered theme carousel, or a scenery ring around an otherwise independent road.

The map is the source of truth for where geography exists. The route is a continuous road path constrained by that geography. The rendered scenery is a streamed representation of the map around the route.

"Map format" here means an authoritative generated geographic map model, not merely a minimap texture or a 2D illustration. A player-facing map/minimap may later visualize the same model, but is not a substitute for it.

## 2. Required layered map representation

Do not implement this as one flat biome label per road segment. The generated world must have several coordinated data layers.

### 2.1 Macro geographic map

A deterministic, bounded world-space map with a defined coordinate system and scale. It describes:

- Landmass boundary and coastline geometry.
- Ocean / water bodies and shore distance.
- Terrain elevation and slope.
- Mountain ridges, valleys, passes and foothills.
- City footprint, urban core, suburbs and outskirts.
- Desert / arid lowland footprint.
- Forest and alpine elevation/climate bands.
- Climate, exposure and precipitation fields.
- Natural and constructed landmarks.
- Road suitability / exclusion information.

The map may be stored as a hybrid of vector features (coastline, region boundaries, roads, landmarks, city geometry) and sampled fields (height, slope, climate, moisture, region influence). Choose grid resolution and field representation after measuring the intended world scale and browser memory/performance. Do not prematurely commit to a huge dense heightmap.

### 2.2 Geographic region model

Regions are spatial areas with identity, properties and overlapping transition influence—not mutually exclusive labels assigned to route distance.

Each region has:
- Stable region ID and world-space footprint.
- Geographic type and environmental profile.
- Elevation, climate, moisture, vegetation and exposure ranges.
- Core area and transition influence areas.
- Compatible neighboring region types.
- Road suitability constraints.
- Asset/landmark families and density rules.

A point may be influenced by multiple regions inside a transition corridor. Core region identity must still be unambiguous enough to select the dominant environment presentation.

### 2.3 Region connectivity graph

Generate and validate a graph of geographic regions and their feasible connectors. Edges represent real geographic transition corridors with:
- Start/end spatial anchors.
- Corridor geometry and width.
- Elevation and grade envelope.
- Environmental progression.
- Road-building feasibility.
- Required intermediate ecological/geographic zones.
- Stable IDs and deterministic seeds.

The graph must enforce plausible adjacency. Example intended relationships include:
- Coast ↔ dunes/coastal scrub ↔ dry foothills ↔ desert.
- Coast ↔ coastal suburbs ↔ city.
- City ↔ outskirts ↔ forest foothills.
- Forest ↔ alpine forest ↔ snow.
- Snow ↔ forested descent ↔ foothills.
- Desert ↔ arid lowlands/coastal drylands ↔ coast.

These are transition families, not hard-coded fixed maps. Generation may vary their shapes, lengths and exact placement while respecting the world identity and connection constraints.

### 2.4 Road corridor suitability layer

The map must identify where a road can plausibly and safely be built. This is separate from the scenery region graph.

It considers:
- Maximum sustained and local grade.
- Maximum curvature and curvature change.
- Road cut/fill and embankment needs.
- Water crossings, cliffs and unstable slopes.
- City street/highway corridors.
- Mountain passes and valley routes.
- Required shoulder / barrier clearance.
- Minimum separation from impossible terrain or excluded zones.

The route planner must not solve an impossible route by distorting terrain, flattening the mountain, moving the coastline, or violating the region layout after the fact.

## 3. Single closed-loop road route

The route is generated as one continuous closed circuit embedded in the map.

### 3.1 Topological requirement

The route must visit the core areas of all five required environments, linked by explicit transition corridors, then return to its start. It may pass through a region more than once when geography requires it—for example, forest on mountain ascent and descent. It must not skip a required environment or jump between disconnected environment packages.

A plausible high-level traversal is:

Coastal region → coastal city approach → city → urban outskirts → forest foothills → forest mountain ascent → snowy alpine summit → forest mountain descent → dry foothills → southern desert → arid coastal lowlands → coastal region.

This is a topology example, not a fixed authored track. The generator may vary route order where a valid geographic layout supports it, but every generated loop must be a valid continuous cycle through all five required environment identities.

### 3.2 Geometric route representation

Represent the route as a closed world-space centerline with a stable route parameter. It must support:
- Position X/Y/Z.
- Unit tangent.
- Lateral normal.
- Grade / vertical tangent.
- Curvature and curvature derivative.
- Road width and local road profile.
- Surface and drainage metadata.
- Region and transition-corridor association.
- Stable route segment / landmark references.

Use a spline or equivalent continuous representation, but do not assume a spline alone makes a road drivable. Validate sampled geometry against map elevation, slope, curvature, grade changes, road width, terrain clearance and roadside safety envelopes.

### 3.3 Loop closure

At the closure seam, the following must be continuous within explicit tolerances:
- Centerline position.
- Tangent / heading.
- Lateral frame orientation.
- Elevation and grade.
- Curvature and curvature change.
- Road width, cross-section, surface and markings.
- Terrain and roadside geometry.
- Environmental composition and streaming identity.

The loop seam must not be visually or physically identifiable during normal driving. Prefer placing closure within a natural connector or broad transition zone rather than at a biome boundary or conspicuous landmark.

The world-space route parameter is periodic over loop length. The simulation route station is not: it increases monotonically forever. Distance scoring, difficulty, traffic scheduling and time-based gameplay must not reset at the seam. No finish line, lap counter, forced stop, teleport or lap reset is implied.

## 4. Transition stretches are first-class route geography

A transition is not a timed fade or an environment switch. It is a section of the map and route with its own geometry and landscape composition.

Every connector must specify:
- Geographic origin and destination regions.
- A transition corridor in map space.
- A plausible landscape sequence.
- Minimum/target travel length chosen from scale, camera readability and gameplay pacing.
- Terrain/elevation change.
- Road geometry and driving rhythm.
- Vegetation, rock, water, structures and landmark progression.
- Weather/climate progression where applicable.
- Asset density and spatial placement progression.

Environmental blending occurs through spatial coexistence, terrain, occlusion, density and asset distribution. Do not fade the outgoing biome away or fade the incoming biome in as a substitute for geography. A coastline remains world-anchored; it recedes or is occluded because the road turns inland, not because a timer reduces its opacity.

The transition should be recognizable as a real journey: the player sees the destination landscape ahead, passes through intermediate terrain, and leaves the previous landscape behind.

## 5. Route planner: two-level optimization

Do not ask a local road-pattern generator to invent the entire route.

Use two coordinated planning levels:

**Macro route planner**
- Chooses a valid path through the generated region graph.
- Ensures all five core environments are visited.
- Selects feasible passes, valleys, urban corridors and coastal corridors.
- Creates a closed route topology on the geographic map.
- Optimizes geographic coherence, route length, transition quality and route variety.

**Micro road-shape planner**
- Creates the actual driving line within the macro corridor.
- Uses road-pattern grammar for straights, sweepers, S-bends, chicanes and elevation changes.
- Conforms to map elevation and road feasibility.
- Optimizes driving rhythm and visibility while respecting road safety and geometry limits.
- Cannot cross region boundaries arbitrarily or override terrain constraints.

Road patterns are therefore subordinate to geography, but geography is designed to support compelling arcade racing.

## 6. Mode behavior on the shared map and route

All modes use the same generated map, region data, world-coordinate model, route geometry services and world streaming/presentation framework. Modes do not own separate environment engines.

### Endless
- Uses the complete generated closed-loop route through all five environments.
- Travels indefinitely; world-space route samples repeat, simulation station does not.
- Stable geography and landmarks remain in the same world locations on every return.
- Eligible traffic/road encounters may vary deterministically by traversal index without relocating the world.

### Cup
- Uses the same generated world and same loop/route data.
- Each of the three heats may be assigned a distinct environment/region intent under the existing no-repeat selection rule, subject to the finalized Cup route plan.
- A heat remains in its selected environment while elimination is active.
- When RaceDirector resolves the sole winner and emits the authoritative heat-end event, the Cup adapter advances the event to the next heat's selected region through the shared geographic connector.
- The next heat must not simply load another fixed environment package. The connector is an actual portion of the same map and continuous route.
- Cup uses deterministic event-specific continuous paths assembled from the shared road network. This preserves all 60 possible ordered triples of three distinct selected environments without forcing the event to follow the canonical Endless loop order. The alternate connectors are planner options, not player-choice forks. Each selected region supplies its own continuous heat core; connector travel is excluded from heat marker distance.
- Preserve the three-heat event, five-racer roster, elimination, rankings, points, tie-breaks, standings and deterministic restart behavior.

### Bump & Jump
- Uses the same geographic map and route coordinate / presentation foundation.
- Its special road geometry, hazards, enemies, jump and collision rules remain mode-owned.
- It may select a suitable route section or constrained region; no Cup elimination flow or Endless pacing is imposed.

## 7. Cup route strategy — decision recorded

The selected design is a deterministic event-specific route assembled from the same generated world and connected road network used by Endless.

A single fixed loop order is not sufficient because Cup selects three distinct environments from five without replacement and the selected order may not match the Endless loop order. Restricting the selection to cyclic order would change the established selection behavior. Instead, the generated region/connector graph must provide a feasible path for every ordered triple of distinct environments (5P3 = 60).

The planner may route through compatible intermediate regions where no direct connector exists. Those alternatives are internal route-planning choices, not player-choice forks. The active event receives one continuous route with stable segment IDs and no discontinuous handoff.

The player completes each selected environment's qualifying heat core. After the heat ranking screen, the player drives the unscored connector leg to the next core. Heat-local distance and elimination markers begin only at the next core entry. Do not change elimination timing to make the map work.

## 8. Map and route visualization for development

Create a developer-side map inspection representation driven by the same generated world data:
- Top-down world map with coastline, elevation contours or bands, city, forest, snow, desert, region boundaries and route.
- Transition corridors clearly identified.
- Route direction and closure seam.
- Landmark positions and IDs.
- Optional overlays for grade, curvature, road suitability and region influence.

This is a diagnostic/authoring visualization, not a gameplay substitute. It must make it possible to inspect whether the generated world and route actually satisfy the design before expensive scenery is rendered. It must not be a hand-authored diagram disconnected from the generator.

A player-facing map/minimap is a separate UX feature and can be considered later.

## 9. Stage 1 acceptance criteria

Stage 1 is not complete until the design specification and test plan include:

1. A concrete map coordinate system, map extent/scale selection method and layered representation.
2. Deterministic world seed/schema ownership.
3. Region footprints, region influence fields and compatible-neighbor graph.
4. Required five-region geography and plausible relative placement (coast, city, southern desert, forested mountain, alpine snow).
5. Road corridor suitability and feasibility constraints.
6. Macro route planner and micro road-shape planner responsibilities.
7. One closed loop traversing all five regions, with explicit connector stretches.
8. Numeric geometry and terrain closure tolerances.
9. Recorded Cup route strategy and transfer lifecycle, with route-feasibility tests for all 60 ordered selections.
10. Endless repeated traversal tests with monotonic station and no seam, teleport or cumulative drift.
11. Bump & Jump shared-foundation integration boundaries.
12. Developer top-down map inspection visualization tied to real generated data.
13. Performance/memory budgets and profiling methodology based on actual browser/device measurements.
14. Migration and rollback plan for current station-Z road system, fixed-environment Cup, distance-rotating Endless and B&J road provider.

## 10. Non-goals and safeguards

- Do not create a conventional open-world free-roam game; the map exists to support a coherent racing route.
- Do not render the entire high-detail world at once; stream detail around the player.
- Do not flatten terrain to accommodate arbitrary roads.
- Do not use biome opacity fades as the primary transition.
- Do not make all modes share identical pacing or gameplay rules.
- Do not make the route a small scenery loop that repeats visibly.
- Do not introduce random invalid region adjacency.
- Do not modify Cup scoring/elimination, B&J hazards/jump, physics or approved vehicle handling as a side effect.
- Do not implement map generation before the architecture, route feasibility strategy and acceptance tests are approved and complete.
