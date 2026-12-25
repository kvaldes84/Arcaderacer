# Bump & Jump Vehicle Destruction Project Log

Repository: `kvaldes84/Arcaderacer`
Feature branch: `feature/bump-jump-destruction`
Baseline branch: `main`
Baseline commit: `474c92c62a4c9847d233c4edf53ddc33875328c0`
Status: Stages 3–5 accepted by live review; Stage 6 SUV/pickup heavy-vehicle breakup implemented and deployed to the isolated preview for live acceptance.

## Authority and scope

Implement a reusable vehicle destruction presentation system for Bump & Jump. Existing gameplay remains authoritative. The system is downstream of gameplay outcomes and must not add destruction conditions or change physics, collision envelopes, AI, hazards, spawns, scoring, distance progression, difficulty, restart, or menu behavior.

Cloudflare is out of scope. Use GitHub/GitHub Pages only.

## Stage 1 — Repository audit and baseline

### Verified architecture

- Three.js r180 is vendored locally. Vehicles are procedurally constructed; there are no external vehicle model files in the current vehicle pipeline.
- `src/vehicles.js` constructs the default car and procedural civilian traffic (including SUVs, pickups, box trucks and semis).
- `src/vehicles/VehicleCatalog.js` is the central player vehicle catalog and creates independent model roots. The current selectable set is Default, IROC, Ferrari F40, Mustang GT and Bronco II.
- `src/vehicles/VehicleBounds.js` measures model geometry and supplies vehicle bounds.
- The default car uses module-level geometry and a shared material cache. Each creation has an independent scene hierarchy, body, mesh instances and wheel pivots.
- Procedural traffic uses shared box geometry, cached wheel geometry, shared materials and shared shadow resources. Each traffic vehicle has its own scene hierarchy.
- Custom player models generally create per-instance detailed geometry/materials and track owned resources for disposal. F40, Mustang and Bronco II expose `userData.externalComponents`; Default and IROC expose useful group/object references but not the same standardized component map.
- The box truck has separate cab and cargo groups. The semi has separate tractor and trailer groups. Their wheels are independent pivots.
- Bump & Jump opponents are managed separately by `src/bump-jump/EnemyField.js`; they do not enter the ordinary Cup/Endless traffic list.
- `EnemyField.removeFromGameplay()` currently removes destroyed opponents and disposes instance-owned resources. Destruction presentation must take ownership before this cleanup.
- Existing effects are pooled point buffers: 36 dust, 20 sparks and 20 wisps. These are not vehicle-part debris.
- Audio is synthesized through the existing Web Audio `AudioEngine`. Existing sounds include bump, crash, rail crash, debris impact and semi drop.
- Rendering uses Three.js WebGL, ACES tone mapping, High/Low/Auto settings and adaptive resolution. Low quality currently reduces rendering resolution; it does not independently reduce destruction detail.

### Verified gameplay destruction paths

- `JumpInteractions.destroyEnemy()` marks an enemy inactive/destroyed and hides its model. Ordinary vehicles can be destroyed by a player stomp.
- A semi is immune to player stomp. The existing self-check explicitly asserts no stomp is registered and the semi remains active.
- `JumpInteractions` also destroys an NPC that contacts an active debris hazard. The existing self-check explicitly asserts that a semi is destroyed by debris contact. A nearby source comment saying semis are exempt is stale and contradicts the tested implementation.
- `BumpJumpRoadSystem.destroyEnemyAtRoadHazard()` explicitly excludes semis. The authored road-piece hazards do not destroy semis through this function.
- Semi rear-bumper collision handling preserves the semi; qualifying contact can destroy the vehicle behind it or end the player's run.
- `EnemyField.update()` has a generic barrier-impact path that marks any opponent destroyed without checking vehicle class. Whether a semi can reach this condition in normal play has not been established; investigate before treating it as a semi destruction presentation trigger or changing gameplay.
- `endBumpJump()` immediately enters game-over, clears input, interrupts the jump camera, plays a crash sound and displays the existing result screen. There is no player wreck animation today.

### Baseline tests

