import assert from 'node:assert/strict';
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
