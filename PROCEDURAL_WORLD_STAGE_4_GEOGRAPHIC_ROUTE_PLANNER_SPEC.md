# Stage 4 — Geographic Macro Route Planner Specification

**Status:** IN PROGRESS — Stage 4A contracts, Stage 4B spatial core/connector network and Stage 4C closed-loop assembly are implemented on `architecture/geographic-route-planner`, based on Stage 3 integration commit `dc8371c4718f78f3ae16e4d5d55c3495c6816025`. Stage 4D multi-seed quality profiling remains.  
**Scope:** Convert the deterministic Stage 2 geographic descriptor into a validated, deterministic road-corridor network and a canonical Endless loop. This stage produces route data only; it does not activate a new route in Cup or Endless gameplay.

## 1. Verified starting architecture

- `ProceduralWorldGenerator` creates a versioned immutable world descriptor with explicit caller-supplied bounds, coastline, mountain ridge, river, five environment core footprints, landmarks and deterministic seed namespaces.
- `WorldFieldSampler` provides continuous elevation, slope, land/water, climate, moisture/aridity, snow suitability, roughness, wind exposure, road suitability and five core-region influence weights at any world X/Z coordinate.
- `WorldGeographyGraph` declares compatible region-pair transitions and intermediate landscape intent in both directions. It establishes graph connectivity, not physical road geometry.
- `GeographicRegionCatalog` defines intermediate region elevation/ecology profiles. Those profiles are currently semantic constraints, not independently placed terrain polygons.
- `RoadFrameTable` can consume a sampled 3D centerline and build the authoritative rotation-minimizing frame. `RoadPatternEngine` remains a local road-rhythm generator and must not determine world topology.
- `WorldPlan` is a distance-based environment-cycle prototype. It is not a geographic route planner and must not be used as the authority for the generated world route.
- No production map bounds, route circumference, planning grid resolution, tile size, renderer budget or minimum curvature radius is approved.

## 2. Planner ownership and output contract

Add a renderer-independent route-planning layer under `src/world/`. It consumes:
- immutable world descriptor;
- `WorldFieldSampler`;
- geographic adjacency graph and intermediate region profiles;
- explicit planner configuration and route/ruleset requirements;
- deterministic route seed.

It produces an immutable, versioned `WorldRouteNetwork` containing:
- world identity, planner version and seed;
- named region-core corridors with entry/exit portals, centerline samples, length, elevation/grade statistics and region-dominance evidence;
- five region-core corridors with four deterministic portal-axis candidates per region, plus up to 20 directed Cup connector alternatives; every selected corridor retains typed transition intent, centerline samples, sampled landscape/elevation profile and feasibility report;
- a shortest feasible directed transfer path for every ordered region pair, preferring a direct connector and using intermediate core/connector sections only when a direct connector is unavailable or longer;
- all 12 unique Endless cycle orders enumerated and attempted in deterministic geometric-lower-bound order until the first cycle-specific connector set passes topology checks;
- a canonical Endless loop assembled from five region cores and a separate five-connector set that is isolated from Cup transfer alternatives;
- route capacity report and rejection diagnostics;
- deterministic content/route seed namespaces for downstream micro-road, scenery and encounter systems.

No Three.js objects, renderer state, UI state or mode lifecycle belongs in this planner.

## 3. Topology and mode requirements

### Shared route network
- Build one shared road network for the generated world.
- Region-core corridors must be continuous and independently addressable.
- The directed connector graph is deterministic and geographically feasible. The planner attempts all 20 ordered region transfers; a failed direct corridor may be replaced by a shortest feasible path through valid intermediate connector/core sections.
- All 20 ordered region pairs and all 60 ordered three-region Cup selections must resolve through the generated directed graph. A direct connector is preferred when it is the shortest feasible transfer; intermediate core sections remain unscored and do not consume the next heat's marker distance.
- Cup transfer alternatives and the Endless cycle connector set are planned independently. Crossings between inactive Cup alternatives must not invalidate the Endless loop; only the selected Endless cycle's five connectors are subject to its closed-loop topology audit.
- All 12 unique Endless cycle orders are enumerated; candidate connector sets are attempted in deterministic lower-bound order until the first fully feasible, non-intersecting set is found. That selected cycle is passed to the loop assembler for definitive full-loop join, capacity and seam checks. Rejected attempted-cycle reasons are retained in diagnostics.
- The planner does not implement Cup heat lifecycle or score/marker logic. Those remain later mode-adapter responsibilities.

### Endless
- Select one canonical continuous closed loop through Coast, City, Forest, Snow and Desert using only validated core and connector corridors.
- Route order may be selected deterministically from valid geography; it must not be hardcoded as a distance-driven environment carousel.
- Loop spatial parameter wraps at circumference; the eventual simulation station remains monotonically increasing and is not reset here.
- The loop must close in position, tangent, frame orientation, grade, curvature and road profile. Frame-level closure is validated by Stage 3 `RoadFrameTable` when the assembled route is sampled into its table.
- No finish, lap reset, teleport or forced stop is introduced.