The latest recorded main-branch GitHub Actions runs for baseline commit `474c92c62a4c9847d233c4edf53ddc33875328c0` passed:
- Source validation, including JavaScript syntax and local imports.
- Full `npm test` suite.
- App/game validation.
- Playwright Chromium browser smoke test for Cup and Endless.

The browser smoke test does not exercise Bump & Jump destruction. Existing Bump & Jump self-checks cover stomp immunity and debris destruction. The repository's prior Stage 10 QA record documents a three-minute opponent-field soak and resource-lifecycle checks, but that historical headless test is not proof of rendered browser or mobile performance.

No source changes were made during the audit.

## Stage 2 — Approved design decisions

### Creative direction

Use hybrid arcade destruction: immediate, readable and forceful, with class-specific mass and motion. Do not add health, damage states, collision hazards or simulation damage mechanics.

### Profiles

1. Standard passenger car: fast body motion; detach wheels and actual separately modeled parts only.
2. Heavier car/SUV/pickup: heavier motion and stronger effects, using actual model groups and component availability.
3. Box truck: heavier profile; cab and cargo groups can react independently.
4. Semi: signature hazard destruction; tractor and trailer react independently, with a temporary destruction-only articulation pivot at the fifth wheel where supported.
5. Player: highest-priority, more cinematic crash presentation, without delaying the existing game-over transition.

### Component strategy

- Prefer actual instance mesh/group references and component maps.
- Use existing wheel pivots and separate commercial-vehicle groups.
- Default and IROC models do not expose the same standardized component map as F40, Mustang and Bronco II. Use their available body/cabin/shell/spoiler/wheel references and a simplified body fallback.
- Never invent hood, door or panel separation where the model is a unified shell.
- Shared geometry/materials remain immutable. Use independent scene objects/transforms and retain instance-owned resources until the wreck is cleaned up.

### Event and lifecycle design

Gameplay systems decide destruction. The presentation layer receives a one-time event containing vehicle identity, model identity, cause, position/orientation, speed and only reliable available impact information.

The destruction controller owns:
- Duplicate-event prevention.
- Vehicle-instance ownership transfer.
- Profile selection.
- Component breakup and motion.
- Effects/audio/camera coordination.
- Distance/importance/quality-based budgets.
- Aftermath and deterministic cleanup.

The original gameplay vehicle must stop participating in gameplay immediately. Its visual instance may remain in the scene under destruction-controller ownership until cleanup. No gameplay collision is added to debris.

### Semi rule

The verified debris-hazard destruction outcome is eligible for the semi signature presentation. Stomp remains immune. Authored road-piece hazards and ordinary bumper collisions must not gain semi destruction. Investigate the generic barrier-impact path before integrating it for semis; do not change gameplay without first reporting a reproducible discrepancy.

### Presentation and performance

- Near: full supported component breakup and richer effects.
- Medium: reduced component count and shorter aftermath.
- Far: simplified body motion and minimal effects.
- Player always has highest priority; nearby semi events outrank ordinary distant NPC events.
- Reuse existing particle/audio/rendering systems where practical.
- Low quality retains readable destruction; High can add detail.
- Exact distances, simultaneous wreck limits and fragment budgets are established through browser/performance testing, not guessed.
- No external paid assets or runtime dependencies.

## Stages and gates

1. Audit/baseline — complete.
2. Holistic design — complete.
3. Core event/lifecycle/ownership foundation — implemented; automated isolation, duplicate-event and cleanup checks pass; live visibility acceptance is pending.
4. Ordinary car destruction — all applicable models, player/NPC shared-model isolation, direction/readability, quality settings.
5. Larger truck destruction — box truck and other applicable heavy traffic.
6. Semi hazard destruction — debris trigger only; stomp immunity and other hazard exclusions.
7. Player destruction — all selectable player models; game-over/restart/menu preservation.
8. Integrated presentation polish — audio, camera, effects, aftermath and class cohesion.
9. Performance/stress/regression — long sessions, repeated restarts, simultaneous events, Low/High, desktop/mobile and other-mode regression.
10. Final release candidate — prompter live acceptance.
11. Production merge/deployment — GitHub/GitHub Pages only, followed by production verification.

At each required live-test gate, stop for the prompter's actual game test. If it fails, reproduce, fix and retest before proceeding.

## Current status

