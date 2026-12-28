# Snow Environment Composition

## Audit finding
The existing Snow environment used the generic three-prop scatter (snow-pine, snowbank, ice-rock) and one distant band of isolated cone peaks. It did not have the layered ecological and geological progression already present in Forest and Desert. The replacement remains entirely procedural and uses the shared road-point resolver and fixed-size instance pools.

## Design and implementation
- Added five deterministic regional profiles: alpine conifer forest, subalpine meadow, glacial moraine, frozen lake basin, and wind-scoured ridge.
- Added four independently weighted scenery layers: tree canopy, understory, snow formations, and distant geology.
- Added spruce, fir, snag, dwarf-pine, shrub, snow-covered rock, drift, wind-drift, ice slab, moraine, ice-spire, and boulder archetypes.
- Added a three-depth alpine mountain skyline plus a separate snowcap band.
- Added a deterministic frozen-lake surface during the frozen-lake-basin profile, with overlapping fixed-pool ice panels and a continuous snow shoreline berm.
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
- Frozen-lake visibility, overlap continuity, shoreline grounding, and full-panel road clearance.
- Environment activation/deactivation and alpine horizon depth.
- Full repository test suite and desktop Chromium browser smoke.
- Live visual verification remains required; automated geometry assertions cannot establish artistic quality or physical-device performance.


## Release and automated validation
- Pull request: #197 — merged by squash.
- Merge commit: 6b6628bd7b10a419d7eb8e26bef384f0084ba922.
- Source validation run 52189272992 passed, including JavaScript syntax, local-import resolution, and the full headless test suite.
- App and game validation run 52189272996 passed, including JavaScript syntax, the full game/app-shell regression suite, and the real-browser Chromium Cup smoke test.
- During test-driven self-audits, corrected shrub and drift ground contact and removed a small rotation that caused the ice slab to dip below its base plane.
- GitHub Pages deployment is being checked separately after the merge.
- User live visual review remains required before the Snow environment is considered artistically accepted.


## Frozen-lake basin refinement
- Follow-up pull request #198 merged by squash.
- Merge commit: af832b5b1b999700e01dcf8013766374d025d0a3.
- Added 40 overlapping fixed-pool ice panels and 40 matching shoreline berm instances. They fade in and out with the frozen-lake regional profile.
- The lake remains on one side for the full five-region cycle; panels overlap longitudinally and the road-facing shore is grounded to the shared ground datum.
- The complete ice-panel footprint clears the barrier by the existing 4.5 m margin plus an additional 7 m placement allowance.
- Source validation run 52190044189 passed, including the full headless suite and frozen-lake assertions.
- App and game validation run 52190044150 passed, including the real-browser Chromium Cup smoke test.
- Production deployment is being checked separately after the merge.


## Snow weather and road-treatment feature
- Approved design: make Snow feel like a maintained mountain road in gusty winter conditions, not a uniform blizzard.
- Added `SnowWeatherSystem.js` with deterministic regional wind exposure, time-varying gust intensity, low cross-road snow-dust streaks, and fine airborne particles. Both effects use bounded reusable pools and update without per-frame scene-object allocation.
- Added a dedicated fixed-pool plow-windrow layer on both road shoulders. The low irregular banks follow the road, use a broad grounded base, and remain outside the barrier with a shoulder clearance.
- Added a Snow-only transparent road-surface overlay with restrained snow coverage, heavier edge accumulation, and two darker tire paths. It uses the existing road segment lifecycle and is rebuilt when segments recycle.
- The road overlay follows the same road geometry, elevation, and Bump & Jump open/replace-surface cutout ranges. It is hidden over fully replaced road segments and never fills an intentional road opening.
- Wind exposure varies by region: sheltered alpine forest is mild; meadow and moraine are stronger; frozen lake and exposed ridge receive the strongest gusts. Plow-bank density varies subtly by region.
- No traction, braking, vehicle physics, scoring, traffic, hazard behavior, game-mode rules, road generation, leaderboard, or Cloudflare behavior is changed.
- Automated checks cover bounded pools, finite weather state, regional exposure, snowbank ground contact and barrier clearance, deterministic reset, recycling, road realignment, and Bump & Jump road-surface visibility around hazards.
- Live visual acceptance remains required for particle appearance, road readability, plow-bank shape, and real-device performance.


### Snow weather and road treatment release
- Pull request #199 merged by squash.
- Merge commit: b841f6d6c3eaf06fd133b18f55ed74fa5fbd8f1d.
- Final implementation uses 88 reusable ground-level snow streaks and 180 fine airborne particles. Per-frame road samples reuse caller-owned vectors, and regional wind exposure is sampled without allocating full scenery profiles.
- Roadside plow banks use a 320-instance two-sided pool, tapered irregular profiles, darker compressed bases, bright upper snow, deterministic placement, and a 0.38 m clearance beyond the barrier.
- Snow road treatment uses the existing 12-segment road lifecycle, four lane-aligned cleared tire paths, stronger edge accumulation, and exact road-opening/replacement cutout handling.
- Source validation run 52195751263 passed.
- Full app/game regression and real-browser smoke run 52195751276 passed. Browser smoke confirmed renderer initialization and Cup, Endless, and Bump & Jump launch without uncaught runtime errors.
- Live visual acceptance remains required for the actual Snow weather appearance, road readability, and target-device performance.


## Snow weather visual-production rework
- Replaced generic point sprites with 180 camera-facing instanced flake quads using a procedural four-variant alpha atlas: dendritic six-arm flakes, irregular radial flakes, asymmetric flakes, and soft snow clusters.
- Airborne flakes now use depth-dependent opacity, varied size, flutter, tumble, and restrained velocity stretch. Particle positions are preserved in world space across previous/current camera transforms; environmental wind advects them while camera translation and orientation create the correct opposing vehicle-relative motion.
- Added explicit read-only weather telemetry from the active vehicle: forward speed, lateral velocity, steering, and camera pose. Apparent snow motion is computed from environmental wind minus vehicle motion; no physics state is modified.
- Replaced 88 translucent ground planes with 36 instanced road-following ribbons using a procedural shader for tapered edges, animated breakup, and irregular wisps. Ground drift responds to gusts, lateral vehicle movement, and steering while retaining road-relative placement.
- Reduced ground-road sampling from 264 road-point lookups per weather update to 108; airborne particles no longer require road-point sampling. Both pools remain fixed-size and reuse matrices and typed attributes. Active instance counts adapt to HIGH/LOW/AUTO renderer quality, with inactive slots safely respawned when quality increases. Camera movement supplies vehicle-relative drift; lateral velocity and steering add restrained wake turbulence rather than displacing world-anchored ground snow.
- Retained the five regional exposure profiles, deterministic reset behavior, existing roadside plow banks, frozen lake, and road-surface treatment.
- Added regression assertions for instanced flake geometry, shader-based silhouettes, procedural ground breakup, fixed pool bounds, vehicle-speed stretch, vehicle-wake turbulence, camera-relative flow, adaptive density changes, and existing deterministic/lifecycle behavior.
- Scope: visual-only; no vehicle physics, road generation, hazards, traffic, scoring, mode rules, or Cloudflare systems changed.
- Automated validation and real-browser smoke are required before merge. Live visual and target-device performance acceptance remain user verification gates.
