# Stage 3 — Authoritative 3D Route Frames and Road Geometry

**Status:** COMPLETE — automated validation, Chromium Cup smoke and required user visual acceptance passed on 2026-12-28. See PROCEDURAL_WORLD_STAGE_3_CONSUMER_AUDIT.md.  
**Scope:** Establish one authoritative route-station-to-world-frame service and migrate road geometry/road-aligned presentation to it while preserving the existing gameplay simulation and Bump & Jump isolation. The geographic-route implementation must use a rotation-minimizing/parallel-transport frame table; the current gravity-aligned sampler is only a compatibility fallback for the shallow legacy road provider.

## 1. Source audit findings

Current route and rendering behavior:
- `RoadPatternEngine.samplePosition(station)` returns world X/Y and sets world Z equal to route station.
- `Track.js` owns the recycled road segment ring, road surface, snow overlay, shoulders, edge strips, barriers, posts, lane markings, gate and the EnvironmentScenery road-point resolver.
- `Track.js` already has a RoadFrameSampler compatibility seam, but the current frame is planar: it derives horizontal X/Z tangent and lateral normal while treating vertical offset as world Y.
- Road, snow and roadside geometry are still built from world-X offsets and world-Y offsets at fixed Z rows.
- Roadside instanced details use Euler yaw/pitch derived independently from roadX/roadY.
- `game.js`, `traffic.js` and `camera.js` still contain legacy world-X/world-Y placement. Their visible transforms must be kept consistent with the new road mesh while the route remains Z-stationed.
- `RaceSim` and `Physics` use route station plus scalar lateral coordinates for gameplay/collision. They remain unchanged in this stage.
- Bump & Jump uses a separate mountain path, flattened hazard zones and specialized road pieces. Those systems must not inherit unrelated road-coordinate changes.

## 2. Authoritative route-frame contract

A route provider maps a monotonic route station (s) to a world-space centerline sample:
- position ((x,y,z)) in metres;
- optional `bankRadians` describing road cross-section roll.

The runtime sampler derives or consumes:
- unit 3D tangent;
- gravity-aligned lateral axis;
- road up axis;
- optional banked lateral/up axes;
- horizontal heading;
- longitudinal grade;
- horizontal curvature;
- vertical curvature;
- spatial curvature.

`bankRadians` is the uniform cross-section roll/superelevation of the road frame. A future road-class cross-section profile may additionally define crown and distinct left/right crossfall for drainage; those surface-profile values must not be conflated with the route frame's bank.

For generated geographic routes, build a deterministic, arc-length-indexed frame table using parallel transport (rotation-minimizing frames). Initialize from a stable world reference, transport the lateral axis by the minimal rotation between successive tangents, reproject for numerical stability, and distribute closed-loop residual twist around the loop so the seam closes. The current gravity-aligned basis remains a compatibility path only; it is not sufficient as the final frame for arbitrary 3D geography.

The frame table uses cubic Hermite interpolation between sampled centerline positions and endpoint tangents. The queried tangent is the normalized derivative of that same interpolated centerline, preserving first-derivative continuity at sample boundaries instead of independently interpolating a straight position chord and a separate tangent.

The frame basis is right-handed and orthonormal:
- local X = lateral;
- local Y = road up;
- local Z = forward tangent.

`pointAt(s, lateral, vertical)` offsets from the centerline along the banked lateral and road-up axes. It does not assume world Z equals station or that world Y is always perpendicular to the road.

Compatibility fields remain available:
- `normalX/Y/Z` alias the lateral axis;
- `curvature` aliases horizontal curvature;
- center position, heading and grade retain their existing names.

## 3. Route station and closed-loop behavior

Route station is an independent simulation coordinate. The current RoadPatternEngine station is its longitudinal metre coordinate with Z=station; it is not guaranteed to be exact 3D centerline arc length. The future geographic route provider must arc-length reparameterize the centerline before its curvature and distance values can drive gameplay speed, marker spacing or elimination rules. For an open provider, samples before station zero clamp to the start. For a closed provider, the sampler can be configured with a loop length:
- provider samples wrap periodically into world-route space;
- output `distance` remains the unwrapped monotonic simulation station;
- samples before/after the seam use wrapped positions so tangent, lateral, up, heading, grade, curvature and bank remain continuous.

This provides the seam-capable frame service but does not yet authorize Endless to switch to a generated world loop. That requires later route planning, gameplay actor/collision/camera migration and world streaming gates.

## 4. Bump & Jump isolation

A dedicated legacy planar frame adapter preserves the existing Bump & Jump presentation path while the shared Cup/Endless road geometry adopts the 3D frame.

Bump & Jump-specific:
- mountain path generation;
- hazard flattening zones;
- road-piece replacement/cutouts;
- jump physics;
- enemies, debris and collisions;
- scoring and one-crash lifecycle

remain mode-owned and unchanged.

The new frame service may be shared later only after a separately scoped Bump & Jump migration and live verification.

