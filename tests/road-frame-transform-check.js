import assert from 'node:assert/strict';
import * as THREE from '../vendor/three.module.js';
import { RoadFrameSampler } from '../src/world/RoadFrameSampler.js';
import { createRoadFrameTransformScratch, setObjectOnRoadFrame } from '../src/world/RoadFrameTransform.js';

function approx(actual, expected, epsilon = 1e-8) {
  assert.ok(Math.abs(actual - expected) <= epsilon, actual + ' differs from ' + expected);
}
function assertUnit(vector, label) {
  approx(vector.length(), 1, 1e-8);
  assert.ok(vector.toArray().every(Number.isFinite), label + ' remains finite');
}

const bank = 0.18;
const sampler = new RoadFrameSampler((distance, out) => {
  out.x = 0.001 * distance * distance;
  out.y = 0.0005 * distance * distance;
  out.z = distance;
  out.bankRadians = bank;
  return out;
});
const frame = sampler.sample(50);
const object = new THREE.Object3D();
const scratch = createRoadFrameTransformScratch();
const orientationScratch = scratch.orientation;

setObjectOnRoadFrame(object, frame, 3, 2, 0, 0, scratch);
approx(object.position.x, frame.x + frame.lateralX * 3 + frame.upX * 2);
approx(object.position.y, frame.y + frame.lateralY * 3 + frame.upY * 2);
approx(object.position.z, frame.z + frame.lateralZ * 3 + frame.upZ * 2);
const localRight = new THREE.Vector3(1, 0, 0).applyQuaternion(object.quaternion);
const localUp = new THREE.Vector3(0, 1, 0).applyQuaternion(object.quaternion);
const localForward = new THREE.Vector3(0, 0, 1).applyQuaternion(object.quaternion);
approx(localRight.x, frame.lateralX);
approx(localRight.y, frame.lateralY);
approx(localRight.z, frame.lateralZ);
approx(localUp.x, frame.upX);
approx(localUp.y, frame.upY);
approx(localUp.z, frame.upZ);
approx(localForward.x, frame.tangentX);
approx(localForward.y, frame.tangentY);
approx(localForward.z, frame.tangentZ);
assertUnit(localRight, 'road-local right axis');
assertUnit(localUp, 'road-local up axis');
assertUnit(localForward, 'road-local forward axis');

setObjectOnRoadFrame(object, frame, 0, 0, 0.35, 0.12, scratch);
const rotatedRight = new THREE.Vector3(1, 0, 0).applyQuaternion(object.quaternion);
const rotatedUp = new THREE.Vector3(0, 1, 0).applyQuaternion(object.quaternion);
const rotatedForward = new THREE.Vector3(0, 0, 1).applyQuaternion(object.quaternion);
assertUnit(rotatedRight, 'yaw/roll right axis');
assertUnit(rotatedUp, 'yaw/roll up axis');
assertUnit(rotatedForward, 'yaw/roll forward axis');
approx(rotatedRight.dot(rotatedUp), 0, 1e-8);
approx(rotatedRight.dot(rotatedForward), 0, 1e-8);
approx(rotatedUp.dot(rotatedForward), 0, 1e-8);
assert.equal(scratch.orientation, orientationScratch, 'transform scratch reuses its quaternion');

assert.throws(() => setObjectOnRoadFrame(null, frame, 0, 0, 0, 0, scratch), /requires an Object3D/);
assert.throws(() => setObjectOnRoadFrame(object, frame, Number.NaN, 0, 0, 0, scratch), /must be finite/);
assert.throws(() => setObjectOnRoadFrame(object, frame, 0, 0, 0, 0, null), /reusable scratch/);

console.log('road frame object transform checks passed.');
