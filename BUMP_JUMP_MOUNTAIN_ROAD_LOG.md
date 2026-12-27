# Bump & Jump Forest Mountain-Road Implementation Log

## Scope and authority
- Feature: procedural Forest mountain-road experience for Bump & Jump only.
- Design authority: approved revised proposal in the project conversation.
- Preserve Bump & Jump jump timing/height, vehicle physics, collisions, hazards, enemy and semi behavior, debris, difficulty, scoring, and all non-Forest environments.
- Do not activate the Cup/Endless RoadPatternEngine in Bump & Jump.
- Use GitHub Pages for game deployment. No Cloudflare changes.

## Baseline
- Main branch baseline: `2d6b90b8e7441ed72e2d784be5715243886bbecc`.
- Existing App and game validation: passed (GitHub Actions run 52158329821); includes npm install, syntax checks, game/app regression checks, Playwright Chromium install, and real-browser Cup smoke test.
- Existing source validation: passed (run 52158329832); includes syntax checks, module import verification, and headless self-check.
- Existing Bump & Jump regression coverage includes jump/camera, road-piece geometry, hazard scheduling/collisions, and road-coordinate flattening.
- Existing implementation uses legacy `roadYBase` for Bump & Jump; road/hazard zones flatten road coordinates through the shared Track functions. Player/NPC placement and pitch sample `roadY`. Track rebuilds recycled road meshes when the Bump & Jump road-path version changes.
- Forest terrain geometry is already available through `ForestTerrain.js`, but Track currently activates it only when a shared RoadPatternPath is active. Bump & Jump explicitly clears that path.
- Bump & Jump starts by resetting its dedicated road system with the selected environment index, applies hazard path zones, then resets Track. Forest is environment index 2.

## Engineering decisions
- Add an independent, seeded Bump & Jump mountain-elevation provider, active only for Bump & Jump Forest.
- Keep the legacy horizontal path and dedicated hazard system.
- Make roadY and all existing road-coordinate consumers use one authoritative Bump & Jump Forest elevation source while active. The mountain profile replaces the legacy rolling-wave elevation only in Bump & Jump Forest; it retains the original starting road height.
- Integrate the existing hazard flattening path with the mountain profile so flat authored hazard pieces remain grounded and their approach/landing geometry remains continuous.
- Do not modify hazard frequency, hazard weights, warning distances, jump requirements, or gameplay collision logic to accommodate elevation.
- Reuse Forest terrain geometry only when the Bump & Jump Forest provider is active.
- Profile generation must be deterministic, distance-based, continuous in height and grade, bounded in grade, and independent of frame timing.
- Keep runtime sampling allocation-free; cache only a small rolling set of deterministic profile cycles.

## Milestones
1. Baseline and architecture review — complete.
2. Elevation provider and mathematical regression tests — complete; automated validation passed.
3. Road, terrain, and vehicle integration — complete.
4. Existing hazard compatibility and full hazard regression — complete.
5. Camera, performance, and cross-mode regression — automated checks passed; production visual/performance review awaits user verification.
6. Browser acceptance — complete in desktop and mobile Chromium; user live gameplay verification pending.
7. Release and production deployment — complete; GitHub Pages deployment succeeded. Final production gameplay verification is pending user testing.

## Test status
- Automated baseline: passed on current main via the recorded Actions runs above.
- Browser baseline: Chromium Cup smoke test passed on current main.
- Physical-device baseline: not independently tested in this session.
- User live test: pending; user must verify production gameplay on a real device/browser.

## Change record
- No gameplay source changes have been made at baseline.

### Milestone 2 — Elevation provider and integration foundation
- Added a dedicated deterministic Bump & Jump Forest mountain profile with 6 km procedural passes, mirrored ascent/descent grades, smooth Hermite sampling, seeded grade variation, and a four-cycle cache.
- The provider is activated only by the Bump & Jump road system when Forest (environment index 2) is selected. It does not use the Cup/Endless RoadPatternEngine.
- The shared roadY interface remains authoritative. Existing hazard flattening now blends against the mountain profile, and each hazard piece anchors to the same roadY sample used by the road.
- Existing Forest terrain geometry and normal chase-camera anticipation recognize the Bump & Jump provider. The dedicated jump camera and jump controller are untouched.
- Bump & Jump cleanup clears the provider and global hazard path zones; returning to the title also performs cleanup. Non-Forest environments retain legacy elevation.
- Added mathematical, determinism, grade-distribution, lifecycle, hazard-grounding, terrain-activation, and camera-activation tests.
- Extended the actual Playwright browser smoke test to launch Bump & Jump Forest, inspect the active mountain profile and grade range, then launch Bump & Jump Snow and verify that the mountain provider is inactive.
- Self-audit: no jump, physics, collision, enemy, semi, debris, hazard weighting, warning distance, scoring, or difficulty rules were changed. CI validation is the next verification gate.

### Milestones 3–6 — Integration and validation
- Track's existing roadY API now supplies the dedicated Forest elevation to the road mesh, road-aligned barriers/details, player/NPC/vehicle positioning, and existing terrain/scenery placement.
- Forest terrain and normal chase-camera grade anticipation activate only when the Bump & Jump Forest provider is active. The Bump & Jump jump camera remains authoritative during jumps and was not changed.
- Existing Bump & Jump hazard pieces use flat local geometry. Their established path zones already flatten the road through the authored piece and smoothly reconnect to the mountain profile using the existing transition length. This is the correct compatibility mechanism for the current hazard catalog; a second per-hazard policy framework would duplicate the same geometry rule without changing behavior.
- Regression coverage now schedules all five existing hazard types under the mountain provider (rock field, narrow bridge, washed-out road, washed-out bridge, linked bridge jumps), checks each piece's road-height alignment, checks the flattened zone, and checks both transitions reconnect to the profile.
- Existing Bump & Jump gameplay regression checks continue to pass, including the two-second jump arc/camera, hazard collisions, road pieces, NPC/semi behavior, debris and the full headless gameplay suite. No gameplay physics or collision rules were changed.
- Added a bounded four-cycle profile cache and removed cache-order mutation from every sample. Profile generation occurs once per cycle; normal sampling uses cached typed arrays and Hermite math without per-frame profile reconstruction.
- Playwright browser smoke has passed on the desktop Forest Bump & Jump launch, mobile Forest Bump & Jump launch, and mobile Snow Bump & Jump launch. It also continues to launch Cup and Endless and reports no uncaught runtime errors.
- Self-audit: the provider remains isolated to Bump & Jump Forest. Cup/Endless continue to use their existing road-pattern path; Bump & Jump non-Forest retains legacy elevation. The earlier legacy fallback regression was fixed and the full suite passed afterward.


### Milestone 7 — Release and deployment
- Pull request #193 merged into main on 2026-12-27 as merge commit `b50b6cc3f2c367a60c4d385ca6af186c1141fb5f`.
- Final pull-request checks passed on the final reviewed head: source validation and app/game validation (runs 52170036615 and 52170036649).
- Post-merge main-branch source validation and app/game validation both passed (runs 52170282994 and 52170282993).
- GitHub Pages build and deployment succeeded (run 52170281477). No Cloudflare services or leaderboard configuration were changed.
- Production URL: https://kvaldes84.github.io/Arcaderacer/
- Remaining acceptance gate: user gameplay verification of Bump & Jump Forest on the deployed production build, including grade feel, road/terrain alignment, hazard visibility and bridge-jump fairness, normal jump/camera behavior, and a non-Forest Bump & Jump control run.
