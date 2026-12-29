> **Current design authority — December 29, 2026:** The staged opacity crossfade described in the historical sections below is rejected and removed from the active implementation. Current Endless journeys use `GeographicTransitionCatalog` and `GeographicRegionCatalog` as spatial profiles along the deterministic forward-generated `RoadRouteSession`. These catalogs describe transition regions; they do not replace `RoadPatternEngine` as the route-topology authority.

## Current implementation status

- Transition lengths are selected from the directed geographic profiles (2,012.3 m or 2,414 m), centered on the existing three-mile environment boundaries.
- `RoadRouteSession.getEnvironmentBlendAt()` blends terrain fields over the corresponding profile corridor, bounded by the configured maximum half-length.
- `RoadRouteSession.getGeographicRegionAt()` resolves the active intermediate region and its environment affinities at a route station.
- Roadside prop instances are assigned using the geographic region at each prop's own station. Dedicated landscape compositions are activated by regional affinity; horizon presentation currently selects the dominant region profile.
- `EnvironmentScenery.setGeographicTransition()` does not change environment material opacity, transparency or depth-write state. The former `setTransitionOpacity` path and `Track.applyThemeTransition()` entry point have been removed/renamed.
- Terrain, coastline, roadside props and dedicated environment content share the route-session spatial frame. Coast sea level remains fixed at world Y = 0.
- Cup keeps its fixed environment per heat. Bump & Jump remains on its isolated legacy road/terrain path.
- This is an implementation foundation, not visual acceptance. Persistent landmark approach/passage/recession, complete climate/weather continuity, and live visual verification at racing speed remain outstanding.

---

# Endless Environment Transitions

## Product intent
Replace the abrupt three-mile Endless environment switch with a continuous, distance-driven world transition. The player remains in control; no title cards, camera cuts, loading pauses, or gameplay interruptions are introduced.

## Locked scope
- Endless mode only.
- Preserve the existing environment order: Coast, Desert, Forest, City, Snow.
- Preserve the existing three-mile environment span.
- Reuse the road-pattern engine's 640 m pre-boundary / 640 m post-boundary blend corridor (1,280 m total).
- Cup retains one fixed environment per heat.
- Bump & Jump retains its selected fixed environment and specialized road/hazard systems.
- No changes to physics, traffic, scoring, road-pattern definitions, hazards, or mode rules.

## Transition architecture
- `src/EnvironmentTransitionController.js` computes a deterministic transition state from race distance, environment count and optional fixed-environment selection.
- The controller handles wraparound (Snow to Coast), clamps negative distance to the start of the run, and validates invalid inputs.
- `Track` blends sky, horizon, fog, ground and road colors. Snow road coating fades with Snow's transition weight.
- Forest mountain terrain and Coast ground alignment use continuous blend weights rather than binary activation.
- `EnvironmentScenery` keeps the outgoing and incoming environment roots visible together and applies reversible material opacity. The incoming environment owns procedural recycling. Dedicated outgoing compositions continue updating during the handoff; fixed pools cover the full corridor without unbounded allocation.
- Custom Snow weather shaders expose independent transition-opacity uniforms so airborne flakes and ground drift fade with the Snow composition without fighting live gust-intensity updates. Snow weather re-anchors to the current camera when entering or leaving Snow after inactivity.
- On completion, outgoing roots are hidden and material transparency/depth-write settings are restored. Reset clears transition state.

## Performance and safety constraints
- No per-frame object creation for transition content.
- No duplicated environment package allocation at transition start; existing environment pools are reused.
- No changes to road geometry generation or vehicle simulation.
- Existing composition pools remain bounded. The outgoing roadside prop transforms are retained for the 1,280 m corridor; dedicated recycling compositions and Coastline/City systems continue updating.
- Standard material fades temporarily disable depth writing to allow both environments to blend. Material state is saved and restored after transition.
- No external assets or paid dependencies.

## Automated validation
- `tests/environment-transition-controller-check.js`: transition boundaries, smoothstep endpoints/midpoint, wraparound, fixed-environment behavior and invalid inputs.
- `tests/environment-transition-scenery-check.js`: outgoing/incoming layer visibility, opacity, depth-write restoration, cleanup, reset, all five directed environment handoffs, and Snow shader opacity.
- Both checks are included in the main `npm test` script.
- Chromium browser smoke constructs the real Track and EnvironmentScenery systems and exercises the midpoint and completion of all five directional handoffs using the active Endless road-pattern provider. Unit tests verify the skyline, landscape and roadside stages are deliberately staggered. Existing desktop/mobile smoke checks continue to cover renderer and Snow shader stability.

## Acceptance gates
1. Source and full regression suites pass.
2. Real-browser desktop and mobile smoke tests pass without shader errors or console exceptions.
3. Live Endless visual verification confirms transitions read as changing geography rather than a graphics crossfade; verify Coast→Desert, Desert→Forest, Forest→City, City→Snow and Snow→Coast at normal racing speed. Automated Chromium checks do not replace this visual gate.
4. Confirm Cup and Bump & Jump remain visually and functionally unchanged.

## Release record
- PR #201 merged to `main` with squash commit `438e137357e5bb819be8267527dd9ad1b1edd4fe`.
- Final PR-head Source validation and App/game validation passed. The App/game run included the full regression suite and Chromium browser smoke testing of all five directional environment transitions.
- Post-merge Source validation passed on the main commit.
- GitHub Pages build and deployment completed successfully for the main commit.
- Production URL: https://kvaldes84.github.io/ArcadeRacer/
- Remaining acceptance gate: live visual verification at normal racing speed, especially staged skyline/landscape/roadside timing and the Forest, Coast and Snow transition-specific behavior. Automated tests do not establish visual acceptance.


## Visual acceptance status

The original PR #201 implementation was subsequently rejected during live gameplay review. Its staged opacity crossfades still read as separate environment packages being switched, rather than a player traveling through connected geography. The release record above documents the automated release history only; it must not be interpreted as visual acceptance.

This implementation is superseded by the Procedural World & Geographic Continuity work. The replacement is Endless-only initially and will establish persistent geographic coordinates, route/geography coordination, deterministic region profiles, and bounded world streaming. The PR #201 fade-based approach is not the design foundation for the replacement.
