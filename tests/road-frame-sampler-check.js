import assert from 'node:assert/strict';
import { RoadFrameSampler } from '../src/world/RoadFrameSampler.js';
import { LegacyRoadFrameSampler } from '../src/world/LegacyRoadFrameSampler.js';

function approx(actual, expected, epsilon = 1e-8, message = '') {
  assert.ok(Math.abs(actual - expected) <= epsilon,
    message || (actual + ' differs from ' + expected));
}
function assertOrthonormal(frame) {
  const tangent = [frame.tangentX, frame.tangentY, frame.tangentZ];
  const lateral = [frame.lateralX, frame.lateralY, frame.lateralZ];
  const up = [frame.upX, frame.upY, frame.upZ];
  const dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
  const length = a => Math.hypot(a[0], a[1], a[2]);
  approx(length(tangent), 1, 1e-9, 'route tangent is unit length');
  approx(length(lateral), 1, 1e-9, 'road lateral axis is unit length');
  approx(length(up), 1, 1e-9, 'road up axis is unit length');
  approx(dot(tangent, lateral), 0, 1e-9, 'tangent and lateral axes are orthogonal');
  approx(dot(tangent, up), 0, 1e-9, 'tangent and up axes are orthogonal');
  approx(dot(lateral, up), 0, 1e-9, 'lateral and up axes are orthogonal');
}

const straight = new RoadFrameSampler((distance, out) => {
  out.x = 0;
  out.y = distance * 0.1;
  out.z = distance;
  return out;
});
const frame = straight.sample(20);
assert.equal(frame.distance, 20);
assert.equal(frame.x, 0);
assert.equal(frame.y, 2);
assert.equal(frame.z, 20);
approx(frame.tangentX, 0);
approx(frame.tangentY, 0.1 / Math.hypot(1, 0.1));
approx(frame.tangentZ, 1 / Math.hypot(1, 0.1));
approx(frame.normalX, 1);
approx(frame.normalY, 0);
approx(frame.normalZ, 0);
approx(frame.grade, 0.1);
approx(frame.heading, 0);
approx(frame.curvature, 0);
approx(frame.verticalCurvature, 0);
approx(frame.spatialCurvature, 0);
assertOrthonormal(frame);

const target = {};
const lateralPoint = straight.pointAt(20, 5, 0, target);
assert.equal(lateralPoint, target);
approx(lateralPoint.x, 5);
approx(lateralPoint.y, 2);
approx(lateralPoint.z, 20);
const raisedPoint = straight.pointAt(20, 0, 1.5);
approx(raisedPoint.x, 0);
approx(raisedPoint.y, 2 + 1.5 / Math.hypot(1, 0.1));
approx(raisedPoint.z, 20 - 0.15 / Math.hypot(1, 0.1));

const curved3D = new RoadFrameSampler((distance, out) => {
  out.x = 0.0005 * distance * distance;
  out.y = 0.0002 * distance * distance;
  out.z = distance;
  return out;
});
const curvedFrame = curved3D.sample(100);
assert.ok(curvedFrame.tangentX > 0);
assert.ok(curvedFrame.tangentY > 0);
assert.ok(curvedFrame.heading > 0);
assert.ok(curvedFrame.curvature > 0);
assert.ok(curvedFrame.verticalCurvature > 0);
assert.ok(curvedFrame.spatialCurvature > 0);
assertOrthonormal(curvedFrame);

const bankAngle = 0.22;
const banked = new RoadFrameSampler((distance, out) => {
  out.x = 0;
  out.y = 0;
  out.z = distance;
  out.bankRadians = bankAngle;
  return out;
});
const bankedFrame = banked.sample(20);
approx(bankedFrame.bankRadians, bankAngle);
approx(bankedFrame.lateralX, Math.cos(bankAngle));
approx(bankedFrame.lateralY, Math.sin(bankAngle));
approx(bankedFrame.upX, -Math.sin(bankAngle));
approx(bankedFrame.upY, Math.cos(bankAngle));
assertOrthonormal(bankedFrame);

