function orientation(a, b, c) {
  return (b.x - a.x) * (c.z - a.z) - (b.z - a.z) * (c.x - a.x);
}

function pointSegmentDistanceSquared(point, a, b) {
  const dx = b.x - a.x;
  const dz = b.z - a.z;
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

function segmentsIntersect(a, b, c, d) {
  const o1 = orientation(a, b, c);
  const o2 = orientation(a, b, d);
  const o3 = orientation(c, d, a);
  const o4 = orientation(c, d, b);
  const epsilon = 1e-7;
  const crossesFirst =
    o1 > epsilon && o2 < -epsilon || o1 < -epsilon && o2 > epsilon;
  const crossesSecond =
    o3 > epsilon && o4 < -epsilon || o3 < -epsilon && o4 > epsilon;
  if (crossesFirst && crossesSecond) return true;
  const onSegment = (p, q, r) =>
    q.x >= Math.min(p.x, r.x) - epsilon &&
    q.x <= Math.max(p.x, r.x) + epsilon &&
    q.z >= Math.min(p.z, r.z) - epsilon &&
    q.z <= Math.max(p.z, r.z) + epsilon;
  return Math.abs(o1) <= epsilon && onSegment(a, c, b) ||
    Math.abs(o2) <= epsilon && onSegment(a, d, b) ||
    Math.abs(o3) <= epsilon && onSegment(c, a, d) ||
    Math.abs(o4) <= epsilon && onSegment(c, b, d);
}

function segmentDistanceSquared(a, b, c, d) {
  if (segmentsIntersect(a, b, c, d)) return 0;
  return Math.min(
    pointSegmentDistanceSquared(a, c, d),
    pointSegmentDistanceSquared(b, c, d),
    pointSegmentDistanceSquared(c, a, b),
    pointSegmentDistanceSquared(d, a, b)
  );
}

function stationTable(points) {
  const stations = new Float64Array(points.length);
  for (let index = 1; index < points.length; index++) {
    stations[index] = Number.isFinite(points[index].station)
      ? points[index].station
      : stations[index - 1] + Math.hypot(
          points[index].x - points[index - 1].x,
          points[index].z - points[index - 1].z
        );
  }
  return stations;
}

/**
 * Builds a spatial index of existing road segments. New route edges can query
 * it during A* expansion, avoiding core roads before the final topology audit.
 */
export function createWorldRouteAvoidanceIndex(paths, {
  cellSizeMeters = 250,
  minimumSeparationMeters = 35
} = {}) {
  if (!Array.isArray(paths) || !Number.isFinite(cellSizeMeters) || cellSizeMeters <= 0 ||
      !Number.isFinite(minimumSeparationMeters) || minimumSeparationMeters < 0) {
    throw new TypeError('Route avoidance index inputs are invalid.');
  }
  const buckets = new Map();
  const segments = [];
  for (const path of paths) {
    if (!path || !Array.isArray(path.points) || path.points.length < 2) {
      throw new TypeError('Route avoidance paths require at least two points.');
    }
    const stations = stationTable(path.points);
    const lengthMeters = stations[stations.length - 1];
    for (const join of [path.allowStartJoin, path.allowEndJoin]) {
      if (join && (!join.candidatePoint ||
          !Number.isFinite(join.candidatePoint.x) || !Number.isFinite(join.candidatePoint.z) ||
          !Number.isFinite(join.pathDistanceMeters) || join.pathDistanceMeters < 0 ||
          !Number.isFinite(join.candidateRadiusMeters) || join.candidateRadiusMeters < 0)) {
        throw new RangeError('Route avoidance endpoint join settings are invalid.');
      }
    }
    for (let index = 0; index < path.points.length - 1; index++) {
      const stationStart = stations[index];
      const stationEnd = stations[index + 1];
      const a = path.points[index];
      const b = path.points[index + 1];
      const startJoin = path.allowStartJoin;
      const endJoin = path.allowEndJoin;
      const allowedJoin = startJoin && stationStart <= startJoin.pathDistanceMeters
        ? startJoin
        : endJoin && stationEnd >= lengthMeters - endJoin.pathDistanceMeters
          ? endJoin
          : null;
      const segmentIndex = segments.length;
      segments.push(Object.freeze({
        a,
        b,
        pathId: path.id || null,
        stationStart,
        stationEnd,
        allowedCandidatePoint: allowedJoin?.candidatePoint || null,
        allowedCandidateEndpoint: allowedJoin === startJoin ? 'end' :
          allowedJoin === endJoin ? 'start' : null,
        allowedCandidateRadiusMeters: allowedJoin?.candidateRadiusMeters || 0,
        allowedCandidateRadiusSquared: allowedJoin
          ? allowedJoin.candidateRadiusMeters * allowedJoin.candidateRadiusMeters
          : 0
      }));
      const minCellX = Math.floor((Math.min(a.x, b.x) - minimumSeparationMeters) / cellSizeMeters);
      const maxCellX = Math.floor((Math.max(a.x, b.x) + minimumSeparationMeters) / cellSizeMeters);
      const minCellZ = Math.floor((Math.min(a.z, b.z) - minimumSeparationMeters) / cellSizeMeters);
      const maxCellZ = Math.floor((Math.max(a.z, b.z) + minimumSeparationMeters) / cellSizeMeters);
      for (let cellX = minCellX; cellX <= maxCellX; cellX++) {
        for (let cellZ = minCellZ; cellZ <= maxCellZ; cellZ++) {
          const key = cellX + ':' + cellZ;
          let bucket = buckets.get(key);
          if (!bucket) buckets.set(key, bucket = []);
          bucket.push(segmentIndex);
        }
      }
    }
  }

  const minimumSeparationSquared = minimumSeparationMeters * minimumSeparationMeters;
  const visited = new Uint32Array(segments.length);
  let queryStamp = 0;
  let maximumCandidateStartJoinRadiusMeters = 0;
  let maximumCandidateEndJoinRadiusMeters = 0;
  let hasCandidateStartJoin = false;
  let hasCandidateEndJoin = false;
  for (const segment of segments) {
    if (!segment.allowedCandidatePoint) continue;
    if (segment.allowedCandidateEndpoint === 'start') {
      hasCandidateStartJoin = true;
      maximumCandidateStartJoinRadiusMeters = Math.max(
        maximumCandidateStartJoinRadiusMeters,
        segment.allowedCandidateRadiusMeters
      );
    } else if (segment.allowedCandidateEndpoint === 'end') {
      hasCandidateEndJoin = true;
      maximumCandidateEndJoinRadiusMeters = Math.max(
        maximumCandidateEndJoinRadiusMeters,
        segment.allowedCandidateRadiusMeters
      );
    }
  }
  return Object.freeze({
    cellSizeMeters,
    minimumSeparationMeters,
    segmentCount: segments.length,
    // Edge-conflict results are cacheable only outside every endpoint-join
    // progress window. Inside one, the same geometric edge can be legal or
    // illegal depending on the candidate route's station.
    isProgressIndependent(candidateProgress = null) {
      if (!candidateProgress) return true;
      return (!hasCandidateStartJoin ||
          !Number.isFinite(candidateProgress.distanceFromStartMeters) ||
          candidateProgress.distanceFromStartMeters > maximumCandidateStartJoinRadiusMeters) &&
        (!hasCandidateEndJoin ||
          !Number.isFinite(candidateProgress.distanceToGoalMeters) ||
          candidateProgress.distanceToGoalMeters > maximumCandidateEndJoinRadiusMeters);
    },
    conflictsSegment(a, b, candidateProgress = null) {
      if (minimumSeparationMeters <= 0 || segments.length === 0) return false;
      queryStamp = (queryStamp + 1) >>> 0;
      if (queryStamp === 0) {
        visited.fill(0);
        queryStamp = 1;
      }
      const stamp = queryStamp;
      const minCellX = Math.floor((Math.min(a.x, b.x) - minimumSeparationMeters) / cellSizeMeters);
      const maxCellX = Math.floor((Math.max(a.x, b.x) + minimumSeparationMeters) / cellSizeMeters);
      const minCellZ = Math.floor((Math.min(a.z, b.z) - minimumSeparationMeters) / cellSizeMeters);
      const maxCellZ = Math.floor((Math.max(a.z, b.z) + minimumSeparationMeters) / cellSizeMeters);
      for (let cellX = minCellX; cellX <= maxCellX; cellX++) {
        for (let cellZ = minCellZ; cellZ <= maxCellZ; cellZ++) {
          const bucket = buckets.get(cellX + ':' + cellZ);
          if (!bucket) continue;
          for (const index of bucket) {
            if (visited[index] === stamp) continue;
            visited[index] = stamp;
            const segment = segments[index];
            if (segmentDistanceSquared(a, b, segment.a, segment.b) >= minimumSeparationSquared) continue;
            if (segment.allowedCandidatePoint &&
                pointSegmentDistanceSquared(
                  segment.allowedCandidatePoint,
                  a,
                  b
                ) <= segment.allowedCandidateRadiusSquared) {
              const candidateDistance = segment.allowedCandidateEndpoint === 'start'
                ? candidateProgress?.distanceFromStartMeters
                : candidateProgress?.distanceToGoalMeters;
              // A* evaluates coarse grid edges. Permit an edge whose entry point is
              // still inside the portal join zone; the exact polyline audit later
              // rejects any road overlap that persists beyond the join allowance.
              if (Number.isFinite(candidateDistance) &&
                  candidateDistance <= segment.allowedCandidateRadiusMeters) continue;
            }
            return true;
          }
        }
      }
      return false;
    }
  });
}
