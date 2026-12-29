import assert from 'node:assert/strict';
import { createWorldRouteAvoidanceIndex } from '../src/world/WorldRouteAvoidanceIndex.js';

const corePath = [{
  id: 'core:test',
  points: [
    { x: 0, z: 0, station: 0 },
    { x: 100, z: 0, station: 100 }
  ]
}];
const index = createWorldRouteAvoidanceIndex(corePath, {
  cellSizeMeters: 25,
  minimumSeparationMeters: 10
});
assert.equal(index.conflictsSegment(
  { x: 50, z: -30 },
  { x: 50, z: 30 }
), true);
assert.equal(index.conflictsSegment(
  { x: 10, z: 5 },
  { x: 90, z: 5 }
), true);
assert.equal(index.conflictsSegment(
  { x: 10, z: 20 },
  { x: 90, z: 20 }
), false);

const portalExempt = createWorldRouteAvoidanceIndex([{
  id: 'core:portal',
  points: [
    { x: 0, z: 0, station: 0 },
    { x: 90, z: 0, station: 90 },
    { x: 100, z: 0, station: 100 }
  ],
  allowEndJoin: {
    candidatePoint: { x: 100, z: 0 },
    pathDistanceMeters: 20,
    candidateRadiusMeters: 20
  }
}], {
  cellSizeMeters: 25,
  minimumSeparationMeters: 10
});
assert.equal(portalExempt.segmentCount, 2);
assert.equal(portalExempt.isProgressIndependent(null), true);
assert.equal(portalExempt.isProgressIndependent({
  distanceFromStartMeters: 5,
  distanceToGoalMeters: 500
}), false);
assert.equal(portalExempt.isProgressIndependent({
  distanceFromStartMeters: 20,
  distanceToGoalMeters: 500
}), false);
assert.equal(portalExempt.isProgressIndependent({
  distanceFromStartMeters: 20.01,
  distanceToGoalMeters: 500
}), true);
assert.equal(portalExempt.conflictsSegment(
  { x: 95, z: -30 },
  { x: 95, z: 30 }
), true);
assert.equal(portalExempt.conflictsSegment(
  { x: 95, z: -3 },
  { x: 95, z: 3 },
  { distanceFromStartMeters: 5 }
), false);
assert.equal(portalExempt.conflictsSegment(
  { x: 95, z: -30 },
  { x: 95, z: 30 },
  { distanceFromStartMeters: 5 }
), false);
assert.equal(portalExempt.conflictsSegment(
  { x: 50, z: -30 },
  { x: 50, z: 30 }
), true);


const destinationPortalExempt = createWorldRouteAvoidanceIndex([{
  id: 'core:destination-portal',
  points: [
    { x: 0, z: 0, station: 0 },
    { x: 90, z: 0, station: 90 },
    { x: 100, z: 0, station: 100 }
  ],
  allowStartJoin: {
    candidatePoint: { x: 0, z: 0 },
    pathDistanceMeters: 20,
    candidateRadiusMeters: 20
  }
}], {
  cellSizeMeters: 25,
  minimumSeparationMeters: 10
});
assert.equal(destinationPortalExempt.isProgressIndependent({
  distanceFromStartMeters: 500,
  distanceToGoalMeters: 5
}), false);
assert.equal(destinationPortalExempt.isProgressIndependent({
  distanceFromStartMeters: 500,
  distanceToGoalMeters: 20.01
}), true);

const rejectedGeometryPathIndex = createWorldRouteAvoidanceIndex([{
  id: 'rejected:geometry',
  points: [
    { x: 0, z: 0, station: 0 },
    { x: 250, z: 0, station: 250 },
    { x: 500, z: 0, station: 500 }
  ],
  allowStartJoin: {
    candidatePoint: { x: 0, z: 0 },
    pathDistanceMeters: 100,
    candidateRadiusMeters: 100
  },
  allowEndJoin: {
    candidatePoint: { x: 500, z: 0 },
    pathDistanceMeters: 100,
    candidateRadiusMeters: 100
  }
}], {
  cellSizeMeters: 25,
  minimumSeparationMeters: 35
});
assert.equal(rejectedGeometryPathIndex.conflictsSegment(
  { x: 25, z: -30 },
  { x: 25, z: 30 },
  { distanceFromStartMeters: 25, distanceToGoalMeters: 475 }
), false);
assert.equal(rejectedGeometryPathIndex.conflictsSegment(
  { x: 250, z: -30 },
  { x: 250, z: 30 },
  { distanceFromStartMeters: 250, distanceToGoalMeters: 250 }
), true);
assert.equal(rejectedGeometryPathIndex.conflictsSegment(
  { x: 475, z: -30 },
  { x: 475, z: 30 },
  { distanceFromStartMeters: 475, distanceToGoalMeters: 25 }
), false);

console.log('world route avoidance index checks passed.');
