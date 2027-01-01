import assert from 'node:assert/strict';
import {
  extractOutcomeWindow,
  runSingleDecisionCandidateComparison,
  selectCandidateForTarget
} from '../training/npc-headless/compare-candidate-decisions.js';

const steps = [
  { time: 0.1, npcTrafficContactCount: 0, npcTrafficCollisionEvents: 0, npcPlayerContactEvents: 0, npcBarrierImpactCount: 0, npcOffroadSeconds: 0, npcSpeedDistance: 4, npcActiveTime: 0.1, npcTotalDistance: 4 },
  { time: 0.2, npcTrafficContactCount: 0, npcTrafficCollisionEvents: 1, npcPlayerContactEvents: 0, npcBarrierImpactCount: 0, npcOffroadSeconds: 0.01, npcSpeedDistance: 8, npcActiveTime: 0.2, npcTotalDistance: 8 },
  { time: 0.7, npcTrafficContactCount: 0, npcTrafficCollisionEvents: 1, npcPlayerContactEvents: 0, npcBarrierImpactCount: 0, npcOffroadSeconds: 0.02, npcSpeedDistance: 28, npcActiveTime: 0.7, npcTotalDistance: 28 },
  { time: 1.2, npcTrafficContactCount: 0, npcTrafficCollisionEvents: 2, npcPlayerContactEvents: 1, npcBarrierImpactCount: 1, npcOffroadSeconds: 0.03, npcSpeedDistance: 48, npcActiveTime: 1.2, npcTotalDistance: 48 }
];
const window = extractOutcomeWindow(steps, 0.2, 1);
assert.equal(window.startTime, 0.1);
assert.equal(window.endTime, 1.2);
assert.equal(window.npcTrafficCollisionEvents, 2);
assert.equal(window.npcAverageSpeed, 40);
assert.equal(extractOutcomeWindow(steps, 2, 1), null);

const evaluation = {
  plannerChoice: { collisionCount: 2, offroadSeconds: 0.2 },
  plannerChoiceSafetyDominated: true,
  safetyDominators: [{
    targetOffset: 1.5, plannerCostDelta: 2,
    collisionCount: 1, offroadSeconds: 0.2,
    overrideReason: 'predicted-contact-reduction'
  }]
};
const modeEvaluation = {
  plannerChoice: { collisionCount: 2, offroadSeconds: 0.2 },
  plannerChoiceSafetyDominated: true,
  safetyDominators: [
    { targetOffset: 1, plannerCostDelta: 2, collisionCount: 1, offroadSeconds: 0.2 },
    { targetOffset: 2, plannerCostDelta: 3, collisionCount: 2, offroadSeconds: 0.1 }
  ]
};
assert.equal(selectCandidateForTarget(modeEvaluation, 'contact', 20).targetOffset, 1);
assert.equal(selectCandidateForTarget(modeEvaluation, 'offroad', 20, 0.1).targetOffset, 2);
assert.equal(selectCandidateForTarget(modeEvaluation, 'offroad', 20), null, 'offroad selection must require the absolute risk threshold');
assert.equal(selectCandidateForTarget(modeEvaluation, 'offroad', 2), null);

const context = { racerId: 'npc-1', decisionIndex: 5, simulationTimeSeconds: 0.2 };
const options = {
  seeds: [7], difficulties: ['NORMAL'], environments: [0],
  scenarios: ['dense-traffic'], seconds: 3, output: 'unused.jsonl',
  candidateCostLimit: 20
};
const runEpisode = args => {
  if (args.onCandidateEvaluation) args.onCandidateEvaluation({ context, evaluation, diagnostic: { ego: { lateral: 4, usableHalfWidth: 8 } } });
  const treatment = args.candidateOverrideAt !== undefined;
  const treatmentSteps = steps.map(item => ({
    ...item,
    npcTrafficCollisionEvents: item.time >= 0.2 ? item.npcTrafficCollisionEvents - 1 : item.npcTrafficCollisionEvents
  }));
  return {
    candidateOverrideCount: treatment ? 1 : 0,
    candidateOverrideAppliedAt: treatment ? { ...context, targetOffset: 1.5 } : null,
    stepMetrics: treatment ? treatmentSteps : steps
  };
};
const paired = runSingleDecisionCandidateComparison(options, { runEpisode });
assert.equal(paired.pairCount, 1);
assert.equal(paired.targetedPairCount, 1);
assert.equal(paired.successfulOverrideCount, 1);
assert.equal(paired.pairs[0].preDecisionParity, true);
assert.equal(paired.pairs[0].deltas.npcTrafficCollisionEvents, -1);
console.log('NPC single-decision candidate comparison checks passed.');