## 5. Road geometry migration

Road mesh rows and cross-sections are sampled through the route frame:
- road top and underside;
- snow surface overlay;
- shoulders;
- road-edge strips;
- barriers;
- barrier posts;
- lane dashes;
- road-aligned scenery anchors;
- segment group center transforms;
- gates and horizon anchors.

Each recycled segment is rebuilt from its current station range and the active route provider. Geometry vertices are expressed relative to the segment's sampled center frame, keeping group transforms stable and avoiding world-coordinate assumptions in local mesh data.

Instanced details use the frame basis for orientation and frame-relative placement. Bump & Jump retains the legacy orientation branch.

## 6. Road cross-section profile

Route-frame banking and road-surface crossfall are separate concerns. The route frame owns authored superelevation/roll. A data-driven cross-section profile owns road width, shoulders, crown, left/right crossfall, surface thickness and shoulder transitions. The profile must be sampled by road geometry rather than hardcoding one width or assuming a flat planar cross-section. Current road dimensions remain compatibility defaults until road-class profiles are introduced and validated.

## 7. Current gameplay compatibility boundary

This stage does not replace the simulation coordinate model:
- player/racer/traffic simulation still advances by route station and scalar lateral position;
- collision and close-call logic still compares station/lateral values;
- RoadPatternEngine remains the active Cup/Endless route provider;
- its current Z=station adapter remains valid.

The current Cup/Endless visible transforms use the shared frame for player/racer/traffic/camera placement, road-relative effects, roadside prop/building anchors, city sidewalks, snowbanks and snow-drift ribbons. These are presentation migrations; they do not convert simulation collision or NPC decision-making to arbitrary world-space routes.

Do not activate arbitrary non-Z world routes until later stages migrate RaceSim collision geometry, physics boundaries and NPC route/avoidance logic, complete Bump & Jump policy, and replace the remaining environment terrain and streaming consumers. Pickups and the current visible traffic/player transforms already use the frame service, but that does not make the gameplay simulation route-agnostic.

The large ground plane, ForestTerrain, coastline surfaces and other environment-specific terrain compositions remain legacy terrain consumers. They must be migrated or replaced by the world terrain/tile layer before non-Z geographic routes are enabled.

## 8. Tests and acceptance gates

Automated checks must cover:
- straight, curved and graded 3D centerlines;
- orthonormal tangent/lateral/up basis;
- bank rotation and frame-relative point offsets;
- horizontal, vertical and spatial curvature;
- invalid samples and invalid configuration;
- closed-loop position/frame seam continuity;
- rejection of malformed table arrays, non-finite samples, duplicate stations and invalid tangent/lateral axes;
- centerline/tangent derivative consistency between samples and at sample boundaries;
- monotonic simulation station across repeated loop traversals;
- road geometry cross-sections following the sampled frame;
- recycled segments rebuild without stale geometry;
- current road-pattern adapter remains compatible;
- Bump & Jump legacy path and road-piece tests remain unchanged/passing;
- existing game regression and browser smoke.

A live user test is required for the rendered road, shoulders, barriers, markings, scenery alignment, hills and camera continuity before this stage is merged or deployed.

## 9. Implementation modules
- `RoadFrameSampler.js`: runtime 3D route-frame query facade, bank, curvature and loop-aware station sampling; delegates to the installed table when present and retains the legacy provider compatibility path.
- `RoadFrameTable.js`: implemented immutable sampled rotation-minimizing/parallel-transport frame table with defensive typed-array copies, constructor validation of array shape/finiteness/station order/axis orthogonality, cubic Hermite centerline interpolation, derivative-consistent tangents, loop residual-twist correction and seam validation.
- `RoadCrossSectionProfile.js`: implemented data-driven road width, shoulder, crown and crossfall profile with private sample storage and surface-height/slope queries.
- `LegacyRoadFrameSampler.js`: Bump & Jump planar compatibility frame.
- `RoadFrameTransform.js`: reusable Three.js Object3D position/quaternion adapter with caller-owned scratch.
- `Track.js`: frame-sampled road/snow/roadside geometry, instance alignment, segment center, gate and horizon anchors.
- `camera.js`, `game.js`, `traffic.js`: Cup/Endless chase camera and visible actor transforms use the same frame; simulation/collision station-lateral model remains unchanged.
- `EnvironmentScenery.js`, `SnowComposition.js`, `SnowWeatherSystem.js`, `effects.js`: migrated road-aligned prop anchors, city sidewalks, snowbanks, snow-drift ribbons and road-relative particle emission, including camera-source re-anchoring across reset/refresh lifecycle changes. Environment terrain surfaces remain deferred.

## 10. Deferred

- Generated macro route network and road feasibility.
- Endless canonical world loop selection/closure.
- Cup route graph and heat connectors.
- Arbitrary non-Z route activation.
- World terrain tiles, tile profiling, streaming and LOD.
- Full RaceSim world-space collision migration.
- Bump & Jump migration to geographic route frames.