- Stage 1: complete.
- Stage 2: complete.
- Feature branch created from main.
- Stage 3 event/lifecycle/ownership implementation remains in open, unmerged PR #157; all jump, camera, destruction-visibility and wheel/chassis live review items have now passed.
- Added cause labels to existing destruction outcomes without changing their conditions.
- Added one-time destruction capture, instance ownership transfer, a bounded wreck lifecycle, and initial class motion profiles.
- Added targeted tests for duplicate capture, semi stomp exclusion, existing debris-hazard eligibility, ownership transfer, and shared/instance-owned resource cleanup.
- Source validation passed, including JavaScript syntax, local imports and the full `npm test` suite.
- App/game validation passed, including Playwright Chromium smoke tests that launched Cup, Endless and Bump & Jump without uncaught runtime errors.
- The isolated preview is refreshed through PRs #159 and #161, both merged to `main`; direct GitHub Pages URL reachability is not independently confirmed.
- Stage 4 ordinary passenger-car breakup is now implemented on the feature branch. The new live gate is the isolated preview review of detached parts, direction/readability and performance.
- No clarification is currently required.
- Next action: prompter live review of Stage 4 passenger-car component breakup; do not proceed to Stage 5 until this gate passes.


## Live gate 1 — failed visual test and corrective pass

The prompter's first live test reported no visible destruction. Treating this as a failed gate exposed a presentation/readability issue in the original foundation: the intact vehicle only received a subtle, short-lived tumble and the chase camera did not frame the wreck.

Corrective changes on the feature branch:
- Increased the class-based whole-vehicle motion and extended the wreck lifetime (passenger 1.55s, heavy 1.72s, semi 2.05s).
- Added a bright, expanding impact ring, flash and seven lightweight fragments at the destroyed vehicle's actual position. These are presentation-only and have no collision/gameplay behavior.
- Added a short eased camera glance toward the wreck, disabled when Reduced Motion is enabled.
- Added targeted assertions for impact-effect creation/animation, camera-focus easing, ownership transfer and deterministic cleanup.
- Preserved the semi rule: stomp remains ineligible; only the already-existing debris-hazard destruction outcome can trigger semi presentation.

The initial live test did not pass. The corrective feature-branch head passed Source validation (syntax, imports and full `npm test`) and App/game validation (Playwright Chromium smoke test for Cup, Endless and Bump & Jump). The refreshed isolated preview snapshot was merged through PR #159; its own Source and App/game validation also passed. Stage 4 remains blocked until the user can clearly see ordinary-vehicle destruction in the browser preview.


## Jump arc and camera prerequisite — automated validation complete; live gate pending

The prompter's second visual test reported that a box truck tipped over but the jump camera did not visibly change, and the impact ring, flying fragments and destruction tumble were not visible. The prompter identified the abrupt jump-camera transitions as a likely contributor and requested a two-second NES-inspired jump revision before retesting destruction.

Implemented on the feature branch:
- Replaced the previous 2.96-second multi-phase jump (including a two-second apex hold) with a continuous 2.00-second arc: 1.00 second rising and 1.00 second falling.
- The height follows a smooth continuous arc with no apex suspension. The chassis pitches nose-up during ascent and nose-down during descent.
- A second jump press during flight is ignored; it no longer cancels or forces an early drop.
- The camera blends position, orientation and FOV from the normal chase pose into the established peak-jump HOLD composition, then blends back as the car descends. Existing orbit/framing/visibility logic is retained, while hard phase switches are removed.
- Existing airborne background motion blur is retained during ascent and descent.

Historical-source qualification: the NES manual documents the A-button jump and directional-pad control while jumping, but does not state a numerical duration or height curve. The exact two-second timing and continuous arc implement the prompter's explicit design description, informed by the NES behavior; this is not claimed to be a frame-exact ROM reproduction.

Automated validation on the current feature head:
- Source validation run 901 passed, including JavaScript syntax, local imports and the complete `npm test` suite.
- App/game validation run 868 passed, including the complete regression suite and real-browser Chromium smoke test launching Cup, Endless and Bump & Jump without uncaught runtime errors.
- Isolated preview refresh PR #161 passed Source validation run 902 and App/game validation run 869, then merged to `main`. It changes only the three files under `preview/bump-jump-destruction/`; production game source remains unchanged.
- Feature PR #157 remains open and unmerged. No Cloudflare services were used.

