const ALIGNMENT_METHOD = 'terrain-smoothed-bounded-exceptional-grade-v2';
const EARTHWORK_MEASUREMENT_TOLERANCE_METERS = 0.1;

function horizontalDistance(a, b) {
  return Math.hypot(b.x - a.x, b.z - a.z);
}

function smoothTargets(points, closed, targetFromRoadProfile = false) {
  const count = closed ? points.length - 1 : points.length;
  const weights = [1, 2, 3, 2, 1];
  const result = new Float64Array(closed ? count + 1 : count);
  for (let i = 0; i < count; i++) {
    let total = 0, weightTotal = 0;
    for (let offset = -2; offset <= 2; offset++) {
      let index = i + offset;
      if (closed) index = (index % count + count) % count;
      else index = Math.max(0, Math.min(count - 1, index));
      const weight = weights[offset + 2];
      const targetElevation = targetFromRoadProfile
        ? points[index].y
        : (points[index].terrainElevationMeters ?? points[index].y);
      total += targetElevation * weight;
      weightTotal += weight;
    }
    result[i] = total / weightTotal;
  }
  result[0] = targetFromRoadProfile
    ? points[0].y
    : (points[0].terrainElevationMeters ?? points[0].y);
  result[closed ? count : count - 1] = targetFromRoadProfile
    ? points[closed ? 0 : count - 1].y
    : (points[closed ? 0 : count - 1].terrainElevationMeters ?? points[closed ? 0 : count - 1].y);
  return result;
}

