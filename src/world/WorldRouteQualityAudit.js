const EPSILON = 1e-7;

function orientation(a, b, c) {
  return (b.x - a.x) * (c.z - a.z) - (b.z - a.z) * (c.x - a.x);
}

function withinSegmentBounds(a, b, point) {
  return point.x >= Math.min(a.x, b.x) - EPSILON &&
    point.x <= Math.max(a.x, b.x) + EPSILON &&
    point.z >= Math.min(a.z, b.z) - EPSILON &&
    point.z <= Math.max(a.z, b.z) + EPSILON;
}

function classifySegmentIntersection(a, b, c, d) {
  const o1 = orientation(a, b, c);
  const o2 = orientation(a, b, d);
  const o3 = orientation(c, d, a);
  const o4 = orientation(c, d, b);
  const properCrossing =
    (o1 > EPSILON && o2 < -EPSILON || o1 < -EPSILON && o2 > EPSILON) &&
    (o3 > EPSILON && o4 < -EPSILON || o3 < -EPSILON && o4 > EPSILON);
  if (properCrossing) {
    const rx = b.x - a.x, rz = b.z - a.z;
    const sx = d.x - c.x, sz = d.z - c.z;
    const denominator = rx * sz - rz * sx;
    const t = ((c.x - a.x) * sz - (c.z - a.z) * sx) / denominator;
    return Object.freeze({
      type: 'crossing',
      position: Object.freeze({ x: a.x + t * rx, z: a.z + t * rz }),
      overlapLengthMeters: 0
    });
  }

  if (Math.abs(o1) <= EPSILON && Math.abs(o2) <= EPSILON &&
      Math.abs(o3) <= EPSILON && Math.abs(o4) <= EPSILON) {
    const dx = b.x - a.x, dz = b.z - a.z;
    if (Math.abs(dx) >= Math.abs(dz)) {
      const overlapStart = Math.max(Math.min(a.x, b.x), Math.min(c.x, d.x));
      const overlapEnd = Math.min(Math.max(a.x, b.x), Math.max(c.x, d.x));
      const overlapLength = overlapEnd - overlapStart;
      if (overlapLength > EPSILON) {
        const t = Math.abs(dx) > EPSILON ? ((overlapStart + overlapEnd) * 0.5 - a.x) / dx : 0;
        return Object.freeze({
          type: 'overlap',
          position: Object.freeze({ x: (overlapStart + overlapEnd) * 0.5, z: a.z + dz * t }),
          overlapLengthMeters: overlapLength * Math.hypot(dx, dz) / Math.max(EPSILON, Math.abs(dx))
        });
      }
    } else {
      const overlapStart = Math.max(Math.min(a.z, b.z), Math.min(c.z, d.z));
      const overlapEnd = Math.min(Math.max(a.z, b.z), Math.max(c.z, d.z));
      const overlapLength = overlapEnd - overlapStart;
      if (overlapLength > EPSILON) {
        const t = Math.abs(dz) > EPSILON ? ((overlapStart + overlapEnd) * 0.5 - a.z) / dz : 0;
        return Object.freeze({
          type: 'overlap',
          position: Object.freeze({ x: a.x + dx * t, z: (overlapStart + overlapEnd) * 0.5 }),
          overlapLengthMeters: overlapLength * Math.hypot(dx, dz) / Math.max(EPSILON, Math.abs(dz))
        });
      }
    }
  }

  const touches = [];
  if (Math.abs(o1) <= EPSILON && withinSegmentBounds(a, b, c)) touches.push(c);
  if (Math.abs(o2) <= EPSILON && withinSegmentBounds(a, b, d)) touches.push(d);
  if (Math.abs(o3) <= EPSILON && withinSegmentBounds(c, d, a)) touches.push(a);
  if (Math.abs(o4) <= EPSILON && withinSegmentBounds(c, d, b)) touches.push(b);
  if (touches.length) {
    const point = touches[0];
    return Object.freeze({
      type: 'touch',
      position: Object.freeze({ x: point.x, z: point.z }),
      overlapLengthMeters: 0
    });
  }
  return null;
}