The updated preview is ready for the prompter's live test. The gate is specifically to confirm the two-second rise/fall, visible camera ease-in/ease-out, and the previously implemented destruction ring, fragments and vehicle motion. Stage 4 remains blocked until the prompter confirms that the destruction presentation is now visible.


## Player wheel/chassis follow-up — automated validation passed; live gate pending

The prompter confirmed the two-second jump, eased jump camera and destruction presentation were working, but reported that the body pitched independently while the wheels remained stationary, making the body appear to pass through them.

Root cause confirmed in `src/vehicles.js`: `animateCar` applied jump pitch/roll to `userData.body`, while each wheel pivot remained a sibling under the vehicle root.

Correction:
- During Bump & Jump, create a shared sprung-chassis group and reparent the body shell plus all four wheel pivots into it, preserving their world transforms.
- Apply jump pitch/roll to the shared chassis so body and wheels move together.
- Keep body-shell stretch and ride-height animation on the shell only, preventing tire geometry from stretching.
- Add a small suspension droop to the wheel pivots while airborne; smoothly return the wheels to their rest positions after landing.
- Apply to all five selectable player vehicles: default, IROC, F40, Mustang GT and Bronco II.
- Do not change the jump arc, camera, collisions, scoring, enemy behavior, hazards or other modes.

Automated validation:
- Source validation run 907 passed, including JavaScript syntax, local imports and full self-check.
- App/game validation run 874 passed, including full regression and Chromium browser smoke.
- New self-check creates all five selectable models and verifies body/wheel common chassis parenting, matching pitch/roll orientation, independent body stretch, suspension droop and landing recovery.
- Isolated preview PR #162 contains only `preview/bump-jump-destruction/src/vehicles.js`; its Source validation run 908 and App/game validation run 875 both passed. PR #162 merged to `main` as `99726050c16b143bd01d08103dd26b6fbc8a3f6b`; GitHub Pages build/deployment run 158 completed successfully.

PR #157 remains open and unmerged. Next gate is a live preview retest confirming all four wheels follow the pitched body with visible suspension movement, while the previously accepted jump, camera and destruction behavior remain intact. Do not proceed to Stage 4 until that live gate passes.


## Stage 3 acceptance — live review passed

The prompter confirmed all remaining Stage 3 review items passed:
- Two-second continuous jump arc.
- Smooth transition into and out of the established jump camera view.
- Visible destruction impact ring, flash, fragments and wreck motion.
- All four player wheels follow the pitched chassis, with suspension movement and recovery.

Stage 3 is accepted. PR #157 remains open and unmerged so the complete feature can continue through its staged release process.

## Stage 4 — ordinary passenger-car component breakup

Implemented on `feature/bump-jump-destruction`:
- Added `src/bump-jump/VehicleBreakup.js`, a presentation-only component breakup helper.
- On existing ordinary-car destruction outcomes, detach the two actual wheel pivots on the impact-facing side. The opposite wheel pair remains attached.
- For the F40, detach only modeled front-bumper assemblies, rear-wing assemblies and side mirrors.
- For the Mustang GT, detach only modeled front-bumper, rear-bumper, rear-wing and side-mirror assemblies.
- Default and IROC use continuous body shells without modeled removable doors/hood panels; their actual wheel pivots detach, while the unified body remains intact.
- SUVs, pickups, box trucks and semis are deliberately excluded from this stage and retain the existing whole-body presentation for their later stages. Bronco II is treated with the SUV/heavy-vehicle stage, not as a passenger coupe.
- Detached assemblies receive bounded presentation-only ballistic motion, one bounce and damping. They have no gameplay collision and cannot affect the player, opponents, hazards or scoring.
- Cleanup removes detached objects before the vehicle's instance-owned resources are disposed. Shared geometry/materials are not mutated or disposed.
- Existing gameplay destruction causes remain authoritative. No new destruction condition, physics rule, collision envelope, spawn, scoring, enemy behavior or mode flow was added.

