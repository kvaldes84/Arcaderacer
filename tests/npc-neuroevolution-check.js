import assert from 'node:assert/strict';
import { computeRiskAdjustedFitness, createPlannerAnchoredPayload, runNeuroevolution } from '../training/npc-headless/neuroevolution.js';

const zeros = count => Array(count).fill(0);
const matrix = (rows, columns) => Array.from({ length: rows }, () => zeros(columns));

function makeSeedPolicy() {
  return {
    formatVersion: 1,
    modelId: 'npc-tactical-policy-v1',
    architecture: { inputFeatures: 186, layerNormEpsilon: 1e-5 },
    metadata: { observationSchemaVersion: 1, inputFeatureCount: 186 },
    observationSchema: { observationSchemaVersion: 1, inputFeatureCount: 186 },
    weights: {
      'backbone.0.weight': matrix(128, 186),
      'backbone.0.bias': zeros(128),
      'backbone.1.weight': zeros(128),
      'backbone.1.bias': zeros(128),
      'backbone.4.weight': matrix(64, 128),
      'backbone.4.bias': zeros(64),
      'backbone.5.weight': zeros(64),
      'backbone.5.bias': zeros(64),
      'maneuver_head.weight': matrix(4, 64),
      'maneuver_head.bias': zeros(4),
      'offset_head.0.weight': matrix(1, 64),
      'offset_head.0.bias': zeros(1)
    }
  };
}

const riskExample = computeRiskAdjustedFitness({
  fitness: 28,
  meanFitness: 28,
  runs: [{ fitness: 100 }, { fitness: 100 }, { fitness: 100 }, { fitness: -80 }, { fitness: -80 }]
}, 0.5, 0.4);
assert.equal(riskExample.lowerTailMean, -80);
assert.equal(riskExample.selectionFitness, -26,
  'risk-aware selection must penalize candidates whose mean hides poor lower-tail outcomes');
assert.throws(() => computeRiskAdjustedFitness({ fitness: 1 }, 1.1, 0.2), /risk weight/);

const options = {
  riskWeight: 0.5,
  riskQuantile: 0.2,
  seed: 12345,
  generations: 3,
  population: 4,
  seconds: 1,
  mutationSigma: 0.02,
  mutationSigmaEnd: 0.005,
  mutationRate: 0.05,
  eliteCount: 1,
  trainSeeds: [11, 22],
  validationSeeds: [33, 44],
  environmentIndices: [0],
  scenarioFamilies: ['baseline'],
  validationEnvironmentIndices: [0, 1],
  validationScenarioFamilies: ['baseline'],
  difficulties: ['NORMAL'],
  maxCostDelta: 0.05,
  maxTtcLoss: 0,
  maxOffsetDelta: 0.5
};
let evaluationCalls = 0;
const evaluate = (payload, seeds) => {
  evaluationCalls++;
  const residualWeights = payload.weights['offset_head.0.weight'][0];
  const fitness = (residualWeights.reduce((sum, value) => sum + Math.abs(value), 0) +
    Math.abs(payload.weights['offset_head.0.bias'][0])) * 100;
  return {
    fitness,
    runs: seeds.map(seed => ({
      seed, fitness, activeNpcCount: 4, metrics: { trafficCollisions: 0, trafficVehicleContacts: 0, barrierImpacts: 0, offroadSampleRate: 0 },
      neural: { decisions: 5, candidateOffsetsApplied: 2 }
    }))
  };
};

const evaluateBaseline = seeds => ({
  fitness: 0,
  runs: seeds.map(seed => ({
    seed, fitness: 0, activeNpcCount: 4,
    metrics: { trafficCollisions: 0, trafficVehicleContacts: 0, barrierImpacts: 0, offroadSampleRate: 0 }
  }))
});
const seed = makeSeedPolicy();
const anchor = createPlannerAnchoredPayload(seed);
assert.deepEqual(anchor.weights['backbone.0.weight'], seed.weights['backbone.0.weight'],
  'planner-trained feature extractor must be retained');
assert.ok(anchor.weights['offset_head.0.weight'][0].every(value => value === 0),
  'planner anchor must initialize every residual output weight to zero');
assert.equal(anchor.weights['offset_head.0.bias'][0], 0,
  'planner anchor must initialize residual bias to zero');
assert.equal(anchor.neuroevolution.outputSemantics, 'planner-residual-v1');
const first = runNeuroevolution({ seedPayload: seed, options, evaluate, evaluateBaseline });
assert.equal(evaluationCalls, options.generations * options.population + 3,
  'every population member, clone, planner anchor, and evolved checkpoint must be evaluated');
