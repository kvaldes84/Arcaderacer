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
    result.push({ x: a.x + (b.x - a.x) * t, z: a.z + (b.z - a.z) * t });
  }
  return result;
}

function measurePolylineCurvature(points) {
  let maximum = 0;
  let maximumTurnAngleRadians = 0;
  for (let index = 1; index < points.length - 1; index++) {
    const a = points[index - 1], b = points[index], c = points[index + 1];
    const abx = b.x - a.x, abz = b.z - a.z;
    const bcx = c.x - b.x, bcz = c.z - b.z;
    const ac = distance2D(a, c);
    const ab = Math.hypot(abx, abz);
    const bc = Math.hypot(bcx, bcz);
    if (ab < 1e-8 || bc < 1e-8 || ac < 1e-8) {
      return { maximum: Infinity, maximumTurnAngleRadians: Math.PI };
    }
    const cross = abx * bcz - abz * bcx;
    const dot = abx * bcx + abz * bcz;
    const angle = Math.atan2(cross, dot);
    maximumTurnAngleRadians = Math.max(maximumTurnAngleRadians, Math.abs(angle));
    maximum = Math.max(maximum, Math.abs(2 * cross) / Math.max(1e-12, ab * bc * ac));
  }
  return { maximum, maximumTurnAngleRadians };
}

/**
 * Returns the tangent setback required by the same curvature-ramped transition
 * used by the geometry fitter. This lets A* reject consecutive bends that
 * cannot physically fit on their shared grid segment before path reconstruction.
 */
export function calculateClothoidTangentSetback(turnRadians, maximumCurvaturePerMeter, sampleSpacingMeters = 25) {
  if (!Number.isFinite(turnRadians) ||
      !Number.isFinite(maximumCurvaturePerMeter) || maximumCurvaturePerMeter <= 0 ||
      !Number.isFinite(sampleSpacingMeters) || sampleSpacingMeters <= 0) {
    throw new RangeError('Clothoid setback requires finite turn, curvature and sample-spacing values.');
  }
  const turn = Math.abs(turnRadians);
  if (turn < 1e-4) return 0;
  if (turn >= Math.PI - 0.05) return Infinity;
  const curvatureLimit = maximumCurvaturePerMeter * 0.985;
  return makeClothoidTransition(turn, curvatureLimit, sampleSpacingMeters).tangentSetback;
}

function makeClothoidTransition(turnRadians, maximumCurvature, sampleSpacingMeters) {
  const rampLength = Math.max(50, sampleSpacingMeters * 2);
  const curvatureRate = maximumCurvature / rampLength;
  let peakCurvature = maximumCurvature;
  let actualRampLength = rampLength;
  let circularLength = (turnRadians - peakCurvature * actualRampLength) / peakCurvature;

  if (circularLength < 0) {
    peakCurvature = Math.sqrt(turnRadians * curvatureRate);
    actualRampLength = peakCurvature / curvatureRate;
    circularLength = 0;
  }

  const rampAngle = 0.5 * peakCurvature * actualRampLength;
  const totalLength = actualRampLength * 2 + circularLength;
  const step = Math.min(5, Math.max(1, sampleSpacingMeters * 0.25));
  const samples = [{ x: 0, z: 0 }];
  let x = 0, z = 0;

  const headingAt = station => {
    if (station <= actualRampLength) {
      return 0.5 * curvatureRate * station * station;
    }
    if (station <= actualRampLength + circularLength) {
      return rampAngle + peakCurvature * (station - actualRampLength);
    }
    const down = station - actualRampLength - circularLength;
    return rampAngle + peakCurvature * circularLength +
      peakCurvature * down - 0.5 * curvatureRate * down * down;
  };

  const sampleCount = Math.max(2, Math.ceil(totalLength / step));
  for (let index = 1; index <= sampleCount; index++) {
    const start = totalLength * (index - 1) / sampleCount;
    const end = totalLength * index / sampleCount;
    const ds = end - start;
    const heading = headingAt((start + end) * 0.5);
    x += Math.cos(heading) * ds;
    z += Math.sin(heading) * ds;
    samples.push({ x, z });
  }

  const displacement = Math.hypot(x, z);
  const tangentSetback = displacement / (2 * Math.cos(turnRadians * 0.5));
  return Object.freeze({
    samples: Object.freeze(samples),
    tangentSetback,
    lengthMeters: totalLength,
    peakCurvaturePerMeter: peakCurvature,
    curvatureRatePerMeterSquared: curvatureRate
  });
}

