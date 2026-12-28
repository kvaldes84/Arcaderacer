const ALIGNMENT_METHOD = 'terrain-smoothed-grade-limited-v1';

function horizontalDistance(a, b) {
  return Math.hypot(b.x - a.x, b.z - a.z);
}

function smoothTargets(points, closed) {
  const count = closed ? points.length - 1 : points.length;
  const weights = [1, 2, 3, 2, 1];
  const result = new Float64Array(count);
  for (let i = 0; i < count; i++) {
    let total = 0, weightTotal = 0;
    for (let offset = -2; offset <= 2; offset++) {
      let index = i + offset;
      if (closed) index = (index % count + count) % count;
      else index = Math.max(0, Math.min(count - 1, index));
      const weight = weights[offset + 2];
      total += (points[index].terrainElevationMeters ?? points[index].y) * weight;
      weightTotal += weight;
    }
    result[i] = total / weightTotal;
  }
  if (!closed) {
    result[0] = points[0].terrainElevationMeters ?? points[0].y;
    result[count - 1] = points[count - 1].terrainElevationMeters ?? points[count - 1].y;
  }
  return result;
}

function projectGradeConstraints(profile, points, maximumGrade, closed) {
  const count = profile.length;
  const edgeCount = closed ? count : count - 1;
  const fixedStart = closed ? -1 : 0;
  const fixedEnd = closed ? -1 : count - 1;
  const totalLength = points[points.length - 1].station;
  if (!closed) {
    const endpointGrade = Math.abs(profile[fixedEnd] - profile[fixedStart]) /
      Math.max(1e-9, totalLength);
    if (endpointGrade > maximumGrade + 1e-8) {
      throw new RangeError('Road vertical alignment cannot connect its fixed portal elevations within the configured grade.');
    }
  }

  const maxIterations = Math.max(32, Math.min(512, count * 2));
  for (let iteration = 0; iteration < maxIterations; iteration++) {
    let maximumViolation = 0;
    for (let edge = 0; edge < edgeCount; edge++) {
      const next = (edge + 1) % count;
      const distance = closed && next === 0
        ? totalLength - points[edge].station
        : points[next].station - points[edge].station;
      if (!(distance > 0)) throw new RangeError('Road vertical alignment requires strictly increasing route stations.');
      const allowed = maximumGrade * distance;
      const difference = profile[next] - profile[edge];
      const violation = Math.abs(difference) - allowed;
      if (violation <= 1e-8) continue;
      maximumViolation = Math.max(maximumViolation, violation);
      const direction = Math.sign(difference);
      if (closed) {
        profile[edge] += direction * violation * 0.5;
        profile[next] -= direction * violation * 0.5;
      } else if (edge === fixedStart) {
        profile[next] -= direction * violation;
      } else if (next === fixedEnd) {
        profile[edge] += direction * violation;
      } else {
        profile[edge] += direction * violation * 0.5;
        profile[next] -= direction * violation * 0.5;
      }
    }
    if (maximumViolation <= 1e-7) break;
  }

  let maximumAbsoluteGrade = 0;
  let maximumViolation = 0;
  for (let edge = 0; edge < edgeCount; edge++) {
    const next = (edge + 1) % count;
    const distance = closed && next === 0
      ? totalLength - points[edge].station
      : points[next].station - points[edge].station;
    const grade = Math.abs(profile[next] - profile[edge]) / Math.max(1e-9, distance);
    maximumAbsoluteGrade = Math.max(maximumAbsoluteGrade, grade);
    maximumViolation = Math.max(maximumViolation, grade - maximumGrade);
  }
  if (maximumViolation > 1e-6) {
    throw new RangeError('Road vertical alignment could not satisfy the configured grade envelope.');
  }
  return maximumAbsoluteGrade;
}

export function fitWorldRoadVerticalAlignment(points, {
  maximumSustainedGrade,
  maximumVerticalDeviationMeters,
  closedLoop = false
} = {}) {
  if (!Array.isArray(points) || points.length < (closedLoop ? 4 : 2)) {
    throw new TypeError('Road vertical alignment requires a valid sampled route.');
  }
  if (!Number.isFinite(maximumSustainedGrade) || maximumSustainedGrade <= 0 ||
      !Number.isFinite(maximumVerticalDeviationMeters) || maximumVerticalDeviationMeters <= 0) {
    throw new RangeError('Road vertical alignment requires positive grade and cut/fill limits.');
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

  const count = closedLoop ? points.length - 1 : points.length;
  const targets = smoothTargets(points, closedLoop);
  const profile = new Float64Array(targets);
  const maximumAbsoluteGrade = projectGradeConstraints(
    profile, points, maximumSustainedGrade, closedLoop
  );
  const aligned = [];
  let maximumCutMeters = 0;
  let maximumFillMeters = 0;
  let maximumVerticalDeviationMetersObserved = 0;
  let squaredDeviation = 0;
  let maximumGradeChangePer100m = 0;

  for (let i = 0; i < count; i++) {
    const terrainElevationMeters = points[i].terrainElevationMeters ?? points[i].y;
    const cutFillMeters = profile[i] - terrainElevationMeters;
    const deviation = Math.abs(cutFillMeters);
    maximumVerticalDeviationMetersObserved = Math.max(maximumVerticalDeviationMetersObserved, deviation);
    maximumCutMeters = Math.max(maximumCutMeters, Math.max(0, -cutFillMeters));
    maximumFillMeters = Math.max(maximumFillMeters, Math.max(0, cutFillMeters));
    squaredDeviation += cutFillMeters * cutFillMeters;
    aligned.push(Object.freeze({
      ...points[i],
      y: profile[i],
      terrainElevationMeters,
      cutFillMeters
    }));
  }

  const edgeCount = closedLoop ? count : count - 1;
  let previousGrade = null;
  let previousDistance = null;
  for (let i = 0; i < edgeCount; i++) {
    const next = (i + 1) % count;
    const distance = closedLoop && next === 0
      ? points[points.length - 1].station - points[i].station
      : points[next].station - points[i].station;
    const grade = (profile[next] - profile[i]) / Math.max(1e-9, distance);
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

  if (maximumVerticalDeviationMetersObserved > maximumVerticalDeviationMeters + 1e-6) {
    throw new RangeError('Road vertical alignment exceeds the configured cut/fill envelope.');
  }
  if (closedLoop) {
    const first = aligned[0];
    aligned.push(Object.freeze({
      ...points[points.length - 1],
      y: first.y,
      terrainElevationMeters: points[points.length - 1].terrainElevationMeters ?? points[points.length - 1].y,
      cutFillMeters: first.y - (points[points.length - 1].terrainElevationMeters ?? points[points.length - 1].y)
    }));
  }

  return Object.freeze({
    points: Object.freeze(aligned),
    metrics: Object.freeze({
      maximumAbsoluteGrade,
      maximumCutMeters,
      maximumFillMeters,
      maximumVerticalDeviationMeters: maximumVerticalDeviationMetersObserved,
      rmsVerticalDeviationMeters: Math.sqrt(squaredDeviation / count),
      maximumGradeChangePer100m,
      verticalAlignmentMethod: ALIGNMENT_METHOD
    })
  });
}
