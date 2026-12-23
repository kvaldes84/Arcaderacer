import assert from 'node:assert/strict';
import * as THREE from '../vendor/three.module.js';
import { CONFIG } from '../src/config.js';
import {
  BumpJumpRoadSystem,
  getBumpJumpRoadRuntimeMetrics
} from '../src/bump-jump/BumpJumpRoadSystem.js';
import {
  createNarrowBridgePiece,
  createWashedOutRoadPiece,
  createWashedOutBridgePiece,
  createLinkedBridgeJumpsPiece,
  sampleClearPathCenter
} from '../src/bump-jump/RoadPieces.js';
import {
  Track,
  roadX,
  roadXBase,
  roadY,
  roadYBase,
  setBumpJumpRoadPathZones
} from '../src/track.js';

const approx = (actual, expected, tolerance = 1e-7) =>
  assert.ok(Math.abs(actual - expected) <= tolerance, actual + ' != ' + expected);

function assertNoMarkerInRanges(warningZ, ranges) {
  const mile = CONFIG.GAME.GAME_UNITS_PER_MILE;
  for (const range of ranges) {
    const start = warningZ + range.start;
    const end = warningZ + range.end;
    const marker = Math.ceil(start / mile - 1e-10) * mile;
    assert.ok(marker < start - 1e-7 || marker > end + 1e-7,
      'a mile marker does not intersect a physical hazard');
  }
}

function disposeGroup(group) {
  group.traverse(node => {
    node.geometry?.dispose?.();
    if (Array.isArray(node.material)) {
      node.material.forEach(material => material.dispose?.());
    } else {
      node.material?.dispose?.();
    }
  });
  group.parent?.remove(group);
}

const metrics = getBumpJumpRoadRuntimeMetrics();
assert.equal(metrics.vMax, CONFIG.CAR.MAX_SPEED);
assert.equal(metrics.u, CONFIG.CAR.MAX_SPEED);
assert.equal(metrics.jMin, CONFIG.BUMP_JUMP.JUMP.MIN_SPEED);
assert.equal(metrics.airTime, CONFIG.BUMP_JUMP.JUMP.DURATION_SECONDS);
assert.ok(metrics.accelerationDistance > 0);
assert.ok(metrics.laneChangeDistance > 0);

// Bridge/gap cutouts must hide all road-edge details that would otherwise
// float across water or over a replacement deck. With no active Bump & Jump
// zones, those details remain visible for every other game mode.
const detailSegment = {
  start: 0,
  roadMesh: { visible: true },
  shoulder: { visible: true },
  strips: { visible: true },
  edge: { visible: true },
  dashes: { visible: true },
  barrier: { visible: true },
  barrierPosts: { visible: true }
};
Track.prototype.updateBumpJumpRoadPieceVisibility.call({
  bumpJumpRoadZones: [{
    warningZ: 0,
    zoneEndZ: 240,
    replaceRoadSurface: false,
    openRoadRanges: [{ start: 32, end: 64 }],
    replaceSurfaceRanges: [],
    openEdgeRanges: [{ start: 32, end: 64 }]
  }]
}, detailSegment);
assert.equal(detailSegment.roadMesh.visible, true);
for (const name of ['shoulder', 'strips', 'edge', 'dashes', 'barrier', 'barrierPosts']) {
  assert.equal(detailSegment[name].visible, false,
    name + ' are hidden across an open road gap');
}
Track.prototype.updateBumpJumpRoadPieceVisibility.call({
  bumpJumpRoadZones: []
}, detailSegment);
for (const name of ['roadMesh', 'shoulder', 'strips', 'edge', 'dashes', 'barrier', 'barrierPosts']) {
  assert.equal(detailSegment[name].visible, true,
    name + ' remains visible when no Bump & Jump hazard is active');
}

const testStart = 2 * CONFIG.GAME.GAME_UNITS_PER_MILE;
const scene = new THREE.Scene();
const road = new BumpJumpRoadSystem(scene);

// Pick a deterministic seed that exercises the rock-field collision branch.
// Other seeds in this same scheduler can choose any of the legal road hazards.
let rockSeed = null;
for (let seed = 1; seed <= 64; seed++) {
  road.reset(seed);
  if (road.pieces.some(piece => piece.type === 'rockField')) {
    rockSeed = seed;
    break;
  }
}
assert.notEqual(rockSeed, null, 'the seeded scheduler can produce a rock field');

