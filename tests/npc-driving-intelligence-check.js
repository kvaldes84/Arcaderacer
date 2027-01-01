import assert from 'node:assert/strict';
import { CONFIG } from '../src/config.js';
import { NpcPlanner, predictNpcLateralPath } from '../src/ai/NpcPlanner.js';
import { Physics } from '../src/physics.js';
import { NpcDriver } from '../src/ai/NpcDriver.js';
import { RaceSim } from '../src/race/RaceSim.js';

const makeRacer = (id = 'npc', distance = 100, lateral = 0) => ({
  id, alive: true, isPlayer: false, isTrafficVehicle: false,
  distance, lateral, halfWidth: 1.075, halfLength: 2.1,
  aiProfile: { reactionDelay: 0, personality: 'balanced' },
  physics: { speed: 50, steer: 0, lateralVelocity: 0, spin: 0 }
});

const makeTraffic = (id, lane, options = {}) => ({
  id, isTrafficVehicle: true,
  z: options.z ?? 155, speed: options.speed ?? 20, lane,
  halfWidth: options.halfWidth ?? 1.39,
  halfLength: options.halfLength ?? 2.94,
  planningTargetOffset: options.targetOffset,
  planningReactionGain: options.reactionGain ?? 0.22,
  aiProfile: { reactionGain: options.reactionGain ?? 0.22 },
  driver: Number.isFinite(options.targetOffset) ? {
    targetOffset: options.targetOffset,
    profile: { reactionGain: options.reactionGain ?? 0.22 }
  } : null,
  physics: {
    speed: options.speed ?? 20, steer: options.steer ?? 0,
    lateralVelocity: options.lateralVelocity ?? 0, spin: 0
  }
});

function makePlanner() {
  return new NpcPlanner({ risk: 0.4, physicsConsistentPrediction: true });
}

function testPhysicsPredictionIsOptIn() {
  assert.equal(new NpcPlanner().physicsConsistentPrediction, false,
    'production NPC prediction must remain on the established path unless explicitly enabled');
  assert.equal(new NpcPlanner({ physicsConsistentPrediction: true }).physicsConsistentPrediction, true,
    'the experimental path must be explicitly selectable for isolated validation');

  const originalLocation = Object.getOwnPropertyDescriptor(globalThis, 'location');
  try {
    Object.defineProperty(globalThis, 'location', {
      configurable: true,
      value: { search: '?mode=cup&npcPhysicsPrediction=1' }
    });
    assert.equal(new NpcPlanner().physicsConsistentPrediction, true,
      'the URL query switch must enable the experiment without changing game UI');
  } finally {
    if (originalLocation) Object.defineProperty(globalThis, 'location', originalLocation);
    else delete globalThis.location;
  }
}

function testCandidatePathMatchesProductionPhysics() {
  const racer = makeRacer('trajectory-parity', 100, 0.5);
  racer.physics.steer = -0.1;
  racer.physics.lateralVelocity = 0.4;
  racer.physics.impactLateralVelocity = -0.15;
  racer.physics.spin = 0.2;
  racer.aiProfile.reactionGain = 0.24;
  const targetOffset = 4.25;
  const horizon = 2.8;
  const path = predictNpcLateralPath(
    racer, targetOffset, horizon, racer.aiProfile.reactionGain
  );
  assert.equal(path.samples[0], racer.lateral,
    'the predicted trajectory must begin at the NPC current lateral position');
  const physics = new Physics();
  physics.speed = racer.physics.speed;
  physics.lateral = racer.lateral;
  physics.steer = racer.physics.steer;
  physics.lateralVelocity = racer.physics.lateralVelocity;
  physics.impactLateralVelocity = racer.physics.impactLateralVelocity;
  physics.spin = racer.physics.spin;
  const dt = 1 / 60;

  for (let index = 1; index < path.samples.length; index++) {
    const steer = Math.max(-1, Math.min(1,
      (targetOffset - physics.lateral) * racer.aiProfile.reactionGain));
    physics.update(dt, {
      steer, throttle: 1, brake: 0, maxSpeed: racer.physics.speed
    });
    assert.ok(Math.abs(path.samples[index] - physics.lateral) < 1e-9,
      'predicted NPC lateral position must match production Physics at every fixed step');
  }
}

