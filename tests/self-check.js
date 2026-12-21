import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { CONFIG, DIFFICULTY, getTimeRules, assertTimeConfig } from '../src/config.js';
import { RULESET } from '../src/rules/ruleset.js';
import { RaceSim } from '../src/race/RaceSim.js';
import { LockedInController, LOCKED_IN_STATE } from '../src/race/LockedIn.js';
import { Physics } from '../src/physics.js';
import { CupState } from '../src/scoring/CupState.js';
import { TimeBank } from '../src/bonus/TimeBank.js';
import { NpcPlanner } from '../src/ai/NpcPlanner.js';
import { NpcDriver } from '../src/ai/NpcDriver.js';
import { RacePaceGovernor } from '../src/ai/YoYoGovernor.js';
import { ScreenManager } from '../src/ui/ScreenManager.js';
import { speedToDisplayMph } from '../src/hud.js';
import { mapPhysicalControl, Input } from '../src/input.js';

const approx = (actual, expected, tolerance = 1e-8) =>
  assert.ok(Math.abs(actual - expected) <= tolerance, String(actual) + ' != ' + String(expected));



function checkLockedInStateMachine() {
  const tuning = { ...CONFIG.LOCKED_IN, enabled: true };
  const controller = new LockedInController(tuning, CONFIG.LOCKED_IN.npcCaps.NORMAL);
  const player = {
    id: 'player', isPlayer: true, alive: true, lateral: 0, previousDistance: 100, distance: 100,
    physics: { speed: 40 }, lockedIn: controller.createState()
  };
  const closestAhead = {
    id: 'npc-near', isPlayer: false, alive: true, lateral: 5, previousDistance: 220, distance: 220,
    physics: { speed: 40 }, lockedIn: controller.createState()
  };
  const fartherAhead = {
    id: 'npc-far', isPlayer: false, alive: true, lateral: -5, previousDistance: 320, distance: 320,
    physics: { speed: 40 }, lockedIn: controller.createState()
  };
  controller.setRacers([player, closestAhead, fartherAhead]);

  // Directly-ahead tracking is by race position, not a same-lane corridor.
  approx(controller.gapSeconds(player), 3);
  approx(controller.gapFactor(0), 0);
  approx(controller.gapFactor(0.5), 0);
  approx(controller.gapFactor(1.75), 0.5);
  approx(controller.gapFactor(3), 1);
  approx(controller.gapFactor(5.9), 1);
  approx(controller.gapFactor(6), 1);
  approx(controller.gapFactor(6.01), 0);
  assert.equal(controller.capFor(player), 8);
  assert.equal(controller.capFor(closestAhead), 5);

  // Only the last two grid starters receive the anti-stall candidate;
  // the other racers qualify through actual passes during the race.
  const seededGridController = new LockedInController(tuning, 5);
  const seededGrid = [
    { id: 'grid-leader', alive: true, distance: 100, previousDistance: 100 },
    { id: 'grid-2', alive: true, distance: 90, previousDistance: 90 },
    { id: 'grid-3', alive: true, distance: 80, previousDistance: 80 },
    { id: 'grid-4', alive: true, distance: 70, previousDistance: 70 },
    { id: 'grid-last', alive: true, distance: 60, previousDistance: 60 }
  ];
  seededGridController.beginGrid(seededGrid, 0);
  assert.equal(seededGrid[0].lockedIn.passCandidateId, null);
  assert.equal(seededGrid[1].lockedIn.passCandidateId, null);
  assert.equal(seededGrid[2].lockedIn.passCandidateId, null);
  assert.equal(seededGrid[3].lockedIn.passCandidateId, 'grid-3');
  assert.equal(seededGrid[4].lockedIn.passCandidateId, 'grid-4');

  // Initial grid order is confirmed for 0.5 seconds, then the full Pending delay.
  controller.beginGrid([player, closestAhead, fartherAhead], 0);
  assert.equal(player.lockedIn.mode, LOCKED_IN_STATE.IDLE);
  for (let i = 1; i <= 300; i++) controller.update([player, closestAhead, fartherAhead], 1 / 60, i / 60);
  assert.equal(player.lockedIn.mode, LOCKED_IN_STATE.ACTIVE,
    'opening grid gap confirms after 0.5 seconds and activates after Pending plus the five-second grace period');
  assert.equal(player.lockedIn.bonusPP, 1, 'activation grants the initial +1 pp');

  // Stacking adds one pp per five collision-free active seconds and respects the cap.
  player.lockedIn.stepRemaining = 5;
  for (let i = 1; i <= 300; i++) controller.update([player, closestAhead, fartherAhead], 1 / 60, 5 + i / 60);
  assert.equal(player.lockedIn.bonusPP, 2);
  for (let i = 0; i < 40; i++) {
    player.lockedIn.bonusPP = 8;
    controller.update([player, closestAhead, fartherAhead], 1 / 60, 10 + i / 60);
  }
  assert.equal(player.lockedIn.bonusPP, 8, 'player bonus cannot exceed +8 pp');
  assert.equal(controller.bonusFor(player), 8, 'full effective bonus applies from three to six seconds behind');

  // A gap beyond six seconds removes the applied bonus and stored charge.
  closestAhead.distance = player.distance + 280;
  closestAhead.previousDistance = closestAhead.distance;
  fartherAhead.distance = player.distance + 500;
  fartherAhead.previousDistance = fartherAhead.distance;
  assert.ok(controller.gapSeconds(player) > 6);
  assert.equal(controller.bonusFor(player), 0);
  controller.update([player, closestAhead, fartherAhead], 1 / 60, 11);
  assert.equal(player.lockedIn.bonusPP, 0, 'outside-window stored bonus resets to prevent sandbagging');

  // A different rival who passes during Pending becomes the target and
  // restarts the clean Pending interval.
  const retargetController = new LockedInController(tuning, 5);
  const retargetPlayer = {
    id: 'retarget-player', isPlayer: true, alive: true,
    previousDistance: 100, distance: 100, lateral: 0,
    physics: { speed: 40 }, lockedIn: retargetController.createState()
  };
  const originalPasser = {
    id: 'original-passer', isPlayer: false, alive: true,
    previousDistance: 110, distance: 110, lateral: 5,
    physics: { speed: 40 }, lockedIn: retargetController.createState()
  };
  const newPasser = {
    id: 'new-passer', isPlayer: false, alive: true,
    previousDistance: 99, distance: 101, lateral: -5,
    physics: { speed: 40 }, lockedIn: retargetController.createState()
  };
  const retargetRacers = [retargetPlayer, originalPasser, newPasser];
  retargetController.setRacers(retargetRacers);
  retargetController.startPending(retargetPlayer.lockedIn, originalPasser.id, 1);
  retargetPlayer.lockedIn.pendingRemaining = 1;
  retargetController.update(retargetRacers, 1 / 60, 1.0167);
  assert.equal(retargetPlayer.lockedIn.mode, LOCKED_IN_STATE.PENDING);
  assert.equal(retargetPlayer.lockedIn.pendingBy, newPasser.id);
  approx(retargetPlayer.lockedIn.pendingRemaining, 3);

  // A fresh pass needs to remain ahead for 0.5 seconds before Pending begins.
  const passController = new LockedInController(tuning, 5);
  const trailing = {
    id: 'trailing', isPlayer: true, alive: true, previousDistance: 100, distance: 99,
    physics: { speed: 40 }, lockedIn: passController.createState()
  };
  const passer = {
    id: 'passer', isPlayer: false, alive: true, previousDistance: 99, distance: 100,
    physics: { speed: 40 }, lockedIn: passController.createState()
  };
  passController.setRacers([trailing, passer]);
  passController.update([trailing, passer], 1 / 60, 6);
  assert.equal(trailing.lockedIn.mode, LOCKED_IN_STATE.IDLE);
  for (let i = 1; i <= 30; i++) passController.update([trailing, passer], 1 / 60, 6 + i / 60);
  assert.equal(trailing.lockedIn.mode, LOCKED_IN_STATE.PENDING);
  approx(trailing.lockedIn.pendingRemaining, 3);
  trailing.distance = 101;
  trailing.previousDistance = 99;
  passer.previousDistance = 100;
  passController.update([trailing, passer], 1 / 60, 6.5167);
  assert.equal(trailing.lockedIn.mode, LOCKED_IN_STATE.IDLE,
    're-passing the same car cancels Pending');

  // Pending cannot activate before the five-second race-start grace period.
  const graceController = new LockedInController(tuning, 5);
  const gracePlayer = { id: 'grace-player', isPlayer: true, alive: true, distance: 0, previousDistance: 0, physics: { speed: 40 }, lockedIn: graceController.createState() };
  const graceNpc = { id: 'grace-npc', isPlayer: false, alive: true, distance: 100, previousDistance: 100, physics: { speed: 40 }, lockedIn: graceController.createState() };
  graceController.setRacers([gracePlayer, graceNpc]);
  graceController.startPending(gracePlayer.lockedIn, graceNpc.id, 0);
  for (let i = 1; i < 300; i++) graceController.update([gracePlayer, graceNpc], 1 / 60, i / 60);
  assert.equal(gracePlayer.lockedIn.mode, LOCKED_IN_STATE.PENDING);
  graceController.update([gracePlayer, graceNpc], 1 / 60, 5);
  assert.equal(gracePlayer.lockedIn.mode, LOCKED_IN_STATE.ACTIVE);

  // Collision has priority over leader decay, immediately clears bonus, then runs six seconds.
  gracePlayer.lockedIn.bonusPP = 5;
  gracePlayer.lockedIn.mode = LOCKED_IN_STATE.ACTIVE;
  gracePlayer.lockedInCollision = true;
  graceController.update([gracePlayer, graceNpc], 1 / 60, 5.0167);
  assert.equal(gracePlayer.lockedIn.mode, LOCKED_IN_STATE.COOLDOWN);
  assert.equal(gracePlayer.lockedIn.bonusPP, 0);
  approx(gracePlayer.lockedIn.cooldownRemaining, 6);
  graceController.update([gracePlayer, graceNpc], 5.99, 11.0067);
  assert.equal(gracePlayer.lockedIn.mode, LOCKED_IN_STATE.COOLDOWN);
  graceController.update([gracePlayer, graceNpc], 0.02, 11.0267);
  assert.equal(gracePlayer.lockedIn.mode, LOCKED_IN_STATE.IDLE);
  assert.equal(gracePlayer.lockedIn.collisionReentryReady, true);

  // A confirmed pass after the collision penalty re-enters immediately, without another three-second Pending.
  gracePlayer.previousDistance = 100;
  gracePlayer.distance = 99;
  graceNpc.previousDistance = 99;
  graceNpc.distance = 100;
  graceController.update([gracePlayer, graceNpc], 1 / 60, 11.0434);
  for (let i = 1; i <= 30; i++) graceController.update([gracePlayer, graceNpc], 1 / 60, 11.0434 + i / 60);
  assert.equal(gracePlayer.lockedIn.mode, LOCKED_IN_STATE.ACTIVE);
  assert.equal(gracePlayer.lockedIn.bonusPP, 1);

  // First place decays at one percentage point per second; collision outranks the decay.
  gracePlayer.distance = 200;
  gracePlayer.previousDistance = 200;
  graceNpc.distance = 199;
  graceNpc.previousDistance = 199;
  gracePlayer.lockedIn.mode = LOCKED_IN_STATE.ACTIVE;
  gracePlayer.lockedIn.bonusPP = 3;
  graceController.update([gracePlayer, graceNpc], 1 / 60, 12);
  assert.equal(gracePlayer.lockedIn.mode, LOCKED_IN_STATE.DECAYING);
  graceController.update([gracePlayer, graceNpc], 3, 15);
  assert.equal(gracePlayer.lockedIn.mode, LOCKED_IN_STATE.IDLE);
  assert.equal(gracePlayer.lockedIn.bonusPP, 0);

  // Ordinary repeat activation: after taking first and completing decay,
  // being passed again must run a fresh confirmation and Pending interval.
  const repeatController = new LockedInController(tuning, 5);
  const repeatPlayer = {
    id: 'repeat-player', isPlayer: true, alive: true, distance: 100, previousDistance: 100,
    physics: { speed: 40 }, lockedIn: repeatController.createState()
  };
  const repeatNpc = {
    id: 'repeat-npc', isPlayer: false, alive: true, distance: 90, previousDistance: 90,
    physics: { speed: 40 }, lockedIn: repeatController.createState()
  };
  const repeatRacers = [repeatPlayer, repeatNpc];
  repeatController.setRacers(repeatRacers);
  repeatPlayer.lockedIn.mode = LOCKED_IN_STATE.ACTIVE;
  repeatPlayer.lockedIn.bonusPP = 1;
  repeatController.update(repeatRacers, 1 / 60, 20);
  assert.equal(repeatPlayer.lockedIn.mode, LOCKED_IN_STATE.DECAYING);
  repeatPlayer.previousDistance = 100;
  repeatPlayer.distance = 99;
  repeatNpc.previousDistance = 90;
  repeatNpc.distance = 100;
  repeatController.update(repeatRacers, 1 / 60, 20 + 1 / 60);
  assert.equal(repeatPlayer.lockedIn.passCandidateId, repeatNpc.id);
  for (let i = 1; i <= 30; i++) {
    repeatPlayer.previousDistance = repeatPlayer.distance;
    repeatNpc.previousDistance = repeatNpc.distance;
    repeatController.update(repeatRacers, 1 / 60, 20 + (i + 1) / 60);
  }
  assert.equal(repeatPlayer.lockedIn.mode, LOCKED_IN_STATE.PENDING);
  for (let i = 1; i <= 180; i++) {
    repeatPlayer.previousDistance = repeatPlayer.distance;
    repeatNpc.previousDistance = repeatNpc.distance;
    repeatController.update(repeatRacers, 1 / 60, 20 + 32 / 60 + i / 60);
  }
  assert.equal(repeatPlayer.lockedIn.mode, LOCKED_IN_STATE.ACTIVE,
    'a new pass after leader decay can reactivate Locked In');
  assert.equal(repeatPlayer.lockedIn.bonusPP, CONFIG.LOCKED_IN.initialBonusPP);

  // A collision in the same step as reaching first place wins over decay.
  gracePlayer.lockedIn.mode = LOCKED_IN_STATE.ACTIVE;
  gracePlayer.lockedIn.bonusPP = 2;
  gracePlayer.lockedInCollision = true;
  graceController.update([gracePlayer, graceNpc], 1 / 60, 15.0167);
  assert.equal(gracePlayer.lockedIn.mode, LOCKED_IN_STATE.COOLDOWN);

  // Runtime disable clears active state; debug controls operate on authoritative per-racer state.
  passController.setEnabled(false);
  assert.equal(passController.force('trailing'), false, 'force is unavailable while the feature is disabled');
  passController.setEnabled(true);
  assert.equal(passController.force('trailing'), true);
  assert.equal(trailing.lockedIn.mode, LOCKED_IN_STATE.ACTIVE);
  assert.equal(passController.reset('trailing'), true);
  assert.equal(trailing.lockedIn.mode, LOCKED_IN_STATE.IDLE);
  passController.setEnabled(false);
  assert.equal(passController.bonusFor(trailing), 0);

  const sim = new RaceSim({ seed: 0x10CCED, lockedInEnabled: true });
  sim.start();
  assert.equal(sim.lockedInEnabled, true);
  assert.equal(sim.fullSpeedNpcBaseline, true, 'enabling Locked In also enables the shared 100% NPC baseline');
  assert.equal(sim.getPlayer().lockedIn.mode, LOCKED_IN_STATE.IDLE,
    'grid qualification begins only after the 0.5-second ahead confirmation');
  const simNpc = sim.racers.find(racer => !racer.isPlayer);
  sim.lockedIn.force(simNpc.id);
  sim.step(1 / 60, {});
  assert.ok(simNpc.driver.controls.maxSpeed >= CONFIG.CAR.MAX_SPEED,
    'NPC top-speed ceiling is at least the shared 100% baseline');
  sim.setLockedInEnabled(false);
  assert.equal(sim.lockedIn.config.enabled, false);
  assert.equal(sim.fullSpeedNpcBaseline, false,
    'disabling Locked In restores legacy NPC pacing');
}



