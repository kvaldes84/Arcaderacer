import assert from 'node:assert/strict';
import { RoadFrameSampler } from '../src/world/RoadFrameSampler.js';
import { RoadFrameTable, buildRoadFrameTable } from '../src/world/RoadFrameTable.js';
import { sampleRoadFrame, setRoadFrameTable, setRoadLoopLength } from '../src/track.js';

const TAU = Math.PI * 2;
const R = 42, r = 9, p = 2, q = 3;
const lookupCount = 24000;
const lookupPositions = new Array(lookupCount + 1);
const cumulative = new Float64Array(lookupCount + 1);
function pointAtTheta(theta) {
  const ring = R + r * Math.cos(q * theta);
  return {
    x: ring * Math.cos(p * theta),
    y: r * Math.sin(q * theta),
    z: ring * Math.sin(p * theta)
  };
}
lookupPositions[0] = pointAtTheta(0);
for (let i = 1; i <= lookupCount; i++) {
  const theta = TAU * i / lookupCount;
  lookupPositions[i] = pointAtTheta(theta);
  const a = lookupPositions[i - 1], b = lookupPositions[i];
  cumulative[i] = cumulative[i - 1] + Math.hypot(b.x - a.x, b.y - a.y, b.z - a.z);
}
lookupPositions[lookupCount] = { ...lookupPositions[0] };
const loopLength = cumulative[lookupCount];

function samplePosition(station, out) {
  let distance = station;
  if (distance < 0 || distance > loopLength) distance = ((distance % loopLength) + loopLength) % loopLength;
  if (distance === loopLength) {
    const point = lookupPositions[lookupCount];
    out.x = point.x; out.y = point.y; out.z = point.z;
  } else {
    let low = 0, high = lookupCount;
    while (low + 1 < high) {
      const middle = (low + high) >>> 1;
      if (cumulative[middle] <= distance) low = middle;
      else high = middle;
    }
    const span = cumulative[low + 1] - cumulative[low];
    const blend = span > 0 ? (distance - cumulative[low]) / span : 0;
    const a = lookupPositions[low], b = lookupPositions[low + 1];
    out.x = a.x + (b.x - a.x) * blend;
    out.y = a.y + (b.y - a.y) * blend;
    out.z = a.z + (b.z - a.z) * blend;
  }
  out.bankRadians = 0.12 * Math.sin(TAU * distance / loopLength);
  return out;
}
function approx(a, b, tolerance = 1e-6) {
  assert.ok(Math.abs(a - b) <= tolerance, a + ' differs from ' + b);
}
function assertFrame(frame) {
  const T = [frame.tangentX, frame.tangentY, frame.tangentZ];
  const L = [frame.lateralX, frame.lateralY, frame.lateralZ];
  const U = [frame.upX, frame.upY, frame.upZ];
  const length = v => Math.hypot(...v);
  const dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
  approx(length(T), 1, 1e-8);
  approx(length(L), 1, 1e-8);
  approx(length(U), 1, 1e-8);
  approx(dot(T, L), 0, 1e-8);
  approx(dot(T, U), 0, 1e-8);
  approx(dot(L, U), 0, 1e-8);
  const cross = [
    T[1] * L[2] - T[2] * L[1],
    T[2] * L[0] - T[0] * L[2],
    T[0] * L[1] - T[1] * L[0]
  ];
  approx(cross[0], U[0], 1e-8);
  approx(cross[1], U[1], 1e-8);
  approx(cross[2], U[2], 1e-8);
}

const table = buildRoadFrameTable(samplePosition, {
  loopLength,
  sampleStep: 1.5,
  tangentStep: 0.75
});
assert.equal(table.frameMode, 'rotation-minimizing-parallel-transport');
assert.equal(table.loopLength, loopLength);
assert.equal(Object.isFrozen(table), true, 'published frame-table metadata is immutable');
assert.equal('stations' in table, false, 'mutable station storage is not exposed publicly');
assert.equal('positions' in table, false, 'mutable position storage is not exposed publicly');
assert.ok(table.sampleCount > 100);