function testFindsNarrowUsableCorridor() {
  const racer = makeRacer();
  const leftBlocker = makeTraffic('left-blocker', -7.2);
  const blocker = makeTraffic('slow-blocker', 0);
  const rightBlocker = makeTraffic('right-blocker', 7.2);
  const plan = makePlanner().plan({
    racer,
    driver: { targetOffset: 0, passTargetId: null, passOffset: null },
    traffic: [leftBlocker, blocker, rightBlocker],
    racers: [racer],
    curvature: 0
  });

  assert.equal(plan.brake, false,
    'a viable narrow corridor should prevent unnecessary braking');
  assert.ok(Math.abs(Math.abs(plan.targetOffset) - 3.6) < 0.35,
    'the planner should discover the opening between obstacle-derived corridor boundaries');
  assert.equal(plan.passTargetId, blocker.id,
    'the planner should commit to the pass only after selecting a clear corridor');
}

function testDoesNotCommitToBlockedPass() {
  const racer = makeRacer();
  const traffic = [-7.5, -4.5, -1.5, 1.5, 4.5, 7.5].map((lane, index) =>
    makeTraffic(index === 2 ? 'pass-target' : 'blocking-' + index, lane));
  const plan = makePlanner().plan({
    racer,
    driver: { targetOffset: 0, passTargetId: null, passOffset: null },
    traffic,
    racers: [racer],
    curvature: 0
  });

  assert.equal(plan.passTargetId, null,
    'an obstacle must not become a passing commitment when no adequately clear pass corridor exists');
  assert.equal(plan.passOffset, null,
    'an invalid pass must not reserve the current lane as its passing offset');
}

function testBrakingScalesWithConflictHorizon() {
  const racer = makeRacer();
  const traffic = [-7.5, -4.5, -1.5, 1.5, 4.5, 7.5].map((lane, index) =>
    makeTraffic('blocked-' + index, lane));
  const plan = makePlanner().plan({
    racer,
    driver: { targetOffset: 0, passTargetId: null, passOffset: null },
    traffic,
    racers: [racer],
    curvature: 0
  });

  assert.equal(plan.brake, true,
    'the planner must brake when all predicted driving corridors are occupied');
  assert.ok(plan.brakeAmount > CONFIG.NPC.minimumRiskBrake,
    'braking should increase above the minimum as the predicted conflict approaches');
  assert.ok(plan.brakeAmount < CONFIG.NPC.panicBrake,
    'a conflict that is still distant must not immediately trigger panic braking');
}

function testPersonalityProfilesChangePassingIntent() {
  const makePersonalityPlan = personality => {
    const racer = makeRacer();
    racer.aiProfile.personality = personality;
    return makePlanner().plan({
      racer,
      driver: { targetOffset: 0, passTargetId: null, passOffset: null },
      traffic: [makeTraffic('slow-traffic', 0, { z: 165 })],
      racers: [racer],
      curvature: 0
    });
  };
  const aggressive = makePersonalityPlan('aggressive');
  const defensive = makePersonalityPlan('defensive');
  const opportunistic = makePersonalityPlan('opportunistic');

  assert.equal(aggressive.passTargetId, 'slow-traffic',
    'aggressive drivers recognize a viable pass earlier');
  assert.equal(opportunistic.passTargetId, 'slow-traffic',
    'opportunistic drivers recognize earlier openings');
  assert.equal(defensive.passTargetId, null,
    'defensive drivers retain a larger approach margin before committing');
}