function pointSegmentDistanceSquared(point, a, b) {
  const dx = b.x - a.x, dz = b.z - a.z;
  const lengthSquared = dx * dx + dz * dz;
  if (lengthSquared <= 1e-12) {
    const px = point.x - a.x, pz = point.z - a.z;
    return px * px + pz * pz;
  }
  const t = Math.max(0, Math.min(1,
    ((point.x - a.x) * dx + (point.z - a.z) * dz) / lengthSquared
  ));
  const px = point.x - (a.x + t * dx);
  const pz = point.z - (a.z + t * dz);
  return px * px + pz * pz;
}

function segmentDistanceSquared(a, b, c, d) {
  return Math.min(
    pointSegmentDistanceSquared(a, c, d),
    pointSegmentDistanceSquared(b, c, d),
    pointSegmentDistanceSquared(c, a, b),
    pointSegmentDistanceSquared(d, a, b)
  );
}

function locationKey(position) {
  return Math.round(position.x) + ':' + Math.round(position.z);
}

/**
 * Finds non-adjacent XZ crossings, touches and overlapping segments in a
 * sampled route. Closed-loop endpoint adjacency is excluded. The current
 * planner has no grade-separated road structures, so any conflict is rejected.
 */
export function measureWorldRouteSelfIntersections(points, {
  cellSizeMeters = 250,
  closedLoop = true,
  maximumExamples = 20
} = {}) {
  if (!Array.isArray(points) || points.length < 3) {
    throw new TypeError('Route self-intersection audit requires at least three points.');
  }
  if (!Number.isFinite(cellSizeMeters) || cellSizeMeters <= 0 ||
      !Number.isInteger(maximumExamples) || maximumExamples < 0) {
    throw new RangeError('Route intersection audit settings are invalid.');
  }
  for (const point of points) {
    if (!point || !Number.isFinite(point.x) || !Number.isFinite(point.z)) {
      throw new TypeError('Route intersection audit points must have finite XZ coordinates.');
    }
  }
  const segmentCount = points.length - 1;
  const buckets = new Map();
  const examples = [];
  const uniqueCrossings = new Set();
  const uniqueTouches = new Set();
  let overlapPairCount = 0;
  let overlapLengthMeters = 0;
  let clearanceViolationCount = 0;
  let minimumObservedSeparationMeters = Infinity;
  for (let index = 0; index < segmentCount; index++) {
    const a = points[index], b = points[index + 1];
    const minCellX = Math.floor((Math.min(a.x, b.x) - minimumSeparationMeters) / cellSizeMeters);
    const maxCellX = Math.floor((Math.max(a.x, b.x) + minimumSeparationMeters) / cellSizeMeters);
    const minCellZ = Math.floor((Math.min(a.z, b.z) - minimumSeparationMeters) / cellSizeMeters);
    const maxCellZ = Math.floor((Math.max(a.z, b.z) + minimumSeparationMeters) / cellSizeMeters);
    const candidates = new Set();
    for (let cellX = minCellX; cellX <= maxCellX; cellX++) {
      for (let cellZ = minCellZ; cellZ <= maxCellZ; cellZ++) {
        const bucket = buckets.get(cellX + ':' + cellZ);
        if (bucket) for (const other of bucket) candidates.add(other);
      }
    }
    for (const other of candidates) {
      if (Math.abs(index - other) <= 1 ||
          (closedLoop && index === segmentCount - 1 && other === 0)) continue;
      const c = points[other], d = points[other + 1];
      const intersection = classifySegmentIntersection(c, d, a, b);
      if (!intersection) continue;
      if (intersection.type === 'crossing') uniqueCrossings.add(locationKey(intersection.position));
      else if (intersection.type === 'touch') uniqueTouches.add(locationKey(intersection.position));
      else {
        overlapPairCount++;
        overlapLengthMeters += intersection.overlapLengthMeters;
      }
      if (examples.length < maximumExamples) {
        examples.push(Object.freeze({
          type: intersection.type,
          firstSegmentIndex: other,
          secondSegmentIndex: index,
          firstStationMeters: Number.isFinite(points[other].station) ? points[other].station : null,
          secondStationMeters: Number.isFinite(points[index].station) ? points[index].station : null,
          position: intersection.position,
          overlapLengthMeters: intersection.overlapLengthMeters
        }));
      }
    }
    for (let cellX = minCellX; cellX <= maxCellX; cellX++) {
      for (let cellZ = minCellZ; cellZ <= maxCellZ; cellZ++) {
        const key = cellX + ':' + cellZ;
        let bucket = buckets.get(key);
        if (!bucket) buckets.set(key, bucket = []);
        bucket.push(index);
      }
    }
  }
  const crossingCount = uniqueCrossings.size;
  const touchCount = uniqueTouches.size;
  const conflictCount = crossingCount + touchCount + overlapPairCount;
  return Object.freeze({
    crossingCount,
    touchCount,
    overlapPairCount,
    overlapLengthMeters,
    conflictCount,
    examples: Object.freeze(examples),
    cellSizeMeters,
    closedLoop
  });
}

