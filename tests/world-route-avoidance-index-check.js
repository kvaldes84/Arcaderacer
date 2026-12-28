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
    { x: 100, z: 0, station: 100 }
  ],
  ignoreEndDistanceMeters: 100
}], {
  cellSizeMeters: 25,
  minimumSeparationMeters: 10
});
assert.equal(portalExempt.segmentCount, 0);
assert.equal(portalExempt.conflictsSegment(
  { x: 50, z: -30 },
  { x: 50, z: 30 }
), false);

console.log('world route avoidance index checks passed.');
