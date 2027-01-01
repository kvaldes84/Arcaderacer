import fs from 'node:fs';
import path from 'node:path';
import { RaceSim } from '../../src/race/RaceSim.js';
import { RoadPatternEngine } from '../../src/road/RoadPatternEngine.js';
import { CONFIG } from '../../src/config.js';
import { createNpcExpertAction, createNpcObservation, NPC_OBSERVATION_SCHEMA_VERSION, NPC_PERSONALITIES } from './observation.js';
import { evaluateCandidateRollouts, selectSafetyImprovementCandidate, selectOffroadImprovementCandidate } from './candidate-rollout.js';
import { createPendingForecastValidation, advancePendingForecastValidations } from './forecast-validation.js';

export const NPC_EXPERT_DATASET_VERSION = 4;
export const NPC_SCENARIO_FAMILIES = Object.freeze([
  'baseline', 'player-feint', 'traffic-lane-change', 'dense-traffic'
]);

const clamp = (value, min, max) => Math.max(min, Math.min(max, value));

function configureScenario(sim, scenarioFamily) {
  if (!NPC_SCENARIO_FAMILIES.includes(scenarioFamily)) {
    throw new RangeError('Unknown NPC scenario family: ' + scenarioFamily);
  }
  if (scenarioFamily === 'baseline' || scenarioFamily === 'player-feint') return;

  const player = sim.getPlayer();
  const lanes = CONFIG.TRAFFIC.LANES;
  if (scenarioFamily === 'traffic-lane-change') {
    const traffic = sim.traffic[0];
    if (!traffic) return;
    const startLane = lanes[1];
    const targetLane = lanes[2];
    traffic.z = player.distance + 40;
    traffic.prevZ = traffic.z;
    traffic.distance = traffic.z;
    traffic.lane = startLane;
    traffic.prevLane = startLane;
    traffic.lateral = startLane;
    traffic.physics.lateral = startLane;
    traffic.speed = Math.min(traffic.speed, 36);
    traffic.cruiseSpeed = traffic.speed;
    traffic.physics.speed = traffic.speed;
    traffic.driver.targetOffset = targetLane;
    traffic.driver.passTargetId = null;
    traffic.driver.passOffset = null;
    // Hold this deterministic lane-change command long enough for nearby
    // racing NPCs to observe the moving obstacle before civilian replanning.
    traffic.driver.planTimer = 0.8;
    return;
  }

  if (scenarioFamily === 'dense-traffic') {
    sim.traffic.forEach((traffic, index) => {
      const lane = lanes[index % lanes.length];
      const z = player.distance + 32 + index * 16;
      traffic.z = z;
      traffic.prevZ = z;
      traffic.distance = z;
      traffic.lane = lane;
      traffic.prevLane = lane;
      traffic.lateral = lane;
      traffic.physics.lateral = lane;
      traffic.physics.speed = traffic.speed;
      traffic.driver.targetOffset = lane;
      traffic.driver.passTargetId = null;
      traffic.driver.passOffset = null;
      traffic.driver.planTimer = 0;
    });
  }
}

function playerControlsFor(scenarioFamily, elapsedSeconds) {
  if (scenarioFamily !== 'player-feint') return {};
  const phase = elapsedSeconds % 8;
  const steer = phase < 2 ? -0.85
    : phase < 3 ? 0
      : phase < 5 ? 0.85 : 0;
  return { steer, throttle: 1 };
}

/**
 * Collect deterministic state/action examples from the production Cup RaceSim.
 * The existing planner remains the expert and the only controller in this run.
 */
