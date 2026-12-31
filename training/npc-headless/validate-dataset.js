import fs from 'node:fs';
import path from 'node:path';
import readline from 'node:readline';
import {
  NPC_EGO_FEATURES,
  NPC_MAX_OBSTACLES,
  NPC_OBSERVATION_SCHEMA_VERSION,
  NPC_OBSTACLE_FEATURES,
  NPC_PERSONALITIES
} from './observation.js';
import { NPC_EXPERT_DATASET_VERSION, NPC_SCENARIO_FAMILIES } from './collect-expert.js';

export const NPC_DATASET_SPLITS = Object.freeze({
  train: Object.freeze([101, 202, 303, 606]),
  validation: Object.freeze([505, 808]),
  test: Object.freeze([404, 707])
});
export const NPC_DATASET_DIFFICULTIES = Object.freeze(['EASY', 'NORMAL', 'HARD']);
export const NPC_DATASET_ENVIRONMENTS = Object.freeze([0, 1, 2, 3, 4]);
export const NPC_DATASET_MANEUVERS = Object.freeze(['follow', 'pass', 'defend', 'yield']);

const splitBySeed = new Map(
  Object.entries(NPC_DATASET_SPLITS).flatMap(([split, seeds]) => seeds.map(seed => [seed, split]))
);
const finite = value => Number.isFinite(value);
const clamp = (value, min, max) => Math.max(min, Math.min(max, value));

export function getNpcDatasetSplit(seed) {
  return splitBySeed.get(seed) ?? null;
}

export function validateNpcExpertRecord(record) {
  if (!record || record.datasetVersion !== NPC_EXPERT_DATASET_VERSION) {
    throw new TypeError('record has an unsupported dataset version');
  }
  if (record.observationSchemaVersion !== NPC_OBSERVATION_SCHEMA_VERSION ||
      record.actionSchemaVersion !== 2 ||
      record.observation?.schemaVersion !== NPC_OBSERVATION_SCHEMA_VERSION) {
    throw new TypeError('record has an incompatible observation/action schema');
  }

  const episode = record.episode;
  if (!episode || !Number.isInteger(episode.seed) || !getNpcDatasetSplit(episode.seed)) {
    throw new TypeError('record has an unknown or invalid seed');
  }
  if (!NPC_DATASET_DIFFICULTIES.includes(episode.difficulty) ||
      !NPC_DATASET_ENVIRONMENTS.includes(episode.environmentIndex) ||
      !NPC_SCENARIO_FAMILIES.includes(episode.scenarioFamily) ||
      !Number.isInteger(episode.decisionIndex) || episode.decisionIndex < 0 ||
      !finite(episode.simulationTimeSeconds) || episode.simulationTimeSeconds < 0) {
    throw new TypeError('record has invalid episode metadata');
  }
  const expectedEpisodeKey = [
    episode.seed, episode.difficulty, episode.environmentIndex, episode.scenarioFamily
  ].join(':');
  if (episode.episodeKey !== expectedEpisodeKey) {
    throw new TypeError('record episode key does not match its metadata');
  }

  const observation = record.observation;
  if (!Array.isArray(observation.egoFeatures) ||
      observation.egoFeatures.length !== NPC_EGO_FEATURES.length ||
      !observation.egoFeatures.every(finite)) {
    throw new TypeError('record has invalid ego features');
  }
  if (!Array.isArray(observation.obstacleFeatures) ||
      observation.obstacleFeatures.length !== NPC_MAX_OBSTACLES) {
    throw new TypeError('record has invalid obstacle matrix capacity');
  }
  for (const row of observation.obstacleFeatures) {
    if (!Array.isArray(row) || row.length !== NPC_OBSTACLE_FEATURES.length ||
        !row.every(finite) || ![0, 1].includes(row[0])) {
      throw new TypeError('record has an invalid obstacle feature row');
    }
    if (row[0] === 0 && row.some(value => value !== 0)) {
      throw new TypeError('inactive obstacle rows must be zero padded');
    }
  }

  const personalityVector = observation.egoFeatures.slice(12);
  if (personalityVector.length !== NPC_PERSONALITIES.length ||
      personalityVector.filter(value => value === 1).length !== 1 ||
      personalityVector.some(value => value !== 0 && value !== 1)) {
    throw new TypeError('record has invalid personality one-hot features');
  }

  const action = record.action;
  if (!action || !NPC_DATASET_MANEUVERS.includes(action.maneuver) ||
      !finite(action.preferredTargetOffsetFraction) ||
      Math.abs(action.preferredTargetOffsetFraction) > 1 ||
      typeof action.targetWasClamped !== 'boolean') {
    throw new TypeError('record has invalid tactical action label');
  }
  const rawTarget = record.expertDiagnostics?.rawTargetOffsetFraction;
  if (!finite(rawTarget) ||
      record.expertDiagnostics.targetWasClamped !== action.targetWasClamped ||
      action.targetWasClamped !== (Math.abs(rawTarget) > 1) ||
      Math.abs(action.preferredTargetOffsetFraction - clamp(rawTarget, -1, 1)) > 1e-9) {
    throw new TypeError('record has inconsistent raw-target diagnostics or bounded action label');
  }

  return {
    split: getNpcDatasetSplit(episode.seed),
    personality: NPC_PERSONALITIES[personalityVector.indexOf(1)]
  };
}