### Cup route assembly
- A route request accepts three unique selected environment IDs and an event seed.
- It composes the selected core sections in the requested order using the shortest deterministic transfer paths through the shared directed network.
- Direct connectors are preferred when shorter and feasible. If a transfer must use intermediate regions, those connector/core sections remain unscored and never count toward the active heat's marker/elimination distance.
- Transfer distance is reported separately from active heat-core distance so excessively long geographic transfers can be identified during route profiling.
- This stage provides deterministic route data only; Stage 6 connects it to the existing result-screen/transfer/heat lifecycle.

### Bump & Jump
- No B&J route activation or gameplay change in Stage 4.
- The planner may expose shared route data in a future stage, but B&J road pieces, hazards, enemies, jump, collision and destruction remain isolated until a separately validated Stage 6 adapter.

## 4. Geographic corridor construction

Use a deterministic spatial path planner over the generated world fields, not a straight-line interpolation between region centers.

The path search must:
- stay within world bounds and on traversable land;
- account for land mask, slope, elevation, roughness, road suitability, water/river proximity and region/transition intent;
- prevent diagonal corner-cutting through blocked cells;
- use direction-aware costs where the connector intent specifies ascent/descent or climate progression;
- retain stable waypoint and corridor IDs derived from world identity, endpoint IDs, planner version and seed namespace;
- produce a path whose sampled terrain elevation and longitudinal road grade can be validated independently.

Intermediate region catalog entries are ecological/landform intent. Until Stage 5 creates richer spatial region fields and terrain presentation, the route planner must not claim that a catalog name is a separately generated polygon. Instead it records both the intended intermediate sequence and the actual sampled continuous field profile along the corridor.

Use explicit planning-cell, route-sample and frame-sample resolutions supplied by planner configuration. Frame samples may be finer than route corridor samples, never coarser. Core/connector join blend length is explicit and must span at least two frame samples. It is not a render-tile dimension and must not be treated as one. Stage 4B's network regression currently uses a 1,000 m planning cell and 500 m output sample on a 120 km × 120 km fixture only; these values are test inputs, not production defaults. Profile alternative resolutions against route quality, generation time and memory before selecting any production default.

## 5. Region-core road capacity

The current Cup ruleset requires 8,046.70 m of continuous marker-to-marker race progression in each selected environment. The planner must validate that every one of the five environment cores can host at least that much continuous road.

- A core route must remain recognizably inside its intended environment core for the entire required heat interval.
- Do not count transition connectors, detached patches or disconnected segments toward core capacity.
- Core entry/exit portals must connect to the shared network without a discontinuous heading or grade jump.
- If the supplied world bounds or generated geography cannot provide the required core capacity, reject that world/route plan with a specific capacity report. Do not silently shrink Cup rules, shorten the core, flatten terrain or expand bounds behind the caller's back.
- Core-route shape may use deliberate region-appropriate macro geometry (coastal sweep, urban arterial, desert traverse, forest mountain climb/descent, alpine pass), but it must remain within measured road/terrain constraints.

## 6. Road and terrain feasibility

Planner configuration must expose versioned, explicit limits for:
- sustained and exceptional longitudinal grade;
- minimum water/river clearance;
- minimum centerline separation from unrelated road corridors, with join exemptions permitted only when both candidate and existing-road segments are inside the matching endpoint blend envelope;
- minimum road suitability;
- maximum terrain slope/roughness penalty;
- maximum path curvature and curvature-change policy once supported by measured game-speed/camera constraints;
- required region dominance/weight threshold;
- connector and core minimum/maximum length policy.

Current design targets of roughly 6–8% sustained grade and 10–12% short exceptional grade remain provisional. The planner must report actual values and reject violations according to the active configuration. Do not silently promote provisional targets into universal engineering facts.

Curvature speed/radius limits remain provisional until current speed profiles, camera framing and steering response have been profiled. Stage 4 may measure and report curvature distributions, but must not lock an arbitrary minimum radius. The current corridor search reports curvature but does not yet reject by a minimum-radius rule.

Road separation is an explicit planner configuration input, not a universal hardcoded production value. Test fixtures may supply a provisional value to exercise topology checks, but production configuration must be selected from road cross-section width, shoulders, roadside envelopes and measured geography. Connector-to-core endpoint joins are treated as paired spatial/station envelopes; a route must not be allowed to cross a core simply because the core segment is near one endpoint while the candidate segment is far from its corresponding portal.

## 7. Determinism and failure policy

