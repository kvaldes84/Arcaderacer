import { readFileSync, writeFileSync } from 'node:fs';
import { createNpcNeuralPolicy } from '../npc-neural/inference.js';
import { runNpcNeuralPairedComparison, runNpcNeuralScenario } from './neural-shadow.js';

const args = Object.fromEntries(process.argv.slice(2).map(value => {
  const index = value.indexOf('=');
  return index > 0 ? [value.slice(0, index), value.slice(index + 1)] : [value, true];
}));
if (!args['--model']) throw new Error('usage: node training/npc-headless/neural-benchmark.js --model=path [--mode=shadow|candidate] [--seeds=101,202] [--seconds=30]');
const policy = createNpcNeuralPolicy(JSON.parse(readFileSync(args['--model'], 'utf8')));
const mode = args['--mode'] || 'paired';
const seconds = Number(args['--seconds'] || 30);
const difficulty = args['--difficulty'] || 'NORMAL';
let result;
if (mode === 'shadow') {
  const seeds = String(args['--seeds'] || '101,202').split(',').map(Number);
  result = { mode, runs: seeds.map(seed => runNpcNeuralScenario({ policy, seed, seconds, difficulty, mode: 'shadow' })) };
} else {
  const seeds = String(args['--seeds'] || '101,202,303,404').split(',').map(Number);
  result = runNpcNeuralPairedComparison({
    policy, seeds, seconds, difficulty,
    maxCostDelta: Number(args['--max-cost-delta'] ?? 0.05),
    maxTtcLoss: Number(args['--max-ttc-loss'] ?? 0),
    maxOffsetDelta: Number(args['--max-offset-delta'] ?? 0.5)
  });
}
const output = JSON.stringify(result, null, 2);
if (args['--output']) writeFileSync(args['--output'], output + '\n');
console.log(output);