function cumulativeStations(points) {
  const stations = new Float64Array(points.length);
  for (let index = 1; index < points.length; index++) {
    const supplied = points[index].station;
    stations[index] = Number.isFinite(supplied)
      ? supplied
      : stations[index - 1] + Math.hypot(
          points[index].x - points[index - 1].x,
          points[index].z - points[index - 1].z
        );
  }
  return stations;
}

/**
 * Measures geometric conflicts between two distinct open route polylines.
 * Endpoint exclusion distances allow a connector to meet its own source and
 * destination core corridors inside the engineered join envelope.
 */
export function measureWorldRoutePolylineIntersections(firstPoints, secondPoints, {
  cellSizeMeters = 250,
  firstIgnoreStartDistanceMeters = 0,
  firstIgnoreEndDistanceMeters = 0,
  secondIgnoreStartDistanceMeters = 0,
  secondIgnoreEndDistanceMeters = 0,
  minimumSeparationMeters = 0,
  maximumExamples = 20
} = {}) {
  for (const [points, label] of [[firstPoints, 'First'], [secondPoints, 'Second']]) {
    if (!Array.isArray(points) || points.length < 2) {
      throw new TypeError(label + ' route polyline requires at least two points.');
    }
    for (const point of points) {
      if (!point || !Number.isFinite(point.x) || !Number.isFinite(point.z)) {
        throw new TypeError(label + ' route polyline points must have finite XZ coordinates.');
      }
    }
  }
  for (const [value, label] of [
    [cellSizeMeters, 'Cell size'],
    [firstIgnoreStartDistanceMeters, 'First start exclusion'],
    [firstIgnoreEndDistanceMeters, 'First end exclusion'],
    [secondIgnoreStartDistanceMeters, 'Second start exclusion'],
    [secondIgnoreEndDistanceMeters, 'Second end exclusion'],
    [minimumSeparationMeters, 'Minimum separation']
  ]) {
    if (!Number.isFinite(value) || (label === 'Cell size' ? value <= 0 : value < 0)) {
      throw new RangeError('Route pair intersection ' + label + ' is invalid.');
    }
  }
  if (!Number.isInteger(maximumExamples) || maximumExamples < 0) {
    throw new RangeError('Route pair intersection example limit is invalid.');
  }

  const firstStations = cumulativeStations(firstPoints);
  const secondStations = cumulativeStations(secondPoints);
  const firstLength = firstStations[firstStations.length - 1];
  const secondLength = secondStations[secondStations.length - 1];
  const buckets = new Map();
  for (let index = 0; index < secondPoints.length - 1; index++) {
    const stationStart = secondStations[index];
    const stationEnd = secondStations[index + 1];
    const a = secondPoints[index], b = secondPoints[index + 1];
    const minCellX = Math.floor((Math.min(a.x, b.x) - minimumSeparationMeters) / cellSizeMeters);
    const maxCellX = Math.floor((Math.max(a.x, b.x) + minimumSeparationMeters) / cellSizeMeters);
    const minCellZ = Math.floor((Math.min(a.z, b.z) - minimumSeparationMeters) / cellSizeMeters);
    const maxCellZ = Math.floor((Math.max(a.z, b.z) + minimumSeparationMeters) / cellSizeMeters);
    for (let cellX = minCellX; cellX <= maxCellX; cellX++) {
      for (let cellZ = minCellZ; cellZ <= maxCellZ; cellZ++) {
        const key = cellX + ':' + cellZ;
        let bucket = buckets.get(key);
        if (!bucket) buckets.set(key, bucket = []);
        bucket.push(index);
      }
    }
  }

  const examples = [];
  const uniqueCrossings = new Set();
  const uniqueTouches = new Set();
  let overlapPairCount = 0;
  let overlapLengthMeters = 0;
  for (let index = 0; index < firstPoints.length - 1; index++) {
    const stationStart = firstStations[index];
    const stationEnd = firstStations[index + 1];
    const a = firstPoints[index], b = firstPoints[index + 1];
    const minCellX = Math.floor(Math.min(a.x, b.x) / cellSizeMeters);
    const maxCellX = Math.floor(Math.max(a.x, b.x) / cellSizeMeters);
    const minCellZ = Math.floor(Math.min(a.z, b.z) / cellSizeMeters);
    const maxCellZ = Math.floor(Math.max(a.z, b.z) / cellSizeMeters);
    const candidates = new Set();
    for (let cellX = minCellX; cellX <= maxCellX; cellX++) {
      for (let cellZ = minCellZ; cellZ <= maxCellZ; cellZ++) {
        const bucket = buckets.get(cellX + ':' + cellZ);
        if (bucket) for (const other of bucket) candidates.add(other);
      }
    }
    for (const other of candidates) {
      const c = secondPoints[other], d = secondPoints[other + 1];
      const intersection = classifySegmentIntersection(a, b, c, d);
      const firstNearStart = firstIgnoreStartDistanceMeters > 0 &&
        firstStations[index + 1] <= firstIgnoreStartDistanceMeters;
      const firstNearEnd = firstIgnoreEndDistanceMeters > 0 &&
        firstStations[index] >= firstLength - firstIgnoreEndDistanceMeters;
      const secondNearStart = secondIgnoreStartDistanceMeters > 0 &&
        secondStations[other + 1] <= secondIgnoreStartDistanceMeters;
      const secondNearEnd = secondIgnoreEndDistanceMeters > 0 &&
        secondStations[other] >= secondLength - secondIgnoreEndDistanceMeters;
      const isPermittedEndpointJoin =
        (firstNearStart && secondNearEnd) || (firstNearEnd && secondNearStart);
      if (isPermittedEndpointJoin) continue;
      if (intersection) {
        minimumObservedSeparationMeters = 0;
        if (intersection.type === 'crossing') uniqueCrossings.add(locationKey(intersection.position));
        else if (intersection.type === 'touch') uniqueTouches.add(locationKey(intersection.position));
        else {
          overlapPairCount++;
          overlapLengthMeters += intersection.overlapLengthMeters;
        }
        if (examples.length < maximumExamples) {
          examples.push(Object.freeze({
            type: intersection.type,
            firstSegmentIndex: index,
            secondSegmentIndex: other,
            firstStationMeters: firstStations[index],
            secondStationMeters: secondStations[other],
            position: intersection.position,
            overlapLengthMeters: intersection.overlapLengthMeters,
            separationMeters: 0
          }));
        }
        continue;
      }
      if (minimumSeparationMeters > 0) {
        const separationMeters = Math.sqrt(segmentDistanceSquared(a, b, c, d));
        minimumObservedSeparationMeters = Math.min(minimumObservedSeparationMeters, separationMeters);
        if (separationMeters < minimumSeparationMeters) {
          clearanceViolationCount++;
          if (examples.length < maximumExamples) {
            examples.push(Object.freeze({
              type: 'clearance',
              firstSegmentIndex: index,
              secondSegmentIndex: other,
              firstStationMeters: firstStations[index],
              secondStationMeters: secondStations[other],
              position: Object.freeze({
                x: (a.x + b.x + c.x + d.x) * 0.25,
                z: (a.z + b.z + c.z + d.z) * 0.25
              }),
              separationMeters
            }));
          }
        }
      }
    }
  }
  const crossingCount = uniqueCrossings.size;
  const touchCount = uniqueTouches.size;
  return Object.freeze({
    crossingCount,
    touchCount,
    overlapPairCount,
    overlapLengthMeters,
    clearanceViolationCount,
    minimumObservedSeparationMeters: Number.isFinite(minimumObservedSeparationMeters)
      ? minimumObservedSeparationMeters
      : null,
    conflictCount: crossingCount + touchCount + overlapPairCount + clearanceViolationCount,
    examples: Object.freeze(examples),
    cellSizeMeters
  });
}
