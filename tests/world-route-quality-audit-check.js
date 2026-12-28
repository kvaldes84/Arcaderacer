import assert from 'node:assert/strict';
import { measureWorldRoutePolylineIntersections, measureWorldRouteSelfIntersections } from '../src/world/WorldRouteQualityAudit.js';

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
const firstPolyline = [
  { x: 0, z: 0, station: 0 },
  { x: 10, z: 10, station: 14.14 }
];
const secondPolyline = [
  { x: 0, z: 10, station: 0 },
  { x: 10, z: 0, station: 14.14 }
];
const pairAudit = measureWorldRoutePolylineIntersections(firstPolyline, secondPolyline, {
  cellSizeMeters: 5
});
assert.equal(pairAudit.crossingCount, 1);
assert.equal(pairAudit.conflictCount, 1);

const closeParallelAudit = measureWorldRoutePolylineIntersections(
  [{ x: 0, z: 0, station: 0 }, { x: 10, z: 0, station: 10 }],
  [{ x: 0, z: 5, station: 0 }, { x: 10, z: 5, station: 10 }],
  { cellSizeMeters: 5, minimumSeparationMeters: 10 }
);
assert.equal(closeParallelAudit.crossingCount, 0);
assert.equal(closeParallelAudit.clearanceViolationCount, 1);
assert.equal(closeParallelAudit.conflictCount, 1);
assert.equal(closeParallelAudit.minimumObservedSeparationMeters, 5);

const portalTouchA = [
  { x: 0, z: 0, station: 0 },
  { x: 1, z: 0, station: 1 }
];
const portalTouchB = [
  { x: 1, z: 0, station: 0 },
  { x: 1, z: 1, station: 1 }
];
const portalExemptAudit = measureWorldRoutePolylineIntersections(portalTouchA, portalTouchB, {
  cellSizeMeters: 1,
  firstIgnoreEndDistanceMeters: 1,
  secondIgnoreStartDistanceMeters: 1
});
assert.equal(portalExemptAudit.conflictCount, 0);

const mismatchedPortalA = [
  { x: 0, z: 0, station: 0 },
  { x: 10, z: 0, station: 10 }
];
const mismatchedPortalB = [
  { x: 5, z: -1, station: 0 },
  { x: 5, z: 10, station: 11 }
];
const mismatchedPortalAudit = measureWorldRoutePolylineIntersections(
  mismatchedPortalA,
  mismatchedPortalB,
  {
    cellSizeMeters: 2,
    firstIgnoreEndDistanceMeters: 2,
    secondIgnoreStartDistanceMeters: 2
  }
);
assert.equal(mismatchedPortalAudit.crossingCount, 1);
assert.equal(mismatchedPortalAudit.conflictCount, 1);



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
assert.equal(crossingAudit.conflictCount, 1);
assert.deepEqual(crossingAudit.examples[0].position, { x: 5, z: 5 });

const overlappingRoute = [
  { x: 0, z: 0, station: 0 },
  { x: 10, z: 0, station: 10 },
  { x: 10, z: 10, station: 20 },
  { x: 2, z: 0, station: 32 },
  { x: 8, z: 0, station: 38 }
];
const overlapAudit = measureWorldRouteSelfIntersections(overlappingRoute, {
  cellSizeMeters: 5,
  closedLoop: false
});
assert.ok(overlapAudit.overlapPairCount >= 1);
assert.ok(overlapAudit.overlapLengthMeters > 0);
assert.ok(overlapAudit.conflictCount > 0);

assert.throws(() => measureWorldRouteSelfIntersections([]), /at least three points/);
assert.throws(() => measureWorldRouteSelfIntersections(simpleLoop, { cellSizeMeters: 0 }), /settings are invalid/);

console.log('world route quality audit checks passed.');
