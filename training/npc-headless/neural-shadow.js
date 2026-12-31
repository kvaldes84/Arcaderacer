import { RaceSim } from '../../src/race/RaceSim.js';
import { RoadPatternEngine } from '../../src/road/RoadPatternEngine.js';
import { CONFIG, vehicleHalfWidth } from '../../src/config.js';
import { createNpcObservation } from './observation.js';
import { predictNpcNeuralPolicy } from '../npc-neural/inference.js';
import { runNpcHeadlessScenario } from './simulation.js';
import { configureNpcScenario, npcScenarioPlayerControls, NPC_SCENARIO_FAMILIES } from './scenario-runtime.js';

const DEFAULT_SECONDS = 30;
const flattenObservation = observation => [
  ...observation.egoFeatures,
  ...observation.obstacleFeatures.flat()
];

export function resolvePlannerResidualTarget(plannerTargetOffset, usableHalfWidth, residualFraction, maxOffsetDelta) {
  if (![plannerTargetOffset, usableHalfWidth, residualFraction, maxOffsetDelta].every(Number.isFinite) ||
      usableHalfWidth <= 0 || maxOffsetDelta < 0) {
    throw new TypeError('planner residual target requires finite values and positive usable road width');
  }
  const boundedResidual = Math.max(-1, Math.min(1, residualFraction));
  return plannerTargetOffset + boundedResidual * maxOffsetDelta;
}

export function chooseComparableSafeCandidate(diagnostics, modelTargetOffset, maxCostDelta, maxTtcLoss, maxOffsetDelta) {
  const baselineCost = diagnostics.selectedCost;
  const baselineTtc = diagnostics.selectedMinTtc;
  const candidates = diagnostics.safeCandidates.filter(candidate =>
    candidate.cost <= baselineCost + maxCostDelta &&
    candidate.minTtc + maxTtcLoss >= baselineTtc &&
    Math.abs(candidate.targetOffset - diagnostics.selectedTargetOffset) <= maxOffsetDelta
  );
  if (!candidates.length) return null;
  return candidates.reduce((best, candidate) =>
    Math.abs(candidate.targetOffset - modelTargetOffset) <
      Math.abs(best.targetOffset - modelTargetOffset) ? candidate : best
  );
}

/**
 * Research-only simulation. Shadow mode records model preferences without
 * changing the production planner result. Candidate mode may change only the
 * target offset, and only to a corridor already marked safe by NpcPlanner.
 */
