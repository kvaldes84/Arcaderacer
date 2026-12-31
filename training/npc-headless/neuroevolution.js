import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { readFileSync, writeFileSync, mkdirSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { createNpcNeuralPolicy } from '../npc-neural/inference.js';
import { runNpcNeuralScenario } from './neural-shadow.js';
import { runNpcHeadlessScenario } from './simulation.js';

const DEFAULT_TRAIN_SEEDS = [5001, 5002, 5003, 5004];
const DEFAULT_VALIDATION_SEEDS = [6001, 6002, 6003, 6004];
const FITNESS_VERSION = 1;

function parseArgs(argv) {
  const values = Object.fromEntries(argv.map(arg => {
    const index = arg.indexOf('=');
    if (!arg.startsWith('--') || index < 3) throw new TypeError('Expected --name=value argument: ' + arg);
    return [arg.slice(2, index), arg.slice(index + 1)];
  }));
  const list = (name, fallback) => (values[name] ?? fallback.join(',')).split(',').map(Number);
  const options = {
    seedModel: values['seed-model'],
    output: values.output ?? 'artifacts/npc-neuroevolution',
    generations: Number(values.generations ?? 6),
    population: Number(values.population ?? 8),
    seconds: Number(values.seconds ?? 30),
    mutationSigma: Number(values['mutation-sigma'] ?? 0.012),
    maxCostDelta: Number(values['max-cost-delta'] ?? 0.05),
    maxTtcLoss: Number(values['max-ttc-loss'] ?? 0),
    maxOffsetDelta: Number(values['max-offset-delta'] ?? 0.5),
    seed: Number(values.seed ?? 864209),
    trainSeeds: list('seeds', DEFAULT_TRAIN_SEEDS),
    validationSeeds: list('validation-seeds', DEFAULT_VALIDATION_SEEDS)
  };
  if (!options.seedModel) throw new TypeError('--seed-model is required');
  if (!Number.isInteger(options.generations) || options.generations < 1 || options.generations > 100) throw new RangeError('generations must be 1..100');
  if (!Number.isInteger(options.population) || options.population < 4 || options.population > 64) throw new RangeError('population must be 4..64');
  if (!Number.isFinite(options.seconds) || options.seconds <= 0 || options.seconds > 300) throw new RangeError('seconds must be >0 and <=300');
  if (!Number.isFinite(options.mutationSigma) || options.mutationSigma <= 0 || options.mutationSigma > 0.25) throw new RangeError('mutation-sigma must be >0 and <=0.25');
  for (const [name, seeds] of [['training', options.trainSeeds], ['validation', options.validationSeeds]]) {
    if (!seeds.length || seeds.some(seed => !Number.isInteger(seed) || seed < 0) || new Set(seeds).size !== seeds.length) {
      throw new RangeError(name + ' seeds must be unique non-negative integers');
    }
  }
  if (options.trainSeeds.some(seed => options.validationSeeds.includes(seed))) throw new Error('training and validation seeds must be disjoint');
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

function mutatePayload(source, sigma, random) {
  const payload = clonePayload(source);
  let mutatedParameterCount = 0;
  let totalParameterCount = 0;
  for (const [tensorName, values] of Object.entries(payload.weights)) {
    if (tensorName.startsWith('maneuver_head.')) continue;
    const mutate = target => {
      if (Array.isArray(target)) {
        for (let index = 0; index < target.length; index++) {
          if (Array.isArray(target[index])) mutate(target[index]);
          else {
            totalParameterCount++;
            if (random() < 0.95) {
              target[index] = Math.fround(target[index] + gaussian(random) * sigma);
              mutatedParameterCount++;
            }
          }
        }
      }
    };
    mutate(values);
  }
  if (mutatedParameterCount === 0) throw new Error('mutation produced no changed parameters');
  return { payload, mutatedParameterCount, totalParameterCount };
}

function flattenFitness(result) {
  const m = result.metrics;
  // Every term is derived from the completed production RaceSim run.
  return m.distanceKm * 100
    + result.activeNpcCount * 12
    - m.trafficCollisions * 25
    - m.barrierImpacts * 10
    - m.trafficVehicleContacts * 4
    - m.offroadSampleRate * 150
    - m.brakeSampleRate * 8;
}

function evaluatePayload(payload, seeds, options) {
  const policy = createNpcNeuralPolicy(payload);
  const runs = seeds.map(seed => {
    const result = runNpcNeuralScenario({
      policy, seed, seconds: options.seconds, difficulty: 'NORMAL', mode: 'candidate',
      maxCostDelta: options.maxCostDelta, maxTtcLoss: options.maxTtcLoss,
      maxOffsetDelta: options.maxOffsetDelta
    });
    if (result.neural.decisions === 0 || result.metrics.npcSamples === 0) {
      throw new Error('candidate did not execute in the production simulation for seed ' + seed);
    }
    return {
      seed,
      fitness: Number(flattenFitness(result).toFixed(6)),
      activeNpcCount: result.activeNpcCount,
      metrics: result.metrics,
      neural: result.neural,
      simulatedSeconds: result.simulatedSeconds
    };
  });
  return {
    fitness: Number((runs.reduce((sum, run) => sum + run.fitness, 0) / runs.length).toFixed(6)),
    runs
  };
}

function payloadHash(payload) {
  return createHash('sha256').update(JSON.stringify(payload.weights)).digest('hex');
}

function rankPopulation(population) {
  return [...population].sort((a, b) => b.evaluation.fitness - a.evaluation.fitness || a.id - b.id);
}

function tournament(ranked, random) {
  const limit = Math.max(2, Math.ceil(ranked.length / 2));
  const first = ranked[Math.floor(random() * limit)];
  const second = ranked[Math.floor(random() * limit)];
  return first.evaluation.fitness >= second.evaluation.fitness ? first : second;
}

function evaluatePlannerBaseline(seeds, options) {
  const runs = seeds.map(seed => {
    const result = runNpcHeadlessScenario({ seed, seconds: options.seconds, difficulty: 'NORMAL' });
    return {
      seed,
      fitness: Number(flattenFitness(result).toFixed(6)),
      activeNpcCount: result.activeNpcCount,
      metrics: result.metrics,
      simulatedSeconds: result.simulatedSeconds
    };
  });
  return {
    fitness: Number((runs.reduce((sum, run) => sum + run.fitness, 0) / runs.length).toFixed(6)),
    runs
  };
}

function meanMetric(runs, key) {
  return runs.reduce((sum, run) => sum + run.metrics[key], 0) / Math.max(1, runs.length);
}

export function runNeuroevolution({ seedPayload, options, evaluate = evaluatePayload, evaluateBaseline = evaluatePlannerBaseline } = {}) {
  validateSeedModel(seedPayload);
  const random = seededRandom(options.seed);
  const population = [];
  const seedHash = payloadHash(seedPayload);
  population.push({ id: 0, payload: clonePayload(seedPayload), origin: 'unchanged-clone', parentId: null, mutation: { count: 0, total: 0 } });
  for (let id = 1; id < options.population; id++) {
    const mutation = mutatePayload(seedPayload, options.mutationSigma, random);
    population.push({ id, payload: mutation.payload, origin: 'clone-mutation', parentId: 0, mutation: { count: mutation.mutatedParameterCount, total: mutation.totalParameterCount } });
  }

  const history = [];
  let nextId = population.length;
  let globalBest = null;
  let current = population;
  for (let generation = 0; generation < options.generations; generation++) {
    for (const individual of current) {
      individual.evaluation = evaluate(individual.payload, options.trainSeeds, options);
      if (!Number.isFinite(individual.evaluation.fitness)) throw new Error('non-finite measured fitness for individual ' + individual.id);
    }
    const ranked = rankPopulation(current);
    const best = ranked[0];
    if (!globalBest || best.evaluation.fitness > globalBest.evaluation.fitness) {
      globalBest = { ...best, payload: clonePayload(best.payload) };
    }
    history.push({
      generation,
      evaluatedIndividuals: current.length,
      bestFitness: best.evaluation.fitness,
      meanFitness: Number((current.reduce((sum, item) => sum + item.evaluation.fitness, 0) / current.length).toFixed(6)),
      worstFitness: ranked[ranked.length - 1].evaluation.fitness,
      bestIndividualId: best.id,
      bestParentId: best.parentId,
      bestOrigin: best.origin,
      bestWeightSha256: payloadHash(best.payload),
      bestMutation: best.mutation,
      lineage: current.map(item => ({
        id: item.id, parentId: item.parentId, origin: item.origin,
        mutation: item.mutation, fitness: item.evaluation.fitness,
        weightSha256: payloadHash(item.payload)
      })),
      mutatedIndividuals: current.filter(item => item.mutation.count > 0).length,
      uniqueWeightHashes: new Set(current.map(item => payloadHash(item.payload))).size,
      evaluatedSimulationRuns: current.length * options.trainSeeds.length,
      actualNeuralDecisions: current.reduce((sum, item) => sum + item.evaluation.runs.reduce((n, run) => n + run.neural.decisions, 0), 0),
      appliedCandidateOffsets: current.reduce((sum, item) => sum + item.evaluation.runs.reduce((n, run) => n + run.neural.candidateOffsetsApplied, 0), 0)
    });
    if (generation === options.generations - 1) break;

    const eliteCount = Math.max(2, Math.floor(options.population * 0.25));
    const next = ranked.slice(0, eliteCount).map(item => ({
      id: nextId++, payload: clonePayload(item.payload), origin: 'elite-copy',
      parentId: item.id, mutation: { count: 0, total: item.mutation.total }
    }));
    while (next.length < options.population) {
      const parent = tournament(ranked, random);
      const mutation = mutatePayload(parent.payload, options.mutationSigma, random);
      next.push({
        id: nextId++, payload: mutation.payload, origin: 'selected-parent-mutation',
        parentId: parent.id,
        mutation: { count: mutation.mutatedParameterCount, total: mutation.totalParameterCount }
      });
    }
    current = next;
  }

  const clone = evaluate(seedPayload, options.validationSeeds, options);
  const evolved = evaluate(globalBest.payload, options.validationSeeds, options);
  const planner = evaluateBaseline(options.validationSeeds, options);
  const safetyDeltas = {
    trafficCollisions: Number((meanMetric(evolved.runs, 'trafficCollisions') - meanMetric(planner.runs, 'trafficCollisions')).toFixed(6)),
    trafficVehicleContacts: Number((meanMetric(evolved.runs, 'trafficVehicleContacts') - meanMetric(planner.runs, 'trafficVehicleContacts')).toFixed(6)),
    barrierImpacts: Number((meanMetric(evolved.runs, 'barrierImpacts') - meanMetric(planner.runs, 'barrierImpacts')).toFixed(6)),
    offroadSampleRate: Number((meanMetric(evolved.runs, 'offroadSampleRate') - meanMetric(planner.runs, 'offroadSampleRate')).toFixed(6))
  };
  const appliedCandidateOffsets = history.reduce((sum, item) => sum + item.appliedCandidateOffsets, 0);
  if (appliedCandidateOffsets === 0) throw new Error('neuroevolution produced no applied neural corridor decisions; refusing to report a completed driving evolution run');
  return {
    report: {
      schemaVersion: 1,
      fitnessVersion: FITNESS_VERSION,
      algorithm: 'clone-seeded neuroevolution with elitism and tournament selection',
      seedModelId: seedPayload.modelId,
      seedModelWeightSha256: seedHash,
      randomSeed: options.seed,
      trainingSeeds: options.trainSeeds,
      validationSeeds: options.validationSeeds,
      secondsPerSimulation: options.seconds,
      generations: options.generations,
      populationSize: options.population,
      mutationSigma: options.mutationSigma,
      frozenTensors: ['maneuver_head.weight', 'maneuver_head.bias'],
      evolutionTarget: 'shared backbone and corridor-preference output head; unused maneuver-classification head is frozen',
      fitnessDefinition: '100*distanceKm + 12*activeNpcCount - 25*trafficCollisions - 10*barrierImpacts - 4*trafficVehicleContacts - 150*offroadSampleRate - 8*brakeSampleRate',
      simulationAuthority: 'RaceSim, Physics, RoadPatternEngine, NpcPlanner safe-candidate diagnostics and collision handling; neural model only ranks already-safe corridor candidates.',
      trainingHistory: history,
      trainingBest: {
        individualId: globalBest.id,
        parentId: globalBest.parentId,
        origin: globalBest.origin,
        fitness: globalBest.evaluation.fitness,
        weightSha256: payloadHash(globalBest.payload),
        runs: globalBest.evaluation.runs
      },
      heldOutValidation: {
        plannerFitness: planner.fitness,
        cloneFitness: clone.fitness,
        evolvedFitness: evolved.fitness,
        fitnessDeltaVsClone: Number((evolved.fitness - clone.fitness).toFixed(6)),
        fitnessDeltaVsPlanner: Number((evolved.fitness - planner.fitness).toFixed(6)),
        safetyDeltasVsPlanner: safetyDeltas,
        safetyNonRegressionVsPlanner: Object.values(safetyDeltas).every(delta => delta <= 0),
        candidateBeatsPlannerOnValidation: evolved.fitness > planner.fitness && Object.values(safetyDeltas).every(delta => delta <= 0),
        cloneRuns: clone.runs,
        plannerRuns: planner.runs,
        evolvedRuns: evolved.runs,
        evolvedCandidateOffsetsApplied: evolved.runs.reduce((sum, run) => sum + run.neural.candidateOffsetsApplied, 0),
        cloneCandidateOffsetsApplied: clone.runs.reduce((sum, run) => sum + run.neural.candidateOffsetsApplied, 0)
      },
      lineageChecks: {
        seedPolicyWasEvaluated: history[0].lineage.some(item => item.origin === 'unchanged-clone'),
        generationCount: history.length,
        populationEvaluations: history.reduce((sum, item) => sum + item.evaluatedIndividuals, 0),
        simulationRuns: history.reduce((sum, item) => sum + item.evaluatedSimulationRuns, 0),
        actualNeuralDecisions: history.reduce((sum, item) => sum + item.actualNeuralDecisions, 0),
        appliedCandidateOffsets: history.reduce((sum, item) => sum + item.appliedCandidateOffsets, 0),
        finalBestDiffersFromClone: payloadHash(globalBest.payload) !== seedHash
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
      seedModelWeightSha256: result.report.seedModelWeightSha256,
      evolvedWeightSha256: result.report.trainingBest.weightSha256,
      fitnessVersion: FITNESS_VERSION,
      validationFitnessDeltaVsClone: result.report.heldOutValidation.fitnessDeltaVsClone
    }
  };
  const checkpointPath = path.join(outputDir, 'npc-tactical-policy-neuroevolved.json');
  const reportPath = path.join(outputDir, 'neuroevolution-report.json');
  writeFileSync(checkpointPath, JSON.stringify(checkpoint) + '\n');
  const reloadedCheckpoint = JSON.parse(readFileSync(checkpointPath, 'utf8'));
  const reloadedEvaluation = evaluatePayload(reloadedCheckpoint, options.validationSeeds, options);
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
