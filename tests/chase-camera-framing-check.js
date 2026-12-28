import assert from 'node:assert/strict';
import { computeChaseCameraFraming } from '../src/world/ChaseCameraFraming.js';

const close = (actual, expected, label, epsilon = 1e-9) => {
  assert.ok(Math.abs(actual - expected) <= epsilon,
    label + ': expected ' + expected + ', received ' + actual);
};

const flatFrame = {
  x: 12, y: 4, z: 50,
  tangentX: 0, tangentZ: 1,
  lateralX: 1, lateralY: 0, lateralZ: 0
};
const flatTarget = {
  x: 16, y: 7, z: 88,
  lateralX: 1, lateralY: 0, lateralZ: 0
};
const scratch = {};
const result = computeChaseCameraFraming(flatFrame, flatTarget, {
  cameraLateral: 2,
  cameraHeight: 7.5,
  cameraDistance: 15,
  targetLateral: .5,
  targetHeight: 2
}, scratch);

close(result.positionX, 14, 'flat camera lateral offset');
close(result.positionY, 11.5, 'flat camera preserves legacy world-height');
close(result.positionZ, 35, 'flat camera preserves legacy 15m follow distance');
close(result.targetX, 16.5, 'flat target follows upcoming road');
close(result.targetY, 6, 'flat target preserves current-road elevation');
close(result.targetZ, 88, 'flat target look-ahead station');
assert.equal(result, scratch, 'camera pose scratch is reused');

const uphillFrame = {
  ...flatFrame,
  x: 20, y: 100,
  tangentX: .0, tangentZ: .8
};
const uphillTarget = {
  ...flatTarget,
  x: 20, y: 125, z: 88
};
const uphill = computeChaseCameraFraming(uphillFrame, uphillTarget, {
  cameraHeight: 7.5,
  cameraDistance: 15,
  targetHeight: 2
});
close(uphill.positionY, 107.5, 'camera height does not inherit the road grade behind the player');
close(uphill.targetY, 102, 'target uses current-road elevation rather than double-counting ahead elevation');
close(uphill.positionZ, 35, 'uphill follow distance remains horizontal');

const curvedFrame = {
  ...flatFrame,
  tangentX: .6,
  tangentZ: .8
};
const curved = computeChaseCameraFraming(curvedFrame, flatTarget, {
  cameraDistance: 15,
  cameraHeight: 7.5
});
close(curved.positionX, 3, 'curved camera follows horizontal route heading');
close(curved.positionZ, 38, 'curved camera follows horizontal route heading in Z');

assert.throws(() => computeChaseCameraFraming(flatFrame, flatTarget, {
  cameraDistance: -1
}), /cannot be negative/);
assert.throws(() => computeChaseCameraFraming(flatFrame, flatTarget, {
  cameraDistance: Number.NaN
}), /finite route-frame values/);

console.log('chase camera framing checks passed.');
