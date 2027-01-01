import assert from 'node:assert/strict';
import { evaluateCandidateRollouts, selectSafetyImprovementCandidate, selectOffroadImprovementCandidate } from '../training/npc-headless/candidate-rollout.js';

const obstacleFrame = time => ({
  time,
  traffic: [{
    id: 'traffic-a',
    longitudinal: 2.5,
    lateral: -1.3,
    halfLength: 1.5,
    halfWidth: 0.7
  }],
  racers: []
});
const diagnostic = {
  ego: {
    speed: 50,
    lateral: 0,
    steer: 0,
    lateralVelocity: 0,
    impactLateralVelocity: 0,
    spin: 0,
    halfWidth: 0.7,
    halfLength: 1.5,
    usableHalfWidth: 5,
    barrierLimit: 7,
    reactionGain: 1
  },
  selectedTargetOffset: -1,
  candidates: [
    { targetOffset: -1, cost: 1, safe: true },
    { targetOffset: 1, cost: 2, safe: true },
    { targetOffset: 3, cost: 0, safe: false }
  ],
  forecastFrames: [obstacleFrame(0), obstacleFrame(0.8)]
};

const first = evaluateCandidateRollouts(diagnostic, { fixedStep: 0.05 });
const second = evaluateCandidateRollouts(diagnostic, { fixedStep: 0.05 });
const shortHorizon = evaluateCandidateRollouts(diagnostic, { fixedStep: 0.05, horizonSeconds: 0.2 });
const intermediateHorizon = evaluateCandidateRollouts(diagnostic, { fixedStep: 0.05, horizonSeconds: 0.5 });
assert.equal(first.evaluatedCandidateCount, 2, 'only planner-approved candidates are evaluated');
assert.equal(first.safeCandidateCount, 2);
assert.equal(first.rolloutChoice.targetOffset, 1,
  'the rollout should prefer the candidate moving away from the frozen obstacle');
assert.equal(first.plannerChoice.targetOffset, -1);
assert.equal(first.plannerChoiceSafetyDominated, true, 'a strictly safer candidate should dominate on safety metrics');
assert.deepEqual(first.safetyDominators.map(item => item.targetOffset), [1]);
assert.ok(first.safetyDominators[0].plannerCostDelta > 0, 'the safety improvement should expose its strategic-cost tradeoff');
assert.ok(first.safetyParetoFrontTargetOffsets.includes(1));
assert.equal(first.plannerChoiceTrafficSafetyDominated, true);
assert.equal(first.plannerChoiceRacerSafetyDominated, false);
assert.ok(first.trafficSafetyDominators[0].trafficCollisionCount < first.plannerChoice.trafficCollisionCount);
assert.deepEqual(first, second, 'candidate rollouts must be deterministic');
assert.equal(shortHorizon.horizonSeconds, 0.2);
assert.equal(shortHorizon.evaluatedCandidateCount, 2);
assert.equal(intermediateHorizon.horizonSeconds, 0.5);
assert.ok(first.candidates.every(candidate => candidate.plannerSafe));
assert.ok(first.candidates.every(candidate => Number.isFinite(candidate.steeringEffort)));
const override = selectSafetyImprovementCandidate({
  plannerChoiceSafetyDominated: true,
  plannerChoice: { collisionCount: 2, offroadSeconds: 0.2 },
  safetyDominators: [
    { targetOffset: 3, plannerCostDelta: 10, collisionCount: 1, offroadSeconds: 0.2 },
    { targetOffset: 2, plannerCostDelta: 2, collisionCount: 2, offroadSeconds: 0.1 }
  ]
});
assert.equal(override.targetOffset, 2, 'select the least-cost alternative with a concrete risk reduction');
assert.equal(override.overrideReason, 'predicted-offroad-reduction');
assert.equal(selectSafetyImprovementCandidate({
  plannerChoiceSafetyDominated: true,
  plannerChoice: { collisionCount: 0, offroadSeconds: 0.2 },
  safetyDominators: [{ targetOffset: 1, plannerCostDelta: 1, collisionCount: 0, offroadSeconds: 0.19 }]
}), null, 'tiny clearance-only changes must not trigger an override');
assert.equal(selectSafetyImprovementCandidate({
  plannerChoiceSafetyDominated: true,
  plannerChoice: { collisionCount: 1, offroadSeconds: 0.2 },
  safetyDominators: [{ targetOffset: 1, plannerCostDelta: 25, collisionCount: 0, offroadSeconds: 0.2 }]
}), null, 'large strategic-cost penalties must be rejected');
assert.equal(selectOffroadImprovementCandidate({
  plannerChoiceSafetyDominated: true,
  plannerChoice: { collisionCount: 0, offroadSeconds: 0.2 },
  safetyDominators: [
    { targetOffset: 1, plannerCostDelta: 5, collisionCount: 0, offroadSeconds: 0.1 },
    { targetOffset: 2, plannerCostDelta: 3, collisionCount: 0, offroadSeconds: 0.08 }
  ]
}, { minPlannerOffroadSeconds: 0.1 }).targetOffset, 2, 'offroad mode should select the lowest-cost safe correction within the risk and cost limits');
assert.equal(selectOffroadImprovementCandidate({
  plannerChoiceSafetyDominated: true,
  plannerChoice: { collisionCount: 0, offroadSeconds: 0.2 },
  safetyDominators: [{ targetOffset: 1, plannerCostDelta: 21, collisionCount: 0, offroadSeconds: 0.05 }]
}, { minPlannerOffroadSeconds: 0.1 }), null, 'offroad mode must respect the strategic-cost limit');
assert.equal(selectOffroadImprovementCandidate({
  plannerChoiceSafetyDominated: true,
  plannerChoice: { collisionCount: 0, offroadSeconds: 0.2 },
  safetyDominators: [{ targetOffset: 1, plannerCostDelta: 1, collisionCount: 0, offroadSeconds: 0.05 }]
}), null, 'offroad mode must reject low absolute predicted offroad risk');

assert.throws(() => evaluateCandidateRollouts({}), /complete candidate diagnostic/);
assert.throws(() => evaluateCandidateRollouts(diagnostic, { fixedStep: 0 }), /fixedStep/);

console.log('NPC candidate rollout checks passed.');
