import assert from 'node:assert/strict';
import { evaluateCandidateRollouts } from '../training/npc-headless/candidate-rollout.js';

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
    { targetOffset: -1, cost: 2, safe: true },
    { targetOffset: 1, cost: 1, safe: true },
    { targetOffset: 3, cost: 0, safe: false }
  ],
  forecastFrames: [obstacleFrame(0), obstacleFrame(0.8)]
};

const first = evaluateCandidateRollouts(diagnostic, { fixedStep: 0.05 });
const second = evaluateCandidateRollouts(diagnostic, { fixedStep: 0.05 });
assert.equal(first.evaluatedCandidateCount, 2, 'only planner-approved candidates are evaluated');
assert.equal(first.safeCandidateCount, 2);
assert.equal(first.rolloutChoice.targetOffset, 1,
  'the rollout should prefer the candidate moving away from the frozen obstacle');
assert.equal(first.plannerChoice.targetOffset, -1);
assert.equal(first.plannerChoiceDominated, true, 'a strictly better safe alternative should dominate the planner choice');
assert.deepEqual(first.dominators, [1]);
assert.ok(first.paretoFrontTargetOffsets.includes(1));
assert.deepEqual(first, second, 'candidate rollouts must be deterministic');
assert.ok(first.candidates.every(candidate => candidate.plannerSafe));
assert.ok(first.candidates.every(candidate => Number.isFinite(candidate.steeringEffort)));
assert.throws(() => evaluateCandidateRollouts({}), /complete candidate diagnostic/);
assert.throws(() => evaluateCandidateRollouts(diagnostic, { fixedStep: 0 }), /fixedStep/);

console.log('NPC candidate rollout checks passed.');