// The temporary Stage 7 test tier must make every hazard type reachable
// from the mile-2 test start, including linked bridge jumps.
const expectedHazards = new Set([
  'rockField',
  'narrowBridge',
  'washedOutRoad',
  'washedOutBridge',
  'linkedBridgeJumps'
]);
const observedHazards = new Set();
for (let seed = 1; seed <= 256 && observedHazards.size < expectedHazards.size; seed++) {
  road.reset(seed);
  for (const piece of road.pieces) observedHazards.add(piece.type);
}
assert.deepEqual([...observedHazards].sort(), [...expectedHazards].sort(),
  'all five road hazard types can be selected by the mile-2 test scheduler');

road.reset(rockSeed);
const zones = road.getPathZones();
assert.ok(zones.length >= 1, 'the mile-2 test scheduler creates a road hazard preview');
assert.equal(zones.length, road.pieces.length);
for (const piece of road.pieces) {
  assert.ok(piece.warningZ >= testStart,
    'temporary live-test hazards begin at or after mile 2');
  assert.equal(piece.warningZ % CONFIG.ROAD.SEGMENT_LENGTH, 0,
    'each piece starts on a recycled road-segment boundary');
  assert.equal(piece.zoneEndZ % CONFIG.ROAD.SEGMENT_LENGTH, 0,
    'each piece ends on a recycled road-segment boundary');
  assert.ok(scene.children.includes(piece.group));
  assert.ok(piece.data.hazardLength > 0);
  assertNoMarkerInRanges(piece.warningZ,
    piece.data.markerRanges || piece.data.hazardRanges || [{
      start: piece.data.hazardStartZ,
      end: piece.data.hazardEndZ
    }]);
  let hasReplacementAsphalt = false;
  piece.group.traverse(node => {
    if (node.name === 'bump-jump-road-surface') hasReplacementAsphalt = true;
  });
  assert.equal(hasReplacementAsphalt, false,
    'road hazards reuse the shared asphalt or replace it only with designed bridge/gap geometry');
}

// Verify the shared coordinate helpers flatten only the configured Bump & Jump zones.
const firstPiece = road.pieces[0];
const originalX = roadXBase(firstPiece.warningZ);
const originalY = roadYBase(firstPiece.warningZ);
setBumpJumpRoadPathZones(zones);
const centerSampleZ = firstPiece.warningZ +
  (firstPiece.zoneEndZ - firstPiece.warningZ) / 2;
approx(roadX(centerSampleZ), originalX);
approx(roadY(centerSampleZ), originalY);
const transitionStart = firstPiece.warningZ - zones[0].transitionLength;
approx(roadX(transitionStart), roadXBase(transitionStart));
approx(roadY(transitionStart), roadYBase(transitionStart));
const afterTransition = firstPiece.zoneEndZ + zones[0].transitionLength;
approx(roadX(afterTransition), roadXBase(afterTransition));
approx(roadY(afterTransition), roadYBase(afterTransition));
setBumpJumpRoadPathZones([]);
approx(roadX(centerSampleZ), roadXBase(centerSampleZ));
approx(roadY(centerSampleZ), roadYBase(centerSampleZ));

// A rock intersecting the player's swept body is lethal; sufficient jump height clears it.
const rockPiece = road.pieces.find(piece => piece.type === 'rockField');
assert.ok(rockPiece);
const layout = rockPiece.data;
assert.ok(layout.obstacles.length > 0);
assert.ok(layout.hazardStartZ - layout.warningZ >= 3 * metrics.u);
assert.ok(layout.hazardLength >= metrics.rockMinLength - 1e-7);
assert.ok(layout.hazardLength <= metrics.rockMaxLength + 1e-7);
assert.ok(layout.clearWidth >= Math.max(metrics.roadWidth * 0.42, metrics.carWidth * 1.5));
assert.ok(layout.runout >= metrics.u);
for (const rockItem of layout.obstacles) {
  assert.ok(rockItem.z >= layout.hazardStartZ && rockItem.z <= layout.hazardEndZ);
  const clearCenter = sampleClearPathCenter(layout.clearPathPoints, rockItem.z);
  assert.ok(Math.abs(rockItem.x - clearCenter) >=
    layout.clearWidth / 2 + rockItem.radius + 0.30 - 1e-7);
}
const targetRock = layout.obstacles[Math.floor(layout.obstacles.length / 2)];
assert.ok(targetRock);
const targetZ = rockPiece.warningZ + targetRock.z;
const collision = road.update({
  distance: targetZ,
  previousDistance: targetZ,
  lateral: targetRock.x,
  previousLateral: targetRock.x,
  jumpHeight: 0
});
assert.equal(collision.collision, true);
const jumped = road.update({
  distance: targetZ,
  previousDistance: targetZ,
  lateral: targetRock.x,
  previousLateral: targetRock.x,
  jumpHeight: 10,
  jumping: true
});
assert.equal(jumped.collision, false);