/**
 * Fits explicit curvature-ramped transitions to route corners. Each transition
 * uses an Euler-spiral (clothoid) ramp, an optional constant-curvature arc, and
 * a mirrored ramp-out. Endpoints and portal tangents remain on their source
 * straight sections. Infeasible adjacent transitions are rejected.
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

  const source = points.map(point => ({ x: point.x, z: point.z }));
  const segmentLengths = [];
  const directions = [];
  for (let index = 1; index < source.length; index++) {
    const dx = source[index].x - source[index - 1].x;
    const dz = source[index].z - source[index - 1].z;
    const length = Math.hypot(dx, dz);
    if (length <= 1e-6) {
      throw new WorldRouteGeometryError('DEGENERATE_PATH_SEGMENT',
        'Curvature fitting cannot process duplicate or zero-length path segments.',
        { segmentIndex: index - 1 });
    }
    segmentLengths.push(length);
    directions.push({ x: dx / length, z: dz / length });
  }

  const curvatureLimit = maximumCurvaturePerMeter * 0.985;
  const transitions = new Array(source.length).fill(null);
  let cornerCount = 0;
  let generatedCurveSamples = 0;

  for (let index = 1; index < source.length - 1; index++) {
    const incoming = directions[index - 1];
    const outgoing = directions[index];
    const cross = incoming.x * outgoing.z - incoming.z * outgoing.x;
    const dot = Math.max(-1, Math.min(1, incoming.x * outgoing.x + incoming.z * outgoing.z));
    const signedTurn = Math.atan2(cross, dot);
    const turn = Math.abs(signedTurn);
    if (turn < 1e-4) continue;
    if (turn >= Math.PI - 0.05) {
      throw new WorldRouteGeometryError('REVERSAL_TURN_UNFITTABLE',
        'A near-reversal cannot be represented as a drivable road transition.',
        { cornerIndex: index, turnRadians: signedTurn });
    }

    const transition = makeClothoidTransition(turn, curvatureLimit, sampleSpacingMeters);
    transitions[index] = { ...transition, signedTurn, incoming, outgoing, cornerIndex: index };
    cornerCount++;
    generatedCurveSamples += transition.samples.length;
  }

  let minimumStraightRunoutMeters = Infinity;
  for (let segmentIndex = 0; segmentIndex < segmentLengths.length; segmentIndex++) {
    const startSetback = transitions[segmentIndex]?.tangentSetback || 0;
    const endSetback = transitions[segmentIndex + 1]?.tangentSetback || 0;
    const available = segmentLengths[segmentIndex] - startSetback - endSetback;
    minimumStraightRunoutMeters = Math.min(minimumStraightRunoutMeters, available);
    if (available < -1e-6) {
      throw new WorldRouteGeometryError('CURVE_TRANSITIONS_OVERLAP',
        'Adjacent curvature-bounded transitions do not have enough straight runout to fit.',
        {
          segmentIndex,
          segmentLengthMeters: segmentLengths[segmentIndex],
          startTransitionSetbackMeters: startSetback,
          endTransitionSetbackMeters: endSetback,
          requiredRunoutMeters: startSetback + endSetback,
          startTransitionCornerIndex: transitions[segmentIndex]?.cornerIndex ?? null,
          startTransitionTurnRadians: transitions[segmentIndex]?.signedTurn ?? null,
          endTransitionCornerIndex: transitions[segmentIndex + 1]?.cornerIndex ?? null,
          endTransitionTurnRadians: transitions[segmentIndex + 1]?.signedTurn ?? null
        });
    }
  }

  const fitted = [source[0]];
  for (let index = 1; index < source.length - 1; index++) {
    const transition = transitions[index];
    if (!transition) continue;
    const vertex = source[index];
    const start = {
      x: vertex.x - transition.incoming.x * transition.tangentSetback,
      z: vertex.z - transition.incoming.z * transition.tangentSetback
    };
    const end = {
      x: vertex.x + transition.outgoing.x * transition.tangentSetback,
      z: vertex.z + transition.outgoing.z * transition.tangentSetback
    };
    const normal = {
      x: -transition.incoming.z * Math.sign(transition.signedTurn),
      z: transition.incoming.x * Math.sign(transition.signedTurn)
    };

    const previous = fitted[fitted.length - 1];
    if (distance2D(previous, start) > 1e-6) fitted.push(start);
    const curve = transition.samples;
    for (let sampleIndex = 1; sampleIndex < curve.length - 1; sampleIndex++) {
      const local = curve[sampleIndex];
      fitted.push({
        x: start.x + transition.incoming.x * local.x + normal.x * local.z,
        z: start.z + transition.incoming.z * local.x + normal.z * local.z
      });
    }
    fitted.push(end);
  }
  const finalPoint = source[source.length - 1];
  if (distance2D(fitted[fitted.length - 1], finalPoint) > 1e-6) fitted.push(finalPoint);

  const selected = resampleByDistance(fitted, sampleSpacingMeters);
  const metrics = measurePolylineCurvature(selected);
  if (metrics.maximum > maximumCurvaturePerMeter * 1.015) {
    throw new WorldRouteGeometryError('CURVATURE_FIT_FAILED',
      'The sampled clothoid transitions exceed the configured horizontal-curvature envelope.',
      {
        maximumCurvaturePerMeter: metrics.maximum,
        limitPerMeter: maximumCurvaturePerMeter,
        maximumTurnAngleRadians: metrics.maximumTurnAngleRadians,
        cornerCount,
        generatedCurveSamples
      });
  }

  return Object.freeze({
    points: Object.freeze(selected.map(point => Object.freeze(point))),
    maximumCurvaturePerMeter: metrics.maximum,
    maximumTurnAngleRadians: metrics.maximumTurnAngleRadians,
    smoothedCornerCount: cornerCount,
    generatedCurveSamples,
    smoothingIterations: 0,
    minimumStraightRunoutMeters: Number.isFinite(minimumStraightRunoutMeters)
      ? minimumStraightRunoutMeters : 0,
    maximumCurvatureRatePerMeterSquared: curvatureLimit / Math.max(50, sampleSpacingMeters * 2)
  });
}
