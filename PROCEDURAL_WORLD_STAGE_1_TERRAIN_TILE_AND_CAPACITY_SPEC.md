# Stage 1 — Route Capacity, Terrain Constraints, Tile Taxonomy and Visibility Specification

**Status:** Stage 1 design specification; implementation has not started.
**Applies to:** Shared procedural world, Endless loop, Cup event routes and future world expansions.

## 1. Correct the map-scale decision

The earlier 10–12 km map-width and 24–30 km loop suggestion is withdrawn as a locked recommendation. It was not derived from Cup's actual minimum environment-route requirement or the full transition corridor plan.

Map extent must be derived from the route's required content and the geographic area needed to make that route believable. Road circumference and map width are related, but neither can be selected independently.

Sizing must include:
- Minimum playable road length inside every environment eligible for a Cup heat.
- Entry/exit approach and environmental transition corridors.
- Additional road length for mountain ascent/descent, city approaches, coastal setbacks, desert formations and route rhythm.
- Non-road geography needed to frame the route: ocean, beaches, dunes, cliffs, valleys, forested slopes, ridgelines, alpine bowls, city districts and distant terrain.
- Road-free areas that remain visible from the road and camera, not merely empty map padding.
- Landmark placement, sightlines, occlusion and the camera's actual forward/side visibility envelope.
- Route closure and additional road network needed by future Cup event plans.

The map boundary must include the complete visual field around the route, with margin for terrain, horizon silhouettes, camera elevation and streaming prefetch. It must not be sized solely from road circumference.

## 2. Cup-driven minimum road capacity

The current Cup ruleset has five racers, three heats and five elimination markers. Its aliveAfterMarker sequence is [5, 4, 3, 2, 1], and markers are one game mile apart. RaceDirector ends the heat when the final configured marker resolves with one racer remaining.

Therefore, under current rules, a heat needs at least five marker intervals:
- 5 × 1,609.34 m = **8,046.7 m** of marker-to-marker race progression.
- This is a ruleset-derived minimum, not a guess based on average play time.
- Start staging, countdown, lead-in, post-marker runout and connector travel are additional.
- The selected environment must remain geographically dominant and recognizable for the entire active elimination section. A transition corridor must not consume its required core-environment distance.

Because any of the five environments may be selected for a three-heat Cup, every environment core must be capable of hosting at least one full current-format heat unless the product later deliberately changes selection rules.

The capacity model must be data-driven:
requiredHeatLength = markerCount × markerInterval + configuredLeadIn + configuredRunout.
Marker count, interval, lead-in and runout must come from event/ruleset data, not constants embedded in map generation.

The global loop must allocate each eligible region enough continuous road length for its maximum supported heat profile. The map generator validates this allocation before accepting a world seed.

## 3. Transition corridor capacity

Transition lengths are not one universal constant and must not be reduced to an opacity blend or arbitrary timer.

Each connector has a typed landscape sequence and route-distance envelope. Its length is selected from:
- Geographic origin/destination pair.
- Required intermediate landforms/ecological zones.
- Elevation change, slope and drainage.
- Camera visibility and time needed for the destination landscape to become legible.
- Road rhythm and driving pacing.
- Landmark approach/pass/recede composition.
- Weather and climate progression.
- The requirement that transitions feel like a real journey rather than a quick scenery swap.

The prior Coast-to-Desert discussion used approximately 2,414 m / 1.5 miles as a gameplay pacing target for that particular transition concept. It is not a universal scientific or engineering constant. Other pairs—such as city-to-forest or forest-to-alpine snow—need their own corridor profiles and validated lengths.

The capacity estimator sums actual generated connector lengths between required region cores. It also reserves sufficient transition landscape width on both sides of the road; a long connector with no visible intermediate geography is not a valid transition.

For Cup, connector travel occurs at the heat lifecycle boundary, after the authoritative heat-winner event and the agreed results/presentation flow. Connector distance is not counted toward the next heat's elimination-marker intervals. The same physical corridor belongs to the shared world and may be traversed by Endless.

## 4. Road and terrain constraint framework

Use context-sensitive constraint profiles rather than one global fixed road rule. A profile is selected by road class, region, terrain class and gameplay intent. Each profile has hard geometry/feasibility bounds and softer style targets.

### 4.1 Road classes

Initial classes:
- Coastal highway / cliffside road.
- Urban arterial / boulevard.
- Urban outskirts / suburban connector.
- Forest valley road.
- Mountain ascent / descent.
- Alpine pass.
- Desert highway / canyon road.
- Transition connector.
- Special structures such as bridges and tunnels.

Each class defines allowable width, shoulder treatment, grade, crossfall, banking, curvature, sight distance, roadside envelope and surface treatment. Profiles inherit shared defaults and override only justified properties. New classes are data additions, not branches scattered through renderers.

### 4.2 Grade and vertical geometry