const radius = 120;
const loopLength = Math.PI * 2 * radius;
const loop = new RoadFrameSampler((distance, out) => {
  const angle = distance / radius;
  out.x = radius * Math.sin(angle);
  out.y = 8 * Math.sin(angle);
  out.z = radius * Math.cos(angle);
  out.bankRadians = 0.06 * Math.sin(angle);
  return out;
}, { sampleStep: 1, loopLength });
const loopStart = loop.sample(0, {});
const loopEnd = loop.sample(loopLength, {});
for (const key of [
  'x', 'y', 'z', 'tangentX', 'tangentY', 'tangentZ',
  'lateralX', 'lateralY', 'lateralZ', 'upX', 'upY', 'upZ',
  'heading', 'grade', 'curvature', 'verticalCurvature', 'spatialCurvature', 'bankRadians'
]) {
  approx(loopStart[key], loopEnd[key], 1e-7, 'closed-loop seam is continuous for ' + key);
}
assertOrthonormal(loopStart);
assertOrthonormal(loopEnd);
const repeatedLoop = loop.sample(loopLength * 2 + 5, {});
const firstTraversal = loop.sample(5, {});
assert.equal(repeatedLoop.distance, loopLength * 2 + 5,
  'simulation route station remains monotonic across repeated loop traversals');
for (const key of ['x', 'y', 'z', 'tangentX', 'tangentY', 'tangentZ']) {
  approx(repeatedLoop[key], firstTraversal[key], 1e-7,
    'world route position repeats while simulation station remains monotonic');
}

const configurableLoop = new RoadFrameSampler((distance, out) => {
  out.x = 0; out.y = 0; out.z = distance; return out;
});
configurableLoop.setLoopLength(100);
assert.equal(configurableLoop.loopLength, 100);
assert.equal(configurableLoop.version, 1, 'route-frame configuration changes are versioned');
configurableLoop.setLoopLength(100);
assert.equal(configurableLoop.version, 1, 'setting an unchanged loop length does not advance the version');
assert.throws(() => configurableLoop.setLoopLength(0), /loopLength/);

const legacy = new LegacyRoadFrameSampler((distance, out) => {
  out.x = 0; out.y = distance * 0.1; out.z = distance; return out;
});
const legacyFrame = legacy.sample(20);
assert.equal(legacyFrame.tangentY, 0, 'legacy Bump & Jump frame remains planar');
assert.equal(legacyFrame.upY, 1, 'legacy Bump & Jump vertical axis remains world-up');
const legacyPoint = legacy.pointAt(20, 5, 1.5);
approx(legacyPoint.x, 5);
approx(legacyPoint.y, 3.5);
approx(legacyPoint.z, 20);

const origin = straight.sample(-50);
assert.equal(origin.distance, 0);
assert.equal(origin.z, 0);
assert.throws(() => straight.sample(Number.NaN), /finite route distance/);
assert.throws(() => straight.pointAt(2, Infinity, 0), /offsets must be finite/);
assert.throws(() => new RoadFrameSampler(null), /sampling function/);
assert.throws(() => new RoadFrameSampler(() => ({}), { sampleStep: 0 }), /sampleStep/);
assert.throws(() => new RoadFrameSampler(() => ({}), { loopLength: 0 }), /loopLength/);
assert.throws(() => new RoadFrameSampler((distance, out) => {
  out.x = 0; out.y = 0; out.z = distance; out.bankRadians = Number.NaN; return out;
}).sample(2), /bankRadians must be finite/);
assert.throws(() => new RoadFrameSampler((distance, out) => {
  out.x = Number.NaN; out.y = 0; out.z = distance; return out;
}).sample(2), /finite world x, y and z/);

console.log('3D road frame sampler checks passed.');