export function runNpcNeuralScenario({
  policy,
  seed = 1,
  seconds = DEFAULT_SECONDS,
  difficulty = 'NORMAL',
  mode = 'shadow',
  maxCostDelta = 0.05,
  maxTtcLoss = 0,
  maxOffsetDelta = 0.5,
  traceDecisions = false,
  environmentIndex = 0,
  scenarioFamily = 'baseline'
} = {}) {
  if (!policy) throw new TypeError('a loaded NPC neural policy is required');
  if (!Number.isInteger(seed) || seed < 0) throw new TypeError('seed must be a non-negative integer');
  if (!Number.isFinite(seconds) || seconds <= 0 || seconds > 300) throw new RangeError('seconds must be > 0 and <= 300');
  if (!['shadow', 'candidate'].includes(mode)) throw new TypeError('mode must be shadow or candidate');
  if (!Number.isInteger(environmentIndex) || environmentIndex < 0 || environmentIndex > 4) throw new RangeError('environmentIndex must be 0..4');
  if (!NPC_SCENARIO_FAMILIES.includes(scenarioFamily)) throw new RangeError('unknown NPC scenario family: ' + scenarioFamily);

  const road = new RoadPatternEngine({ seed, environmentIndex });
  const sim = new RaceSim({ seed, difficulty, roadXAt: distance => road.sampleX(Math.max(0, distance)) });
  configureNpcScenario(sim, scenarioFamily);
  const metrics = {
    npcSamples: 0, activeNpcSamples: 0, brakeSamples: 0, offroadSamples: 0, stoppedSamples: 0, barrierImpacts: 0,
    trafficCollisions: 0, trafficVehicleContacts: 0, npcDistance: 0,
    speedSum: 0, speedMin: Infinity, speedMax: -Infinity, nearEdgeSamples: 0, spinSamples: 0, spinAbsSum: 0, lateralVelocityAbsSum: 0, minEdgeClearance: Infinity
  };
  const decisionTrace = traceDecisions ? [] : null;
  let currentStep = 0;
  const neural = {
    decisions: 0, eligibleDecisions: 0, decisionsWithSafeAlternatives: 0,
    candidateOffsetsApplied: 0, skippedBraking: 0, skippedDefending: 0,
    skippedCommittedPass: 0, skippedNoSafeAlternative: 0,
    sumAbsModelTargetDelta: 0, sumAbsSelectedTargetDelta: 0,
    maxAbsSelectedTargetDelta: 0, candidateCostDeltaSum: 0,
    minTtcLossSum: 0
  };

  sim.events.on('trafficCollision', event => {
    const racer = sim.racers.find(item => item.id === event.racerId);
    if (racer && !racer.isPlayer) metrics.trafficCollisions++;
  });
  sim.events.on('trafficVehicleContact', () => { metrics.trafficVehicleContacts++; });

  const drivers = sim.racers.filter(racer => !racer.isPlayer);
  const barrierSerials = new Map(drivers.map(racer => [racer.id, racer.physics.barrierImpactSerial]));
  const npcDistanceById = new Map(drivers.map(racer => [racer.id, 0]));

  for (const racer of drivers) {
    const planner = racer.driver.planner;
    const originalPlan = planner.plan.bind(planner);
    planner.plan = state => {
      const observation = createNpcObservation(state);
      const prediction = predictNpcNeuralPolicy(policy, flattenObservation(observation));
      const result = originalPlan(state, { includeDiagnostics: true });
      const diagnostics = result.diagnostics;
      neural.decisions++;

      if (result.brake) neural.skippedBraking++;
      else if (result.defending) neural.skippedDefending++;
      else if (result.passTargetId) neural.skippedCommittedPass++;
      else if (!diagnostics?.safeCandidates?.length) neural.skippedNoSafeAlternative++;
      else {
        neural.eligibleDecisions++;
        const modelTargetOffset = policy.outputSemantics === 'planner-residual-v1'
          ? resolvePlannerResidualTarget(
            result.targetOffset, result.usableHalfWidth,
            prediction.preferredOffsetFraction, maxOffsetDelta
          )
          : prediction.preferredOffsetFraction * result.usableHalfWidth;
        const selected = chooseComparableSafeCandidate(
          diagnostics, modelTargetOffset, maxCostDelta, maxTtcLoss, maxOffsetDelta
        );
        if (!selected) {
          neural.skippedNoSafeAlternative++;
        } else {
          neural.decisionsWithSafeAlternatives++;
          const selectedDelta = selected.targetOffset - result.targetOffset;
          neural.sumAbsModelTargetDelta += Math.abs(modelTargetOffset - result.targetOffset);
          neural.sumAbsSelectedTargetDelta += Math.abs(selectedDelta);
          neural.maxAbsSelectedTargetDelta = Math.max(neural.maxAbsSelectedTargetDelta, Math.abs(selectedDelta));
          neural.candidateCostDeltaSum += selected.cost - diagnostics.selectedCost;
          if (Number.isFinite(diagnostics.selectedMinTtc) && Number.isFinite(selected.minTtc)) {
            neural.minTtcLossSum += diagnostics.selectedMinTtc - selected.minTtc;
          }
          if (mode === 'candidate' && Math.abs(selectedDelta) > 0.01) {
            neural.candidateOffsetsApplied++;
            if (decisionTrace && decisionTrace.length < 2000) {
              decisionTrace.push({
                step: currentStep,
                racerId: racer.id,
                speed: Number(racer.physics.speed.toFixed(3)),
                lateral: Number(racer.lateral.toFixed(3)),
                curvature: Number((state.curvature || 0).toFixed(5)),
                modelTargetOffset: Number(modelTargetOffset.toFixed(4)),
                baselineTargetOffset: Number(result.targetOffset.toFixed(4)),
                selectedTargetOffset: Number(selected.targetOffset.toFixed(4)),
                selectedDelta: Number(selectedDelta.toFixed(4)),
                baselineCost: Number(diagnostics.selectedCost.toFixed(5)),
                selectedCost: Number(selected.cost.toFixed(5)),
                baselineMinTtc: diagnostics.selectedMinTtc,
                selectedMinTtc: selected.minTtc
              });
            }
            const { diagnostics: ignored, ...gameResult } = result;
            return { ...gameResult, targetOffset: selected.targetOffset };
          }
        }
      }
      const { diagnostics: ignored, ...gameResult } = result;
      return gameResult;
    };

    const originalUpdate = racer.driver.update.bind(racer.driver);
    racer.driver.update = (...args) => {
      const controls = originalUpdate(...args);
      metrics.npcSamples++;
      const brake = typeof controls?.brake === 'number' ? controls.brake > 0.001 : !!controls?.brake;
      if (brake) metrics.brakeSamples++;
      return controls;
    };
  }

  sim.start();
  const dt = CONFIG.GAME.FIXED_STEP;
  let stepsExecuted = 0;
  for (let step = 0, count = Math.ceil(seconds / dt); step < count && !sim.finished; step++) {
    currentStep = step;
    stepsExecuted++;
    sim.step(dt, npcScenarioPlayerControls(scenarioFamily, step * dt));
    for (const racer of drivers) {
      const previous = barrierSerials.get(racer.id) ?? 0;
      const current = racer.physics.barrierImpactSerial;
      if (current > previous) metrics.barrierImpacts += current - previous;
      barrierSerials.set(racer.id, current);
      if (!racer.alive) continue;
      const travelled = racer.physics.speed * dt;
      metrics.npcDistance += travelled;
      npcDistanceById.set(racer.id, (npcDistanceById.get(racer.id) ?? 0) + travelled);
      metrics.activeNpcSamples++;
      metrics.speedSum += racer.physics.speed;
      if (racer.physics.speed <= 1.5) metrics.stoppedSamples++;
      const edgeClearance = CONFIG.ROAD.HALF_WIDTH - Math.abs(racer.lateral) - vehicleHalfWidth(racer);
      metrics.minEdgeClearance = Math.min(metrics.minEdgeClearance, edgeClearance);
      if (edgeClearance < 1) metrics.nearEdgeSamples++;
      const spin = Math.abs(racer.physics.spin || 0);
      if (spin > 0.5) metrics.spinSamples++;
      metrics.spinAbsSum += spin;
      metrics.lateralVelocityAbsSum += Math.abs(racer.physics.lateralVelocity || 0);
      metrics.speedMin = Math.min(metrics.speedMin, racer.physics.speed);
      metrics.speedMax = Math.max(metrics.speedMax, racer.physics.speed);
      if (racer.physics.result.offroad) metrics.offroadSamples++;
    }
  }

  const totalNpcDistanceKm = metrics.npcDistance / 1000;
  const distanceKm = drivers.length ? [...npcDistanceById.values()].reduce((sum, value) => sum + value, 0) / drivers.length / 1000 : 0;
  const activeNpcCount = drivers.filter(racer => racer.alive).length;
  const activeNpcRatio = drivers.length ? activeNpcCount / drivers.length : 0;
  const result = {
    seed, difficulty, environmentIndex, scenarioFamily, mode, requestedSeconds: seconds,
    simulatedSeconds: Number((stepsExecuted * dt).toFixed(4)),
    finishedEarly: sim.finished, activeNpcCount, totalNpcCount: drivers.length, activeNpcRatio: Number(activeNpcRatio.toFixed(6)),
    metrics: {
      npcSamples: metrics.npcSamples, activeNpcSamples: metrics.activeNpcSamples,
      brakeSampleRate: metrics.npcSamples ? Number((metrics.brakeSamples / metrics.npcSamples).toFixed(6)) : 0,
      offroadSampleRate: metrics.activeNpcSamples ? Number((metrics.offroadSamples / metrics.activeNpcSamples).toFixed(6)) : 0,
      stoppedSampleRate: metrics.activeNpcSamples ? Number((metrics.stoppedSamples / metrics.activeNpcSamples).toFixed(6)) : 0,
      nearEdgeSampleRate: metrics.activeNpcSamples ? Number((metrics.nearEdgeSamples / metrics.activeNpcSamples).toFixed(6)) : 0,
      spinSampleRate: metrics.activeNpcSamples ? Number((metrics.spinSamples / metrics.activeNpcSamples).toFixed(6)) : 0,
      meanAbsSpin: metrics.activeNpcSamples ? Number((metrics.spinAbsSum / metrics.activeNpcSamples).toFixed(6)) : 0,
      meanAbsLateralVelocity: metrics.activeNpcSamples ? Number((metrics.lateralVelocityAbsSum / metrics.activeNpcSamples).toFixed(6)) : 0,
      minEdgeClearance: Number.isFinite(metrics.minEdgeClearance) ? Number(metrics.minEdgeClearance.toFixed(4)) : 0,
      barrierImpacts: metrics.barrierImpacts,
      trafficCollisions: metrics.trafficCollisions,
      trafficVehicleContacts: metrics.trafficVehicleContacts,
      distanceKm: Number(distanceKm.toFixed(4)), totalNpcDistanceKm: Number(totalNpcDistanceKm.toFixed(4)),
      meanSpeed: metrics.activeNpcSamples ? Number((metrics.speedSum / metrics.activeNpcSamples).toFixed(4)) : 0,
      minSpeed: Number.isFinite(metrics.speedMin) ? Number(metrics.speedMin.toFixed(4)) : 0,
      maxSpeed: Number.isFinite(metrics.speedMax) ? Number(metrics.speedMax.toFixed(4)) : 0,
      trafficCollisionsPer1000NpcKm: totalNpcDistanceKm > 0 ? Number((metrics.trafficCollisions / totalNpcDistanceKm * 1000).toFixed(4)) : 0
    },
    neural: {
      ...neural,
      meanAbsModelTargetDelta: neural.decisionsWithSafeAlternatives
        ? Number((neural.sumAbsModelTargetDelta / neural.decisionsWithSafeAlternatives).toFixed(5)) : 0,
      meanAbsSelectedTargetDelta: neural.decisionsWithSafeAlternatives
        ? Number((neural.sumAbsSelectedTargetDelta / neural.decisionsWithSafeAlternatives).toFixed(5)) : 0,
      meanCandidateCostDelta: neural.decisionsWithSafeAlternatives
        ? Number((neural.candidateCostDeltaSum / neural.decisionsWithSafeAlternatives).toFixed(5)) : 0,
      meanMinTtcLoss: neural.decisionsWithSafeAlternatives
        ? Number((neural.minTtcLossSum / neural.decisionsWithSafeAlternatives).toFixed(5)) : 0
    },
    determinismSnapshot: sim.determinismSnapshot()
  };
  if (decisionTrace) result.decisionTrace = decisionTrace;
  return result;
}

