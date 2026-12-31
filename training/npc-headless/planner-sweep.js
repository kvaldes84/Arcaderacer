import { mkdirSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { runNpcHeadlessScenario } from './simulation.js';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../');
const args = Object.fromEntries(process.argv.slice(2).map(item => {
  const index = item.indexOf('=');
  if (!item.startsWith('--') || index < 3) throw new TypeError('Expected --name=value: ' + item);
  return [item.slice(2, index), item.slice(index + 1)];
}));
const output = path.resolve(root, args.output ?? 'artifacts/npc-planner-sweep');
const seconds = Number(args.seconds ?? 20);
const tuningSeeds = (args['tuning-seeds'] ?? '6101,6102,6103,6104,6105,6106,6107,6108').split(',').map(Number);
const validationSeeds = (args['validation-seeds'] ?? '6201,6202,6203,6204,6205,6206,6207,6208').split(',').map(Number);
const environments = [0, 1, 2, 3, 4];
const scenarios = ['baseline', 'traffic-lane-change', 'dense-traffic', 'player-feint'];
const difficulties = ['NORMAL'];
const scales = [0.85, 1, 1.15];
const parameterNames = ['racingLinePenalty', 'minTtc', 'passLookahead'];
const defaults = { racingLinePenalty: 0.22, minTtc: 0.8, passLookahead: 58 };

if (!Number.isFinite(seconds) || seconds <= 0 || seconds > 300) throw new RangeError('seconds must be in (0, 300]');
for (const [name, seeds] of [['tuning', tuningSeeds], ['validation', validationSeeds]]) {
  if (!seeds.length || seeds.some(seed => !Number.isInteger(seed) || seed < 0) || new Set(seeds).size !== seeds.length) {
    throw new RangeError(name + ' seeds must be unique non-negative integers');
  }
}
if (tuningSeeds.some(seed => validationSeeds.includes(seed))) throw new Error('tuning and validation seeds must be disjoint');

const fitness = result => {
  const m = result.metrics;
  return m.distanceKm * 100 + result.activeNpcRatio * 20
    - m.trafficCollisions * 100 - m.barrierImpacts * 20
    - m.trafficVehicleContacts * 8 - m.offroadSampleRate * 250
    - m.brakeSampleRate * 10 - m.stoppedSampleRate * 25
    - m.nearEdgeSampleRate * 25 - m.spinSampleRate * 25;
};
const casesFor = seeds => seeds.flatMap(seed =>
  environments.flatMap(environmentIndex => scenarios.flatMap(scenarioFamily =>
    difficulties.map(difficulty => ({ seed, environmentIndex, scenarioFamily, difficulty })))));
const runCases = (seeds, plannerOverrides = null) => casesFor(seeds).map(testCase => {
  const result = runNpcHeadlessScenario({ ...testCase, seconds, plannerOverrides });
  return {
    ...testCase,
    fitness: Number(fitness(result).toFixed(6)),
    activeNpcRatio: result.activeNpcRatio,
    metrics: result.metrics,
    simulatedSeconds: result.simulatedSeconds
  };
});
const mean = values => values.reduce((sum, value) => sum + value, 0) / Math.max(1, values.length);
const stddev = values => {
  const avg = mean(values);
  return Math.sqrt(mean(values.map(value => (value - avg) ** 2)));
};
const bySeedDelta = (candidate, baseline, key) => {
  const baselineMap = new Map(baseline.map(run => [
    [run.seed, run.environmentIndex, run.scenarioFamily, run.difficulty].join('|'), run
  ]));
  const clusters = new Map();
  for (const run of candidate) {
    const base = baselineMap.get([run.seed, run.environmentIndex, run.scenarioFamily, run.difficulty].join('|'));
    if (!base) throw new Error('paired baseline case missing');
    const delta = key === 'fitness' ? run.fitness - base.fitness
      : key === 'activeNpcRatio' ? run.activeNpcRatio - base.activeNpcRatio
        : (run.metrics[key] ?? 0) - (base.metrics[key] ?? 0);
    if (!clusters.has(run.seed)) clusters.set(run.seed, []);
    clusters.get(run.seed).push(delta);
  }
  return [...clusters.values()].map(mean);
};
function seededRandom(seed) {
  let state = seed >>> 0;
  return () => {
    state += 0x6D2B79F5;
    let value = state;
    value = Math.imul(value ^ (value >>> 15), value | 1);
    value ^= value + Math.imul(value ^ (value >>> 7), value | 61);
    return ((value ^ (value >>> 14)) >>> 0) / 4294967296;
  };
}
const bootstrap = (clusters, seed) => {
  const random = seededRandom(seed);
  const samples = [];
  for (let i = 0; i < 10000; i++) {
    let sum = 0;
    for (let j = 0; j < clusters.length; j++) sum += clusters[Math.floor(random() * clusters.length)];
    samples.push(sum / clusters.length);
  }
  samples.sort((a, b) => a - b);
  return { mean: Number(mean(clusters).toFixed(6)),
    lower95: Number(samples[Math.floor(samples.length * 0.025)].toFixed(6)),
    upper95: Number(samples[Math.floor(samples.length * 0.975)].toFixed(6)),
    seedClusters: clusters.length };
};
const summarize = runs => {
  const scores = runs.map(run => run.fitness);
  const keys = ['distanceKm', 'trafficCollisions', 'trafficVehicleContacts', 'barrierImpacts',
    'offroadSampleRate', 'brakeSampleRate', 'stoppedSampleRate', 'nearEdgeSampleRate', 'spinSampleRate'];
  return {
    meanFitness: Number(mean(scores).toFixed(6)),
    fitnessStdDev: Number(stddev(scores).toFixed(6)),
    medianFitness: [...scores].sort((a, b) => a - b)[Math.floor(scores.length / 2)],
    meanMetrics: Object.fromEntries(keys.map(key => [key,
      Number(mean(runs.map(run => run.metrics[key] ?? 0)).toFixed(6))])),
    meanActiveNpcRatio: Number(mean(runs.map(run => run.activeNpcRatio)).toFixed(6))
  };
};
const evaluate = (seeds, overrides = null) => {
  const runs = runCases(seeds, overrides);
  return { ...summarize(runs), runs };
};

console.log('Evaluating deterministic planner baseline on tuning seeds...');
const tuningBaseline = evaluate(tuningSeeds);
const grid = [];
for (const racingScale of scales) for (const ttcScale of scales) for (const passScale of scales) {
  grid.push({
    racingLinePenalty: defaults.racingLinePenalty * racingScale,
    minTtc: defaults.minTtc * ttcScale,
    passLookahead: defaults.passLookahead * passScale
  });
}
const tuningResults = [];
for (let index = 0; index < grid.length; index++) {
  const overrides = grid[index];
  const isDefaultConfiguration = parameterNames.every(name => overrides[name] === defaults[name]);
  // The default was already measured as tuningBaseline; reuse it rather than
  // running the identical 160-case matrix a second time.
  const evaluated = isDefaultConfiguration ? tuningBaseline : evaluate(tuningSeeds, overrides);
  tuningResults.push({
    id: index,
    overrides,
    ...summarize(evaluated.runs),
    deltaVsDefault: bootstrap(bySeedDelta(evaluated.runs, tuningBaseline.runs, 'fitness'), 73001 + index)
  });
  if ((index + 1) % 3 === 0) console.log('Planner configurations evaluated:', index + 1, '/', grid.length);
}
tuningResults.sort((a, b) => b.meanFitness - a.meanFitness || a.id - b.id);
const selected = tuningResults[0];
console.log('Tuning complete; selected configuration:', selected.overrides);
console.log('Evaluating selected configuration on untouched validation seeds...');
const validationBaseline = evaluate(validationSeeds);
const validationSelected = evaluate(validationSeeds, selected.overrides);
const safetyKeys = ['trafficCollisions', 'trafficVehicleContacts', 'barrierImpacts',
  'offroadSampleRate', 'stoppedSampleRate', 'nearEdgeSampleRate', 'spinSampleRate'];
const validationComparison = {
  baseline: summarize(validationBaseline.runs),
  selected: summarize(validationSelected.runs),
  fitnessDelta: bootstrap(bySeedDelta(validationSelected.runs, validationBaseline.runs, 'fitness'), 74001),
  safetyDeltas: Object.fromEntries(safetyKeys.map((key, index) => [
    key, bootstrap(bySeedDelta(validationSelected.runs, validationBaseline.runs, key), 74100 + index)
  ])),
  perCase: validationSelected.runs.map(run => {
    const base = validationBaseline.runs.find(item =>
      item.seed === run.seed && item.environmentIndex === run.environmentIndex &&
      item.scenarioFamily === run.scenarioFamily && item.difficulty === run.difficulty);
    return {
      seed: run.seed, environmentIndex: run.environmentIndex,
      scenarioFamily: run.scenarioFamily, difficulty: run.difficulty,
      fitnessDelta: Number((run.fitness - base.fitness).toFixed(6)),
      trafficCollisionDelta: run.metrics.trafficCollisions - base.metrics.trafficCollisions,
      barrierImpactDelta: run.metrics.barrierImpacts - base.metrics.barrierImpacts,
      offroadRateDelta: Number((run.metrics.offroadSampleRate - base.metrics.offroadSampleRate).toFixed(6))
    };
  })
};
const report = {
  experiment: 'npc-planner-parameter-sweep-v1',
  researchOnly: true,
  noProductionChanges: true,
  seedSets: { tuning: tuningSeeds, validation: validationSeeds },
  matrix: { environments, scenarios, difficulties, seconds, casesPerConfiguration: casesFor(tuningSeeds).length },
  simulationCounts: {
    tuning: grid.length * casesFor(tuningSeeds).length,
    validation: casesFor(validationSeeds).length * 2,
    total: grid.length * casesFor(tuningSeeds).length + casesFor(validationSeeds).length * 2
  },
  grid: { scaleFactors: scales, parameterNames, configurationCount: grid.length },
  selection: 'highest mean tuning fitness; validation seeds were not used for configuration selection',
  baselineFitnessDefinition: 'same fitness v2 used by clone-seeded neuroevolution',
  tuningBaseline: summarize(tuningBaseline.runs),
  tuningResults,
  selectedConfiguration: selected.overrides,
  validationComparison,
  acceptance: {
    fitnessImprovement: validationComparison.fitnessDelta.lower95 > 0,
    safetyNonInferiority: Object.values(validationComparison.safetyDeltas).every(item => item.upper95 <= 0),
    passed: validationComparison.fitnessDelta.lower95 > 0 &&
      Object.values(validationComparison.safetyDeltas).every(item => item.upper95 <= 0),
    note: 'This is a research comparator, not an authorization to alter production planner settings.'
  }
};
mkdirSync(output, { recursive: true });
writeFileSync(path.join(output, 'planner-sweep-report.json'), JSON.stringify(report, null, 2) + '\n');
writeFileSync(path.join(output, 'planner-sweep-tuning.csv'),
  ['id,racingLinePenalty,minTtc,passLookahead,meanFitness,fitnessStdDev,deltaLower95,deltaUpper95',
    ...tuningResults.map(item => [item.id, item.overrides.racingLinePenalty, item.overrides.minTtc,
      item.overrides.passLookahead, item.meanFitness, item.fitnessStdDev,
      item.deltaVsDefault.lower95, item.deltaVsDefault.upper95].join(','))].join('\n') + '\n');
console.log(JSON.stringify({
  trainingConfigurations: grid.length,
  tuningSimulationRuns: grid.length * casesFor(tuningSeeds).length,
  validationSimulationRuns: casesFor(validationSeeds).length * 2,
  selectedConfiguration: selected.overrides,
  validationFitnessDelta: validationComparison.fitnessDelta,
  validationSafetyDeltas: validationComparison.safetyDeltas,
  accepted: report.acceptance.passed,
  output
}, null, 2));
