import fs from 'node:fs';
import path from 'node:path';
import { RaceSim } from '../../src/race/RaceSim.js';
import { createRacerLateralProjector } from '../../src/ai/NpcTrajectoryPredictor.js';
import { RoadPatternEngine } from '../../src/road/RoadPatternEngine.js';
import { CONFIG } from '../../src/config.js';
import { configureNpcScenario, npcScenarioPlayerControls, NPC_SCENARIO_FAMILIES } from '../npc-headless/scenario-runtime.js';
import {
  createTrafficIntentLabels,
  createTrafficIntentObservation,
  NPC_TRAFFIC_INTENT_DATASET_VERSION,
  NPC_TRAFFIC_INTENT_BASELINE_PREDICTOR_VERSION,
  NPC_TRAFFIC_INTENT_HORIZONS,
  NPC_TRAFFIC_INTENT_DIRECTION_THRESHOLD,
  NPC_TRAFFIC_INTENT_INPUT_FEATURES,
  NPC_TRAFFIC_INTENT_SCHEMA_VERSION
} from './observation.js';

const DEFAULT_SECONDS = 15;
const DEFAULT_SAMPLE_INTERVAL = 0.2;
const HORIZON_KEYS = NPC_TRAFFIC_INTENT_HORIZONS.map(value => value.toFixed(1));

const parseList = (value, fallback, parser = item => item) =>
  (value ?? fallback).split(',').map(item => parser(item.trim()));

const curvatureAt = (road, distance) => {
  const center = Math.max(0, distance);
  return road.sampleX(Math.max(0, center + 18)) -
    2 * road.sampleX(center) +
    road.sampleX(Math.max(0, center - 18));
};

function isContinuousTrafficSample(sample, traffic, dt) {
  if (!traffic || traffic.active === false || !Number.isFinite(traffic.z)) return false;
  const stepDistance = traffic.z - sample.lastZ;
  // A traffic pool entry can be recycled after it falls behind the player.
  // Normal movement is small and forward-only per fixed step; a discontinuity
  // identifies a reset and invalidates the pending future label.
  if (stepDistance < -1 || stepDistance > CONFIG.CAR.MAX_SPEED * dt + 8) return false;
  sample.lastZ = traffic.z;
  return true;
}

export function createTrafficBaselinePredictions(traffic) {
  if (!traffic || !Number.isFinite(traffic.lateral)) {
    throw new TypeError('traffic baseline prediction requires a finite lateral position');
  }
  const projectionState = {
    ...traffic,
    lateral: traffic.lateral,
    planningTargetOffset: traffic.driver?.targetOffset,
    planningReactionGain: traffic.aiProfile?.reactionGain ?? traffic.driver?.profile?.reactionGain
  };
  return Object.fromEntries(NPC_TRAFFIC_INTENT_HORIZONS.map(horizon => {
    // Use a fresh projector for each horizon so every prediction integrates
    // from t=0 on the same 0.08-second step grid as NpcPlanner.
    const projector = createRacerLateralProjector(projectionState);
    const key = horizon.toFixed(1);
    return [key, Number((projector(horizon) - traffic.lateral).toFixed(6))];
  }));
}

