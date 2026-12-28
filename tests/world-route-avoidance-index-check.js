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
assert.equal(portalExempt.conflictsSegment(
  { x: 95, z: -30 },
  { x: 95, z: 30 }
), true);
assert.equal(portalExempt.conflictsSegment(
  { x: 95, z: -3 },
  { x: 95, z: 3 },
  { distanceFromStartMeters: 5, pathDistanceSpanMeters: 6 }
), false);
assert.equal(portalExempt.conflictsSegment(
  { x: 95, z: -30 },
  { x: 95, z: 30 },
  { distanceFromStartMeters: 5, pathDistanceSpanMeters: 60 }
), false);
assert.equal(portalExempt.conflictsSegment(
  { x: 50, z: -30 },
  { x: 50, z: 30 }
), true);

console.log('world route avoidance index checks passed.');
