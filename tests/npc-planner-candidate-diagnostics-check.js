import assert from 'node:assert/strict';
import { NpcPlanner } from '../src/ai/NpcPlanner.js';

const makeState = () => {
  const racer = {
    id: 'npc', alive: true, isPlayer: false, isTrafficVehicle: false,
    distance: 100, lateral: 0, halfWidth: 1.075, halfLength: 2.1,
    aiProfile: { reactionDelay: 0, personality: 'balanced' },
    physics: { speed: 50, steer: 0, lateralVelocity: 0, spin: 0 }
  };
  const traffic = {
    id: 'slow-traffic', isTrafficVehicle: true,
    z: 155, speed: 20, lane: 0, halfWidth: 1.39, halfLength: 2.94,
    planningTargetOffset: 0, planningReactionGain: 0.22,
    aiProfile: { reactionGain: 0.22 },
    driver: { targetOffset: 0, profile: { reactionGain: 0.22 } },
    physics: { speed: 20, steer: 0, lateralVelocity: 0, spin: 0 }
  };
  return {
    racer,
    driver: { targetOffset: 0, passTargetId: null, passOffset: null },
    traffic: [traffic],
    racers: [racer],
    curvature: 0,
    diagnosticContext: { seed: 91001, episodeId: 'parity-fixture', step: 42 }
  };
};

function testDiagnosticsAreOptInAndDecisionNeutral() {
  const state = makeState();
  const ordinary = new NpcPlanner({ risk: 0.4 }).plan(state);
  let diagnosticCalls = 0;
  let report = null;
  const instrumented = new NpcPlanner({
    risk: 0.4,
    onCandidateDiagnostics(value) {
      diagnosticCalls++;
      report = value;
    }
  }).plan(state);

  assert.deepEqual(instrumented, ordinary,
    'enabling candidate diagnostics must not change any planner output');
  assert.equal(diagnosticCalls, 1,
    'one diagnostic record should be emitted per planner call');
  assert.equal(report.schemaVersion, 1);
  assert.equal(report.plannerVersion, 'npc-planner-candidate-diagnostics-v2');
  assert.match(report.configIdentity, /^[0-9a-f]{8}$/);
  assert.deepEqual(report.context, state.diagnosticContext,
    'the supplied seed/episode/step identity must be retained');
  assert.equal(report.candidateCount, report.candidates.length);
  assert.ok(report.candidateCount > 0,
    'the diagnostic must contain the complete generated candidate set');
  assert.equal(report.safeCandidateCount,
    report.candidates.filter(candidate => candidate.safe).length);
  assert.equal(report.selectedTargetOffset, ordinary.targetOffset);
  assert.deepEqual(report.plannerOutput, ordinary);
  for (const candidate of report.candidates) {
    assert.ok(Number.isFinite(candidate.targetOffset));
    assert.ok(Number.isFinite(candidate.cost));
    assert.ok(candidate.costComponents);
    const decomposedCost = Object.values(candidate.costComponents).reduce((sum, value) => sum + value, 0);
    assert.ok(Math.abs(decomposedCost - candidate.cost) < 1e-8,
      'diagnostic cost components must reconcile to the planner total');
    assert.equal(typeof candidate.collision, 'boolean');
    assert.equal(typeof candidate.safe, 'boolean');
    assert.ok(candidate.safe === (!candidate.collision &&
      candidate.minTtc >= candidate.minimumTtcThreshold),
    'safe status must match the planner minimum-TTC and collision rule');
  }
}

function testDiagnosticParityForBrakingAndPassCommitment() {
  const brakingState = makeState();
  brakingState.traffic = [-7.5, -4.5, -1.5, 1.5, 4.5, 7.5].map((lane, index) => ({
    id: 'blocked-' + index, isTrafficVehicle: true, z: 155, speed: 20, lane,
    halfWidth: 1.39, halfLength: 2.94,
    physics: { speed: 20, steer: 0, lateralVelocity: 0, spin: 0 }
  }));
  const committedPassState = makeState();
  committedPassState.driver.passTargetId = 'slow-traffic';
  committedPassState.driver.passOffset = 4;
  const racerCollisionState = makeState();
  const rival = {
    id: 'near-rival', alive: true, isPlayer: false, isTrafficVehicle: false,
    distance: 103, lateral: 0, halfWidth: 1.075, halfLength: 2.1,
    aiProfile: { reactionDelay: 0, personality: 'balanced' },
    physics: { speed: 50, steer: 0, lateralVelocity: 0, spin: 0 }
  };
  racerCollisionState.racers.push(rival);

  for (const [label, state] of [
    ['braking', brakingState],
    ['pass commitment', committedPassState],
    ['racer collision', racerCollisionState]
  ]) {
    const ordinary = new NpcPlanner({ risk: 0.4 }).plan(state);
    let report = null;
    const instrumented = new NpcPlanner({
      risk: 0.4,
      onCandidateDiagnostics(value) { report = value; }
    }).plan(state);
    assert.deepEqual(instrumented, ordinary,
      label + ' diagnostics must preserve every planner output');
    assert.ok(report && report.candidateCount > 0,
      label + ' diagnostics must capture the complete candidate set');
    for (const candidate of report.candidates) {
      const total = Object.values(candidate.costComponents).reduce((sum, value) => sum + value, 0);
      assert.ok(Math.abs(total - candidate.cost) < 1e-8,
        label + ' cost components must reconcile to total cost');
    }
    if (label === 'braking') assert.equal(ordinary.brake, true,
      'the parity fixture must exercise the braking decision path');
    if (label === 'pass commitment') {
      assert.equal(ordinary.passTargetId, 'slow-traffic',
        'the parity fixture must exercise the committed-pass decision path');
    }
    if (label === 'racer collision') {
      assert.ok(report.candidates.some(candidate =>
        candidate.collision && candidate.costComponents.racerCollision > 0),
      'swept racer contacts must be attributed to racer-collision cost, not traffic cost');
    }
  }
}

function testConfigIdentityChangesWithPlannerConfiguration() {
  const baseline = new NpcPlanner();
  const changed = new NpcPlanner({ config: { ...baseline.config, minTtc: baseline.config.minTtc + 0.1 } });
  assert.notEqual(changed.configIdentity, baseline.configIdentity,
    'a planner configuration change must produce a different stable identity');
  assert.equal(new NpcPlanner().configIdentity, baseline.configIdentity,
    'the same default configuration must produce the same identity');
}

function testDiagnosticsAreAbsentByDefault() {
  const planner = new NpcPlanner();
  assert.equal(planner.onCandidateDiagnostics, null,
    'the production planner must not enable diagnostics by default');
  const output = planner.plan(makeState());
  assert.deepEqual(Object.keys(output), [
    'targetOffset', 'usableHalfWidth', 'brake', 'brakeAmount', 'minTtc',
    'collisionTime', 'passTargetId', 'defending', 'defenseTargetId',
    'positionRank', 'maneuver', 'passOffset'
  ], 'the default planner return shape must remain unchanged');
}

testDiagnosticsAreOptInAndDecisionNeutral();
testDiagnosticParityForBrakingAndPassCommitment();
testConfigIdentityChangesWithPlannerConfiguration();
testDiagnosticsAreAbsentByDefault();
console.log('NPC planner candidate diagnostics checks passed: opt-in capture and decision parity.');