export function collectTrafficIntentEpisode({
  seed = 1,
  seconds = DEFAULT_SECONDS,
  difficulty = 'NORMAL',
  environmentIndex = 0,
  scenarioFamily = 'baseline',
  sampleIntervalSeconds = DEFAULT_SAMPLE_INTERVAL,
  onSample = () => {}
} = {}) {
  if (!Number.isInteger(seed) || seed < 0) throw new TypeError('seed must be a non-negative integer');
  if (!Number.isFinite(seconds) || seconds <= 0 || seconds > 300) {
    throw new RangeError('seconds must be > 0 and <= 300');
  }
  if (!Number.isInteger(environmentIndex) || environmentIndex < 0 ||
      environmentIndex >= CONFIG.ENVIRONMENTS.length) {
    throw new RangeError('environmentIndex is outside the configured environment range');
  }
  if (!NPC_SCENARIO_FAMILIES.includes(scenarioFamily)) {
    throw new RangeError('Unknown NPC scenario family: ' + scenarioFamily);
  }
  if (!Number.isFinite(sampleIntervalSeconds) || sampleIntervalSeconds < 0.1 ||
      sampleIntervalSeconds > 1) {
    throw new RangeError('sampleIntervalSeconds must be between 0.1 and 1');
  }
  if (typeof onSample !== 'function') throw new TypeError('onSample must be a function');

  const road = new RoadPatternEngine({ seed, environmentIndex });
  const sim = new RaceSim({
    seed,
    difficulty,
    roadXAt: distance => road.sampleX(Math.max(0, distance))
  });
  configureNpcScenario(sim, scenarioFamily);

  const dt = CONFIG.GAME.FIXED_STEP;
  const sampleEverySteps = Math.max(1, Math.round(sampleIntervalSeconds / dt));
  const horizonSteps = Object.fromEntries(
    NPC_TRAFFIC_INTENT_HORIZONS.map(horizon => [horizon.toFixed(1), Math.round(horizon / dt)])
  );
  const maxHorizonSteps = Math.max(...Object.values(horizonSteps));
  const pending = [];
  const intentCounts = { stay: 0, left: 0, right: 0 };
  const horizonAbsoluteDeltaSums = Object.fromEntries(HORIZON_KEYS.map(key => [key, 0]));
  const horizonAbsoluteDeltaMax = Object.fromEntries(HORIZON_KEYS.map(key => [key, 0]));
  let sampleCount = 0;
  let resetExcludedCount = 0;
  let incompleteExcludedCount = 0;
  let stepsExecuted = 0;

  sim.start();
  for (let step = 0, count = Math.ceil(seconds / dt); step < count && !sim.finished; step++) {
    const elapsedSeconds = stepsExecuted * dt;
    sim.step(dt, npcScenarioPlayerControls(scenarioFamily, elapsedSeconds));
    stepsExecuted++;
    const currentStep = step + 1;

    for (let index = pending.length - 1; index >= 0; index--) {
      const sample = pending[index];
      const age = currentStep - sample.step;
      const traffic = sim.traffic[sample.subjectIndex];
      if (!isContinuousTrafficSample(sample, traffic, dt)) {
        sample.invalid = true;
        resetExcludedCount++;
        pending.splice(index, 1);
        continue;
      }
      for (const key of HORIZON_KEYS) {
        if (age === horizonSteps[key]) {
          sample.futureLateral[key] = traffic.lateral;
        }
      }
      if (age >= maxHorizonSteps) {
        pending.splice(index, 1);
        if (sample.invalid || HORIZON_KEYS.some(key => !Number.isFinite(sample.futureLateral[key]))) {
          incompleteExcludedCount++;
          continue;
        }
        const labels = createTrafficIntentLabels(sample.startLateral, sample.futureLateral);
        const record = {
          datasetVersion: NPC_TRAFFIC_INTENT_DATASET_VERSION,
          baselinePredictorVersion: NPC_TRAFFIC_INTENT_BASELINE_PREDICTOR_VERSION,
          observationSchemaVersion: NPC_TRAFFIC_INTENT_SCHEMA_VERSION,
          inputFeatureCount: NPC_TRAFFIC_INTENT_INPUT_FEATURES,
          episode: {
            seed,
            difficulty: sim.difficulty,
            environmentIndex,
            scenarioFamily,
            step: sample.step,
            subjectIndex: sample.subjectIndex
          },
          observation: sample.observation,
          baselinePrediction: sample.baselinePrediction,
          labels
        };
        onSample(record);
        sampleCount++;
        intentCounts[labels.intent]++;
        for (const key of HORIZON_KEYS) {
          const absolute = Math.abs(labels.horizons[key].deltaLateral);
          horizonAbsoluteDeltaSums[key] += absolute;
          horizonAbsoluteDeltaMax[key] = Math.max(horizonAbsoluteDeltaMax[key], absolute);
        }
      }
    }

    if (currentStep % sampleEverySteps !== 0) continue;
    for (let subjectIndex = 0; subjectIndex < sim.traffic.length; subjectIndex++) {
      const traffic = sim.traffic[subjectIndex];
      if (!traffic || traffic.active === false) continue;
      const observation = createTrafficIntentObservation({
        traffic,
        trafficPool: sim.traffic,
        racers: sim.racers,
        curvature: curvatureAt(road, traffic.z)
      });
      const baselinePrediction = createTrafficBaselinePredictions(traffic);
      pending.push({
        subjectIndex,
        step: currentStep,
        startZ: traffic.z,
        lastZ: traffic.z,
        startLateral: traffic.lateral,
        observation,
        baselinePrediction,
        futureLateral: Object.create(null),
        invalid: false
      });
    }
  }

  incompleteExcludedCount += pending.length;
  return {
    episodeKey: [seed, sim.difficulty, environmentIndex, scenarioFamily].join(':'),
    seed,
    difficulty: sim.difficulty,
    environmentIndex,
    scenarioFamily,
    requestedSeconds: seconds,
    simulatedSeconds: Number((stepsExecuted * dt).toFixed(4)),
    finishedEarly: sim.finished,
    sampleIntervalSeconds,
    fixedStepSeconds: dt,
    sampleEverySteps,
    horizonSeconds: [...NPC_TRAFFIC_INTENT_HORIZONS],
    directionThreshold: NPC_TRAFFIC_INTENT_DIRECTION_THRESHOLD,
    inputFeatureCount: NPC_TRAFFIC_INTENT_INPUT_FEATURES,
    sampleCount,
    resetExcludedCount,
    incompleteExcludedCount,
    intentCounts,
    horizonMeanAbsoluteDelta: Object.fromEntries(HORIZON_KEYS.map(key => [
      key, sampleCount ? Number((horizonAbsoluteDeltaSums[key] / sampleCount).toFixed(5)) : 0
    ])),
    horizonMaxAbsoluteDelta: horizonAbsoluteDeltaMax,
    determinismSnapshot: sim.determinismSnapshot()
  };
}