function testDefendsAgainstClosingRivals() {
  const racer = makeRacer('defender', 140, 0);
  racer.aiProfile.personality = 'defensive';
  const rival = makeRacer('rival', 100, -6.5);
  rival.physics.speed = 53;
  const plan = makePlanner().plan({
    racer,
    driver: { targetOffset: 0, passTargetId: null, passOffset: null },
    traffic: [],
    racers: [racer, rival],
    curvature: 0
  });

  assert.equal(plan.defending, true,
    'defensive awareness should recognize a faster rival closing from behind');
  assert.equal(plan.defenseTargetId, rival.id,
    'the plan should identify the rival influencing its defensive position');
  assert.equal(plan.positionRank, 1,
    'competitive awareness should derive the NPC current race position from the shared snapshot');
  assert.equal(plan.maneuver, 'defend',
    'the planner should expose a defensive tactical decision');
  assert.ok(Math.abs(plan.targetOffset) < 1,
    'defensive awareness should preserve the NPC own racing line instead of mirroring the challenger lateral position');
}

function testVehicleDimensionsConstrainRoadCorridors() {
  const racer = makeRacer('wide-npc', 100, 9.6);
  racer.halfWidth = 1.4;
  const plan = makePlanner().plan({
    racer,
    driver: { targetOffset: 9.6, passTargetId: null, passOffset: null },
    traffic: [],
    racers: [racer],
    curvature: 0
  });
  const maximumCenter = CONFIG.ROAD.HALF_WIDTH - racer.halfWidth - 0.25;
  assert.equal(plan.usableHalfWidth, maximumCenter,
    'the planner must calculate usable road width from the selected vehicle dimensions');
  assert.ok(plan.targetOffset <= maximumCenter + 1e-9,
    'wide vehicles must retain their full collision envelope inside usable road width');
}

function testRacerCollisionEnvelopeUsesVehicleDimensions() {
  const createPlan = ownHalfWidth => {
    const racer = makeRacer('width-check', 100, 0);
    racer.halfWidth = ownHalfWidth;
    const rival = makeRacer('near-rival', 103, 2.4);
    rival.halfWidth = 1.4;
    rival.physics.speed = racer.physics.speed;
    return makePlanner().plan({
      racer,
      driver: { targetOffset: 0, passTargetId: null, passOffset: null },
      traffic: [],
      racers: [racer, rival],
      curvature: 0
    });
  };
  const narrowPlan = createPlan(0.8);
  const widePlan = createPlan(1.4);

  assert.equal(narrowPlan.brake, false,
    'a narrow vehicle should retain clearance when its actual collision envelopes do not overlap');
  assert.equal(widePlan.brake, true,
    'a wider vehicle must recognize overlap with the same nearby rival');
}

function testNoBrakingForSafeSideBySideTraffic() {
  const planForWidth = ownHalfWidth => {
    const racer = makeRacer('racing-driver', 100, 0);
    racer.aiProfile.reactionDelay = 0.25;
    racer.halfWidth = ownHalfWidth;
    const adjacent = makeTraffic('adjacent-vehicle', 2.6, { z: 103, speed: 49 });
    return makePlanner().plan({
      racer,
      driver: { targetOffset: 0, passTargetId: null, passOffset: null },
      traffic: [adjacent],
      racers: [],
      curvature: 0
    });
  };
  const narrowPlan = planForWidth(1.075);
  const widePlan = planForWidth(1.4);

  assert.equal(narrowPlan.brake, false,
    'a vehicle with a clear lateral envelope should not brake merely because longitudinal centers are close');
  assert.equal(widePlan.brake, true,
    'a wider vehicle should still brake when the same adjacent vehicle overlaps its collision envelope');
}

function testIdenticalInputsProduceIdenticalDecisions() {
  const racer = makeRacer();
  const traffic = [
    makeTraffic('slow-left', 0),
    makeTraffic('slow-right', 7.2)
  ];
  const state = {
    racer,
    driver: { targetOffset: 0, passTargetId: null, passOffset: null },
    traffic,
    racers: [racer],
    curvature: 0
  };
  const first = makePlanner().plan(state);
  const second = makePlanner().plan(state);
  assert.deepEqual(second, first,
    'the same perception snapshot must produce the same NPC decision');
}