export function collectNpcExpertEpisode({
  seed = 1,
  seconds = 30,
  difficulty = 'NORMAL',
  environmentIndex = 0,
  scenarioFamily = 'baseline',
  onSample = () => {},
  onCandidateSet = null,
  onForecastValidation = null,
  forecastValidationEvery = 8,
  candidateOverrideCostLimit = null,
  candidateOverrideMode = 'best',
  candidateOverrideCooldownSeconds = 0,
  candidateOverrideMinPredictedOffroadSeconds = 0.63,
  candidateOverrideAt = null,
  onCandidateEvaluation = null,
  captureStepMetrics = false
} = {}) {
  if (!Number.isInteger(seed) || seed < 0) throw new TypeError('seed must be a non-negative integer');
  if (!Number.isFinite(seconds) || seconds <= 0 || seconds > 300) throw new RangeError('seconds must be > 0 and <= 300');
  if (!Number.isInteger(environmentIndex) || environmentIndex < 0 || environmentIndex >= CONFIG.ENVIRONMENTS.length) {
    throw new RangeError('environmentIndex is outside the configured environment range');
  }
  if (typeof onSample !== 'function') throw new TypeError('onSample must be a function');
  if (onCandidateSet !== null && typeof onCandidateSet !== 'function') throw new TypeError('onCandidateSet must be a function or null');
  if (onForecastValidation !== null && typeof onForecastValidation !== 'function') throw new TypeError('onForecastValidation must be a function or null');
  if (!Number.isInteger(forecastValidationEvery) || forecastValidationEvery < 1) throw new RangeError('forecastValidationEvery must be a positive integer');
  if (candidateOverrideCostLimit !== null && (!Number.isFinite(candidateOverrideCostLimit) || candidateOverrideCostLimit < 0)) {
    throw new RangeError('candidateOverrideCostLimit must be null or a non-negative number');
  }
  if (!['best', 'offroad'].includes(candidateOverrideMode)) {
    throw new RangeError('candidateOverrideMode must be best or offroad');
  }
  if (!Number.isFinite(candidateOverrideCooldownSeconds) || candidateOverrideCooldownSeconds < 0) {
    throw new RangeError('candidateOverrideCooldownSeconds must be non-negative');
  }
  if (!Number.isFinite(candidateOverrideMinPredictedOffroadSeconds) || candidateOverrideMinPredictedOffroadSeconds < 0) {
    throw new RangeError('candidateOverrideMinPredictedOffroadSeconds must be non-negative');
  }
  if (candidateOverrideAt !== null && (!candidateOverrideAt.racerId ||
      !Number.isInteger(candidateOverrideAt.decisionIndex) || !Number.isFinite(candidateOverrideAt.targetOffset))) {
    throw new TypeError('candidateOverrideAt requires racerId, decisionIndex, and targetOffset');
  }
  if (candidateOverrideAt !== null && candidateOverrideCostLimit !== null) {
    throw new TypeError('Use either a single candidateOverrideAt or a repeated candidateOverrideCostLimit, not both');
  }
  if (onCandidateEvaluation !== null && typeof onCandidateEvaluation !== 'function') {
    throw new TypeError('onCandidateEvaluation must be a function');
  }
  if (typeof captureStepMetrics !== 'boolean') throw new TypeError('captureStepMetrics must be boolean');

  const road = new RoadPatternEngine({ seed, environmentIndex });
  const sim = new RaceSim({
    seed,
    difficulty,
    roadXAt: distance => road.sampleX(Math.max(0, distance))
  });
  // Balance personality coverage across research episodes without changing each
  // NPC's seeded reaction, risk, or vehicle attributes. The production planner
  // reads personality from the same profile object during every decision.
  const personalityOffset = seed % NPC_PERSONALITIES.length;
  sim.racers.filter(racer => !racer.isPlayer).forEach((racer, index) => {
    racer.aiProfile.personality = NPC_PERSONALITIES[(personalityOffset + index) % NPC_PERSONALITIES.length];
  });
  configureScenario(sim, scenarioFamily);
  const trafficResetEpochs = new Map(sim.traffic.map(traffic => [traffic.id, 0]));
  const lastTrafficPositions = new Map(sim.traffic.map(traffic => [traffic.id, traffic.z]));
  const refreshTrafficResetEpochs = () => {
    for (const traffic of sim.traffic) {
      const previousZ = lastTrafficPositions.get(traffic.id);
      if (Number.isFinite(previousZ) && Math.abs(traffic.z - previousZ) > 5) {
        trafficResetEpochs.set(traffic.id, (trafficResetEpochs.get(traffic.id) ?? 0) + 1);
      }
      lastTrafficPositions.set(traffic.id, traffic.z);
    }
  };

  const episodeKey = [seed, difficulty, environmentIndex, scenarioFamily].join(':');
  const maneuverCounts = { follow: 0, pass: 0, defend: 0, yield: 0 };
  const personalityCounts = Object.fromEntries(NPC_PERSONALITIES.map(name => [name, 0]));
  let clampedTargetCount = 0;
  let minRawTargetOffsetFraction = Infinity;
  let maxRawTargetOffsetFraction = -Infinity;
  let maxAbsRawTargetOffsetFraction = 0;
  let sampleCount = 0;
  let decisionIndex = 0;
  const pendingForecasts = [];
  let completedForecastValidationCount = 0;
  let candidateOverrideCount = 0;
  let candidateOverrideContactReductionCount = 0;
  let candidateOverrideOffroadReductionCount = 0;
  let candidateOverrideAppliedAt = null;
  const stepMetrics = captureStepMetrics ? [] : null;
  const lastCandidateOverrideTimeByRacer = new Map();
  let npcOffroadSeconds = 0;
  let npcSpeedDistance = 0;
  let npcActiveTime = 0;
  let npcTrafficCollisionEvents = 0;
  let npcPlayerContactEvents = 0;
  const initialNpcDistances = new Map(sim.racers.filter(racer => !racer.isPlayer).map(racer => [racer.id, racer.distance]));
  sim.events.on('trafficCollision', payload => {
    const racer = sim.racers.find(item => item.id === payload.racerId);
    if (racer && !racer.isPlayer) npcTrafficCollisionEvents++;
  });
  sim.events.on('racerContact', payload => {
    const racerA = sim.racers.find(item => item.id === payload.racerA);
    const racerB = sim.racers.find(item => item.id === payload.racerB);
    if ((racerA && !racerA.isPlayer) || (racerB && !racerB.isPlayer)) npcPlayerContactEvents++;
  });

  for (const racer of sim.racers) {
    if (racer.isPlayer || !racer.driver?.planner) continue;
    const planner = racer.driver.planner;
    const originalPlan = planner.plan.bind(planner);
    let pendingCandidateOverride = null;
    let pendingCandidateOverrideContext = null;
    if (onCandidateSet || onForecastValidation || candidateOverrideCostLimit !== null || candidateOverrideAt !== null || onCandidateEvaluation) {
      planner.onCandidateDiagnostics = diagnostic => {
        const context = {
          ...(diagnostic.context || {}),
          episodeKey, seed, difficulty: sim.difficulty,
          environmentIndex, scenarioFamily, racerId: racer.id
        };
        if (onCandidateSet && diagnostic.safeCandidateCount >= 2) {
          onCandidateSet({
            ...diagnostic,
            context,
            rolloutEvaluation: evaluateCandidateRollouts(diagnostic),
            oneSecondEvaluation: evaluateCandidateRollouts(diagnostic, { horizonSeconds: 1 }),
            shortHorizonEvaluation: evaluateCandidateRollouts(diagnostic, { horizonSeconds: 0.5 })
          });
        }
        if (onForecastValidation &&
            Number.isInteger(context.decisionIndex) &&
            context.decisionIndex % forecastValidationEvery === 0) {
          refreshTrafficResetEpochs();
          pendingForecasts.push(createPendingForecastValidation(diagnostic, context, sim.clock, trafficResetEpochs));
        }
        let oneSecondEvaluation = null;
        if ((candidateOverrideCostLimit !== null || candidateOverrideAt !== null || onCandidateEvaluation) &&
            diagnostic.safeCandidateCount >= 2) {
          oneSecondEvaluation = evaluateCandidateRollouts(diagnostic, { horizonSeconds: 1 });
        }
        if (onCandidateEvaluation && oneSecondEvaluation) {
          onCandidateEvaluation({ diagnostic, context, evaluation: oneSecondEvaluation });
        }
        const lastOverrideTime = lastCandidateOverrideTimeByRacer.get(racer.id) ?? -Infinity;
        const cooldownElapsed = sim.clock - lastOverrideTime >= candidateOverrideCooldownSeconds;
        if (candidateOverrideCostLimit !== null && oneSecondEvaluation && cooldownElapsed) {
          const alternative = candidateOverrideMode === 'offroad'
            ? selectOffroadImprovementCandidate(oneSecondEvaluation, {
                maxPlannerCostDelta: candidateOverrideCostLimit,
                minPlannerOffroadSeconds: candidateOverrideMinPredictedOffroadSeconds
              })
            : selectSafetyImprovementCandidate(oneSecondEvaluation, {
                maxPlannerCostDelta: candidateOverrideCostLimit
              });
          if (alternative) {
            pendingCandidateOverride = alternative.targetOffset;
            pendingCandidateOverrideContext = context;
            if (alternative.overrideReason === 'predicted-contact-reduction') candidateOverrideContactReductionCount++;
            else candidateOverrideOffroadReductionCount++;
          }
        }
        if (candidateOverrideAt !== null && oneSecondEvaluation &&
            context.racerId === candidateOverrideAt.racerId &&
            context.decisionIndex === candidateOverrideAt.decisionIndex &&
            candidateOverrideCount === 0) {
          const alternative = oneSecondEvaluation.safetyDominators.find(item =>
            item.targetOffset === candidateOverrideAt.targetOffset &&
            item.plannerCostDelta <= (candidateOverrideAt.maxPlannerCostDelta ?? 20)
          );
          if (alternative) {
            pendingCandidateOverride = alternative.targetOffset;
            pendingCandidateOverrideContext = context;
          }
        }
      };
    }
    planner.plan = state => {
      pendingCandidateOverride = null;
      pendingCandidateOverrideContext = null;
      const episodeDecisionIndex = decisionIndex++;
      const planningState = {
        ...state,
        diagnosticContext: {
          episodeKey, seed, difficulty: sim.difficulty,
          environmentIndex, scenarioFamily, racerId: racer.id,
          simulationTimeSeconds: Number(sim.clock.toFixed(4)),
          decisionIndex: episodeDecisionIndex
        }
      };
      const observation = createNpcObservation(state);
      const plannedResult = originalPlan(planningState);
      const result = pendingCandidateOverride === null
        ? plannedResult
        : { ...plannedResult, targetOffset: pendingCandidateOverride };
      if (pendingCandidateOverride !== null) {
        candidateOverrideCount++;
        lastCandidateOverrideTimeByRacer.set(racer.id, sim.clock);
        candidateOverrideAppliedAt = { ...pendingCandidateOverrideContext, targetOffset: pendingCandidateOverride };
      }
      const action = createNpcExpertAction(result, result.usableHalfWidth);
      const rawTargetOffsetFraction = result.targetOffset / result.usableHalfWidth;
      minRawTargetOffsetFraction = Math.min(minRawTargetOffsetFraction, rawTargetOffsetFraction);
      maxRawTargetOffsetFraction = Math.max(maxRawTargetOffsetFraction, rawTargetOffsetFraction);
      maxAbsRawTargetOffsetFraction = Math.max(maxAbsRawTargetOffsetFraction, Math.abs(rawTargetOffsetFraction));
      const record = {
        datasetVersion: NPC_EXPERT_DATASET_VERSION,
        observationSchemaVersion: NPC_OBSERVATION_SCHEMA_VERSION,
        actionSchemaVersion: action.actionSchemaVersion,
        episode: {
          episodeKey,
          seed,
          difficulty: sim.difficulty,
          environmentIndex,
          scenarioFamily,
          simulationTimeSeconds: Number(sim.clock.toFixed(4)),
          decisionIndex: episodeDecisionIndex
        },
        observation,
        action,
        expertDiagnostics: {
          rawTargetOffsetFraction,
          targetWasClamped: action.targetWasClamped
        }
      };
      onSample(record);
      sampleCount++;
      maneuverCounts[action.maneuver]++;
      if (action.targetWasClamped) clampedTargetCount++;
      const personalityIndex = observation.egoFeatures.slice(12).indexOf(1);
      if (personalityIndex >= 0) personalityCounts[NPC_PERSONALITIES[personalityIndex]]++;
      return result;
    };
  }

  sim.start();
  const dt = CONFIG.GAME.FIXED_STEP;
  let stepsExecuted = 0;
  for (let step = 0, count = Math.ceil(seconds / dt); step < count && !sim.finished; step++) {
    const elapsed = stepsExecuted * dt;
    sim.step(dt, playerControlsFor(scenarioFamily, elapsed));
    stepsExecuted++;
    for (const racer of sim.racers) {
      if (racer.isPlayer || !racer.alive) continue;
      npcActiveTime += dt;
      npcSpeedDistance += racer.physics.speed * dt;
      if (racer.physics.result.offroad) npcOffroadSeconds += dt;
    }
    if (stepMetrics) {
      stepMetrics.push({
        time: Number(sim.clock.toFixed(4)),
        npcTrafficContactCount: sim.racers.filter(racer => !racer.isPlayer)
          .reduce((sum, racer) => sum + (racer.contactedVehicles?.size ?? 0), 0),
        npcTrafficCollisionEvents,
        npcPlayerContactEvents,
        npcBarrierImpactCount: sim.racers.filter(racer => !racer.isPlayer)
          .reduce((sum, racer) => sum + racer.physics.barrierImpactSerial, 0),
        npcOffroadSeconds: Number(npcOffroadSeconds.toFixed(4)),
        npcSpeedDistance: Number(npcSpeedDistance.toFixed(5)),
        npcActiveTime: Number(npcActiveTime.toFixed(5)),
        npcTotalDistance: Number(sim.racers.filter(racer => !racer.isPlayer)
          .reduce((sum, racer) => sum + racer.distance - (initialNpcDistances.get(racer.id) ?? racer.distance), 0).toFixed(5))
      });
    }
    if (onForecastValidation) {
      refreshTrafficResetEpochs();
      completedForecastValidationCount += advancePendingForecastValidations(
        pendingForecasts, sim, sim.clock, onForecastValidation, trafficResetEpochs
      );
    }
  }

  return {
    episodeKey,
    seed,
    difficulty: sim.difficulty,
    environmentIndex,
    scenarioFamily,
    requestedSeconds: seconds,
    simulatedSeconds: Number((stepsExecuted * dt).toFixed(4)),
    finishedEarly: sim.finished,
    sampleCount,
    forecastValidationCount: completedForecastValidationCount,
    forecastValidationIncompleteCount: pendingForecasts.length,
    candidateOverrideCount,
    candidateOverrideContactReductionCount,
    candidateOverrideOffroadReductionCount,
    candidateOverrideCostLimit,
    candidateOverrideMode,
    candidateOverrideCooldownSeconds,
    candidateOverrideMinPredictedOffroadSeconds,
    candidateOverrideAppliedAt,
    stepMetrics,
    npcTrafficContactCount: sim.racers.filter(racer => !racer.isPlayer)
      .reduce((sum, racer) => sum + (racer.contactedVehicles?.size ?? 0), 0),
    npcTrafficCollisionEvents,
    npcPlayerContactEvents,
    npcBarrierImpactCount: sim.racers.filter(racer => !racer.isPlayer)
      .reduce((sum, racer) => sum + racer.physics.barrierImpactSerial, 0),
    npcOffroadSeconds: Number(npcOffroadSeconds.toFixed(4)),
    npcAverageSpeed: npcActiveTime ? Number((npcSpeedDistance / npcActiveTime).toFixed(4)) : null,
    npcTotalDistance: Number(sim.racers.filter(racer => !racer.isPlayer)
      .reduce((sum, racer) => sum + racer.distance - (initialNpcDistances.get(racer.id) ?? racer.distance), 0).toFixed(4)),
    maneuverCounts,
    personalityCounts,
    clampedTargetCount,
    clampedTargetRate: sampleCount ? Number((clampedTargetCount / sampleCount).toFixed(6)) : 0,
    minRawTargetOffsetFraction: sampleCount ? minRawTargetOffsetFraction : null,
    maxRawTargetOffsetFraction: sampleCount ? maxRawTargetOffsetFraction : null,
    maxAbsRawTargetOffsetFraction: sampleCount ? maxAbsRawTargetOffsetFraction : 0,
    determinismSnapshot: sim.determinismSnapshot()
  };
}

