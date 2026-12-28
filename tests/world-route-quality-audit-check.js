import assert from 'node:assert/strict';
import { measureWorldRouteSelfIntersections } from '../src/world/WorldRouteQualityAudit.js';

const simpleLoop = [
  { x: 0, z: 0, station: 0 },
  { x: 10, z: 0, station: 10 },
  { x: 10, z: 10, station: 20 },
  { x: 0, z: 10, station: 30 },
  { x: 0, z: 0, station: 40 }
];
const simpleAudit = measureWorldRouteSelfIntersections(simpleLoop, {
  cellSizeMeters: 5,
  closedLoop: true
});
assert.equal(simpleAudit.crossingCount, 0);

const crossingLoop = [
  { x: 0, z: 0, station: 0 },
  { x: 10, z: 10, station: 14.14 },
  { x: 0, z: 10, station: 24.14 },
  { x: 10, z: 0, station: 38.28 },
  { x: 0, z: 0, station: 48.28 }
];
const crossingAudit = measureWorldRouteSelfIntersections(crossingLoop, {
  cellSizeMeters: 5,
  closedLoop: true
});
assert.equal(crossingAudit.crossingCount, 1);
assert.deepEqual(crossingAudit.examples[0].position, { x: 5, z: 5 });

assert.throws(() => measureWorldRouteSelfIntersections([]), /at least three points/);
assert.throws(() => measureWorldRouteSelfIntersections(simpleLoop, { cellSizeMeters: 0 }), /settings are invalid/);

console.log('world route quality audit checks passed.');
