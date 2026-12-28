export class WorldRouteGeometryError extends RangeError {
  constructor(code, message, details = {}) {
    super(message);
    this.name = 'WorldRouteGeometryError';
    this.code = code;
    this.details = Object.freeze({ ...details });
  }
}

function distance2D(a, b) {
  return Math.hypot(b.x - a.x, b.z - a.z);
}

function chaikin(points, cutFraction = 0.4) {
  const result = [points[0]];
  for (let index = 1; index < points.length; index++) {
    const a = points[index - 1];
    const b = points[index];
    result.push(
      { x: a.x * (1 - cutFraction) + b.x * cutFraction, z: a.z * (1 - cutFraction) + b.z * cutFraction },
      { x: a.x * cutFraction + b.x * (1 - cutFraction), z: a.z * cutFraction + b.z * (1 - cutFraction) }
    );
  }
  result.push(points[points.length - 1]);
  return result;
}

function resampleByDistance(points, spacing) {
  const cumulative = new Float64Array(points.length);
  for (let index = 1; index < points.length; index++) {
    cumulative[index] = cumulative[index - 1] + distance2D(points[index - 1], points[index]);
  }
  const length = cumulative[cumulative.length - 1];
  const count = Math.max(2, Math.ceil(length / spacing) + 1);
  const result = [];
  let segment = 1;
  for (let index = 0; index < count; index++) {
    const station = length * index / (count - 1);
    while (segment < cumulative.length - 1 && cumulative[segment] < station) segment++;
    const span = Math.max(1e-9, cumulative[segment] - cumulative[segment - 1]);
    const t = Math.max(0, Math.min(1, (station - cumulative[segment - 1]) / span));
    const a = points[segment - 1];
    const b = points[segment];
    result.push({
      x: a.x + (b.x - a.x) * t,
      z: a.z + (b.z - a.z) * t
    });
  }
  return result;
}

function measurePolylineCurvature(points) {
  let maximum = 0;
  let maximumTurnAngleRadians = 0;
  for (let index = 1; index < points.length - 1; index++) {
    const a = points[index - 1];
    const b = points[index];
    const c = points[index + 1];
    const abx = b.x - a.x;
    const abz = b.z - a.z;
    const bcx = c.x - b.x;
    const bcz = c.z - b.z;
    const ac = distance2D(a, c);
    const ab = Math.hypot(abx, abz);
    const bc = Math.hypot(bcx, bcz);
    if (ab < 1e-8 || bc < 1e-8 || ac < 1e-8) return { maximum: Infinity, maximumTurnAngleRadians: Math.PI };
    const cross = abx * bcz - abz * bcx;
    const dot = abx * bcx + abz * bcz;
    const angle = Math.atan2(cross, dot);
    maximumTurnAngleRadians = Math.max(maximumTurnAngleRadians, Math.abs(angle));
    maximum = Math.max(maximum, Math.abs(2 * cross) / Math.max(1e-12, ab * bc * ac));
  }
  return { maximum, maximumTurnAngleRadians };
}

/**
 * Deterministically smooths a grid-derived route with repeated Chaikin
 * corner-cutting, then arc-length resamples it. Endpoints and endpoint
 * headings are preserved. Every emitted sample is subsequently rechecked
 * against terrain and route-conflict constraints by the route planner.
 */
export function fitCurvatureBoundedPolyline(points, {
  maximumCurvaturePerMeter,
  sampleSpacingMeters = 25
} = {}) {
  if (!Array.isArray(points) || points.length < 2 ||
      points.some(point => !point || !Number.isFinite(point.x) || !Number.isFinite(point.z))) {
    throw new TypeError('Curvature fitting requires at least two finite x/z points.');
  }
  if (!Number.isFinite(maximumCurvaturePerMeter) || maximumCurvaturePerMeter <= 0 ||
      !Number.isFinite(sampleSpacingMeters) || sampleSpacingMeters <= 0) {
    throw new RangeError('Curvature fitting requires positive finite curvature and sample-spacing limits.');
  }
  for (let index = 1; index < points.length; index++) {
    if (distance2D(points[index - 1], points[index]) <= 1e-6) {
      throw new WorldRouteGeometryError(
        'DEGENERATE_PATH_SEGMENT',
        'Curvature fitting cannot process duplicate or zero-length path segments.',
        { segmentIndex: index - 1 }
      );
    }
  }

  const source = points.map(point => ({ x: point.x, z: point.z }));
  let candidate = source;
  let selected = null;
  let selectedMetrics = null;
  let smoothingIterations = 0;
  let generatedCurveSamples = 0;

  for (let iteration = 0; iteration <= 8; iteration++) {
    const sampled = resampleByDistance(candidate, sampleSpacingMeters);
    const metrics = measurePolylineCurvature(sampled);
    if (metrics.maximum <= maximumCurvaturePerMeter * 0.985) {
      selected = sampled;
      selectedMetrics = metrics;
      smoothingIterations = iteration;
      generatedCurveSamples = sampled.length;
      break;
    }
    if (iteration === 8 || candidate.length * 2 > 32768) break;
    candidate = chaikin(candidate);
  }

  if (!selected) {
    const sampled = resampleByDistance(candidate, sampleSpacingMeters);
    const metrics = measurePolylineCurvature(sampled);
    throw new WorldRouteGeometryError(
      'CURVATURE_FIT_FAILED',
      'Deterministic route smoothing could not meet the configured horizontal-curvature envelope.',
      {
        maximumCurvaturePerMeter: metrics.maximum,
        limitPerMeter: maximumCurvaturePerMeter,
        maximumTurnAngleRadians: metrics.maximumTurnAngleRadians,
        smoothingIterations: 8,
        sourcePointCount: source.length,
        smoothedPointCount: candidate.length
      }
    );
  }

  return Object.freeze({
    points: Object.freeze(selected.map(point => Object.freeze(point))),
    maximumCurvaturePerMeter: selectedMetrics.maximum,
    maximumTurnAngleRadians: selectedMetrics.maximumTurnAngleRadians,
    smoothedCornerCount: Math.max(0, source.length - 2),
    generatedCurveSamples,
    smoothingIterations,
    minimumStraightRunoutMeters: sampleSpacingMeters * 2
  });
}
