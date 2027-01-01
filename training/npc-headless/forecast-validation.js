import { CONFIG } from '../../src/config.js';

const percentile = (values, fraction) => {
  if (!values.length) return null;
  const sorted = [...values].sort((a, b) => a - b);
  const index = Math.min(sorted.length - 1, Math.ceil(fraction * sorted.length) - 1);
  return Number(sorted[Math.max(0, index)].toFixed(5));
};

const mean = values => values.length
  ? Number((values.reduce((sum, value) => sum + value, 0) / values.length).toFixed(5))
  : null;

const HORIZON_BINS = [
  { key: '0-0.5s', max: 0.5 },
  { key: '0.5-1s', max: 1 },
  { key: '1-2s', max: 2 },
  { key: '2-2.8s', max: Infinity }
];

const horizonBin = time => HORIZON_BINS.find(bin => time <= bin.max)?.key ?? '2-2.8s';

const createErrorGroups = () => ({ traffic: { lateral: [], longitudinal: [] }, racers: { lateral: [], longitudinal: [] } });

const summarizeErrors = errors => ({
  meanAbsLateralError: mean(errors.lateral),
  p90AbsLateralError: percentile(errors.lateral, 0.9),
  maxAbsLateralError: percentile(errors.lateral, 1),
  meanAbsLongitudinalError: mean(errors.longitudinal),
  p90AbsLongitudinalError: percentile(errors.longitudinal, 0.9),
  maxAbsLongitudinalError: percentile(errors.longitudinal, 1),
  observationCount: errors.lateral.length
});

function forecastGroupAt(frames, group, time) {
  if (time < 0 || time > frames[frames.length - 1].time + 1e-9) return [];
  if (time <= frames[0].time) return frames[0][group];
  let upperIndex = 1;
  while (upperIndex < frames.length && frames[upperIndex].time < time) upperIndex++;
  if (upperIndex >= frames.length) return frames[frames.length - 1][group];
  const a = frames[upperIndex - 1];
  const b = frames[upperIndex];
  const blend = (time - a.time) / Math.max(1e-9, b.time - a.time);
  return a[group].map((item, index) => {
    const next = b[group][index];
    return {
      id: item.id,
      longitudinal: item.longitudinal + (next.longitudinal - item.longitudinal) * blend,
      lateral: item.lateral + (next.lateral - item.lateral) * blend
    };
  });
}

export function createPendingForecastValidation(diagnostic, context, startTime, trafficResetEpochs = null) {
  if (!diagnostic?.ego || !Number.isFinite(diagnostic.ego.distance) ||
      !Number.isFinite(diagnostic.ego.speed) ||
      !Array.isArray(diagnostic.forecastFrames) || diagnostic.forecastFrames.length < 2) {
    throw new TypeError('A forecast diagnostic with ego distance and multiple frames is required');
  }
  if (!Number.isFinite(startTime)) throw new TypeError('startTime must be finite');
  return {
    context,
    racerId: context.racerId,
    startTime,
    startEgoDistance: diagnostic.ego.distance,
    startEgoSpeed: diagnostic.ego.speed,
    fixedStep: CONFIG.GAME.FIXED_STEP,
    trafficResetEpochs: Object.fromEntries(diagnostic.forecastFrames[0].traffic.map(item => [
      item.id, trafficResetEpochs?.get(item.id) ?? 0
    ])),
    frames: diagnostic.forecastFrames,
    nextFrameIndex: 0,
    errors: createErrorGroups(),
    errorsByHorizon: Object.fromEntries(HORIZON_BINS.map(bin => [bin.key, createErrorGroups()])),
    actorObservationCount: 0,
    missingActorCount: 0,
    trafficResetActorIds: new Set(),
    trafficResetSamplesSkipped: 0,
    sampleTimeOffsets: []
  };
}

