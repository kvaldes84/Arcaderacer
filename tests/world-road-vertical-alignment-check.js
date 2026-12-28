import assert from 'node:assert/strict';
import { fitWorldRoadVerticalAlignment, validateWorldRoadVerticalAlignment } from '../src/world/WorldRoadVerticalAlignment.js';

const openTerrain = [
  { x: 0, y: 0, z: 0, station: 0 },
  { x: 0, y: 10, z: 100, station: 100 },
  { x: 0, y: 30, z: 200, station: 200 },
  { x: 0, y: 40, z: 300, station: 300 },
  { x: 0, y: 20, z: 400, station: 400 }
];
const open = fitWorldRoadVerticalAlignment(openTerrain, {
  maximumSustainedGrade: 0.08,
  maximumExceptionalGrade: 0.12,
  maximumExceptionalGradeDistanceMeters: 120,
  maximumVerticalDeviationMeters: 20
});
assert.equal(open.points[0].y, openTerrain[0].y);
assert.equal(open.points.at(-1).y, openTerrain.at(-1).y);
assert.ok(open.metrics.maximumAbsoluteGrade <= 0.080001);
assert.equal(open.metrics.horizontalLengthMeters, 400);
assert.ok(open.metrics.roadLengthMeters >= open.metrics.horizontalLengthMeters);
assert.ok(open.metrics.maximumVerticalDeviationMeters <= 20);
assert.ok(open.points.every(point =>
  Number.isFinite(point.terrainElevationMeters) &&
  Number.isFinite(point.cutFillMeters)
));
assert.equal(open.metrics.verticalAlignmentMethod, 'terrain-smoothed-bounded-exceptional-grade-v2');
const openValidated = validateWorldRoadVerticalAlignment(open.points, {
  maximumSustainedGrade: 0.08,
  maximumExceptionalGrade: 0.12,
  maximumExceptionalGradeDistanceMeters: 120,
  maximumVerticalDeviationMeters: 20
});
assert.deepEqual(openValidated.points, open.points);
assert.equal(openValidated.metrics.maximumAbsoluteGrade, open.metrics.maximumAbsoluteGrade);
const preservedTarget = fitWorldRoadVerticalAlignment([
  { x: 0, y: 5, z: 0, station: 0, terrainElevationMeters: 0, cutFillMeters: 5 },
  { x: 0, y: 5, z: 100, station: 100, terrainElevationMeters: 0, cutFillMeters: 5 }
], {
  maximumSustainedGrade: 0.08,
  maximumExceptionalGrade: 0.12,
  maximumExceptionalGradeDistanceMeters: 120,
  maximumVerticalDeviationMeters: 20,
  targetFromRoadProfile: true
});
assert.equal(preservedTarget.points[0].y, 5);
assert.equal(preservedTarget.points[1].y, 5);
assert.equal(preservedTarget.metrics.alignmentTargetSource, 'preserved-road-profile');

const closedTerrain = [
  { x: 0, y: 0, z: 0, station: 0 },
  { x: 100, y: 20, z: 0, station: 100 },
  { x: 100, y: 0, z: 100, station: 200 },
  { x: 0, y: -20, z: 100, station: 300 },
  { x: 0, y: 0, z: 0, station: 400 }
];
const closed = fitWorldRoadVerticalAlignment(closedTerrain, {
  maximumSustainedGrade: 0.08,
  maximumExceptionalGrade: 0.12,
  maximumExceptionalGradeDistanceMeters: 120,
  maximumVerticalDeviationMeters: 20,
  closedLoop: true
});
assert.equal(closed.points[0].y, closed.points.at(-1).y);
assert.ok(closed.metrics.maximumAbsoluteGrade <= 0.080001);
assert.equal(closed.metrics.horizontalLengthMeters, 400);
assert.ok(closed.metrics.roadLengthMeters >= closed.metrics.horizontalLengthMeters);
const closedValidated = validateWorldRoadVerticalAlignment(closed.points, {
  maximumSustainedGrade: 0.08,
  maximumExceptionalGrade: 0.12,
  maximumExceptionalGradeDistanceMeters: 120,
  maximumVerticalDeviationMeters: 20,
  closedLoop: true
});
assert.deepEqual(closedValidated.points, closed.points);
assert.ok(closed.metrics.maximumVerticalDeviationMeters <= 20);
assert.ok(closed.points.at(-1).station === 400);

