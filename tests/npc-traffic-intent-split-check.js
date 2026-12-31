import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {
  NPC_TRAFFIC_INTENT_SEED_SPLITS,
  splitTrafficIntentDataset,
  trafficIntentSplitForSeed
} from '../training/npc-intent/split.js';
import {
  NPC_TRAFFIC_INTENT_DATASET_VERSION,
  NPC_TRAFFIC_INTENT_BASELINE_PREDICTOR_VERSION,
  NPC_TRAFFIC_INTENT_INPUT_FEATURES,
  NPC_TRAFFIC_INTENT_SCHEMA_VERSION
} from '../training/npc-intent/observation.js';

assert.equal(trafficIntentSplitForSeed(2303), 'train');
assert.equal(trafficIntentSplitForSeed(2101), 'validation');
assert.equal(trafficIntentSplitForSeed(2202), 'test');
assert.throws(() => trafficIntentSplitForSeed(9999), /not assigned/);

const directory = fs.mkdtempSync(path.join(os.tmpdir(), 'npc-intent-split-'));
const input = path.join(directory, 'all.jsonl');
const output = path.join(directory, 'splits');
const records = Object.values(NPC_TRAFFIC_INTENT_SEED_SPLITS).flat().map(seed => ({
  datasetVersion: NPC_TRAFFIC_INTENT_DATASET_VERSION,
  baselinePredictorVersion: NPC_TRAFFIC_INTENT_BASELINE_PREDICTOR_VERSION,
  observationSchemaVersion: NPC_TRAFFIC_INTENT_SCHEMA_VERSION,
  inputFeatureCount: NPC_TRAFFIC_INTENT_INPUT_FEATURES,
  episode: { seed, scenarioFamily: 'baseline' },
  labels: { intent: 'stay' }
}));
fs.writeFileSync(input, records.map(record => JSON.stringify(record)).join('\n') + '\n');

const report = await splitTrafficIntentDataset(input, output);
assert.equal(report.counts.train.sampleCount, 6);
assert.equal(report.counts.validation.sampleCount, 3);
assert.equal(report.counts.test.sampleCount, 3);
assert.deepEqual(Object.keys(report.counts.train.seeds).map(Number).sort((a, b) => a - b),
  [...NPC_TRAFFIC_INTENT_SEED_SPLITS.train].sort((a, b) => a - b));
assert.equal(fs.readFileSync(path.join(output, 'train.jsonl'), 'utf8').trim().split('\n').length, 6);
assert.equal(fs.readFileSync(path.join(output, 'validation.jsonl'), 'utf8').trim().split('\n').length, 3);
assert.equal(fs.readFileSync(path.join(output, 'test.jsonl'), 'utf8').trim().split('\n').length, 3);

fs.rmSync(directory, { recursive: true, force: true });
console.log('NPC traffic intent seed split checks passed.');
