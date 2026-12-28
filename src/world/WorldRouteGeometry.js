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

function evaluateBezier(controlPoints, t) {
  const work = controlPoints.map(point => ({ x: point.x, z: point.z }));
  for (let level = work.length - 1; level > 0; level--) {
    for (let index = 0; index < level; index++) {
      work[index].x += (work[index + 1].x - work[index].x) * t;
      work[index].z += (work[index + 1].z - work[index].z) * t;
    }
  }
  return work[0];
}

function derivativeControls(controlPoints, scale) {
  return controlPoints.slice(1).map((point, index) => ({
    x: (point.x - controlPoints[index].x) * scale,
    z: (point.z - controlPoints[index].z) * scale
  }));
}

function measureBezierCurvature(controlPoints) {
  const first = derivativeControls(controlPoints, 5);
  const second = derivativeControls(first, 4);
  let maximum = 0;
  for (let index = 0; index <= 128; index++) {
    const t = index / 128;
    const velocity = evaluateBezier(first, t);
    const acceleration = evaluateBezier(second, t);
    const speedSquared = velocity.x * velocity.x + velocity.z * velocity.z;
    if (speedSquared < 1e-12) return Infinity;
    const curvature = Math.abs(
      velocity.x * acceleration.z - velocity.z * acceleration.x
    ) / Math.pow(speedSquared, 1.5);
    maximum = Math.max(maximum, curvature);
  }
  return maximum;
}

function createCornerCurve(point, incoming, outgoing, angle, maximumCurvaturePerMeter) {
  const minimumRadius = 1 / maximumCurvaturePerMeter;
  let designRadius = minimumRadius * 1.65;
  let controls = null;
  let maximumCurvature = Infinity;
  let tangentOffset = 0;

  for (let attempt = 0; attempt < 8; attempt++) {
    tangentOffset = designRadius * Math.tan(Math.abs(angle) * 0.5);
    const handle = tangentOffset * 0.35;
    const start = {
      x: point.x - incoming.x * tangentOffset,
      z: point.z - incoming.z * tangentOffset
    };
    const end = {
      x: point.x + outgoing.x * tangentOffset,
      z: point.z + outgoing.z * tangentOffset
    };
    controls = [
      start,
      { x: start.x + incoming.x * handle, z: start.z + incoming.z * handle },
      { x: start.x + incoming.x * handle * 2, z: start.z + incoming.z * handle * 2 },
      { x: end.x - outgoing.x * handle * 2, z: end.z - outgoing.z * handle * 2 },
      { x: end.x - outgoing.x * handle, z: end.z - outgoing.z * handle },
      end
    ];
    maximumCurvature = measureBezierCurvature(controls);
    if (maximumCurvature <= maximumCurvaturePerMeter * 0.985) {
      return { controls, start, end, tangentOffset, maximumCurvature };
    }
    designRadius *= Math.max(1.05, maximumCurvature / maximumCurvaturePerMeter * 1.04);
  }

  throw new WorldRouteGeometryError(
    'CURVATURE_FIT_FAILED',
    'A smooth corner could not be fitted inside the configured horizontal-curvature envelope.',
    { angleRadians: angle, maximumCurvaturePerMeter: maximumCurvature, limitPerMeter: maximumCurvaturePerMeter }
  );
}