const sourceArrays = {
  stations: new Float64Array([0, 1]),
  positions: new Float64Array([0, 0, 0, 0, 0, 1]),
  tangents: new Float64Array([0, 0, 1, 0, 0, 1]),
  laterals: new Float64Array([1, 0, 0, 1, 0, 0]),
  bankRadians: new Float64Array([0, 0]),
  curvatures: new Float64Array([0, 0]),
  verticalCurvatures: new Float64Array([0, 0]),
  spatialCurvatures: new Float64Array([0, 0]),
  curvatureDerivatives: new Float64Array([0, 0])
};
const defensiveTable = new RoadFrameTable({
  ...sourceArrays,
  sampleCount: 2,
  endStation: 1,
  loopLength: null,
  frameMode: 'rotation-minimizing-parallel-transport'
});
sourceArrays.positions[0] = 500;
sourceArrays.tangents[2] = 0;
const defensiveSample = defensiveTable.sample(0, {});
assert.equal(defensiveSample.x, 0, 'constructor copies caller-owned position arrays');
assert.equal(defensiveSample.tangentZ, 1, 'constructor copies caller-owned tangent arrays');
assert.throws(() => new RoadFrameTable({
  ...sourceArrays,
  sampleCount: 3,
  endStation: 1,
  loopLength: null,
  frameMode: 'rotation-minimizing-parallel-transport'
}), /invalid length/, 'constructor rejects inconsistent sample-array lengths');
const duplicateStationArrays = {
  stations: new Float64Array([0, 1, 1]),
  positions: new Float64Array(9),
  tangents: new Float64Array([0, 0, 1, 0, 0, 1, 0, 0, 1]),
  laterals: new Float64Array([1, 0, 0, 1, 0, 0, 1, 0, 0]),
  bankRadians: new Float64Array(3),
  curvatures: new Float64Array(3),
  verticalCurvatures: new Float64Array(3),
  spatialCurvatures: new Float64Array(3),
  curvatureDerivatives: new Float64Array(3)
};
assert.throws(() => new RoadFrameTable({
  ...duplicateStationArrays,
  sampleCount: 3,
  endStation: 1,
  loopLength: null,
  frameMode: 'rotation-minimizing-parallel-transport'
}), /strictly increasing/, 'constructor rejects duplicate route stations');
for (const station of [0, 12.5, loopLength * 0.2, loopLength * 0.51, loopLength * 0.87, loopLength - 0.01]) {
  const frame = table.sample(station, {});
  assertFrame(frame);
  assert.ok(Number.isFinite(frame.curvatureDerivative));
  assert.ok(Number.isFinite(frame.spatialCurvature));
}

const start = table.sample(0, {});
const end = table.sample(loopLength, {});
for (const key of [
  'x', 'y', 'z', 'tangentX', 'tangentY', 'tangentZ',
  'lateralX', 'lateralY', 'lateralZ', 'upX', 'upY', 'upZ',
  'heading', 'grade', 'curvature', 'verticalCurvature',
  'spatialCurvature', 'curvatureDerivative', 'bankRadians'
]) approx(start[key], end[key], 1e-8);

const beforeSeam = table.sample(loopLength - 0.01, {});
const afterSeam = table.sample(0.01, {});
assert.ok(Math.hypot(
  beforeSeam.x - afterSeam.x,
  beforeSeam.y - afterSeam.y,
  beforeSeam.z - afterSeam.z
) < 0.1, 'position remains continuous across the closed-loop seam');
assert.ok(beforeSeam.lateralX * afterSeam.lateralX +
  beforeSeam.lateralY * afterSeam.lateralY +
  beforeSeam.lateralZ * afterSeam.lateralZ > 0.999,
  'parallel-transport lateral axis remains continuous across the seam');

