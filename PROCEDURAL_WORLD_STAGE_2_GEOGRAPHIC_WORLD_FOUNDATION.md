# Stage 2 — Geographic World Foundation

**Status:** COMPLETE on architecture/procedural-world-framework; draft PR #204, not merged.  
**Scope:** Deterministic, renderer-independent geographic data. No gameplay integration.

## 1. Stage 2 boundary

Stage 2 produces a deterministic world descriptor and continuous geographic field sampler. It does not render terrain, create Three.js objects, generate roads, switch modes or change gameplay.

The generator requires explicit world bounds. Production bounds must later be supplied by route-capacity and camera-visible-field planning. No map width, map height, tile dimension or render resolution is hardcoded by Stage 2.

The descriptor is data-only and immutable after generation. Rendering, route planning and modes consume it through separate services.

## 2. Implemented module responsibilities

| Module | Responsibility |
|---|---|
| WorldSchema.js | Versioned schema identifiers and stable region/geology index order |
| WorldSeed.js | Normalize world seeds, hash namespace inputs and derive independent deterministic random streams |
| WorldCoordinates.js | Right-handed Y-up metre coordinate convention, normalized/map coordinate conversion and caller-sized macro-cell addressing/bounds queries |
| ProceduralWorldGenerator.js | Build the versioned descriptor, coastline, region cores/footprints, mountain ridge, river, landmarks and generation seed manifest |
| WorldGeographyGraph.js | Compatible region-to-region transition profiles, intermediate landscape sequences and directed reachability |
| WorldFieldSampler.js | Continuous terrain, climate, moisture, water proximity, snow, wind, geology, vegetation and road-suitability fields |
| WorldDescriptorValidator.js | Validate descriptor schema, required region identities, bounds, adjacency graph and core geographic/climate invariants |
| world-generation-check.js | Determinism, multi-seed, coordinate, field and adjacency regression tests |

## 3. Descriptor contract

A generated descriptor contains:
- Schema and generator versions.
- Stable world ID and normalized unsigned 32-bit seed.
- Seed-hash version and domain-separated generation seed manifest.
- Explicit world bounds in metres.
- Coordinate-system identifier.
- Persistent mainland/coastline identity and coastline polyline.
- Mountain-range ridge polyline.
- Primary river polyline.
- Coast, City, Desert, Forest and Snow region identities, each with a stable core anchor and continuous ellipse footprint.
- Stable landmark IDs and world positions.
- Geographic adjacency graph version and compatible transition candidates.
- Required topology metadata, including southern desert and forested mountain/alpine relationship.

Region anchor coordinates are generated from normalized map fractions and transformed into the supplied metre bounds. The normalized topology is seed-deterministic and scale-independent; this does not approve the final production map dimensions.

## 4. Geographic field contract

WorldFieldSampler returns continuous values at any world X/Z coordinate:

| Field | Meaning |
|---|---|
| elevationMeters | Terrain elevation or ocean depth |
| landMask | Smooth land/ocean boundary influence |
| coastDistanceMeters | Distance inland from the generated coastline |
| riverDistanceMeters | Distance to the nearest generated river |
| waterDistanceMeters | Nearest coast/river distance |
| temperatureC | Temperature field using north/south gradient, elevation lapse and deterministic climate variation |
| moisture / aridity | Continuous moisture and dryness suitability |
| snowSuitability | Elevation- and temperature-dependent alpine suitability |
| slope | Terrain gradient magnitude from central finite differences |
| terrainRoughness | Multi-scale geological variation |
| windExposure | Coast, mountain and slope exposure |
| roadSuitability | Preliminary terrain suitability score, not a road acceptance decision |
| vegetationSuitability | Moisture/snow/land suitability for vegetation |
| mountainInfluence | Continuous mountain-range influence |
| regionWeights | Stable order: Coast, City, Desert, Forest, Snow |
| transitionWeight | Remaining influence not owned by a core region |
| dominantRegion | Strongest region identity or transition |
| geologyWeights | Stable order: coastal-sedimentary, alluvial, mountain-igneous, alpine-rock, urban-substrate |

The sampler accepts a caller-owned output object and reuses typed arrays where supplied. Geology weights use the stable order coastal-sedimentary, alluvial, mountain-igneous, alpine-rock, urban-substrate. It does not allocate Three.js objects or depend on the renderer.

The present fields are first-generation macro geography. Road-specific slope limits, drainage feasibility, cut/fill, visibility and curvature are validated by later route-planning stages, not inferred from roadSuitability alone.

## 5. Geographic adjacency

WorldGeographyGraph describes compatible transitions between the five required region identities and the intermediate landscape sequences expected along those transitions.

The graph is bidirectionally traversable only where a reverse landscape/elevation/climate profile is explicitly provided. Its current connectivity check proves topological reachability, not that a road can physically traverse the corridor. Stage 4 must convert these candidates into spatial corridor geometry and road-feasibility proofs.

The test suite enumerates all 60 ordered triples of three distinct environments. This is a geographic graph test only; Stage 4 must independently prove that every event route can be built continuously through the generated terrain.

## 6. Current geographic layout rules

- Coastline and ocean occupy the western side of the map.
- City occupies a coastal/northern lowland.
- Desert occupies the southern map region.
- Forest core occupies a lower mountain flank.
- Snow core is anchored to the mountain ridge at materially higher elevation.
- The generated river descends from the mountain system toward the coast.
- Region footprints overlap smoothly; transitional areas are not forced into a single hard biome label.

The initial generator is intentionally parameterized and conservative. The generated topology is not yet an approved final map composition; the developer top-down map visualization and route capacity solver will review it before route generation.

## 7. Validation and test gates

Automated tests cover:
- Same seed/version/bounds produce identical descriptors.
- Different seeds produce different geographic variation.
- Domain-separated seed streams remain independent.
- All five required region identities and stable landmarks exist.
- Coastline, river and ridge points remain inside the supplied map bounds; the shoreline elevation blends continuously through sea level.
- Desert is south of the city; city is a coastal lowland; the mountain range occupies the eastern interior; forest is on a lower mountain flank; alpine core is north of and materially higher/colder than the forest core.
- Core elevation ranges agree with GeographicRegionCatalog.
- Rotated region footprints remain entirely inside world bounds; persistent landmark/river IDs and the domain-separated generation seed manifest are complete and unique.
- Moisture/aridity, snow, wind, water proximity, slope and road-suitability values remain finite and bounded.
- Region and transition influences normalize.
- Geographic adjacency is connected and all 60 ordered Cup triples have a topological path; ascent and descent landscape sequences are directional and separately validated.
- Macro-cell indexing and clipped bounds are deterministic and accept an explicit cell size rather than imposing a tile size.
- Normalized region topology remains scale-independent across different supplied bounds.
- Invalid descriptors and bounds are rejected.

A 32-seed deterministic invariant sweep is included. It does not replace larger fuzzing, route feasibility or renderer/device profiling.

## 8. Explicit non-goals and deferred decisions

Stage 2 does not approve:
- Final world bounds or map circumference.
- Exact production region footprints or landmark composition.
- Road-network geometry or Endless loop closure.
- Cup event route geometry or transfer distances.
- Full 3D road frames.
- Terrain render tiles, tile dimensions, content density or LOD.
- Streaming/prefetch radius or GPU budgets.
- Any gameplay, vehicle physics, scoring, traffic or Bump & Jump behavior.

These belong to later stages and remain subject to capacity, road-feasibility, renderer profiling and live visual acceptance.