/**
 * Replaces grid-path corners with deterministic quintic Bezier transitions.
 * The curve has zero endpoint curvature, so it joins straight runout sections
 * without a curvature step. Terrain and route-conflict validation remain the
 * caller's responsibility.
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

  const segmentLengths = [];
  for (let index = 1; index < points.length; index++) {
    const length = distance2D(points[index - 1], points[index]);
    if (length <= 1e-6) {
      throw new WorldRouteGeometryError(
        'DEGENERATE_PATH_SEGMENT',
        'Curvature fitting cannot process duplicate or zero-length path segments.',
        { segmentIndex: index - 1, lengthMeters: length }
      );
    }
    segmentLengths.push(length);
  }

  const corners = new Array(points.length).fill(null);
  let maximumCurvature = 0;
  let maximumTurnAngleRadians = 0;
  let smoothedCornerCount = 0;

  for (let index = 1; index < points.length - 1; index++) {
    const previous = points[index - 1];
    const point = points[index];
    const next = points[index + 1];
    const incomingLength = segmentLengths[index - 1];
    const outgoingLength = segmentLengths[index];
    const incoming = {
      x: (point.x - previous.x) / incomingLength,
      z: (point.z - previous.z) / incomingLength
    };
    const outgoing = {
      x: (next.x - point.x) / outgoingLength,
      z: (next.z - point.z) / outgoingLength
    };
    const cross = incoming.x * outgoing.z - incoming.z * outgoing.x;
    const dot = Math.max(-1, Math.min(1, incoming.x * outgoing.x + incoming.z * outgoing.z));
    const angle = Math.atan2(cross, dot);
    const absoluteAngle = Math.abs(angle);
    if (absoluteAngle < 1e-4) continue;
    if (absoluteAngle > Math.PI * 2 / 3 + 1e-5) {
      throw new WorldRouteGeometryError(
        'TURN_EXCEEDS_CURVATURE_FIT_RANGE',
        'A route contains a turn sharper than the supported 120-degree transition envelope.',
        { cornerIndex: index, angleRadians: angle, angleDegrees: absoluteAngle * 180 / Math.PI }
      );
    }

    const curve = createCornerCurve(point, incoming, outgoing, angle, maximumCurvaturePerMeter);
    corners[index] = curve;
    maximumCurvature = Math.max(maximumCurvature, curve.maximumCurvature);
    maximumTurnAngleRadians = Math.max(maximumTurnAngleRadians, absoluteAngle);
    smoothedCornerCount++;
  }

  for (let index = 0; index < segmentLengths.length; index++) {
    const startTrim = corners[index]?.tangentOffset || 0;
    const endTrim = corners[index + 1]?.tangentOffset || 0;
    const requiredRunout = Math.max(sampleSpacingMeters * 2, 1);
    if (startTrim + endTrim + requiredRunout >= segmentLengths[index]) {
      throw new WorldRouteGeometryError(
        'INSUFFICIENT_CURVE_RUNOUT',
        'Adjacent route corners do not leave enough straight runout for curvature-bounded transitions.',
        {
          segmentIndex: index,
          segmentLengthMeters: segmentLengths[index],
          startTrimMeters: startTrim,
          endTrimMeters: endTrim,
          requiredStraightRunoutMeters: requiredRunout
        }
      );
    }
  }

  const fitted = [Object.freeze({ x: points[0].x, z: points[0].z })];
  let generatedCurveSamples = 0;
  for (let index = 1; index < points.length - 1; index++) {
    const curve = corners[index];
    if (!curve) {
      fitted.push(Object.freeze({ x: points[index].x, z: points[index].z }));
      continue;
    }
    const controlLength = curve.controls.slice(1).reduce(
      (sum, point, controlIndex) => sum + distance2D(curve.controls[controlIndex], point), 0
    );
    const sampleCount = Math.max(8, Math.ceil(controlLength / sampleSpacingMeters));
    if (sampleCount > 8192) {
      throw new WorldRouteGeometryError(
        'CURVE_SAMPLE_BUDGET_EXCEEDED',
        'A curvature transition requires more samples than the configured geometry budget.',
        { cornerIndex: index, sampleCount, maximumSamples: 8192 }
      );
    }
    fitted.push(Object.freeze({ x: curve.start.x, z: curve.start.z }));
    for (let sample = 1; sample <= sampleCount; sample++) {
      const point = evaluateBezier(curve.controls, sample / sampleCount);
      fitted.push(Object.freeze({ x: point.x, z: point.z }));
    }
    generatedCurveSamples += sampleCount;
  }
  const last = points[points.length - 1];
  fitted.push(Object.freeze({ x: last.x, z: last.z }));

  return Object.freeze({
    points: Object.freeze(fitted),
    maximumCurvaturePerMeter: maximumCurvature,
    maximumTurnAngleRadians,
    smoothedCornerCount,
    generatedCurveSamples,
    minimumStraightRunoutMeters: Math.max(sampleSpacingMeters * 2, 1)
  });
}
