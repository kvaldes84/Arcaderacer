import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createNpcNeuralPolicy, predictNpcNeuralPolicy } from '../training/npc-neural/inference.js';

const args = Object.fromEntries(process.argv.slice(2).map(value => {
  const index = value.indexOf('=');
  return index > 0 ? [value.slice(0, index), value.slice(index + 1)] : [value, true];
}));
const modelPath = args['--model'];
const goldenPath = args['--golden'];
if (!modelPath || !goldenPath) throw new Error('usage: node tests/npc-neural-js-inference-check.js --model=... --golden=...');

const model = JSON.parse(readFileSync(modelPath, 'utf8'));
const golden = JSON.parse(readFileSync(goldenPath, 'utf8'));
const policy = createNpcNeuralPolicy(model);
assert.equal(golden.modelId, policy.modelId);
assert.equal(golden.inputFeatureCount, policy.inputFeatureCount);
assert.ok(golden.samples.length > 0);

let maxLogitError = 0;
let maxOffsetError = 0;
for (const sample of golden.samples) {
  const prediction = predictNpcNeuralPolicy(policy, sample.features);
  assert.equal(prediction.logits.length, sample.logits.length);
  for (let i = 0; i < sample.logits.length; i++) {
    maxLogitError = Math.max(maxLogitError, Math.abs(prediction.logits[i] - sample.logits[i]));
  }
  maxOffsetError = Math.max(maxOffsetError,
    Math.abs(prediction.preferredOffsetFraction - sample.preferredOffsetFraction));
}
assert.ok(maxLogitError < 0.0002, 'JS/PyTorch logit parity error: ' + maxLogitError);
assert.ok(maxOffsetError < 0.0001, 'JS/PyTorch corridor parity error: ' + maxOffsetError);
console.log('NPC neural JS inference parity passed for ' + golden.samples.length +
  ' observations (max logit error ' + maxLogitError + ', max offset error ' + maxOffsetError + ').');