Automated coverage:
- Added per-model breakup checks for Default, IROC, F40 and Mustang.
- Verified two impact-side wheels detach, separate F40/Mustang assemblies are included, detached motion remains finite, cleanup is deterministic, and an independent second vehicle instance remains unchanged.
- Source validation run 912 passed, including syntax, local imports and the full self-check.
- App/game validation run 879 passed, including the full regression suite and Chromium browser smoke test.
- Low/High quality settings are unchanged; this stage keeps the core component set bounded and readable in both. Quality-specific detail/performance tuning remains part of Stage 9.

Stage 4 passed the live review. Production remains unchanged. Stage 5 now implements the separate box-truck and semi-truck breakup systems; its isolated preview is the next live gate.


Stage 4 isolated preview deployment:
- Preview-only PR #163 merged to `main` as `b873ff7f455e89c3675d46e795e6d4495d806c49`.
- PR #163 changed only `preview/bump-jump-destruction/src/bump-jump/BumpJumpDestructionController.js` and added `preview/bump-jump-destruction/src/bump-jump/VehicleBreakup.js`.
- Preview PR Source validation run 914 and App/game validation run 881 passed.
- GitHub Pages build/deployment run 159 completed successfully.
- Live preview: https://kvaldes84.github.io/Arcaderacer/preview/bump-jump-destruction/
- Production game source remains unchanged. Feature PR #157 remains open and unmerged pending Stage 4 live acceptance and later stages.


## Stage 4 live acceptance

The prompter confirmed Stage 4 passed all review items, including both impact directions, readable passenger-car breakup, and preservation of the previously accepted jump/camera/effect behavior. Stage 4 is accepted.

## Stage 5 — box-truck and semi-truck component breakup

Implemented on `feature/bump-jump-destruction`:

### Box truck
- Detach the existing cab group and cargo-body group as two separate assemblies.
- The front axle follows the cab; tandem rear axles follow the cargo body.
- One impact-side front wheel and one impact-side rear wheel detach independently.
- Cab and cargo body receive different heavier motion so their separation is legible; the remaining chassis/frame is retained as the central wreck.

### Semi
- Detach the existing tractor and 53-foot trailer as separate assemblies.
- Tractor front/tandem wheels follow the tractor; trailer tandem wheels follow the trailer.
- One impact-side tractor-front wheel and one impact-side trailer-rear wheel detach independently.
- The trailer assembly rotates around the existing fifth-wheel connection, creating a supported yaw swing/jackknife motion. No invented hinge was added to the source vehicle.
- Tractor and trailer use slower, heavier movement than passenger cars and box trucks.

### Shared behavior and constraints
- Both truck classes use four bounded presentation pieces per destruction event: two selected wheel assemblies plus the two major modeled assemblies.
- Heavy-truck impact rings, flashes and fragments scale up by vehicle class. Box trucks and semis also receive separate synthesized impact cues.
- Debris uses the actual road-surface height, including road elevation, rather than assuming a world-zero floor.
- Detached pieces receive presentation-only movement, one bounce and damping. They do not collide with gameplay objects or affect physics, hazards, scoring, or vehicle destruction.
- Existing outcomes remain authoritative: box trucks use their current destruction causes; semis are eligible only for the existing `debris-hazard` destruction cause. Semi stomp immunity is unchanged.
- SUVs, pickups and the Bronco II remain deferred to their own heavy-vehicle stage.
- Shared traffic geometry/materials are not disposed or mutated. Detached assemblies are cleaned before the model instance is released.

Automated coverage:
- Tested box truck and semi breakup from both impact directions.
- Verified cab/cargo and tractor/trailer group separation, correct wheel grouping, two impact-side wheel detachments, and semi trailer yaw at the fifth-wheel pivot.
- Verified finite motion, elevated-road floor placement, deterministic cleanup, repeated event suppression, multiple simultaneous truck events, and the active-wreck cap.
- Verified semi stomp remains ineligible and the debris-hazard outcome remains eligible.
- Source validation run 920 passed, including syntax, local import resolution and the complete self-check.
- App/game validation run 887 passed, including the complete regression suite and real-browser smoke test.
- The latest follow-up commit only moves the deferred-vehicle set to module scope and corrects a stale Stage 4 comment; its validation runs are pending.

