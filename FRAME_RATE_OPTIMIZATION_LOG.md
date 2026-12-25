# Frame-Rate Optimization Log

## Objective
Improve frame-time efficiency while preserving Arcaderacer's core identity and gameplay. This pass is deliberately limited to redundant rendering, per-frame allocation, and unnecessary scene maintenance. It does not redesign modes or remove gameplay systems.

## Baseline findings from source review
- Bump & Jump jump motion blur rendered the full scene, rendered a second foreground-mask pass, and composited a fullscreen pass. It also allocated three render targets and traversed the scene graph to toggle visibility.
- The road ring contained 18 segments. Each segment owns seven road/detail meshes, producing a 126-mesh road/detail budget. The fog's far distance is 1,050 units.
- Traffic rebuilt each driver's filtered neighbor array, simulation-view object, control object, and a Map on every fixed update, despite fixed traffic membership and reusable driver controls.
- Scenery and city recycling scanned their entire fixed pools every update even though only the next few objects could have expired.
- Adaptive resolution calculated average frame time as if every device rendered at 60 Hz. At 30 FPS, that formula could misread roughly 33 ms frames as 16.7 ms and fail to reduce resolution.

## Implemented
1. Removed the custom multi-pass jump motion-blur feature and its render targets, scene traversal, shader, and game hooks. The Bump & Jump jump-camera choreography, framing, FOV changes, orbit, and recovery remain.
2. Reduced the road ring from 18 to 12 segments. With one segment trailing the player, 11 segments provide 1,320 units ahead, 270 units beyond the 1,050-unit fog limit. Road/detail meshes reduce from 126 to 84 (33.3% fewer).
3. Reused stable per-vehicle traffic simulation views, neighbor arrays, and driver control objects. Traffic behavior and update order remain unchanged.
4. Changed roadside-prop and city-block recycling to cursor-based updates. Only expired instances are recalculated during normal forward movement. Large jumps and backward resets safely reseed the full ring.
5. Corrected adaptive resolution to average the actual measured render samples instead of assuming a 60 Hz cadence. It now responds correctly to 30, 60, and 120 FPS sample streams.
6. Retained all five environment packages, roadside prop counts, city-block count, vehicles, AI, road patterns, hazards, collision rules, and all three game modes.

## Automated verification
- JavaScript syntax and local import validation: passed.
- Headless game and app regression suite: passed on the final commit, including 30/60/120 FPS adaptive-resolution checks.
- Real-browser launch smoke test: passed on the final commit.
- GitHub Pages production deployment: passed for commit `e4c6cf68173c9ac74fa4966e8292f4bc9b39a239`.
- Actual FPS, frame-time percentiles, GPU time, and mobile thermal behavior: not measured by CI; requires live testing on physical devices.

## Performance claims
The 33.3% road/detail mesh reduction and removal of the three-pass jump blur are source-level structural reductions, not measured FPS gains. No specific FPS improvement is claimed until device testing is complete.
