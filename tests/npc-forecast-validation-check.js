import assert from 'node:assert/strict';
import { parseNpcCollectionArgs } from '../training/npc-headless/collect-expert.js';
import {
  createPendingForecastValidation,
  advancePendingForecastValidations
} from '../training/npc-headless/forecast-validation.js';

const diagnostic = {
  ego: { distance: 0, speed: 0 },
  forecastFrames: [
    { time: 0, traffic: [{ id: 'traffic-1', longitudinal: 10, lateral: 2.5 }], racers: [] },
    { time: 0.1, traffic: [{ id: 'traffic-1', longitudinal: 10, lateral: 2 }], racers: [] }
  ]
};
const context = { racerId: 'npc-1', seed: 7 };
const pending = [createPendingForecastValidation(diagnostic, context, 0)];
const completed = [];
const sim = {
  racers: [{ id: 'npc-1', alive: true, distance: 0, lateral: 0 }],
  traffic: [{ id: 'traffic-1', z: 10, lane: 2.5 }]
};
assert.equal(advancePendingForecastValidations(pending, sim, 0, item => completed.push(item)), 0);
sim.traffic[0].lane = 2.5;
assert.equal(advancePendingForecastValidations(pending, sim, 0.1, item => completed.push(item)), 1);
assert.equal(pending.length, 0);
assert.equal(completed.length, 1);
assert.equal(completed[0].forecastFramesCompared, 2);
assert.equal(completed[0].actorObservationCount, 2);
assert.equal(completed[0].missingActorCount, 0);
assert.equal(completed[0].traffic.meanAbsLongitudinalError, 0);
assert.equal(completed[0].traffic.meanAbsLateralError, 0.25);
assert.equal(completed[0].combined.meanAbsLateralError, 0.25);
assert.equal(completed[0].byHorizon['0-0.5s'].traffic.meanAbsLateralError, 0.25);
assert.equal(completed[0].trafficResetActorCount, 0);
assert.equal(completed[0].trafficResetSamplesSkipped, 0);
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
