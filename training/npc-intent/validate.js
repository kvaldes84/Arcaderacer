import fs from 'node:fs';
import path from 'node:path';
import readline from 'node:readline';
import { CONFIG } from '../../src/config.js';
import {
  flattenTrafficIntentObservation,
  NPC_TRAFFIC_INTENT_CLASSES,
  NPC_TRAFFIC_INTENT_DATASET_VERSION,
  NPC_TRAFFIC_INTENT_BASELINE_PREDICTOR_VERSION,
  NPC_TRAFFIC_INTENT_DIRECTION_THRESHOLD,
  NPC_TRAFFIC_INTENT_DIRECTION_THRESHOLD,
  NPC_TRAFFIC_INTENT_HORIZONS,
  NPC_TRAFFIC_INTENT_EGO_FEATURES,
  NPC_TRAFFIC_INTENT_INPUT_FEATURES,
  NPC_TRAFFIC_INTENT_SCHEMA_VERSION
} from './observation.js';
import { NPC_SCENARIO_FAMILIES } from '../npc-headless/scenario-runtime.js';
import { NPC_MAX_OBSTACLES, NPC_OBSTACLE_FEATURES } from '../npc-headless/observation.js';

function parseArgs(argv) {
  const args = {};
  for (const value of argv) {
    const match = /^--([^=]+)=(.*)$/.exec(value);
    if (!match) throw new TypeError('Expected --name=value argument, received: ' + value);
    args[match[1]] = match[2];
  }
  if (!args.input) throw new TypeError('--input is required');
  return { input: args.input, output: args.output || null };
}

