import fs from 'node:fs';
import path from 'node:path';
import readline from 'node:readline';
import { once } from 'node:events';
import {
  NPC_TRAFFIC_INTENT_DATASET_VERSION,
  NPC_TRAFFIC_INTENT_BASELINE_PREDICTOR_VERSION,
  NPC_TRAFFIC_INTENT_SCHEMA_VERSION,
  NPC_TRAFFIC_INTENT_INPUT_FEATURES
} from './observation.js';

export const NPC_TRAFFIC_INTENT_SEED_SPLITS = Object.freeze({
  train: Object.freeze([2101, 2202, 2303, 2404, 2505, 2606]),
  validation: Object.freeze([2707, 2808, 2909]),
  test: Object.freeze([3010, 3111, 3212])
});

export function trafficIntentSplitForSeed(seed) {
  for (const [split, seeds] of Object.entries(NPC_TRAFFIC_INTENT_SEED_SPLITS)) {
    if (seeds.includes(seed)) return split;
  }
  throw new RangeError('seed is not assigned to a traffic intent dataset split: ' + seed);
}

export async function splitTrafficIntentDataset(inputPath, outputDirectory) {
  fs.mkdirSync(outputDirectory, { recursive: true });
  const streams = Object.fromEntries(Object.keys(NPC_TRAFFIC_INTENT_SEED_SPLITS).map(split => [
    split, fs.createWriteStream(path.join(outputDirectory, split + '.jsonl'), { encoding: 'utf8' })
  ]));
  let writeError = null;
  for (const output of Object.values(streams)) output.on('error', error => { writeError ||= error; });
  const counts = Object.fromEntries(Object.keys(NPC_TRAFFIC_INTENT_SEED_SPLITS).map(split => [
    split, { sampleCount: 0, intent: { stay: 0, left: 0, right: 0 }, scenarios: {}, seeds: {} }
  ]));
  const stream = fs.createReadStream(inputPath, { encoding: 'utf8' });
  const lines = readline.createInterface({ input: stream, crlfDelay: Infinity });
  let lineNumber = 0;
  try {
    for await (const line of lines) {
      lineNumber++;
      if (!line.trim()) continue;
      const record = JSON.parse(line);
      if (record.datasetVersion !== NPC_TRAFFIC_INTENT_DATASET_VERSION ||
          record.baselinePredictorVersion !== NPC_TRAFFIC_INTENT_BASELINE_PREDICTOR_VERSION ||
          record.observationSchemaVersion !== NPC_TRAFFIC_INTENT_SCHEMA_VERSION ||
          record.inputFeatureCount !== NPC_TRAFFIC_INTENT_INPUT_FEATURES) {
        throw new Error('Dataset schema mismatch at line ' + lineNumber);
      }
      const split = trafficIntentSplitForSeed(record.episode?.seed);
      if (!streams[split].write(line + '\n')) await once(streams[split], 'drain');
      if (writeError) throw writeError;
      counts[split].sampleCount++;
      counts[split].intent[record.labels.intent]++;
      counts[split].seeds[record.episode.seed] = (counts[split].seeds[record.episode.seed] || 0) + 1;
      const scenario = record.episode.scenarioFamily;
      counts[split].scenarios[scenario] = (counts[split].scenarios[scenario] || 0) + 1;
    }
    if (writeError) throw writeError;
    await Promise.all(Object.values(streams).map(output => new Promise((resolve, reject) => {
      output.once('error', reject);
      output.end(resolve);
    })));
    if (writeError) throw writeError;
  } catch (error) {
    for (const output of Object.values(streams)) output.destroy();
    throw error;
  }

  for (const [split, summary] of Object.entries(counts)) {
    if (!summary.sampleCount) throw new Error('traffic intent ' + split + ' split is empty');
    const expectedSeeds = NPC_TRAFFIC_INTENT_SEED_SPLITS[split];
    const actualSeeds = Object.keys(summary.seeds).map(Number).sort((a, b) => a - b);
    if (actualSeeds.length !== expectedSeeds.length ||
        expectedSeeds.some(seed => !actualSeeds.includes(seed))) {
      throw new Error('traffic intent ' + split + ' split is missing one or more expected seeds');
    }
  }
  return {
    datasetVersion: NPC_TRAFFIC_INTENT_DATASET_VERSION,
    baselinePredictorVersion: NPC_TRAFFIC_INTENT_BASELINE_PREDICTOR_VERSION,
    observationSchemaVersion: NPC_TRAFFIC_INTENT_SCHEMA_VERSION,
    inputFeatureCount: NPC_TRAFFIC_INTENT_INPUT_FEATURES,
    seedSplits: Object.fromEntries(Object.entries(NPC_TRAFFIC_INTENT_SEED_SPLITS).map(([key, value]) => [key, [...value]])),
    counts
  };
}

if (process.argv[1] && path.resolve(process.argv[1]) === path.resolve(new URL(import.meta.url).pathname)) {
  const args = Object.fromEntries(process.argv.slice(2).map(value => {
    const match = /^--([^=]+)=(.*)$/.exec(value);
    if (!match) throw new TypeError('Expected --name=value argument, received: ' + value);
    return [match[1], match[2]];
  }));
  if (!args.input || !args.outputDir) throw new TypeError('--input and --outputDir are required');
  const report = await splitTrafficIntentDataset(args.input, args.outputDir);
  const outputPath = path.join(args.outputDir, 'split-report.json');
  fs.writeFileSync(outputPath, JSON.stringify(report, null, 2) + '\n', 'utf8');
  process.stdout.write(JSON.stringify({ outputDirectory: path.resolve(args.outputDir), report }, null, 2) + '\n');
}