assert.equal(first.report.trainingHistory.length, options.generations);
assert.equal(first.report.riskWeight, options.riskWeight);
assert.equal(first.report.riskQuantile, options.riskQuantile);
assert.ok(first.report.trainingHistory.every(generation => generation.evaluatedIndividuals === options.population));
assert.ok(first.report.trainingHistory.every(generation => generation.mutatedIndividuals > 0));
assert.ok(first.report.trainingHistory.every(generation => generation.uniqueWeightHashes > 1));
assert.ok(first.report.trainingHistory.every(generation => generation.lineage.length === options.population));
assert.ok(first.report.trainingHistory.every(generation => generation.mutationRate === options.mutationRate),
  'generation reports must expose the actual per-parameter mutation rate');
assert.ok(first.report.trainingHistory.every(generation => generation.riskWeight === options.riskWeight && generation.riskQuantile === options.riskQuantile),
  'risk-aware selection settings must be recorded for every generation');
assert.ok(first.report.trainingHistory.every(generation => Number.isFinite(generation.bestSelectionFitness) && Number.isFinite(generation.bestLowerTailMean)),
  'risk-adjusted objective and lower-tail fitness must be reported separately');
assert.ok(first.report.trainingHistory.every(generation => generation.mutationSigma > 0),
  'generation reports must expose the annealed mutation scale');
assert.equal(first.report.heldOutValidation.validationGate.scope, 'final acceptance only; never used for evolutionary selection');
assert.deepEqual(Object.keys(first.report.heldOutValidation.pairedStatistics.safetyVsClone).sort(),
  ['barrierImpacts', 'nearEdgeSampleRate', 'offroadSampleRate', 'spinSampleRate', 'stoppedSampleRate', 'trafficCollisions', 'trafficVehicleContacts'].sort(),
  'safety non-inferiority must cover every required metric against the clone baseline');
assert.equal(first.report.heldOutValidation.pairedStatistics.fitnessVsPlanner.seedClusters, options.validationSeeds.length,
  'confidence intervals must resample independent seed clusters, not correlated environment/scenario rows');

assert.equal(first.report.lineageChecks.seedPolicyWasEvaluated, true);
assert.equal(first.report.heldOutValidation.plannerAnchorParity, true,
  'zero residual must reproduce the deterministic planner exactly on held-out simulations');
assert.equal(first.report.lineageChecks.populationEvaluations, options.generations * options.population);
assert.ok(first.report.lineageChecks.simulationRuns > 0);
assert.ok(first.report.lineageChecks.finalBestDiffersFromClone);
assert.ok(first.bestPayload.weights['offset_head.0.weight'][0].some(value => value !== 0) ||
  first.bestPayload.weights['offset_head.0.bias'][0] !== 0,
  'selected offspring must contain evolved residual weights');
assert.deepEqual(first.bestPayload.weights['maneuver_head.weight'], seed.weights['maneuver_head.weight'],
  'unused maneuver head must remain frozen because it does not affect candidate simulation');
assert.deepEqual(first.bestPayload.weights['maneuver_head.bias'], seed.weights['maneuver_head.bias'],
  'unused maneuver head bias must remain frozen');
assert.deepEqual(first.report.evolvableTensors, ['offset_head.0.weight', 'offset_head.0.bias']);
assert.equal(first.report.lineageChecks.plannerAnchorWasEvaluated, true);
assert.ok(first.report.trainingHistory.every(generation => generation.lineage.find(item => item.origin === 'planner-no-op-anchor').mutation.total === 65),
  'only the 65 residual output parameters may evolve');
assert.deepEqual(first.report.frozenTensors, ['backbone.0.weight', 'backbone.0.bias', 'backbone.1.weight', 'backbone.1.bias', 'backbone.4.weight', 'backbone.4.bias', 'backbone.5.weight', 'backbone.5.bias', 'maneuver_head.weight', 'maneuver_head.bias']);

evaluationCalls = 0;
const second = runNeuroevolution({ seedPayload: seed, options, evaluate, evaluateBaseline });
assert.equal(JSON.stringify(first.report), JSON.stringify(second.report),
  'same seed and fitness observations must reproduce the complete evolution report');
assert.equal(JSON.stringify(first.bestPayload), JSON.stringify(second.bestPayload),
  'same seed must reproduce the evolved checkpoint');

assert.throws(() => runNeuroevolution({
  seedPayload: { ...seed, modelId: 'unrelated-model' }, options, evaluate, evaluateBaseline
}), /validated v1 driving clone/);

process.stdout.write('Clone-seeded neuroevolution selection, mutation, lineage, held-out evaluation, and determinism checks passed.\n');