function testDriverUsesPlannerBrakeMagnitude() {
  const profile = { reactionGain: 0.2, speedGain: 1.8 };
  const driver = new NpcDriver(profile, () => 0);
  driver.planTimer = 0;
  driver.planner.plan = () => ({
    targetOffset: 0, brake: true, brakeAmount: 0.12,
    passTargetId: null, passOffset: null
  });
  const racer = makeRacer();
  const controls = driver.update(
    { traffic: [], racers: [racer], roadXAt: () => 0 },
    racer, 1 / 60, 60, CONFIG.CAR.MAX_SPEED
  );

  assert.equal(controls.throttle, 0,
    'a braking decision must override throttle');
  assert.ok(Math.abs(controls.brake - 0.12) < 1e-9,
    'the driver must apply the planner-selected braking magnitude');
}

function testPassCoordinationUsesFrozenIntent() {
  const racer = makeRacer();
  const rival = makeTraffic('committed-rival', 4.0, { z: 150 });
  rival.driver = { passTargetId: 'target-ahead', passOffset: 4.0 };
  rival.planningPassTargetId = 'target-ahead';
  rival.planningPassOffset = 4.0;
  const state = {
    racer,
    driver: { targetOffset: 0, passTargetId: null, passOffset: null },
    traffic: [rival],
    racers: [racer],
    curvature: 0
  };
  const first = makePlanner().plan(state);
  rival.driver.passOffset = -4.0;
  const second = makePlanner().plan(state);

  assert.deepEqual(second, first,
    'NPC corridor coordination must use the frozen peer commitment, not a driver mutated earlier in the update loop');
}

function testRacingNpcsShareOnePreMovementSnapshot() {
  const sim = new RaceSim({ seed: 0xA17E11 });
  sim.start();
  const observations = [];
  const intentProbe = sim.racers.find(item => !item.isPlayer);
  intentProbe.driver.passTargetId = 'snapshot-intent-probe';
  intentProbe.driver.passOffset = 4.25;
  for (const racer of sim.racers.filter(item => !item.isPlayer)) {
    racer.driver.planTimer = 0;
    const originalPlan = racer.driver.planner.plan.bind(racer.driver.planner);
    racer.driver.planner.plan = state => {
      observations.push(state.racers.map(item => ({
        id: item.id, distance: item.distance, lateral: item.lateral,
        speed: item.physics.speed,
        passTargetId: item.planningPassTargetId,
        passOffset: item.planningPassOffset
      })));
      return originalPlan(state);
    };
  }

  sim.step(1 / 60, {});
  assert.ok(observations.length > 1,
    'multiple racing NPCs should plan during the same fixed step');
  for (const snapshot of observations.slice(1)) {
    assert.deepEqual(snapshot, observations[0],
      'every racing NPC must evaluate the same pre-movement racer and passing-intent snapshot');
  }
  const probeSnapshot = observations[0].find(item => item.id === intentProbe.id);
  assert.equal(probeSnapshot.passTargetId, 'snapshot-intent-probe',
    'the shared snapshot retains a passing intent even if an earlier update clears the live driver state');
  assert.equal(probeSnapshot.passOffset, 4.25,
    'all NPCs use the same pre-movement passing corridor commitment');
  sim.dispose?.();
}


function testPredictsCommittedTrafficLaneChange() {
  const racer = makeRacer('racing-driver', 100, 0);
  const laneChanger = makeTraffic('lane-changer', 5, {
    z: 110, speed: 50, targetOffset: 0, reactionGain: 0.3,
    steer: -0.4, lateralVelocity: -1.1
  });
  const plan = makePlanner().plan({
    racer, driver: { targetOffset: 0, passTargetId: null, passOffset: null },
    traffic: [laneChanger], racers: [racer], curvature: 0
  });
  assert.ok(plan.targetOffset < -2,
    'the opponent should select a path away from traffic committed to cross its lane');
  assert.equal(plan.brake, false,
    'a viable evasive corridor should be preferred over braking for a predictable lane change');
  assert.equal(plan.collisionTime, Infinity,
    'the selected trajectory should not intersect the predicted lane-changing vehicle envelope');
}


