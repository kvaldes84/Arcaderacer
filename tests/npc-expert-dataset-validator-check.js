import assert from 'node:assert/strict';
import { collectNpcExpertEpisode } from '../training/npc-headless/collect-expert.js';
import {
  NPC_DATASET_SPLITS,
  getNpcDatasetSplit,
  validateNpcExpertRecord
} from '../training/npc-headless/validate-dataset.js';

assert.equal(getNpcDatasetSplit(101), 'train');
assert.equal(getNpcDatasetSplit(505), 'validation');
assert.equal(getNpcDatasetSplit(404), 'test');
assert.equal(getNpcDatasetSplit(999), null);
assert.deepEqual(NPC_DATASET_SPLITS, {
  train: [101, 202, 303, 606],
  validation: [505, 808],
  test: [404, 707]
});

const samples = [];
collectNpcExpertEpisode({
  seed: 101, seconds: 3, difficulty: 'HARD', environmentIndex: 3,
  scenarioFamily: 'dense-traffic', onSample: record => samples.push(record)
});
assert.ok(samples.length > 0);
for (const record of samples) {
  const result = validateNpcExpertRecord(record);
  assert.equal(result.split, 'train');
  assert.ok(['cautious', 'balanced', 'aggressive', 'defensive', 'technical', 'opportunistic'].includes(result.personality));
}
const invalid = structuredClone(samples[0]);
invalid.expertDiagnostics.rawTargetOffsetFraction += 0.1;
assert.throws(() => validateNpcExpertRecord(invalid), /inconsistent raw-target diagnostics/);
const invalidShape = structuredClone(samples[0]);
invalidShape.observation.obstacleFeatures[0].push(1);
assert.throws(() => validateNpcExpertRecord(invalidShape), /invalid obstacle feature row/);
console.log('NPC expert dataset validation checks passed.');