export function runNpcNeuralPairedComparison({ policy, seeds = [101, 202, 303, 404], seconds = 30, difficulty = 'NORMAL', environmentIndex = 0, scenarioFamily = 'baseline', maxCostDelta = 0.05, maxTtcLoss = 0, maxOffsetDelta = 0.5 } = {}) {
  const pairs = seeds.map(seed => {
    const baseline = runNpcHeadlessScenario({ seed, seconds, difficulty, environmentIndex, scenarioFamily });
    const candidate = runNpcNeuralScenario({ policy, seed, seconds, difficulty, environmentIndex, scenarioFamily, mode: 'candidate', maxCostDelta, maxTtcLoss, maxOffsetDelta });
    return {
      seed,
      baseline: { ...baseline.metrics, activeNpcCount: baseline.activeNpcCount },
      candidate: { ...candidate.metrics, activeNpcCount: candidate.activeNpcCount },
      neural: candidate.neural,
      delta: {
        activeNpcCount: candidate.activeNpcCount - baseline.activeNpcCount,
        npcSamples: candidate.metrics.npcSamples - baseline.metrics.npcSamples,
        brakeSampleRate: Number((candidate.metrics.brakeSampleRate - baseline.metrics.brakeSampleRate).toFixed(6)),
        offroadSampleRate: Number((candidate.metrics.offroadSampleRate - baseline.metrics.offroadSampleRate).toFixed(6)),
        barrierImpacts: candidate.metrics.barrierImpacts - baseline.metrics.barrierImpacts,
        trafficCollisions: candidate.metrics.trafficCollisions - baseline.metrics.trafficCollisions,
        trafficVehicleContacts: candidate.metrics.trafficVehicleContacts - baseline.metrics.trafficVehicleContacts,
        distanceKm: Number((candidate.metrics.distanceKm - baseline.metrics.distanceKm).toFixed(4)),
        meanSpeed: Number((candidate.metrics.meanSpeed - baseline.metrics.meanSpeed).toFixed(4))
      }
    };
  });
  const mean = key => pairs.reduce((sum, pair) => sum + pair.delta[key], 0) / Math.max(1, pairs.length);
  const median = key => {
    const values = pairs.map(pair => pair.delta[key]).sort((a, b) => a - b);
    const middle = Math.floor(values.length / 2);
    return values.length % 2 ? values[middle] : (values[middle - 1] + values[middle]) / 2;
  };
  const standardDeviation = key => {
    const average = mean(key);
    return Math.sqrt(pairs.reduce((sum, pair) => sum + (pair.delta[key] - average) ** 2, 0) / Math.max(1, pairs.length));
  };
  return {
    difficulty, environmentIndex, scenarioFamily, secondsPerRun: seconds, seeds, maxCostDelta, maxTtcLoss, maxOffsetDelta,
    pairs,
    meanDelta: {
      activeNpcCount: Number(mean('activeNpcCount').toFixed(4)),
      npcSamples: Number(mean('npcSamples').toFixed(4)),
      brakeSampleRate: Number(mean('brakeSampleRate').toFixed(6)),
      offroadSampleRate: Number(mean('offroadSampleRate').toFixed(6)),
      barrierImpacts: Number(mean('barrierImpacts').toFixed(4)),
      trafficCollisions: Number(mean('trafficCollisions').toFixed(4)),
      trafficVehicleContacts: Number(mean('trafficVehicleContacts').toFixed(4)),
      distanceKm: Number(mean('distanceKm').toFixed(4)),
      meanSpeed: Number(mean('meanSpeed').toFixed(4))
    },
    medianDelta: {
      activeNpcCount: Number(median('activeNpcCount').toFixed(4)),
      npcSamples: Number(median('npcSamples').toFixed(4)),
      brakeSampleRate: Number(median('brakeSampleRate').toFixed(6)),
      offroadSampleRate: Number(median('offroadSampleRate').toFixed(6)),
      barrierImpacts: Number(median('barrierImpacts').toFixed(4)),
      trafficCollisions: Number(median('trafficCollisions').toFixed(4)),
      trafficVehicleContacts: Number(median('trafficVehicleContacts').toFixed(4)),
      distanceKm: Number(median('distanceKm').toFixed(4)),
      meanSpeed: Number(median('meanSpeed').toFixed(4))
    },
    standardDeviation: {
      activeNpcCount: Number(standardDeviation('activeNpcCount').toFixed(4)),
      npcSamples: Number(standardDeviation('npcSamples').toFixed(4)),
      brakeSampleRate: Number(standardDeviation('brakeSampleRate').toFixed(6)),
      offroadSampleRate: Number(standardDeviation('offroadSampleRate').toFixed(6)),
      barrierImpacts: Number(standardDeviation('barrierImpacts').toFixed(4)),
      trafficCollisions: Number(standardDeviation('trafficCollisions').toFixed(4)),
      trafficVehicleContacts: Number(standardDeviation('trafficVehicleContacts').toFixed(4)),
      distanceKm: Number(standardDeviation('distanceKm').toFixed(4)),
      meanSpeed: Number(standardDeviation('meanSpeed').toFixed(4))
    }
  };
}