Retain the accepted initial envelope as a provisional baseline:
- Sustained grade target: approximately 6–8% maximum.
- Short exceptional grade target: approximately 10–12%, only where terrain and presentation justify it.
- These are game-design constraints to validate, not universal real-road standards.

Also validate:
- Maximum grade-change rate and vertical-curve smoothness.
- Crest/sag vertical-curve radius and camera sightlines.
- Terrain slope separately from road grade. A steep hillside may sit beside a gently graded road; it must not force the road to inherit the hillside slope.
- Explicit cut/fill and retaining-wall policy. Do not flatten large terrain areas to satisfy road geometry.
- Crossfall and drainage continuity, including transitions through banked curves.
- Road-to-terrain clearance; no floating, buried or intersecting road sections.

### 4.3 Curvature and driving dynamics

Curvature limits must be speed-aware. Validate lateral acceleration using a = v² / R with the game's actual speed range and desired arcade response. Do not set a final minimum radius until route-frame and speed-profile profiling are complete.

Validate curvature and curvature derivative, entry/exit transition lengths, heading and lateral-frame continuity, compound/reverse curves, S-bend spacing, sight distance, camera anticipation, horizon readability, passing width and roadside safety envelopes.

Road-pattern grammar (straights, sweepers, S-bends, chicanes, hairpins and elevation sequences) is constrained by the macro corridor. A pattern that cannot fit the terrain or visibility envelope is rejected or regenerated.

### 4.4 Width, cross-section and banking

Retain the existing 22 m road width as the compatibility baseline, not an immutable width for every future road class. Support profile-driven width variation where justified, with smooth transitions and explicit minimum passing clearance.

The road cross-section defines lanes, shoulders, barriers/guardrails, drainage, surface crown/crossfall and edge treatment. Banking is bounded and blended smoothly; it cannot create discontinuities in road frames or vehicle placement.

### 4.5 Terrain feasibility and roadside envelopes

For each candidate route sample, test the full road corridor plus shoulders and safety clearance—not only the centerline. Evaluate terrain slope/roughness, cliff/water setback, cut/fill volume proxy, embankment height, rock outcrops, unstable slopes, drainage crossings, bridge/tunnel feasibility, landmark/structure collision envelopes, visibility obstruction and roadside recovery space.

A route candidate that fails hard constraints is rejected. Soft constraints contribute to route scoring. The generator may choose another valley, pass, region corridor or road pattern; it must not deform the map beyond its geographic design limits.

## 5. Tile system: geographic cells are not biome objects

Do not make each map tile one mutually exclusive biome object. A spatial tile is a coordinate/addressing and streaming unit. Its content is composed of independently described layers and feature sets.

A tile can contain terrain, vegetation, rock, water, structures, landmarks and infrastructure simultaneously. Region influence fields determine suitability and density; they do not force every tile into one hard biome category.

Separate:
1. World map cells: lightweight deterministic geographic data and feature references covering the full map.
2. Terrain render tiles: ground surface meshes/LODs derived from elevation, slope, geology and region fields.
3. Content layers: vegetation, rock formations, buildings, water/coast, snow, props, landmarks and infrastructure.
4. Road tiles/segments: road mesh and road-attached elements, addressed independently from terrain tiles.
5. Atmospheric/visibility layers: fog, weather, wind, precipitation, distant silhouettes and sky composition.

Road and terrain tile boundaries must not be forced to align. The streamer resolves their overlap through stable world coordinates.

## 6. Tile taxonomy and suitability

Composable content families include:
- General terrain / lowland.
- Coastal beach, dunes, scrub, cliff and headland.
- Ocean, shoreline, estuary and inland water.
- Desert scrub, dunes, mesa, canyon and exposed rock.
- Forest floor, woodland, dense forest, montane forest and subalpine forest.
- Alpine rock, snowfield, ice where appropriate and snow-covered forest.
- City core, commercial/residential/industrial districts, suburbs and urban fringe.
- Foothills, valleys, ridgelines, mountain slopes and passes.
- Transition mosaics combining compatible neighboring content.
- Landmark zones and large set-piece footprints.
- Roadside infrastructure and utility corridors.

The taxonomy is extensible through data-driven content descriptors. It does not imply every family needs a unique mesh renderer. Shared renderers may consume different profiles, geometry recipes, materials and placement rules.

Every content family needs geographic suitability rules (elevation, slope, climate, moisture, geology, water distance, region influence), compatible/prohibited neighbors, density and spacing ranges, asset references, LOD/impostor policy, collision/occlusion behavior, shadow policy, deterministic seed namespace, measured resource cost and a lower-quality fallback.

## 7. Tile profiling and budgets — mandatory before locking tile dimensions

No tile size, density, view radius or content budget is approved until representative tile profiles have been measured in the actual Three.js/WebGL renderer on target desktop and mobile browsers.

