import assert from 'node:assert/strict';
import { readFileSync, writeFileSync } from 'node:fs';
import { createNpcNeuralPolicy } from '../npc-neural/inference.js';
import { runNpcNeuralPairedComparison, runNpcNeuralScenario } from './neural-shadow.js';
import { runNpcHeadlessScenario } from './simulation.js';

const args = Object.fromEntries(process.argv.slice(2).map(value => {
  const index = value.indexOf('=');
  return index > 0 ? [value.slice(0, index), value.slice(index + 1)] : [value, true];
}));
if (!args['--model']) throw new Error('usage: node training/npc-headless/neural-benchmark.js --model=path [--mode=shadow|candidate] [--seeds=101,202] [--seconds=30]');
const policy = createNpcNeuralPolicy(JSON.parse(readFileSync(args['--model'], 'utf8')));
const mode = args['--mode'] || 'paired';
const seconds = Number(args['--seconds'] || 30);
const difficulty = args['--difficulty'] || 'NORMAL';
if (!Number.isFinite(seconds) || seconds <= 0 || seconds > 300) {
  throw new RangeError('--seconds must be > 0 and <= 300');
}
const validateSeeds = seeds => {
  if (!seeds.length || seeds.some(seed => !Number.isInteger(seed) || seed < 0) ||
      new Set(seeds).size !== seeds.length) {
    throw new RangeError('--seeds must be a non-empty list of unique non-negative integers');
  }
};
let result;
if (mode === 'shadow') {
  const seeds = String(args['--seeds'] || '101,202').split(',').map(Number);
  validateSeeds(seeds);
  const runs = seeds.map(seed => {
    const baseline = runNpcHeadlessScenario({ seed, seconds, difficulty });
    const shadow = runNpcNeuralScenario({ policy, seed, seconds, difficulty, mode: 'shadow' });
    assert.deepEqual(shadow.metrics, baseline.metrics,
      'shadow mode changed baseline gameplay metrics for seed ' + seed);
    assert.deepEqual(shadow.determinismSnapshot, baseline.determinismSnapshot,
      'shadow mode changed baseline determinism snapshot for seed ' + seed);
    return { seed, baselineParity: true, metrics: shadow.metrics, neural: shadow.neural };
  });
  result = { mode, baselineParityVerified: true, runs };
} else {
  const seeds = String(args['--seeds'] || '101,202,303,404').split(',').map(Number);
  validateSeeds(seeds);
  const maxCostDelta = Number(args['--max-cost-delta'] ?? 0.05);
  const maxTtcLoss = Number(args['--max-ttc-loss'] ?? 0);
  const maxOffsetDelta = Number(args['--max-offset-delta'] ?? 0.5);
  if (![maxCostDelta, maxTtcLoss, maxOffsetDelta].every(value => Number.isFinite(value) && value >= 0)) {
    throw new RangeError('candidate tolerances must be finite non-negative numbers');
  }
  result = runNpcNeuralPairedComparison({
    policy, seeds, seconds, difficulty, maxCostDelta, maxTtcLoss, maxOffsetDelta
  });
  const traceSeeds = String(args['--trace-seeds'] || '').split(',').filter(Boolean).map(Number);
  if (traceSeeds.length) {
    validateSeeds(traceSeeds);
    if (traceSeeds.some(seed => !seeds.includes(seed))) {
      throw new RangeError('--trace-seeds must be included in the paired --seeds list');
    }
    result.traceRuns = traceSeeds.map(seed =>
      runNpcNeuralScenario({
        policy, seed, seconds, difficulty, mode: 'candidate',
        maxCostDelta, maxTtcLoss, maxOffsetDelta, traceDecisions: true
      })
    );
  }
}
const output = JSON.stringify(result, null, 2);
if (args['--output']) writeFileSync(args['--output'], output + '\n');
console.log(output);