function projectGradeConstraints(profile, points, maximumGrade) {
  const count = profile.length;
  const totalLength = points[count - 1].station - points[0].station;
  const endpointGrade = Math.abs(profile[count - 1] - profile[0]) /
    Math.max(1e-9, totalLength);
  if (endpointGrade > maximumGrade + 1e-8) {
    const error = new RangeError('Road vertical alignment cannot connect its fixed portal elevations within the configured grade.');
    error.details = Object.freeze({
      endpointGrade,
      maximumGrade,
      startElevationMeters: profile[0],
      endElevationMeters: profile[count - 1],
      horizontalLengthMeters: totalLength
    });
    throw error;
  }
  if (count <= 2) return endpointGrade;

  // Forward projection limits interior targets from the fixed start.
  for (let i = 1; i < count - 1; i++) {
    const distance = points[i].station - points[i - 1].station;
    const allowed = maximumGrade * distance;
    profile[i] = Math.max(profile[i - 1] - allowed,
      Math.min(profile[i], profile[i - 1] + allowed));
  }

  // Pull the profile back from the fixed end. Each point is adjusted only
  // after its successor is final, so the resulting polyline satisfies every
  // segment constraint without an unbounded iterative relaxation loop.
  const finalEdgeDistance = points[count - 1].station - points[count - 2].station;
  const finalAllowed = maximumGrade * finalEdgeDistance;
  profile[count - 2] = Math.max(profile[count - 1] - finalAllowed,
    Math.min(profile[count - 2], profile[count - 1] + finalAllowed));

  for (let i = count - 3; i >= 1; i--) {
    const nextDistance = points[i + 1].station - points[i].station;
    const nextAllowed = maximumGrade * nextDistance;
    let lower = profile[i + 1] - nextAllowed;
    let upper = profile[i + 1] + nextAllowed;
    if (i === 1) {
      const firstDistance = points[1].station - points[0].station;
      const firstAllowed = maximumGrade * firstDistance;
      lower = Math.max(lower, profile[0] - firstAllowed);
      upper = Math.min(upper, profile[0] + firstAllowed);
      if (lower > upper + 1e-8) {
        const error = new RangeError('Road vertical alignment cannot satisfy both portal grades.');
        error.details = Object.freeze({ stationMeters: points[i].station, lower, upper });
        throw error;
      }
    }
    profile[i] = Math.max(lower, Math.min(profile[i], upper));
  }

  let maximumAbsoluteGrade = 0;
  for (let i = 0; i < count - 1; i++) {
    const distance = points[i + 1].station - points[i].station;
    const grade = Math.abs(profile[i + 1] - profile[i]) / Math.max(1e-9, distance);
    maximumAbsoluteGrade = Math.max(maximumAbsoluteGrade, grade);
  }
  if (maximumAbsoluteGrade > maximumGrade + 1e-6) {
    const error = new RangeError('Road vertical alignment could not satisfy the configured grade envelope.');
    error.details = Object.freeze({ maximumAbsoluteGrade, maximumGrade });
    throw error;
  }
  return maximumAbsoluteGrade;
}
export function fitWorldRoadVerticalAlignment(points, {
  maximumSustainedGrade,
  maximumExceptionalGrade,
  maximumExceptionalGradeDistanceMeters,
  maximumVerticalDeviationMeters,
  startElevationMeters = null,
  endElevationMeters = null,
  targetFromRoadProfile = false,
  closedLoop = false
} = {}) {
  if (!Array.isArray(points) || points.length < (closedLoop ? 4 : 2)) {
    throw new TypeError('Road vertical alignment requires a valid sampled route.');
  }
  if (!Number.isFinite(maximumSustainedGrade) || maximumSustainedGrade <= 0 ||
      !Number.isFinite(maximumExceptionalGrade) || maximumExceptionalGrade < maximumSustainedGrade ||
      !Number.isFinite(maximumExceptionalGradeDistanceMeters) || maximumExceptionalGradeDistanceMeters <= 0 ||
      !Number.isFinite(maximumVerticalDeviationMeters) || maximumVerticalDeviationMeters <= 0) {
    throw new RangeError('Road vertical alignment requires valid sustained/exceptional grade and cut/fill limits.');
  }
  for (let i = 0; i < points.length; i++) {
    const point = points[i];
    if (!Number.isFinite(point.x) || !Number.isFinite(point.y) ||
        !Number.isFinite(point.z) || !Number.isFinite(point.station) ||
        (i > 0 && point.station <= points[i - 1].station)) {
      throw new TypeError('Road vertical alignment points must have finite coordinates and increasing stations.');
    }
  }
  if (closedLoop) {
    const first = points[0], last = points[points.length - 1];
    if (horizontalDistance(first, last) > 0.01 ||
        Math.abs(first.y - last.y) > 0.01 ||
        Math.abs(last.station - points[points.length - 2].station) <= 0) {
      throw new RangeError('Closed road vertical alignment requires a duplicated, coincident endpoint.');
    }
  }

  const count = points.length;
  const metricCount = closedLoop ? count - 1 : count;
  const targets = smoothTargets(points, closedLoop, targetFromRoadProfile);
  if (Number.isFinite(startElevationMeters)) targets[0] = startElevationMeters;
  if (Number.isFinite(endElevationMeters)) targets[count - 1] = endElevationMeters;
  let profile = new Float64Array(targets);
  let maximumAbsoluteGrade = 0;
  let alignmentGradeLimit = maximumSustainedGrade;
  let sustainedFailure = null;
  try {
    maximumAbsoluteGrade = projectGradeConstraints(
      profile, points, maximumSustainedGrade
    );
  } catch (error) {
    sustainedFailure = error;
  }

  const measureDeviation = values => {
    let maximum = 0;
    for (let i = 0; i < metricCount; i++) {
      const terrain = points[i].terrainElevationMeters ?? points[i].y;
      maximum = Math.max(maximum, Math.abs(values[i] - terrain));
    }
    return maximum;
  };

  if (sustainedFailure || measureDeviation(profile) > maximumVerticalDeviationMeters) {
    profile = new Float64Array(targets);
    alignmentGradeLimit = maximumExceptionalGrade;
    try {
      maximumAbsoluteGrade = projectGradeConstraints(
        profile, points, maximumExceptionalGrade
      );
    } catch (error) {
      const failure = new RangeError('Road vertical alignment cannot satisfy even the configured exceptional grade envelope.');
      failure.details = Object.freeze({
        sustainedFailure: sustainedFailure?.message || null,
        sustainedDetails: sustainedFailure?.details || null,
        exceptionalFailure: error.message,
        exceptionalDetails: error.details || null,
        maximumExceptionalGrade,
        maximumExceptionalGradeDistanceMeters
      });
      throw failure;
    }
  }

  const aligned = [];
  let maximumCutMeters = 0;
  let maximumFillMeters = 0;
  let maximumVerticalDeviationMetersObserved = 0;
  let maximumDeviationStation = 0;
  let maximumCutStation = 0;
  let maximumFillStation = 0;
  let squaredDeviation = 0;
  let maximumGradeChangePer100m = 0;

  for (let i = 0; i < count; i++) {
    const terrainElevationMeters = points[i].terrainElevationMeters ?? points[i].y;
    const cutFillMeters = profile[i] - terrainElevationMeters;
    const deviation = Math.abs(cutFillMeters);
    if (deviation > maximumVerticalDeviationMetersObserved) {
      maximumVerticalDeviationMetersObserved = deviation;
      maximumDeviationStation = points[i].station;
    }
    if (-cutFillMeters > maximumCutMeters) {
      maximumCutMeters = -cutFillMeters;
      maximumCutStation = points[i].station;
    }
    if (cutFillMeters > maximumFillMeters) {
      maximumFillMeters = cutFillMeters;
      maximumFillStation = points[i].station;
    }
    if (i < metricCount) squaredDeviation += cutFillMeters * cutFillMeters;
    aligned.push(Object.freeze({
      ...points[i],
      y: profile[i],
      terrainElevationMeters,
      cutFillMeters
    }));
  }

  const edgeCount = count - 1;
  let previousGrade = null;
  let previousDistance = null;
  let firstGrade = null;
  let firstDistance = null;
  let lastGrade = null;
  let lastDistance = null;
  for (let i = 0; i < edgeCount; i++) {
    const next = i + 1;
    const distance = points[next].station - points[i].station;
    const grade = (profile[next] - profile[i]) / Math.max(1e-9, distance);
    if (firstGrade === null) { firstGrade = grade; firstDistance = distance; }
    lastGrade = grade;
    lastDistance = distance;
    if (previousGrade !== null) {
      const interval = (previousDistance + distance) * 0.5;
      maximumGradeChangePer100m = Math.max(
        maximumGradeChangePer100m,
        Math.abs(grade - previousGrade) * 100 / Math.max(1e-9, interval)
      );
    }
    previousGrade = grade;
    previousDistance = distance;
  }
  if (closedLoop && firstGrade !== null && lastGrade !== null) {
    const seamInterval = (firstDistance + lastDistance) * 0.5;
    maximumGradeChangePer100m = Math.max(
      maximumGradeChangePer100m,
      Math.abs(firstGrade - lastGrade) * 100 / Math.max(1e-9, seamInterval)
    );
  }

  let maximumExceptionalGradeRunMeters = 0;
  let maximumExceptionalGradeRunStartStationMeters = null;
  let maximumExceptionalGradeRunEndStationMeters = null;
  let maximumExceptionalGradeRunAverageGrade = 0;
  let maximumExceptionalGradeRunPeakGrade = 0;
  const edgeGrades = [];
  const edgeDistances = [];
  let maximumTerrainLongitudinalGradient = 0;
  for (let i = 0; i < count - 1; i++) {
    const distance = points[i + 1].station - points[i].station;
    const grade = Math.abs(profile[i + 1] - profile[i]) / Math.max(1e-9, distance);
    const terrainGrade = Math.abs(
      (points[i + 1].terrainElevationMeters ?? points[i + 1].y) -
      (points[i].terrainElevationMeters ?? points[i].y)
    ) / Math.max(1e-9, distance);
    edgeGrades.push(grade);
    edgeDistances.push(distance);
    maximumTerrainLongitudinalGradient = Math.max(maximumTerrainLongitudinalGradient, terrainGrade);
  }

  let firstNonExceptional = -1;
  for (let i = 0; i < edgeGrades.length; i++) {
    if (edgeGrades[i] <= maximumSustainedGrade + 1e-8) {
      firstNonExceptional = i;
      break;
    }
  }
  const scanCount = closedLoop && firstNonExceptional >= 0
    ? edgeGrades.length
    : edgeGrades.length;
  const scanStart = closedLoop && firstNonExceptional >= 0
    ? (firstNonExceptional + 1) % edgeGrades.length
    : 0;
  let currentRunStartStation = null;
  let currentRunDistance = 0;
  let currentRunGradeDistance = 0;
  let currentRunPeakGrade = 0;
  for (let offset = 0; offset < scanCount; offset++) {
    const i = (scanStart + offset) % edgeGrades.length;
    const exceptional = edgeGrades[i] > maximumSustainedGrade + 1e-8;
    if (exceptional) {
      if (currentRunStartStation === null) currentRunStartStation = points[i].station;
      currentRunDistance += edgeDistances[i];
      currentRunGradeDistance += edgeGrades[i] * edgeDistances[i];
      currentRunPeakGrade = Math.max(currentRunPeakGrade, edgeGrades[i]);
      if (currentRunDistance > maximumExceptionalGradeRunMeters) {
        maximumExceptionalGradeRunMeters = currentRunDistance;
        maximumExceptionalGradeRunStartStationMeters = currentRunStartStation;
        maximumExceptionalGradeRunEndStationMeters = points[i + 1].station;
        maximumExceptionalGradeRunAverageGrade = currentRunGradeDistance / currentRunDistance;
        maximumExceptionalGradeRunPeakGrade = currentRunPeakGrade;
      }
    } else {
      currentRunStartStation = null;
      currentRunDistance = 0;
      currentRunGradeDistance = 0;
      currentRunPeakGrade = 0;
    }
  }
  if (closedLoop && firstNonExceptional < 0) {
    maximumExceptionalGradeRunMeters = edgeDistances.reduce((sum, distance) => sum + distance, 0);
    maximumExceptionalGradeRunStartStationMeters = points[0].station;
    maximumExceptionalGradeRunEndStationMeters = points[count - 1].station;
    maximumExceptionalGradeRunAverageGrade = edgeDistances.reduce(
      (sum, distance, i) => sum + edgeGrades[i] * distance, 0
    ) / Math.max(1e-9, maximumExceptionalGradeRunMeters);
    maximumExceptionalGradeRunPeakGrade = edgeGrades.reduce((maximum, grade) => Math.max(maximum, grade), 0);
  }
  if (maximumExceptionalGradeRunMeters > maximumExceptionalGradeDistanceMeters + 1e-6) {
    const error = new RangeError('Road vertical alignment exceeds the configured exceptional-grade run distance.');
    error.details = Object.freeze({
      maximumExceptionalGradeRunMeters,
      maximumExceptionalGradeRunStartStationMeters,
      maximumExceptionalGradeRunEndStationMeters,
      maximumExceptionalGradeRunAverageGrade,
      maximumExceptionalGradeRunPeakGrade,
      maximumExceptionalGradeDistanceMeters,
      maximumTerrainLongitudinalGradient,
      alignmentGradeLimit,
      maximumAbsoluteGrade
    });
    throw error;
  }
  if (maximumVerticalDeviationMetersObserved > maximumVerticalDeviationMeters + EARTHWORK_MEASUREMENT_TOLERANCE_METERS) {
    const error = new RangeError('Road vertical alignment exceeds the configured cut/fill envelope.');
    error.details = Object.freeze({
      maximumVerticalDeviationMeters: maximumVerticalDeviationMetersObserved,
      maximumVerticalDeviationLimitMeters: maximumVerticalDeviationMeters,
      maximumDeviationStationMeters: maximumDeviationStation,
      maximumCutMeters,
      maximumCutStationMeters: maximumCutStation,
      maximumFillMeters,
      maximumFillStationMeters: maximumFillStation,
      alignmentGradeLimit,
      maximumExceptionalGradeRunMeters
    });
    throw error;
  }

  let roadLengthMeters = 0;
  for (let i = 1; i < aligned.length; i++) {
    roadLengthMeters += Math.hypot(
      aligned[i].x - aligned[i - 1].x,
      aligned[i].y - aligned[i - 1].y,
      aligned[i].z - aligned[i - 1].z
    );
  }
  const horizontalLengthMeters = points[points.length - 1].station - points[0].station;

  return Object.freeze({
    points: Object.freeze(aligned),
    metrics: Object.freeze({
      roadLengthMeters,
      horizontalLengthMeters,
      maximumAbsoluteGrade,
      maximumExceptionalGradeRunMeters,
      alignmentGradeLimit,
      maximumCutMeters,
      maximumFillMeters,
      maximumVerticalDeviationMeters: maximumVerticalDeviationMetersObserved,
      earthworkMeasurementToleranceMeters: EARTHWORK_MEASUREMENT_TOLERANCE_METERS,
      rmsVerticalDeviationMeters: Math.sqrt(squaredDeviation / metricCount),
      maximumGradeChangePer100m,
      verticalAlignmentMethod: ALIGNMENT_METHOD,
      alignmentTargetSource: targetFromRoadProfile ? 'preserved-road-profile' : 'terrain-elevation'
    })
  });
}