const circleRadius = 18;
const circleLength = TAU * circleRadius;
const circleTable = buildRoadFrameTable((station, out) => {
  const angle = station / circleRadius;
  out.x = circleRadius * Math.cos(angle);
  out.y = 0;
  out.z = circleRadius * Math.sin(angle);
  out.bankRadians = 0;
  return out;
}, { loopLength: circleLength, sampleStep: 2, tangentStep: 0.5 });
const derivativeStation = 5.25;
const derivativeFrame = circleTable.sample(derivativeStation, {});
const derivativeBefore = circleTable.sample(derivativeStation - 1e-3, {});
const derivativeAfter = circleTable.sample(derivativeStation + 1e-3, {});
const derivative = [
  derivativeAfter.x - derivativeBefore.x,
  derivativeAfter.y - derivativeBefore.y,
  derivativeAfter.z - derivativeBefore.z
];
const derivativeLength = Math.hypot(...derivative);
const derivativeAlignment = (
  derivative[0] * derivativeFrame.tangentX +
  derivative[1] * derivativeFrame.tangentY +
  derivative[2] * derivativeFrame.tangentZ
) / derivativeLength;
assert.ok(derivativeAlignment > 0.999999,
  'sampled tangent is the derivative of the interpolated centerline between table stations');
const knotFrame = circleTable.sample(6, {});
const knotBefore = circleTable.sample(6 - 1e-3, {});
const knotAfter = circleTable.sample(6 + 1e-3, {});
const leftDerivative = [
  knotFrame.x - knotBefore.x, knotFrame.y - knotBefore.y, knotFrame.z - knotBefore.z
];
const rightDerivative = [
  knotAfter.x - knotFrame.x, knotAfter.y - knotFrame.y, knotAfter.z - knotFrame.z
];
const leftLength = Math.hypot(...leftDerivative), rightLength = Math.hypot(...rightDerivative);
const leftAlignment = (leftDerivative[0] * knotFrame.tangentX +
  leftDerivative[1] * knotFrame.tangentY + leftDerivative[2] * knotFrame.tangentZ) / leftLength;
const rightAlignment = (rightDerivative[0] * knotFrame.tangentX +
  rightDerivative[1] * knotFrame.tangentY + rightDerivative[2] * knotFrame.tangentZ) / rightLength;
assert.ok(leftAlignment > 0.999999 && rightAlignment > 0.999999,
  'centerline derivative remains continuous at frame-table sample boundaries');

const sampler = new RoadFrameSampler(samplePosition);
sampler.setFrameTable(table);
assert.equal(sampler.loopLength, loopLength);
assert.equal(sampler.sample(loopLength + 17, {}).frameMode, table.frameMode);
assert.throws(() => sampler.setLoopLength(loopLength), /owned by the active RoadFrameTable/);
const wrappedA = sampler.sample(17, {});
const wrappedB = sampler.sample(loopLength * 3 + 17, {});
approx(wrappedA.x, wrappedB.x, 1e-8);
approx(wrappedA.lateralY, wrappedB.lateralY, 1e-8);
sampler.setFrameTable(null);
assert.equal(sampler.loopLength, null);

setRoadFrameTable(table);
const trackFrame = sampleRoadFrame(123.45);
assert.equal(trackFrame.frameMode, table.frameMode,
  'Track route sampling delegates to the installed rotation-minimizing frame table');
assert.throws(() => setRoadLoopLength(loopLength), /owned by the active RoadFrameTable/);
setRoadFrameTable(null);

assert.throws(() => buildRoadFrameTable(samplePosition, {
  loopLength,
  sampleStep: 0
}), /sampleStep/);
assert.throws(() => buildRoadFrameTable((station, out) => {
  out.x = station; out.y = 0; out.z = 0; return out;
}, { loopLength: 100, sampleStep: 10 }), /endpoints do not meet/);

console.log('rotation-minimizing road frame table checks passed.');
