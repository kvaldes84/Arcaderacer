import assert from 'node:assert/strict';
import {
  parseCandidatePolicyComparisonArgs,
  runCandidatePolicyComparison
} from '../training/npc-headless/compare-candidate-policy.js';

const options = parseCandidatePolicyComparisonArgs([
  '--seeds=11,12',
  '--difficulties=NORMAL',
  '--environments=0',
  '--scenarios=dense-traffic',
  '--seconds=8',
  '--output=artifacts/paired.jsonl',
  '--candidate-cost-limit=20',
  '--candidate-mode=offroad',
  '--candidate-cooldown=2',
  '--candidate-min-predicted-offroad=0.63'
]);
assert.deepEqual(options.seeds, [11, 12]);
assert.equal(options.candidateCostLimit, 20);
assert.equal(options.candidateMode, 'offroad');
assert.equal(options.candidateCooldownSeconds, 2);
assert.equal(options.candidateMinPredictedOffroadSeconds, 0.63);
assert.equal(options.output, 'artifacts/paired.jsonl');
assert.throws(() => parseCandidatePolicyComparisonArgs(['--candidate-cost-limit=-1']), /non-negative/);

let calls = 0;
const runEpisode = args => {
  calls++;
  const treatment = args.candidateOverrideCostLimit !== undefined;
  if (treatment) {
    assert.equal(args.candidateOverrideMode, 'offroad');
    assert.equal(args.candidateOverrideCooldownSeconds, 2);
    assert.equal(args.candidateOverrideMinPredictedOffroadSeconds, 0.63);
  }
  return {
    simulatedSeconds: 8,
    finishedEarly: false,
    candidateOverrideCount: treatment ? 5 : 0,
    npcTrafficContactCount: treatment ? 1 : 2,
    npcTrafficCollisionEvents: treatment ? 1 : 2,
    npcPlayerContactEvents: 0,
    npcBarrierImpactCount: treatment ? 0 : 1,
    npcOffroadSeconds: treatment ? 0.5 : 1,
    npcAverageSpeed: treatment ? 40 : 39,
    npcTotalDistance: treatment ? 100 : 98
  };
};
const result = runCandidatePolicyComparison(options, { runEpisode });
assert.equal(result.pairCount, 2);
assert.equal(calls, 4);
assert.equal(result.pairs[0].treatment.candidateOverrideCount, 5);
assert.equal(result.pairs[0].deltas.npcTrafficContactCount, -1);
assert.equal(result.pairs[0].deltas.npcOffroadSeconds, -0.5);
console.log('NPC candidate policy comparison checks passed.');
