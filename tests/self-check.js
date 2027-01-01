import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { CONFIG, DIFFICULTY, TRAFFIC_FLEET, getTrafficVehicleSpec, vehicleHalfLength, vehicleHalfWidth, getTimeRules, assertTimeConfig } from '../src/config.js';
import * as THREE from '../vendor/three.module.js';
import { createTrafficVehicle, createCar, animateCar, disposeTrafficVehicleInstance } from '../src/vehicles.js';
import { createVehicleModel } from '../src/vehicles/VehicleCatalog.js';
import { ChaseCamera } from '../src/camera.js';
import { Effects } from '../src/effects.js';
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
import { BumpJumpEnemies } from '../src/bump-jump/EnemyField.js';
import { BumpJumpCollisionSystem } from '../src/bump-jump/CollisionSystem.js';
import { BumpJumpController } from '../src/bump-jump/JumpController.js';
import { BumpJumpCamera } from '../src/bump-jump/JumpCamera.js';
import { BumpJumpInteractions } from '../src/bump-jump/JumpInteractions.js';
import { SemiDebrisField } from '../src/bump-jump/SemiDebrisField.js';
import { DriverBubbleController, DRIVER_BUBBLE_LINES, DRIVER_BUBBLE_TIMING } from '../src/bump-jump/DriverBubble.js';
import { getBumpJumpDifficulty, BUMP_JUMP_DIFFICULTY_MAX_DISTANCE } from '../src/bump-jump/DifficultyCurve.js';

const approx = (actual, expected, tolerance = 1e-8) =>
  assert.ok(Math.abs(actual - expected) <= tolerance, String(actual) + ' != ' + String(expected));



function checkLockedInStateMachine() {
  const tuning = { ...CONFIG.LOCKED_IN, enabled: true };
  const controller = new LockedInController(tuning, CONFIG.LOCKED_IN.npcCaps.NORMAL);
  const makeRacer = (id, isPlayer, distance) => ({
    id, isPlayer, alive:true, distance, previousDistance:distance,
    physics:{speed:40}, lockedIn:controller.createState(), lockedInCollision:false
  });
  const player = makeRacer('player', true, 0);
  const npcNear = makeRacer('npc-near', false, 0.1);
  const npcLeader = makeRacer('npc-leader', false, 0.2);
  const racers = [player, npcNear, npcLeader];
  controller.setRacers(racers);
  controller.beginGrid(racers, 0);

  assert.equal(player.lockedIn.mode, LOCKED_IN_STATE.ACTIVE);
  assert.equal(npcNear.lockedIn.mode, LOCKED_IN_STATE.ACTIVE);
  assert.equal(npcLeader.lockedIn.mode, LOCKED_IN_STATE.IDLE,
    'only the current leader is excluded from Locked In');
  assert.equal(controller.bonusFor(player), 1,
    'the first +1% applies immediately even when the opponent is only 0.1 units ahead');
  assert.equal(controller.bonusFor(npcNear), 1,
    'NPCs receive the same immediate +1% when another opponent is ahead');
  assert.equal(controller.capFor(player), 8);
  assert.equal(controller.capFor(npcNear), 5);

  // Bonus magnitude is independent of the physical gap.
  npcNear.distance = 10000;
  assert.equal(controller.bonusFor(player), 1,
    'a very large gap does not reduce the initial +1%');
  npcNear.distance = 0.1;

  // Stacking adds one percentage point per five collision-free seconds.
  player.lockedIn.stepRemaining = 5;
  for (let i = 1; i <= 300; i++) controller.update(racers, 1/60, i/60);
  assert.equal(player.lockedIn.bonusPP, 2);
  for (let i = 0; i < 40; i++) {
    player.lockedIn.bonusPP = 8;
    controller.update(racers, 1/60, 5 + i/60);
  }
  assert.equal(player.lockedIn.bonusPP, 8, 'player bonus cannot exceed +8 pp');
  npcNear.lockedIn.bonusPP = 5;
  for (let i = 0; i < 10; i++) controller.update(racers, 1/60, 6 + i/60);
  assert.equal(npcNear.lockedIn.bonusPP, 5, 'NPC bonus cannot exceed +5 pp');

  // A racer who becomes leader immediately loses the applied speed bonus and
  // stored percentage decays at one point per second.
  player.previousDistance = player.distance;
  player.distance = 20000;
  npcNear.previousDistance = npcNear.distance;
  npcNear.distance = 10000;
  npcLeader.previousDistance = npcLeader.distance;
  npcLeader.distance = 5000;
  controller.update(racers, 1/60, 7);
  assert.equal(player.lockedIn.mode, LOCKED_IN_STATE.DECAYING);
  assert.equal(controller.bonusFor(player), 0,
    'the race leader receives no applied Locked In speed increase');
  const decayBefore = player.lockedIn.bonusPP;
  controller.update(racers, 1, 8);
  approx(player.lockedIn.bonusPP, decayBefore - 1);

  // When the leader is passed, the first +1% returns immediately.
  player.previousDistance = player.distance;
  player.distance = 10000;
  npcNear.previousDistance = npcNear.distance;
  npcNear.distance = 20001;
  controller.update(racers, 1/60, 8 + 1/60);
  assert.equal(player.lockedIn.mode, LOCKED_IN_STATE.ACTIVE);
  assert.equal(player.lockedIn.bonusPP, 1,
    'being passed while the prior bonus is decaying immediately reactivates at +1%');

  // Collision resets the bonus and imposes only the configured six-second re-entry penalty.
  player.lockedInCollision = true;
  controller.update(racers, 1/60, 9);
  assert.equal(player.lockedIn.mode, LOCKED_IN_STATE.COOLDOWN);
  assert.equal(player.lockedIn.bonusPP, 0);
  approx(player.lockedIn.cooldownRemaining, 6);
  controller.update(racers, 6, 15);
  assert.equal(player.lockedIn.mode, LOCKED_IN_STATE.ACTIVE,
    'a racer still behind an opponent re-enters immediately when collision cooldown expires');
  assert.equal(player.lockedIn.bonusPP, 1);

  // Taking first place starts decay; completing it allows a later pass to start a fresh +1%.
  player.distance = 30000;
  npcNear.distance = 20000;
  npcLeader.distance = 10000;
  controller.update(racers, 1/60, 15 + 1/60);
  assert.equal(player.lockedIn.mode, LOCKED_IN_STATE.DECAYING);
  controller.update(racers, 2, 17);
  assert.equal(player.lockedIn.mode, LOCKED_IN_STATE.IDLE);
  player.previousDistance = player.distance;
  player.distance = 10000;
  npcNear.previousDistance = npcNear.distance;
  npcNear.distance = 30001;
  controller.update(racers, 1/60, 17 + 1/60);
  assert.equal(player.lockedIn.mode, LOCKED_IN_STATE.ACTIVE);
  assert.equal(player.lockedIn.bonusPP, 1);

  const sim = new RaceSim({ seed: 0x10CCED, lockedInEnabled: true });
  sim.start();
  assert.equal(sim.lockedInEnabled, true);
  assert.equal(sim.fullSpeedNpcBaseline, true,
    'enabling Locked In also enables the shared 100% NPC baseline');
  const simLeader = sim.lockedIn.currentLeader();
  for (const racer of sim.racers) {
    assert.equal(racer === simLeader ? racer.lockedIn.mode : racer.lockedIn.mode,
      racer === simLeader ? LOCKED_IN_STATE.IDLE : LOCKED_IN_STATE.ACTIVE,
      'every non-leader, including the player and NPCs, starts with Locked In');
    if (racer !== simLeader) assert.equal(sim.lockedIn.bonusFor(racer), 1);
  }
}