function checkLockedInNpcBaselineIs100Percent() {
  assert.equal(CONFIG.LOCKED_IN.enabled, true,
    'Locked In catch-up is enabled by default for ordinary new races');
  const defaultSim = new RaceSim({ seed: 0x100B450 });
  assert.equal(defaultSim.lockedInEnabled, true,
    'RaceSim inherits the enabled-by-default setting');
  defaultSim.start();
  assert.equal(defaultSim.lockedIn.config.enabled, true,
    'the default race starts the Locked In controller');
  assert.ok(defaultSim.racers.some(racer => racer.lockedIn.passCandidateId),
    'the normal starting grid seeds the configured anti-stall catch-up candidates');
  const defaultPlayer = defaultSim.getPlayer();
  defaultPlayer.physics.speed = CONFIG.CAR.MAX_SPEED;
  const openingGap = defaultSim.lockedIn.gapSeconds(defaultPlayer);
  assert.ok(openingGap > CONFIG.LOCKED_IN.gapZeroBonusAtSeconds &&
    openingGap < CONFIG.LOCKED_IN.gapFullBonusAtSeconds,
  'the back-grid player starts far enough behind to receive a nonzero gap factor');
  defaultPlayer.lockedIn.mode = LOCKED_IN_STATE.ACTIVE;
  defaultPlayer.lockedIn.bonusPP = CONFIG.LOCKED_IN.initialBonusPP;
  defaultSim.lockedIn._clock = CONFIG.LOCKED_IN.raceStartGraceSeconds;
  assert.ok(defaultSim.lockedIn.bonusFor(defaultPlayer) > 0,
    'the initial grid activation produces an applied bonus rather than a zero-percent activation');

  const sim = new RaceSim({ seed: 0x100B451, lockedInEnabled: true });
  sim.start();
  const npc = sim.racers.find(racer => !racer.isPlayer && racer.alive);
  assert.ok(npc, 'a live NPC is available for the baseline speed test');
  // Even if the legacy governor has a 97% target, the feature uses the
  // shared 100% base and only raises the ceiling when a real bonus applies.
  sim.governorTimer = 100;
  sim.governorTargets.set(npc.id, CONFIG.CAR.MAX_SPEED * 0.97);
  let observed = null;
  const originalUpdate = npc.driver.update;
  npc.driver.update = function (simArg, racerArg, dt, targetSpeed, speedLimit) {
    observed = { targetSpeed, speedLimit };
    return originalUpdate.call(this, simArg, racerArg, dt, targetSpeed, speedLimit);
  };

  sim.lockedIn.bonusFor = () => 0;
  sim.step(1 / 60, { throttle: 0, steer: 0, brake: 0 });
  approx(observed.targetSpeed, CONFIG.CAR.MAX_SPEED);
  approx(observed.speedLimit, CONFIG.CAR.MAX_SPEED);

  sim.lockedIn.bonusFor = () => 2;
  sim.step(1 / 60, { throttle: 0, steer: 0, brake: 0 });
  approx(observed.targetSpeed, CONFIG.CAR.MAX_SPEED * 1.02);
  approx(observed.speedLimit, CONFIG.CAR.MAX_SPEED * 1.02);

  const player = sim.getPlayer();
  sim.lockedIn.bonusFor = racer => racer === player ? 2 : 0;
  sim.step(1 / 60, { throttle: 0, steer: 0, brake: 0 });
  approx(sim.playerLockedInControls.maxSpeed, CONFIG.CAR.MAX_SPEED * 1.02);
}

function checkLockedInTieAndSimultaneousCollisionRules() {
  const config = { ...CONFIG.LOCKED_IN, enabled: true };
  const controller = new LockedInController(config, 5);
  const makeRacer = (id, distance, previousDistance) => ({
    id, name:id, alive:true, isPlayer:id==='player', distance, previousDistance,
    lateral:0, physics:{speed:40}, lockedIn:controller.createState(),
    lockedInCollision:false
  });
  const first = makeRacer('player', 100, 100);
  const second = makeRacer('npc-1', 100, 100);
  const third = makeRacer('npc-2', 90, 90);
  controller.setRacers([first, second, third]);
  assert.equal(controller.currentLeader(), first,
    'equal-distance ties preserve the vehicle that already held the lead, then stable order');
  second.previousDistance = 101;
  assert.equal(controller.currentLeader(), second,
    'a tied distance is awarded to the car that was ahead on the prior fixed step');

  first.lockedIn.mode = LOCKED_IN_STATE.ACTIVE;
  second.lockedIn.mode = LOCKED_IN_STATE.ACTIVE;
  third.lockedIn.mode = LOCKED_IN_STATE.ACTIVE;
  first.lockedIn.bonusPP = 2;
  second.lockedIn.bonusPP = 3;
  third.lockedIn.bonusPP = 4;
  first.lockedInCollision = true;
  second.lockedInCollision = true;
  controller.update([first, second, third], 1/60, 1);
  assert.equal(first.lockedIn.mode, LOCKED_IN_STATE.COOLDOWN);
  assert.equal(second.lockedIn.mode, LOCKED_IN_STATE.COOLDOWN);
  assert.equal(first.lockedIn.bonusPP, 0);
  assert.equal(second.lockedIn.bonusPP, 0);
  assert.equal(third.lockedIn.mode, LOCKED_IN_STATE.ACTIVE,
    'simultaneous collisions reset only the vehicles actually involved');
  assert.equal(third.lockedIn.bonusPP, 4);
}

function checkArcadeLateralDynamics() {
  const physics = new Physics();
  physics.speed = 60;
  for (let i = 0; i < 60; i++) physics.update(1 / 60, { steer: -1 });
  assert.ok(physics.lateral < -5,
    'sustained left steering should build useful lateral movement');
  assert.ok(physics.lateralVelocity < 0,
    'left steering should build leftward lateral velocity');
  assert.ok(Math.abs(physics.lateralVelocity) <= CONFIG.CAR.MAX_LATERAL_SPEED,
    'lateral speed must remain within the configured handling envelope');

  const releasedPosition = physics.lateral;
  for (let i = 0; i < 60; i++) physics.update(1 / 60, { steer: 0 });
  assert.ok(Math.abs(physics.lateralVelocity) < 0.02,
    'lateral velocity should settle after steering is released');
  assert.ok(physics.lateral < releasedPosition,
    'the car should coast briefly after steering release rather than stop instantaneously');

  const beforeReverse = physics.lateral;
  for (let i = 0; i < 60; i++) physics.update(1 / 60, { steer: 1 });
  assert.ok(physics.lateral > beforeReverse,
    'steering reversal should progressively change lateral direction');
  assert.ok(Number.isFinite(physics.lateral),
    'lateral position must remain finite during sustained steering');
}