export function validateWorldRoadVerticalAlignment(points, {
  maximumSustainedGrade,
  maximumExceptionalGrade,
  maximumExceptionalGradeDistanceMeters,
  maximumVerticalDeviationMeters,
  closedLoop = false
} = {}) {
  if (!Array.isArray(points) || points.length < 2) {
    throw new TypeError('Road profile validation requires at least two sampled points.');
  }
  if (!Number.isFinite(maximumSustainedGrade) || maximumSustainedGrade <= 0 ||
      !Number.isFinite(maximumExceptionalGrade) || maximumExceptionalGrade < maximumSustainedGrade ||
      !Number.isFinite(maximumExceptionalGradeDistanceMeters) || maximumExceptionalGradeDistanceMeters <= 0 ||
      !Number.isFinite(maximumVerticalDeviationMeters) || maximumVerticalDeviationMeters <= 0) {
    throw new RangeError('Road profile validation requires valid grade and cut/fill limits.');
  }
  for (let i = 0; i < points.length; i++) {
    const point = points[i];
    if (!point || !Number.isFinite(point.x) || !Number.isFinite(point.y) ||
        !Number.isFinite(point.z) || !Number.isFinite(point.station) ||
        !Number.isFinite(point.terrainElevationMeters ?? point.y)) {
      throw new TypeError('Road profile validation received a non-finite point.');
    }
    if (i > 0 && point.station <= points[i - 1].station) {
      throw new RangeError('Road profile stations must be strictly increasing.');
    }
  }
  if (closedLoop) {
    const first = points[0], last = points[points.length - 1];
    if (Math.hypot(last.x - first.x, last.y - first.y, last.z - first.z) > 0.01) {
      throw new RangeError('Closed road profile must close position and elevation at the seam.');
    }
  }

  let maximumAbsoluteGrade = 0;
  let maximumExceptionalGradeRunMeters = 0;
  let exceptionalRunMeters = 0;
  let maximumGradeChangePer100m = 0;
  let previousGrade = null;
  let previousDistance = null;
  let firstGrade = null, firstDistance = null;
  let lastGrade = null, lastDistance = null;
  const maximumVerticalDeviationLimitMeters = maximumVerticalDeviationMeters;
  let maximumVerticalDeviationMetersObserved = 0;
  let maximumCutMeters = 0, maximumFillMeters = 0;
  let maximumDeviationStationMeters = 0;
  let maximumCutStationMeters = 0, maximumFillStationMeters = 0;
  let roadLengthMeters = 0;

  for (let i = 0; i < points.length; i++) {
    const point = points[i];
    const terrain = point.terrainElevationMeters ?? point.y;
    const cutFill = Number.isFinite(point.cutFillMeters) ? point.cutFillMeters : point.y - terrain;
    const deviation = Math.abs(cutFill);
    if (deviation > maximumVerticalDeviationLimitMeters + 1e-6) {
      const error = new RangeError('Road vertical alignment exceeds the configured cut/fill envelope.');
      error.details = Object.freeze({
        maximumVerticalDeviationMeters: deviation,
        maximumVerticalDeviationLimitMeters,
        maximumDeviationStationMeters: point.station
      });
      throw error;
    }
    if (deviation > maximumVerticalDeviationMetersObserved) {
      maximumVerticalDeviationMetersObserved = deviation;
      maximumDeviationStationMeters = point.station;
    }
    if (-cutFill > maximumCutMeters) {
      maximumCutMeters = -cutFill;
      maximumCutStationMeters = point.station;
    }
    if (cutFill > maximumFillMeters) {
      maximumFillMeters = cutFill;
      maximumFillStationMeters = point.station;
    }
    if (i === points.length - 1) continue;

    const next = points[i + 1];
    const horizontalDistance = next.station - point.station;
    const grade = Math.abs(next.y - point.y) / Math.max(1e-9, horizontalDistance);
    maximumAbsoluteGrade = Math.max(maximumAbsoluteGrade, grade);
    if (grade > maximumExceptionalGrade + 1e-6) {
      const error = new RangeError('Road vertical alignment exceeds the configured exceptional-grade limit.');
      error.details = Object.freeze({
        grade,
        maximumExceptionalGrade,
        startStationMeters: point.station,
        endStationMeters: next.station,
        horizontalDistanceMeters: horizontalDistance,
        elevationDeltaMeters: next.y - point.y,
        startPoint: Object.freeze({ x: point.x, y: point.y, z: point.z }),
        endPoint: Object.freeze({ x: next.x, y: next.y, z: next.z })
      });
      throw error;
    }
    if (grade > maximumSustainedGrade + 1e-8) {
      exceptionalRunMeters += horizontalDistance;
      maximumExceptionalGradeRunMeters = Math.max(
        maximumExceptionalGradeRunMeters, exceptionalRunMeters
      );
    } else {
      exceptionalRunMeters = 0;
    }
    if (firstGrade === null) {
      firstGrade = grade;
      firstDistance = horizontalDistance;
    }
    lastGrade = grade;
    lastDistance = horizontalDistance;
    if (previousGrade !== null) {
      const interval = (previousDistance + horizontalDistance) * 0.5;
      maximumGradeChangePer100m = Math.max(
        maximumGradeChangePer100m,
        Math.abs(grade - previousGrade) * 100 / Math.max(1e-9, interval)
      );
    }
    previousGrade = grade;
    previousDistance = horizontalDistance;
    roadLengthMeters += Math.hypot(
      next.x - point.x,
      next.y - point.y,
      next.z - point.z
    );
  }

  if (closedLoop && firstGrade !== null && lastGrade !== null) {
    const seamInterval = (firstDistance + lastDistance) * 0.5;
    maximumGradeChangePer100m = Math.max(
      maximumGradeChangePer100m,
      Math.abs(firstGrade - lastGrade) * 100 / Math.max(1e-9, seamInterval)
    );
    if (points.length > 2 && exceptionalRunMeters > 0) {
      let run = 0;
      let foundNormal = false;
      for (let i = 0; i < points.length - 1; i++) {
        const grade = Math.abs(points[i + 1].y - points[i].y) /
          Math.max(1e-9, points[i + 1].station - points[i].station);
        if (grade <= maximumSustainedGrade + 1e-8) {
          foundNormal = true;
          break;
        }
      }
      if (!foundNormal) {
        maximumExceptionalGradeRunMeters = points[points.length - 1].station - points[0].station;
      } else {
        for (let offset = 0; offset < (points.length - 1) * 2; offset++) {
          const i = offset % (points.length - 1);
          const grade = Math.abs(points[i + 1].y - points[i].y) /
            Math.max(1e-9, points[i + 1].station - points[i].station);
          if (grade > maximumSustainedGrade + 1e-8) {
            run += points[i + 1].station - points[i].station;
            maximumExceptionalGradeRunMeters = Math.max(maximumExceptionalGradeRunMeters, run);
          } else {
            run = 0;
          }
          if (offset >= points.length - 1 && run === 0) break;
        }
      }
    }
  }

  if (maximumExceptionalGradeRunMeters > maximumExceptionalGradeDistanceMeters + 1e-6) {
    const error = new RangeError('Road vertical alignment exceeds the configured exceptional-grade run distance.');
    error.details = Object.freeze({
      maximumExceptionalGradeRunMeters,
      maximumExceptionalGradeDistanceMeters,
      maximumAbsoluteGrade
    });
    throw error;
  }

  return Object.freeze({
    points: Object.freeze(points.map(point => Object.freeze({ ...point }))),
    metrics: Object.freeze({
      maximumAbsoluteGrade,
      maximumExceptionalGradeRunMeters,
      maximumVerticalDeviationMeters: maximumVerticalDeviationMetersObserved,
      earthworkMeasurementToleranceMeters: EARTHWORK_MEASUREMENT_TOLERANCE_METERS,
      maximumCutMeters,
      maximumFillMeters,
      maximumGradeChangePer100m,
      roadLengthMeters,
      horizontalLengthMeters: points[points.length - 1].station - points[0].station,
      verticalAlignmentMethod: 'preserved-profile-validated-v1'
    })
  });
}