function checkLockedInNpcBaselineIs100Percent() {
  assert.equal(CONFIG.LOCKED_IN.enabled, true,
    'Locked In is enabled by default for ordinary races');
  const sim = new RaceSim({ seed: 0x100B451, lockedInEnabled: true });
  sim.start();
  const leader = sim.lockedIn.currentLeader();
  const player = sim.getPlayer();
  const npc = sim.racers.find(racer => !racer.isPlayer && racer !== leader);
  assert.ok(npc, 'a non-leading NPC is available for the baseline speed test');
  assert.equal(player.lockedIn.mode, player === leader ? LOCKED_IN_STATE.IDLE : LOCKED_IN_STATE.ACTIVE);
  assert.equal(npc.lockedIn.mode, LOCKED_IN_STATE.ACTIVE);
  assert.equal(sim.lockedIn.bonusFor(npc), 1,
    'the initial NPC bonus applies immediately from race position');

  let observed = null;
  const originalUpdate = npc.driver.update;
  npc.driver.update = function (simArg, racerArg, dt, targetSpeed, speedLimit) {
    observed = { targetSpeed, speedLimit };
    return originalUpdate.call(this, simArg, racerArg, dt, targetSpeed, speedLimit);
  };
  sim.step(1 / 60, { throttle: 0, steer: 0, brake: 0 });
  assert.ok(observed, 'NPC driver receives its speed limits');
  assert.ok(Math.abs(observed.speedLimit - CONFIG.CAR.MAX_SPEED * 1.01) < 1e-6,
    'NPC Locked In increases only its top-speed ceiling by one percent');

  const playerControls = sim.playerLockedInControls;
  sim.lockedIn.force(player.id);
  sim.step(1 / 60, { throttle: 0, steer: 0, brake: 0 });
  assert.ok(Math.abs(playerControls.maxSpeed - CONFIG.CAR.MAX_SPEED * 1.01) < 1e-6,
    'player Locked In increases only the player top-speed ceiling by one percent');

  sim.setLockedInEnabled(false);
  assert.equal(sim.lockedIn.config.enabled, false);
  assert.equal(sim.fullSpeedNpcBaseline, false,
    'disabling Locked In restores legacy NPC pacing');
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
  const environmentScenery = readFileSync('src/EnvironmentScenery.js', 'utf8');
  assert.match(track, /createPairedRoadsideGeometry\(startZ, C\.BARRIER_CENTER, C\.BARRIER_THICKNESS/);
  assert.match(track, /createAsphaltTexture\(\)/, 'road surface uses a repeating asphalt grain texture');
  assert.match(track, /setAttribute\('uv'/, 'road geometry supplies texture coordinates');
  assert.match(track, /new EnvironmentScenery/);
  assert.match(track, /environmentScenery\?\.refreshRoadAlignment\(\)/,
    'temporary road-path changes also refresh roadside scenery alignment');
  assert.match(environmentScenery, /function makeHorizonProfile/);
  assert.match(environmentScenery, /'palm'/);
  assert.match(environmentScenery, /'cactus'/);
  assert.match(environmentScenery, /'pine'/);
  assert.match(environmentScenery, /'lowrise'/);
  assert.match(environmentScenery, /'snow-pine'/);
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
  assert.ok(paceNpc.physics.speed <= CONFIG.CAR.MAX_SPEED + 1e-6, 'ordinary race NPCs remain capped at the shared player top speed');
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

function checkTrafficNpcBehaviorAndCollisions() {
  const sim = new RaceSim({ seed: 0x7AFF1C });
  const player = sim.getPlayer();
  for (const racer of sim.racers) {
    if (racer !== player) racer.alive = false;
  }
  player.distance = 0;
  player.physics.speed = 0;
  player.lateral = 7;
  player.physics.lateral = 7;

  const passing = sim.traffic[0];
  const blocker = sim.traffic[1];
  for (let i = 2; i < sim.traffic.length; i++) {
    const other = sim.traffic[i];
    other.z = 1200 + i * 100;
    other.prevZ = other.z;
    other.lane = 7;
    other.prevLane = 7;
    other.speed = 24;
    other.cruiseSpeed = 24;
    other.physics.speed = 24;
    other.physics.lateral = 7;
    other.driver.targetOffset = 7;
    other.driver.planTimer = 100;
  }

  passing.z = 100;
  passing.prevZ = 100;
  passing.lane = 0;
  passing.prevLane = 0;
  passing.speed = 45;
  passing.cruiseSpeed = 45;
  passing.physics.speed = 45;
  passing.physics.lateral = 0;
  passing.driver.targetOffset = 0;
  passing.driver.passTargetId = null;
  passing.driver.passOffset = null;
  passing.driver.planTimer = 0;

  blocker.z = 130;
  blocker.prevZ = 130;
  blocker.lane = 0;
  blocker.prevLane = 0;
  blocker.speed = 25;
  blocker.cruiseSpeed = 25;
  blocker.physics.speed = 25;
  blocker.physics.lateral = 0;
  blocker.driver.targetOffset = 0;
  blocker.driver.planTimer = 100;

  sim.updateTraffic(1 / 60);
  assert.equal(passing.driver.passTargetId, blocker.id,
    'traffic identifies a slower vehicle ahead in its current path');
  assert.ok(Math.abs(passing.driver.targetOffset - blocker.lane) >= CONFIG.NPC.passClearance,
    'traffic selects a passing line with the same safe clearance used by NPCs');
  assert.equal(passing.driver.planner.allowDefense, false,
    'traffic reuses NPC planning but cannot use defensive driving logic');
  assert.equal('lockedIn' in passing, false,
    'traffic vehicles do not have Locked In state');
  assert.equal(passing.cruiseSpeed, 45,
    'a traffic vehicle retains its individually assigned cruise-speed ceiling');
  assert.ok(passing.speed <= passing.cruiseSpeed,
    'traffic may not exceed its assigned cruise-speed ceiling');

  // With no blocking vehicle, traffic holds its assigned lane rather than
  // switching sides as road curvature changes.
  const laneKeeper = {
    id: 'traffic-lane-keeper',
    isTrafficVehicle: true,
    alive: true,
    distance: 400,
    lateral: 0,
    physics: { speed: 32, steer: 0, lateralVelocity: 0, spin: 0 },
    aiProfile: { reactionDelay: 0 }
  };
  const laneDriver = { targetOffset: 0, passTargetId: null, passOffset: null };
  const lanePlans = [];
  for (let i = 0; i < 12; i++) {
    const plan = passing.driver.planner.plan({
      racer: laneKeeper,
      driver: laneDriver,
      traffic: [],
      racers: [laneKeeper],
      curvature: i % 2 ? 100 : -100
    });
    lanePlans.push(plan.targetOffset);
    laneDriver.targetOffset = plan.targetOffset;
    laneKeeper.lateral = plan.targetOffset;
  }
  assert.ok(lanePlans.every(offset => Math.abs(offset) < 0.5),
    'traffic holds its lane through alternating curve directions when no vehicle blocks it');

  // A nearby car in an adjacent lane must not cause unnecessary lateral wandering.
  const adjacentParallel = { id:'parallel-traffic', z:400, speed:32, lane:2.5 };
  const parallelPlan = passing.driver.planner.plan({
    racer: laneKeeper,
    driver: laneDriver,
    traffic: [adjacentParallel],
    racers: [laneKeeper],
    curvature: 0
  });
  assert.ok(Math.abs(parallelPlan.targetOffset) < 0.5,
    'traffic holds its lane when another traffic vehicle is parallel in an adjacent lane');

  const sameSpeedLead = { id:'same-speed-traffic', z:445, speed:32, lane:0 };
  const noPassPlan = passing.driver.planner.plan({
    racer: laneKeeper,
    driver: laneDriver,
    traffic: [sameSpeedLead],
    racers: [laneKeeper],
    curvature: 0
  });
  assert.equal(noPassPlan.passTargetId, null);
  assert.ok(Math.abs(noPassPlan.targetOffset - laneKeeper.lateral) < 1e-9,
    'traffic cannot change lanes unless a slower traffic vehicle ahead requires passing');

  // Players and racing NPCs must not influence traffic lane selection,
  // even when they occupy the same lane directly ahead.
  const playerAhead = {
    id: 'player-ahead', isPlayer: true, alive: true, distance: 420, lateral: 0,
    physics: { speed: 20, steer: 0, lateralVelocity: 0, spin: 0 }
  };
  const opponentAhead = {
    id: 'opponent-ahead', alive: true, distance: 430, lateral: 0,
    physics: { speed: 18, steer: 0, lateralVelocity: 0, spin: 0 }
  };
  const ignoreRacersPlan = passing.driver.planner.plan({
    racer: laneKeeper,
    driver: laneDriver,
    traffic: [],
    racers: [laneKeeper, playerAhead, opponentAhead],
    curvature: 0
  });
  assert.equal(ignoreRacersPlan.passTargetId, null,
    'players and opponent NPCs are never treated as traffic passing targets');
  assert.ok(Math.abs(ignoreRacersPlan.targetOffset) < 0.5,
    'traffic holds its lane even when a player and opponent NPC are directly ahead');
  assert.equal(ignoreRacersPlan.minTtc, Infinity,
    'racer positions and speeds are excluded from traffic TTC calculations');

  // Physical contacts between traffic vehicles affect both vehicles without despawning either.
  const a = sim.traffic[2];
  const b = sim.traffic[3];
  a.prevZ = 500; a.z = 502; a.prevLane = 0; a.lane = 0;
  b.prevZ = 503; b.z = 501; b.prevLane = 0; b.lane = 0;
  a.physics.speed = 40; a.physics.lateral = 0;
  b.physics.speed = 38; b.physics.lateral = 0;
  a.speed = 40; b.speed = 38;
  const aBefore = a.physics.speed;
  const bBefore = b.physics.speed;
  sim.resolveTrafficContacts();
  assert.ok(a.physics.speed < aBefore && b.physics.speed < bBefore,
    'a traffic-to-traffic collision applies physical speed loss to both vehicles');
  assert.equal(a.z, 502);
  assert.equal(b.z, 501,
    'traffic collisions do not teleport vehicles out of the simulation');

  const source = readFileSync('src/traffic.js', 'utf8');
  assert.match(source, /new NpcDriver/,
    'legacy Endless traffic also uses the shared NPC driver');
  assert.match(source, /defensive: false/,
    'legacy Endless traffic does not enable defensive driving');
  assert.match(source, /car\.driver\.update\(car\.simView/,
    'legacy Endless traffic uses the shared predictive NPC driver');
  assert.doesNotMatch(source, /resolveTrafficContacts\(\)/,
    'legacy Endless NPCs do not use physical contact to claim occupied lane space');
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
  traffic.prevLane = traffic.lane;
  traffic.lateral = traffic.lane;
  traffic.physics.lateral = traffic.lane;
  traffic.cruiseSpeed = CONFIG.TRAFFIC.MAX_SPEED;
  traffic.speed = CONFIG.TRAFFIC.MAX_SPEED;
  traffic.physics.speed = traffic.speed;
  traffic.driver.targetOffset = traffic.lane;
  traffic.driver.planTimer = 100; // Preserve the deliberately staged safe pass for this collision/near-miss test.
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
    traffic.prevLane = lane;
    traffic.speed = 30;
    traffic.physics.speed = 30;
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

  const longitudinallySeparated = runCrossing(4.4, 4.4);
  assert.equal(longitudinallySeparated.collided, false,
    'vehicles outside the combined, size-specific longitudinal body envelope do not collide');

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
  const makePair = (aDistance, bDistance, npcOnly = false) => {
    const sim = new RaceSim({ seed: 505 });
    const player = sim.racers.find(racer => racer.isPlayer);
    const opponents = sim.racers.filter(racer => !racer.isPlayer);
    const a = npcOnly ? opponents[0] : player;
    const b = npcOnly ? opponents[1] : opponents[0];
    for (const racer of sim.racers) racer.alive = racer === a || racer === b;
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
  const expectedContactLateral = (rearEnd.a.lateral + rearEnd.b.lateral) * 0.5;
  let contactEvent = null;
  rearEnd.sim.events.on('racerContact', event => { contactEvent = event; });
  rearEnd.sim.resolveRacerContacts();
  assert.ok(contactEvent, 'racer contact emits a presentation event');
  approx(contactEvent.lateral, expectedContactLateral, 1e-8);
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

  const npcOnlyPair = makePair(100, 101, true);
  let npcOnlyContact = null;
  npcOnlyPair.sim.events.on('racerContact', event => { npcOnlyContact = event; });
  const npcOnlySpeedA = npcOnlyPair.a.physics.speed;
  const npcOnlySpeedB = npcOnlyPair.b.physics.speed;
  npcOnlyPair.sim.resolveRacerContacts();
  assert.equal(npcOnlyContact, null, 'NPC-only pairs do not emit physical contact events');
  assert.equal(npcOnlyPair.a.physics.speed, npcOnlySpeedA);
  assert.equal(npcOnlyPair.b.physics.speed, npcOnlySpeedB);
  assert.equal(npcOnlyPair.a.lockedInCollision, false);
  assert.equal(npcOnlyPair.b.lockedInCollision, false);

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
  traffic.lateral = 0;
  traffic.physics.speed = 20;
  traffic.physics.lateral = 0;
  traffic.physics.steer = 0;
  traffic.physics.lateralVelocity = 0;
  traffic.driver.targetOffset = 0;
  traffic.planningTargetOffset = 0;
  traffic.planningReactionGain = traffic.driver.profile.reactionGain;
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
  assert.notEqual(committed.passOffset, first.passOffset,
    'planner reassesses and changes the passing side when traffic occupies the committed corridor');
  assert.equal(committed.passOffset, committed.targetOffset,
    'the stored passing commitment follows the newly selected safe corridor');
  assert.ok(Math.abs(committed.targetOffset - traffic.lane) >= CONFIG.NPC.passClearance,
    'the reassessed passing line clears the vehicle that moved into the original corridor');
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
    physicsConsistentPrediction: true,
    config: { ...CONFIG.NPC, candidateCount: 3, lookaheadSteps: 2 }
  });
  const npc = {
    id: 'npc-swept-test', alive: true, distance: 100, lateral: -9.65,
    physics: { speed: 60 }, aiProfile: { reactionDelay: 0 }
  };
  // The opponent may pass on the opposite side, but its predicted trajectory
  // must remain outside the traffic envelope until longitudinal clearance.
  const traffic = { id: 'fast-crossing-traffic', z: 125, speed: 20, lane: 0 };
  const driver = {
    targetOffset: 9.65,
    passTargetId: traffic.id,
    passOffset: 9.65
  };
  const plan = planner.plan({
    racer: npc, driver, traffic: [traffic], racers: [npc], curvature: 0
  });
  assert.equal(plan.collisionTime, Infinity,
    'the selected trajectory must not intersect the traffic collision envelope');
  assert.equal(plan.passTargetId, traffic.id,
    'the NPC may commit to passing once the predicted trajectory clears the traffic vehicle');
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
  assert.ok(Math.abs(defensive.targetOffset) < 1,
    'defensive NPC holds its own road-relative line instead of mirroring the player position');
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
  const blockingTraffic = { id: 'traffic-on-block-line', z: 185, speed: 25, lane: 0 };
  const encounterTime = (blockingTraffic.z - npc.distance) / (npc.physics.speed - blockingTraffic.speed);
  const encounterBlend = Math.min(1, Math.max(0,
    (encounterTime - (npc.aiProfile?.reactionDelay ?? 0)) /
    (planner.config.lookaheadSeconds * 0.45)));
  const defensiveLateralAtEncounter = npc.lateral +
    (defensive.targetOffset - npc.lateral) * encounterBlend;
  blockingTraffic.lane = defensiveLateralAtEncounter;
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
  assert.ok(profiles.every(name =>
    ['cautious', 'balanced', 'aggressive', 'defensive', 'technical', 'opportunistic'].includes(name)),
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

function checkTrafficFleetModelsAndDimensions() {
  assert.equal(TRAFFIC_FLEET.length, CONFIG.TRAFFIC.COUNT,
    'rendered traffic slots and simulation fleet descriptors stay aligned');
  assert.deepEqual(TRAFFIC_FLEET.map(spec => spec.id), [
    'sedan', 'coupe', 'sport-sedan', 'suv', 'pickup', 'wagon', 'box-truck', 'semi'
  ]);
  assert.ok(TRAFFIC_FLEET.some(spec => spec.kind === 'box-truck'));
  assert.ok(TRAFFIC_FLEET.some(spec => spec.kind === 'semi'));

  for (let index = 0; index < TRAFFIC_FLEET.length; index++) {
    const spec = getTrafficVehicleSpec(index);
    const model = createTrafficVehicle(index, CONFIG.COLORS.TRAFFIC[index % CONFIG.COLORS.TRAFFIC.length]);
    assert.equal(model.userData.vehicleType, spec.id,
      'each traffic model uses the specification assigned to its simulation slot');
    assert.equal(model.userData.dimensions, spec);
    assert.equal(model.userData.halfWidth, spec.width / 2);
    assert.equal(model.userData.halfLength, spec.length / 2);

    const expectedGroundOffset = CONFIG.ROAD.SURFACE_HALF_THICKNESS -
      (spec.wheelCenterY - spec.wheelRadius);
    approx(model.userData.rootGroundOffset, expectedGroundOffset);
    approx(model.userData.rootGroundOffset + spec.wheelCenterY - spec.wheelRadius,
      CONFIG.ROAD.SURFACE_HALF_THICKNESS);

    model.position.y = model.userData.rootGroundOffset;
    model.updateMatrixWorld(true);
    // Ignore the intentionally oversized soft shadow; only meshes belonging to
    // the vehicle body, glazing, wheels, and mirrors define its physical bounds.
    const bounds = new THREE.Box3().makeEmpty();
    model.traverse(object => {
      if (!object.isMesh || object === model.userData.shadow || model.userData.jumpTarget?.getObjectById(object.id)) return;
      if (!object.geometry.boundingBox) object.geometry.computeBoundingBox();
      if (object.geometry.boundingBox) {
        bounds.union(object.geometry.boundingBox.clone().applyMatrix4(object.matrixWorld));
      }
    });
    const size = bounds.getSize(new THREE.Vector3());
    const measuredHeight = bounds.max.y - CONFIG.ROAD.SURFACE_HALF_THICKNESS;

    console.log(
      'Traffic model ' + spec.id + ': ' +
      size.x.toFixed(2) + ' × ' + size.z.toFixed(2) + ' × ' +
      measuredHeight.toFixed(2) + ' m (declared ' +
      spec.width.toFixed(2) + ' × ' + spec.length.toFixed(2) + ' × ' +
      spec.height.toFixed(2) + ' m)'
    );
    assert.ok(bounds.min.y >= CONFIG.ROAD.SURFACE_HALF_THICKNESS - 0.02,
      spec.id + ' wheels and body do not sink below the road surface');
    assert.ok(bounds.min.y <= CONFIG.ROAD.SURFACE_HALF_THICKNESS + 0.02,
      spec.id + ' wheel radius and root offset place the tires on the road');
    assert.ok(size.x <= spec.width + 0.12,
      spec.id + ' visual width stays inside its collision envelope');
    assert.ok(spec.width - size.x <= 0.28,
      spec.id + ' collision width does not substantially exceed its visual model');
    assert.ok(size.z <= spec.length + 0.18,
      spec.id + ' visual length stays inside its collision envelope');
    assert.ok(spec.length - size.z <= 0.72,
      spec.id + ' collision length does not substantially exceed its visual model');
    assert.ok(measuredHeight <= spec.height + 0.16,
      spec.id + ' roof stays inside its declared height envelope');
    assert.ok(spec.height - measuredHeight <= 0.48,
      spec.id + ' height envelope remains close to the rendered roofline');

    if (spec.kind === 'semi') {
      assert.equal(model.userData.wheels.length, 18,
        'semi has a steerable front axle and tandem dual-wheel tractor/trailer axles');
    } else if (spec.kind === 'box-truck') {
      assert.equal(model.userData.wheels.length, 10,
        'box truck has a front axle and tandem dual-wheel rear axles');
    } else {
      assert.equal(model.userData.wheels.length, 4,
        spec.id + ' has four road wheels');
    }
  }

  const sim = new RaceSim({ seed: 0x71A771C });
  for (let i = 0; i < sim.traffic.length; i++) {
    assert.equal(sim.traffic[i].vehicleType, TRAFFIC_FLEET[i].id,
      'simulation traffic type aligns with the corresponding rendered vehicle');
    assert.equal(vehicleHalfLength(sim.traffic[i]), TRAFFIC_FLEET[i].length / 2);
    assert.equal(vehicleHalfWidth(sim.traffic[i]), TRAFFIC_FLEET[i].width / 2);
  }
  const semi = sim.traffic.find(vehicle => vehicle.vehicleType === 'semi');
  const sedan = sim.traffic.find(vehicle => vehicle.vehicleType === 'sedan');
  assert.ok(semi && sedan, 'fleet contains both passenger cars and a semi');

  const player = sim.getPlayer();
  player.distance = 100;
  player.lateral = 0;
  player.physics.lateral = 0;
  player.physics.speed = 30;

  semi.z = semi.prevZ = 108;
  semi.lane = semi.prevLane = 0;
  semi.physics.speed = semi.speed = 24;
  assert.equal(sim.trafficContact(player, semi, 100, 0), true,
    'the semi uses its longer physical envelope for a swept player contact');

  sedan.z = sedan.prevZ = 108;
  sedan.lane = sedan.prevLane = 0;
  sedan.physics.speed = sedan.speed = 24;
  assert.equal(sim.trafficContact(player, sedan, 100, 0), false,
    'a passenger car does not inherit the semi-truck collision length');
}

function checkRoadRelativeEffects() {
  const scene = { add() {} };
  const effects = new Effects(scene);
  const frame = {
    lateralX: 0, lateralY: 1, lateralZ: 0,
    upX: 0, upY: 0, upZ: 1,
    tangentX: 1, tangentY: 0, tangentZ: 0
  };

  effects.emit(1, 2, 3, frame);
  const dust = effects.items[0];
  assert.equal(dust.x, 1);
  assert.equal(dust.y, 2);
  assert.equal(dust.z, 3);
  assert.ok(dust.vx < 0, 'dust trails along the negative road tangent');
  assert.equal(dust.vz, 2, 'dust lift follows road-up, not world-Y');

  effects.spark(4, 5, 6, frame);
  const spark = effects.sparkItems[0];
  assert.ok(spark.vx >= -2.5 && spark.vx <= 2.5,
    'spark forward impulse remains road-local');
  assert.ok(spark.vz >= 1 && spark.vz <= 6,
    'spark lift follows road-up');

  effects.emitWisp(7, 8, 9, 0.5, frame);
  const wisp = effects.wispItems[0];
  assert.equal(wisp.vz, 0.275, 'Locked In wisp lift follows road-up');
  assert.equal(wisp.vx, -7.5, 'Locked In wisp trails along the road tangent');
}

function checkVehicleAndSceneryGroundContact() {
  const wheelBottom = CONFIG.CAR.ROOT_GROUND_OFFSET +
    CONFIG.CAR.WHEEL_CENTER_Y - CONFIG.CAR.WHEEL_RADIUS;
  approx(wheelBottom, CONFIG.ROAD.SURFACE_HALF_THICKNESS);
  approx(CONFIG.ROAD.SURFACE_THICKNESS / 2, CONFIG.ROAD.SURFACE_HALF_THICKNESS);
  approx(-CONFIG.ROAD.SURFACE_HALF_THICKNESS + CONFIG.ROAD.SURFACE_HALF_THICKNESS, 0);

  const track = readFileSync('src/track.js', 'utf8');
  const environmentScenery = readFileSync('src/EnvironmentScenery.js', 'utf8');
  const game = readFileSync('src/game.js', 'utf8');
  const traffic = readFileSync('src/traffic.js', 'utf8');
  const vehicles = readFileSync('src/vehicles.js', 'utf8');
  assert.match(track, /positions\.setY\(i, groundY\(worldZ\)\)/);
  assert.match(track, /new EnvironmentScenery/);
  assert.match(environmentScenery, /PROP_COUNT = 192/);
  assert.match(environmentScenery, /new THREE\.InstancedMesh\(geometry, material, PROP_COUNT\)/);
  assert.match(environmentScenery, /vertexColors: true/);
  assert.match(environmentScenery, /function makeHorizonProfile/);
  assert.match(environmentScenery, /while \(prop\.z < distance - 100\)/);
  assert.match(track, /function createRoadGeometry\(startZ\)/);
  assert.match(track, /road: new THREE\.MeshStandardMaterial\(\{ color: 0x41475f, map: createAsphaltTexture\(\)/);
  assert.match(track, /ROAD_CURVE_STEP = 4/);
  assert.match(track, /function writeRoadVertex\(/);
  assert.match(track, /frame\.lateralX \* lateral \+ frame\.upX \* adjustedVertical/,
    'Cup and Endless road cross-sections are generated from the 3D route frame');
  assert.match(track, /isBumpJumpRoadFrameActive\(\)/,
    'Bump & Jump retains its isolated legacy road geometry path');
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
  assert.match(track, /function createSnowRoadGeometry\(startZ\)/);
  assert.match(track, /snowOverlay: new THREE\.MeshStandardMaterial/);
  assert.match(track, /const snowOverlay = new THREE\.Mesh\(createSnowRoadGeometry\(startZ\)/);
  assert.match(track, /segment\.snowOverlay\.geometry = createSnowRoadGeometry\(segment\.start\)/);
  assert.match(track, /const roadMeshes = \[roadMesh, snowOverlay, shoulder, edge, barrier, strips, barrierPosts, dashes\]/);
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
  assert.match(game, /const frame = sampleRoadSurfaceFrame\(racer\.distance, racer\.lateral, this\.roadFrameScratch\);[\s\S]*?setObjectOnRoadFrame\(\s*model, frame, 0, CONFIG\.CAR\.ROOT_GROUND_OFFSET/,
    'Cup racers use the sampled road-surface frame, including lateral cross-section height and orientation');
  assert.match(game, /const point = sampleRoadSurfacePoint\(event\.z, event\.lateral, 0\.8, this\.roadPointScratch\);/,
    'racer contact effects use route-local lateral coordinates');
  assert.doesNotMatch(game, /event\.x - roadX\(event\.z\)/,
    'Cup contact presentation does not derive lateral offset from world X');
  assert.match(game, /this\.effects\.emitWisp\(wispPoint\.x, wispPoint\.y, wispPoint\.z, intensity, wispPoint\)/,
    'Locked In particles are positioned and emitted in the active road frame');
  assert.match(traffic, /sampleRoadSurfaceFrame\(car\.z, car\.lane, this\.roadFrameScratch\);[\s\S]*?setObjectOnRoadFrame\(\s*car\.model, frame, 0, car\.model\.userData\.rootGroundOffset/,
    'Endless traffic uses the sampled cross-section surface frame without double lateral offset');
  assert.match(traffic, /sampleRoadSurfaceFrame\(record\.z, record\.lane, this\.roadFrameScratch\);[\s\S]*?setObjectOnRoadFrame\(\s*model, frame, 0, model\.userData\.rootGroundOffset/,
    'Cup traffic uses the sampled cross-section surface frame without double lateral offset');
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
    new FakeControl('left'), new FakeControl('right'),
    new FakeControl('brake'), new FakeControl('jump')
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

    const jump = controls.find(control => control.dataset.control === 'jump');
    jump.dispatch('pointerdown', { pointerId: 15 });
    assert.equal(input.update().jump, true,
      'the touch jump button holds the jump input');
    win.dispatch('pointerup', { pointerId: 15 });
    assert.equal(input.update().jump, false,
      'releasing the touch jump button clears the jump input');
    win.dispatch('keydown', { code: 'Space' });
    assert.equal(input.update().jump, true,
      'Space activates the jump input');
    win.dispatch('keyup', { code: 'Space' });
    assert.equal(input.update().jump, false,
      'releasing Space clears the jump input');
  } finally {
    globalThis.window = previousWindow;
    globalThis.document = previousDocument;
    if (previousNavigatorDescriptor) Object.defineProperty(globalThis, 'navigator', previousNavigatorDescriptor);
    else delete globalThis.navigator;
  }
}

function checkInputSourceSwitchingClearsPriorValues() {
  const previousWindow = globalThis.window;
  const previousDocument = globalThis.document;
  const previousNavigatorDescriptor = Object.getOwnPropertyDescriptor(globalThis, 'navigator');
  const win = new FakeEventTarget();
  const controls = [
    new FakeControl('left'), new FakeControl('right'),
    new FakeControl('brake'), new FakeControl('jump')
  ];
  globalThis.window = win;
  Object.defineProperty(globalThis, 'navigator', {
    configurable: true, value: { getGamepads: () => null }
  });
  globalThis.document = {
    hidden: false,
    querySelectorAll: selector => selector === '[data-control]' ? controls : [],
    addEventListener: win.addEventListener.bind(win)
  };
  try {
    const input = new Input();
    const [left, right] = controls;

    left.dispatch('pointerdown', { pointerId: 31 });
    assert.equal(input.update().right, true, 'touch starts with its own steering value');

    win.dispatch('keydown', { code: 'ArrowRight' });
    assert.equal(input.update().left, true, 'keyboard becomes the new active input source');
    assert.equal(input.update().right, false, 'switching from touch releases its previous pointer');
    assert.equal(left.classList.contains('active'), false);

    win.dispatch('keyup', { code: 'ArrowRight' });
    win.dispatch('keydown', { code: 'ArrowLeft' });
    assert.equal(input.update().right, true, 'keyboard input remains independent');

    right.dispatch('pointerdown', { pointerId: 32 });
    assert.equal(input.update().left, true, 'touch becomes the latest input source');
    assert.equal(input.update().right, false, 'switching to touch clears the held keyboard key');

    win.dispatch('keyup', { code: 'ArrowLeft' });
    assert.equal(input.update().left, true, 'keyboard release does not cancel the active touch pointer');
    win.dispatch('pointerup', { pointerId: 32 });
    assert.equal(input.update().left, false, 'touch release returns steering to neutral');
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
  assert.equal(mapPhysicalControl('jump'), 'jump',
    'the jump action remains independent of steering-axis conversion');

  const input = readFileSync('src/input.js', 'utf8');
  const gamepad = readFileSync('src/gamepad.js', 'utf8');
  assert.match(input, /control: mapPhysicalControl\(element\.dataset\.control\)/,
    'touch buttons must use the physical steering conversion');
  assert.match(input, /steer: pad\?\.ready \? -pad\.steering : 0/,
    'controller steering must be converted once to the existing physics sign');
  assert.match(input, /Space: 'jump'/,
    'Space remains the keyboard jump binding');
  assert.match(gamepad, /rawThrottle = buttonValue\(pad\.buttons\?\.\[7\]\)/,
    'standard mapping right trigger controls gas');
  assert.match(gamepad, /rawBrake = buttonValue\(pad\.buttons\?\.\[6\]\)/,
    'standard mapping left trigger controls brake independently');
  assert.match(gamepad, /confirm: buttonPressed\(pad, 0\)/,
    'standard mapping A is reserved for menu confirmation');
  assert.match(gamepad, /back: buttonPressed\(pad, 1\)/,
    'standard mapping B is reserved for menu back');
  assert.match(gamepad, /pause: buttonPressed\(pad, 9\)/,
    'standard mapping menu/start pauses the game');
}

function checkControlMappingTrackResetAndTrafficVisibility() {
  const input = readFileSync('src/input.js', 'utf8');
  assert.match(input, /ArrowLeft:\s*'right',\s*KeyA:\s*'right',\s*ArrowRight:\s*'left',\s*KeyD:\s*'left'/,
    'keyboard arrow and WASD steering map to the visually correct direction');

  const track = readFileSync('src/track.js', 'utf8');
  const scenery = readFileSync('src/EnvironmentScenery.js', 'utf8');
  const game = readFileSync('src/game.js', 'utf8');
  assert.match(track, /reset\(distance = 0\)/);
  assert.match(track, /this\.segments\[i\]\.start = cycleStart \+ i \* C\.SEGMENT_LENGTH/);
  assert.match(track, /this\.environmentScenery\.reset\(distance, environmentIndex\)/);
  assert.ok(scenery.includes('const firstPropOffset = this.routeSession ? CONFIG.ROAD.FOG_FAR : 50'));
  assert.ok(scenery.includes('const propSpacing = this.routeSession ? this.ringLength / PROP_COUNT : PROP_SPACING'));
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


function checkBumpJumpEnemyField() {
  const makePool = () => TRAFFIC_FLEET.map((spec, index) => ({
    id: 'bump-enemy-' + index, vehicleType: spec.id,
    halfLength: spec.length / 2, halfWidth: spec.width / 2,
    model: { visible: false }, physics: new Physics()
  }));
  const scene = { add() {} };
  const first = new BumpJumpEnemies(makePool(), scene);
  const opening = first.reset({ seed: 0xB00B1E, distance: 0, speed: 55 });
  assert.equal(opening.length, 2, 'opening mile starts with exactly two opponents');
  assert.equal(opening.filter(car => car.vehicleType === 'semi').length, 1, 'opening mile contains exactly one semi');
  assert.ok(opening.every(car => car.model.visible), 'active opponents expose their vehicle models');
  const openingCars = opening.filter(car => car.vehicleType !== 'semi');
  assert.ok(openingCars.length > 0, 'opening batch includes at least one non-semi opponent');
  const openingOrdinaryCars = openingCars.filter(car => car.vehicleType !== 'box-truck');
  assert.ok(openingOrdinaryCars.every(car => car.z < 0),
    'ordinary cars spawn just behind the player');
  assert.ok(openingOrdinaryCars.every(car => car.physics.speed === 55),
    'ordinary cars start at the player current speed');
  const openingBoxTrucks = opening.filter(car => car.vehicleType === 'box-truck');
  assert.ok(openingBoxTrucks.every(car => car.z >= CONFIG.BUMP_JUMP.ENEMIES.BOX_TRUCK_SPAWN_AHEAD_MIN),
    'randomly selected box trucks spawn ahead of the player at the closer visibility distance');

  const randomizedVehicleCounts = Array.from({ length: 32 }, (_, seed) => {
    const field = new BumpJumpEnemies(makePool(), scene);
    return field.reset({ seed: seed + 1, distance: 0, speed: 55 })
      .filter(car => car.vehicleType === 'box-truck').length;
  });
  assert.ok(randomizedVehicleCounts.some(count => count > 0),
    'box trucks remain selectable through seeded random vehicle selection');
  assert.ok(randomizedVehicleCounts.some(count => count === 0),
    'box trucks are not forced into every spawn batch');
  assert.ok(openingBoxTrucks.every(car => car.physics.speed === CONFIG.CAR.MAX_SPEED),
    'box trucks spawn at full speed');

  const second = new BumpJumpEnemies(makePool(), scene);
  const secondOpening = second.reset({ seed: 0xB00B1E, distance: 0, speed: 55 });
  assert.deepEqual(opening.map(car => [car.z, car.lane, car.vehicleType, car.bumpJumpAI.reactionDelay]),
    secondOpening.map(car => [car.z, car.lane, car.vehicleType, car.bumpJumpAI.reactionDelay]),
    'enemy placement, randomized vehicle types and AI timing are seeded');

  const ordinary = openingCars[0];
  const savedZ = ordinary.z;
  ordinary.z = 6;
  assert.equal(first.targetSpeedFor(ordinary, 0, 76), 76 * (0.90 - (6 / 320) * 0.20),
    'an opponent just ahead slows enough for the player to overtake it');
  ordinary.z = 300;
  assert.ok(first.targetSpeedFor(ordinary, 0, 76) <= 76 * 0.72,
    'an opponent far ahead slows substantially to let the player catch it');
  ordinary.z = -300;
  assert.equal(first.targetSpeedFor(ordinary, 0, 76), 76 * 1.05,
    'a trailing opponent retains its prior 105% same-mile catch-up capability');
  ordinary.z = -6;
  assert.equal(first.targetSpeedFor(ordinary, 0, 76), 76 + (6 / CONFIG.BUMP_JUMP.ENEMIES.CATCHUP_GAP_SCALE) * 76,
    'a newly spawned trailing car immediately receives the prior gap-based catch-up response');
  ordinary.z = 0;
  assert.equal(first.targetSpeedFor(ordinary, 0, 42), 42,
    'pursuit pace tracks current player speed at a neutral gap');
  ordinary.z = savedZ;
  assert.equal(first.targetSpeedFor(ordinary, CONFIG.GAME.GAME_UNITS_PER_MILE + 1, 76),
    CONFIG.CAR.MAX_SPEED * CONFIG.BUMP_JUMP.ENEMIES.BASE_SPEED_FRACTION,
    'catch-up ends as soon as the player leaves the opponent spawn mile');

  // A box truck starts at full speed and uses the ordinary car's pace curve.
  const boxField = new BumpJumpEnemies(makePool(), scene);
  const box = boxField.createPooledCar(6);
  boxField.activate(box, 320, -2.5, 0, 76, 0);
  const matchingCar = {
    ...box,
    vehicleType: 'sedan',
    bumpJumpAI: { ...box.bumpJumpAI, isSemi: false, isBoxTruck: false }
  };
  assert.equal(box.physics.speed, CONFIG.CAR.MAX_SPEED,
    'box truck activation begins at full player top speed');
  assert.equal(boxField.targetSpeedFor(box, 0, 76),
    boxField.targetSpeedFor(matchingCar, 0, 76),
    'box truck uses the same same-mile pursuit speed curve as ordinary cars');
  const boxPlayer = { distance: 0, lateral: 0, lateralVelocity: 0, steer: 0, speed: 76 };
  boxField.update(1 / 60, boxPlayer);
  assert.ok(box.speed < CONFIG.CAR.MAX_SPEED && box.speed > CONFIG.CAR.MAX_SPEED * 0.90,
    'box truck eases down from full spawn speed using the ordinary pursuit controller');

  // Verify target pacing changes actual car speeds, using filtered targets and
  // acceleration/braking control rather than an instant speed assignment.
  const paceField = new BumpJumpEnemies(makePool(), scene);
  const paceCars = paceField.reset({ seed: 0xB00B1E, distance: 0, speed: 76 });
  const ahead = paceCars[0], behind = paceCars[1];
  for (const car of [ahead, behind]) {
    car.vehicleType = 'sedan';
    car.bumpJumpAI.isSemi = false;
    car.bumpJumpAI.isBoxTruck = false;
  }
  ahead.z = ahead.prevZ = 300;
  ahead.physics.speed = ahead.speed = 70;
  behind.z = behind.prevZ = -300;
  behind.physics.speed = behind.speed = 40;
  const player = { distance: 0, lateral: 0, lateralVelocity: 0, steer: 0, speed: 76 };
  for (let step = 0; step < 90; step++) paceField.update(1 / 60, player);
  assert.ok(ahead.speed < 60,
    'an opponent ahead visibly brakes toward its lower pursuit target');
  assert.ok(behind.speed <= CONFIG.CAR.MAX_SPEED * 1.05 && behind.speed > 70,
    'an opponent behind retains its prior catch-up speed ceiling');

  const launchField = new BumpJumpEnemies(makePool(), scene);
  const launchCars = launchField.reset({ seed: 0xB00B1E, distance: 0, speed: 5 });
  const launchCar = launchCars[0];
  launchCar.vehicleType = 'sedan';
  launchCar.bumpJumpAI.isBoxTruck = false;
  launchCar.z = launchCar.prevZ = -6;
  launchCar.physics.speed = launchCar.speed = 5;
  launchField.update(1 / 60, {
    distance: 0, lateral: 0, lateralVelocity: 0, steer: 0,
    speed: 5 + CONFIG.CAR.ACCELERATION / 60,
    acceleration: CONFIG.CAR.ACCELERATION
  });
  assert.ok(launchCar.speed > 5.5,
    'trailing opponents match player launch acceleration instead of falling behind');

  // Attack planning targets a side-contact line, not the player's exact lane,
  // and chooses the inner side that can push the player toward the right rail.
  const attackField = new BumpJumpEnemies(makePool(), scene);
  const attackCars = attackField.reset({
    seed: 0xB00B1E, distance: 0, speed: 55, lateral: 3
  });
  const attacker = attackCars[0];
  attacker.vehicleType = 'sedan';
  attacker.bumpJumpAI.isBoxTruck = false;
  attacker.z = attacker.prevZ = -3;
  attacker.lane = attacker.prevLane = attacker.physics.lateral = 1.4;
  const attackPlayer = {
    distance: 0, lateral: 3, lateralVelocity: 0, steer: 0, speed: 55
  };
  attacker.bumpJumpAI.planRemaining = 0;
  attackField.planAttack(attacker, attackPlayer, attackCars);
  assert.ok(attacker.bumpJumpAI.targetOffset < attackPlayer.lateral,
    'attacker aims from the inside to shove the player toward the nearer guardrail');
  assert.equal(attacker.bumpJumpAI.attackCommitted, true,
    'attacker marks a committed side-bump approach when in striking range');
  assert.equal(attacker.bumpJumpAI.phase, 'STRIKE',
    'pursuit controller exposes a strike phase distinct from flank and recovery');

  // Opponent lane planning adds extra cost to a semi's rear and to debris.
  const baselineLane = attackField.chooseAttackLane(attacker, attackPlayer, [attacker],
    attackPlayer.lateral);
  const semiObstacle = {
    ...attackCars.find(car => car.vehicleType === 'semi'),
    z: attacker.z + attacker.speed * 0.55 + 12,
    lane: baselineLane
  };
  const semiAvoidLane = attackField.chooseAttackLane(attacker, attackPlayer,
    [attacker, semiObstacle], attackPlayer.lateral);
  assert.notEqual(semiAvoidLane, baselineLane,
    'opponent lane planner steers away from a semi directly ahead');
  const debrisObstacle = {
    z: attacker.z + attacker.speed * 0.55 + 12, lane: baselineLane,
    halfWidth: CONFIG.BUMP_JUMP.DEBRIS.HALF_WIDTH, bumpJumpActive: true,
    bumpJumpDestroyed: false, bumpJumpCleared: false
  };
  const debrisAvoidLane = attackField.chooseAttackLane(attacker, attackPlayer,
    [attacker], attackPlayer.lateral,
    [debrisObstacle]);
  assert.notEqual(debrisAvoidLane, baselineLane,
    'opponent lane planner steers away from active debris');
  attacker.bumpJumpAI.attackCooldownRemaining = 0.5;
  attacker.bumpJumpAI.planRemaining = 0;
  attackField.planAttack(attacker, attackPlayer, attackCars);
  assert.equal(attacker.bumpJumpAI.targetOffset, attacker.lane,
    'an opponent holds its current line during the brief post-impact knockback window');
  assert.equal(attacker.bumpJumpAI.phase, 'RECOVER',
    'post-impact recovery does not immediately counter-steer toward the road center');

  const countBeforeSecondMile = first.getActive().length;
  const milePlayer = {
    distance: CONFIG.GAME.GAME_UNITS_PER_MILE, lateral: 0,
    lateralVelocity: 0, steer: 0, speed: 76
  };
  first.update(1 / 60, milePlayer);
  const secondMileBatch = first.getActive().slice(countBeforeSecondMile);
  assert.equal(secondMileBatch.length, 3, 'second mile adds exactly three opponents');
  assert.equal(secondMileBatch.filter(car => car.vehicleType === 'semi').length, 1, 'second-mile batch contains exactly one semi');
  assert.ok(secondMileBatch.filter(car => car.vehicleType !== 'box-truck' && car.vehicleType !== 'semi')
    .every(car => car.z < milePlayer.distance),
    'ordinary second-mile cars also spawn behind the player');
  const countBeforeThirdMile = first.getActive().length;
  milePlayer.distance = CONFIG.GAME.GAME_UNITS_PER_MILE * 2;
  first.update(1 / 60, milePlayer);
  const thirdMileBatch = first.getActive().slice(countBeforeThirdMile);
  assert.equal(thirdMileBatch.length, 4, 'later-mile batches never exceed four opponents');
  assert.equal(thirdMileBatch.filter(car => car.vehicleType === 'semi').length, 1,
    'third-mile batch contains exactly one semi');
  assert.equal(first.targetSpeedFor(thirdMileBatch[3], milePlayer.distance, milePlayer.speed),
    CONFIG.CAR.MAX_SPEED * 0.70, 'semi travels at exactly 70% of player top speed');
  const countBeforeFourthMile = first.getActive().length;
  milePlayer.distance = CONFIG.GAME.GAME_UNITS_PER_MILE * 3;
  first.update(1 / 60, milePlayer);
  const fourthMileBatch = first.getActive().slice(countBeforeFourthMile);
  assert.equal(fourthMileBatch.length, 4, 'subsequent mile batches remain capped at four opponents');
  assert.equal(fourthMileBatch.filter(car => car.vehicleType === 'semi').length, 1,
    'each later mile contains exactly one semi');
  assert.ok(first.getActive().includes(opening[0]), 'existing opponents persist between mile batches');
}

function checkBumpJumpOffscreenCleanup() {
  const removedModels = [];
  const scene = { add() {}, remove(model) { removedModels.push(model); } };
  const field = new BumpJumpEnemies([], scene);
  const spawned = field.reset({ seed: 0x10F5C4E, distance: 0, speed: 55 });
  const target = spawned[0];
  assert.ok(target, 'an opponent exists for the off-screen lifecycle test');

  // Before the player leaves the opponent's spawn mile, off-screen time does not count.
  field.updateOffscreenLifecycle(25, 0, () => false);
  assert.equal(target.bumpJumpAI.offscreenSeconds, 0,
    'the 10-second timer begins only after the player leaves the spawn mile');

  const nextMile = CONFIG.GAME.GAME_UNITS_PER_MILE;
  field.updateOffscreenLifecycle(9.5, nextMile, () => false);
  approx(target.bumpJumpAI.offscreenSeconds, 9.5);
  field.updateOffscreenLifecycle(1 / 60, nextMile, () => true);
  assert.equal(target.bumpJumpAI.offscreenSeconds, 0,
    'being visible again resets the off-screen timer');

  field.updateOffscreenLifecycle(9.5, nextMile, () => false);
  field.updateOffscreenLifecycle(0.49, nextMile, () => false);
  assert.ok(field.getActive().includes(target),
    'an opponent remains active until it has spent a full ten seconds off-screen');
  field.updateOffscreenLifecycle(0.02, nextMile, () => false);
  assert.ok(!field.getActive().includes(target),
    'an opponent is removed after ten continuous off-screen seconds');
  assert.equal(target.bumpJumpActive, false);
  assert.equal(target.bumpJumpRemoved, true);
  assert.equal(target.model.visible, false);
  assert.ok(!field.pool.includes(target),
    'a removed opponent no longer occupies the Bump & Jump pool');
  assert.equal(removedModels.filter(model => model === target.model).length, 1,
    'the removed opponent model is detached from the scene exactly once');
}

function checkBumpJumpCoreJump() {
  const config = CONFIG.BUMP_JUMP.JUMP;
  const controller = new BumpJumpController();
  const speed = config.MIN_SPEED + 8;
  const step = 1 / 60;
  const radians = degrees => degrees * Math.PI / 180;
  const displayGate = speedToDisplayMph(config.MIN_SPEED, CONFIG.GAME.GAME_UNITS_PER_MILE);
  assert.equal(displayGate, 31,
    'the 25 m/s jump gate is approximately 31 displayed mph');
  assert.equal(controller.canJump(config.MIN_SPEED - 0.01), false);
  assert.equal(controller.canJump(config.MIN_SPEED), true);
  approx(config.DURATION_SECONDS, 2);
  approx(config.RISE_SECONDS, 1);
  approx(config.FALL_SECONDS, 1);
  approx(config.MAX_HEIGHT, 30 * 0.3048);

  const rejected = controller.update(step, config.MIN_SPEED - 1, true);
  assert.equal(rejected.launched, false,
    'holding jump below the speed gate cannot launch');
  const heldPastGate = controller.update(step, speed, true);
  assert.equal(heldPastGate.launched, false,
    'a held key does not auto-trigger when speed later crosses the gate');
  controller.update(step, speed, false);

  const launch = controller.update(0, speed, true);
  assert.equal(launch.launched, true);
  assert.equal(launch.inAir, true);
  assert.equal(launch.phase, 'rise');
  const takeoffSpeed = launch.preserveSpeed;
  assert.equal(takeoffSpeed, speed);

  let simulatedJumpTime = 0;
  const advanceTo = target => {
    let state = null;
    while (simulatedJumpTime + 1e-8 < target) {
      const dt = Math.min(step, target - simulatedJumpTime);
      state = controller.update(dt, speed - 4, true);
      simulatedJumpTime += dt;
      assert.equal(state.preserveSpeed, takeoffSpeed,
        'forward speed remains locked to takeoff speed throughout the jump');
      assert.equal(state.forcedDrop, false,
        'a fresh jump press during flight cannot cancel the jump');
    }
    approx(simulatedJumpTime, target, 1e-6);
    return state;
  };

  let state = advanceTo(0.5);
  assert.equal(state.phase, 'rise');
  approx(state.height, config.MAX_HEIGHT * Math.SQRT1_2, 1e-6);
  assert.ok(state.pose.bodyPitch < 0,
    'the vehicle nose pitches up during ascent');

  state = advanceTo(1.0);
  assert.equal(state.phase, 'fall',
    'the descent begins immediately at the peak; there is no apex hold');
  approx(state.height, config.MAX_HEIGHT);
  approx(state.heightRatio, 1);
  assert.equal(state.peakReached, true);
  assert.ok(Math.abs(state.pose.bodyPitch) < radians(0.01),
    'the vehicle passes smoothly through level pitch at the peak');

  state = advanceTo(1.5);
  assert.equal(state.phase, 'fall');
  approx(state.height, config.MAX_HEIGHT * Math.SQRT1_2, 1e-6);
  assert.ok(state.pose.bodyPitch > 0,
    'the vehicle nose pitches down during descent');

  state = advanceTo(2.0);
  assert.equal(state.phase, 'arrival');
  assert.equal(state.inAir, true,
    'the landing frame remains active for collision crossing checks');
  assert.equal(controller.airborne, false);
  approx(state.height, 0);
  approx(state.progress, 1);
  approx(state.preserveSpeed, takeoffSpeed);
  approx(state.pose.bodyOffsetY, 0);
  approx(state.pose.bodyScaleY, 1);
  approx(state.pose.wheelScaleY, 1);
  assert.equal(controller.cooldownRemaining, config.COOLDOWN_SECONDS);
  assert.equal(controller.canJump(speed), false);
  assert.ok(config.AIR_STEERING_MULTIPLIER > 0 &&
    config.AIR_STEERING_MULTIPLIER < 1);

  for (let frame = 0; frame < 59; frame++) {
    controller.update(step, speed, false);
    assert.equal(controller.canJump(speed), false,
      'jump remains locked during the cooldown');
  }
  controller.update(step, speed, false);
  assert.equal(controller.canJump(speed), true);
  assert.equal(controller.update(0, speed, true).launched, true,
    'a fresh press can launch after cooldown expires');
}

function checkBumpJumpPresentation() {
  const jumpConfig = CONFIG.BUMP_JUMP.JUMP;
  const cameraConfig = CONFIG.BUMP_JUMP.JUMP_CAMERA;
  const speed = jumpConfig.MIN_SPEED + 10;
  const threeCamera = new THREE.PerspectiveCamera(CONFIG.CAMERA.FOV, 16 / 9, 0.1, 1200);
  const chase = new ChaseCamera(threeCamera);
  let normalPose = chase.update(1 / 60, 40, 0, 0, speed, false, true);
  const camera = new BumpJumpCamera(threeCamera);
  const player = createCar(CONFIG.COLORS.PLAYER, 0);
  player.position.set(0, CONFIG.CAR.ROOT_GROUND_OFFSET, 40);
  player.rotation.set(0, 0, 0);
  const enemies = [];
  const jumpState = (heightRatio, phase = heightRatio < 1 ? 'rise' : 'fall') => ({
    inAir: true,
    height: jumpConfig.MAX_HEIGHT * heightRatio,
    heightRatio,
    phase
  });

  let cameraState = camera.update(1 / 60, jumpState(0), player, enemies, normalPose);
  assert.equal(cameraState.blend, 0);
  assert.ok(threeCamera.position.distanceTo(normalPose.position) < 1e-8,
    'camera begins from the normal chase view without snapping');

  cameraState = camera.update(1 / 60, jumpState(0.5), player, enemies, normalPose);
  approx(cameraState.blend, 0.5);
  assert.ok(threeCamera.position.distanceTo(normalPose.position) > 0.1,
    'camera eases toward the jump view during ascent');

  player.position.y = CONFIG.CAR.ROOT_GROUND_OFFSET + jumpConfig.MAX_HEIGHT;
  animateCar(player, speed, 0, 1 / 60, {
    bodyOffsetY: 0, bodyScaleX: 1, bodyScaleY: 1.075,
    bodyPitch: 0, bodyRoll: 0, wheelScaleY: 1,
    wheelSpinMultiplier: 0.22, height: jumpConfig.MAX_HEIGHT, heightRatio: 1
  });
  normalPose = chase.update(1 / 60, 40, 0, 0, speed, false, true);
  cameraState = camera.update(1 / 60, jumpState(1), player, enemies, normalPose);
  assert.equal(cameraState.blend, 1);
  assert.ok(threeCamera.position.distanceTo(normalPose.position) > 1,
    'camera reaches the established peak-jump framing at maximum height');
  assert.ok(threeCamera.fov > normalPose.fov);
  const cameraDirection = new THREE.Vector3(0, 0, -1).applyQuaternion(threeCamera.quaternion);
  const cameraUp = new THREE.Vector3(0, 1, 0).applyQuaternion(threeCamera.quaternion);
  const horizonUp = new THREE.Vector3(0, 1, 0)
    .addScaledVector(cameraDirection, -cameraDirection.y).normalize();
  assert.ok(cameraUp.dot(horizonUp) > 0.99999,
    'jump camera keeps its up axis aligned with the world horizon and never rolls');

  normalPose = chase.update(1 / 60, 40, 0, 0, speed, false, true);
  cameraState = camera.update(1 / 60, jumpState(0.5, 'fall'), player, enemies, normalPose);
  approx(cameraState.blend, 0.5);
  normalPose = chase.update(1 / 60, 40, 0, 0, speed, false, true);
  cameraState = camera.update(1 / 60, jumpState(0, 'arrival'), player, enemies, normalPose);
  assert.equal(cameraState.blend, 0);
  assert.ok(threeCamera.position.distanceTo(normalPose.position) < 1e-8,
    'camera returns smoothly to the normal chase view as the vehicle lands');

  normalPose = chase.update(1 / 60, 40, 0, 0, speed, false, true);
  cameraState = camera.update(1 / 60, { inAir: false, cameraPhase: 'none' },
    player, enemies, normalPose);
  assert.ok(cameraState.recovering,
    'camera has a smooth recovery path if a jump is interrupted');
  let recoveryCompleted = false;
  for (let i = 0; i < 30 && !recoveryCompleted; i++) {
    normalPose = chase.update(1 / 60, 40, 0, 0, speed, false, true);
    cameraState = camera.update(1 / 60, { inAir: false, cameraPhase: 'none' },
      player, enemies, normalPose);
    recoveryCompleted = cameraState.complete === true;
  }
  assert.equal(recoveryCompleted, true);
  assert.ok(threeCamera.position.distanceTo(normalPose.position) < 1e-6,
    'camera returns exactly to the ordinary chase-camera pose');

  normalPose = chase.update(1 / 60, 40, 0, 0, speed, false, true);
  camera.update(1 / 60, jumpState(1), player, enemies, normalPose);
  camera.interrupt();
  assert.equal(camera.recovering, true,
    'an early crash begins recovery from the current camera state');

  const car = createCar(CONFIG.COLORS.PLAYER, 0);
  const shadow = car.userData.shadow;
  const target = car.userData.jumpTarget;
  const baseShadowY = car.userData.shadowBaseY;
  animateCar(car, speed, 0, 1 / 60, {
    bodyOffsetY: 0, bodyScaleX: 1, bodyScaleY: 1.075,
    bodyPitch: 0, bodyRoll: 0, wheelScaleY: 1,
    wheelSpinMultiplier: 0.22, height: jumpConfig.MAX_HEIGHT,
    heightRatio: 1
  });
  assert.equal(shadow.visible, false);
  assert.equal(target.visible, true);
  approx(target.position.y, baseShadowY - jumpConfig.MAX_HEIGHT + 0.06);
  assert.ok(target.scale.x > 1);
  assert.ok(target.children.length >= 8);

  // Every selectable player model must carry its wheels with the sprung
  // chassis during jump pitch, without inheriting the shell's visual stretch.
  for (const vehicleId of ['default', 'iroc', 'f40', 'mustang', 'bronco2']) {
    const model = createVehicleModel(vehicleId);
    const jumpPose = {
      bodyOffsetY: 0, bodyScaleX: 1, bodyScaleY: 1.075,
      bodyPitch: -0.14, bodyRoll: 0.035, wheelScaleY: 1,
      wheelSpinMultiplier: 0.22, height: jumpConfig.MAX_HEIGHT * 0.8,
      heightRatio: 0.8
    };
    const restY = model.userData.wheels.map(pivot => pivot.position.y);
    animateCar(model, speed, 0, 1 / 60, jumpPose);
    model.updateMatrixWorld(true);
    const chassis = model.userData.jumpChassis;
    assert.ok(chassis, vehicleId + ': jump creates a shared sprung chassis');
    assert.equal(model.userData.body.parent, chassis,
      vehicleId + ': body shell is attached to the sprung chassis');
    for (let index = 0; index < model.userData.wheels.length; index++) {
      const pivot = model.userData.wheels[index];
      assert.equal(pivot.parent, chassis,
        vehicleId + ': wheel pivot is attached to the sprung chassis');
      const wheelWorldQuaternion = pivot.getWorldQuaternion(new THREE.Quaternion());
      const chassisWorldQuaternion = chassis.getWorldQuaternion(new THREE.Quaternion());
      assert.ok(wheelWorldQuaternion.angleTo(chassisWorldQuaternion) < 1e-6,
        vehicleId + ': wheel orientation follows chassis pitch and roll');
      const wheelWorldScale = pivot.getWorldScale(new THREE.Vector3());
      approx(wheelWorldScale.y, 1, 1e-6);
      assert.ok(pivot.position.y < restY[index],
        vehicleId + ': wheel shows slight suspension droop during ascent');
    }
    assert.equal(model.userData.body.rotation.x, 0,
      vehicleId + ': body shell does not receive a second independent pitch');
    const shellWorldScale = model.userData.body.getWorldScale(new THREE.Vector3());
    assert.ok(shellWorldScale.y > 1,
      vehicleId + ': body stretch remains independent of wheel scale');

    animateCar(model, speed, 0, 1 / 60, null);
    model.updateMatrixWorld(true);
    assert.ok(Math.abs(chassis.rotation.x) < Math.abs(jumpPose.bodyPitch),
      vehicleId + ': sprung chassis begins settling after landing');
  }

  const scene = new THREE.Scene();
  const effects = new Effects(scene);
  effects.emitJumpBurst(0, 0.15, 50, 9, 1);
  assert.equal(effects.items.filter(particle => particle.life > 0).length, 9);

  const gameSource = readFileSync('src/game.js', 'utf8');
  assert.match(gameSource, /bumpJumpCamera\??\.interrupt\(\)/, 'Bump & Jump crash camera interruption remains safe before or after lazy initialization');
  assert.match(gameSource, /barrierImpactSerial !== barrierImpactBefore && !jumpMotion\.inAir/);
  assert.match(gameSource, /bottomHeight: jumpMotion\.height/);
  assert.doesNotMatch(gameSource, /setJumpMotionBlur|jumpBlurForeground/,
    'Bump & Jump keeps its camera choreography without the costly blur feature');
  const rendererSource = readFileSync('src/renderer.js', 'utf8');
  assert.doesNotMatch(rendererSource, /WebGLRenderTarget|jumpMotionBlur/,
    'the standard renderer no longer allocates or executes multi-pass jump blur');
}
function checkBumpJumpLandingInteractions() {
  const interactions = new BumpJumpInteractions();
  const makeBody = (id, options = {}) => ({
    id, z: 100, prevZ: 100, lane: 0, prevLane: 0,
    halfLength: 2.2, halfWidth: 1.15,
    vehicleHeight: 1.5, vehicleType: 'sedan',
    bumpJumpActive: true, bumpJumpDestroyed: false,
    model: { visible: true }, ...options
  });
  const player = makeBody('player', { isPlayer: true });
  const enemy = makeBody('enemy');
  const stomp = interactions.update({
    jumpMotion: {
      launched: true, inAir: true, phase: 'fall',
      height: 1.4, peakReached: true
    },
    previousHeight: 1.8, player, enemies: [enemy], hazards: []
  });
  assert.equal(stomp.stomped, 1,
    'descending through an opponent roof registers a landing stomp');
  assert.equal(enemy.bumpJumpDestroyed, true);
  assert.equal(enemy.bumpJumpActive, false);
  assert.equal(enemy.model.visible, false);
  const stompLanding = interactions.update({
    jumpMotion: { launched: false, inAir: false, phase: 'ground', height: 0 },
    previousHeight: 1.4, player, enemies: [], hazards: []
  });
  approx(stompLanding.speedLoss,
    20 * CONFIG.GAME.GAME_UNITS_PER_MILE / (3600 * CONFIG.HUD.SPEED_DISPLAY_SCALE));
  assert.equal(interactions.jumpActive, false);

  interactions.reset();
  interactions.update({
    jumpMotion: { launched: true, inAir: true, phase: 'squash', height: 0 },
    previousHeight: 0, player, enemies: [], hazards: []
  });
  const cleanLanding = interactions.update({
    jumpMotion: { launched: false, inAir: false, phase: 'ground', height: 0 },
    previousHeight: 0, player, enemies: [], hazards: []
  });
  approx(cleanLanding.speedLoss,
    10 * CONFIG.GAME.GAME_UNITS_PER_MILE / (3600 * CONFIG.HUD.SPEED_DISPLAY_SCALE));

  interactions.reset();
  const clearHazard = makeBody('clear-hazard', {
    height: 0.45, vehicleHeight: undefined, bumpJumpActive: true
  });
  interactions.update({
    jumpMotion: { launched: true, inAir: true, phase: 'rise', height: 0.6 },
    previousHeight: 0.3, player, enemies: [], hazards: [clearHazard]
  });
  assert.equal(clearHazard.bumpJumpCleared, true,
    'a low hazard is cleared when the ascending car passes above its top');
  assert.equal(clearHazard.bumpJumpDestroyed, false);

  interactions.reset();
  const landingHazard = makeBody('landing-hazard', {
    height: 0.45, vehicleHeight: undefined, bumpJumpActive: true
  });
  const debrisLanding = interactions.update({
    jumpMotion: { launched: true, inAir: true, phase: 'fall', height: 0.4 },
    previousHeight: 0.7, player, enemies: [], hazards: [landingHazard]
  });
  assert.equal(debrisLanding.debrisLanding, true);
  assert.equal(landingHazard.bumpJumpDestroyed, true);
  const debrisPenalty = interactions.update({
    jumpMotion: { launched: false, inAir: false, phase: 'ground', height: 0 },
    previousHeight: 0.4, player, enemies: [], hazards: []
  });
  approx(debrisPenalty.speedLoss,
    20 * CONFIG.GAME.GAME_UNITS_PER_MILE / (3600 * CONFIG.HUD.SPEED_DISPLAY_SCALE));

  interactions.reset();
  const groundHazard = makeBody('ground-hazard', {
    height: 0.45, vehicleHeight: undefined, bumpJumpActive: true
  });
  const crash = interactions.update({
    jumpMotion: { launched: false, inAir: false, phase: 'ground', height: 0 },
    previousHeight: 0, player, enemies: [], hazards: [groundHazard]
  });
  assert.equal(crash.debrisCrash, true,
    'ground-level debris contact remains fatal outside an active jump');

  interactions.reset();
  const semiOnDebris = makeBody('semi-on-debris', {
    vehicleType: 'semi', vehicleHeight: 3.92, z: 100, prevZ: 100,
    lane: 0, prevLane: 0
  });
  const debrisUnderSemi = makeBody('debris-under-semi', {
    height: 0.45, vehicleHeight: undefined, z: 100, prevZ: 100,
    lane: 0, prevLane: 0
  });
  interactions.update({
    jumpMotion: { launched: false, inAir: false, phase: 'ground', height: 0 },
    previousHeight: 0, player, enemies: [semiOnDebris], hazards: [debrisUnderSemi]
  });
  assert.equal(semiOnDebris.bumpJumpActive, false,
    'debris is lethal to semi opponents as well as ordinary NPCs');

  interactions.reset();
  const semi = makeBody('semi', { vehicleType: 'semi', vehicleHeight: 3.92 });
  const semiPass = interactions.update({
    jumpMotion: {
      launched: true, inAir: true, phase: 'fall',
      height: 3.8, peakReached: true
    },
    previousHeight: 4.1, player, enemies: [semi], hazards: []
  });
  assert.equal(semiPass.stomped, 0);
  assert.equal(semi.bumpJumpActive, true,
    'semis remain immune to jump stomps');
  const semiLanding = interactions.update({
    jumpMotion: { launched: false, inAir: false, phase: 'ground', height: 0 },
    previousHeight: 3.8, player, enemies: [semi], hazards: []
  });
  assert.equal(semiLanding.speedLoss, 0,
    'landing on a semi does not receive the clear-road landing penalty');
  const integration = readFileSync('src/game.js', 'utf8');
  assert.match(integration, /new BumpJumpInteractions\(\)/);
  assert.match(integration, /bumpJumpInteractions\.update\(/);
  assert.match(integration, /jumpInteractions\.debrisCrash/);
}
function checkBumpJumpDifficultyCurve() {
  const maxDistance = CONFIG.CAR.MAX_SPEED * 180;
  assert.equal(BUMP_JUMP_DIFFICULTY_MAX_DISTANCE, maxDistance,
    'difficulty cap is exactly three minutes at the configured player top speed');
  for (let stage = 1; stage <= 5; stage++) {
    const distance = maxDistance * ((stage - 1) / 5 + 0.001);
    const profile = getBumpJumpDifficulty(distance);
    assert.equal(profile.stage, stage, 'distance maps to the expected difficulty stage');
  }
  const boundary = getBumpJumpDifficulty(maxDistance * 0.2);
  assert.equal(boundary.stage, 2, 'each 20 percent boundary advances to the next stage');
  const stageFiveProgress = getBumpJumpDifficulty(maxDistance * 0.85);
  assert.equal(stageFiveProgress.stage, 5);
  assert.ok(stageFiveProgress.distanceToNext > 0,
    'stage five still shows remaining distance until the 100 percent cap');
  const capped = getBumpJumpDifficulty(maxDistance * 1.5);
  assert.equal(capped.stage, 5, 'difficulty remains at stage five beyond the cap');
  assert.equal(capped.capped, true);
  assert.equal(capped.distanceToNext, 0);

  const makePool = () => TRAFFIC_FLEET.map((spec, index) => ({
    id: 'difficulty-enemy-' + index, vehicleType: spec.id,
    halfLength: spec.length / 2, halfWidth: spec.width / 2,
    model: { visible: false }, physics: new Physics()
  }));
  const scene = { add() {}, remove() {} };
  const stageOne = new BumpJumpEnemies(makePool(), scene);
  assert.equal(stageOne.reset({ seed: 101, distance: 0, speed: 55 }).length, 2,
    'stage one preserves the existing opening count');
  assert.equal(stageOne.nextSpawnDistance, CONFIG.GAME.GAME_UNITS_PER_MILE,
    'stage one preserves one-mile spawn spacing');

  const stageTwoDistance = maxDistance * 0.31;
  const stageTwo = new BumpJumpEnemies(makePool(), scene);
  const stageTwoBatch = stageTwo.reset({ seed: 102, distance: stageTwoDistance, speed: 55 });
  assert.equal(stageTwoBatch.length, 4,
    'stage two retains the four-opponent maximum');
  assert.equal(stageTwoBatch.filter(car => car.vehicleType === 'semi').length, 1,
    'stage two retains exactly one semi per mile');
  assert.equal(stageTwo.nextSpawnDistance,
    stageTwoDistance + CONFIG.GAME.GAME_UNITS_PER_MILE,
    'every spawn batch remains one full mile apart');
  assert.ok(stageTwoBatch.every(car =>
    car.bumpJumpAI.aggressionScale === getBumpJumpDifficulty(stageTwoDistance).aggressionMultiplier),
  'stage aggression multiplier is attached to every spawned opponent');

  const stageFiveDistance = maxDistance * 0.85;
  const stageFive = new BumpJumpEnemies(makePool(), scene);
  const stageFiveBatch = stageFive.reset({ seed: 103, distance: stageFiveDistance, speed: 55 });
  assert.equal(stageFiveBatch.length, 4,
    'stage five never exceeds four opponents in a mile');
  assert.equal(stageFiveBatch.filter(car => car.vehicleType === 'semi').length, 1,
    'stage five retains one semi per mile');
  assert.equal(stageFive.nextSpawnDistance,
    stageFiveDistance + CONFIG.GAME.GAME_UNITS_PER_MILE,
    'stage five keeps one spawn batch per mile');

  const integration = readFileSync('src/game.js', 'utf8');
  assert.match(integration, /getBumpJumpDifficulty\(this\.distance\)/);
  assert.match(integration, /bumpJumpDebris\.update\(dt, this\.distance, enemies, bumpJumpDifficulty\)/);
  assert.match(integration, /bump-jump-difficulty/);
  const html = readFileSync('index.html', 'utf8');
  assert.match(html, /id="bump-jump-difficulty"/);
  const css = readFileSync('src/style.css', 'utf8');
  assert.match(css, /#game\.bump-jump-mode \.bump-jump-difficulty/);
}
function checkBumpJumpLevelConfiguration() {
  const levels = CONFIG.BUMP_JUMP.LEVELS;
  assert.equal(levels.length, 5, 'five existing difficulty stages remain configured');
  assert.equal(CONFIG.BUMP_JUMP.DIFFICULTY_MAX_SECONDS, 180,
    'difficulty progression retains its existing three-minute distance cap');
  assert.equal(levels[0].startProgress, 0);
  assert.equal(levels[levels.length - 1].endProgress, 1);
  for (let i = 0; i < levels.length; i++) {
    const level = levels[i];
    assert.equal(level.id, 'stage-' + (i + 1));
    assert.ok(level.endProgress > level.startProgress,
      'each configured level has a positive progress interval');
    if (i > 0) assert.equal(level.startProgress, levels[i - 1].endProgress,
      'configured level intervals are contiguous');
    assert.equal(level.spawnIntervalMiles, 1,
      'each level retains one opponent batch per mile');
    assert.equal(level.enemyCountMultiplier, 1,
      'level progression does not change the agreed opponent count');
    assert.equal(level.debrisDropsPerSemi, 1,
      'each semi retains one debris drop');
  }
  assert.deepEqual(levels.map(level => level.aggressionMultiplier),
    [1, 1.08, 1.16, 1.24, 1.32],
    'the existing aggression progression is preserved in level data');
  assert.equal(getBumpJumpDifficulty(BUMP_JUMP_DIFFICULTY_MAX_DISTANCE * 0.2).id,
    'stage-2', 'the configured next level starts exactly at its boundary');

  const scene = { add() {}, remove() {} };
  const spawnField = new BumpJumpEnemies([], scene);
  spawnField.reset({ seed: 0x10203, distance: 0, speed: CONFIG.CAR.MAX_SPEED });
  assert.equal(spawnField.getActive().length, 2, 'mile one spawns exactly two opponents');
  spawnField.spawnMileBatch(CONFIG.GAME.GAME_UNITS_PER_MILE, 1, CONFIG.CAR.MAX_SPEED,
    getBumpJumpDifficulty(CONFIG.GAME.GAME_UNITS_PER_MILE));
  const secondMile = spawnField.getActive().slice(2);
  assert.equal(secondMile.length, 3, 'mile two spawns exactly three opponents');
  assert.equal(secondMile.filter(car => car.vehicleType === 'semi').length, 1,
    'mile two includes exactly one semi');
  spawnField.spawnMileBatch(CONFIG.GAME.GAME_UNITS_PER_MILE * 2, 2, CONFIG.CAR.MAX_SPEED,
    getBumpJumpDifficulty(CONFIG.GAME.GAME_UNITS_PER_MILE * 2));
  const thirdMile = spawnField.getActive().slice(5);
  assert.equal(thirdMile.length, 4, 'mile three and later spawn exactly four opponents');
  assert.equal(thirdMile.filter(car => car.vehicleType === 'semi').length, 1,
    'mile three includes exactly one semi');
  spawnField.reset();
}

function checkBumpJumpVehicleResourceLifecycle() {
  const ordinaryA = createTrafficVehicle(0, 0x22d7d0);
  const ordinaryB = createTrafficVehicle(0, 0xffd447);
  const owned = ordinaryA.userData.bumpJumpOwnedResources;
  assert.ok(owned.geometries.length >= 5,
    'ordinary Bump & Jump vehicle tracks its per-instance jump-target geometries');
  assert.ok(owned.materials.length >= 4,
    'ordinary Bump & Jump vehicle tracks its per-instance shadow and target materials');

  const ownedGeometryCount = owned.geometries.length;
  const ownedMaterialCount = owned.materials.length;
  let ownedGeometryDisposals = 0;
  let ownedMaterialDisposals = 0;
  for (const geometry of owned.geometries) geometry.addEventListener('dispose', () => ownedGeometryDisposals++);
  for (const material of owned.materials) material.addEventListener('dispose', () => ownedMaterialDisposals++);
  let sharedGeometryDisposals = 0;
  let sharedMaterialDisposals = 0;
  let sharedGeometry = null;
  let sharedMaterial = null;
  ordinaryA.traverse(child => {
    if (!child.isMesh) return;
    if (!sharedGeometry && child.geometry && !owned.geometries.includes(child.geometry)) {
      sharedGeometry = child.geometry;
    }
    if (!sharedMaterial && child.material && !owned.materials.includes(child.material)) {
      sharedMaterial = child.material;
    }
  });
  assert.ok(sharedGeometry && sharedMaterial,
    'test locates geometry and material shared by vehicle instances');
  sharedGeometry.addEventListener('dispose', () => sharedGeometryDisposals++);
  sharedMaterial.addEventListener('dispose', () => sharedMaterialDisposals++);
  assert.equal(disposeTrafficVehicleInstance(ordinaryA), true);
  assert.equal(disposeTrafficVehicleInstance(ordinaryA), false,
    'disposing the same vehicle twice is harmless');
  assert.equal(ownedGeometryDisposals, ownedGeometryCount);
  assert.equal(ownedMaterialDisposals, ownedMaterialCount);
  assert.equal(sharedGeometryDisposals, 0, 'shared geometry is never disposed with one vehicle');
  assert.equal(sharedMaterialDisposals, 0, 'shared material is never disposed with one vehicle');
  disposeTrafficVehicleInstance(ordinaryB);

  const truckA = createTrafficVehicle(3, 0x22d7d0);
  const truckB = createTrafficVehicle(3, 0xffd447);
  const archesA = [];
  const archesB = [];
  truckA.traverse(child => { if (child.userData?.isTrafficWheelArch) archesA.push(child); });
  truckB.traverse(child => { if (child.userData?.isTrafficWheelArch) archesB.push(child); });
  assert.ok(archesA.length > 0 && archesB.length > 0,
    'heavy vehicles expose their wheel-arch meshes');
  assert.equal(archesA[0].geometry, archesB[0].geometry,
    'heavy vehicle wheel-arch geometry is shared instead of allocated per spawn');
  assert.equal(truckA.userData.shadow.material, truckB.userData.shadow.material,
    'heavy vehicle shadow material is shared instead of allocated per spawn');
  disposeTrafficVehicleInstance(truckA);
  disposeTrafficVehicleInstance(truckB);
}

function checkBumpJumpEndlessSpawnSoak() {
  const scene = {
    children: new Set(),
    add(model) { this.children.add(model); },
    remove(model) { this.children.delete(model); }
  };
  const field = new BumpJumpEnemies([], scene);
  const mile = CONFIG.GAME.GAME_UNITS_PER_MILE;
  const speed = CONFIG.CAR.MAX_SPEED;
  field.reset({ seed: 0x51A6E, distance: 0, speed });
  assert.equal(field.getActive().length, 2,
    'soak test starts with the agreed two-opponent first mile');

  let maxActive = field.getActive().length;
  const dt = 1 / 60;
  const steps = Math.round(CONFIG.BUMP_JUMP.DIFFICULTY_MAX_SECONDS / dt);
  for (let step = 1; step <= steps; step++) {
    const distance = step * speed * dt;
    field.update(dt, {
      distance, lateral: 0, lateralVelocity: 0, steer: 0,
      speed, acceleration: 0
    }, []);
    field.updateOffscreenLifecycle(dt, distance, () => false);
    maxActive = Math.max(maxActive, field.getActive().length);
    assert.equal(field.active.length, field.pool.length,
      'cleaned and destroyed opponents leave both lifecycle collections');
    assert.equal(scene.children.size, field.pool.length,
      'scene model count stays synchronized with the active opponent pool');
  }
  assert.ok(maxActive <= 12,
    'three-minute endless spawn soak keeps the live opponent population bounded');
  assert.ok(field.pool.length <= 4,
    'at the end of the soak only the current mile batch remains');
  console.log('Bump & Jump 3-minute spawn soak: peak active opponents=' +
    maxActive + ', ending opponents=' + field.pool.length + '.');
  field.reset();
  assert.equal(field.pool.length, 2,
    'reset releases the old pool and creates only the new opening pair');
  assert.equal(field.active.length, 2);
  assert.equal(scene.children.size, 2,
    'reset leaves only the two new opening opponent models in the scene');
}

function checkBumpJumpSemiDebrisField() {
  const scene = {
    children: new Set(),
    add(model) { this.children.add(model); },
    remove(model) { this.children.delete(model); }
  };
  const field = new SemiDebrisField(scene);
  const semi = {
    id: 'semi-stage7', vehicleType: 'semi', bumpJumpActive: true,
    z: 300, lane: -2.5
  };
  field.update(1 / 60, 100, [semi]);
  assert.equal(field.warnings.length, 1,
    'a semi within the trigger gap starts one visible debris warning');
  assert.equal(field.hazards.length, 0,
    'debris is not active during the warning');
  assert.equal(field.warnings[0].model.visible, true);
  assert.equal(field.warnings[0].z, 100 + CONFIG.BUMP_JUMP.DEBRIS.TARGET_AHEAD);
  field.update(CONFIG.BUMP_JUMP.DEBRIS.WARNING_SECONDS - 0.02, 100, [semi]);
  assert.equal(field.hazards.length, 0,
    'the warning remains visible until its full duration expires');
  field.update(0.03, 100, [semi]);
  assert.equal(field.warnings.length, 0);
  assert.equal(field.hazards.length, 1,
    'the warning converts into a live road debris hazard');
  const hazard = field.hazards[0];
  assert.equal(hazard.bumpJumpActive, true);
  assert.equal(hazard.model.visible, true);
  assert.equal(hazard.lane, semi.lane);
  assert.equal(hazard.height, CONFIG.BUMP_JUMP.DEBRIS.HEIGHT);
  field.update(1 / 60, 100, [semi]);
  assert.equal(field.warnings.length, 0,
    'each semi can drop only once during its encounter');
  assert.equal(field.hazards.length, 1);
  field.update(1 / 60, hazard.z + CONFIG.BUMP_JUMP.DEBRIS.CLEANUP_BEHIND + 1, [semi]);
  assert.equal(field.hazards.length, 0,
    'debris is removed after the player has passed it');
  const repeatedField = new SemiDebrisField(scene);
  const repeatedSemi = {
    id: 'semi-stage8', vehicleType: 'semi', bumpJumpActive: true,
    z: 1000, lane: 2.5
  };
  const stageThree = getBumpJumpDifficulty(BUMP_JUMP_DIFFICULTY_MAX_DISTANCE * 0.41);
  let playerDistance = 800;
  repeatedField.update(0.01, playerDistance, [repeatedSemi], stageThree);
  for (let step = 0; step < 3; step++) {
    playerDistance += 76;
    repeatedSemi.z += 60.8;
    repeatedField.update(1, playerDistance, [repeatedSemi], stageThree);
  }
  assert.equal(repeatedField.nextId, 3,
    'one warning and one hazard are created, with no second debris drop');
  repeatedField.reset();

  field.reset();
  assert.equal(field.warnings.length, 0);
  assert.equal(field.hazards.length, 0);
  assert.equal(scene.children.size, 0,
    'reset removes all warning and debris models from the scene');

  const integration = readFileSync('src/game.js', 'utf8');
  assert.match(integration, /new SemiDebrisField\(this\.scene\)/);
  assert.match(integration, /bumpJumpDebris\.update\(dt, this\.distance, enemies, bumpJumpDifficulty\)/);
  assert.match(integration, /this\.bumpJumpDebris\.reset\(\)/);
}
function checkDriverBubbleRules() {
  const store = new Map();
  const storage = { getItem:key=>store.has(key)?store.get(key):null, setItem:(key,value)=>store.set(key,value) };
  const bubble = new DriverBubbleController(null,{storage,random:()=>0.5});
  const requested=[];
  bubble.request=(scenario,now)=>{requested.push([scenario,now]);return true;};
  const bumpCars=Array.from({length:10},(_,i)=>({id:'bump-'+i}));
  for(const car of bumpCars) bubble.recordNpcBump(car,100);
  bubble.recordNpcBump(bumpCars[0],101);
  assert.equal(bubble.bumpNpcCount,10,'only each NPC first bump advances BUMP count');
  assert.equal(requested.filter(([s])=>s==='BUMP').length,4,'BUMP triggers on 1st, 4th, 7th and 10th NPC');

  requested.length=0;
  for(let i=0;i<12;i++) bubble.recordNpcDestruction({bumpJumpDestroyed:true},200+i);
  bubble.recordNpcDestruction({bumpJumpDestroyed:false},300);
  assert.equal(bubble.destroyedNpcCount,12,'only actual NPC destruction advances DESTROY count');
  assert.equal(requested.filter(([s])=>s==='DESTROY').length,4,'DESTROY triggers every third qualifying destruction');
  assert.equal(bubble.checkMileMarkers(9.2*CONFIG.GAME.GAME_UNITS_PER_MILE,CONFIG.GAME.GAME_UNITS_PER_MILE,500),3);
  assert.equal(requested.filter(([s])=>s==='MILE').length,3,'MILE triggers at 3, 6 and 9 only');
  assert.equal(bubble.nextMile,12);

  for(const [scenario,lines] of Object.entries(DRIVER_BUBBLE_LINES)){
    assert.equal(lines.length,10,scenario+' has exactly ten editable lines');
    const bag=Array.from({length:10},()=>bubble.takeLine(scenario));
    assert.equal(new Set(bag).size,10,scenario+' bag has no repeats before exhaustion');
    assert.notEqual(bubble.takeLine(scenario),bag[9],scenario+' new bag avoids previous final line');
    const saved=JSON.parse(storage.getItem('neon-run-bump-jump-driver-bubble-'+scenario));
    assert.equal(saved.remaining.length,9,scenario+' remaining bag persists');
  }

  const priority=new DriverBubbleController(null,{storage,random:()=>0.5});
  priority.request('BUMP',0);
  priority.request('DESTROY',100);
  assert.equal(priority.current.exitAt,100,'DESTROY interrupts BUMP immediately');
  priority.advance(250);
  assert.equal(priority.current.scenario,'DESTROY','DESTROY begins after interrupted exit');
  const delayedPriority = new DriverBubbleController(null,{storage,random:()=>0.5});
  delayedPriority.request('BUMP',0);
  delayedPriority.request('DESTROY',100);
  delayedPriority.advance(1000);
  assert.equal(delayedPriority.current.startAt,1000,
    'an interrupted bubble starts when its exit has actually completed, even after a delayed frame');
  priority.request('MILE',300);
  priority.advance(450);
  assert.equal(priority.current.scenario,'MILE','MILE interrupts DESTROY');
  priority.advance(3850);
  assert.equal(priority.current,null,'bubble includes 250ms entrance, 3s hold and 150ms exit');

  const waiting=new DriverBubbleController(null,{storage,random:()=>0.5});
  waiting.request('MILE',0);
  assert.equal(waiting.request('DESTROY',3000),true,'DESTROY can wait behind a nearly completed MILE');
  waiting.advance(5399);
  assert.equal(waiting.current,null,'MILE finishes before the post-bubble gap expires');
  assert.ok(waiting.pendingDestroy,'DESTROY remains pending during the post-MILE gap');
  waiting.advance(5400);
  assert.equal(waiting.current.scenario,'DESTROY','delayed DESTROY starts before deadline');
  const tooLate=new DriverBubbleController(null,{storage,random:()=>0.5});
  tooLate.request('MILE',0);
  assert.equal(tooLate.request('DESTROY',0),false,'DESTROY drops if required wait exceeds three seconds');

  const cooldown=new DriverBubbleController(null,{storage,random:()=>0.5});
  cooldown.request('BUMP',0);
  cooldown.advance(3400);
  assert.equal(cooldown.request('BUMP',13399),false,'BUMP cooldown is ten seconds after its end');
  assert.equal(cooldown.request('BUMP',13400),true,'BUMP reopens after cooldown and global gap');
  assert.deepEqual(DRIVER_BUBBLE_TIMING,{entranceMs:250,holdMs:3000,exitMs:150,gapMs:2000,bumpCooldownMs:10000,destroyWaitMs:3000});
}

function checkBumpJumpCollisionResponses() {
  const system = new BumpJumpCollisionSystem();
  const airbornePlayer = {
    id: 'airborne-player', z: 20, prevZ: 20, lane: 0, prevLane: 0,
    bottomHeight: 3.0, vehicleHeight: CONFIG.BUMP_JUMP.COLLISIONS.PLAYER_HEIGHT,
    halfLength: 2.2, halfWidth: 1.15
  };
  const roadEnemy = {
    id: 'road-enemy', z: 20, prevZ: 20, lane: 0, prevLane: 0,
    bottomHeight: 0, vehicleHeight: 1.42, halfLength: 2.2, halfWidth: 1.15
  };
  assert.equal(system.contactAt(airbornePlayer, roadEnemy), null,
    'an airborne player clears a road vehicle without physical contact');
  airbornePlayer.bottomHeight = 0.4;
  assert.ok(system.contactAt(airbornePlayer, roadEnemy),
    'low-altitude contact remains possible while the vehicle envelopes overlap');
  const impactSpeedScale = 0.55 + 0.45 * (60 / CONFIG.CAR.MAX_SPEED);
  const expectedSideImpulse = CONFIG.BUMP_JUMP.COLLISIONS.SIDE_IMPULSE * impactSpeedScale;
  const expectedRebound = CONFIG.BUMP_JUMP.COLLISIONS.OPPOSITE_REBOUND * impactSpeedScale;
  const make = (id, z, lane, type = 'sedan', options = {}) => {
    const physics = new Physics();
    physics.lateral = lane;
    physics.speed = options.speed ?? 60;
    return {
      id, z, prevZ: options.prevZ ?? z, lane, prevLane: options.prevLane ?? lane, vehicleType: type,
      halfLength: type === 'semi' ? 11 : type === 'box-truck' ? 3.73 : 2.2,
      halfWidth: type === 'box-truck' ? 1.37 : type === 'semi' ? 1.56 : 1.15,
      bumpJumpActive: true, speed: physics.speed, physics,
      isPlayer: !!options.isPlayer,
      bumpJumpAI: type === 'semi' ? null : {
        attackCommitted: !!options.attackCommitted,
        attackCooldownRemaining: 0,
        phase: 'PURSUE',
        targetOffset: lane,
        preferredPushDirection: options.preferredPushDirection ?? 1,
        planRemaining: 0,
        sideCommitRemaining: 0
      }
    };
  };

  const player = make('player', 100, 0, 'player', { isPlayer: true });
  const front = make('front', 102, 0);
  const unrelatedFront = make('unrelated-front', 260, 4, 'sedan', { speed: 55 });
  system.update(1 / 60, player, [front, unrelatedFront]);
  assert.equal(player.physics.speed, 60 - CONFIG.BUMP_JUMP.COLLISIONS.FRONT_SPEED_LOSS,
    'player rear-ending an opponent is penalized instead of pushing the opponent forward');
  assert.equal(front.physics.speed, 60,
    'front opponent keeps its speed after the player rear impact');
  assert.equal(front.physics.lateralVelocity, 0,
    'rear impact does not add a sideways impulse to the struck opponent');
  assert.equal(front.physics.spin, 0,
    'rear impact does not add lateral spin to the struck opponent');
  assert.equal(unrelatedFront.physics.speed, 55,
    'unrelated opponents receive no speed impulse from another pair collision');
  assert.ok(front.z - player.z >= front.halfLength + player.halfLength,
    'rear-end body overlap is corrected once at impact');
  assert.equal(front.bumpJumpAI.attackCooldownRemaining,
    CONFIG.BUMP_JUMP.COLLISIONS.ATTACK_RECOVERY_SECONDS,
    'rear-end contact retains the existing shorter AI recovery time');

  system.reset();
  const minimumPlayerSpeed = CONFIG.CAR.MAX_SPEED *
    CONFIG.BUMP_JUMP.ENEMIES.PURSUIT_MIN_SPEED_FRACTION;
  const slowPlayer = make('slow-player', 100, 0, 'player', {
    isPlayer: true, speed: minimumPlayerSpeed + 5
  });
  const slowPlayerTarget = make('slow-player-target', 102, 0);
  system.update(1 / 60, slowPlayer, [slowPlayerTarget]);
  assert.equal(slowPlayer.physics.speed, minimumPlayerSpeed,
    'a Bump & Jump player rear-ending an opponent cannot fall below the NPC pursuit minimum');

  system.reset();
  const struckPlayer = make('struck-player', 105, 0, 'player', { isPlayer: true });
  const rear = make('rear', 103, 0);
  system.update(1 / 60, struckPlayer, [rear]);
  assert.equal(struckPlayer.physics.speed, 60 + CONFIG.BUMP_JUMP.COLLISIONS.REAR_SPEED_BOOST,
    'player struck from behind receives a one-time speed boost');
  assert.equal(rear.physics.speed, 60,
    'rear opponent speed is unchanged by the player rear-impact response');
  assert.equal(rear.physics.lateralVelocity, 0,
    'rear impact does not add a sideways impulse to the striking opponent');
  assert.ok(system.playerBumpEvents.includes(rear), 'NPC rear-end contact is assigned to the NPC bump owner');

  system.reset();
  const sideOwnerPlayer = make('side-owner-player', 200, 0, 'player', { isPlayer: true });
  const sideOwnerNpc = make('side-owner-npc', 200, 1.8, 'sedan', { attackCommitted: true });
  system.update(1 / 60, sideOwnerPlayer, [sideOwnerNpc]);
  assert.ok(system.playerBumpEvents.includes(sideOwnerNpc),
    'an NPC attack-committed side impact is identified as the bump owner');

  system.reset();
  const sidePlayer = make('side-player', 100, 0, 'player', { isPlayer: true });
  const sideEnemy = make('side-enemy', 100, 1.8);
  system.update(1 / 60, sidePlayer, [sideEnemy]);
  assert.equal(sideEnemy.physics.impactLateralVelocity, expectedSideImpulse,
    'the struck car receives a speed-scaled lateral knockback impulse');
  assert.equal(sideEnemy.physics.lateralVelocity, 0,
    'impact knockback is separate from steer-driven lateral velocity');
  assert.equal(sidePlayer.z, 100,
    'side impact does not move the striking vehicle forward or backward');
  assert.equal(sideEnemy.z, 100,
    'side impact does not move the struck vehicle forward or backward');
  assert.equal(sidePlayer.physics.speed, 60,
    'side impact does not alter the striking vehicle speed');
  assert.equal(sideEnemy.physics.speed, 60,
    'side impact does not alter the struck vehicle speed');
  assert.equal(sidePlayer.physics.impactLateralVelocity, -expectedRebound,
    'the striking player receives a speed-scaled opposite lateral rebound');
  assert.ok(Math.abs(sidePlayer.physics.spin) > 0,
    'side impact produces a one-time rotational response on the striking car');
  assert.ok(Math.abs(sideEnemy.physics.spin) > 0,
    'side impact produces a one-time rotational response on the struck car');
  assert.ok(Math.abs(sideEnemy.lane - sidePlayer.lane) >=
    sideEnemy.halfWidth + sidePlayer.halfWidth + CONFIG.BUMP_JUMP.COLLISIONS.CONTACT_MARGIN - 0.01,
    'side impact separates both body envelopes once');

  // A pair still inside its cooldown cannot create a repeated position shove.
  const playerLaneAfterHit = sidePlayer.lane;
  const enemyLaneAfterHit = sideEnemy.lane;
  const playerVelocityAfterHit = sidePlayer.physics.impactLateralVelocity;
  const enemyVelocityAfterHit = sideEnemy.physics.impactLateralVelocity;
  sideEnemy.lane = sideEnemy.physics.lateral = sideEnemy.prevLane = sidePlayer.lane + 0.5;
  sidePlayer.prevLane = sidePlayer.lane;
  system.update(1 / 60, sidePlayer, [sideEnemy]);
  assert.equal(sidePlayer.lane, playerLaneAfterHit,
    'cooldown does not keep pushing the striking vehicle sideways');
  assert.equal(sideEnemy.lane, sidePlayer.lane + 0.5,
    'cooldown does not keep pushing the struck vehicle sideways');
  assert.equal(sidePlayer.physics.impactLateralVelocity, playerVelocityAfterHit,
    'cooldown does not apply a second rebound impulse');
  assert.equal(sideEnemy.physics.impactLateralVelocity, enemyVelocityAfterHit,
    'cooldown does not apply a second strike impulse');

  system.reset();
  const slowSidePlayer = make('slow-side-player', 100, 0, 'player', {
    isPlayer: true, speed: 30
  });
  const slowSideEnemy = make('slow-side-enemy', 100, 1.8);
  system.update(1 / 60, slowSidePlayer, [slowSideEnemy]);
  assert.ok(slowSideEnemy.physics.impactLateralVelocity < expectedSideImpulse,
    'a slower striking car produces less lateral knockback');

  system.reset();
  const glancingPlayer = make('glancing-player', 100, 0, 'player', { isPlayer: true });
  const glancingEnemy = make('glancing-enemy', 103, 1.8);
  system.update(1 / 60, glancingPlayer, [glancingEnemy]);
  const glancingAngleScale = 1 - 0.3 * ((3 / 4.6) / (1.8 / 2.5));
  assert.ok(Math.abs(glancingEnemy.physics.impactLateralVelocity -
    expectedSideImpulse * glancingAngleScale) < 1e-9,
    'a glancing side contact produces less knockback than a square side impact');

  system.reset();
  const truckPlayer = make('truck-player', 100, 0, 'player', { isPlayer: true });
  const truck = make('truck', 100, 1.8, 'box-truck');
  system.update(1 / 60, truckPlayer, [truck]);
  assert.equal(truck.physics.impactLateralVelocity,
    expectedSideImpulse * CONFIG.BUMP_JUMP.COLLISIONS.TRUCK_LATERAL_SCALE,
    'box truck receives half-strength speed-scaled knockback');
  assert.equal(truckPlayer.physics.impactLateralVelocity,
    -expectedRebound,
    'player receives a substantial opposite rebound from the box truck');

  system.reset();
  const semiPlayer = make('semi-player', 100, 0, 'player', { isPlayer: true });
  const semi = make('semi', 100, 1.8, 'semi');
  system.update(1 / 60, semiPlayer, [semi]);
  assert.equal(semiPlayer.z, 100,
    'side contact with a semi does not move the player longitudinally');
  assert.equal(semi.z, 100,
    'side contact does not move the semi longitudinally');
  assert.equal(semi.physics.lateralVelocity, 0, 'semi remains immune to lateral impact');
  assert.equal(semi.lane, 1.8, 'semi stays in its original lane');
  assert.equal(system.playerFatal, false,
    'side contact with a semi is a nonlethal side bump for the player');

  system.reset();
  const playerStruckByNpc = make('player-struck-by-npc', 100, 0, 'player', { isPlayer: true });
  const attacker = make('attacking-enemy', 100, 1.8, 'sedan', { attackCommitted: true });
  system.update(1 / 60, playerStruckByNpc, [attacker]);
  assert.ok(playerStruckByNpc.physics.impactLateralVelocity < -expectedSideImpulse + 1,
    'an attacking opponent transfers the main lateral knockback to the player');
  assert.equal(attacker.physics.impactLateralVelocity, expectedRebound,
    'opponent receives a meaningful opposite knockback and can re-engage');
  assert.equal(attacker.bumpJumpAI.attackCommitted, false,
    'attacker leaves its committed strike state after impact');
  assert.equal(attacker.bumpJumpAI.attackCooldownRemaining,
    CONFIG.BUMP_JUMP.COLLISIONS.SIDE_BUMP_RECOVERY_SECONDS,
    'an NPC waits slightly longer after a side bump before attacking again');

  system.reset();
  const semiAhead = make('semi-ahead', 112, 0, 'semi');
  const playerAtSemi = make('player-at-semi', 100, 0, 'player', {
    isPlayer: true, prevZ: 98
  });
  system.update(1 / 60, playerAtSemi, [semiAhead]);
  assert.equal(system.playerFatal, true,
    'crossing the semi rear bumper with the player front bumper is fatal');
  assert.equal(semiAhead.physics.speed, 60, 'semi speed is unaffected by collision');

  system.reset();
  const semiAlreadyPassed = make('semi-already-passed', 112, 0, 'semi');
  const playerLandingPastRear = make('player-landing-past-rear', 105, 0, 'player', {
    isPlayer: true, prevZ: 104
  });
  system.update(1 / 60, playerLandingPastRear, [semiAlreadyPassed]);
  assert.equal(system.playerFatal, false,
    'landing after the player front bumper has already passed the semi rear bumper is nonfatal');
  assert.equal(playerLandingPastRear.z, 105,
    'landing past the semi rear bumper does not create a false longitudinal shove');
  assert.equal(playerLandingPastRear.physics.speed, 60,
    'landing past the semi rear bumper does not apply a false collision speed penalty');

  system.reset();
  const semiOverlap = make('semi-overlap', 112, 0, 'semi');
  const playerAlreadyOverlapping = make('player-already-overlapping', 100, 0, 'player', {
    isPlayer: true, prevZ: 99
  });
  system.update(1 / 60, playerAlreadyOverlapping, [semiOverlap]);
  assert.equal(system.playerFatal, false,
    'landing while already longitudinally overlapping a semi is nonfatal without a new bumper contact');

  system.reset();
  const semiOffset = make('semi-offset', 112, 0, 'semi');
  const playerOffset = make('player-offset', 100, 1.8, 'player', {
    isPlayer: true, prevZ: 98
  });
  system.update(1 / 60, playerOffset, [semiOffset]);
  assert.equal(system.playerFatal, false,
    'a rearward but laterally offset contact outside the bumper zone is not fatal');

  system.reset();
  const semiNpc = make('semi-npc', 300, 0, 'semi');
  const npcVictim = make('npc-victim', 300, 1.8);
  system.update(1 / 60, make('far-semi-test-player', 0, 0, 'player', { isPlayer: true }),
    [semiNpc, npcVictim]);
  assert.equal(npcVictim.bumpJumpActive, true,
    'side contact with a semi does not eliminate an NPC opponent');
  assert.notEqual(npcVictim.bumpJumpDestroyed, true,
    'semi side contact remains a nonlethal bump for NPC opponents');

  system.reset();
  const semiNpcRear = make('semi-npc-rear', 302, 0, 'semi');
  const npcRearVictim = make('npc-rear-victim', 300, 0);
  system.update(1 / 60, make('far-semi-rear-player', 0, 0, 'player', { isPlayer: true }),
    [semiNpcRear, npcRearVictim]);
  assert.equal(npcRearVictim.bumpJumpActive, false,
    'a centered NPC rear-end hit on a semi bumper is lethal');
  assert.equal(npcRearVictim.bumpJumpDestroyed, true,
    'rear bumper contact destroys the NPC opponent');

  system.reset();
  const semiEdgeNpc = make('semi-edge-npc', 302, 0, 'semi');
  const npcEdgeVictim = make('npc-edge-victim', 300, 1.8);
  system.update(1 / 60, make('far-semi-edge-player', 0, 0, 'player', { isPlayer: true }),
    [semiEdgeNpc, npcEdgeVictim]);
  assert.equal(npcEdgeVictim.bumpJumpActive, true,
    'rear contact outside the narrow centered bumper zone is nonlethal');

  system.reset();
  const rearNpc = make('rear-npc', 200, 0);
  const frontNpc = make('front-npc', 202, 0);
  const unrelated = make('unrelated-npc', 260, 4, 'sedan', { speed: 55 });
  system.update(1 / 60, make('far-player', 0, 0, 'player', { isPlayer: true }),
    [rearNpc, frontNpc, unrelated]);
  assert.equal(rearNpc.physics.speed, 60 - CONFIG.BUMP_JUMP.COLLISIONS.FRONT_SPEED_LOSS,
    'rear NPC loses speed after ramming another opponent');
  assert.equal(frontNpc.physics.speed, 60 + CONFIG.BUMP_JUMP.COLLISIONS.REAR_SPEED_BOOST,
    'front NPC receives a one-time speed transfer from a rear impact');
  assert.equal(frontNpc.physics.lateralVelocity, 0,
    'rear NPC contact does not create an unwanted diagonal lateral impact');
  assert.equal(unrelated.physics.speed, 55,
    'a separate opponent receives no speed change from an unrelated collision');

  system.reset();
  const chainRear = make('chain-rear', 200, 0);
  const chainMiddle = make('chain-middle', 202, 0);
  const chainFront = make('chain-front', 204, 0);
  system.update(1 / 60, make('far-chain-player', 0, 0, 'player', { isPlayer: true }),
    [chainRear, chainMiddle, chainFront]);
  assert.equal(chainRear.physics.speed,
    60 - CONFIG.BUMP_JUMP.COLLISIONS.FRONT_SPEED_LOSS,
    'the directly involved rear vehicle receives the one-time collision penalty');
  assert.equal(chainMiddle.physics.speed,
    60 + CONFIG.BUMP_JUMP.COLLISIONS.REAR_SPEED_BOOST,
    'the directly struck middle vehicle receives one speed transfer');
  assert.equal(chainMiddle.physics.lateralVelocity, 0,
    'rear chain contact remains longitudinal only');
  assert.equal(chainFront.physics.speed, 60,
    'the middle vehicle cannot transfer its bump into the next opponent');

  system.reset();
  const sideRear = make('side-rear', 300, 0);
  const sideFront = make('side-front', 300, 1.8);
  system.update(1 / 60, make('far-player-2', 0, 0, 'player', { isPlayer: true }),
    [sideRear, sideFront]);
  assert.equal(sideRear.z, 300,
    'NPC side contact does not move the first vehicle longitudinally');
  assert.equal(sideFront.z, 300,
    'NPC side contact does not move the second vehicle longitudinally');
  assert.equal(sideFront.physics.impactLateralVelocity, expectedSideImpulse,
    'NPC side contact applies the speed-scaled outward knockback');
  assert.equal(sideRear.physics.impactLateralVelocity, -expectedRebound,
    'NPC side contact also applies opposite knockback to the other vehicle');

  system.reset();
  const bumper = make('rail-bumper', 500, 0.1, 'player', { isPlayer: true });
  const railVictim = make('rail-victim', 500, 2.2);
  system.update(1 / 60, bumper, [railVictim]);
  let knockbackSteps = 0;
  while (knockbackSteps < 240 && railVictim.physics.barrierImpactSerial === 0) {
    railVictim.physics.update(1 / 60, {
      steer: 0,
      throttle: 0,
      vehicleHalfWidth: railVictim.halfWidth,
      impactLateralResponse: CONFIG.BUMP_JUMP.COLLISIONS.IMPACT_LATERAL_RESPONSE
    });
    railVictim.lane = railVictim.physics.lateral;
    knockbackSteps++;
  }
  assert.equal(railVictim.physics.barrierImpactSerial, 1,
    'a fast, clean side bump carries a car into the barrier instead of damping away harmlessly');
  assert.ok(knockbackSteps < 120,
    'a fast side bump reaches the barrier in a playable time window');
}
function checkPureSimulationAndSeedDeterminism() {
  const pureFiles = [
    'src/race/RaceSim.js', 'src/race/RaceDirector.js',
    'src/ai/NpcDriver.js', 'src/ai/NpcPlanner.js',
    'src/ai/YoYoGovernor.js', 'src/race/LockedIn.js', 'src/bonus/TimeBank.js',
    'src/scoring/CupState.js', 'src/rng/mulberry32.js',
    'src/events/EventBus.js', 'src/physics.js', 'src/bump-jump/EnemyField.js',
    'src/bump-jump/CollisionSystem.js', 'src/bump-jump/JumpController.js'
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
    this.dataset = {};
  }
  addEventListener(type, callback) { this.listeners[type] = callback; }
  append(...elements) { this.children.push(...elements); }
  replaceChildren(...elements) { this.children = [...elements]; }
}

function checkScreenFlowAndFinalStrings() {
  const ids = [
    'start', 'paused', 'results-screen', 'results-kicker', 'results-title',
    'results-subtitle', 'results-metrics', 'results-content', 'results-personal-best',
    'results-leaderboard-status', 'results-primary', 'results-secondary', 'results-high-scores',
    'cup-countdown', 'cup-countdown-label', 'countdown-value', 'cup-screen',
    'cup-screen-kicker', 'cup-screen-title', 'cup-screen-subtitle', 'cup-screen-content',
    'cup-screen-next', 'cup-screen-menu'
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
  screens.showFinalResult({
    standings,
    playerPlace: 1,
    heats: [1, 2, 3].map(heat => ({
      heat,
      result: { order: [{ id: 'player', place: 1 }] },
      points: { player: 5 }
    }))
  }, { best: 15, isNewBest: true }, {
    onReplay: () => advanced++,
    onMainMenu: () => advanced++,
    onHighScores: () => advanced++
  });
  assert.equal(screens.resultTitle.textContent, '1ST PLACE');
  assert.equal(screens.resultSubtitle.textContent, 'Your three-heat championship result.');
  assert.equal(screens.resultPrimary.textContent, 'PLAY AGAIN');
  assert.equal(screens.resultContent.children.length, 2);
  screens.resultPrimary.listeners.click();
  assert.equal(advanced, 2);
}

function checkUiMarkupAndMobileRules() {
  const html = readFileSync('index.html', 'utf8');
  const css = readFileSync('src/style.css', 'utf8');
  const ids = [
    'start-button', 'endless-button', 'difficulty', 'pause', 'resume', 'mute',
    'cup-countdown', 'cup-screen-next', 'cup-screen-menu', 'results-screen', 'results-primary', 'results-secondary', 'placement-badge',
    'rank-place', 'rank-total', 'elimination-toast', 'jump-indicator'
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
  assert.match(html, /data-control="jump"/,
    'mobile controls include a dedicated jump button');
  assert.match(game, /new BumpJumpEnemies\(\[\], this\.scene\)/,
    'Bump & Jump opponents use an isolated pool separate from shared traffic');
  assert.match(game, /new BumpJumpController\(\)/,
    'the jump controller is created specifically for Bump & Jump');
  assert.ok(css.includes('#game.bump-jump-mode #bump-jump-driver-bubble'));
  assert.match(css, /driver-bubble-pop-in/);
  assert.ok(css.includes('reduced-motion #bump-jump-driver-bubble.is-entering'));
  assert.ok(css.includes('#game.bump-jump-mode #touch-controls [data-control="jump"]{display:grid}'),
    'the touch jump button is visible only in Bump & Jump');
  const vehicles = readFileSync('src/vehicles.js', 'utf8');
  assert.match(vehicles, /function animateCar\(car, speed, steer, dt, jumpPose = null\)/,
    'vehicle model animation accepts a separate optional jump pose');
  assert.match(game, /animateCar\(this\.player, this\.physics\.speed, this\.physics\.steer, dt, jumpMotion\.pose\)/,
    'only the Bump & Jump player receives the dedicated jump pose');
  assert.match(game, /new BumpJumpCamera\(this\.camera\)/,
    'the jump camera is instantiated only in the game Bump & Jump path');
  const physics = readFileSync('src/physics.js', 'utf8');
  assert.doesNotMatch(physics, /BumpJump|jumpController/i,
    'core jump implementation does not modify shared vehicle physics');
  assert.match(game, /this\.physics\.speed = jumpMotion\.preserveSpeed/,
    'the player retains takeoff speed throughout the hop');
  assert.match(game, /CONFIG\.BUMP_JUMP\.JUMP\.AIR_STEERING_MULTIPLIER/,
    'air steering is reduced only in the Bump & Jump update path');
  assert.match(game, /\.project\(this\.camera\)/,
    'NPC off-screen timing uses the active camera frustum rather than a distance guess');
}

async function checkHeadlessFastForward() {
  const solo = new RaceSim({ seed: 0xFEEDBEEF });
  // Isolate solo-racer fast-forward throughput; traffic AI and interactions
  // have their own deterministic regression checks above.
  solo.traffic.length = 0;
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
checkInputSourceSwitchingClearsPriorValues();
checkControlMappingTrackResetAndTrafficVisibility();
checkTimeEconomy();
checkTimeBankLedger();
checkEliminationSchedule();
checkTimerExpiryRanking();
checkSingleSurvivorContinuesToMarkerFive();
checkCloseCallAwardAndLockouts();
checkStoppedPlayerNearMiss();
checkTrafficImpact();
checkTrafficNpcBehaviorAndCollisions();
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
checkTrafficFleetModelsAndDimensions();
checkRoadRelativeEffects();
checkVehicleAndSceneryGroundContact();
checkBumpJumpEnemyField();
checkBumpJumpOffscreenCleanup();
checkBumpJumpCoreJump();
checkBumpJumpPresentation();
checkBumpJumpLandingInteractions();
checkBumpJumpDifficultyCurve();
checkBumpJumpLevelConfiguration();
checkBumpJumpVehicleResourceLifecycle();
checkBumpJumpEndlessSpawnSoak();
checkBumpJumpSemiDebrisField();
checkBumpJumpCollisionResponses();
checkDriverBubbleRules();
checkPureSimulationAndSeedDeterminism();
checkScreenFlowAndFinalStrings();
checkUiMarkupAndMobileRules();
await checkHeadlessFastForward();
console.log('Full self-check passed: steering, NPC catch-up, timing, ledger, eliminations, AI, collisions, pickups, cup, ground contact, UI, determinism and headless performance.');
