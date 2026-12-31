import { readFileSync, writeFileSync, mkdirSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { createNpcNeuralPolicy } from '../npc-neural/inference.js';
import { runNpcNeuralScenario } from './neural-shadow.js';
import { runNpcHeadlessScenario } from './simulation.js';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../');
const args = Object.fromEntries(process.argv.slice(2).map(item => {
  const index = item.indexOf('=');
  if (!item.startsWith('--') || index < 3) throw new TypeError('Expected --name=value: ' + item);
  return [item.slice(2, index), item.slice(index + 1)];
}));
const seeds = (args.seeds ?? Array.from({ length: 30 }, (_, i) => 6301 + i).join(',')).split(',').map(Number);
const environments = [0, 1, 2, 3, 4];
const scenarios = ['baseline', 'traffic-lane-change', 'dense-traffic', 'player-feint'];
const difficulty = 'NORMAL';
const seconds = Number(args.seconds ?? 20);
const clonePath = path.resolve(root, args.clone);
const evolvedPath = path.resolve(root, args.evolved);
const plannerPath = path.resolve(root, args.planner);
const outputPath = path.resolve(root, args.output ?? 'artifacts/npc-controller-comparison/comparison-report.json');
const plannerOverrides = JSON.parse(readFileSync(plannerPath, 'utf8')).selectedConfiguration;
const clone = createNpcNeuralPolicy(JSON.parse(readFileSync(clonePath, 'utf8')));
const evolved = createNpcNeuralPolicy(JSON.parse(readFileSync(evolvedPath, 'utf8')));
if (!seeds.length || seeds.some(seed => !Number.isInteger(seed) || seed < 0) || new Set(seeds).size !== seeds.length) throw new Error('comparison seeds must be unique non-negative integers');
if (seeds.length < 20) throw new Error('final comparison requires at least 20 independent seed clusters');
if (!Number.isFinite(seconds) || seconds <= 0 || seconds > 300) throw new Error('seconds must be in (0, 300]');

export const FITNESS_PROFILES = {
  base: { distance: 100, active: 20, collisions: 100, barriers: 20, contacts: 8, offroad: 250, brake: 10, stopped: 25, nearEdge: 25, spin: 25 },
  safetyHeavy: { distance: 75, active: 10, collisions: 150, barriers: 30, contacts: 12, offroad: 350, brake: 8, stopped: 40, nearEdge: 40, spin: 40 },
  progressWeighted: { distance: 150, active: 20, collisions: 100, barriers: 20, contacts: 8, offroad: 250, brake: 5, stopped: 15, nearEdge: 25, spin: 25 }
};

export function scoreMetrics(metrics, activeNpcRatio, weights = FITNESS_PROFILES.base) {
  return metrics.distanceKm * weights.distance + activeNpcRatio * weights.active
    - metrics.trafficCollisions * weights.collisions
    - metrics.barrierImpacts * weights.barriers
    - metrics.trafficVehicleContacts * weights.contacts
    - metrics.offroadSampleRate * weights.offroad
    - metrics.brakeSampleRate * weights.brake
    - metrics.stoppedSampleRate * weights.stopped
    - metrics.nearEdgeSampleRate * weights.nearEdge
    - metrics.spinSampleRate * weights.spin;
}

export function pairedSeedBootstrap(candidateRuns, baselineRuns, metricKey, seed = 81001, samples = 10000) {
  const baselineMap = new Map(baselineRuns.map(run => [`${run.seed}|${run.environmentIndex}|${run.scenarioFamily}`, run]));
  const clusters = new Map();
  for (const run of candidateRuns) {
    const baseline = baselineMap.get(`${run.seed}|${run.environmentIndex}|${run.scenarioFamily}`);
    if (!baseline) throw new Error('paired comparison case is missing');
    const delta = metricKey === 'fitness' ? run.fitness - baseline.fitness : run.metrics[metricKey] - baseline.metrics[metricKey];
    if (!clusters.has(run.seed)) clusters.set(run.seed, []);
    clusters.get(run.seed).push(delta);
  }
  const values = [...clusters.values()].map(items => items.reduce((sum, value) => sum + value, 0) / items.length);
  let state = seed >>> 0;
  const random = () => {
    state += 0x6D2B79F5;
    let value = state;
    value = Math.imul(value ^ (value >>> 15), value | 1);
    value ^= value + Math.imul(value ^ (value >>> 7), value | 61);
    return ((value ^ (value >>> 14)) >>> 0) / 4294967296;
  };
  const estimates = [];
  for (let i = 0; i < samples; i++) {
    let sum = 0;
    for (let j = 0; j < values.length; j++) sum += values[Math.floor(random() * values.length)];
    estimates.push(sum / values.length);
  }
  estimates.sort((a, b) => a - b);
  return {
    mean: Number((values.reduce((sum, value) => sum + value, 0) / values.length).toFixed(6)),
    lower95: Number(estimates[Math.floor(samples * 0.025)].toFixed(6)),
    upper95: Number(estimates[Math.floor(samples * 0.975)].toFixed(6)),
    seedClusters: values.length
  };
}

function runCase(controller, testCase) {
  let result;
  if (controller === 'planner-default') result = runNpcHeadlessScenario(testCase);
  else if (controller === 'planner-tuned') result = runNpcHeadlessScenario({ ...testCase, plannerOverrides });
  else result = runNpcNeuralScenario({
    ...testCase, policy: controller === 'neural-clone' ? clone : evolved, mode: 'candidate'
  });
  return {
    ...testCase,
    activeNpcRatio: result.activeNpcRatio,
    metrics: result.metrics,
    neural: result.neural ?? null
  };
}

const cases = seeds.flatMap(seed => environments.flatMap(environmentIndex =>
  scenarios.map(scenarioFamily => ({ seed, environmentIndex, scenarioFamily, difficulty, seconds }))));
const controllers = ['planner-default', 'planner-tuned', 'neural-clone', 'neural-evolved'];
const raw = {};
for (const controller of controllers) {
  console.log('Evaluating', controller, 'on', cases.length, 'identical cases...');
  raw[controller] = cases.map(testCase => runCase(controller, testCase));
}
const summaries = {};
for (const profileName of Object.keys(FITNESS_PROFILES)) {
  const weights = FITNESS_PROFILES[profileName];
  summaries[profileName] = {};
  for (const controller of controllers) {
    const runs = raw[controller].map(run => ({
      ...run,
      fitness: scoreMetrics(run.metrics, run.activeNpcRatio, weights)
    }));
    summaries[profileName][controller] = {
      meanFitness: Number((runs.reduce((sum, run) => sum + run.fitness, 0) / runs.length).toFixed(6)),
      medianFitness: [...runs].sort((a, b) => a.fitness - b.fitness)[Math.floor(runs.length / 2)].fitness,
      fitnessStandardDeviation: Number((Math.sqrt(runs.reduce((sum, run) => sum + (run.fitness - runs.reduce((s, x) => s + x.fitness, 0) / runs.length) ** 2, 0) / runs.length)).toFixed(6)),
      runs
    };
  }
}
const comparisons = {};
for (const profileName of Object.keys(FITNESS_PROFILES)) {
  const baseRuns = summaries[profileName]['planner-default'].runs;
  comparisons[profileName] = {};
  for (const controller of controllers.slice(1)) {
    const candidateRuns = summaries[profileName][controller].runs;
    comparisons[profileName][controller] = {
      fitnessVsDefaultPlanner: pairedSeedBootstrap(candidateRuns, baseRuns, 'fitness', 82001),
      fitnessVsClone: pairedSeedBootstrap(candidateRuns, summaries[profileName]['neural-clone'].runs, 'fitness', 82002),
      safetyVsDefaultPlanner: Object.fromEntries([
        'trafficCollisions', 'trafficVehicleContacts', 'barrierImpacts', 'offroadSampleRate',
        'stoppedSampleRate', 'nearEdgeSampleRate', 'spinSampleRate'
      ].map((metric, index) => [metric, pairedSeedBootstrap(candidateRuns, baseRuns, metric, 82100 + index)]))
    };
  }
}
const report = {
  schemaVersion: 1,
  experiment: 'npc-common-holdout-controller-comparison-v1',
  researchOnly: true,
  noProductionChanges: true,
  seeds,
  seedClusters: seeds.length,
  environments,
  scenarios,
  difficulty,
  secondsPerCase: seconds,
  casesPerController: cases.length,
  totalSimulationRuns: cases.length * controllers.length,
  controllers,
  plannerOverrides,
  fitnessProfiles: FITNESS_PROFILES,
  summaries: Object.fromEntries(Object.entries(summaries).map(([profile, entries]) => [profile,
    Object.fromEntries(Object.entries(entries).map(([controller, value]) => [controller, {
      meanFitness: value.meanFitness, medianFitness: value.medianFitness,
      fitnessStandardDeviation: value.fitnessStandardDeviation
    }]))
  ])),
  comparisons,
  neuralApplication: Object.fromEntries(['neural-clone', 'neural-evolved'].map(controller => {
    const runs = raw[controller];
    const decisions = runs.reduce((sum, run) => sum + run.neural.decisions, 0);
    const applied = runs.reduce((sum, run) => sum + run.neural.candidateOffsetsApplied, 0);
    return [controller, { decisions, applied, applicationRate: Number((applied / Math.max(1, decisions)).toFixed(6)) }];
  })),
  rawRuns: Object.fromEntries(controllers.map(controller => [controller, raw[controller].map(run => ({
    seed: run.seed, environmentIndex: run.environmentIndex, scenarioFamily: run.scenarioFamily,
    activeNpcRatio: run.activeNpcRatio, metrics: run.metrics,
    neural: run.neural ? { decisions: run.neural.decisions, candidateOffsetsApplied: run.neural.candidateOffsetsApplied } : null
  }))])),
  interpretation: 'Fitness profiles are sensitivity checks, not retraining objectives. The base profile matches fitness v2. Safety confidence intervals are paired and clustered by seed; cases within a seed are not treated as independent.'
};
mkdirSync(path.dirname(outputPath), { recursive: true });
writeFileSync(outputPath, JSON.stringify(report, null, 2) + '\n');
console.log(JSON.stringify({ outputPath, casesPerController: cases.length, totalSimulationRuns: report.totalSimulationRuns, summaries: report.summaries }, null, 2));
