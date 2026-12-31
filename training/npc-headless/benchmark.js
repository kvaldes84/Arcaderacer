import { runNpcHeadlessScenario } from './simulation.js';
const option = (name, fallback) => { const prefix = '--' + name + '='; const arg = process.argv.find(value => value.startsWith(prefix)); return arg ? arg.slice(prefix.length) : fallback; };
const seconds = Number(option('seconds', '30'));
const seeds = option('seeds', '101,202,303,404,505').split(',').map(value => Number(value.trim()));
if (!Number.isFinite(seconds) || seconds <= 0 || seconds > 300 || !seeds.length || seeds.some(seed => !Number.isInteger(seed) || seed < 0)) throw new Error('Usage: node training/npc-headless/benchmark.js --seconds=30 --seeds=101,202');
const results = seeds.map(seed => { const { determinismSnapshot, ...summary } = runNpcHeadlessScenario({ seed, seconds }); return summary; });
const mean = key => results.reduce((sum, result) => sum + result.metrics[key], 0) / results.length;
console.log(JSON.stringify({ schemaVersion: 1, purpose: 'production NPC baseline; no learned policy', scenarioCount: results.length, requestedSecondsPerScenario: seconds,
  aggregate: { brakeSampleRate: Number(mean('brakeSampleRate').toFixed(6)), offroadSampleRate: Number(mean('offroadSampleRate').toFixed(6)),
    barrierImpacts: results.reduce((sum, result) => sum + result.metrics.barrierImpacts, 0),
    trafficCollisions: results.reduce((sum, result) => sum + result.metrics.trafficCollisions, 0),
    trafficVehicleContacts: results.reduce((sum, result) => sum + result.metrics.trafficVehicleContacts, 0),
    trafficCollisionsPer1000NpcKm: Number(mean('trafficCollisionsPer1000NpcKm').toFixed(4)) }, scenarios: results }, null, 2));