// A semi that clears before the field and a pursuer in the clear corridor do not suppress it.
road.reset(rockSeed);
const clearPiece = road.pieces.find(piece => piece.type === 'rockField');
const approachingSemi = {
  bumpJumpActive: true,
  bumpJumpDestroyed: false,
  z: clearPiece.hazardStartZ - 180,
  halfLength: 11
};
road.update({
  distance: clearPiece.warningZ,
  previousDistance: clearPiece.warningZ - 1,
  lateral: 0,
  previousLateral: 0,
  enemies: [approachingSemi]
});
const timeToHazard = (clearPiece.hazardStartZ - clearPiece.warningZ) / metrics.vMax;
approachingSemi.z += CONFIG.CAR.MAX_SPEED *
  CONFIG.BUMP_JUMP.ENEMIES.SEMI_SPEED_FRACTION * timeToHazard;
assert.ok(approachingSemi.z + approachingSemi.halfLength < clearPiece.hazardStartZ);
road.update({
  distance: clearPiece.hazardStartZ - 1,
  previousDistance: clearPiece.hazardStartZ - 2,
  lateral: 0,
  previousLateral: 0,
  enemies: [approachingSemi]
});
assert.equal(clearPiece.suppressed, false);

road.reset(rockSeed);
const corridorPiece = road.pieces.find(piece => piece.type === 'rockField');
const corridorZ = corridorPiece.warningZ + corridorPiece.data.hazardStartZ + 15;
const corridorEnemy = {
  bumpJumpActive: true,
  bumpJumpDestroyed: false,
  z: corridorZ,
  lane: sampleClearPathCenter(
    corridorPiece.data.clearPathPoints,
    corridorZ - corridorPiece.warningZ
  ),
  halfLength: 10,
  halfWidth: 1.2
};
road.update({
  distance: corridorPiece.warningZ - 200,
  previousDistance: corridorPiece.warningZ - 201,
  lateral: 0,
  previousLateral: 0,
  enemies: [corridorEnemy]
});
assert.equal(corridorPiece.suppressed, false,
  'a pursuer in the clear corridor does not suppress the rock field');

// A vehicle whose footprint overlaps an actual boulder suppresses that field's decorations.
road.reset(rockSeed);
const conflictPiece = road.pieces.find(piece => piece.type === 'rockField');
const conflictRock = conflictPiece.data.obstacles[0];
const conflict = {
  bumpJumpActive: true,
  bumpJumpDestroyed: false,
  z: conflictPiece.warningZ + conflictRock.z,
  lane: conflictRock.x,
  halfLength: 10,
  halfWidth: 0.6
};
road.update({
  distance: conflictPiece.warningZ - 200,
  previousDistance: conflictPiece.warningZ - 201,
  lateral: 0,
  previousLateral: 0,
  enemies: [conflict]
});
assert.equal(conflictPiece.suppressed, true);
assert.equal(conflictPiece.data.warningGroup.visible, false);
assert.equal(conflictPiece.data.obstacleMesh.visible, false);
assert.equal(conflictPiece.data.clearGuides.visible, false);

// The bridge and gap hazard collision rules are checked without NPC interference.
const manualRoad = new BumpJumpRoadSystem(scene);
function installManualPiece(type, group) {
  manualRoad.clear();
  manualRoad.metrics = metrics;
  manualRoad.random = null;
  manualRoad.addPiece(type, 0, group);
  return manualRoad.pieces[0];
}

