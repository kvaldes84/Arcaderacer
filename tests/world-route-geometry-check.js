import assert from 'node:assert/strict';
import {
  fitCurvatureBoundedPolyline,
  WorldRouteGeometryError
} from '../src/world/WorldRouteGeometry.js';

const limit = 0.00068;
const straight = fitCurvatureBoundedPolyline([
  { x: 0, z: 0 }, { x: 1000, z: 0 }, { x: 2000, z: 0 }
], { maximumCurvaturePerMeter: limit, sampleSpacingMeters: 25 });
assert.equal(straight.smoothedCornerCount, 0);
assert.deepEqual(straight.points, [
  { x: 0, z: 0 }, { x: 1000, z: 0 }, { x: 2000, z: 0 }
]);

const cornerInput = [
  { x: 0, z: 0 }, { x: 5000, z: 0 }, { x: 5000, z: 5000 }
];
const corner = fitCurvatureBoundedPolyline(cornerInput, {
  maximumCurvaturePerMeter: limit,
  sampleSpacingMeters: 25
});
assert.equal(corner.smoothedCornerCount, 1);
const turn95Radians = 95 * Math.PI / 180;
const turn95 = fitCurvatureBoundedPolyline([
  { x: 0, z: 0 },
  { x: 10000, z: 0 },
  { x: 10000 + Math.cos(turn95Radians) * 10000, z: Math.sin(turn95Radians) * 10000 }
], { maximumCurvaturePerMeter: limit, sampleSpacingMeters: 25 });
assert.equal(turn95.smoothedCornerCount, 1,
  'a broad 95-degree mountain-road turn can be fitted when adequate runout exists');
const arcadeTurn = fitCurvatureBoundedPolyline([
  { x: 0, z: 0 },
  { x: 1000, z: 0 },
  { x: 1000 + Math.cos(turn95Radians) * 1000, z: Math.sin(turn95Radians) * 1000 }
], { maximumCurvaturePerMeter: 0.002, sampleSpacingMeters: 25 });
assert.equal(arcadeTurn.smoothedCornerCount, 1,
  'the arcade curvature envelope supports a 95-degree transition on a 1 km corridor segment');
assert.ok(corner.generatedCurveSamples > 8);
assert.ok(corner.maximumCurvaturePerMeter <= limit * 0.985);
assert.deepEqual(corner.points[0], cornerInput[0]);
assert.deepEqual(corner.points[corner.points.length - 1], cornerInput[2]);
assert.deepEqual(corner, fitCurvatureBoundedPolyline(cornerInput, {
  maximumCurvaturePerMeter: limit,
  sampleSpacingMeters: 25
}), 'curve fitting is deterministic');

const firstDirection = {
  x: corner.points[1].x - corner.points[0].x,
  z: corner.points[1].z - corner.points[0].z
};
const finalDirection = {
  x: corner.points.at(-1).x - corner.points.at(-2).x,
  z: corner.points.at(-1).z - corner.points.at(-2).z
};
assert.ok(Math.abs(firstDirection.z) < 1e-6 && firstDirection.x > 0,
  'the start portal tangent remains unchanged');
assert.ok(Math.abs(finalDirection.x) < 1e-6 && finalDirection.z > 0,
  'the end portal tangent remains unchanged');

assert.throws(() => fitCurvatureBoundedPolyline([
  { x: 0, z: 0 }, { x: 1000, z: 0 }, { x: 1000, z: 1000 }
], { maximumCurvaturePerMeter: limit, sampleSpacingMeters: 25 }), error =>
  error instanceof WorldRouteGeometryError && error.code === 'INSUFFICIENT_CURVE_RUNOUT'
);
assert.throws(() => fitCurvatureBoundedPolyline([
  { x: 0, z: 0 }, { x: 1000, z: 0 }, { x: 0, z: 100 }
], { maximumCurvaturePerMeter: limit, sampleSpacingMeters: 25 }), error =>
  error instanceof WorldRouteGeometryError && error.code === 'TURN_EXCEEDS_CURVATURE_FIT_RANGE'
);
assert.throws(() => fitCurvatureBoundedPolyline([
  { x: 0, z: 0 }, { x: 0, z: 0 }
], { maximumCurvaturePerMeter: limit, sampleSpacingMeters: 25 }), error =>
  error instanceof WorldRouteGeometryError && error.code === 'DEGENERATE_PATH_SEGMENT'
);

console.log('world route curvature geometry checks passed.');