The isolated Stage 5 preview is the next live gate. Review box-truck cab/cargo separation and semi tractor/trailer separation, including trailer swing, wheel behavior, the distinct impact cues, and repeated/multiple destruction events. Also confirm that a semi still cannot be destroyed by a jump and that the accepted passenger-car, jump and camera behavior remains intact. Production remains unchanged.


Stage 5 isolated preview deployment:
- Preview-only PR #164 merged to `main` as `21c52ff81b99a0799aa4df9a6c3b01155d067170`.
- PR #164 changed only four files under `preview/bump-jump-destruction/`: `src/audio.js`, `src/game.js`, `src/bump-jump/BumpJumpDestructionController.js`, and `src/bump-jump/VehicleBreakup.js`.
- Preview PR Source validation run 923 and App/game validation run 890 passed.
- GitHub Pages build/deployment run 160 completed successfully.
- Live preview: https://kvaldes84.github.io/Arcaderacer/preview/bump-jump-destruction/
- Production game source remains unchanged. Feature PR #157 remains open and unmerged pending Stage 5 live acceptance and later stages.


## Semi rear-bumper landing correction

The Stage 5 live test passed overall but exposed a player-death false positive when landing on or beyond the semi's rear trailer area. The prior fatal check treated a longitudinal body-overlap state as a new rear-bumper impact, even when the player's front bumper had already passed the semi's rear bumper before landing.

Correction on the feature branch:
- A fatal player/semi event now requires the player's front bumper to cross the semi's rear bumper during the current fixed step, with lateral overlap inside the semi's narrow rear-bumper zone.
- If the player is already overlapping or has passed the semi rear bumper when landing, the collision system skips the false longitudinal semi response: no player death, shove, or speed penalty.
- Side contact remains nonfatal. NPC-versus-semi rear-bumper behavior is unchanged.
- No semi stomp destruction, debris eligibility, jump timing, scoring, spawn, or other mode rules are changed.

Targeted regression checks cover a genuine front-to-rear bumper crossing, landing beyond the rear bumper, landing while already overlapping, and a laterally offset approach.


## Stage 6 — SUV, pickup and Bronco II heavy-vehicle breakup

Implemented on `feature/bump-jump-destruction`:
- SUVs now expose their actual greenhouse/cabin and front fascia as separate assemblies while retaining the lower body/chassis as the central wreck. The impact-side front and rear wheels detach independently.
- Pickups now expose their existing cab and open cargo-bed geometry as separate assemblies. The front and rear wheel on the impact side detach independently; the chassis and bumper structure remain the central wreck.
- The selectable Bronco II receives reusable heavy-vehicle breakup support using only existing modeled front/rear bumpers and impact-side wheel pivots. Its continuous body shell is not falsely divided into doors or panels.
- Heavy-class motion uses slower, weightier motion than passenger cars, with a modestly larger impact burst and distinct synthesized SUV/pickup impact cues.
- Existing gameplay outcomes remain authoritative. No collision, damage, stomp, hazard, AI, spawn, scoring, jump, or mode rules are changed.
- Shared traffic geometry/materials remain immutable; each breakup is bounded to four independently animated pieces and is cleaned before instance resources are released.

Automated regression coverage:
- Both impact directions for SUV and pickup, including exact assembly separation, impact-side wheel selection, elevated-road debris floor, finite motion, cleanup, and isolation from a second vehicle instance.
- Both impact directions for Bronco II, verifying only its existing front/rear bumper assemblies and two impact-side wheels detach.
- Existing passenger-car, box-truck, semi, semi stomp immunity, debris eligibility, lifecycle, duplicate suppression, and wreck-cap checks remain in the same suite.

Stage 6 live acceptance: the prompter confirmed the SUV, pickup and Bronco II preview passed. Stage 6 is accepted.


## Stage 5 live acceptance

The prompter confirmed the Stage 5 box-truck and semi-truck destruction presentation works. The subsequent semi rear-bumper landing correction was also verified in both required cases:
- Landing on or beyond the semi's rear area without a new player-front-bumper/rear-bumper contact does not kill or shove the player.
- A genuine player-front-bumper contact with the semi's rear bumper remains fatal.
Stage 5 is accepted. Semi stomp immunity and the existing debris-hazard destruction outcome remain unchanged.

