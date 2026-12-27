# Forest Composition Overhaul

## Objective
Replace Forest's sparse, randomly scattered prop presentation with a dense, layered, stylized temperate mountain forest evocative of the Smokies and Cascadia. The art direction remains the primary objective; Bump & Jump is a compatibility constraint, not the design target.

## Implemented composition
- Canopy: instanced conifers, broadleaf trees and occasional dead snags, arranged in clustered road-relative bands.
- Mid-story: instanced ferns and shrubs, with denser clusters and natural gaps.
- Forest floor: instanced rocks, fallen logs and stumps, kept outside the road/barrier corridor.
- Atmosphere: low-opacity, recycled morning valley mist in the distant forest bands.
- Distant structure: retain the existing ridge and distant tree silhouettes.
- Ecology: five smoothly blended profiles—old-growth, shaded ravine, open woodland, mountain slope and regrowth—vary canopy density, canopy height, species mix, understory scale and species, floor-detail mix, moisture, sun exposure and distant mist.
- Profile timing: each profile occupies 360 road units, with a smooth transition during the final 30% of the zone. The full five-profile cycle spans 1,800 units.
- Profile entry: every time Forest is selected, its ecological progression starts at old-growth regardless of accumulated distance in the previous mode.
- Open woodland: a deterministic broad clearing wave creates spatially coherent canopy gaps rather than uniformly reducing every tree's spawn chance.
- Terrain response: profile weights are combined with road elevation, grade and deterministic local moisture/exposure variation. Outside-turn vegetation is denser while inside-turn vegetation is reduced to preserve sightlines.
- Living detail: canopy and understory foliage use restrained vertex-shader wind sway.
- Variation: deterministic placement from slot, recycle generation and layer seeds.
- Recycling: fixed-size instance pools use the same ring length as the existing environment scenery.
- Integration: the legacy isolated Forest pine/rock/stump scatter is hidden while the new composition is active. Other environment prop systems are unchanged.

## Bump & Jump compatibility
Track updates environment scenery in Bump & Jump as well as Cup and Endless. The new Forest system therefore remains decorative and does not alter road generation, road pieces, hazards, collision, enemy behavior, jump physics, camera logic, scoring or progression. The nearest canopy remains well outside the road corridor; understory and floor details are similarly kept beyond the barrier footprint. Existing Bump & Jump systems and files are not modified.

## Performance and lifecycle
- Uses fixed-size InstancedMesh pools and shared geometry/materials per archetype.
- No per-frame object creation or scene-node accumulation.
- Only expired slots are rebuilt during normal forward travel; full reseeding occurs on resets or large distance discontinuities.
- Road-path refresh realigns all active layers.
- All geometry, materials and instance buffers are disposed with EnvironmentScenery.

## Validation
Added forest-specific checks for layer composition, gradual ecology-profile transitions, ground-contact origins, road-relative placement bands, road/barrier clearance, deterministic resets, recycling, road-path alignment, foliage wind shader, mist configuration and disposal. CI also caught and corrected a marginal forest-floor setback before the final validation pass. Existing environment and Bump & Jump tests remain part of the repository validation suite.

## Temporary testing instrumentation
- The temporary top-right FPS indicator and its frame-loop sampling were removed after the Forest live verification.
- The production HUD and stylesheet contain no FPS overlay; no per-frame FPS sampling work remains.
- The app entry query and service-worker shell cache version were incremented to invalidate stale cached UI code.
- The app-shell regression test now asserts that the temporary instrumentation stays absent.

## Remaining manual review
A live visual pass is still required to judge the five compositions, transition timing, silhouette overlap, morning atmosphere, road readability and physical-device frame rate on desktop and mobile. Automated geometry tests cannot fully validate artistic composition or frame-time behavior on physical devices.


## Forest mountain-road terrain integration (Stage 10 / PR #190)
- Added a road-aligned terrain corridor for Cup and Endless while the Forest mountain-pass road profile is active.
- The terrain is generated per existing 120 m recycled road segment and extends roughly 300 m from the road edge. Its cross-section rises on the mountainside and falls away on the valley side; the principal slope reaches its height profile over 180 m.
- The terrain uses shared roadX/roadY samplers, so the corridor follows actual road curvature and elevation. Geometry is rebuilt on segment recycling or road-path reset, not every frame.
- ForestComposition now asks the shared road-point callback for each instance's lateral terrain position and uses the returned height and world position. This keeps trees, understory, and floor details grounded on the corresponding terrain side.
- The terrain is enabled only when the Forest environment and the versioned mountain-pass road profile are both active. Bump & Jump clears the road-pattern provider, so its legacy ground plane, road path, and camera behavior remain in use.
- The Forest-only chase-camera adjustment anticipates a clamped fraction of the road elevation at look-ahead and increases vertical damping in proportion to grade. Other environments and Bump & Jump retain the previous camera response.
- Automated validation covers terrain cross-section direction, finite mesh vertices, geometry creation, instance ground-height sampling, mountain-grade constraints, and camera behavior in/out of the Forest profile.
- Physical-device visual review and mobile/desktop frame-time testing remain outstanding.


### Release and verification status
- Merged to `main` through PR #190 at commit `867affd82fc372d0215c5dc9a6f37405864e963d`.
- Main App and game validation passed, including the Chromium Cup smoke test. The GitHub Pages deployment check also passed.
- Physical-device Forest Cup/Endless review and mobile/desktop frame-time verification remain outstanding.


## Production cleanup — temporary FPS instrumentation
- Removed the temporary FPS HUD element, sampling counters, frame-loop calculations, and CSS rule.
- Updated the app entry query to `main.js?v=35` and service-worker cache to `neon-run-shell-v55` so installed/PWA clients receive the cleaned production shell.
- Added negative regression assertions for the HUD element, frame-loop sampler, and stylesheet rule. The Chromium browser smoke test also asserts the overlay is absent during live Forest gameplay.
- No gameplay, rendering quality settings, adaptive-resolution behavior, or performance-control logic changed.
