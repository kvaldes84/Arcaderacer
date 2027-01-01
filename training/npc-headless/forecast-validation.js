const percentile = (values, fraction) => {
  if (!values.length) return null;
  const sorted = [...values].sort((a, b) => a - b);
  const index = Math.min(sorted.length - 1, Math.ceil(fraction * sorted.length) - 1);
  return Number(sorted[Math.max(0, index)].toFixed(5));
};

const mean = values => values.length
  ? Number((values.reduce((sum, value) => sum + value, 0) / values.length).toFixed(5))
  : null;

export function createPendingForecastValidation(diagnostic, context, startTime) {
  if (!diagnostic?.ego || !Number.isFinite(diagnostic.ego.distance) ||
      !Array.isArray(diagnostic.forecastFrames) || diagnostic.forecastFrames.length < 2) {
    throw new TypeError('A forecast diagnostic with ego distance and multiple frames is required');
  }
  if (!Number.isFinite(startTime)) throw new TypeError('startTime must be finite');
  return {
    context,
    racerId: context.racerId,
    startTime,
    frames: diagnostic.forecastFrames,
    nextFrameIndex: 1,
    lateralErrors: [],
    longitudinalErrors: [],
    actorObservationCount: 0,
    missingActorCount: 0,
    sampleTimeOffsets: []
  };
}

function summarize(record) {
  const horizonSeconds = record.frames[record.frames.length - 1].time;
  return {
    schemaVersion: 1,
    evaluation: 'observed-racesim-vs-planner-frozen-forecast',
    context: record.context,
    horizonSeconds,
    forecastFramesCompared: record.nextFrameIndex - 1,
    actorObservationCount: record.actorObservationCount,
    missingActorCount: record.missingActorCount,
    meanAbsLateralError: mean(record.lateralErrors),
    p90AbsLateralError: percentile(record.lateralErrors, 0.9),
    maxAbsLateralError: percentile(record.lateralErrors, 1),
    meanAbsLongitudinalError: mean(record.longitudinalErrors),
    p90AbsLongitudinalError: percentile(record.longitudinalErrors, 0.9),
    maxAbsLongitudinalError: percentile(record.longitudinalErrors, 1),
    maxSampleTimeOffsetSeconds: record.sampleTimeOffsets.length
      ? Number(Math.max(...record.sampleTimeOffsets).toFixed(5)) : 0
  };
}

/**
 * Compare the planner's frozen obstacle forecast with actual actors in the
 * continuing production RaceSim episode. The ego follows its normal planner;
 * this validates forecast accuracy, not counterfactual candidate outcomes.
 */
export function advancePendingForecastValidations(pending, sim, currentTime, onComplete) {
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
      if (ego) {
        for (const group of ['traffic', 'racers']) {
          for (const forecast of frame[group]) {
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
            record.longitudinalErrors.push(Math.abs(
              (actualDistance - ego.distance) - forecast.longitudinal
            ));
            record.lateralErrors.push(Math.abs(actualLateral - forecast.lateral));
            record.actorObservationCount++;
          }
        }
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