let manualPiece = installManualPiece(
  'narrowBridge', createNarrowBridgePiece({ metrics, seed: 201 })
);
let bridgeMid = (manualPiece.data.bridgeStartZ + manualPiece.data.bridgeEndZ) / 2;
let bridgeFatal = manualRoad.update({
  distance: bridgeMid, previousDistance: bridgeMid,
  lateral: manualPiece.data.bridgeWidth / 2 + 2,
  previousLateral: manualPiece.data.bridgeWidth / 2 + 2
});
assert.equal(bridgeFatal.collision, true,
  'leaving the narrow bridge deck is lethal');
let bridgeSafe = manualRoad.update({
  distance: bridgeMid, previousDistance: bridgeMid,
  lateral: 0, previousLateral: 0
});
assert.equal(bridgeSafe.collision, false);

manualPiece = installManualPiece(
  'washedOutRoad', createWashedOutRoadPiece({ metrics, seed: 202 })
);
let sideGapMid = (manualPiece.data.gapStartZ + manualPiece.data.gapEndZ) / 2;
let sideGapFatal = manualRoad.update({
  distance: sideGapMid, previousDistance: sideGapMid,
  lateral: 0, previousLateral: 0
});
assert.equal(sideGapFatal.collision, true,
  'the washed-out road gap is lethal away from its side bridge');
let sideGapSafe = manualRoad.update({
  distance: sideGapMid, previousDistance: sideGapMid,
  lateral: manualPiece.data.sideBridgeCenterX,
  previousLateral: manualPiece.data.sideBridgeCenterX
});
assert.equal(sideGapSafe.collision, false,
  'the side bridge provides a no-jump route');

manualPiece = installManualPiece(
  'washedOutBridge', createWashedOutBridgePiece({ metrics, seed: 203 })
);
const singleGap = manualPiece.data.gaps[0];
const singleGapMid = (singleGap.startZ + singleGap.endZ) / 2;
const unjumpedGap = manualRoad.update({
  distance: singleGapMid, previousDistance: singleGapMid,
  lateral: 0, previousLateral: 0
});
assert.equal(unjumpedGap.collision, true,
  'the washed-out bridge requires a jump');
const clearedGap = manualRoad.update({
  distance: singleGapMid, previousDistance: singleGapMid,
  lateral: 0, previousLateral: 0,
  jumping: true, jumpHeight: 10
});
assert.equal(clearedGap.collision, false);

manualPiece = installManualPiece(
  'linkedBridgeJumps', createLinkedBridgeJumpsPiece({ metrics, seed: 204 })
);
assert.equal(manualPiece.data.gaps.length, 2);
const linkedGapMid = (manualPiece.data.gaps[0].startZ +
  manualPiece.data.gaps[0].endZ) / 2;
const linkedUnjumped = manualRoad.update({
  distance: linkedGapMid, previousDistance: linkedGapMid,
  lateral: 0, previousLateral: 0
});
assert.equal(linkedUnjumped.collision, true);
const linkedJumped = manualRoad.update({
  distance: linkedGapMid, previousDistance: linkedGapMid,
  lateral: 0, previousLateral: 0,
  jumping: true, jumpHeight: 10
});
assert.equal(linkedJumped.collision, false);

// Identical run seeds produce identical event order and layouts.
road.reset(rockSeed);
const firstSchedule = road.pieces.map(piece => ({
  type: piece.type,
  warningZ: piece.warningZ,
  hazardRanges: piece.data.hazardRanges,
  obstacles: piece.data.obstacles || null,
  gaps: piece.data.gaps || null
}));
road.reset(rockSeed);
const secondSchedule = road.pieces.map(piece => ({
  type: piece.type,
  warningZ: piece.warningZ,
  hazardRanges: piece.data.hazardRanges,
  obstacles: piece.data.obstacles || null,
  gaps: piece.data.gaps || null
}));
assert.deepEqual(secondSchedule, firstSchedule,
  'the same run seed reproduces the same hazard schedule and geometry');

manualRoad.clear();
road.clear();
setBumpJumpRoadPathZones([]);
assert.equal(road.pieces.length, 0);
assert.equal(road.pathZones.length, 0);
assert.equal(scene.children.length, 0);

console.log('Bump & Jump road-system checks passed.');