Build a repeatable profiling harness that generates/renders controlled tiles in isolation and representative neighborhoods. Profile at least:
- Empty/lowland terrain.
- Coast/beach/dunes/cliffs/water.
- Desert/mesa/canyon.
- Forest at low, medium and dense canopy.
- Mountain slope/rock and alpine snow.
- City residential, commercial and dense downtown.
- Transition mosaics.
- Landmark/set-piece tiles.
- Mixed worst-case neighborhoods (city edge plus trees; forested mountain plus rock/snow; coastal cliff plus water/props).

Record for each tile type and LOD:
- CPU generation time and peak generation allocation.
- Geometry vertex/index counts and bytes.
- Material and texture count/bytes.
- Draw calls and submitted triangles.
- Visible object/instance count.
- Shadow-casting object count and shadow cost.
- GPU frame time where measurable; total frame time separately.
- Heap growth, GPU resource growth and disposal/reuse behavior.
- Tile activation latency and worst-frame hitch.
- Cost under low/medium/high quality profiles.

Profile isolated tiles and camera-visible neighborhoods. Costs are not purely additive: material sharing, instancing, overdraw, shadows, transparency and occlusion change combined cost. Worst-case views must include non-road tiles filling the camera field, not only the road corridor.

Use results to choose base terrain tile dimensions and hierarchical LOD subdivision, macro-field sampling resolution, content-cell density, streaming radius/prefetch distance, per-family instance/geometry budgets, shadow distance/caster limits, distant representation thresholds and quality-tier fallbacks.

A candidate tile size (for example 128–256 m) may be used in prototypes only. It is not a locked production size until profiling proves it suitable. Terrain resolution should adapt to curvature, slope and screen-space error rather than use a uniformly dense grid.

## 8. Camera-visible world rendering and streaming

The world map is generated as deterministic data for its full extent, but detailed rendering is limited to what can contribute to the camera image.

Visibility pipeline:
1. A spatial index identifies tiles intersecting the camera's forward visibility envelope plus prefetch margin.
2. Frustum tests reject tiles outside the camera view.
3. Distance/LOD selection chooses detailed terrain, simplified terrain, impostor or horizon representation.
4. Conservative terrain/landform occlusion suppresses content genuinely hidden behind nearer terrain where safe.
5. Renderer-level object frustum culling remains enabled for subobjects.
6. Road, terrain and content layers activate independently so a visible road-free tile still renders its terrain and geography.

Do not use road proximity as the visibility criterion. A tile without road must render whenever it is in the relevant camera field and contributes visible land, water, skyline, mountain, city, vegetation or landmark geometry.

Do not rely on camera frustum alone for streaming: prefetch tiles ahead of the vehicle using speed, camera direction, turn curvature and expected route. Retain recently visible tiles briefly to prevent popping when the camera sways or looks through bends. Release/recycle only when outside visibility and prefetch safety envelopes.

Use hierarchical LOD and screen-space error. Distant mountains, skylines, coastlines and large landmarks need stable low-cost representations. Near-camera terrain and objects receive detail. Tile transitions must avoid cracks, silhouette popping, abrupt vegetation cutoffs and visible LOD changes.

Occlusion must be conservative. Do not hide a visible mountain or valley because it has no road connection. Avoid expensive per-object GPU occlusion queries unless profiling proves their value; use terrain/sector visibility and coarse occlusion first.

## 9. World sizing and acceptance calculation

For each generated world, calculate and store a route-capacity report before rendering:
- Road-loop circumference.
- Road length within each required environment core.
- Every transition connector's length and intermediate landscape sequence.
- Cup-compatible heat capacity per region.
- Additional route length for approach/runout and event connectors.
- Road-free visible land area by region and tile family.
- Camera-visible tile count by distance/LOD tier.
- Estimated content counts and profile-based cost.
- Route closure and geographic boundary margins.

World generation fails validation if any required environment cannot host the configured Cup heat profile, if a connector is too short to express its landscape sequence, if the road loop cannot close, or if the camera-visible map field lacks adequate non-road geography.

Total loop length is derived from:
sum(environment core lengths) + sum(required connector lengths) + route closure/rhythm allowance.
Map extent is derived from the route's spatial footprint plus visible geography and safety margins. No fixed ratio between map width and road circumference is assumed.

## 10. Acceptance tests

Stage 1 must define tests for Cup capacity, ruleset-driven recalculation, connector landscape identity, tile composition, tile suitability, deterministic placement, road-free camera visibility, off-frustum detail culling, safe occlusion, high-speed streaming/prefetch, LOD cracks/popping, measured desktop/mobile performance and bounded memory over repeated loop traversals.

## 11. Explicit non-goals

- Do not render all detailed tiles across the map simultaneously.
- Do not render only road-adjacent tiles.
- Do not use one biome label to decide all tile content.
- Do not lock tile size from the old 120 m road segment length.
- Do not choose map extent from speculative loop duration alone.
- Do not use a dense full-world heightmap before memory/performance analysis.
- Do not hide visible road-free geography to save performance; use LOD and representation changes instead.