function parseList(value, fallback, parser = item => item) {
  return (value ?? fallback).split(',').map(item => parser(item.trim()));
}

export function parseNpcCollectionArgs(argv = []) {
  const options = {};
  for (const arg of argv) {
    const match = /^--([^=]+)=(.*)$/.exec(arg);
    if (!match) throw new TypeError('Expected --name=value argument, received: ' + arg);
    options[match[1]] = match[2];
  }
  const seeds = parseList(options.seeds, '101,202,303,404,505', Number);
  const difficulties = parseList(options.difficulties, 'NORMAL');
  const environments = parseList(options.environments, '0,1,2,3,4', Number);
  const scenarios = parseList(options.scenarios, NPC_SCENARIO_FAMILIES.join(','));
  const seconds = Number(options.seconds ?? 30);
  const output = options.output ?? 'artifacts/npc-expert-data.jsonl';
  const candidateOutput = options['candidate-output'] ?? null;
  const forecastValidationOutput = options['forecast-validation-output'] ?? null;
  const forecastValidationEvery = Number(options['forecast-validation-every'] ?? 8);
  if (!seeds.length || seeds.some(seed => !Number.isInteger(seed) || seed < 0)) throw new TypeError('seeds must be non-negative integers');
  if (!difficulties.length || difficulties.some(value => !['EASY', 'NORMAL', 'HARD'].includes(value))) throw new TypeError('invalid difficulty list');
  if (!environments.length || environments.some(value => !Number.isInteger(value) || value < 0 || value >= CONFIG.ENVIRONMENTS.length)) throw new TypeError('invalid environment list');
  if (!scenarios.length || scenarios.some(value => !NPC_SCENARIO_FAMILIES.includes(value))) throw new TypeError('invalid scenario list');
  if (!Number.isFinite(seconds) || seconds <= 0 || seconds > 300) throw new RangeError('seconds must be > 0 and <= 300');
  if (forecastValidationOutput && (!Number.isInteger(forecastValidationEvery) || forecastValidationEvery < 1)) throw new RangeError('forecast-validation-every must be a positive integer');
  return {
    seeds, difficulties, environments, scenarios, seconds, output,
    ...(candidateOutput ? { candidateOutput } : {}),
    ...(forecastValidationOutput ? { forecastValidationOutput, forecastValidationEvery } : {})
  };
}

