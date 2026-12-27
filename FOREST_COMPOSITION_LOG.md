# Forest Composition Overhaul

## Objective
Replace Forest's sparse, randomly scattered prop presentation with a dense, layered, stylized temperate mountain forest evocative of the Smokies and Cascadia. The art direction remains the primary objective; Bump & Jump is a compatibility constraint, not the design target.

## Implemented composition
- Canopy: instanced conifers, broadleaf trees and occasional dead snags, arranged in clustered road-relative bands.
- Mid-story: instanced ferns and shrubs, with denser clusters and natural gaps.
- Forest floor: instanced rocks, fallen logs and stumps, kept outside the road/barrier corridor.
- Atmosphere: low-opacity, recycled morning valley mist in the distant forest bands.
- Distant structure: retain the existing ridge and distant tree silhouettes.
- Ecology: five smoothly blended profiles—old-growth, shaded ravine, open woodland, mountain slope and regrowth—vary canopy density, understory, floor detail, moisture, sun exposure and distant mist.
- Terrain response: profile weights are combined with road elevation, grade and deterministic local moisture/exposure variation. Outside-turn vegetation is denser while inside-turn vegetation is reduced to preserve sightlines; open woodland profiles create broader clearings.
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

## Remaining manual review
A live visual pass is still required to judge perceived density, silhouette overlap, morning atmosphere and road readability on desktop and mobile. Automated geometry tests cannot fully validate artistic composition or frame-time behavior on physical devices.
