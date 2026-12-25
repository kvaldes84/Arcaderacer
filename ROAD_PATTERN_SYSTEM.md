# Procedural Road-Pattern System

## Scope
Target scope is Elimination Cup and Endless only. Cup pattern activation is implemented; Endless activation is deferred until the Cup live-test gate passes. Bump & Jump continues to use the original road-coordinate functions and its dedicated hazard system.

## Architecture
- src/road/RoadPatternCatalog.js: pattern definitions, keyframe profiles, limits and environment weights.
- src/road/RoadPatternEngine.js: seeded pattern sequencing, environment blending, and cached road-coordinate sampling.
- src/road/RoadPatternPath.js: active-session lifecycle for the shared coordinate provider.
- src/track.js: delegates ordinary road coordinate queries to the provider when enabled; legacy base functions remain intact.
- src/game.js: activates a heat-specific or Endless-specific road session and disables it for Bump & Jump.

## Pattern model
Each pattern is a reusable, variable-length profile containing normalized horizontal-curvature and elevation-gradient keyframes. The engine integrates those profiles at the existing four-metre road sampling interval. Pattern boundaries begin and end with zero local curvature and gradient, while path position and heading carry forward.

The generator uses seeded randomness, environment-specific relative weights, short-term repetition avoidance, heading balancing, and elevation bounds. Endless blends adjacent environment weights across a distance window around its existing three-mile environment boundaries.

## Mode rules
- Cup: seed is derived from the existing Cup seed and heat number; the selected heat environment is fixed for that heat.
- Endless: one seed per run; the existing distance-based environment rotation remains authoritative.
- Bump & Jump: no pattern provider is active. Its base path and hazard flattening remain authoritative.

## Performance
Coordinates are generated lazily in four-metre increments and stored in growable typed arrays. Sampling is interpolation-only after the requested distance has been generated. No Three.js objects are created by the road-pattern engine.

## Adding content
Add a pattern definition to the catalog with a stable ID, family, length range, intensity, curvature keyframes, and grade keyframes. Add a relative weight for that ID to each environment profile. Keep the first and last profile values at zero to preserve smooth boundary conditions. Extend the engine test when adding new pattern behavior.

## Validation
Automated coverage checks seeded determinism, distinct environment profiles, pattern repetition, geometric continuity, gradient/heading limits, environment-boundary continuity, and legacy-path isolation. Browser and live gameplay testing remain required.