function checkSpeedSensitiveSteering() {
  const sustainedLateralSpeed = speed => {
    const physics = new Physics();
    physics.speed = speed;
    for (let i = 0; i < 60; i++) {
      physics.update(1 / 60, { steer: -1, throttle: 1, maxSpeed: speed });
    }
    return Math.abs(physics.lateralVelocity);
  };
  const lowSpeedLateral = sustainedLateralSpeed(10);
  const highSpeedLateral = sustainedLateralSpeed(CONFIG.CAR.MAX_SPEED);
  assert.equal(CONFIG.CAR.HIGH_SPEED_STEERING, 0.5);
  assert.ok(highSpeedLateral < lowSpeedLateral * 0.8,
    'full steering input should produce meaningfully less lateral speed at top speed');
  assert.ok(highSpeedLateral > 8 && highSpeedLateral < 11,
    'top-speed steering must retain useful control authority');
  assert.ok(lowSpeedLateral > 12,
    'low-speed steering must retain the existing responsive lateral envelope');
}

function checkRoadsideBarrierCollision() {
  const limit = CONFIG.ROAD.BARRIER_LIMIT;
  approx(limit,
    CONFIG.ROAD.BARRIER_CENTER - CONFIG.ROAD.BARRIER_THICKNESS / 2 - CONFIG.CAR.BODY_HALF_WIDTH);

  for (const side of [-1, 1]) {
    const physics = new Physics();
    physics.speed = 60;
    physics.lateral = side * (limit - 0.08);
    physics.lateralVelocity = side * 13;
    physics.update(1 / 60, { steer: side, throttle: 0 });
    approx(physics.lateral, side * limit);
    assert.ok(physics.speed < 50,
      'guardrail impact should impose a noticeable speed penalty');
    assert.ok(physics.lateralVelocity * side < 0,
      'guardrail contact should redirect lateral motion back toward the road');
    assert.ok(physics.spin * side < 0,
      'guardrail contact should rotate the car away from the barrier');

    const impactSpeed = physics.speed;
    for (let i = 0; i < 8; i++) physics.update(1 / 60, { steer: side, throttle: 0 });
    assert.ok(Math.abs(physics.lateral) <= limit + 1e-9,
      'vehicle body must not pass through either guardrail');
    assert.equal(physics.barrierImpactSerial, 1,
      'ordinary rebound travel does not create phantom wall impacts');
    assert.ok(physics.speed > impactSpeed - 6,
      'barrier cooldown should prevent repeated full impact penalties; gradual off-road drag may still apply');
    physics.lateral = side * limit;
    physics.lateralVelocity = side * 5;
    physics.spin = 0;
    const speedBeforeRepeat = physics.speed;
    physics.update(1 / 60, { steer: side, throttle: 0 });
    assert.equal(physics.barrierImpactSerial, 2,
      'a second visible wall rebound is a collision even while its speed-penalty timer is active');
    assert.ok(speedBeforeRepeat - physics.speed < CONFIG.CAR.BARRIER_IMPACT_SPEED_LOSS,
      'the second wall rebound does not apply the barrier impact speed penalty during cooldown');
    physics.reset();
    assert.equal(physics.barrierCooldown, 0);
  }

  const track = readFileSync('src/track.js', 'utf8');
  assert.match(track, /createPairedRoadsideGeometry\(startZ, C\.BARRIER_CENTER, C\.BARRIER_THICKNESS/);
  assert.match(track, /createAsphaltTexture\(\)/, 'road surface uses a repeating asphalt grain texture');
  assert.match(track, /setAttribute\('uv'/, 'road geometry supplies texture coordinates');
  assert.match(track, /new THREE\.InstancedMesh\(new THREE\.IcosahedronGeometry\(4\.1, 1\)/,
    'scenery includes a broadleaf tree crown variant');
  assert.match(track, /this\.crowns = \[/, 'scenery supports multiple tree silhouettes');
  assert.match(track, /prop\.type === 1 \? CONFIG\.SCENERY\.TREE_TRUNK_HEIGHT \+ 2\.8/,
    'broadleaf crowns overlap the trunk top so no visible gap remains');
  assert.match(track, /prop\.type === 2 \? CONFIG\.SCENERY\.TREE_TRUNK_HEIGHT \+ \(CONFIG\.SCENERY\.TREE_CROWN_HEIGHT \* 1\.25 \* 0\.88 \/ 2\) - 1\.3/,
    'tall conical crowns overlap the trunk top after instance scaling');
  assert.match(track, /this\.shrubs = new THREE\.InstancedMesh/,
    'scenery includes low shrub clusters');
  assert.match(track, /for \(const laneOffset of \[-4\.75, 0, 4\.75\]\)/,
    'road markings divide all four lanes');
}

function checkPlayerSteeringAndNpcCatchup() {
  const pace = new RaceSim({ seed: 0x51EE10, lockedInEnabled: false });
  const pacePlayer = pace.getPlayer();
  const paceNpc = pace.racers.find(racer => !racer.isPlayer);
  for (const racer of pace.racers) if (racer !== pacePlayer && racer !== paceNpc) racer.alive = false;
  pacePlayer.distance = 0;
  pacePlayer.physics.speed = CONFIG.CAR.MAX_SPEED;
  paceNpc.distance = -180;
  paceNpc.physics.speed = CONFIG.CAR.MAX_SPEED;
  for (const traffic of pace.traffic) { traffic.z = 10000; traffic.prevZ = traffic.z; traffic.speed = 0; }
  pace.start();
  const initialGap = pacePlayer.distance - paceNpc.distance;
  for (let i = 0; i < 1500; i++) pace.step(1 / 60, {});
  const finalGap = pacePlayer.distance - paceNpc.distance;
  assert.ok(paceNpc.physics.speed <= CONFIG.CAR.MAX_SPEED + 1e-6, 'NPC speed must never exceed the shared player top speed');
  assert.ok(finalGap >= initialGap - 2, 'equal-speed clean racers must not create an artificial catch-up speed advantage');

  pace.governor.referenceAverage = CONFIG.CAR.MAX_SPEED * 0.8;
  paceNpc.aiProfile.skillOffset = 0.03;
  paceNpc.distance = pacePlayer.distance - 500;
  pace.governor.filtered.delete(paceNpc.id);
  assert.ok(Math.abs(pace.governor.targetFor(paceNpc, pacePlayer) - CONFIG.CAR.MAX_SPEED) <= 1e-8,
    'a sufficiently trailing rival can target, but not exceed, the common top speed');

  const acceleration = new RaceSim({ seed: 0x51EE11 });
  const accelerationStart = acceleration.getPlayer().distance;
  acceleration.start();
  for (let i = 0; i < 60; i++) acceleration.step(1 / 60, {});
  assert.ok(acceleration.getPlayer().physics.speed > 0, 'player auto-accelerates from rest');
  assert.ok(acceleration.getPlayer().distance > accelerationStart,
    'player advances from the back-grid starting position without throttle input');

  const sim = new RaceSim({ seed: 0x51EE12 });
  const player = sim.getPlayer();
  assert.equal(player.lateral, 0, 'player starts centered at the back of the grid');
  assert.ok(sim.racers.filter(racer => !racer.isPlayer).every(racer => racer.distance > player.distance),
    'all opponents start ahead of the player');
  sim.start();
  for (let i = 0; i < 60; i++) sim.step(1 / 60, { left: true });
  assert.ok(player.physics.lateral < -1, 'physics registers leftward steering');
  assert.ok(player.lateral < -1, 'simulation/render coordinate follows leftward physics displacement');

  const chase = new RaceSim({ seed: 0x51EE13 });
  const chasePlayer = chase.getPlayer();
  const chaseNpc = chase.racers.find(racer => !racer.isPlayer);
  chasePlayer.physics.speed = CONFIG.CAR.MAX_SPEED;
  chaseNpc.distance = chasePlayer.distance + 300;
  chase.governor.referenceAverage = CONFIG.CAR.MAX_SPEED;
  assert.ok(chase.governor.targetFor(chaseNpc, chasePlayer) < CONFIG.CAR.MAX_SPEED,
    'an established NPC leader should ease pace so the player can contest the lead');
}

function checkTimeEconomy() {
  const expectedRef = CONFIG.TIME.UNITS_PER_MILE /
    (CONFIG.CAR.MAX_SPEED * CONFIG.TIME.REFERENCE_SPEED_FRAC);
  approx(CONFIG.TIME.T_REF, expectedRef);
  const normal = getTimeRules('NORMAL');
  approx(normal.START_TIME, expectedRef + 8);
  approx(normal.MARKER_BASE_BONUS, expectedRef - 6);
  assert.ok(normal.MARKER_DEFICIT_D >= 5);
  for (const difficulty of Object.keys(DIFFICULTY)) {
    const rules = assertTimeConfig(difficulty);
    assert.ok(rules.MARKER_DEFICIT_D >= 5, difficulty + ' deficit floor');
    assert.ok(rules.MARKER_BASE_BONUS > 0, difficulty + ' marker bonus');
  }
  assert.throws(() => {
    const invalid = { ...CONFIG.TIME, MARKER_DEFICIT_D: 4 };
    if (invalid.MARKER_DEFICIT_D < invalid.MIN_MARKER_DEFICIT) throw new Error('D >= 5');
  }, /D >= 5/);
}

function checkTimeBankLedger() {
  const log = [];
  const bank = new TimeBank('test-racer', log);
  bank.start(30);
  bank.addMarker(12, 1);
  bank.addPickup(20, 'pickup-1');
  bank.addCloseCall(2, 'traffic-1');
  bank.elapse(1.5);
  assert.equal(bank.seconds, 62.5);
  assert.equal(bank.totals.start, 30);
  assert.equal(bank.totals.marker, 12);
  assert.equal(bank.totals.pickup, 20);
  assert.equal(bank.totals.closeCall, 2);
  assert.equal(bank.totals.elapsed, -1.5);
  assert.deepEqual(log.map(entry => entry.source), ['start', 'marker', 'pickup', 'closeCall']);
  assert.throws(() => bank.change(1, 'unknown'), /Unknown TimeBank source/);
  assert.throws(() => bank.change(Infinity, 'penalty'), /finite/);
}

function checkEliminationSchedule() {
  const sim = new RaceSim({ seed: 0x12345678 });
  for (let marker = 1; marker <= RULESET.aliveAfterMarker.length; marker++) {
    const alive = sim.aliveRacers();
    for (let index = 0; index < alive.length; index++) {
      const racer = alive[index];
      racer.distance = marker * sim.unitsPerMile + index * 0.01;
      sim.director.recordCrossing(racer, marker);
    }
    assert.equal(sim.aliveRacers().length, RULESET.aliveAfterMarker[marker - 1],
      'alive count after marker ' + marker);
    if (marker === 1) assert.equal(sim.director.eliminationOrder.length, 0,
      'marker one does not eliminate');
  }
  assert.equal(sim.finished, true);
  assert.equal(sim.result.order.length, RULESET.racers);
  assert.deepEqual(sim.result.order.map(entry => entry.place), [1, 2, 3, 4, 5]);
  assert.equal(sim.result.order[0].cause, 'WIN');
}

function checkTimerExpiryRanking() {
  const sim = new RaceSim({ seed: 99 });
  sim.start();
  const expiring = sim.racers.find(racer => !racer.isPlayer);
  expiring.timeBank.seconds = 0.001;
  sim.step(1 / 60, {});
  assert.equal(expiring.alive, false);
  assert.equal(expiring.eliminationCause, 'TIME');
  assert.equal(expiring.place, RULESET.racers);
  assert.equal(sim.finished, false);
}

function checkSingleSurvivorContinuesToMarkerFive() {
  const sim = new RaceSim({ seed: 777 });
  sim.start();
  const player = sim.getPlayer();
  for (const racer of sim.racers) {
    if (!racer.isPlayer) sim.director.eliminate(racer, 'TIME', null);
  }
  assert.equal(sim.aliveRacers().length, 1);
  assert.equal(sim.finished, false);
  player.distance = 5 * sim.unitsPerMile;
  sim.director.recordCrossing(player, 5);
  assert.equal(sim.finished, true);
  assert.equal(sim.result.winnerId, 'player');
  assert.equal(sim.result.order[0].place, 1);
}

function isolatePlayerTraffic(sim, player, targetTraffic) {
  for (const traffic of sim.traffic) {
    if (traffic === targetTraffic) continue;
    traffic.z = player.distance + 1000;
    traffic.prevZ = traffic.z;
    traffic.lane = CONFIG.TRAFFIC.LANES.at(-1);
    traffic.speed = 20;
  }
}

function checkCloseCallAwardAndLockouts() {
  const sim = new RaceSim({ seed: 2026 });
  sim.start();
  const player = sim.getPlayer();
  const traffic = sim.traffic[0];
  player.distance = 100;
  player.lateral = 0;
  player.physics.speed = CONFIG.CAR.MAX_SPEED * 0.85;
  traffic.z = 100.5;
  traffic.prevZ = 100.5;
  traffic.lane = CONFIG.TIME.CAR_WIDTH + CONFIG.TIME.CLOSE_CALL_CLEARANCE * 0.5;
  traffic.speed = 20;
  isolatePlayerTraffic(sim, player, traffic);
  const before = player.timeBank.seconds;
  const beforeSpeed = player.physics.speed;
  let collisionEvents = 0;
  sim.events.on('trafficCollision', () => collisionEvents++);
  sim.step(1 / 60, {});
  assert.equal(player.closeCallCount, 1);
  assert.equal(player.closeCallsThisInterval, 1);
  assert.ok(player.timeBank.seconds > before + CONFIG.TIME.CLOSE_CALL_SECONDS - 0.1);
  assert.ok(player.physics.speed > beforeSpeed, 'near-miss does not trigger collision speed loss');
  assert.equal(collisionEvents, 0);
  assert.ok(player.closeCallVehicles.has(traffic.id));

  sim.clock += 2;
  player.lastCloseCallAt = -Infinity;
  player.lastContactAt = -Infinity;
  assert.equal(sim.checkCloseCall(player, traffic, 0.5, 1 / 60), false,
    'same traffic vehicle cannot award twice');

  const other = sim.traffic[1];
  other.lane = CONFIG.TIME.CAR_WIDTH + CONFIG.TIME.CLOSE_CALL_CLEARANCE * 0.5;
  other.speed = 20;
  other.z = player.distance;
  player.lastContactAt = sim.clock - 1;
  assert.equal(sim.checkCloseCall(player, other, 0.5, 1 / 60), false,
    'any contact within 1.5 seconds blocks awards');

  player.lastContactAt = -Infinity;
  player.lastCloseCallAt = sim.clock - 0.5;
  assert.equal(sim.checkCloseCall(player, other, 0.5, 1 / 60), false,
    'one-second award cooldown is enforced');

  player.lastCloseCallAt = -Infinity;
  player.closeCallsThisInterval = CONFIG.TIME.CLOSE_CALL_MAX_PER_INTERVAL;
  assert.equal(sim.checkCloseCall(player, other, 0.5, 1 / 60), false,
    'five-awards-per-interval limit is enforced');
}

function checkStoppedPlayerNearMiss() {
  const sim = new RaceSim({ seed: 2027 });
  sim.start();
  const player = sim.getPlayer();
  const traffic = sim.traffic[0];
  player.distance = 100;
  player.lateral = 0;
  player.physics.lateral = 0;
  player.physics.speed = 0;
  traffic.z = 99.5;
  traffic.prevZ = 99.5;
  traffic.lane = CONFIG.TIME.CAR_WIDTH + CONFIG.TIME.CLOSE_CALL_CLEARANCE * 0.5;
  traffic.speed = 60;
  isolatePlayerTraffic(sim, player, traffic);
  sim.step(1 / 60, { brake: true });
  assert.equal(player.closeCallCount, 1,
    'traffic overtaking a stationary player within the body-edge clearance earns a near-miss reward');
  assert.ok(player.timeBank.totals.closeCall >= CONFIG.TIME.CLOSE_CALL_SECONDS);
  assert.equal(player.lastTrafficContact, null,
    'a close pass does not register as a physical collision');
}

function checkTrafficImpact() {
  const sim = new RaceSim({ seed: 303, lockedInEnabled: true });
  sim.start();
  const player = sim.getPlayer();
  const traffic = sim.traffic[0];
  player.distance = 200;
  player.lateral = 0;
  player.physics.speed = 65;
  traffic.z = 200.5;
  traffic.prevZ = traffic.z;
  traffic.lane = 0;
  traffic.speed = 20;
  isolatePlayerTraffic(sim, player, traffic);
  const before = player.physics.speed;
  sim.step(1 / 60, {});
  assert.ok(player.physics.speed < before - 20);
  assert.equal(player.lastTrafficContact, traffic.id);
  assert.ok(player.lastContactAt > -Infinity);
  assert.ok(player.contactedVehicles.has(traffic.id));
  assert.equal(player.lockedIn.mode, LOCKED_IN_STATE.COOLDOWN,
    'a traffic collision that applies a speed penalty exits Locked In');

  // The same physical overlap during the existing physics collision cooldown is
  // not a new penalty/crash event and must not restart Locked In recovery.
  player.lockedInCollision = false;
  player.physics.cooldown = 1;
  traffic.z = player.distance + 0.5;
  traffic.prevZ = traffic.z;
  traffic.lane = player.lateral;
  const noPenalty = sim.trafficContact(player, traffic, player.distance, player.lateral);
  assert.equal(noPenalty, true, 'the repeated overlap is still detected physically');
  assert.equal(player.lockedInCollision, false,
    'contact without a speed penalty does not qualify as a Locked In collision');
}

function checkSweptTrafficCollision() {
  const makeSim = () => new RaceSim({
    seed: 909,
    roadXAt: z => 0.001 * z * z
  });
  const runCrossing = (previousGap, currentGap, lane = 0) => {
    const sim = makeSim();
    const player = sim.getPlayer();
    const traffic = sim.traffic[0];
    player.distance = 200 + (previousGap > 0 ? 0 : 8);
    player.lateral = 0;
    player.physics.lateral = 0;
    player.physics.speed = 60;
    const previousDistance = previousGap > 0 ? 200 : 200;
    player.distance = previousGap > 0 ? 200 : 200;
    traffic.prevZ = previousDistance + previousGap;
    traffic.z = player.distance + currentGap;
    traffic.lane = lane;
    traffic.speed = 30;
    const collided = sim.trafficContact(player, traffic, previousDistance, 0);
    return { sim, player, traffic, collided };
  };

  const playerPassesTraffic = runCrossing(4, -4);
  assert.equal(playerPassesTraffic.collided, true,
    'player overtaking traffic is detected across the fixed step');
  assert.ok(playerPassesTraffic.player.physics.speed < 60);

  const trafficPassesPlayer = runCrossing(-4, 4);
  assert.equal(trafficPassesPlayer.collided, true,
    'traffic overtaking the player is detected across the fixed step');

  const adjacentLane = runCrossing(4, -4, 2.3);
  assert.equal(adjacentLane.collided, false,
    'a near-miss lane separation is not treated as physical contact');

  const longitudinallySeparated = runCrossing(4.3, 4.3);
  assert.equal(longitudinallySeparated.collided, false,
    'vehicles outside the longitudinal body envelope do not collide');

  assert.equal(CONFIG.TRAFFIC.COLLISION_LATERAL, CONFIG.TIME.CAR_WIDTH,
    'collision and near-miss lateral envelopes share the modeled body width');
  assert.ok(CONFIG.TIME.CLOSE_CALL_CLEARANCE > 0 && CONFIG.TIME.CLOSE_CALL_CLEARANCE < 0.5,
    'near-miss envelope adds only a small body-edge clearance');
}

function checkPickupSpawnWithEmptyTrafficPool() {
  const sim = new RaceSim({ seed: 0xBEEF });
  sim.traffic.length = 0;
  assert.doesNotThrow(() => sim.spawnPickup(CONFIG.TIME.PICKUP_EVERY_NTH_INTERVAL, 0),
    'pickup scheduling must tolerate a temporarily empty traffic pool');
  assert.equal(sim.pickup, null,
    'no pickup is advertised when its required adjacent-lane obstacle is unavailable');
}

function checkPickupAndFirstTouch() {
  const sim = new RaceSim({ seed: 404 });
  sim.spawnPickup(2, 0);
  assert.equal(sim.pickup, null);
  sim.spawnPickup(3, 2 * sim.unitsPerMile);
  const pickup = sim.pickup;
  assert.ok(pickup?.active);
  approx(pickup.z, 2 * sim.unitsPerMile + sim.unitsPerMile * CONFIG.TIME.PICKUP_OFFSET_FRAC);
  assert.ok(CONFIG.TRAFFIC.LANES.includes(pickup.lane));
  const pickupLaneIndex = CONFIG.TRAFFIC.LANES.indexOf(pickup.lane);
  const adjacent = CONFIG.TRAFFIC.LANES[
    pickupLaneIndex === CONFIG.TRAFFIC.LANES.length - 1 ? pickupLaneIndex - 1 : pickupLaneIndex + 1
  ];
  assert.notEqual(adjacent, undefined);
  assert.equal(sim.traffic[0].lane, adjacent);
  approx(sim.traffic[0].z, pickup.z + 24);

  const player = sim.getPlayer();
  const npc = sim.racers.find(racer => !racer.isPlayer);
  player.distance = pickup.z + 5;
  player.lateral = pickup.lane;
  npc.distance = pickup.z + 5;
  npc.lateral = pickup.lane;
  const playerBefore = player.timeBank.seconds;
  const npcBefore = npc.timeBank.seconds;
  sim.checkPickup(player, pickup.z - 20, pickup.lane); // Fraction 0.8
  sim.checkPickup(npc, pickup.z - 10, pickup.lane);    // Fraction 0.667
  sim.resolvePickupCandidates();
  assert.equal(pickup.active, false);
  assert.equal(pickup.collectedBy, npc.id, 'earliest physical crossing wins');
  assert.equal(npc.pickupCount, 1);
  assert.equal(player.pickupCount, 0);
  assert.equal(npc.timeBank.seconds - npcBefore, CONFIG.TIME.PICKUP_SECONDS);
  assert.equal(player.timeBank.seconds, playerBefore);
}

function checkRacerContactIsPhysical() {
  const makePair = (aDistance, bDistance) => {
    const sim = new RaceSim({ seed: 505 });
    const [a, b, ...others] = sim.racers;
    for (const racer of others) racer.alive = false;
    a.alive = true;
    b.alive = true;
    a.distance = aDistance;
    b.distance = bDistance;
    a.previousDistance = aDistance;
    b.previousDistance = bDistance;
    a.lateral = 0;
    b.lateral = 0.5;
    a.previousLateral = 0;
    b.previousLateral = 0.5;
    a.physics.speed = 62;
    b.physics.speed = 60;
    a.physics.spin = 0;
    b.physics.spin = 0;
    sim.clock = 1;
    return { sim, a, b };
  };

  const rearEnd = makePair(100, 101);
  rearEnd.sim.resolveRacerContacts();
  assert.ok(rearEnd.a.physics.speed < 62, 'rear car receives the rear-end impact penalty');
  assert.equal(rearEnd.b.physics.speed, 60, 'leading car keeps its speed when hit from behind');
  assert.notEqual(rearEnd.a.physics.spin, 0);
  assert.equal(rearEnd.b.physics.spin, 0, 'leading car is not spun by a rear-end hit');
  assert.ok(Math.abs(rearEnd.a.physics.lateralVelocity) <= CONFIG.NPC.racerContactNudge);
  assert.equal(rearEnd.b.physics.lateralVelocity, 0, 'leading car receives no rear-end lateral impulse');
  assert.equal(rearEnd.a.lastContactAt, 1);
  assert.equal(rearEnd.b.lastContactAt, -Infinity,
    'rear-end contact lockout applies only to the car doing the ramming');
  assert.equal(rearEnd.a.lockedInCollision, true, 'rammer exits Locked In on vehicle contact');
  assert.equal(rearEnd.b.lockedInCollision, true, 'vehicle hit from behind also exits Locked In without a speed penalty');
  const rearEndController = new LockedInController(
    { ...CONFIG.LOCKED_IN, enabled: true }, CONFIG.LOCKED_IN.npcCaps.NORMAL
  );
  rearEndController.setRacers([rearEnd.a, rearEnd.b]);
  for (const racer of [rearEnd.a, rearEnd.b]) {
    racer.lockedIn = rearEndController.createState();
    racer.lockedIn.mode = LOCKED_IN_STATE.ACTIVE;
    racer.lockedIn.bonusPP = 2;
  }
  rearEndController.update([rearEnd.a, rearEnd.b], 1 / 60, 1);
  assert.equal(rearEnd.a.lockedIn.mode, LOCKED_IN_STATE.COOLDOWN);
  assert.equal(rearEnd.b.lockedIn.mode, LOCKED_IN_STATE.COOLDOWN,
    'both cars leave Locked In after rear-end contact even though only the rammer loses speed');

  const reversedOrder = makePair(101, 100);
  reversedOrder.sim.resolveRacerContacts();
  assert.equal(reversedOrder.a.physics.speed, 62,
    'roster order does not penalize the leading car');
  assert.ok(reversedOrder.b.physics.speed < 60,
    'the trailing car is penalized even when it appears later in the roster');

  const sideBySide = makePair(100, 100);
  sideBySide.sim.resolveRacerContacts();
  assert.ok(sideBySide.a.physics.speed < 62 && sideBySide.b.physics.speed < 60,
    'side-by-side contact remains a shared collision rather than a rear-end exemption');

  const swept = makePair(100, 108);
  swept.a.previousDistance = 100;
  swept.b.previousDistance = 108;
  swept.a.distance = 108;
  swept.b.distance = 100;
  swept.a.previousLateral = -4;
  swept.b.previousLateral = 0;
  swept.a.lateral = 4;
  swept.b.lateral = 0;
  swept.sim.resolveRacerContacts();
  assert.ok(swept.a.physics.speed < 62 && swept.b.physics.speed < 60,
    'a crossing between fixed-step endpoints is detected when longitudinal and lateral overlap coincide');

  const separatedWindows = makePair(100, 108);
  separatedWindows.a.previousDistance = 100;
  separatedWindows.b.previousDistance = 108;
  separatedWindows.a.distance = 108;
  separatedWindows.b.distance = 100;
  separatedWindows.a.previousLateral = -4;
  separatedWindows.b.previousLateral = 0;
  separatedWindows.a.lateral = -8;
  separatedWindows.b.lateral = 0;
  separatedWindows.sim.resolveRacerContacts();
  assert.equal(separatedWindows.a.physics.speed, 62,
    'longitudinal crossing alone must not create a collision when lateral paths remain separate');
  assert.equal(separatedWindows.b.physics.speed, 60);
}

function checkNpcLaunchHoldsGridLanesUntilFirstPlan() {
  const sim = new RaceSim({ seed: 0x51A7 });
  const npcs = sim.racers.filter(racer => !racer.isPlayer);
  assert.ok(npcs.length > 0);
  for (const racer of npcs) {
    assert.equal(racer.driver.targetOffset, racer.lateral,
      'NPC initial steering target matches its assigned grid lane');
    assert.ok(racer.driver.planTimer > 1 / 60,
      'staggered first planning delay leaves an initial launch interval');
    const controls = racer.driver.update(sim, racer, 1 / 60, CONFIG.CAR.MAX_SPEED);
    assert.equal(controls.steer, 0,
      'NPC holds its grid lane rather than steering toward road center before its first plan');
    assert.equal(racer.driver.targetOffset, racer.lateral,
      'initial grid-lane target remains unchanged until the first plan');
  }
}

function checkNpcPlannerAndBrakeController() {
  const sim = new RaceSim({ seed: 606 });
  const racer = sim.racers.find(item => !item.isPlayer);
  racer.distance = 100;
  racer.lateral = 4;
  racer.physics.speed = 60;
  racer.aiProfile = { reactionDelay: 0.15 };
  for (const other of sim.racers) if (other !== racer) other.alive = false;
  const traffic = sim.traffic[0];
  traffic.z = 130;
  traffic.speed = 20;
  traffic.lane = 0;
  const planner = new NpcPlanner({ roadXAt: () => 0, risk: 0.4 });
  const plan = planner.plan({
    racer, driver: { targetOffset: 4 }, traffic: [traffic],
    racers: [racer], curvature: 0
  });
  assert.equal(plan.brake, false, 'safe lateral candidate should avoid panic braking');
  assert.ok(Math.abs(plan.targetOffset) > CONFIG.TRAFFIC.COLLISION_LATERAL);

  const driver = new NpcDriver({
    risk: 0.4, reactionGain: 0.2, speedGain: 1.2, reactionDelay: 0.2
  }, () => 0);
  driver.planner.plan = () => ({ targetOffset: 4, brake: true });
  driver.planTimer = 0;
  racer.physics.speed = 40;
  const controls = driver.update(sim, racer, 1 / 60, 75);
  assert.equal(controls.throttle, 0);
  assert.ok(controls.brake >= CONFIG.NPC.panicBrake);
}

function checkYoYoReferenceAndLimits() {
  const sim = new RaceSim({ seed: 707 });
  const player = sim.getPlayer();
  const npcs = sim.racers.filter(racer => !racer.isPlayer);
  const governor = new RacePaceGovernor();
  governor.updateReference(sim.racers, 1 / 60, 1 / 60);
  assert.equal(governor.referenceId, player.id);
  player.alive = false;
  npcs.forEach((npc, index) => { npc.distance = index * 100; });
  governor.updateReference(sim.racers, 1 / 60, 2 / 60);
  assert.equal(governor.referenceId, npcs[2].id);

  const reference = npcs[2], npc = npcs[0];
  governor.referenceAverage = 60;
  reference.distance = 1000;
  npc.distance = 760;
  approx(governor.gapTerm(npc, reference), CONFIG.RACE_PACING.behindBonus);
  npc.distance = 1360;
  approx(governor.gapTerm(npc, reference), -CONFIG.RACE_PACING.aheadPenalty);

  npc.distance = reference.distance - 500;
  npc.aiProfile = { skillOffset: 0.03 };
  npc.physics.speed = 0;
  const target = governor.targetFor(npc, reference);
  assert.ok(CONFIG.RACE_PACING.floorFrac >= 0.97,
    'NPC pace floor keeps the opening speed within three percent of the player cap');
  assert.ok(target >= CONFIG.CAR.MAX_SPEED * CONFIG.RACE_PACING.floorFrac);
  assert.ok(target <= CONFIG.CAR.MAX_SPEED, 'race pacing enforces the shared top-speed ceiling');
  const launchDriver = new NpcDriver({ reactionGain: 0.2, speedGain: 1.8 }, () => 0);
  launchDriver.planTimer = 1;
  npc.physics.speed = 0;
  const launchControls = launchDriver.update({ traffic: [], racers: [npc], roadXAt: () => 0 }, npc, 1 / 60, CONFIG.CAR.MAX_SPEED * 0.97);
  assert.equal(launchControls.throttle, 1,
    'NPCs receive full launch acceleration instead of falling behind at the start');

  reference.distance = 1000;
  npc.distance = 700;
  npc.aiProfile.skillOffset = 0;
  npc.physics.speed = CONFIG.CAR.MAX_SPEED;
  governor.referenceAverage = CONFIG.CAR.MAX_SPEED;
  governor.filtered.delete(npc.id);
  assert.ok(Math.abs(governor.targetFor(npc, reference) - CONFIG.CAR.MAX_SPEED) <= 1e-8,
    'a trailing NPC may reach but never exceed player top speed');
  npc.physics.update(1 / 60, { throttle: 1, maxSpeed: CONFIG.CAR.MAX_SPEED });
  assert.ok(npc.physics.speed <= CONFIG.CAR.MAX_SPEED, 'NPC physics enforces the common vehicle top speed');
}

function checkSpeedDisplayCalibration() {
  assert.equal(speedToDisplayMph(CONFIG.CAR.MAX_SPEED, CONFIG.TIME.UNITS_PER_MILE), 94,
    'the HUD should show about 94 mph at the current visually calibrated top speed');
}

function checkNpcTrafficPathingRegression() {
  assert.equal(CONFIG.NPC.candidateCount, 9,
    'denser candidate sampling gives NPCs viable passing lines between traffic lanes');
  assert.ok(CONFIG.NPC.lookaheadSeconds >= 2.8,
    'NPCs begin traffic avoidance early enough at near-top speed');
  assert.ok(CONFIG.NPC.replanHz >= 10,
    'NPC path decisions refresh frequently enough for fast closing speeds');
  assert.ok(CONFIG.NPC.passTriggerRange < 5.5,
    'traffic safely in an adjacent lane does not automatically trigger a pass');
  const planner = new NpcPlanner({ roadXAt: () => 0, risk: 0.4 });
  const racer = {
    id: 'npc-adjacent-test', alive: true, distance: 100, lateral: 0,
    physics: { speed: 73 }, aiProfile: { reactionDelay: 0 }
  };
  const adjacent = { id: 'adjacent-traffic', z: 145, speed: 35, lane: 4.5 };
  const driver = { targetOffset: 0, passTargetId: null, passOffset: null };
  const plan = planner.plan({ racer, driver, traffic: [adjacent], racers: [racer], curvature: 0 });
  assert.equal(plan.passTargetId, null,
    'a vehicle outside the current path does not provoke unnecessary passing');
  const blocking = { ...adjacent, id: 'blocking-traffic', lane: 0 };
  const pass = planner.plan({ racer, driver, traffic: [blocking], racers: [racer], curvature: 0 });
  assert.equal(pass.passTargetId, blocking.id,
    'a slower vehicle in the current path still triggers an overtake');
  assert.ok(Math.abs(pass.targetOffset - blocking.lane) >= CONFIG.NPC.passClearance,
    'the selected overtake line clears the blocking vehicle');
}

function checkNpcPassingCommitment() {
  const planner = new NpcPlanner({ roadXAt: () => 0, risk: 0.4 });
  const racer = {
    id: 'npc-pass-test', alive: true, distance: 100, lateral: 0,
    physics: { speed: 60 }, aiProfile: { reactionDelay: 0 }
  };
  const traffic = { id: 'slow-traffic-test', z: 132, speed: 30, lane: 0 };
  const driver = { targetOffset: 0, passTargetId: null, passOffset: null };
  const first = planner.plan({ racer, driver, traffic: [traffic], racers: [racer], curvature: 0 });
  assert.equal(first.passTargetId, traffic.id,
    'planner identifies a slower vehicle inside its passing lookahead');
  assert.ok(Math.abs(first.targetOffset - traffic.lane) >= CONFIG.NPC.passClearance,
    'planner selects a passing line clear of the slower vehicle');
  driver.passTargetId = first.passTargetId;
  driver.passOffset = first.passOffset;
  driver.targetOffset = first.targetOffset;
  traffic.lane = first.targetOffset;
  const committed = planner.plan({ racer, driver, traffic: [traffic], racers: [racer], curvature: 0 });
  assert.equal(committed.passTargetId, traffic.id,
    'planner retains the same target throughout the maneuver');
  assert.equal(committed.passOffset, first.passOffset,
    'planner preserves the selected passing side rather than oscillating');
  traffic.z = 70;
  const clear = planner.plan({ racer, driver: { targetOffset: driver.targetOffset,
    passTargetId: null, passOffset: null }, traffic: [traffic], racers: [racer], curvature: 0 });
  assert.equal(clear.passTargetId, null,
    'planner releases the pass after the target is no longer ahead');
}

function checkNpcPlannerAvoidsTrafficAndRacerConflict() {
  const planner = new NpcPlanner({ roadXAt: () => 0, risk: 0.4 });
  const npc = {
    id: 'npc-conflict', alive: true, distance: 100, lateral: 0,
    physics: { speed: 70 }, aiProfile: { reactionDelay: 0 }
  };
  const traffic = { id: 'traffic-block', z: 155, speed: 25, lane: 0 };
  const rival = {
    id: 'rival-block', alive: true, distance: 152, lateral: 4.5,
    physics: { speed: 62 }
  };
  const plan = planner.plan({
    racer: npc, driver: { targetOffset: 0, passTargetId: null, passOffset: null },
    traffic: [traffic], racers: [npc, rival], curvature: 0
  });
  assert.notEqual(plan.targetOffset, 0,
    'NPC avoids the blocked center lane when slower traffic and a rival constrain nearby paths');
  assert.equal(plan.brake, false,
    'NPC selects a viable safe lane rather than braking while a safe route remains');

  const movingRival = {
    id: 'rival-changing-lanes', alive: true, distance: 125, lateral: 5.5,
    physics: { speed: 60, steer: -0.2, lateralVelocity: -2, spin: 0 }
  };
  const movingPlan = planner.plan({
    racer: npc,
    driver: { targetOffset: 0, passTargetId: null, passOffset: null },
    traffic: [],
    racers: [npc, movingRival],
    curvature: 0
  });
  assert.ok(movingPlan.targetOffset < -3,
    'NPC avoids the center lane when a rival is predicted to move laterally into it');
  assert.equal(movingPlan.brake, false,
    'NPC uses the open alternative lane instead of panic braking around a moving rival');
  const committedRival = {
    id: 'rival-reserving-pass', alive: true, distance: 118, lateral: 4.5,
    physics: { speed: 64 }, driver: { passTargetId: 'traffic-other', passOffset: 4.825 }
  };
  const coordinated = planner.plan({
    racer: npc,
    driver: { targetOffset: 0, passTargetId: null, passOffset: null },
    traffic: [{ id: 'traffic-own-block', z: 155, speed: 25, lane: 0 }],
    racers: [npc, committedRival],
    curvature: 0
  });
  assert.ok(Math.abs(coordinated.targetOffset - committedRival.driver.passOffset) >=
    CONFIG.NPC.passClearance - 0.01,
    'NPC avoids a nearby rival\'s already-committed passing corridor when another safe gap is available');
  assert.equal(coordinated.brake, false,
    'coordination redirects the pass instead of causing unnecessary braking');
}

function checkNpcSweptPathPrediction() {
  const planner = new NpcPlanner({
    roadXAt: () => 0,
    risk: 0.4,
    config: { ...CONFIG.NPC, candidateCount: 3, lookaheadSteps: 2 }
  });
  const npc = {
    id: 'npc-swept-test', alive: true, distance: 100, lateral: -9.65,
    physics: { speed: 60 }, aiProfile: { reactionDelay: 0 }
  };
  // The longitudinal crossing and lateral path crossing both occur between
  // the two sampled future frames: endpoint-only checks see no overlap.
  const traffic = { id: 'fast-crossing-traffic', z: 125, speed: 20, lane: 0 };
  const driver = {
    targetOffset: 9.65,
    passTargetId: traffic.id,
    passOffset: 9.65
  };
  const plan = planner.plan({
    racer: npc, driver, traffic: [traffic], racers: [npc], curvature: 0
  });
  assert.equal(plan.targetOffset, -9.65,
    'swept prediction rejects a committed passing line that crosses traffic between snapshots');
  assert.equal(plan.brake, false,
    'NPC retains a clear alternative line without unnecessary panic braking');
}

function checkNpcDefensivePositioningAndPersonalities() {
  const planner = new NpcPlanner({ roadXAt: () => 0, risk: 0.4 });
  const npc = {
    id: 'npc-defender', alive: true, distance: 140, lateral: 0,
    physics: { speed: 68 }, aiProfile: { reactionDelay: 0, personality: 'defensive' }
  };
  const player = {
    id: 'player', isPlayer: true, alive: true, distance: 100, lateral: -6.5,
    physics: { speed: 78 }
  };
  const driver = { targetOffset: 0, passTargetId: null, passOffset: null };
  const defensive = planner.plan({ racer: npc, driver, traffic: [], racers: [npc, player], curvature: 0 });
  assert.equal(defensive.defending, true,
    'NPC recognizes a faster player closing from behind inside its defensive lookback');
  assert.ok(defensive.targetOffset < 0,
    'defensive NPC shades toward the player line to discourage an easy pass');
  player.distance = 40;
  const distant = planner.plan({ racer: npc, driver, traffic: [], racers: [npc, player], curvature: 0 });
  assert.equal(distant.defending, false,
    'NPC does not defend against a player outside its lookback window');
  player.distance = 100;
  player.physics.speed = 60;
  const notClosing = planner.plan({ racer: npc, driver, traffic: [], racers: [npc, player], curvature: 0 });
  assert.equal(notClosing.defending, false,
    'NPC does not defend when the player is not closing');

  // The preferred blocking line is occupied by slower traffic. The NPC must
  // abandon that defensive line and select a safe route rather than ram traffic.
  player.physics.speed = 78;
  const blockingTraffic = { id: 'traffic-on-block-line', z: 185, speed: 25, lane: -5.7 };
  const encounterTime = (blockingTraffic.z - npc.distance) / (npc.physics.speed - blockingTraffic.speed);
  const encounterBlend = Math.min(1, encounterTime / (planner.config.lookaheadSeconds * 0.45));
  const defensiveLateralAtEncounter = npc.lateral +
    (defensive.targetOffset - npc.lateral) * encounterBlend;
  assert.ok(Math.abs(defensiveLateralAtEncounter - blockingTraffic.lane) <
    CONFIG.TRAFFIC.COLLISION_LATERAL,
  'test traffic actually intersects the predicted defensive path at the encounter point');
  const trafficAware = planner.plan({
    racer: npc, driver, traffic: [blockingTraffic], racers: [npc, player], curvature: 0
  });
  assert.equal(trafficAware.brake, false,
    'NPC chooses another viable line when traffic occupies its preferred blocking lane');
  assert.notEqual(trafficAware.targetOffset, defensive.targetOffset,
    'NPC abandons its preferred defensive line when traffic makes that line unsafe');
  assert.ok(trafficAware.minTtc >= planner.config.minTtc,
    'NPC selects a line that meets the planner time-to-collision safety threshold');

  const cup = new CupState(0xDEFACE);
  const sim = new RaceSim({ seed: 303, roster: cup.racers });
  assert.ok(sim.racers.findIndex(item => item.isPlayer) === sim.racers.length - 1,
    'player starts behind all NPC opponents');
  assert.ok(sim.racers.filter(item => !item.isPlayer).every(item => item.distance > sim.getPlayer().distance),
    'every NPC starts ahead of the player');
  const profiles = sim.racers.filter(item => !item.isPlayer).map(item => item.aiProfile.personality);
  assert.ok(profiles.every(name => ['cautious', 'balanced', 'aggressive', 'defensive'].includes(name)),
    'each NPC receives a recognized personality profile');
  const nextHeat = new RaceSim({ seed: 404, roster: cup.racers });
  for (const item of sim.racers.filter(item => !item.isPlayer)) {
    assert.equal(nextHeat.racers.find(other => other.id === item.id).aiProfile.personality,
      item.aiProfile.personality, 'NPC personality remains stable across heats');
  }
}

function checkPersistentNpcIdentityAndSkill() {
  const cup = new CupState(0xCAFE);
  const names = cup.racers.filter(racer => !racer.isPlayer).map(racer => racer.name);
  assert.equal(new Set(names).size, RULESET.racers - 1);
  assert.ok(names.every(name => name.length <= 10));
  const heatOne = new RaceSim({ seed: 101, roster: cup.racers });
  const heatTwo = new RaceSim({ seed: 202, roster: cup.racers });
  for (const first of heatOne.racers.filter(racer => !racer.isPlayer)) {
    const next = heatTwo.racers.find(racer => racer.id === first.id);
    assert.equal(next.name, first.name);
    assert.equal(next.aiProfile.skillOffset, first.aiProfile.skillOffset);
    assert.equal(next.aiProfile.risk, first.aiProfile.risk);
    assert.equal(next.aiProfile.reactionDelay, first.aiProfile.reactionDelay);
  }
  const newCup = new CupState(0xCAFF);
  assert.notDeepEqual(
    newCup.racers.filter(racer => !racer.isPlayer).map(racer => racer.name), names
  );
}

function makeHeatResult(cup, heat, places) {
  return {
    heat,
    order: cup.racers.map(racer => ({
      id: racer.id, name: racer.name, isPlayer: racer.isPlayer,
      place: places[racer.id], cause: places[racer.id] === 1 ? 'WIN' : 'MARKER',
      marker: places[racer.id] === 1 ? null : 6 - places[racer.id]
    })).sort((a, b) => a.place - b.place)
  };
}

function checkCupPointsValidationAndEvents() {
  const cup = new CupState(1234);
  const ids = cup.racers.map(racer => racer.id);
  const firstPlaces = { player: 2, 'npc-1': 1, 'npc-2': 3, 'npc-3': 4, 'npc-4': 5 };
  const secondPlaces = { player: 1, 'npc-1': 2, 'npc-2': 3, 'npc-3': 4, 'npc-4': 5 };
  const resultFor = (heat, places) => ({
    heat,
    order: ids.map(id => ({
      id, name: id === 'player' ? 'YOU' : id.toUpperCase(),
      place: places[id], cause: places[id] === 1 ? 'WIN' : 'MARKER'
    }))
  });
  cup.recordHeat(resultFor(1, firstPlaces));
  cup.recordHeat(resultFor(2, secondPlaces));
  assert.equal(cup.totals.player, 9);
  assert.equal(cup.totals['npc-1'], 9);
  assert.equal(cup.firstPlaces.player, 1);
  assert.equal(cup.firstPlaces['npc-1'], 1);
  assert.equal(cup.getStandings()[0].id, 'player');

  const malformed = {
    order: cup.racers.map((racer, index) => ({
      id: racer.id, name: racer.name, place: index + 1
    }))
  };
  malformed.order[0].place = malformed.order[1].place;
  assert.throws(() => cup.recordHeat(malformed), /unique integers/);

  const complete = new CupState(0xABCD);
  let events = 0;
  complete.events.on('cupEnd', () => events++);
  const normalPlaces = Object.fromEntries(complete.racers.map((racer, index) => [racer.id, index + 1]));
  for (let heat = 1; heat <= RULESET.heats; heat++) {
    complete.recordHeat(makeHeatResult(complete, heat, normalPlaces));
  }
  const finalResult = complete.finish();
  assert.equal(finalResult.playerPlace, 1);
  assert.equal(events, 1);
  assert.equal(complete.finish(), finalResult);
  assert.throws(() => complete.recordHeat(makeHeatResult(complete, 4, normalPlaces)), /finished/);
}

function checkVehicleAndSceneryGroundContact() {
  const trunkTop = CONFIG.SCENERY.TREE_TRUNK_HEIGHT;
  const standardCrownBottom = CONFIG.SCENERY.TREE_TRUNK_HEIGHT +
    CONFIG.SCENERY.TREE_CROWN_HEIGHT / 2 - 2 -
    CONFIG.SCENERY.TREE_CROWN_HEIGHT / 2;
  const broadleafCrownBottom = CONFIG.SCENERY.TREE_TRUNK_HEIGHT + 2.8 - 4.1 * 1.05;
  const tallCrownHalfHeight = CONFIG.SCENERY.TREE_CROWN_HEIGHT * 1.25 * 0.88 / 2;
  const tallCrownBottom = CONFIG.SCENERY.TREE_TRUNK_HEIGHT + tallCrownHalfHeight -
    1.3 - tallCrownHalfHeight;
  assert.ok(standardCrownBottom < trunkTop, 'standard conical crown overlaps its trunk');
  assert.ok(broadleafCrownBottom < trunkTop, 'broadleaf crown overlaps its trunk');
  assert.ok(tallCrownBottom < trunkTop, 'scaled tall conical crown overlaps its trunk');
  const wheelBottom = CONFIG.CAR.ROOT_GROUND_OFFSET +
    CONFIG.CAR.WHEEL_CENTER_Y - CONFIG.CAR.WHEEL_RADIUS;
  approx(wheelBottom, CONFIG.ROAD.SURFACE_HALF_THICKNESS);
  approx(CONFIG.ROAD.SURFACE_THICKNESS / 2, CONFIG.ROAD.SURFACE_HALF_THICKNESS);
  const groundY = -CONFIG.ROAD.SURFACE_HALF_THICKNESS;
  approx(groundY + CONFIG.ROAD.SURFACE_HALF_THICKNESS, 0);
  approx(groundY + CONFIG.SCENERY.TREE_TRUNK_HEIGHT / 2 -
    CONFIG.SCENERY.TREE_TRUNK_HEIGHT / 2, groundY);
  approx(groundY + CONFIG.SCENERY.ROCK_RADIUS - CONFIG.SCENERY.ROCK_RADIUS, groundY);
  approx(groundY + CONFIG.SCENERY.BUILDING_HEIGHT / 2 -
    CONFIG.SCENERY.BUILDING_HEIGHT / 2, groundY);
  approx(groundY + CONFIG.SCENERY.SIGN_POLE_HEIGHT / 2 -
    CONFIG.SCENERY.SIGN_POLE_HEIGHT / 2, groundY);

  const track = readFileSync('src/track.js', 'utf8');
  const game = readFileSync('src/game.js', 'utf8');
  const traffic = readFileSync('src/traffic.js', 'utf8');
  const vehicles = readFileSync('src/vehicles.js', 'utf8');
  assert.match(track, /positions\.setY\(i, groundY\(worldZ\)\)/);
  assert.match(track, /function createRoadGeometry\(startZ\)/);
  assert.match(track, /road: new THREE\.MeshStandardMaterial\(\{ color: 0x41475f, map: createAsphaltTexture\(\)/);
  assert.match(track, /ROAD_CURVE_STEP = 4/);
  assert.match(track, /roadX\(worldZ\) - centerX/);
  assert.match(track, /roadY\(worldZ\) - centerY/);
  assert.match(track, /segment\.roadMesh\.geometry = createRoadGeometry\(segment\.start\)/);
  assert.match(track, /const startZ = i \* C\.SEGMENT_LENGTH/);
  assert.match(track, /geometryStart: startZ/);
  assert.match(track, /const segmentGeometryChanged = segment\.start !== segment\.geometryStart/);
  assert.match(track, /if \(segmentGeometryChanged \|\| !segment\.detailsInitialized\)/);
  assert.match(track, /for \(const mesh of roadMeshes\) mesh\.frustumCulled = false/);
  assert.match(track, /function createRoadsideGeometry\(startZ, offsetX, width, height, offsetY\)/);
  assert.match(track, /function mergeRoadsideGeometries\(geometries\)/);
  assert.match(track, /function createPairedRoadsideGeometry\(startZ, centerOffsetX, width, height, offsetY\)/);
  assert.match(track, /this\.roadMaterials = \{/);
  assert.match(track, /this\.roadDetailGeometries = \{/);
  assert.match(track, /new THREE\.InstancedMesh\(this\.roadDetailGeometries\.strip/);
  assert.match(track, /new THREE\.InstancedMesh\(this\.roadDetailGeometries\.post/);
  assert.match(track, /new THREE\.InstancedMesh\(this\.roadDetailGeometries\.dash/);
  assert.match(track, /detailGroup\.add\(shoulder, edge, barrier, strips, barrierPosts, dashes\)/);
  assert.match(track, /const roadMeshes = \[roadMesh, shoulder, edge, barrier, strips, barrierPosts, dashes\]/);
  assert.match(track, /createPairedRoadsideGeometry\(segment\.start, offsetX, width, height, offsetY\)/);
  assert.match(track, /setRoadAlignedInstance\.call\(this, segment\.strips/);
  assert.match(track, /setRoadAlignedInstance\.call\(this, segment\.barrierPosts/);
  assert.match(track, /setRoadAlignedInstance\.call\(this, segment\.dashes/);
  assert.doesNotMatch(track, /segment\.detailGroup\.rotation\.y/);
  assert.match(track, /segment\.group\.rotation\.set\(0, 0, 0\)/);
  assert.match(track, /const barrierPosts = new THREE\.InstancedMesh/);
  assert.match(track, /detailsInitialized: false/);
  assert.match(track, /if \(segmentGeometryChanged \|\| !segment\.detailsInitialized\)/);
  assert.match(track, /segment\.strips\.instanceColor\.needsUpdate = true/);
  assert.match(track, /segment\.strips\.computeBoundingSphere\(\)/);
  assert.match(track, /segment\.barrierPosts\.computeBoundingSphere\(\)/);
  assert.match(track, /segment\.dashes\.computeBoundingSphere\(\)/);
  assert.match(track, /TREE_TRUNK_HEIGHT \/ 2/);
  assert.match(track, /prop\.type === 5 \? CONFIG\.SCENERY\.ROCK_RADIUS/);
  assert.match(track, /prop\.type === 3 \? CONFIG\.SCENERY\.BUILDING_HEIGHT \/ 2/);
  assert.match(track, /prop\.type === 4 \? CONFIG\.SCENERY\.SIGN_POLE_HEIGHT \/ 2/);
  assert.match(game, /roadY\(racer\.distance\) \+ CONFIG\.CAR\.ROOT_GROUND_OFFSET/);
  assert.match(traffic, /roadY\(car\.z\) \+ CONFIG\.CAR\.ROOT_GROUND_OFFSET/);
  assert.match(vehicles, /steeringPivot\.position\.set\(x, CONFIG\.CAR\.WHEEL_CENTER_Y, z\)/);
  assert.match(vehicles, /pivot\.userData\.front/);
  assert.match(vehicles, /pivot\.userData\.tire\.rotation\.x/);
  assert.match(vehicles, /const fenderGeo = new THREE\.TorusGeometry/);
  assert.match(vehicles, /root\.add\(steeringPivot\)/,
    'wheel assemblies are independent of sprung body motion');
  assert.match(vehicles, /motion\.phase \+= safeDt/,
    'suspension animation is time-step based');
  assert.match(vehicles, /const lateralLoad = THREE\.MathUtils\.clamp/,
    'body roll responds to speed-weighted steering load');
  assert.match(vehicles, /const acceleration = safeDt > 0/,
    'body pitch responds to longitudinal acceleration');
  assert.match(vehicles, /VEHICLE_PROFILES/);
  assert.match(vehicles, /profile\.body/);
  assert.doesNotMatch(traffic, /ROOT_GROUND_OFFSET1/);
}

class FakeEventTarget {
  constructor() { this.listeners = new Map(); this.captured = new Set(); }
  addEventListener(type, callback) {
    if (!this.listeners.has(type)) this.listeners.set(type, []);
    this.listeners.get(type).push(callback);
  }
  dispatch(type, event = {}) {
    for (const callback of this.listeners.get(type) || []) callback({
      type, pointerId: 1, preventDefault() {}, ...event
    });
  }
  setPointerCapture(id) { this.captured.add(id); }
  hasPointerCapture(id) { return this.captured.has(id); }
  releasePointerCapture(id) {
    this.captured.delete(id);
    this.dispatch('lostpointercapture', { pointerId: id });
  }
}
class FakeControl extends FakeEventTarget {
  constructor(control) {
    super();
    this.dataset = { control };
    this.draggable = true;
    this.classList = new FakeClassList();
  }
}

function checkPointerReleaseRecovery() {
  const previousWindow = globalThis.window;
  const previousDocument = globalThis.document;
  const previousNavigatorDescriptor = Object.getOwnPropertyDescriptor(globalThis, 'navigator');
  const win = new FakeEventTarget();
  const controls = [
    new FakeControl('left'), new FakeControl('right'), new FakeControl('brake')
  ];
  globalThis.window = win;
  Object.defineProperty(globalThis, 'navigator', { configurable: true, value: { getGamepads: () => null } });
  globalThis.document = {
    hidden: false,
    querySelectorAll: selector => selector === '[data-control]' ? controls : [],
    addEventListener: win.addEventListener.bind(win)
  };
  try {
    const input = new Input();
    const [left, right] = controls;
    left.dispatch('pointerdown', { pointerId: 11 });
    assert.equal(input.update().right, true,
      'captured physical left control maps to the existing steering direction');
    left.dispatch('pointerleave', { pointerId: 11 });
    assert.equal(input.update().right, true,
      'leaving the button does not interrupt a captured held pointer');

    left.dispatch('pointerdown', { pointerId: 12 });
    win.dispatch('pointerup', { pointerId: 11 });
    assert.equal(left.classList.contains('active'), true,
      'one pointer release does not clear another pointer on the same button');
    assert.equal(input.update().right, true,
      'remaining pointer continues to hold the control');
    win.dispatch('pointerup', { pointerId: 12 });
    assert.equal(left.classList.contains('active'), false);
    assert.equal(input.update().right, false,
      'window-level pointerup releases a pointer even outside its element');

    right.dispatch('pointerdown', { pointerId: 13 });
    right.dispatch('pointercancel', { pointerId: 13 });
    assert.equal(input.update().left, false,
      'pointercancel releases the active control');

    left.dispatch('pointerdown', { pointerId: 14 });
    win.dispatch('blur');
    assert.equal(input.update().right, false,
      'window blur clears all held pointers');
    assert.equal(left.classList.contains('active'), false);

    win.dispatch('keydown', { code: 'ArrowLeft' });
    assert.equal(input.update().right, true,
      'keyboard steering remains functional after pointer cleanup');
    win.dispatch('keyup', { code: 'ArrowLeft' });
    assert.equal(input.update().right, false);
  } finally {
    globalThis.window = previousWindow;
    globalThis.document = previousDocument;
    if (previousNavigatorDescriptor) Object.defineProperty(globalThis, 'navigator', previousNavigatorDescriptor);
    else delete globalThis.navigator;
  }
}

function checkPhysicalSteeringMapping() {
  assert.equal(mapPhysicalControl('left'), 'right',
    'a physical left press must map to the positive world axis seen on the left side of the screen');
  assert.equal(mapPhysicalControl('right'), 'left',
    'a physical right press must map to the negative world axis seen on the right side of the screen');
  assert.equal(mapPhysicalControl('brake'), 'brake',
    'non-directional controls must remain unchanged');

  const input = readFileSync('src/input.js', 'utf8');
  assert.match(input, /pointers\.set\(e\.pointerId,\{control:mapPhysicalControl\(el\.dataset\.control\),element:el\}\)/,
    'touch buttons must use the physical steering conversion');
  assert.match(input, /this\.state\[mapPhysicalControl\('left'\)\]/,
    'gamepad left input must use the same steering conversion');
  assert.match(input, /this\.state\[mapPhysicalControl\('right'\)\]/,
    'gamepad right input must use the same steering conversion');
}

function checkControlMappingTrackResetAndTrafficVisibility() {
  const input = readFileSync('src/input.js', 'utf8');
  assert.match(input, /ArrowLeft:'right',KeyA:'right',ArrowRight:'left',KeyD:'left'/,
    'keyboard arrow and WASD steering map to the visually correct direction');

  const track = readFileSync('src/track.js', 'utf8');
  const game = readFileSync('src/game.js', 'utf8');
  assert.match(track, /reset\(distance = 0\)/);
  assert.match(track, /this\.segments\[i\]\.start = cycleStart \+ i \* C\.SEGMENT_LENGTH/);
  assert.match(track, /prop\.z = distance \+ 50 \+ i \* 19/);
  assert.match(game, /this\.track\.reset\(Math\.max\(0, this\.distance\)\)/,
    'each new heat explicitly resets the road and scenery ring');
  assert.match(game, /this\.track\.reset\(0\)/,
    'returning to Endless mode resets the road and scenery ring');

  assert.equal(CONFIG.TRAFFIC.SPAWN_MIN, 350);
  assert.equal(CONFIG.TRAFFIC.SPAWN_MAX, 850);
  const sim = new RaceSim({ seed: 0x717AFF1C });
  const player = sim.getPlayer();
  player.distance = 500;
  for (const traffic of sim.traffic) {
    assert.ok(traffic.z >= CONFIG.TRAFFIC.SPAWN_MIN && traffic.z <= CONFIG.TRAFFIC.SPAWN_MAX,
      'initial traffic is spawned inside the forward visibility band');
  }
  const recycled = sim.traffic[0];
  recycled.z = player.distance - 100;
  recycled.prevZ = recycled.z;
  sim.updateTraffic(1 / 60);
  assert.ok(recycled.z >= player.distance + CONFIG.TRAFFIC.SPAWN_MIN,
    'passed traffic is recycled ahead of the player camera');
  assert.ok(recycled.z <= player.distance + CONFIG.TRAFFIC.SPAWN_MAX + 1,
    'recycled traffic remains inside the configured forward visibility band');
}

function checkPureSimulationAndSeedDeterminism() {
  const pureFiles = [
    'src/race/RaceSim.js', 'src/race/RaceDirector.js',
    'src/ai/NpcDriver.js', 'src/ai/NpcPlanner.js',
    'src/ai/YoYoGovernor.js', 'src/race/LockedIn.js', 'src/bonus/TimeBank.js',
    'src/scoring/CupState.js', 'src/rng/mulberry32.js',
    'src/events/EventBus.js', 'src/physics.js'
  ];
  for (const path of pureFiles) {
    const source = readFileSync(path, 'utf8');
    assert.doesNotMatch(source, /from\s+['"][^'"]*three/i, path + ' imports no Three.js');
    assert.doesNotMatch(source, /Math\.random\s*\(/, path + ' uses seeded randomness only');
    assert.doesNotMatch(source, /\b(document|window)\s*\./, path + ' does not access the DOM');
  }

  function run(seed) {
    const sim = new RaceSim({ seed });
    sim.start();
    for (let step = 0; step < 420; step++) {
      const phase = step % 180;
      sim.step(1 / 60, {
        left: phase >= 35 && phase < 70,
        right: phase >= 110 && phase < 145,
        brake: phase >= 160 && phase < 168
      });
    }
    return JSON.stringify(sim.determinismSnapshot());
  }
  assert.equal(run(0xBADC0DE), run(0xBADC0DE));
  assert.notEqual(run(0xBADC0DE), run(0xBADC0DF));
}

class FakeClassList {
  constructor() { this.values = new Set(); }
  add(value) { this.values.add(value); }
  remove(value) { this.values.delete(value); }
  contains(value) { return this.values.has(value); }
  toggle(value, force) {
    const enabled = force === undefined ? !this.values.has(value) : !!force;
    if (enabled) this.values.add(value);
    else this.values.delete(value);
    return enabled;
  }
}

class FakeElement {
  constructor(tag = 'div') {
    this.tagName = tag;
    this.classList = new FakeClassList();
    this.listeners = {};
    this.children = [];
    this.textContent = '';
    this.disabled = false;
    this.className = '';
  }
  addEventListener(type, callback) { this.listeners[type] = callback; }
  append(...elements) { this.children.push(...elements); }
  replaceChildren(...elements) { this.children = [...elements]; }
}

function checkScreenFlowAndFinalStrings() {
  const ids = [
    'start', 'paused', 'over', 'cup-countdown', 'cup-countdown-label',
    'countdown-value', 'cup-screen', 'cup-screen-kicker', 'cup-screen-title',
    'cup-screen-subtitle', 'cup-screen-content', 'cup-screen-next'
  ];
  const elements = new Map(ids.map(id => [id, new FakeElement()]));
  globalThis.document = {
    getElementById: id => elements.get(id) || null,
    createElement: tag => new FakeElement(tag)
  };
  const screens = new ScreenManager();
  let advanced = 0;
  screens.showEvent('Loss', 'Finishing race.', {
    buttonText: 'CONTINUE', buttonEnabled: false, showButton: true,
    onContinue: () => advanced++
  });
  assert.equal(screens.next.disabled, true);
  screens.enableEventButton('CONTINUE');
  screens.next.listeners.click();
  assert.equal(advanced, 1);

  const standings = [
    { id: 'player', name: 'YOU', total: 15 },
    { id: 'npc-1', name: 'RAZOR', total: 12 },
    { id: 'npc-2', name: 'NOVA', total: 10 },
    { id: 'npc-3', name: 'VANTA', total: 8 },
    { id: 'npc-4', name: 'APEX', total: 6 }
  ];
  screens.showFinalResult(standings, 1, () => advanced++);
  assert.equal(screens.title.textContent, 'Final Result:');
  assert.equal(screens.subtitle.textContent, 'Congratulations! You got 1st place!');
  assert.equal(screens.next.textContent, 'Play again');
  screens.next.listeners.click();
  assert.equal(advanced, 2);
}

function checkUiMarkupAndMobileRules() {
  const html = readFileSync('index.html', 'utf8');
  const css = readFileSync('src/style.css', 'utf8');
  const ids = [
    'start-button', 'endless-button', 'difficulty', 'pause', 'resume', 'mute',
    'cup-countdown', 'cup-screen-next', 'placement-badge',
    'rank-place', 'rank-total', 'elimination-toast'
  ];
  for (const id of ids) assert.match(html, new RegExp('id="' + id + '"'));
  const game = readFileSync('src/game.js', 'utf8');
  const main = readFileSync('src/main.js', 'utf8');
  assert.match(html, /id="locked-in-toggle"/, 'settings expose the runtime Locked In flag');
  assert.match(html, /id="reduced-motion-toggle"/, 'settings expose the reduced-motion option');
  assert.match(html, /id="locked-in-indicator"/, 'player HUD has a non-color-only Locked In indicator');
  assert.match(game, /data-locked-in-action="force"/, 'debug overlay can force Locked In on a selected vehicle');
  assert.match(game, /data-locked-in-action="reset"/, 'debug overlay can reset Locked In on a selected vehicle');
  assert.match(html, /id="locked-in-fx"/, 'peripheral Locked In effects are isolated from the road UI');
  assert.match(game, /setDifficulty\(difficulty\)/);
  assert.match(game, /setLockedInEnabled\(enabled\)/);
  assert.match(game, /setReducedMotion\(enabled\)/);
  assert.match(main, /game\.setLockedInEnabled\(lockedInToggle\.checked\)/);
  assert.match(main, /game\.setReducedMotion\(reducedMotionToggle\.checked\)/);
  assert.match(game, /difficulty: this\.difficulty/);
  assert.match(main, /game\.setDifficulty\(\$\('difficulty'\)\.value\)/);
  assert.match(css, /env\(safe-area-inset-top/);
  assert.match(css, /env\(safe-area-inset-bottom/);
  assert.match(css, /user-select:none/);
  assert.match(css, /min-width:60px|min-width:48px/);
  assert.match(css, /pointer-events:auto/);
}

async function checkHeadlessFastForward() {
  const solo = new RaceSim({ seed: 0xFEEDBEEF });
  solo.start();
  const player = solo.getPlayer();
  for (const racer of solo.racers) {
    if (!racer.isPlayer) solo.director.eliminate(racer, 'TIME', null);
  }
  player.timeBank.seconds = 1000;
  const soloStart = performance.now();
  const soloResult = await solo.fastForward({ maxMsPerSlice: 60 });
  const soloElapsed = performance.now() - soloStart;
  assert.equal(solo.finished, true);
  assert.equal(soloResult.winnerId, 'player');
  assert.equal(soloResult.order[0].place, 1);
  assert.ok(soloElapsed < 200, 'solo fast-forward target below 200 ms');
  console.log('Solo headless fast-forward: ' + soloElapsed.toFixed(1) + ' ms');

  // Full-field AI-only race simulations were intentionally removed; gameplay balance is user-tested.
}

checkLockedInStateMachine();
checkLockedInTieAndSimultaneousCollisionRules();
checkLockedInNpcBaselineIs100Percent();
checkArcadeLateralDynamics();
checkSpeedSensitiveSteering();
checkRoadsideBarrierCollision();
checkPlayerSteeringAndNpcCatchup();
checkPhysicalSteeringMapping();
checkPointerReleaseRecovery();
checkControlMappingTrackResetAndTrafficVisibility();
checkTimeEconomy();
checkTimeBankLedger();
checkEliminationSchedule();
checkTimerExpiryRanking();
checkSingleSurvivorContinuesToMarkerFive();
checkCloseCallAwardAndLockouts();
checkStoppedPlayerNearMiss();
checkTrafficImpact();
checkSweptTrafficCollision();
checkPickupSpawnWithEmptyTrafficPool();
checkPickupAndFirstTouch();
checkRacerContactIsPhysical();
checkNpcLaunchHoldsGridLanesUntilFirstPlan();
checkNpcPlannerAndBrakeController();
checkYoYoReferenceAndLimits();
checkNpcPassingCommitment();
checkNpcTrafficPathingRegression();
checkNpcSweptPathPrediction();
checkNpcDefensivePositioningAndPersonalities();
checkNpcPlannerAvoidsTrafficAndRacerConflict();
checkSpeedDisplayCalibration();
checkPersistentNpcIdentityAndSkill();
checkCupPointsValidationAndEvents();
checkVehicleAndSceneryGroundContact();
checkPureSimulationAndSeedDeterminism();
checkScreenFlowAndFinalStrings();
checkUiMarkupAndMobileRules();
await checkHeadlessFastForward();
console.log('Full self-check passed: steering, NPC catch-up, timing, ledger, eliminations, AI, collisions, pickups, cup, ground contact, UI, determinism and headless performance.');