- Same world descriptor, planner version, configuration, route request and seed must produce byte-equivalent route identity and equivalent sampled path data.
- Independent seed namespaces must isolate core shape, connector search tie-breaking and loop-order selection.
- Invalid configuration, missing graph edge, blocked corridor, insufficient region capacity, route self-intersection beyond policy, out-of-bounds samples or failed loop closure must produce a structured rejection report.
- Never fall back to a straight line through water/steep terrain just to return a route.
- Never return a partially feasible network as valid.
- Rejected seeds may be regenerated by the caller using an explicit seed-attempt policy; planner code must not mutate the supplied world.

## 8. Route capacity and quality report

Every accepted network reports:
- total canonical loop circumference;
- selected loop region order;
- road length inside each environment core;
- each connector's length and intermediate intent;
- per-section minimum road suitability, water clearance, elevation change, maximum/sustained grade and curvature distribution;
- core-capacity pass/fail for the active Cup ruleset;
- loop closure position/tangent/frame and road-profile seam status;
- route sample count and planning resolution;
- planner generation time and search expansion counts where measurable;
- rejected candidate reasons.

Road-free visible geography, tile counts, LOD, active object counts, GPU cost and streaming budgets are Stage 5 profiling outputs, not fabricated by this planner.

## 9. Staged implementation and self-audit

### Stage 4A — Feasibility model and route contracts
- [x] Define versioned planner configuration, Cup route request and capacity report contracts in `src/world/WorldRoutePlannerContracts.js`.
- [x] Add Cup heat requirement derivation from marker count/interval plus explicit lead-in/runout.
- [x] Add deterministic enumeration of the 12 unique five-region Hamiltonian cycle orders (rotation/reverse duplicates removed); geometric distance is only a lower-bound ranking, not a feasibility claim.
- [x] Add validation of all 60 ordered Cup triples against the directed geographic connector graph.
- [x] Add core-capacity report with per-region deficits and explicit rejection.
- [x] Complete CI validation for route contract, all 60 Cup triple, cycle enumeration and capacity tests.
- [x] Add structured route corridor errors and versioned network identity.
- Test explicit bounds, five-core capacity, ordered Cup triples and rejection of undersized worlds.
- Do not yet activate generated routes.

### Stage 4B — Spatial connector and core path search
- [x] Build deterministic traversability/cost grid from land mask, road suitability, slope, roughness, water clearance and region influence fields.
- [x] Implement deterministic A* with seeded tie ordering, diagonal corner-cut prevention, elevation/climate intent preferences and a hard search-expansion budget.
- [x] Simplify and resample paths only where continuous field revalidation confirms feasibility.
- [x] Generate five continuous region-core corridors, trying four deterministic portal-axis orientations per region and retaining the selected portal metadata.
- [x] Generate all 20 directed connectors and record their intermediate-region intent plus actual sampled elevation, climate, region and road-quality profiles.
- [x] Reject insufficient Cup core capacity before connector generation; attempt all 20 directed transfers, preserve feasible connector alternatives, and reject the network only when the resulting directed graph cannot resolve every ordered region pair.
- [x] Test full network capacity on an explicit 120 km × 120 km fixture and verify a deliberately undersized fixture is rejected. These are test bounds/resolution only, not production selections.
- [x] Complete current-head Source validation for network search and capacity behavior.
- [x] Complete App/game regression and Chromium smoke for the current route-only changes (pending latest documentation/identity-only commit confirmation).
- [x] Add connector endpoint continuity and full-network deterministic replay checks.
- [ ] Add broader multi-seed route-quality, intersection and generation-cost profiling.

### Stage 4C — Endless loop assembly and route-frame integration
- [x] Enumerate the 12 unique region-order candidates and attempt cycle-specific connectors in deterministic lower-bound order; select the first fully topology-feasible cycle, then validate its assembled route length, joins, capacity and seam.
- [x] Trim core/connector ends and bridge every junction with a cubic-Hermite join; re-sample and validate each blend against continuous world fields.
- [x] Re-check Cup core capacity after both join blends are removed from each environment core.
- [x] Assemble a closed centerline with exact position closure and monotonic route station.
- [x] Build a `RoadFrameTable` from the closed centerline and validate position, tangent and lateral-frame seam continuity.
- [x] Keep gameplay provider unchanged; expose route data for later adapters.
- [ ] Audit join curvature and route quality across a broader multi-seed matrix.

### Stage 4D — Multi-seed quality audit
- Run a broad deterministic seed matrix across multiple explicit world bounds and planning resolutions.
- Report pass rate, failure classes, route capacity, route quality and generation cost.
- Fix systematic geography/route-generator defects rather than weakening limits.
- Do not choose production map bounds or planning resolution until the evidence supports them.

**Stage 4 gate:** a generated, deterministic, geographically plausible, drivable route network and canonical closed loop with verified capacity for every Cup environment. No active gameplay switch occurs until later integration and visual gates.
