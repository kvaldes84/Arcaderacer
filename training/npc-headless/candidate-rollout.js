import { Physics } from '../../src/physics.js';
import { CONFIG } from '../../src/config.js';

const clamp = (value, min, max) => Math.max(min, Math.min(max, value));
const lerp = (a, b, t) => a + (b - a) * t;

function forecastAt(frames, time) {
  if (!frames.length) return { traffic: [], racers: [] };
  if (time <= frames[0].time) return frames[0];
  const last = frames[frames.length - 1];
  if (time >= last.time) return last;
  let upperIndex = 1;
  while (upperIndex < frames.length && frames[upperIndex].time < time) upperIndex++;
  const a = frames[upperIndex - 1];
  const b = frames[upperIndex];
  const t = (time - a.time) / Math.max(1e-9, b.time - a.time);
  const interpolateGroup = key => a[key].map((item, index) => {
    const next = b[key][index];
    return {
      id: item.id,
      longitudinal: lerp(item.longitudinal, next.longitudinal, t),
      lateral: lerp(item.lateral, next.lateral, t),
      halfLength: item.halfLength,
      halfWidth: item.halfWidth
    };
  });
  return { traffic: interpolateGroup('traffic'), racers: interpolateGroup('racers') };
}

/**
 * Deterministic lateral counterfactual using production Physics and frozen
 * planner obstacle forecasts. This is deliberately not a full RaceSim rollout:
 * other actors do not react to the candidate ego trajectory.
 */
export function evaluateCandidateRollouts(diagnostic, {
  fixedStep = CONFIG.GAME.FIXED_STEP,
  horizonSeconds = null
} = {}) {
  if (!diagnostic?.ego || !Array.isArray(diagnostic.candidates) ||
      !Array.isArray(diagnostic.forecastFrames) || diagnostic.forecastFrames.length < 2) {
    throw new TypeError('A complete candidate diagnostic with forecast frames is required');
  }
  if (!Number.isFinite(fixedStep) || fixedStep <= 0) throw new RangeError('fixedStep must be positive');
  const frames = diagnostic.forecastFrames;
  const horizon = Math.min(horizonSeconds ?? frames[frames.length - 1].time, frames[frames.length - 1].time);
  if (!(horizon > 0)) throw new RangeError('Rollout horizon must be positive');
  const ego = diagnostic.ego;
  const safeCandidates = diagnostic.candidates.filter(candidate => candidate.safe);
  const results = safeCandidates.map(candidate => {
    const physics = new Physics();
    physics.speed = ego.speed;
    physics.lateral = ego.lateral;
    physics.steer = ego.steer;
    physics.lateralVelocity = ego.lateralVelocity;
    physics.impactLateralVelocity = ego.impactLateralVelocity || 0;
    physics.spin = ego.spin;
    let collisionCount = 0;
    let offroadSeconds = 0;
    let steeringEffort = 0;
    let minimumClearance = Infinity;
    let forecastContacts = 0;
    const steps = Math.ceil(horizon / fixedStep);
    const neutralThrottle = CONFIG.CAR.DRAG /
      (CONFIG.CAR.ACCELERATION + CONFIG.CAR.DRAG);
    for (let step = 1; step <= steps; step++) {
      const dt = Math.min(fixedStep, horizon - (step - 1) * fixedStep);
      const steer = clamp((candidate.targetOffset - physics.lateral) * ego.reactionGain, -1, 1);
      physics.update(dt, {
        steer,
        throttle: neutralThrottle,
        maxSpeed: ego.speed,
        vehicleHalfWidth: ego.halfWidth
      });
      steeringEffort += steer * steer * dt;
      if (Math.abs(physics.lateral) > ego.usableHalfWidth) offroadSeconds += dt;
      const frame = forecastAt(frames, Math.min(horizon, step * fixedStep));
      for (const obstacle of [...frame.traffic, ...frame.racers]) {
        const longitudinalGap = Math.abs(obstacle.longitudinal) -
          (ego.halfLength + obstacle.halfLength);
        const lateralGap = Math.abs(obstacle.lateral - physics.lateral) -
          (ego.halfWidth + obstacle.halfWidth);
        const clearance = Math.hypot(Math.max(0, longitudinalGap), Math.max(0, lateralGap));
        minimumClearance = Math.min(minimumClearance, clearance);
        if (longitudinalGap < 0 && lateralGap < 0) {
          collisionCount++;
          forecastContacts++;
        }
      }
    }
    const barrierImpacts = physics.barrierImpactSerial;
    const settlingError = Math.abs(candidate.targetOffset - physics.lateral);
    return {
      targetOffset: candidate.targetOffset,
      plannerCost: candidate.cost,
      plannerSafe: true,
      collisionCount,
      forecastContacts,
      barrierImpacts,
      offroadSeconds: Number(offroadSeconds.toFixed(5)),
      minimumClearance: Number.isFinite(minimumClearance) ? Number(minimumClearance.toFixed(5)) : null,
      steeringEffort: Number(steeringEffort.toFixed(5)),
      settlingError: Number(settlingError.toFixed(5))
    };
  });
  const clearance = candidate => candidate.minimumClearance ?? Infinity;
  const safetyDominates = (a, b) => {
    const lowerIsBetter = ['collisionCount', 'barrierImpacts', 'offroadSeconds'];
    let strictlyBetter = false;
    for (const key of lowerIsBetter) {
      if (a[key] > b[key] + 1e-8) return false;
      if (a[key] < b[key] - 1e-8) strictlyBetter = true;
    }
    if (clearance(a) < clearance(b) - 1e-8) return false;
    if (clearance(a) > clearance(b) + 1e-8) strictlyBetter = true;
    return strictlyBetter;
  };
  const plannerChoice = results.find(item => item.targetOffset === diagnostic.selectedTargetOffset) ?? null;
  const safetyDominators = plannerChoice
    ? results.filter(item => item !== plannerChoice && safetyDominates(item, plannerChoice))
      .map(item => ({
        ...item,
        plannerCostDelta: Number((item.plannerCost - plannerChoice.plannerCost).toFixed(5)),
        clearanceGain: Number((clearance(item) - clearance(plannerChoice)).toFixed(5))
      }))
      .sort((a, b) => a.plannerCostDelta - b.plannerCostDelta ||
        b.clearanceGain - a.clearanceGain || a.targetOffset - b.targetOffset)
    : [];
  const safetyParetoFront = results.filter(candidate =>
    !results.some(other => other !== candidate && safetyDominates(other, candidate))
  );
  // Among safety-dominating alternatives, show the one with the smallest
  // increase in the planner's existing strategic cost. This is a trade-off
  // report, not a proposed runtime action.
  const rolloutChoice = safetyDominators[0] ?? plannerChoice;

  return {
    schemaVersion: 1,
    evaluation: 'production-physics-frozen-obstacle-lateral-rollout',
    rankingMethod: 'safety-dominance-with-planner-cost-tradeoff',
    horizonSeconds: horizon,
    fixedStep,
    safeCandidateCount: safeCandidates.length,
    evaluatedCandidateCount: results.length,
    plannerChoice,
    plannerChoiceSafetyDominated: safetyDominators.length > 0,
    safetyDominators,
    safetyParetoFrontTargetOffsets: safetyParetoFront.map(item => item.targetOffset),
    rolloutChoice,
    candidates: results
  };
}
