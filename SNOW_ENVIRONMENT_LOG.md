# Snow Environment Composition

## Audit finding
The existing Snow environment used the generic three-prop scatter (snow-pine, snowbank, ice-rock) and one distant band of isolated cone peaks. It did not have the layered ecological and geological progression already present in Forest and Desert. The replacement remains entirely procedural and uses the shared road-point resolver and fixed-size instance pools.

## Design and implementation
- Added five deterministic regional profiles: alpine conifer forest, subalpine meadow, glacial moraine, frozen lake basin, and wind-scoured ridge.
- Added four independently weighted scenery layers: tree canopy, understory, snow formations, and distant geology.
- Added spruce, fir, snag, dwarf-pine, shrub, snow-covered rock, drift, wind-drift, ice slab, moraine, ice-spire, and boulder archetypes.
- Added a three-depth alpine mountain skyline plus a separate snowcap band.
- Regional profiles blend smoothly; each run resets to the first profile and uses deterministic slot/generation placement.
- All layers use fixed-size InstancedMesh pools, bounded recycling, shared road-relative placement, road realignment, and explicit disposal.
- Placement uses conservative full-geometry horizontal radii and enforces a 4.5 m safety margin beyond the road barrier. Objects are grounded against the local road-height datum.
- The old generic Snow prop scatter is hidden while the dedicated composition is active.

## Scope protection
No road generation, road geometry, road patterns, terrain elevation, physics, vehicle behavior, traffic, hazards, scoring, game-mode flow, Bump & Jump rules, leaderboard, or Cloudflare systems are changed.

## Validation plan
- Profile normalization and regional identity.
- Smooth profile transitions and deterministic reset.
- Geometry grounding and broad rock support.
- Full conservative object-footprint clearance beyond the road barrier.
- Fixed pool sizing, recycling, road realignment, and disposal.
- Environment activation/deactivation and alpine horizon depth.
- Full repository test suite and desktop Chromium browser smoke.
- Live visual verification remains required; automated geometry assertions cannot establish artistic quality or physical-device performance.
