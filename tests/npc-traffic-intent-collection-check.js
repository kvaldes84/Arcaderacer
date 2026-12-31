import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {
  collectTrafficIntentEpisode,
  createTrafficBaselinePredictions,
  parseTrafficIntentCollectionArgs
} from '../training/npc-intent/collect.js';
import { validateTrafficIntentDataset } from '../training/npc-intent/validate.js';
import {
  createTrafficIntentLabels,
  flattenTrafficIntentObservation,
  NPC_TRAFFIC_INTENT_BASELINE_PREDICTOR_VERSION,
  NPC_TRAFFIC_INTENT_CLASSES,
  NPC_TRAFFIC_INTENT_INPUT_FEATURES
} from '../training/npc-intent/observation.js';
import { NPC_SCENARIO_FAMILIES } from '../training/npc-headless/scenario-runtime.js';
import { createRacerLateralProjector } from '../src/ai/NpcTrajectoryPredictor.js';

const baselineActor = {
  lateral: -2.5,
  halfWidth: 1.25,
  vehicleWidth: 2.5,
  physics: { speed: 44, steer: 0.18, lateralVelocity: 0.42, spin: 0.08 },
  driver: { targetOffset: 2.5, profile: { reactionGain: 0.23 } },
  aiProfile: { reactionGain: 0.23 }
};
const baselinePredictions = createTrafficBaselinePredictions(baselineActor);
for (const horizon of [0.5, 1.0, 1.5]) {
  const projector = createRacerLateralProjector({
    ...baselineActor,
    planningTargetOffset: baselineActor.driver.targetOffset,
    planningReactionGain: baselineActor.aiProfile.reactionGain
  });
  const key = horizon.toFixed(1);
  assert.ok(Math.abs(baselinePredictions[key] -
    (projector(horizon) - baselineActor.lateral)) < 1e-10,
  'each horizon must start from the same t=0 state and projector step grid');
}

function collect(scenarioFamily) {
  const samples = [];
  const summary = collectTrafficIntentEpisode({
    seed: 901,
    seconds: 5,
    difficulty: 'NORMAL',
    environmentIndex: 2,
    scenarioFamily,
    sampleIntervalSeconds: 0.2,
    onSample: sample => samples.push(sample)
  });
  return { summary, samples };
}

for (const scenarioFamily of NPC_SCENARIO_FAMILIES) {
  const first = collect(scenarioFamily);
  const second = collect(scenarioFamily);
  assert.ok(first.summary.sampleCount > 0, scenarioFamily + ' should produce traffic intent samples');
  assert.equal(first.summary.sampleCount, first.samples.length);
  assert.equal(Object.values(first.summary.intentCounts).reduce((sum, count) => sum + count, 0),
    first.summary.sampleCount);
  assert.ok(first.summary.resetExcludedCount >= 0);
  assert.ok(first.summary.incompleteExcludedCount >= 0);
  assert.deepEqual(second, first, scenarioFamily + ' collection must be deterministic');

  for (const sample of first.samples) {
    assert.equal(sample.datasetVersion, 4);
    assert.equal(sample.baselinePredictorVersion, NPC_TRAFFIC_INTENT_BASELINE_PREDICTOR_VERSION);
    assert.equal(sample.observationSchemaVersion, 3);
    assert.equal(sample.inputFeatureCount, NPC_TRAFFIC_INTENT_INPUT_FEATURES);
    for (const horizon of ['0.5', '1.0', '1.5']) assert.ok(Number.isFinite(sample.baselinePrediction[horizon]));
    assert.ok(NPC_TRAFFIC_INTENT_CLASSES.includes(sample.labels.intent));
    assert.equal(sample.labels.intentSchemaVersion, 3);
    assert.equal(sample.observation.egoFeatures.length, 22);
    assert.equal(sample.observation.obstacleFeatures.length, 12);
    assert.ok(sample.observation.obstacleFeatures.every(row => row.length === 14));
    assert.equal(flattenTrafficIntentObservation(sample.observation).length, NPC_TRAFFIC_INTENT_INPUT_FEATURES);
    for (const horizon of ['0.5', '1.0', '1.5']) {
      assert.ok(Number.isFinite(sample.labels.horizons[horizon].deltaLateral));
      assert.ok(Number.isFinite(sample.labels.horizons[horizon].deltaLateralFraction));
    }
  }
}

assert.equal(createTrafficIntentLabels(0, { '0.5': 0.2, '1.0': 0.64, '1.5': -0.4 }).intent, 'stay');
assert.equal(createTrafficIntentLabels(0, { '0.5': 0.2, '1.0': -0.65, '1.5': -2 }).intent, 'left');
assert.equal(createTrafficIntentLabels(0, { '0.5': 0.2, '1.0': 0.65, '1.5': 2 }).intent, 'right');

const validationDirectory = fs.mkdtempSync(path.join(os.tmpdir(), 'npc-intent-validation-'));
const validationPath = path.join(validationDirectory, 'sample.jsonl');
const validationSample = collect('traffic-lane-change').samples[0];
fs.writeFileSync(validationPath, JSON.stringify(validationSample) + '\n');
const validation = await validateTrafficIntentDataset(validationPath);
assert.equal(validation.valid, true);
assert.equal(validation.sampleCount, 1);
assert.equal(validation.datasetVersion, 4);
assert.equal(validation.baselinePredictorVersion, NPC_TRAFFIC_INTENT_BASELINE_PREDICTOR_VERSION);
assert.ok(Number.isFinite(validation.baselinePredictionMae['1.0']));
assert.ok(Number.isFinite(validation.velocityExtrapolationMae['1.0']));
assert.ok(validation.baselineIntentAccuracy >= 0 && validation.baselineIntentAccuracy <= 1);
fs.rmSync(validationDirectory, { recursive: true, force: true });

const parsed = parseTrafficIntentCollectionArgs([
  '--seeds=7,8', '--seconds=12', '--difficulties=EASY,HARD',
  '--environments=0,4', '--scenarios=baseline,player-feint',
  '--sampleInterval=0.25', '--output=/tmp/traffic-intent.jsonl'
]);
assert.deepEqual(parsed, {
  seeds: [7, 8],
  difficulties: ['EASY', 'HARD'],
  environments: [0, 4],
  scenarios: ['baseline', 'player-feint'],
  seconds: 12,
  sampleIntervalSeconds: 0.25,
  output: '/tmp/traffic-intent.jsonl'
});

assert.throws(() => parseTrafficIntentCollectionArgs(['--seeds=7,7']), /unique/);
assert.throws(() => parseTrafficIntentCollectionArgs(['--sampleInterval=0.01']), /sampleInterval/);

console.log('NPC traffic intent collection checks passed.');