function summarize(record) {
  return {
    schemaVersion: 1,
    evaluation: 'observed-racesim-vs-planner-frozen-forecast',
    context: record.context,
    horizonSeconds: record.frames[record.frames.length - 1].time,
    forecastFramesCompared: record.nextFrameIndex,
    actorObservationCount: record.actorObservationCount,
    missingActorCount: record.missingActorCount,
    trafficResetActorCount: record.trafficResetActorIds.size,
    trafficResetSamplesSkipped: record.trafficResetSamplesSkipped,
    traffic: summarizeErrors(record.errors.traffic),
    racers: summarizeErrors(record.errors.racers),
    combined: summarizeErrors({
      lateral: [...record.errors.traffic.lateral, ...record.errors.racers.lateral],
      longitudinal: [...record.errors.traffic.longitudinal, ...record.errors.racers.longitudinal]
    }),
    byHorizon: Object.fromEntries(Object.entries(record.errorsByHorizon).map(([key, groups]) => [
      key,
      {
        traffic: summarizeErrors(groups.traffic),
        racers: summarizeErrors(groups.racers),
        combined: summarizeErrors({
          lateral: [...groups.traffic.lateral, ...groups.racers.lateral],
          longitudinal: [...groups.traffic.longitudinal, ...groups.racers.longitudinal]
        })
      }
    ])),
    maxSampleTimeOffsetSeconds: record.sampleTimeOffsets.length
      ? Number(Math.max(...record.sampleTimeOffsets).toFixed(5)) : 0
  };
}

/**
 * Compare frozen obstacle forecasts with observed production RaceSim actors.
 * RaceSim updates traffic before racing-NPC planning but moves racing NPCs
 * afterward, so traffic is compared at t and racers at t + one fixed step.
 * Traffic respawns are tracked separately instead of being mistaken for
 * ordinary prediction error.
 */
export function advancePendingForecastValidations(pending, sim, currentTime, onComplete, trafficResetEpochs = null) {
  if (!Array.isArray(pending) || typeof onComplete !== 'function') {
    throw new TypeError('pending and onComplete are required');
  }
  let completed = 0;
  for (let index = pending.length - 1; index >= 0; index--) {
    const record = pending[index];
    const elapsed = currentTime - record.startTime;
    while (record.nextFrameIndex < record.frames.length &&
        elapsed + 1e-9 >= record.frames[record.nextFrameIndex].time) {
      const frame = record.frames[record.nextFrameIndex];
      const ego = sim.racers.find(item => item.id === record.racerId);
      const compareGroup = (group, predictionTime) => {
        const forecasts = forecastGroupAt(record.frames, group, predictionTime);
        for (const forecast of forecasts) {
          if (group === 'traffic' &&
              record.trafficResetEpochs[forecast.id] !== (trafficResetEpochs?.get(forecast.id) ?? 0)) {
            record.trafficResetActorIds.add(forecast.id);
            record.trafficResetSamplesSkipped++;
            continue;
          }
          const actor = group === 'traffic'
            ? sim.traffic.find(item => item.id === forecast.id)
            : sim.racers.find(item => item.id === forecast.id);
          if (!actor || (group === 'racers' && actor.alive === false)) {
            record.missingActorCount++;
            continue;
          }
          const actualDistance = group === 'traffic' ? actor.z : actor.distance;
          const actualLateral = group === 'traffic' ? actor.lane : actor.lateral;
          if (!Number.isFinite(actualDistance) || !Number.isFinite(actualLateral)) {
            record.missingActorCount++;
            continue;
          }
          const predictedWorldDistance = record.startEgoDistance +
            record.startEgoSpeed * predictionTime + forecast.longitudinal;
          const longitudinalError = Math.abs(actualDistance - predictedWorldDistance);
          const lateralError = Math.abs(actualLateral - forecast.lateral);
          record.errors[group].longitudinal.push(longitudinalError);
          record.errors[group].lateral.push(lateralError);
          const bin = record.errorsByHorizon[horizonBin(predictionTime)][group];
          bin.longitudinal.push(longitudinalError);
          bin.lateral.push(lateralError);
          record.actorObservationCount++;
        }
      };
      if (ego) {
        compareGroup('traffic', frame.time);
        compareGroup('racers', frame.time + record.fixedStep);
      } else {
        record.missingActorCount += frame.traffic.length + frame.racers.length;
      }
      record.sampleTimeOffsets.push(Math.max(0, elapsed - frame.time));
      record.nextFrameIndex++;
    }
    if (record.nextFrameIndex >= record.frames.length) {
      onComplete(summarize(record));
      pending.splice(index, 1);
      completed++;
    }
  }
  return completed;
}