function testSideBySideLaneChangeDoesNotGetIgnored() {
  const racer = makeRacer('racing-driver', 100, 0);
  const adjacentChanger = makeTraffic('adjacent-lane-changer', 2.8, {
    z: 100, speed: 50, targetOffset: 0, reactionGain: 0.3,
    steer: -0.4, lateralVelocity: -1.1
  });
  const plan = makePlanner().plan({
    racer, driver: { targetOffset: 0, passTargetId: null, passOffset: null },
    traffic: [adjacentChanger], racers: [racer], curvature: 0
  });
  assert.ok(plan.targetOffset < -2,
    'an opponent already alongside a lane-changing vehicle should choose the open side before lateral envelopes overlap; plan=' + JSON.stringify(plan));
  assert.equal(plan.brake, false,
    'the adjacent conflict should be handled by the viable lateral corridor rather than avoidable braking');
  assert.equal(plan.collisionTime, Infinity,
    'the selected side-by-side trajectory should remain outside the predicted collision envelope');
}

function testPlayerLateralMovementDoesNotPullDefensiveLine() {
  const makePlan = playerLateral => {
    const racer = makeRacer('defender', 140, 0);
    racer.aiProfile.personality = 'defensive';
    const player = makeRacer('player', 100, playerLateral);
    player.isPlayer = true;
    player.aiProfile = null;
    player.physics.speed = 53;
    return makePlanner().plan({
      racer, driver: { targetOffset: 0, passTargetId: null, passOffset: null },
      traffic: [], racers: [racer, player], curvature: 0
    });
  };
  const leftPlayer = makePlan(-6.5);
  const rightPlayer = makePlan(6.5);
  assert.equal(leftPlayer.defending, true);
  assert.equal(rightPlayer.defending, true);
  assert.equal(leftPlayer.targetOffset, rightPlayer.targetOffset,
    'rapid player lane changes must not drag an opponent between defensive target lanes');
}

function testUrgentReplanForNearbyLaneChange() {
  const profile = { reactionGain: 0.22, speedGain: 1.8, defensive: false };
  const driver = new NpcDriver(profile, () => 0, 10, 0);
  let planCalls = 0;
  driver.planner.plan = () => {
    planCalls++;
    return { targetOffset: -3, brake: false, brakeAmount: 0, passTargetId: null, passOffset: null };
  };
  const racer = makeRacer('racing-driver', 100, 0);
  const laneChanger = makeTraffic('lane-changer', 3.2, {
    z: 103, speed: 49, targetOffset: 0, reactionGain: 0.3, lateralVelocity: -1.0
  });
  driver.update({ traffic: [laneChanger], racers: [racer], roadXAt: () => 0 },
    racer, 1 / 60, 50, CONFIG.CAR.MAX_SPEED);
  assert.equal(planCalls, 1,
    'a nearby committed lane change should trigger an immediate replan before the normal planning timer expires');
  assert.ok(driver.urgentReplanTimer > 0,
    'urgent replanning should use a short cooldown rather than running the full planner every render frame');
}

testPhysicsPredictionIsOptIn();
testCandidatePathMatchesProductionPhysics();
testFindsNarrowUsableCorridor();
testDoesNotCommitToBlockedPass();
testBrakingScalesWithConflictHorizon();
testPersonalityProfilesChangePassingIntent();
testDefendsAgainstClosingRivals();
testVehicleDimensionsConstrainRoadCorridors();
testRacerCollisionEnvelopeUsesVehicleDimensions();
testNoBrakingForSafeSideBySideTraffic();
testIdenticalInputsProduceIdenticalDecisions();
testDriverUsesPlannerBrakeMagnitude();
testPassCoordinationUsesFrozenIntent();
testRacingNpcsShareOnePreMovementSnapshot();
testPredictsCommittedTrafficLaneChange();
testSideBySideLaneChangeDoesNotGetIgnored();
testPlayerLateralMovementDoesNotPullDefensiveLine();
testUrgentReplanForNearbyLaneChange();

console.log('Adaptive NPC driving checks passed: predictive lane-change awareness, player-independent defensive lines, urgent replanning, corridor discovery, passing and synchronized planning.');
