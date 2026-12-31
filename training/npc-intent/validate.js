import fs from 'node:fs';
import readline from 'node:readline';
import {
  flattenTrafficIntentObservation,
  NPC_TRAFFIC_INTENT_CLASSES,
  NPC_TRAFFIC_INTENT_DATASET_VERSION,
  NPC_TRAFFIC_INTENT_DIRECTION_THRESHOLD,
  NPC_TRAFFIC_INTENT_HORIZONS,
  NPC_TRAFFIC_INTENT_INPUT_FEATURES,
  NPC_TRAFFIC_INTENT_SCHEMA_VERSION
} from './observation.js';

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
    seed: {}
  };
  const absoluteDelta = Object.fromEntries(
    NPC_TRAFFIC_INTENT_HORIZONS.map(value => [value.toFixed(1), []])
  );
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
        record.observationSchemaVersion !== NPC_TRAFFIC_INTENT_SCHEMA_VERSION ||
        record.inputFeatureCount !== NPC_TRAFFIC_INTENT_INPUT_FEATURES) {
      throw new Error('Dataset or schema version mismatch at line ' + lineNumber);
    }
    if (!record.episode || !Number.isInteger(record.episode.seed) || record.episode.seed < 0 ||
        !Number.isInteger(record.episode.environmentIndex) ||
        !['EASY', 'NORMAL', 'HARD'].includes(record.episode.difficulty) ||
        typeof record.episode.scenarioFamily !== 'string' ||
        !Number.isInteger(record.episode.subjectIndex) || record.episode.subjectIndex < 0) {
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
      absoluteDelta[key].push(Math.abs(item.deltaLateral));
    }
    const primary = labels.horizons['1.0'].deltaLateral;
    const expectedIntent = Math.abs(primary) < NPC_TRAFFIC_INTENT_DIRECTION_THRESHOLD
      ? 'stay' : primary < 0 ? 'left' : 'right';
    if (labels.intent !== expectedIntent) {
      throw new Error('Intent class disagrees with 1.0-second displacement at line ' + lineNumber);
    }

    counts.intent[labels.intent]++;
    const scenario = record.episode.scenarioFamily;
    const difficulty = record.episode.difficulty;
    const environment = String(record.episode.environmentIndex);
    const seed = String(record.episode.seed);
    counts.scenario[scenario] = (counts.scenario[scenario] || 0) + 1;
    counts.difficulty[difficulty] = (counts.difficulty[difficulty] || 0) + 1;
    counts.environment[environment] = (counts.environment[environment] || 0) + 1;
    counts.seed[seed] = (counts.seed[seed] || 0) + 1;
    minSeed = Math.min(minSeed, record.episode.seed);
    maxSeed = Math.max(maxSeed, record.episode.seed);
    sampleCount++;
  }
  if (!sampleCount) throw new Error('Traffic intent dataset is empty');

  const distribution = values => {
    const sorted = [...values].sort((a, b) => a - b);
    const quantile = fraction => sorted[Math.min(sorted.length - 1, Math.floor(fraction * sorted.length))];
    return {
      mean: Number((sorted.reduce((sum, value) => sum + value, 0) / sorted.length).toFixed(5)),
      median: Number(quantile(0.5).toFixed(5)),
      p95: Number(quantile(0.95).toFixed(5)),
      max: Number(sorted[sorted.length - 1].toFixed(5))
    };
  };
  return {
    valid: true,
    datasetVersion: NPC_TRAFFIC_INTENT_DATASET_VERSION,
    observationSchemaVersion: NPC_TRAFFIC_INTENT_SCHEMA_VERSION,
    inputFeatureCount: NPC_TRAFFIC_INTENT_INPUT_FEATURES,
    sampleCount,
    seedCount: Object.keys(counts.seed).length,
    seedRange: [minSeed, maxSeed],
    counts,
    absoluteLateralDisplacement: Object.fromEntries(
      Object.entries(absoluteDelta).map(([key, values]) => [key, distribution(values)])
    )
  };
}

if (process.argv[1] && new URL(import.meta.url).pathname === process.argv[1]) {
  const args = parseArgs(process.argv.slice(2));
  const report = await validateTrafficIntentDataset(args.input);
  const output = JSON.stringify(report, null, 2) + '\n';
  if (args.output) {
    fs.mkdirSync(new URL('.', 'file://' + path.resolve(args.output)).pathname, { recursive: true });
    fs.writeFileSync(args.output, output, 'utf8');
  }
  process.stdout.write(output);
}
