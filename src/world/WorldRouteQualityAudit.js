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

function sharedEndpoint(a, b, c, d) {
  for (const point of [a, b]) {
    if (withinSegmentBounds(c, d, point) &&
        Math.hypot(point.x - c.x, point.z - c.z) <= EPSILON ||
        withinSegmentBounds(c, d, point) &&
        Math.hypot(point.x - d.x, point.z - d.z) <= EPSILON) {
      return Object.freeze({ x: point.x, z: point.z });
    }
  }
  for (const point of [c, d]) {
    if (withinSegmentBounds(a, b, point) &&
        Math.hypot(point.x - a.x, point.z - a.z) <= EPSILON ||
        withinSegmentBounds(a, b, point) &&
        Math.hypot(point.x - b.x, point.z - b.z) <= EPSILON) {
      return Object.freeze({ x: point.x, z: point.z });
    }
  }
  return null;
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
  for (let index = 0; index < segmentCount; index++) {
    const a = points[index], b = points[index + 1];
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
