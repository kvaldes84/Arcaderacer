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

function segmentsIntersect(a, b, c, d) {
  const o1 = orientation(a, b, c);
  const o2 = orientation(a, b, d);
  const o3 = orientation(c, d, a);
  const o4 = orientation(c, d, b);
  if (Math.abs(o1) <= EPSILON && withinSegmentBounds(a, b, c)) return true;
  if (Math.abs(o2) <= EPSILON && withinSegmentBounds(a, b, d)) return true;
  if (Math.abs(o3) <= EPSILON && withinSegmentBounds(c, d, a)) return true;
  if (Math.abs(o4) <= EPSILON && withinSegmentBounds(c, d, b)) return true;
  return (o1 > EPSILON && o2 < -EPSILON || o1 < -EPSILON && o2 > EPSILON) &&
    (o3 > EPSILON && o4 < -EPSILON || o3 < -EPSILON && o4 > EPSILON);
}

function intersectionPoint(a, b, c, d) {
  const rx = b.x - a.x, rz = b.z - a.z;
  const sx = d.x - c.x, sz = d.z - c.z;
  const denominator = rx * sz - rz * sx;
  if (Math.abs(denominator) <= EPSILON) {
    for (const point of [a, b, c, d]) {
      if (withinSegmentBounds(a, b, point) && withinSegmentBounds(c, d, point)) {
        return Object.freeze({ x: point.x, z: point.z });
      }
    }
    return null;
  }
  const t = ((c.x - a.x) * sz - (c.z - a.z) * sx) / denominator;
  return Object.freeze({ x: a.x + t * rx, z: a.z + t * rz });
}

/**
 * Finds non-adjacent XZ segment crossings in a sampled route.
 * Closed-loop endpoint adjacency is excluded. This is a geometric audit,
 * not a bridge detector: grade-separated crossings still require explicit
 * bridge/overpass structures and are not accepted by the current planner.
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
  let crossingCount = 0;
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
      if (!segmentsIntersect(c, d, a, b)) continue;
      crossingCount++;
      if (examples.length < maximumExamples) {
        examples.push(Object.freeze({
          firstSegmentIndex: other,
          secondSegmentIndex: index,
          firstStationMeters: Number.isFinite(points[other].station) ? points[other].station : null,
          secondStationMeters: Number.isFinite(points[index].station) ? points[index].station : null,
          position: intersectionPoint(c, d, a, b)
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
  return Object.freeze({
    crossingCount,
    examples: Object.freeze(examples),
    cellSizeMeters,
    closedLoop
  });
}
