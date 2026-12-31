import { readFileSync, writeFileSync, mkdirSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { createNpcNeuralPolicy } from '../npc-neural/inference.js';
import { runNpcNeuralScenario } from './neural-shadow.js';
import { runNpcHeadlessScenario } from './simulation.js';
import { FITNESS_PROFILES, scoreMetrics, pairedSeedBootstrap } from './controller-comparison-metrics.js';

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
if (JSON.stringify(raw['planner-default'].map(run => run.metrics)) === JSON.stringify(raw['planner-tuned'].map(run => run.metrics))) {
  throw new Error('tuned planner produced identical metrics to the default; verify plannerOverrides are active before trusting this comparison');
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
    const scores = runs.map(run => run.fitness).sort((a, b) => a - b);
    const average = scores.reduce((sum, value) => sum + value, 0) / scores.length;
    summaries[profileName][controller] = {
      meanFitness: Number(average.toFixed(6)),
      medianFitness: scores[Math.floor(scores.length / 2)],
      p10Fitness: scores[Math.floor((scores.length - 1) * 0.1)],
      p90Fitness: scores[Math.floor((scores.length - 1) * 0.9)],
      worstCaseFitness: scores[0],
      fitnessStandardDeviation: Number((Math.sqrt(scores.reduce((sum, value) => sum + (value - average) ** 2, 0) / scores.length)).toFixed(6)),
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
      fitnessVsTunedPlanner: pairedSeedBootstrap(candidateRuns, summaries[profileName]['planner-tuned'].runs, 'fitness', 82002),
      fitnessVsClone: pairedSeedBootstrap(candidateRuns, summaries[profileName]['neural-clone'].runs, 'fitness', 82003),
      safetyVsDefaultPlanner: Object.fromEntries([
        'trafficCollisions', 'trafficVehicleContacts', 'barrierImpacts', 'offroadSampleRate',
        'stoppedSampleRate', 'nearEdgeSampleRate', 'spinSampleRate'
      ].map((metric, index) => [metric, pairedSeedBootstrap(candidateRuns, baseRuns, metric, 82100 + index)])),
      safetyVsTunedPlanner: Object.fromEntries([
        'trafficCollisions', 'trafficVehicleContacts', 'barrierImpacts', 'offroadSampleRate',
        'stoppedSampleRate', 'nearEdgeSampleRate', 'spinSampleRate'
      ].map((metric, index) => [metric, pairedSeedBootstrap(candidateRuns, summaries[profileName]['planner-tuned'].runs, metric, 82200 + index)])),
      safetyVsClone: Object.fromEntries([
        'trafficCollisions', 'trafficVehicleContacts', 'barrierImpacts', 'offroadSampleRate',
        'stoppedSampleRate', 'nearEdgeSampleRate', 'spinSampleRate'
      ].map((metric, index) => [metric, pairedSeedBootstrap(candidateRuns, summaries[profileName]['neural-clone'].runs, metric, 82300 + index)])),
      safetyRegressionCaseCounts: Object.fromEntries([
        ['planner-default', summaries[profileName]['planner-default'].runs],
        ['planner-tuned', summaries[profileName]['planner-tuned'].runs],
        ['neural-clone', summaries[profileName]['neural-clone'].runs]
      ].map(([baselineName, baselineRuns]) => {
        const baselineMap = new Map(baselineRuns.map(run => [`${run.seed}|${run.environmentIndex}|${run.scenarioFamily}`, run]));
        const count = candidateRuns.filter(run => {
          const baseline = baselineMap.get(`${run.seed}|${run.environmentIndex}|${run.scenarioFamily}`);
          return ['trafficCollisions', 'trafficVehicleContacts', 'barrierImpacts', 'offroadSampleRate',
            'stoppedSampleRate', 'nearEdgeSampleRate', 'spinSampleRate'].some(metric =>
            run.metrics[metric] > baseline.metrics[metric]);
        }).length;
        return [baselineName, count];
      }))
    };
  }
}
const acceptance = Object.fromEntries(Object.keys(FITNESS_PROFILES).map(profileName => {
  const evolved = comparisons[profileName]['neural-evolved'];
  const tuned = comparisons[profileName]['planner-tuned'];
  const evolvedFitness = [
    evolved.fitnessVsDefaultPlanner, evolved.fitnessVsTunedPlanner, evolved.fitnessVsClone
  ];
  const evolvedSafety = [
    ...Object.values(evolved.safetyVsDefaultPlanner),
    ...Object.values(evolved.safetyVsTunedPlanner),
    ...Object.values(evolved.safetyVsClone)
  ];
  return [profileName, {
    evolvedFitnessImprovementSupportedVsAll: evolvedFitness.every(item => item.lower95 > 0),
    evolvedSafetyNonInferioritySupportedVsAll: evolvedSafety.every(item => item.upper95 <= 0),
    evolvedPassed: evolvedFitness.every(item => item.lower95 > 0) && evolvedSafety.every(item => item.upper95 <= 0),
    tunedPlannerFitnessImprovementSupportedVsDefault: tuned.fitnessVsDefaultPlanner.lower95 > 0,
    tunedPlannerSafetyNonInferioritySupportedVsDefault: Object.values(tuned.safetyVsDefaultPlanner).every(item => item.upper95 <= 0)
  }];
}));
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
      p10Fitness: value.p10Fitness, p90Fitness: value.p90Fitness,
      worstCaseFitness: value.worstCaseFitness, fitnessStandardDeviation: value.fitnessStandardDeviation
    }]))
  ])),
  comparisons,
  acceptance,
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
