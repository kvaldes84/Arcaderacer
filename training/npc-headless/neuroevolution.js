import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { readFileSync, writeFileSync, mkdirSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { createNpcNeuralPolicy } from '../npc-neural/inference.js';
import { runNpcNeuralScenario } from './neural-shadow.js';
import { runNpcHeadlessScenario } from './simulation.js';
import { NPC_SCENARIO_FAMILIES } from './scenario-runtime.js';

const DEFAULT_TRAIN_SEEDS = [5001, 5002, 5003, 5004];
const DEFAULT_VALIDATION_SEEDS = [6001, 6002, 6003, 6004];
const FITNESS_VERSION = 2;

function parseArgs(argv) {
  const values = Object.fromEntries(argv.map(arg => {
    const index = arg.indexOf('=');
    if (!arg.startsWith('--') || index < 3) throw new TypeError('Expected --name=value argument: ' + arg);
    return [arg.slice(2, index), arg.slice(index + 1)];
  }));
  const list = (name, fallback) => (values[name] ?? fallback.join(',')).split(',').map(Number);
  const stringList = (name, fallback) => (values[name] ?? fallback.join(',')).split(',').map(value => value.trim());
  const options = {
    seedModel: values['seed-model'],
    output: values.output ?? 'artifacts/npc-neuroevolution',
    generations: Number(values.generations ?? 6),
    population: Number(values.population ?? 8),
    seconds: Number(values.seconds ?? 30),
    mutationSigma: Number(values['mutation-sigma'] ?? 0.012),
    mutationSigmaEnd: Number(values['mutation-sigma-end'] ?? 0.003),
    mutationRate: Number(values['mutation-rate'] ?? 0.05),
    riskWeight: Number(values['risk-weight'] ?? 0.5),
    riskQuantile: Number(values['risk-quantile'] ?? 0.2),
    eliteCount: Number(values['elite-count'] ?? 2),
    maxCostDelta: Number(values['max-cost-delta'] ?? 0.05),
    maxTtcLoss: Number(values['max-ttc-loss'] ?? 0),
    maxOffsetDelta: Number(values['max-offset-delta'] ?? 0.5),
    seed: Number(values.seed ?? 864209),
    trainSeeds: list('seeds', DEFAULT_TRAIN_SEEDS),
    validationSeeds: list('validation-seeds', DEFAULT_VALIDATION_SEEDS),
    environmentIndices: list('environments', [0, 1, 2, 3, 4]),
    scenarioFamilies: stringList('scenarios', ['baseline', 'traffic-lane-change']),
    difficulties: stringList('difficulties', ['NORMAL']),
    validationEnvironmentIndices: list('validation-environments', [0, 1, 2, 3, 4]),
    validationScenarioFamilies: stringList('validation-scenarios', NPC_SCENARIO_FAMILIES)
  };
  if (!options.seedModel) throw new TypeError('--seed-model is required');
  if (!Number.isInteger(options.generations) || options.generations < 1 || options.generations > 100) throw new RangeError('generations must be 1..100');
  if (!Number.isInteger(options.population) || options.population < 4 || options.population > 64) throw new RangeError('population must be 4..64');
  if (!Number.isFinite(options.seconds) || options.seconds <= 0 || options.seconds > 300) throw new RangeError('seconds must be >0 and <=300');
  if (!Number.isFinite(options.mutationSigma) || options.mutationSigma <= 0 || options.mutationSigma > 0.25) throw new RangeError('mutation-sigma must be >0 and <=0.25');
  if (!Number.isFinite(options.mutationSigmaEnd) || options.mutationSigmaEnd <= 0 || options.mutationSigmaEnd > options.mutationSigma) throw new RangeError('mutation-sigma-end must be >0 and <= mutation-sigma');
  if (!Number.isFinite(options.mutationRate) || options.mutationRate <= 0 || options.mutationRate > 1) throw new RangeError('mutation-rate must be >0 and <=1');
  if (!Number.isFinite(options.riskWeight) || options.riskWeight < 0 || options.riskWeight > 1) throw new RangeError('risk-weight must be 0..1');
  if (!Number.isFinite(options.riskQuantile) || options.riskQuantile <= 0 || options.riskQuantile > 1) throw new RangeError('risk-quantile must be >0 and <=1');
  if (!Number.isInteger(options.eliteCount) || options.eliteCount < 1 || options.eliteCount >= options.population) throw new RangeError('elite-count must be >=1 and < population');
  for (const [name, seeds] of [['training', options.trainSeeds], ['validation', options.validationSeeds]]) {
    if (!seeds.length || seeds.some(seed => !Number.isInteger(seed) || seed < 0) || new Set(seeds).size !== seeds.length) {
      throw new RangeError(name + ' seeds must be unique non-negative integers');
    }
  }
  if (options.trainSeeds.some(seed => options.validationSeeds.includes(seed))) throw new Error('training and validation seeds must be disjoint');
  if (!options.environmentIndices.length || options.environmentIndices.some(value => !Number.isInteger(value) || value < 0 || value > 4) || new Set(options.environmentIndices).size !== options.environmentIndices.length) throw new RangeError('environments must be unique indices 0..4');
  if (!options.scenarioFamilies.length || options.scenarioFamilies.some(value => !NPC_SCENARIO_FAMILIES.includes(value)) || new Set(options.scenarioFamilies).size !== options.scenarioFamilies.length) throw new RangeError('scenarios must be unique supported NPC scenario families');
  if (!options.difficulties.length || options.difficulties.some(value => !['EASY', 'NORMAL', 'HARD'].includes(value)) || new Set(options.difficulties).size !== options.difficulties.length) throw new RangeError('difficulties must be unique EASY, NORMAL, or HARD values');
  if (!options.validationEnvironmentIndices.length || options.validationEnvironmentIndices.some(value => !Number.isInteger(value) || value < 0 || value > 4) || new Set(options.validationEnvironmentIndices).size !== options.validationEnvironmentIndices.length) throw new RangeError('validation-environments must be unique indices 0..4');
  if (!options.validationScenarioFamilies.length || options.validationScenarioFamilies.some(value => !NPC_SCENARIO_FAMILIES.includes(value)) || new Set(options.validationScenarioFamilies).size !== options.validationScenarioFamilies.length) throw new RangeError('validation-scenarios must be unique supported NPC scenario families');
  return options;
}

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

function gaussian(random) {
  const first = Math.max(Number.EPSILON, random());
  const second = random();
  return Math.sqrt(-2 * Math.log(first)) * Math.cos(2 * Math.PI * second);
}

function clonePayload(payload) {
  return JSON.parse(JSON.stringify(payload));
}

function validateSeedModel(payload) {
  const policy = createNpcNeuralPolicy(payload);
  if (policy.inputFeatureCount !== 186) throw new Error('seed model must use the validated 186-feature tactical-policy contract');
  if (payload.modelId !== 'npc-tactical-policy-v1') throw new Error('unexpected seed model; neuroevolution must start from the validated v1 driving clone');
  const keys = Object.keys(payload.weights ?? {});
  if (keys.length !== 12) throw new Error('seed model weight tensor set is incomplete');
  const shapes = {
    'backbone.0.weight': [128, 186], 'backbone.0.bias': [128],
    'backbone.1.weight': [128], 'backbone.1.bias': [128],
    'backbone.4.weight': [64, 128], 'backbone.4.bias': [64],
    'backbone.5.weight': [64], 'backbone.5.bias': [64],
    'maneuver_head.weight': [4, 64], 'maneuver_head.bias': [4],
    'offset_head.0.weight': [1, 64], 'offset_head.0.bias': [1]
  };
  const shapeOf = value => Array.isArray(value) ? [value.length, ...(value.length && Array.isArray(value[0]) ? shapeOf(value[0]) : [])] : [];
  for (const [name, expected] of Object.entries(shapes)) {
    const actual = shapeOf(payload.weights[name]);
    if (JSON.stringify(actual) !== JSON.stringify(expected)) throw new Error('seed model tensor shape mismatch: ' + name);
  }
  for (const [name, values] of Object.entries(payload.weights)) {
    const visit = (value, location) => {
      if (Array.isArray(value)) value.forEach((item, index) => visit(item, location + '[' + index + ']'));
      else if (!Number.isFinite(value)) throw new Error('non-finite seed weight at ' + location);
    };
    visit(values, name);
  }
  return policy;
}

export function createPlannerAnchoredPayload(source) {
  const payload = clonePayload(source);
  const outputWeights = payload.weights?.['offset_head.0.weight'];
  const outputBias = payload.weights?.['offset_head.0.bias'];
  if (!Array.isArray(outputWeights) || outputWeights.length !== 1 ||
      !Array.isArray(outputWeights[0]) || !Array.isArray(outputBias) || outputBias.length !== 1) {
    throw new Error('planner anchoring requires the validated single-output corridor head');
  }
  // Keep the planner-trained feature representation, but make the learned
  // correction exactly zero. The resulting controller must be a planner no-op.
  outputWeights[0].fill(0);
  outputBias[0] = 0;
  payload.neuroevolution = {
    ...(payload.neuroevolution ?? {}),
    algorithm: 'planner-anchored residual neuroevolution',
    outputSemantics: 'planner-residual-v1'
  };
  return payload;
}

function mutatePayload(source, sigma, random, mutationRate) {
  const payload = clonePayload(source);
  let mutatedParameterCount = 0;
  let totalParameterCount = 0;
  // Evolve only the 65-parameter residual output head. The planner-clone
  // backbone remains a fixed feature extractor; zero weights mean no change.
  for (const tensorName of ['offset_head.0.weight', 'offset_head.0.bias']) {
    const values = payload.weights[tensorName];
    const mutate = target => {
      if (Array.isArray(target)) {
        for (let index = 0; index < target.length; index++) {
          if (Array.isArray(target[index])) mutate(target[index]);
          else {
            totalParameterCount++;
            if (random() < mutationRate) {
              target[index] = Math.fround(target[index] + gaussian(random) * sigma);
              mutatedParameterCount++;
            }
          }
        }
      }
    };
    mutate(values);
  }
  if (mutatedParameterCount === 0) throw new Error('mutation produced no changed residual parameters');
  return { payload, mutatedParameterCount, totalParameterCount };
}

function flattenFitness(result) {
  const m = result.metrics;
  // Every term is derived from the completed production RaceSim run.
  return m.distanceKm * 100
    + result.activeNpcRatio * 20
    - m.trafficCollisions * 100
    - m.barrierImpacts * 20
    - m.trafficVehicleContacts * 8
    - m.offroadSampleRate * 250
    - m.brakeSampleRate * 10
    - m.stoppedSampleRate * 25
    - m.nearEdgeSampleRate * 25
    - m.spinSampleRate * 25;
}

function aggregateRunFitness(runs) {
  const scores = runs.map(run => run.fitness);
  const meanFitness = scores.reduce((sum, value) => sum + value, 0) / scores.length;
  const worstCaseFitness = Math.min(...scores);
  const sorted = [...scores].sort((a, b) => a - b);
  const percentile = fraction => sorted[Math.min(sorted.length - 1, Math.floor((sorted.length - 1) * fraction))];
  const standardDeviation = Math.sqrt(scores.reduce((sum, value) => sum + (value - meanFitness) ** 2, 0) / scores.length);
  return {
    meanFitness: Number(meanFitness.toFixed(6)),
    medianFitness: Number(percentile(0.5).toFixed(6)),
    standardDeviation: Number(standardDeviation.toFixed(6)),
    p10Fitness: Number(percentile(0.1).toFixed(6)),
    p90Fitness: Number(percentile(0.9).toFixed(6)),
    worstCaseFitness: Number(worstCaseFitness.toFixed(6)),
    fitness: Number(meanFitness.toFixed(6))
  };
}

function evaluationCases(seeds, options) {
  const cases = [];
  for (const seed of seeds) {
    for (const environmentIndex of options.environmentIndices) {
      for (const scenarioFamily of options.scenarioFamilies) {
        for (const difficulty of options.difficulties) {
          cases.push({ seed, environmentIndex, scenarioFamily, difficulty });
        }
      }
    }
  }
  return cases;
}

function evaluatePayload(payload, seeds, options) {
  const policy = createNpcNeuralPolicy(payload);
  const runs = evaluationCases(seeds, options).map(({ seed, environmentIndex, scenarioFamily, difficulty }) => {
    const result = runNpcNeuralScenario({
      policy, seed, seconds: options.seconds, difficulty, environmentIndex, scenarioFamily, mode: 'candidate',
      maxCostDelta: options.maxCostDelta, maxTtcLoss: options.maxTtcLoss,
      maxOffsetDelta: options.maxOffsetDelta
    });
    if (result.neural.decisions === 0 || result.metrics.npcSamples === 0) {
      throw new Error('candidate did not execute in the production simulation for seed ' + seed + ', environment ' + environmentIndex + ', scenario ' + scenarioFamily);
    }
    return {
      seed, environmentIndex, scenarioFamily, difficulty,
      fitness: Number(flattenFitness(result).toFixed(6)),
      activeNpcCount: result.activeNpcCount,
      metrics: result.metrics,
      activeNpcRatio: result.activeNpcRatio,
      neural: result.neural,
      simulatedSeconds: result.simulatedSeconds
    };
  });
  return { ...aggregateRunFitness(runs), runs };
}

function payloadHash(payload) {
  return createHash('sha256').update(JSON.stringify(payload.weights)).digest('hex');
}

function summarizeNeuralRuns(runs) {
  const totals = runs.reduce((sum, run) => {
    const neural = run.neural ?? {};
    const safe = neural.decisionsWithSafeAlternatives ?? 0;
    sum.decisions += neural.decisions ?? 0;
    sum.eligible += neural.eligibleDecisions ?? 0;
    sum.safeAlternatives += safe;
    sum.applied += neural.candidateOffsetsApplied ?? 0;
    sum.modelDelta += (neural.meanAbsModelTargetDelta ?? 0) * safe;
    sum.selectedDelta += (neural.meanAbsSelectedTargetDelta ?? 0) * safe;
    return sum;
  }, { decisions: 0, eligible: 0, safeAlternatives: 0, applied: 0, modelDelta: 0, selectedDelta: 0 });
  return {
    decisions: totals.decisions,
    eligibleDecisions: totals.eligible,
    safeAlternativeDecisions: totals.safeAlternatives,
    appliedCandidateOffsets: totals.applied,
    applicationRateAllDecisions: Number((totals.applied / Math.max(1, totals.decisions)).toFixed(6)),
    applicationRateSafeAlternatives: Number((totals.applied / Math.max(1, totals.safeAlternatives)).toFixed(6)),
    meanAbsModelTargetDelta: Number((totals.modelDelta / Math.max(1, totals.safeAlternatives)).toFixed(5)),
    meanAbsSelectedTargetDelta: Number((totals.selectedDelta / Math.max(1, totals.safeAlternatives)).toFixed(5))
  };
}

function summarizeFitnessComponents(runs) {
  const keys = ['distanceKm', 'activeNpcRatio', 'trafficCollisions', 'trafficVehicleContacts',
    'barrierImpacts', 'offroadSampleRate', 'brakeSampleRate', 'stoppedSampleRate',
    'nearEdgeSampleRate', 'spinSampleRate'];
  return Object.fromEntries(keys.map(key => {
    const values = runs.map(run => key === 'activeNpcRatio'
      ? (run.activeNpcRatio ?? 0) : (run.metrics[key] ?? 0));
    return [key, Number((values.reduce((sum, value) => sum + value, 0) / Math.max(1, values.length)).toFixed(6))];
  }));
}

export function computeRiskAdjustedFitness(evaluation, riskWeight = 0.5, riskQuantile = 0.2) {
  if (!Number.isFinite(riskWeight) || riskWeight < 0 || riskWeight > 1 ||
      !Number.isFinite(riskQuantile) || riskQuantile <= 0 || riskQuantile > 1) {
    throw new RangeError('risk weight must be 0..1 and risk quantile must be >0..1');
  }
  const scores = (evaluation.runs ?? []).map(run => run.fitness).filter(Number.isFinite).sort((a, b) => a - b);
  const meanFitness = Number.isFinite(evaluation.meanFitness) ? evaluation.meanFitness : evaluation.fitness;
  if (!scores.length) return { selectionFitness: meanFitness, lowerTailMean: meanFitness };
  const tailCount = Math.max(1, Math.ceil(scores.length * riskQuantile));
  const lowerTailMean = scores.slice(0, tailCount).reduce((sum, value) => sum + value, 0) / tailCount;
  return {
    selectionFitness: Number((meanFitness - riskWeight * Math.max(0, meanFitness - lowerTailMean)).toFixed(6)),
    lowerTailMean: Number(lowerTailMean.toFixed(6))
  };
}

function rankPopulation(population) {
  return [...population].sort((a, b) =>
    (b.evaluation.selectionFitness ?? b.evaluation.fitness) -
    (a.evaluation.selectionFitness ?? a.evaluation.fitness) || a.id - b.id);
}

function tournament(ranked, random) {
  const limit = Math.max(2, Math.ceil(ranked.length / 2));
  const first = ranked[Math.floor(random() * limit)];
  const second = ranked[Math.floor(random() * limit)];
  return (first.evaluation.selectionFitness ?? first.evaluation.fitness) >=
    (second.evaluation.selectionFitness ?? second.evaluation.fitness) ? first : second;
}

function evaluatePlannerBaseline(seeds, options) {
  const runs = evaluationCases(seeds, options).map(({ seed, environmentIndex, scenarioFamily, difficulty }) => {
    const result = runNpcHeadlessScenario({ seed, seconds: options.seconds, difficulty, environmentIndex, scenarioFamily });
    return {
      seed, environmentIndex, scenarioFamily, difficulty,
      fitness: Number(flattenFitness(result).toFixed(6)),
      activeNpcCount: result.activeNpcCount,
      activeNpcRatio: result.activeNpcRatio,
      metrics: result.metrics,
      simulatedSeconds: result.simulatedSeconds
    };
  });
  return { ...aggregateRunFitness(runs), runs };
}

function meanMetric(runs, key) {
  return runs.reduce((sum, run) => sum + (run.metrics[key] ?? 0), 0) / Math.max(1, runs.length);
}

function pairedBootstrap(candidateRuns, baselineRuns, metricKey, seed = 91021, samples = 5000) {
  const baselineByKey = new Map(baselineRuns.map(run => [
    `${run.seed}|${run.environmentIndex}|${run.scenarioFamily}|${run.difficulty}`, run
  ]));
  const bySeed = new Map();
  for (const candidate of candidateRuns) {
    const baseline = baselineByKey.get(`${candidate.seed}|${candidate.environmentIndex}|${candidate.scenarioFamily}|${candidate.difficulty}`);
    if (!baseline) continue;
    const delta = metricKey === 'fitness'
      ? candidate.fitness - baseline.fitness
      : (metricKey === 'activeNpcRatio' ? candidate.activeNpcRatio - baseline.activeNpcRatio
        : (candidate.metrics[metricKey] ?? 0) - (baseline.metrics[metricKey] ?? 0));
    if (!bySeed.has(candidate.seed)) bySeed.set(candidate.seed, []);
    bySeed.get(candidate.seed).push(delta);
  }
  const clusters = [...bySeed.values()].map(values => values.reduce((sum, value) => sum + value, 0) / values.length);
  if (!clusters.length) return { mean: 0, lower95: 0, upper95: 0, seedClusters: 0 };
  const mean = clusters.reduce((sum, value) => sum + value, 0) / clusters.length;
  const random = seededRandom(seed);
  const estimates = [];
  for (let i = 0; i < samples; i++) {
    let total = 0;
    for (let j = 0; j < clusters.length; j++) total += clusters[Math.floor(random() * clusters.length)];
    estimates.push(total / clusters.length);
  }
  estimates.sort((a, b) => a - b);
  return {
    mean: Number(mean.toFixed(6)),
    lower95: Number(estimates[Math.floor(samples * 0.025)].toFixed(6)),
    upper95: Number(estimates[Math.floor(samples * 0.975)].toFixed(6)),
    seedClusters: clusters.length
  };
}

export function runNeuroevolution({ seedPayload, options, evaluate = evaluatePayload, evaluateBaseline = evaluatePlannerBaseline } = {}) {
  validateSeedModel(seedPayload);
  const random = seededRandom(options.seed);
  const population = [];
  const seedHash = payloadHash(seedPayload);
  const plannerAnchor = createPlannerAnchoredPayload(seedPayload);
  const plannerAnchorHash = payloadHash(plannerAnchor);
  population.push({ id: 0, payload: clonePayload(plannerAnchor), origin: 'planner-no-op-anchor', parentId: null, mutation: { count: 0, total: 65 } });
  for (let id = 1; id < options.population; id++) {
    const mutation = mutatePayload(plannerAnchor, options.mutationSigma, random, options.mutationRate);
    population.push({ id, payload: mutation.payload, origin: 'planner-residual-mutation', parentId: 0, mutation: { count: mutation.mutatedParameterCount, total: mutation.totalParameterCount } });
  }

  const history = [];
  let nextId = population.length;
  let globalBest = null;
  let current = population;
  for (let generation = 0; generation < options.generations; generation++) {
    for (const individual of current) {
      individual.evaluation = evaluate(individual.payload, options.trainSeeds, options);
      if (!Number.isFinite(individual.evaluation.fitness)) throw new Error('non-finite measured fitness for individual ' + individual.id);
      const risk = computeRiskAdjustedFitness(individual.evaluation, options.riskWeight, options.riskQuantile);
      individual.evaluation.selectionFitness = risk.selectionFitness;
      individual.evaluation.lowerTailMean = risk.lowerTailMean;
    }
    const ranked = rankPopulation(current);
    const best = ranked[0];
    if (!globalBest || best.evaluation.selectionFitness > globalBest.evaluation.selectionFitness) {
      globalBest = { ...best, payload: clonePayload(best.payload) };
    }
    const generationScores = ranked.map(item => item.evaluation.fitness).sort((a, b) => a - b);
    const generationMean = generationScores.reduce((sum, value) => sum + value, 0) / generationScores.length;
    const generationStdDev = Math.sqrt(generationScores.reduce((sum, value) => sum + (value - generationMean) ** 2, 0) / generationScores.length);
    const generationPercentile = fraction => generationScores[Math.min(generationScores.length - 1, Math.floor((generationScores.length - 1) * fraction))];
    history.push({
      generation,
      evaluatedIndividuals: current.length,
      bestFitness: best.evaluation.fitness,
      bestSelectionFitness: best.evaluation.selectionFitness,
      bestLowerTailMean: best.evaluation.lowerTailMean,
      meanFitness: Number(generationMean.toFixed(6)),
      fitnessStandardDeviation: Number(generationStdDev.toFixed(6)),
      medianFitness: Number(generationPercentile(0.5).toFixed(6)),
      p10Fitness: Number(generationPercentile(0.1).toFixed(6)),
      p90Fitness: Number(generationPercentile(0.9).toFixed(6)),
      worstFitness: ranked[ranked.length - 1].evaluation.fitness,
      bestMeanFitness: best.evaluation.meanFitness ?? best.evaluation.fitness,
      bestWorstCaseFitness: best.evaluation.worstCaseFitness ?? best.evaluation.fitness,
      bestIndividualId: best.id,
      bestParentId: best.parentId,
      bestOrigin: best.origin,
      bestWeightSha256: payloadHash(best.payload),
      bestMutation: best.mutation,
      mutationSigma: options.generations > 1 ? Number((options.mutationSigma * Math.pow(options.mutationSigmaEnd / options.mutationSigma, generation / (options.generations - 1))).toFixed(6)) : options.mutationSigma,
      mutationRate: options.mutationRate,
      riskWeight: options.riskWeight,
      riskQuantile: options.riskQuantile,
      riskWeight: options.riskWeight,
      riskQuantile: options.riskQuantile,
      offspringMutationSigma: options.generations > 1 ? Number((options.mutationSigma * Math.pow(options.mutationSigmaEnd / options.mutationSigma, generation / (options.generations - 1))).toFixed(6)) : options.mutationSigma,
      lineage: current.map(item => ({
        id: item.id, parentId: item.parentId, origin: item.origin,
        mutation: item.mutation, fitness: item.evaluation.fitness,
        neural: summarizeNeuralRuns(item.evaluation.runs),
        fitnessComponents: summarizeFitnessComponents(item.evaluation.runs),
        weightSha256: payloadHash(item.payload)
      })),
      mutatedIndividuals: current.filter(item => item.mutation.count > 0).length,
      uniqueWeightHashes: new Set(current.map(item => payloadHash(item.payload))).size,
      evaluatedSimulationRuns: current.length * options.trainSeeds.length * options.environmentIndices.length * options.scenarioFamilies.length * options.difficulties.length,
      actualNeuralDecisions: current.reduce((sum, item) => sum + item.evaluation.runs.reduce((n, run) => n + run.neural.decisions, 0), 0),
      appliedCandidateOffsets: current.reduce((sum, item) => sum + item.evaluation.runs.reduce((n, run) => n + run.neural.candidateOffsetsApplied, 0), 0),
      eligibleNeuralDecisions: current.reduce((sum, item) => sum + item.evaluation.runs.reduce((n, run) => n + (run.neural.eligibleDecisions ?? 0), 0), 0),
      safeAlternativeDecisions: current.reduce((sum, item) => sum + item.evaluation.runs.reduce((n, run) => n + (run.neural.decisionsWithSafeAlternatives ?? 0), 0), 0),
      safeCorridorApplicationRate: Number((current.reduce((sum, item) => sum + item.evaluation.runs.reduce((n, run) => n + run.neural.candidateOffsetsApplied, 0), 0) / Math.max(1, current.reduce((sum, item) => sum + item.evaluation.runs.reduce((n, run) => n + run.neural.decisions, 0), 0))).toFixed(6))
    });
    if (generation === options.generations - 1) break;

    const eliteCount = options.eliteCount;
    const progress = options.generations > 1 ? generation / (options.generations - 1) : 1;
    const generationSigma = options.mutationSigma * Math.pow(options.mutationSigmaEnd / options.mutationSigma, progress);
    // Keep an immutable planner-equivalent candidate in every generation.
    // Evolution can beat it, but can never eliminate the known-good fallback.
    const next = [{
      id: 0, payload: clonePayload(plannerAnchor), origin: 'planner-no-op-anchor',
      parentId: null, mutation: { count: 0, total: 65 }
    }];
    for (const item of ranked.filter(candidate => candidate.id !== 0).slice(0, Math.max(0, eliteCount - 1))) {
      next.push({
        id: nextId++, payload: clonePayload(item.payload), origin: 'elite-copy',
        parentId: item.id, mutation: { count: 0, total: item.mutation.total }
      });
    }
    while (next.length < options.population) {
      const parent = tournament(ranked, random);
      const mutation = mutatePayload(parent.payload, generationSigma, random, options.mutationRate);
      next.push({
        id: nextId++, payload: mutation.payload, origin: 'selected-parent-mutation',
        parentId: parent.id,
        mutation: { count: mutation.mutatedParameterCount, total: mutation.totalParameterCount }
      });
    }
    current = next;
  }

  const validationOptions = { ...options, environmentIndices: options.validationEnvironmentIndices, scenarioFamilies: options.validationScenarioFamilies };
  const clone = evaluate(seedPayload, options.validationSeeds, validationOptions);
  const anchor = evaluate(plannerAnchor, options.validationSeeds, validationOptions);
  const evolved = evaluate(globalBest.payload, options.validationSeeds, validationOptions);
  const planner = evaluateBaseline(options.validationSeeds, validationOptions);
  const plannerAnchorParity = anchor.runs.length === planner.runs.length &&
    anchor.runs.every((run, index) => {
      const baseline = planner.runs[index];
      return run.seed === baseline.seed &&
        run.environmentIndex === baseline.environmentIndex &&
        run.scenarioFamily === baseline.scenarioFamily &&
        run.difficulty === baseline.difficulty &&
        run.fitness === baseline.fitness &&
        JSON.stringify(run.metrics) === JSON.stringify(baseline.metrics) &&
        run.activeNpcRatio === baseline.activeNpcRatio;
    });
  const safetyDeltas = {
    trafficCollisions: Number((meanMetric(evolved.runs, 'trafficCollisions') - meanMetric(planner.runs, 'trafficCollisions')).toFixed(6)),
    trafficVehicleContacts: Number((meanMetric(evolved.runs, 'trafficVehicleContacts') - meanMetric(planner.runs, 'trafficVehicleContacts')).toFixed(6)),
    barrierImpacts: Number((meanMetric(evolved.runs, 'barrierImpacts') - meanMetric(planner.runs, 'barrierImpacts')).toFixed(6)),
    offroadSampleRate: Number((meanMetric(evolved.runs, 'offroadSampleRate') - meanMetric(planner.runs, 'offroadSampleRate')).toFixed(6)),
    stoppedSampleRate: Number((meanMetric(evolved.runs, 'stoppedSampleRate') - meanMetric(planner.runs, 'stoppedSampleRate')).toFixed(6)),
    nearEdgeSampleRate: Number((meanMetric(evolved.runs, 'nearEdgeSampleRate') - meanMetric(planner.runs, 'nearEdgeSampleRate')).toFixed(6)),
    spinSampleRate: Number((meanMetric(evolved.runs, 'spinSampleRate') - meanMetric(planner.runs, 'spinSampleRate')).toFixed(6))
  };
  const safetyDeltasVsClone = {
    trafficCollisions: Number((meanMetric(evolved.runs, 'trafficCollisions') - meanMetric(clone.runs, 'trafficCollisions')).toFixed(6)),
    trafficVehicleContacts: Number((meanMetric(evolved.runs, 'trafficVehicleContacts') - meanMetric(clone.runs, 'trafficVehicleContacts')).toFixed(6)),
    barrierImpacts: Number((meanMetric(evolved.runs, 'barrierImpacts') - meanMetric(clone.runs, 'barrierImpacts')).toFixed(6)),
    offroadSampleRate: Number((meanMetric(evolved.runs, 'offroadSampleRate') - meanMetric(clone.runs, 'offroadSampleRate')).toFixed(6)),
    stoppedSampleRate: Number((meanMetric(evolved.runs, 'stoppedSampleRate') - meanMetric(clone.runs, 'stoppedSampleRate')).toFixed(6)),
    nearEdgeSampleRate: Number((meanMetric(evolved.runs, 'nearEdgeSampleRate') - meanMetric(clone.runs, 'nearEdgeSampleRate')).toFixed(6)),
    spinSampleRate: Number((meanMetric(evolved.runs, 'spinSampleRate') - meanMetric(clone.runs, 'spinSampleRate')).toFixed(6))
  };
  const pairedStatistics = {
    fitnessVsPlanner: pairedBootstrap(evolved.runs, planner.runs, 'fitness'),
    fitnessVsClone: pairedBootstrap(evolved.runs, clone.runs, 'fitness'),
    safetyVsPlanner: Object.fromEntries(['trafficCollisions', 'trafficVehicleContacts', 'barrierImpacts', 'offroadSampleRate', 'stoppedSampleRate', 'nearEdgeSampleRate', 'spinSampleRate'].map(key => [key, pairedBootstrap(evolved.runs, planner.runs, key)])),
    safetyVsClone: Object.fromEntries(['trafficCollisions', 'trafficVehicleContacts', 'barrierImpacts', 'offroadSampleRate', 'stoppedSampleRate', 'nearEdgeSampleRate', 'spinSampleRate'].map(key => [key, pairedBootstrap(evolved.runs, clone.runs, key)]))
  };
  const safetyUpperBounds = [...Object.values(pairedStatistics.safetyVsPlanner), ...Object.values(pairedStatistics.safetyVsClone)];
  const fitnessEvidence = pairedStatistics.fitnessVsPlanner.lower95 > 0 && pairedStatistics.fitnessVsClone.lower95 > 0;
  const safetyEvidence = safetyUpperBounds.every(item => item.upper95 <= 0);
  const validationGate = {
    scope: 'final acceptance only; never used for evolutionary selection',
    passed: plannerAnchorParity && fitnessEvidence && safetyEvidence,
    plannerAnchorMatchesPlannerExactly: plannerAnchorParity,
    fitnessImprovementSupportedVsBothBaselines: fitnessEvidence,
    safetyNonInferioritySupportedVsBothBaselines: safetyEvidence,
    method: 'paired percentile bootstrap over seed clusters (5,000 resamples); each seed cluster averages all environment/scenario cases for that seed',
    requiredFitnessLower95: '> 0 against both planner and clone',
    requiredSafetyUpper95: '<= 0 for collisions, contacts, barrier impacts, offroad rate, stopped rate, near-edge rate, and spin rate against both baselines'
  };

  const cloneByCase = new Map(clone.runs.map(run => [`${run.seed}|${run.environmentIndex}|${run.scenarioFamily}|${run.difficulty}`, run]));
  const perCaseComparisons = planner.runs.map(plannerRun => {
    const evolvedRun = evolved.runs.find(run => run.seed === plannerRun.seed && run.environmentIndex === plannerRun.environmentIndex && run.scenarioFamily === plannerRun.scenarioFamily && run.difficulty === plannerRun.difficulty);
    const cloneRun = cloneByCase.get(`${plannerRun.seed}|${plannerRun.environmentIndex}|${plannerRun.scenarioFamily}|${plannerRun.difficulty}`);
    return evolvedRun ? {
      seed: plannerRun.seed, environmentIndex: plannerRun.environmentIndex,
      scenarioFamily: plannerRun.scenarioFamily, difficulty: plannerRun.difficulty,
      fitnessDelta: Number((evolvedRun.fitness - plannerRun.fitness).toFixed(6)),
      trafficCollisionDelta: evolvedRun.metrics.trafficCollisions - plannerRun.metrics.trafficCollisions,
      trafficVehicleContactDelta: evolvedRun.metrics.trafficVehicleContacts - plannerRun.metrics.trafficVehicleContacts,
      stoppedSampleRateDelta: Number(((evolvedRun.metrics.stoppedSampleRate ?? 0) - (plannerRun.metrics.stoppedSampleRate ?? 0)).toFixed(6)),
      nearEdgeSampleRateDelta: Number(((evolvedRun.metrics.nearEdgeSampleRate ?? 0) - (plannerRun.metrics.nearEdgeSampleRate ?? 0)).toFixed(6)),
      spinSampleRateDelta: Number(((evolvedRun.metrics.spinSampleRate ?? 0) - (plannerRun.metrics.spinSampleRate ?? 0)).toFixed(6)),
      barrierImpactDelta: evolvedRun.metrics.barrierImpacts - plannerRun.metrics.barrierImpacts,
      offroadSampleRateDelta: Number((evolvedRun.metrics.offroadSampleRate - plannerRun.metrics.offroadSampleRate).toFixed(6)),
      distanceKmDelta: Number((evolvedRun.metrics.distanceKm - plannerRun.metrics.distanceKm).toFixed(4)),
      fitnessDeltaVsClone: cloneRun ? Number((evolvedRun.fitness - cloneRun.fitness).toFixed(6)) : null,
      trafficVehicleContactDeltaVsClone: cloneRun ? evolvedRun.metrics.trafficVehicleContacts - cloneRun.metrics.trafficVehicleContacts : null,
      barrierImpactDeltaVsClone: cloneRun ? evolvedRun.metrics.barrierImpacts - cloneRun.metrics.barrierImpacts : null,
      offroadSampleRateDeltaVsClone: cloneRun ? Number((evolvedRun.metrics.offroadSampleRate - cloneRun.metrics.offroadSampleRate).toFixed(6)) : null,
      stoppedSampleRateDeltaVsClone: cloneRun ? Number(((evolvedRun.metrics.stoppedSampleRate ?? 0) - (cloneRun.metrics.stoppedSampleRate ?? 0)).toFixed(6)) : null,
      nearEdgeSampleRateDeltaVsClone: cloneRun ? Number(((evolvedRun.metrics.nearEdgeSampleRate ?? 0) - (cloneRun.metrics.nearEdgeSampleRate ?? 0)).toFixed(6)) : null,
      spinSampleRateDeltaVsClone: cloneRun ? Number(((evolvedRun.metrics.spinSampleRate ?? 0) - (cloneRun.metrics.spinSampleRate ?? 0)).toFixed(6)) : null,
      trafficCollisionDeltaVsClone: cloneRun ? evolvedRun.metrics.trafficCollisions - cloneRun.metrics.trafficCollisions : null
    } : null;
  }).filter(Boolean);
  const safetyRegressionCaseCount = perCaseComparisons.filter(item =>
    item.trafficCollisionDelta > 0 || item.trafficVehicleContactDelta > 0 ||
    item.barrierImpactDelta > 0 || item.offroadSampleRateDelta > 0 ||
    item.stoppedSampleRateDelta > 0 || item.nearEdgeSampleRateDelta > 0 || item.spinSampleRateDelta > 0
  ).length;
  const safetyRegressionCaseCountVsClone = perCaseComparisons.filter(item =>
    item.trafficCollisionDeltaVsClone > 0 || item.trafficVehicleContactDeltaVsClone > 0 ||
    item.barrierImpactDeltaVsClone > 0 || item.offroadSampleRateDeltaVsClone > 0 ||
    item.stoppedSampleRateDeltaVsClone > 0 || item.nearEdgeSampleRateDeltaVsClone > 0 || item.spinSampleRateDeltaVsClone > 0
  ).length;
  const metricSpread = runs => Object.fromEntries(['distanceKm', 'trafficCollisions', 'trafficVehicleContacts', 'barrierImpacts', 'offroadSampleRate', 'brakeSampleRate', 'stoppedSampleRate', 'nearEdgeSampleRate', 'spinSampleRate'].map(key => {
    const values = runs.map(run => run.metrics[key] ?? 0);
    const mean = values.reduce((sum, value) => sum + value, 0) / Math.max(1, values.length);
    const sd = Math.sqrt(values.reduce((sum, value) => sum + (value - mean) ** 2, 0) / Math.max(1, values.length));
    return [key, { mean: Number(mean.toFixed(6)), standardDeviation: Number(sd.toFixed(6)), min: Math.min(...values), max: Math.max(...values) }];
  }));
  const appliedCandidateOffsets = history.reduce((sum, item) => sum + item.appliedCandidateOffsets, 0);
  return {
    report: {
      schemaVersion: 1,
      fitnessVersion: FITNESS_VERSION,
      algorithm: 'planner-anchored residual neuroevolution with lower-tail risk-adjusted elitism and tournament selection',
      seedModelId: seedPayload.modelId,
      seedModelWeightSha256: seedHash,
      plannerAnchorWeightSha256: plannerAnchorHash,
      randomSeed: options.seed,
      trainingSeeds: options.trainSeeds,
      validationSeeds: options.validationSeeds,
      secondsPerSimulation: options.seconds,
      generations: options.generations,
      populationSize: options.population,
      mutationSigmaStart: options.mutationSigma,
      mutationSigmaEnd: options.mutationSigmaEnd,
      mutationRate: options.mutationRate,
      riskWeight: options.riskWeight,
      riskQuantile: options.riskQuantile,
      eliteCount: options.eliteCount,
      selection: 'two-way tournament among top 50% ranked by mean fitness penalized by lower-tail CVaR; fixed planner anchor and elite copies; global best risk-adjusted checkpoint retained',
      environmentIndices: options.environmentIndices,
      scenarioFamilies: options.scenarioFamilies,
      validationEnvironmentIndices: options.validationEnvironmentIndices,
      validationScenarioFamilies: options.validationScenarioFamilies,
      difficulties: options.difficulties,
      frozenTensors: ['backbone.0.weight', 'backbone.0.bias', 'backbone.1.weight', 'backbone.1.bias', 'backbone.4.weight', 'backbone.4.bias', 'backbone.5.weight', 'backbone.5.bias', 'maneuver_head.weight', 'maneuver_head.bias'],
      evolvableTensors: ['offset_head.0.weight', 'offset_head.0.bias'],
      evolutionTarget: '65-parameter residual output head only; planner-clone backbone is frozen and zero residual is an exact planner no-op',
      selectionObjective: 'mean case fitness minus riskWeight times the gap between mean and mean fitness in the worst riskQuantile fraction of training cases; raw mean fitness remains separately reported and is used for final held-out comparisons.',
      fitnessDefinition: 'fitness v2 per case: 100*meanDistanceKmPerSpawnedNpc + 20*activeNpcRatio - 100*trafficCollisions - 20*barrierImpacts - 8*trafficVehicleContacts - 250*offroadSampleRate - 10*brakeSampleRate - 25*stoppedSampleRate - 25*nearEdgeSampleRate - 25*spinSampleRate; individual fitness is the arithmetic mean across identical training cases. Weights are provisional design tradeoffs, not statistically calibrated.',
      fitnessComponentsReportedSeparately: ['mean per-NPC distance (progress proxy)', 'active NPC ratio', 'traffic collisions', 'traffic vehicle contacts', 'barrier impacts', 'offroad rate', 'brake rate', 'stopped rate', 'near-edge rate', 'spin rate'],
      fitnessLimitations: 'Headless scenarios do not model full race placement or lap time; per-NPC distance is a throughput proxy. The score includes near-edge and sustained-spin penalties, but does not yet measure sustained lateral oscillation directly.',
      simulationAuthority: 'RaceSim, Physics, RoadPatternEngine, NpcPlanner safe-candidate diagnostics and collision handling; neural model only ranks already-safe corridor candidates.',
      trainingHistory: history,
      trainingBest: {
        individualId: globalBest.id,
        parentId: globalBest.parentId,
        origin: globalBest.origin,
        fitness: globalBest.evaluation.fitness,
      selectionFitness: globalBest.evaluation.selectionFitness,
      lowerTailMean: globalBest.evaluation.lowerTailMean,
        meanFitness: globalBest.evaluation.meanFitness ?? globalBest.evaluation.fitness,
        worstCaseFitness: globalBest.evaluation.worstCaseFitness ?? globalBest.evaluation.fitness,
        weightSha256: payloadHash(globalBest.payload),
        runs: globalBest.evaluation.runs
      },
      heldOutValidation: {
        plannerFitness: planner.fitness,
        plannerAnchorFitness: anchor.fitness,
        plannerAnchorParity,
        pairedStatistics,
        validationGate,
        safetyDeltasVsClone,
        
        plannerMeanFitness: planner.meanFitness ?? planner.fitness,
        plannerFitnessSpread: { standardDeviation: planner.standardDeviation, p10: planner.p10Fitness, median: planner.medianFitness, p90: planner.p90Fitness },
        plannerMetricSpread: metricSpread(planner.runs),
        cloneFitness: clone.fitness,
        cloneMeanFitness: clone.meanFitness ?? clone.fitness,
        cloneFitnessSpread: { standardDeviation: clone.standardDeviation, p10: clone.p10Fitness, median: clone.medianFitness, p90: clone.p90Fitness },
        cloneMetricSpread: metricSpread(clone.runs),
        evolvedFitness: evolved.fitness,
        evolvedMeanFitness: evolved.meanFitness ?? evolved.fitness,
        evolvedFitnessSpread: { standardDeviation: evolved.standardDeviation, p10: evolved.p10Fitness, median: evolved.medianFitness, p90: evolved.p90Fitness },
        evolvedMetricSpread: metricSpread(evolved.runs),
        evolvedWorstCaseFitness: evolved.worstCaseFitness ?? evolved.fitness,
        fitnessDeltaVsClone: Number((evolved.fitness - clone.fitness).toFixed(6)),
        fitnessDeltaVsPlanner: Number((evolved.fitness - planner.fitness).toFixed(6)),
        safetyDeltasVsPlanner: safetyDeltas,
        safetyNonRegressionVsPlanner: Object.values(safetyDeltas).every(delta => delta <= 0),
        candidateBeatsPlannerOnValidation: evolved.fitness > planner.fitness && safetyRegressionCaseCount === 0,
        cloneRuns: clone.runs,
        plannerRuns: planner.runs,
        evolvedRuns: evolved.runs,
        perCaseComparisons,
        safetyRegressionCaseCount,
        safetyRegressionCaseCountVsClone,
        safeCorridorApplicationRate: Number((evolved.runs.reduce((sum, run) => sum + run.neural.candidateOffsetsApplied, 0) / Math.max(1, evolved.runs.reduce((sum, run) => sum + run.neural.decisions, 0))).toFixed(6)),
        evolvedCandidateOffsetsApplied: evolved.runs.reduce((sum, run) => sum + run.neural.candidateOffsetsApplied, 0),
        cloneCandidateOffsetsApplied: clone.runs.reduce((sum, run) => sum + run.neural.candidateOffsetsApplied, 0)
      },
      lineageChecks: {
        seedPolicyWasEvaluated: history[0].lineage.some(item => item.origin === 'planner-no-op-anchor'),
        plannerAnchorWasEvaluated: history.every(item => item.lineage.some(candidate => candidate.origin === 'planner-no-op-anchor')),
        generationCount: history.length,
        populationEvaluations: history.reduce((sum, item) => sum + item.evaluatedIndividuals, 0),
        simulationRuns: history.reduce((sum, item) => sum + item.evaluatedSimulationRuns, 0),
        trainingCaseCountPerIndividual: options.trainSeeds.length * options.environmentIndices.length * options.scenarioFamilies.length * options.difficulties.length,
        actualNeuralDecisions: history.reduce((sum, item) => sum + item.actualNeuralDecisions, 0),
        appliedCandidateOffsets: history.reduce((sum, item) => sum + item.appliedCandidateOffsets, 0),
        finalBestDiffersFromClone: payloadHash(globalBest.payload) !== seedHash,
        finalBestDiffersFromPlannerAnchor: payloadHash(globalBest.payload) !== plannerAnchorHash
      }
    },
    bestPayload: globalBest.payload
  };
}

function main() {
  const options = parseArgs(process.argv.slice(2));
  const seedPayload = JSON.parse(readFileSync(options.seedModel, 'utf8'));
  const result = runNeuroevolution({ seedPayload, options });
  const outputDir = path.resolve(options.output);
  mkdirSync(outputDir, { recursive: true });
  const checkpoint = {
    ...result.bestPayload,
    neuroevolution: {
      algorithm: result.report.algorithm,
      outputSemantics: 'planner-residual-v1',
      seedModelWeightSha256: result.report.seedModelWeightSha256,
      plannerAnchorWeightSha256: result.report.plannerAnchorWeightSha256,
      evolvedWeightSha256: result.report.trainingBest.weightSha256,
      fitnessVersion: FITNESS_VERSION,
      validationFitnessDeltaVsClone: result.report.heldOutValidation.fitnessDeltaVsClone
    }
  };
  const checkpointPath = path.join(outputDir, 'npc-tactical-policy-neuroevolved.json');
  const reportPath = path.join(outputDir, 'neuroevolution-report.json');
  writeFileSync(checkpointPath, JSON.stringify(checkpoint) + '\n');
  const reloadedCheckpoint = JSON.parse(readFileSync(checkpointPath, 'utf8'));
  const validationOptions = { ...options, environmentIndices: options.validationEnvironmentIndices, scenarioFamilies: options.validationScenarioFamilies };
  const reloadedEvaluation = evaluatePayload(reloadedCheckpoint, options.validationSeeds, validationOptions);
  assert.deepEqual(reloadedEvaluation.runs, result.report.heldOutValidation.evolvedRuns,
    'reloaded checkpoint must reproduce held-out simulation results exactly');
  result.report.persistenceCheck = {
    checkpointReloaded: true,
    heldOutRunCount: reloadedEvaluation.runs.length,
    exactHeldOutSimulationReplay: true,
    reloadedWeightSha256: payloadHash(reloadedCheckpoint),
    savedCheckpointUsesValidatedInferenceLoader: Boolean(createNpcNeuralPolicy(reloadedCheckpoint))
  };
  writeFileSync(reportPath, JSON.stringify(result.report, null, 2) + '\n');
  process.stdout.write(JSON.stringify({
    checkpoint: checkpointPath,
    checkpointSha256: createHash('sha256').update(readFileSync(checkpointPath)).digest('hex'),
    report: reportPath,
    trainingBestFitness: result.report.trainingBest.fitness,
    validationFitnessDelta: result.report.heldOutValidation.fitnessDelta,
    lineageChecks: result.report.lineageChecks
  }, null, 2) + '\n');
}

const isMain = process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url);
if (isMain) main();
