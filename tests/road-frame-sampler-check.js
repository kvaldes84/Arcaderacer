import assert from 'node:assert/strict';
import { RoadFrameSampler } from '../src/world/RoadFrameSampler.js';

const straight = new RoadFrameSampler((distance, out) => {
  out.x = 0; out.y = distance * 0.1; out.z = distance; return out;
});
const frame = straight.sample(20);
assert.equal(frame.distance, 20);
assert.equal(frame.x, 0); assert.equal(frame.y, 2); assert.equal(frame.z, 20);
assert.ok(Math.abs(frame.tangentX) < 1e-12);
assert.ok(Math.abs(frame.tangentZ - 1) < 1e-12);
assert.ok(Math.abs(frame.normalX - 1) < 1e-12);
assert.ok(Math.abs(frame.normalZ) < 1e-12);
assert.ok(Math.abs(frame.grade - 0.1) < 1e-9);
assert.ok(Math.abs(frame.heading) < 1e-12);
assert.ok(Math.abs(frame.curvature) < 1e-12);
const target = {};
const point = straight.pointAt(20, 5, 1.5, target);
assert.equal(point, target); assert.equal(point.x, 5); assert.equal(point.y, 3.5); assert.equal(point.z, 20);

const curved = new RoadFrameSampler((distance, out) => {
  out.x = 0.0005 * distance * distance; out.y = 0.02 * distance; out.z = distance; return out;
});
const curvedFrame = curved.sample(100);
assert.ok(curvedFrame.tangentX > 0);
assert.ok(curvedFrame.heading > 0);
assert.ok(curvedFrame.curvature > 0);
assert.ok(Math.abs(curvedFrame.tangentX * curvedFrame.normalX + curvedFrame.tangentZ * curvedFrame.normalZ) < 1e-12);
assert.ok(Math.abs(Math.hypot(curvedFrame.tangentX, curvedFrame.tangentZ) - 1) < 1e-12);
const origin = straight.sample(-50);
assert.equal(origin.distance, 0); assert.equal(origin.z, 0);
assert.throws(() => straight.sample(Number.NaN), /finite route distance/);
assert.throws(() => straight.pointAt(2, Infinity, 0), /offsets must be finite/);
assert.throws(() => new RoadFrameSampler(null), /sampling function/);
assert.throws(() => new RoadFrameSampler(() => {}, { sampleStep: 0 }), /sampleStep/);
console.log('Road frame sampler checks passed.');