function emptyCounts(keys) {
  return Object.fromEntries(keys.map(key => [key, 0]));
}

export async function validateNpcExpertDataset(filePath) {
  if (!filePath) throw new TypeError('dataset path is required');
  const stream = fs.createReadStream(filePath, { encoding: 'utf8' });
  const input = readline.createInterface({ input: stream, crlfDelay: Infinity });
  const summary = {
    datasetVersion: NPC_EXPERT_DATASET_VERSION,
    observationSchemaVersion: NPC_OBSERVATION_SCHEMA_VERSION,
    actionSchemaVersion: 2,
    sampleCount: 0,
    episodeCount: 0,
    splitCounts: Object.fromEntries(Object.keys(NPC_DATASET_SPLITS).map(split => [split, {
      sampleCount: 0,
      maneuverCounts: emptyCounts(NPC_DATASET_MANEUVERS),
      personalityCounts: emptyCounts(NPC_PERSONALITIES),
      difficultyCounts: emptyCounts(NPC_DATASET_DIFFICULTIES),
      scenarioCounts: emptyCounts(NPC_SCENARIO_FAMILIES),
      environmentCounts: emptyCounts(NPC_DATASET_ENVIRONMENTS),
      clampedTargetCount: 0
    }])),
    maneuverCounts: emptyCounts(NPC_DATASET_MANEUVERS),
    personalityCounts: emptyCounts(NPC_PERSONALITIES),
    difficultyCounts: emptyCounts(NPC_DATASET_DIFFICULTIES),
    scenarioCounts: emptyCounts(NPC_SCENARIO_FAMILIES),
    environmentCounts: emptyCounts(NPC_DATASET_ENVIRONMENTS),
    clampedTargetCount: 0,
    clampedTargetRate: 0,
    rawTargetThresholdCounts: { over1_001: 0, over1_01: 0, over1_05: 0, over1_1: 0, over1_15: 0 },
    minRawTargetOffsetFraction: Infinity,
    maxRawTargetOffsetFraction: -Infinity,
    maxAbsRawTargetOffsetFraction: 0,
    seeds: [],
    seedSplits: Object.fromEntries(Object.entries(NPC_DATASET_SPLITS).flatMap(([split, seeds]) => seeds.map(seed => [String(seed), split]))),
    episodesBySplit: emptyCounts(Object.keys(NPC_DATASET_SPLITS))
  };

  const seenSamples = new Set();
  const episodes = new Map();
  const seenSeeds = new Set();
  let lineNumber = 0;
  for await (const line of input) {
    lineNumber++;
    if (!line.trim()) continue;
    let record;
    try {
      record = JSON.parse(line);
    } catch (error) {
      throw new SyntaxError('invalid JSON on dataset line ' + lineNumber + ': ' + error.message);
    }
    let validated;
    try {
      validated = validateNpcExpertRecord(record);
    } catch (error) {
      throw new TypeError('dataset line ' + lineNumber + ': ' + error.message);
    }

    const episode = record.episode;
    const split = validated.split;
    const splitCounts = summary.splitCounts[split];
    const sampleKey = episode.episodeKey + ':' + episode.decisionIndex;
    if (seenSamples.has(sampleKey)) throw new Error('duplicate episode decision: ' + sampleKey);
    seenSamples.add(sampleKey);
    seenSeeds.add(episode.seed);
    const episodeRecord = episodes.get(episode.episodeKey) ?? {
      seed: episode.seed, split, sampleCount: 0
    };
    if (episodeRecord.seed !== episode.seed || episodeRecord.split !== split) {
      throw new Error('episode appears in more than one data split: ' + episode.episodeKey);
    }
    episodeRecord.sampleCount++;
    episodes.set(episode.episodeKey, episodeRecord);

    summary.sampleCount++;
    splitCounts.sampleCount++;
    summary.maneuverCounts[record.action.maneuver]++;
    splitCounts.maneuverCounts[record.action.maneuver]++;
    summary.personalityCounts[validated.personality]++;
    splitCounts.personalityCounts[validated.personality]++;
    summary.difficultyCounts[episode.difficulty]++;
    splitCounts.difficultyCounts[episode.difficulty]++;
    summary.scenarioCounts[episode.scenarioFamily]++;
    splitCounts.scenarioCounts[episode.scenarioFamily]++;
    summary.environmentCounts[episode.environmentIndex]++;
    splitCounts.environmentCounts[episode.environmentIndex]++;

    const raw = record.expertDiagnostics.rawTargetOffsetFraction;
    summary.minRawTargetOffsetFraction = Math.min(summary.minRawTargetOffsetFraction, raw);
    summary.maxRawTargetOffsetFraction = Math.max(summary.maxRawTargetOffsetFraction, raw);
    summary.maxAbsRawTargetOffsetFraction = Math.max(summary.maxAbsRawTargetOffsetFraction, Math.abs(raw));
    if (record.action.targetWasClamped) {
      summary.clampedTargetCount++;
      splitCounts.clampedTargetCount++;
    }
    if (Math.abs(raw) > 1.001) summary.rawTargetThresholdCounts.over1_001++;
    if (Math.abs(raw) > 1.01) summary.rawTargetThresholdCounts.over1_01++;
    if (Math.abs(raw) > 1.05) summary.rawTargetThresholdCounts.over1_05++;
    if (Math.abs(raw) > 1.1) summary.rawTargetThresholdCounts.over1_1++;
    if (Math.abs(raw) > 1.15) summary.rawTargetThresholdCounts.over1_15++;
  }

  summary.episodeCount = episodes.size;
  summary.seeds = [...seenSeeds].sort((a, b) => a - b);
  summary.episodesBySplit = Object.fromEntries(Object.keys(NPC_DATASET_SPLITS).map(split => [
    split, [...episodes.values()].filter(item => item.split === split).length
  ]));
  summary.clampedTargetRate = summary.sampleCount
    ? Number((summary.clampedTargetCount / summary.sampleCount).toFixed(6)) : 0;

  const expectedSeeds = Object.values(NPC_DATASET_SPLITS).flat().sort((a, b) => a - b);
  if (JSON.stringify(summary.seeds) !== JSON.stringify(expectedSeeds)) {
    throw new Error('dataset seed coverage is incomplete: ' + summary.seeds.join(','));
  }
  const expectedEpisodes = expectedSeeds.length *
    NPC_DATASET_DIFFICULTIES.length *
    NPC_DATASET_ENVIRONMENTS.length *
    NPC_SCENARIO_FAMILIES.length;
  if (summary.episodeCount !== expectedEpisodes) {
    throw new Error('expected ' + expectedEpisodes + ' episodes, found ' + summary.episodeCount);
  }
  for (const split of Object.keys(NPC_DATASET_SPLITS)) {
    const counts = summary.splitCounts[split];
    for (const personality of NPC_PERSONALITIES) {
      if (!counts.personalityCounts[personality]) {
        throw new Error(split + ' split is missing personality: ' + personality);
      }
    }
    for (const maneuver of NPC_DATASET_MANEUVERS) {
      if (!counts.maneuverCounts[maneuver]) {
        throw new Error(split + ' split is missing maneuver: ' + maneuver);
      }
    }
    for (const difficulty of NPC_DATASET_DIFFICULTIES) {
      if (!counts.difficultyCounts[difficulty]) {
        throw new Error(split + ' split is missing difficulty: ' + difficulty);
      }
    }
    for (const scenario of NPC_SCENARIO_FAMILIES) {
      if (!counts.scenarioCounts[scenario]) {
        throw new Error(split + ' split is missing scenario: ' + scenario);
      }
    }
    for (const environment of NPC_DATASET_ENVIRONMENTS) {
      if (!counts.environmentCounts[environment]) {
        throw new Error(split + ' split is missing environment: ' + environment);
      }
    }
  }

  return summary;
}

if (process.argv[1] && path.resolve(process.argv[1]) === path.resolve(new URL(import.meta.url).pathname)) {
  const filePath = process.argv[2];
  const summaryArg = process.argv.find(arg => arg.startsWith('--summary='));
  if (!filePath) throw new TypeError('Usage: node validate-dataset.js <dataset.jsonl> [--summary=summary.json]');
  const summary = await validateNpcExpertDataset(filePath);
  const json = JSON.stringify(summary, null, 2);
  if (summaryArg) {
    const outputPath = summaryArg.slice('--summary='.length);
    fs.mkdirSync(path.dirname(path.resolve(outputPath)), { recursive: true });
    fs.writeFileSync(outputPath, json + '\n');
  }
  process.stdout.write(json + '\n');
}