## Stage 6 isolated preview deployment

- SUV and pickup heavy-vehicle breakup, Bronco II reusable heavy-vehicle breakup support, class-scaled impact effects and synthesized impact cues are implemented on `feature/bump-jump-destruction`.
- Feature Source validation run 932 and App/game validation run 899 passed, including the complete `npm test` suite and Chromium Cup smoke test.
- Preview-only PR #166 merged to `main` as `a959ea0733beacf7f7095509cd148f8da1de957c`. It changes only six files under `preview/bump-jump-destruction/`.
- Preview Source validation run 933 and App/game validation run 900 passed.
- Main Source validation run 934 and App/game validation run 901 passed.
- GitHub Pages build/deployment run 162 completed successfully.
- Live preview: https://kvaldes84.github.io/Arcaderacer/preview/bump-jump-destruction/
- Production game source remains unchanged. Feature PR #157 remains open and unmerged.

Live acceptance scope:
- SUV NPCs: cabin/front-fascia separation and impact-side front/rear wheels.
- Pickup NPCs: cab/cargo-bed separation and impact-side front/rear wheels.
- Bronco II: the reusable breakup helper is automated-tested against its modeled bumpers and wheels; player crash presentation remains the separate Stage 7 scope and is not activated in this preview.
- Verify both impact directions, repeated events, Low/High quality, and preservation of previously accepted passenger-car, box-truck, semi, jump, camera and collision behavior.


## Stage 7 — player cinematic crash and destruction

Implemented on `feature/bump-jump-destruction`:
- Fatal Bump & Jump outcomes now create a separate crash instance of the exact selected player vehicle and paint. The reusable player model remains intact and is restored for restart; other game modes are unaffected.
- The player-specific wreck uses a longer, stronger tumble profile, model-supported assembly and wheel breakup, a larger impact flash/ring, twelve evenly distributed fragments, fourteen bright sparks, and three rising smoke puffs.
- Added a dedicated synthesized player-wreck audio layer while retaining the existing reason-specific crash audio.
- A brief camera move reframes the wreck; it respects Reduced Motion. The game-over transition remains immediate and does not wait for the cinematic.
- Crash placement uses the selected model's own ride height and current road position/heading.
- Wrecks, detached components, sparks, smoke, and owned model resources are cleaned deterministically on restart/menu. No collision, physics, score, distance, crash-reason, or gameplay rules are changed.

Automated regression coverage:
- Player crash capture for Default, IROC, F40, Mustang GT and Bronco II.
- Confirms the reusable player model and its wheels are untouched, the dedicated crash copy receives the breakup, player-only impact fragments/sparks/smoke are created and fade, motion remains finite, and all temporary materials/instances are cleaned.
- Existing NPC breakup, semi stomp immunity/debris eligibility, repeated-event, active-wreck-cap, and cleanup checks remain covered.

Stage 7 validation:
- Feature Source validation run 947 and App/game validation run 914 passed, including the full regression suite and Chromium browser smoke test.
- Preview-only PR #167 merged to main as `36d761751c2aa7fb39b91ebcb39b8106d21a6ef0`; it added the player crash instance, profile, audio and camera sequence under `preview/bump-jump-destruction/`.
- Preview-only PR #168 merged to main as `48fb651797226d2987dfa39a5eb517ad31ad8c77`; it added the player-only sparks/smoke and final ride-height/camera alignment. Both preview PRs changed only files under the preview directory; production game source remains unchanged.
- Final preview Source validation run 948 and App/game validation run 915 passed.
- Main Source validation run 949 and App/game validation run 916 passed.
- GitHub Pages deployment run 164 completed successfully.
- Live preview: https://kvaldes84.github.io/Arcaderacer/preview/bump-jump-destruction/
- Feature PR #157 remains open and unmerged.

## Stage 7 live acceptance

The prompter verified Stage 7 in the isolated live preview. Stage 7 is accepted. The player crash presentation is complete across the selectable player fleet, with the reusable player vehicle preserved for restart and other modes. Existing game-over timing, score/distance, gameplay rules, NPC destruction behavior, semi stomp immunity and jump behavior remain unchanged.

All seven destruction stages are complete. The full Bump & Jump destruction feature is ready for production integration.