export async function validateTrafficIntentDataset(inputPath) {
  const counts = {
    intent: Object.fromEntries(NPC_TRAFFIC_INTENT_CLASSES.map(value => [value, 0])),
    scenario: {},
    difficulty: {},
    environment: {},
    seed: {},
    intentByScenario: {},
    intentByDifficulty: {},
    intentByEnvironment: {}
  };
  const baselineErrorStats = Object.fromEntries(NPC_TRAFFIC_INTENT_HORIZONS.map(value => [value.toFixed(1), { count: 0, sum: 0 }]));
  const velocityErrorStats = Object.fromEntries(NPC_TRAFFIC_INTENT_HORIZONS.map(value => [value.toFixed(1), { count: 0, sum: 0 }]));
  let baselineIntentCorrect = 0;
  const deltaStats = Object.fromEntries(NPC_TRAFFIC_INTENT_HORIZONS.map(value => [
    value.toFixed(1), { count: 0, sum: 0, max: 0, histogram: new Array(221).fill(0) }
  ]));
  let lineNumber = 0;
  let sampleCount = 0;
  let minSeed = Infinity;
  let maxSeed = -Infinity;

  const stream = fs.createReadStream(inputPath, { encoding: 'utf8' });
  const lines = readline.createInterface({ input: stream, crlfDelay: Infinity });
  for await (const line of lines) {
    lineNumber++;
    if (!line.trim()) continue;
    let record;
    try {
      record = JSON.parse(line);
    } catch {
      throw new Error('Invalid JSON at line ' + lineNumber);
    }
    if (record.datasetVersion !== NPC_TRAFFIC_INTENT_DATASET_VERSION ||
        record.baselinePredictorVersion !== NPC_TRAFFIC_INTENT_BASELINE_PREDICTOR_VERSION ||
        record.observationSchemaVersion !== NPC_TRAFFIC_INTENT_SCHEMA_VERSION ||
        record.inputFeatureCount !== NPC_TRAFFIC_INTENT_INPUT_FEATURES) {
      throw new Error('Dataset or schema version mismatch at line ' + lineNumber);
    }
    const episode = record.episode;
    if (!episode || !Number.isInteger(episode.seed) || episode.seed < 0 ||
        !Number.isInteger(episode.step) || episode.step < 0 ||
        !Number.isInteger(episode.environmentIndex) || episode.environmentIndex < 0 ||
        episode.environmentIndex >= CONFIG.ENVIRONMENTS.length ||
        !['EASY', 'NORMAL', 'HARD'].includes(episode.difficulty) ||
        !NPC_SCENARIO_FAMILIES.includes(episode.scenarioFamily) ||
        !Number.isInteger(episode.subjectIndex) || episode.subjectIndex < 0 ||
        episode.subjectIndex >= CONFIG.TRAFFIC.COUNT) {
      throw new Error('Invalid episode metadata at line ' + lineNumber);
    }
    try {
      const features = flattenTrafficIntentObservation(record.observation);
      if (features.length !== NPC_TRAFFIC_INTENT_INPUT_FEATURES) throw new Error('feature count mismatch');
    } catch (error) {
      throw new Error('Invalid observation at line ' + lineNumber + ': ' + error.message);
    }
    const labels = record.labels;
    if (!labels || labels.intentSchemaVersion !== NPC_TRAFFIC_INTENT_SCHEMA_VERSION ||
        !NPC_TRAFFIC_INTENT_CLASSES.includes(labels.intent)) {
      throw new Error('Invalid intent label at line ' + lineNumber);
    }
    for (const horizon of NPC_TRAFFIC_INTENT_HORIZONS) {
      const key = horizon.toFixed(1);
      const item = labels.horizons?.[key];
      if (!item || !Number.isFinite(item.deltaLateral) ||
          !Number.isFinite(item.deltaLateralFraction)) {
        throw new Error('Invalid future-motion label at line ' + lineNumber + ' horizon ' + key);
      }
      const baselineDelta = record.baselinePrediction?.[key];
      if (!Number.isFinite(baselineDelta)) {
        throw new Error('Invalid deterministic baseline prediction at line ' + lineNumber + ' horizon ' + key);
      }
      const baselineError = baselineErrorStats[key];
      baselineError.count++;
      baselineError.sum += Math.abs(baselineDelta - item.deltaLateral);
      const velocityDelta = record.observation.egoFeatures[2] * CONFIG.CAR.MAX_LATERAL_SPEED * horizon;
      const velocityError = velocityErrorStats[key];
      velocityError.count++;
      velocityError.sum += Math.abs(velocityDelta - item.deltaLateral);
      const absolute = Math.abs(item.deltaLateral);
      const stats = deltaStats[key];
      stats.count++;
      stats.sum += absolute;
      stats.max = Math.max(stats.max, absolute);
      stats.histogram[Math.min(stats.histogram.length - 1, Math.floor(absolute / 0.05))]++;
    }
    const primary = labels.horizons['1.0'].deltaLateral;
    const expectedIntent = Math.abs(primary) < NPC_TRAFFIC_INTENT_DIRECTION_THRESHOLD
      ? 'stay' : primary < 0 ? 'left' : 'right';
    if (labels.intent !== expectedIntent) {
      throw new Error('Intent class disagrees with 1.0-second displacement at line ' + lineNumber);
    }
    const baselinePrimary = record.baselinePrediction['1.0'];
    const baselineIntent = Math.abs(baselinePrimary) < NPC_TRAFFIC_INTENT_DIRECTION_THRESHOLD
      ? 'stay' : baselinePrimary < 0 ? 'left' : 'right';
    if (baselineIntent === labels.intent) baselineIntentCorrect++;

    counts.intent[labels.intent]++;
    counts.scenario[episode.scenarioFamily] = (counts.scenario[episode.scenarioFamily] || 0) + 1;
    counts.difficulty[episode.difficulty] = (counts.difficulty[episode.difficulty] || 0) + 1;
    const environment = String(episode.environmentIndex);
    const seed = String(episode.seed);
    counts.environment[environment] = (counts.environment[environment] || 0) + 1;
    counts.seed[seed] = (counts.seed[seed] || 0) + 1;
    const incrementIntent = (map, key) => {
      if (!map[key]) map[key] = Object.fromEntries(NPC_TRAFFIC_INTENT_CLASSES.map(value => [value, 0]));
      map[key][labels.intent]++;
    };
    incrementIntent(counts.intentByScenario, episode.scenarioFamily);
    incrementIntent(counts.intentByDifficulty, episode.difficulty);
    incrementIntent(counts.intentByEnvironment, environment);
    minSeed = Math.min(minSeed, episode.seed);
    maxSeed = Math.max(maxSeed, episode.seed);
    sampleCount++;
  }
  if (!sampleCount) throw new Error('Traffic intent dataset is empty');

  const distribution = stats => {
    const percentile = fraction => {
      const target = Math.max(1, Math.ceil(fraction * stats.count));
      let cumulative = 0;
      for (let index = 0; index < stats.histogram.length; index++) {
        cumulative += stats.histogram[index];
        if (cumulative >= target) return Number((index * 0.05).toFixed(2));
      }
      return Number(stats.max.toFixed(5));
    };
    return {
      mean: Number((stats.sum / stats.count).toFixed(5)),
      medianApprox: percentile(0.5),
      p95Approx: percentile(0.95),
      max: Number(stats.max.toFixed(5))
    };
  };
  return {
    valid: true,
    datasetVersion: NPC_TRAFFIC_INTENT_DATASET_VERSION,
    baselinePredictorVersion: NPC_TRAFFIC_INTENT_BASELINE_PREDICTOR_VERSION,
    observationSchemaVersion: NPC_TRAFFIC_INTENT_SCHEMA_VERSION,
    inputFeatureCount: NPC_TRAFFIC_INTENT_INPUT_FEATURES,
    directionThreshold: NPC_TRAFFIC_INTENT_DIRECTION_THRESHOLD,
    egoFeatureNames: [...NPC_TRAFFIC_INTENT_EGO_FEATURES],
    obstacleCapacity: NPC_MAX_OBSTACLES,
    obstacleFeatureNames: [...NPC_OBSTACLE_FEATURES],
    sampleCount,
    seedCount: Object.keys(counts.seed).length,
    seedRange: [minSeed, maxSeed],
    counts,
    intentPercentages: Object.fromEntries(NPC_TRAFFIC_INTENT_CLASSES.map(value => [
      value, Number((counts.intent[value] / sampleCount).toFixed(6))
    ])),
    movingIntentFraction: Number(((counts.intent.left + counts.intent.right) / sampleCount).toFixed(6)),
    baselineIntentAccuracy: Number((baselineIntentCorrect / sampleCount).toFixed(6)),
    baselinePredictionMae: Object.fromEntries(Object.entries(baselineErrorStats).map(([key, stats]) => [key, Number((stats.sum / stats.count).toFixed(5))])),
    velocityExtrapolationMae: Object.fromEntries(Object.entries(velocityErrorStats).map(([key, stats]) => [key, Number((stats.sum / stats.count).toFixed(5))])),
    absoluteLateralDisplacement: Object.fromEntries(
      Object.entries(deltaStats).map(([key, stats]) => [key, distribution(stats)])
    )
  };
}

if (process.argv[1] && path.resolve(process.argv[1]) === path.resolve(new URL(import.meta.url).pathname)) {
  const args = parseArgs(process.argv.slice(2));
  const report = await validateTrafficIntentDataset(args.input);
  const output = JSON.stringify(report, null, 2) + '\n';
  if (args.output) {
    fs.mkdirSync(path.dirname(path.resolve(args.output)), { recursive: true });
    fs.writeFileSync(args.output, output, 'utf8');
  }
  process.stdout.write(output);
}
