import assert from 'node:assert/strict';
import { parseNpcCollectionArgs } from '../training/npc-headless/collect-expert.js';
import {
  createPendingForecastValidation,
  advancePendingForecastValidations
} from '../training/npc-headless/forecast-validation.js';

const diagnostic = {
  ego: { distance: 0 },
  forecastFrames: [
    { time: 0, traffic: [], racers: [] },
    { time: 0.1, traffic: [{ id: 'traffic-1', longitudinal: 10, lateral: 2 }], racers: [] },
    { time: 0.2, traffic: [{ id: 'traffic-1', longitudinal: 10, lateral: 2.5 }], racers: [] }
  ]
};
const context = { racerId: 'npc-1', seed: 7 };
const pending = [createPendingForecastValidation(diagnostic, context, 0)];
const completed = [];
const sim = {
  racers: [{ id: 'npc-1', alive: true, distance: 1, lateral: 0 }],
  traffic: [{ id: 'traffic-1', z: 11, lane: 2.5 }]
};
assert.equal(advancePendingForecastValidations(pending, sim, 0.1, item => completed.push(item)), 0);
sim.racers[0].distance = 2;
sim.traffic[0].z = 12;
sim.traffic[0].lane = 2.5;
assert.equal(advancePendingForecastValidations(pending, sim, 0.2, item => completed.push(item)), 1);
assert.equal(pending.length, 0);
assert.equal(completed.length, 1);
assert.equal(completed[0].forecastFramesCompared, 2);
assert.equal(completed[0].actorObservationCount, 2);
assert.equal(completed[0].missingActorCount, 0);
assert.equal(completed[0].meanAbsLongitudinalError, 0);
assert.equal(completed[0].meanAbsLateralError, 0.5);
assert.throws(() => createPendingForecastValidation({}, context, 0), /forecast diagnostic/);
const parsed = parseNpcCollectionArgs([
  '--seeds=7', '--difficulties=NORMAL', '--environments=0',
  '--scenarios=baseline', '--seconds=8',
  '--forecast-validation-output=artifacts/forecast.jsonl',
  '--forecast-validation-every=4'
]);
assert.equal(parsed.forecastValidationOutput, 'artifacts/forecast.jsonl');
assert.equal(parsed.forecastValidationEvery, 4);
assert.throws(() => parseNpcCollectionArgs([
  '--forecast-validation-output=artifacts/forecast.jsonl',
  '--forecast-validation-every=0'
]), /positive integer/);

console.log('NPC forecast validation checks passed.');