export function collectNpcExpertDataset(options, onSample, onCandidateSet = null, onForecastValidation = null) {
  const summaries = [];
  for (const seed of options.seeds) {
    for (const difficulty of options.difficulties) {
      for (const environmentIndex of options.environments) {
        for (const scenarioFamily of options.scenarios) {
          summaries.push(collectNpcExpertEpisode({
            seed, difficulty, environmentIndex, scenarioFamily,
            seconds: options.seconds, onSample, onCandidateSet,
            onForecastValidation, forecastValidationEvery: options.forecastValidationEvery ?? 8
          }));
        }
      }
    }
  }
  return summaries;
}

if (process.argv[1] && path.resolve(process.argv[1]) === path.resolve(new URL(import.meta.url).pathname)) {
  const options = parseNpcCollectionArgs(process.argv.slice(2));
  fs.mkdirSync(path.dirname(path.resolve(options.output)), { recursive: true });
  const stream = fs.createWriteStream(options.output, { encoding: 'utf8' });
  if (options.candidateOutput) fs.mkdirSync(path.dirname(path.resolve(options.candidateOutput)), { recursive: true });
  const candidateStream = options.candidateOutput
    ? fs.createWriteStream(options.candidateOutput, { encoding: 'utf8' }) : null;
  if (options.forecastValidationOutput) fs.mkdirSync(path.dirname(path.resolve(options.forecastValidationOutput)), { recursive: true });
  const forecastValidationStream = options.forecastValidationOutput
    ? fs.createWriteStream(options.forecastValidationOutput, { encoding: 'utf8' }) : null;
  let totalSamples = 0;
  let candidateSetCount = 0;
  let forecastValidationCount = 0;
  const summaries = collectNpcExpertDataset(options, record => {
    stream.write(JSON.stringify(record) + '\n');
    totalSamples++;
  }, candidateStream ? record => {
    candidateStream.write(JSON.stringify(record) + '\n');
    candidateSetCount++;
  } : null, forecastValidationStream ? record => {
    forecastValidationStream.write(JSON.stringify(record) + '\n');
    forecastValidationCount++;
  } : null);
  await Promise.all([stream, ...(candidateStream ? [candidateStream] : []), ...(forecastValidationStream ? [forecastValidationStream] : [])].map(outputStream =>
    new Promise((resolve, reject) => {
      outputStream.once('error', reject);
      outputStream.end(resolve);
    })
  ));
  const report = {
    output: path.resolve(options.output),
    datasetVersion: NPC_EXPERT_DATASET_VERSION,
    episodeCount: summaries.length,
    totalSamples,
    candidateSetCount,
    candidateOutput: options.candidateOutput ? path.resolve(options.candidateOutput) : null,
    forecastValidationOutput: options.forecastValidationOutput ? path.resolve(options.forecastValidationOutput) : null,
    forecastValidationCount,
    maneuverCounts: summaries.reduce((totals, item) => {
      for (const [key, value] of Object.entries(item.maneuverCounts)) totals[key] += value;
      return totals;
    }, { follow: 0, pass: 0, defend: 0, yield: 0 }),
    personalityCounts: summaries.reduce((totals, item) => {
      for (const [key, value] of Object.entries(item.personalityCounts)) totals[key] += value;
      return totals;
    }, Object.fromEntries(NPC_PERSONALITIES.map(name => [name, 0]))),
    clampedTargetCount: summaries.reduce((total, item) => total + item.clampedTargetCount, 0),
    clampedTargetRate: totalSamples ? Number((summaries.reduce((total, item) => total + item.clampedTargetCount, 0) / totalSamples).toFixed(6)) : 0,
    maxAbsRawTargetOffsetFraction: Math.max(0, ...summaries.map(item => item.maxAbsRawTargetOffsetFraction)),
    episodes: summaries.map(({ determinismSnapshot, ...summary }) => summary)
  };
  process.stdout.write(JSON.stringify(report, null, 2) + '\n');
}