export function parseTrafficIntentCollectionArgs(argv = []) {
  const options = {};
  for (const arg of argv) {
    const match = /^--([^=]+)=(.*)$/.exec(arg);
    if (!match) throw new TypeError('Expected --name=value argument, received: ' + arg);
    options[match[1]] = match[2];
  }
  const seeds = parseList(options.seeds, '101,202,303,404', Number);
  const difficulties = parseList(options.difficulties, 'NORMAL');
  const environments = parseList(options.environments, '0,2', Number);
  const scenarios = parseList(options.scenarios, NPC_SCENARIO_FAMILIES.join(','));
  const seconds = Number(options.seconds ?? DEFAULT_SECONDS);
  const sampleIntervalSeconds = Number(options.sampleInterval ?? DEFAULT_SAMPLE_INTERVAL);
  const output = options.output ?? 'artifacts/npc-traffic-intent-v1.jsonl';
  if (!seeds.length || seeds.some(seed => !Number.isInteger(seed) || seed < 0) ||
      new Set(seeds).size !== seeds.length) {
    throw new TypeError('seeds must be unique non-negative integers');
  }
  if (!difficulties.length || difficulties.some(value => !['EASY', 'NORMAL', 'HARD'].includes(value))) {
    throw new TypeError('invalid difficulty list');
  }
  if (!environments.length || environments.some(value => !Number.isInteger(value) ||
      value < 0 || value >= CONFIG.ENVIRONMENTS.length)) {
    throw new TypeError('invalid environment list');
  }
  if (!scenarios.length || scenarios.some(value => !NPC_SCENARIO_FAMILIES.includes(value))) {
    throw new TypeError('invalid scenario list');
  }
  if (!Number.isFinite(seconds) || seconds <= 0 || seconds > 300) {
    throw new RangeError('seconds must be > 0 and <= 300');
  }
  if (!Number.isFinite(sampleIntervalSeconds) || sampleIntervalSeconds < 0.1 ||
      sampleIntervalSeconds > 1) {
    throw new RangeError('sampleInterval must be between 0.1 and 1');
  }
  return { seeds, difficulties, environments, scenarios, seconds, sampleIntervalSeconds, output };
}

export function collectTrafficIntentDataset(options, onSample) {
  const summaries = [];
  for (const seed of options.seeds) {
    for (const difficulty of options.difficulties) {
      for (const environmentIndex of options.environments) {
        for (const scenarioFamily of options.scenarios) {
          summaries.push(collectTrafficIntentEpisode({
            seed,
            difficulty,
            environmentIndex,
            scenarioFamily,
            seconds: options.seconds,
            sampleIntervalSeconds: options.sampleIntervalSeconds,
            onSample
          }));
        }
      }
    }
  }
  return summaries;
}

if (process.argv[1] && path.resolve(process.argv[1]) === path.resolve(new URL(import.meta.url).pathname)) {
  const options = parseTrafficIntentCollectionArgs(process.argv.slice(2));
  const outputPath = path.resolve(options.output);
  fs.mkdirSync(path.dirname(outputPath), { recursive: true });
  const fileDescriptor = fs.openSync(outputPath, 'w');
  let totalSamples = 0;
  let buffer = [];
  const flush = () => {
    if (!buffer.length) return;
    const payload = Buffer.from(buffer.join('\n') + '\n', 'utf8');
    let offset = 0;
    while (offset < payload.length) {
      offset += fs.writeSync(fileDescriptor, payload, offset, payload.length - offset, null);
    }
    buffer = [];
  };
  let summaries;
  try {
    summaries = collectTrafficIntentDataset(options, record => {
      buffer.push(JSON.stringify(record));
      totalSamples++;
      if (buffer.length >= 256) flush();
    });
    flush();
  } finally {
    fs.closeSync(fileDescriptor);
  }
  const report = {
    output: path.resolve(options.output),
    datasetVersion: NPC_TRAFFIC_INTENT_DATASET_VERSION,
    observationSchemaVersion: NPC_TRAFFIC_INTENT_SCHEMA_VERSION,
    inputFeatureCount: NPC_TRAFFIC_INTENT_INPUT_FEATURES,
    directionThreshold: NPC_TRAFFIC_INTENT_DIRECTION_THRESHOLD,
    episodeCount: summaries.length,
    totalSamples,
    intentCounts: summaries.reduce((totals, item) => {
      for (const [key, value] of Object.entries(item.intentCounts)) totals[key] += value;
      return totals;
    }, { stay: 0, left: 0, right: 0 }),
    resetExcludedCount: summaries.reduce((total, item) => total + item.resetExcludedCount, 0),
    incompleteExcludedCount: summaries.reduce((total, item) => total + item.incompleteExcludedCount, 0),
    episodes: summaries.map(({ determinismSnapshot, ...summary }) => summary)
  };
  process.stdout.write(JSON.stringify(report, null, 2) + '\n');
}
