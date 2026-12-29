# Geographic Environment Journeys — Current Design Authority

**Updated:** December 29, 2026  
**Implementation:** `architecture/forward-road-spine`, PR #206  
**Validation:** source validation and full app/game/Playwright browser smoke passed on code commit `193139a` (runs `52438097728` and `52438097745`).

## Player-facing requirement

The environment must change as the player physically drives through a continuous world. There must be no title-card presentation, camera cut, loading pause, or whole-environment slide/fade that makes the world appear to be a slideshow. The outgoing landscape must remain part of the world behind the player while the destination landscape becomes progressively present ahead and alongside the road.

## Current implementation

- `RoadPatternEngine` remains the sole road-topology authority. `RoadRouteSession` provides the deterministic route stations and geographic sampling; geographic catalogs describe landscape regions, not an alternate route network.
- Directed geographic transition profiles place a finite transition corridor around the existing Endless environment boundaries.
- Terrain, geology, vegetation, elevation and wind exposure are blended spatially through the corridor. The intermediate geographic region is resolved by route station. Existing core-environment terrain profiles remain unchanged outside intermediate geographic regions.
- Roadside objects are placed and evaluated at their own route stations, not switched as one environment package.
- Dedicated environment compositions are activated by the regional endpoint affinities. Horizon profiles may coexist where both endpoint landscapes have meaningful spatial weight, allowing the old landscape to recede while the new one approaches.
- Fifteen authored geographic landmarks (three for each directed handoff) are streamed as physical, route-relative world objects. Each mesh component is grounded independently against the shared terrain sampler; active landmark world positions remain stable as the player advances.
- Cup/Endless receive a 180 m straight start apron behind route station zero, with matching road surface, lane dashes, edge lines and snow-road treatment. This keeps the starting grid and chase-camera view on continuous pavement without changing Bump & Jump.
- Snowfall and alpine wind respond continuously to the Snow region's climate influence and local wind exposure.
- No whole-environment opacity/depth-write crossfade is used. The former `EnvironmentTransitionController`, `setTransitionOpacity` path and `Track.applyThemeTransition()` entry point have been removed.
- The route-based Coast water plane remains fixed in world space for each Coast journey. Its elevation is derived from the lowest generated road elevation across that Coast segment and its transition corridor, with clearance for road thickness and grade; it does not follow individual road samples. Bump & Jump's separate legacy Coast path derives clearance from the ocean-facing road edge and grade. The shoreline and coastline remain positioned from the road-surface frame; Coast land terrain does not displace the ocean.
- Cup retains one fixed environment per heat. Bump & Jump remains on its isolated road/terrain path.

## Automated verification

- `tests/road-route-session-check.js`: deterministic route and geographic region/profile sampling.
- `tests/road-relative-terrain-check.js`: road-relative terrain, surface alignment, ocean elevation and coastline behavior.
- `tests/geographic-landmark-system-check.js`: landmark streaming, bounded active instances, finite world positions and stable anchoring.
- `tests/snow-composition-check.js`: regional snowfall/wind influence and zero weather outside the Snow region.
- `tests/environment-transition-scenery-check.js`: geographic scenery visibility and absence of legacy environment-package opacity fades.
- Playwright browser smoke exercises the actual Cup and Endless game paths, all five directed geographic handoffs, landmark lifecycle, start-apron geometry and captures screenshots after gameplay is underway.
- On commit `193139a`, source validation and full app/game regression plus Playwright browser smoke both passed. The browser run includes the start-apron check. These checks do not replace hands-on visual acceptance.

## Remaining acceptance gate

A person must drive the preview and assess ground contact across road curvature and elevation, the starting grid's continuous pavement, Coast shoreline/ocean continuity, whether the old and new environments read as one traversable geographic journey, whether landmarks are convincing at racing speed, and whether Endless remains stable over a sustained run. Automated checks cannot certify these subjective visual qualities.

## Scope boundaries

- Endless receives the spatial environment journeys; its existing environment order and three-mile span remain.
- Cup remains one selected environment per heat.
- Bump & Jump remains isolated from the new route-session terrain and geographic journey path.
- No gameplay physics, traffic, scoring or road-pattern grammar changes are authorized by this transition work.
- No production deployment or Cloudflare change has occurred.

**Historical note:** The following sections preserve the earlier opacity-crossfade proposal and its original test plan for traceability only. They are superseded by the current design authority above and must not be treated as implementation requirements.


---

# Superseded design record — opacity crossfade proposal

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
