import assert from 'node:assert/strict';
import {
  calculateClothoidTangentSetback,
  fitCurvatureBoundedPolyline,
  WorldRouteGeometryError
} from '../src/world/WorldRouteGeometry.js';

const limit = 0.002;
const fortyFiveDegreeSetback = calculateClothoidTangentSetback(Math.PI / 4, limit, 25);
const ninetyDegreeSetback = calculateClothoidTangentSetback(Math.PI / 2, limit, 25);
const oneHundredThirtyFiveDegreeSetback = calculateClothoidTangentSetback(3 * Math.PI / 4, limit, 25);
assert.ok(fortyFiveDegreeSetback > 0);
assert.ok(ninetyDegreeSetback > fortyFiveDegreeSetback);
assert.ok(oneHundredThirtyFiveDegreeSetback > ninetyDegreeSetback);
assert.equal(calculateClothoidTangentSetback(0, limit, 25), 0);
assert.equal(calculateClothoidTangentSetback(Math.PI, limit, 25), Infinity);
const straightInput = [
  { x: 0, z: 0 }, { x: 1000, z: 0 }, { x: 2000, z: 0 }
];
const straight = fitCurvatureBoundedPolyline(straightInput, {
  maximumCurvaturePerMeter: limit, sampleSpacingMeters: 25
});
assert.equal(straight.smoothedCornerCount, 0);
assert.deepEqual(straight.points[0], straightInput[0]);
assert.deepEqual(straight.points.at(-1), straightInput.at(-1));

const cornerInput = [
  { x: 0, z: 0 }, { x: 5000, z: 0 }, { x: 5000, z: 5000 }
];
const corner = fitCurvatureBoundedPolyline(cornerInput, {
  maximumCurvaturePerMeter: limit, sampleSpacingMeters: 10
});
assert.equal(corner.smoothedCornerCount, 1);
assert.ok(corner.maximumCurvaturePerMeter <= limit * 1.015);
assert.deepEqual(corner.points[0], cornerInput[0]);
assert.deepEqual(corner.points.at(-1), cornerInput.at(-1));
assert.ok(corner.points.length > 100);

const firstDirection = {
  x: corner.points[1].x - corner.points[0].x,
  z: corner.points[1].z - corner.points[0].z
};
const finalDirection = {
  x: corner.points.at(-1).x - corner.points.at(-2).x,
  z: corner.points.at(-1).z - corner.points.at(-2).z
};
assert.ok(Math.abs(firstDirection.z) < 1e-6 && firstDirection.x > 0,
  'the source portal heading remains unchanged');
assert.ok(Math.abs(finalDirection.x) < 1e-6 && finalDirection.z > 0,
  'the destination portal heading remains unchanged');

const broadTurn = fitCurvatureBoundedPolyline([
  { x: 0, z: 0 },
  { x: 10000, z: 0 },
  { x: 10000 + Math.cos(95 * Math.PI / 180) * 10000,
    z: Math.sin(95 * Math.PI / 180) * 10000 }
], { maximumCurvaturePerMeter: limit, sampleSpacingMeters: 25 });
assert.ok(broadTurn.maximumCurvaturePerMeter <= limit * 1.015);

const rightTurn = fitCurvatureBoundedPolyline([
  { x: 0, z: 0 }, { x: 5000, z: 0 }, { x: 5000, z: -5000 }
], { maximumCurvaturePerMeter: limit, sampleSpacingMeters: 10 });
assert.ok(rightTurn.maximumCurvaturePerMeter <= limit * 1.015);
assert.ok(rightTurn.points.at(-1).z < 0, 'right-hand turns retain their signed orientation');

const multiTurn = fitCurvatureBoundedPolyline([
  { x: 0, z: 0 }, { x: 5000, z: 0 },
  { x: 5000, z: 5000 }, { x: 10000, z: 5000 }
], { maximumCurvaturePerMeter: limit, sampleSpacingMeters: 10 });
assert.equal(multiTurn.smoothedCornerCount, 2);
assert.ok(multiTurn.maximumCurvaturePerMeter <= limit * 1.015);

assert.throws(() => fitCurvatureBoundedPolyline([
  { x: 0, z: 0 }, { x: 250, z: 0 }, { x: 250, z: 250 }
], { maximumCurvaturePerMeter: limit, sampleSpacingMeters: 10 }), error =>
  error instanceof WorldRouteGeometryError && error.code === 'CURVE_TRANSITIONS_OVERLAP');

assert.throws(() => fitCurvatureBoundedPolyline([
  { x: 0, z: 0 }, { x: 0, z: 0 }
], { maximumCurvaturePerMeter: limit, sampleSpacingMeters: 25 }), error =>
  error instanceof WorldRouteGeometryError && error.code === 'DEGENERATE_PATH_SEGMENT');

console.log('world route curvature geometry checks passed.');