assert.throws(() => fitWorldRoadVerticalAlignment(openTerrain, {
  maximumSustainedGrade: 0.02,
  maximumExceptionalGrade: 0.12,
  maximumExceptionalGradeDistanceMeters: 120,
  maximumVerticalDeviationMeters: 20
}), /exceptional-grade run distance/);
assert.throws(() => fitWorldRoadVerticalAlignment(openTerrain, {
  maximumSustainedGrade: 0.08,
  maximumExceptionalGrade: 0.12,
  maximumExceptionalGradeDistanceMeters: 500,
  maximumVerticalDeviationMeters: 1
}), /cut\/fill envelope/);
assert.throws(() => fitWorldRoadVerticalAlignment([
  { x: 0, y: 0, z: 0, station: 0 },
  { x: 0, y: 1, z: 0, station: 0 }
], {
  maximumSustainedGrade: 0.08,
  maximumExceptionalGrade: 0.12,
  maximumExceptionalGradeDistanceMeters: 120,
  maximumVerticalDeviationMeters: 20
}), /increasing stations/);

const shortExceptional = fitWorldRoadVerticalAlignment([
  { x: 0, y: 0, z: 0, station: 0 },
  { x: 0, y: 10, z: 100, station: 100 }
], {
  maximumSustainedGrade: 0.08,
  maximumExceptionalGrade: 0.12,
  maximumExceptionalGradeDistanceMeters: 120,
  maximumVerticalDeviationMeters: 5
});
assert.ok(shortExceptional.metrics.maximumAbsoluteGrade <= 0.12 + 1e-6);
assert.ok(shortExceptional.metrics.maximumAbsoluteGrade > 0.08);
assert.equal(shortExceptional.metrics.maximumExceptionalGradeRunMeters, 100);

assert.throws(() => fitWorldRoadVerticalAlignment([
  { x: 0, y: 0, z: 0, station: 0 },
  { x: 0, y: 10, z: 100, station: 100 },
  { x: 0, y: 20, z: 200, station: 200 }
], {
  maximumSustainedGrade: 0.08,
  maximumExceptionalGrade: 0.12,
  maximumExceptionalGradeDistanceMeters: 120,
  maximumVerticalDeviationMeters: 5
}), /exceptional-grade run distance/);

const repeated = fitWorldRoadVerticalAlignment(openTerrain, {
  maximumSustainedGrade: 0.08,
  maximumExceptionalGrade: 0.12,
  maximumExceptionalGradeDistanceMeters: 120,
  maximumVerticalDeviationMeters: 20
});
assert.deepEqual(repeated.points, open.points);
assert.deepEqual(repeated.metrics, open.metrics);

const preservedProfile = validateWorldRoadVerticalAlignment([
  { x: 0, y: 0, z: 0, station: 0, terrainElevationMeters: 0, cutFillMeters: 0 },
  { x: 0, y: 5, z: 100, station: 100, terrainElevationMeters: 0, cutFillMeters: 5 },
  { x: 0, y: 10, z: 200, station: 200, terrainElevationMeters: 0, cutFillMeters: 10 },
  { x: 0, y: 15, z: 300, station: 300, terrainElevationMeters: 0, cutFillMeters: 15 }
], {
  maximumSustainedGrade: 0.08,
  maximumExceptionalGrade: 0.12,
  maximumExceptionalGradeDistanceMeters: 120,
  maximumVerticalDeviationMeters: 20
});
assert.equal(preservedProfile.metrics.maximumVerticalDeviationMeters, 15);
assert.equal(preservedProfile.metrics.maximumAbsoluteGrade, 0.05);
assert.equal(preservedProfile.metrics.roadLengthMeters, Math.hypot(0, 5, 100) * 3);
assert.throws(() => validateWorldRoadVerticalAlignment([
  { x: 0, y: 0, z: 0, station: 0, terrainElevationMeters: 0, cutFillMeters: 0 },
  { x: 0, y: 10, z: 100, station: 100, terrainElevationMeters: 0, cutFillMeters: 10 },
  { x: 0, y: 20, z: 200, station: 200, terrainElevationMeters: 0, cutFillMeters: 20 },
  { x: 0, y: 25, z: 300, station: 300, terrainElevationMeters: 0, cutFillMeters: 25 }
], {
  maximumSustainedGrade: 0.08,
  maximumExceptionalGrade: 0.12,
  maximumExceptionalGradeDistanceMeters: 120,
  maximumVerticalDeviationMeters: 20
}), /cut\/fill envelope/);

console.log('world road vertical alignment checks passed.');
