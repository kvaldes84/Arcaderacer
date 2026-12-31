import assert from 'node:assert/strict';
import { CONFIG } from '../src/config.js';
import { createNpcObservation, NPC_OBSTACLE_FEATURES } from '../training/npc-headless/observation.js';
import {
  NPC_SCENARIO_FAMILIES,
  collectNpcExpertEpisode,
  parseNpcCollectionArgs
} from '../training/npc-headless/collect-expert.js';

const collect = scenarioFamily => {
  const samples = [];
  const summary = collectNpcExpertEpisode({
    seed: 901,
    seconds: 5,
    difficulty: 'NORMAL',
    environmentIndex: 2,
    scenarioFamily,
    onSample: record => samples.push(record)
  });
  return { summary, samples };
};

for (const scenarioFamily of NPC_SCENARIO_FAMILIES) {
  const first = collect(scenarioFamily);
  const second = collect(scenarioFamily);
  assert.ok(first.summary.sampleCount > 0, scenarioFamily + ' should generate expert decisions');
  assert.equal(first.summary.sampleCount, first.samples.length);
  assert.equal(Object.values(first.summary.personalityCounts).reduce((sum, count) => sum + count, 0), first.summary.sampleCount);
  assert.ok(first.summary.clampedTargetCount >= 0 && first.summary.clampedTargetCount <= first.summary.sampleCount);
  assert.ok(first.summary.clampedTargetRate >= 0 && first.summary.clampedTargetRate <= 1);
  assert.deepEqual(second, first, scenarioFamily + ' collection must be deterministic');
  assert.ok(first.samples.every(record =>
    record.datasetVersion === 5 &&
    record.observationSchemaVersion === 2 &&
    record.actionSchemaVersion === 2 &&
    record.episode.scenarioFamily === scenarioFamily &&
    record.observation.egoFeatures.every(Number.isFinite) &&
    record.observation.obstacleFeatures.flat().every(Number.isFinite) &&
    ['follow', 'pass', 'defend', 'yield'].includes(record.action.maneuver) &&
    Math.abs(record.action.preferredTargetOffsetFraction) <= 1 &&
    typeof record.action.targetWasClamped === 'boolean' &&
    Number.isFinite(record.expertDiagnostics.rawTargetOffsetFraction) &&
    record.expertDiagnostics.targetWasClamped === record.action.targetWasClamped
  ));
}

const npc = {
  id: 'npc-history-test', distance: 100, lateral: 0, alive: true,
  halfWidth: 1.1, halfLength: 2.2,
  aiProfile: { personality: 'balanced', reactionDelay: 0.2 },
  driver: { targetOffset: 0, passTargetId: null, passOffset: null },
  physics: { speed: 50, steer: 0, lateralVelocity: 0 }
};
const player = {
  id: 'player-history-test', distance: 90, lateral: 1, alive: true, isPlayer: true,
  halfWidth: 1.1, halfLength: 2.2,
  physics: { speed: 52, steer: 0.8, lateralVelocity: 4 }
};
const traffic = {
  id: 'traffic-history-test', z: 120, distance: 120, lane: 3, lateral: 3, active: true,
  halfWidth: 1.1, halfLength: 2.2, speed: 40,
  driver: { targetOffset: 3 },
  physics: { speed: 40, steer: 0.2, lateralVelocity: 2 }
};
const historyByActorId = new Map([
  [player.id, { steer: -0.8, lateralVelocity: -2 }],
  [traffic.id, { steer: -0.4, lateralVelocity: -1 }]
]);
const temporalState = {
  racer: npc, driver: npc.driver, racers: [player], traffic: [traffic],
  curvature: 0, historyByActorId
};
const firstTemporalObservation = createNpcObservation(temporalState);
const steerDeltaIndex = NPC_OBSTACLE_FEATURES.indexOf('steerDeltaFraction');
const lateralDeltaIndex = NPC_OBSTACLE_FEATURES.indexOf('lateralVelocityDeltaFraction');
const playerRow = firstTemporalObservation.obstacleFeatures.find(row => row[3] === 1);
const trafficRow = firstTemporalObservation.obstacleFeatures.find(row => row[1] === 1);
assert.ok(playerRow && trafficRow, 'temporal features should retain player and traffic actors');
assert.ok(Math.abs(playerRow[steerDeltaIndex] - 0.8) < 1e-6);
assert.ok(Math.abs(playerRow[lateralDeltaIndex] - 6 / CONFIG.CAR.MAX_LATERAL_SPEED) < 1e-6);
assert.ok(Math.abs(trafficRow[steerDeltaIndex] - 0.3) < 1e-6);
assert.ok(Math.abs(trafficRow[lateralDeltaIndex] - 3 / CONFIG.CAR.MAX_LATERAL_SPEED) < 1e-6);
const secondTemporalObservation = createNpcObservation(temporalState);
const secondPlayerRow = secondTemporalObservation.obstacleFeatures.find(row => row[3] === 1);
assert.equal(secondPlayerRow[steerDeltaIndex], 0);
assert.equal(secondPlayerRow[lateralDeltaIndex], 0);

const parsed = parseNpcCollectionArgs([
  '--seeds=7,8', '--seconds=12', '--difficulties=EASY,HARD',
  '--environments=0,4', '--scenarios=baseline,player-feint', '--output=/tmp/out.jsonl'
]);
assert.deepEqual(parsed, {
  seeds: [7, 8], seconds: 12, difficulties: ['EASY', 'HARD'],
  environments: [0, 4], scenarios: ['baseline', 'player-feint'], output: '/tmp/out.jsonl'
});
assert.throws(() => parseNpcCollectionArgs(['--seeds=-1']), /non-negative integers/);
assert.throws(() => parseNpcCollectionArgs(['--scenarios=unknown']), /invalid scenario/);
const personalityCoverage = new Set();
for (const seed of [101, 102, 103, 104, 105, 106]) {
  const summary = collectNpcExpertEpisode({ seed, seconds: 2, environmentIndex: 0, scenarioFamily: 'baseline' });
  for (const [personality, count] of Object.entries(summary.personalityCounts)) {
    if (count > 0) personalityCoverage.add(personality);
  }
}
assert.equal(personalityCoverage.size, 6, 'expert collection must cover all six NPC personalities across deterministic episodes');
console.log('NPC expert data collection checks passed.');
