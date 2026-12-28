import assert from 'node:assert/strict';
import * as THREE from '../vendor/three.module.js';
import { CONFIG } from '../src/config.js';
import {
  BumpJumpRoadSystem,
  getBumpJumpRoadRuntimeMetrics
} from '../src/bump-jump/BumpJumpRoadSystem.js';
import {
  getRoadHazardRouteTarget,
  getSemiRoadHazardStopZ
} from '../src/bump-jump/EnemyField.js';
import { BumpJumpController } from '../src/bump-jump/JumpController.js';
import { BumpJumpInteractions } from '../src/bump-jump/JumpInteractions.js';
import { getRoadHazardTier } from '../src/bump-jump/RoadHazardPlanner.js';
import {
  createRockFieldPiece,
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
  isBumpJumpRoadFrameActive,
  sampleRoadFrame,
  sampleRoadPoint,
  clearBumpJumpMountainPath,
  setBumpJumpRoadPathZones
} from '../src/track.js';

const approx = (actual, expected, tolerance = 1e-7) =>
  assert.ok(Math.abs(actual - expected) <= tolerance, actual + ' != ' + expected);

const sharedFrame = sampleRoadFrame(1200);
const sharedPoint = sampleRoadPoint(1200, 4, 1.2);
approx(sharedPoint.x, sharedFrame.x + sharedFrame.lateralX * 4 + sharedFrame.upX * 1.2);
approx(sharedPoint.y, sharedFrame.y + sharedFrame.lateralY * 4 + sharedFrame.upY * 1.2);
approx(sharedPoint.z, sharedFrame.z + sharedFrame.lateralZ * 4 + sharedFrame.upZ * 1.2);
assert.equal(isBumpJumpRoadFrameActive(), false,
  'Cup and Endless use the shared 3D road frame outside Bump & Jump');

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
  snowOverlay: { visible: false },
  shoulder: { visible: true },
  strips: { visible: true },
  edge: { visible: true },
  dashes: { visible: true },
  barrier: { visible: true },
  barrierPosts: { visible: true }
};
Track.prototype.updateBumpJumpRoadPieceVisibility.call({
  theme: 4,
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
assert.equal(detailSegment.snowOverlay.visible, true,
  'Snow road coating remains on intact road rows around a localized open-road cutout');
for (const name of ['shoulder', 'strips', 'edge', 'dashes', 'barrier', 'barrierPosts']) {
  assert.equal(detailSegment[name].visible, false,
    name + ' are hidden across an open road gap');
}
Track.prototype.updateBumpJumpRoadPieceVisibility.call({
  theme: 4,
  bumpJumpRoadZones: [{
    warningZ: 0, zoneEndZ: 120, replaceRoadSurface: true,
    openRoadRanges: [], replaceSurfaceRanges: [], openEdgeRanges: []
  }]
}, detailSegment);
assert.equal(detailSegment.roadMesh.visible, false);
assert.equal(detailSegment.snowOverlay.visible, false,
  'Snow coating never covers a fully replaced bridge or hazard road surface');
Track.prototype.updateBumpJumpRoadPieceVisibility.call({
  theme: 4,
  bumpJumpRoadZones: []
}, detailSegment);
for (const name of ['roadMesh', 'shoulder', 'strips', 'edge', 'dashes', 'barrier', 'barrierPosts']) {
  assert.equal(detailSegment[name].visible, true,
    name + ' remains visible when no Bump & Jump hazard is active');
}
assert.equal(detailSegment.snowOverlay.visible, true,
  'Snow coating returns when the replacement hazard is cleared');
Track.prototype.updateBumpJumpRoadPieceVisibility.call({
  theme: 2,
  bumpJumpRoadZones: []
}, detailSegment);
assert.equal(detailSegment.snowOverlay.visible, false,
  'Snow road coating remains disabled in non-Snow environments');

const stageFour = CONFIG.BUMP_JUMP.LEVELS.find(
  level => level.id === 'stage-4'
);
assert.ok(stageFour, 'Stage 4 difficulty boundary exists');
const testStart = metrics.vMax *
  CONFIG.BUMP_JUMP.DIFFICULTY_MAX_SECONDS * stageFour.startProgress;
const stageFourTier = getRoadHazardTier(
  Math.min(10, 1 + Math.floor(testStart / CONFIG.GAME.GAME_UNITS_PER_MILE))
);
assert.ok(stageFourTier);
assert.equal(stageFourTier.weights.linkedBridgeJumps, 0,
  'linked bridge jumps remain locked until Stage 7');
assert.ok(getRoadHazardTier(7).weights.linkedBridgeJumps > 0,
  'linked bridge jumps unlock at Stage 7');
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

// Stage 4's normal weighted tier includes the first four hazards.
// Linked bridge jumps retain their existing Stage 7 unlock.
const expectedHazards = new Set([
  'rockField',
  'narrowBridge',
  'washedOutRoad',
  'washedOutBridge'
]);
const observedHazards = new Set();
for (let seed = 1; seed <= 256 && observedHazards.size < expectedHazards.size; seed++) {
  road.reset(seed);
  for (const piece of road.pieces) observedHazards.add(piece.type);
}
assert.deepEqual([...observedHazards].sort(), [...expectedHazards].sort(),
  'all four Stage 4 hazard types can be selected by the production scheduler');

road.reset(rockSeed);
const zones = road.getPathZones();
assert.ok(zones.length >= 1, 'the Stage 4 scheduler creates a road hazard preview');
assert.equal(zones.length, road.pieces.length);
for (const piece of road.pieces) {
  assert.ok(piece.warningZ >= testStart,
    'production hazards begin at or after the Stage 4 progress boundary');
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
assert.equal(isBumpJumpRoadFrameActive(), true,
  'Bump & Jump activates its isolated legacy road frame');
const legacyRoadFrame = sampleRoadFrame(firstPiece.warningZ + 30);
assert.equal(legacyRoadFrame.tangentY, 0);
assert.equal(legacyRoadFrame.upY, 1);
const legacyRoadPoint = sampleRoadPoint(firstPiece.warningZ + 30, 2, 1.5);
approx(legacyRoadPoint.y, roadY(firstPiece.warningZ + 30) + 1.5);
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
clearBumpJumpMountainPath();
assert.equal(isBumpJumpRoadFrameActive(), false,
  'clearing Bump & Jump zones restores the shared 3D route frame');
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

// NPCs never suppress a road hazard. Semis receive a physical stop target
// before the first hazard; pursuing vehicles receive the authored safe route.
road.reset(rockSeed);
const clearPiece = road.pieces.find(piece => piece.type === 'rockField');
const approachingSemi = {
  vehicleType: 'semi',
  z: clearPiece.warningZ - 100,
  speed: CONFIG.CAR.MAX_SPEED * CONFIG.BUMP_JUMP.ENEMIES.SEMI_SPEED_FRACTION,
  halfLength: 11,
  halfWidth: 1.56
};
approx(
  getSemiRoadHazardStopZ(approachingSemi, road.getNpcHazards()),
  clearPiece.hazardStartZ - approachingSemi.halfLength - 3
);
const routeTarget = getRoadHazardRouteTarget(
  { z: clearPiece.warningZ - 200, speed: 50, halfLength: 2 },
  [clearPiece]
);
assert.ok(routeTarget);
approx(routeTarget.lane, clearPiece.data.clearPathPoints[0].centerX);

// A pursuer already in the clear rock corridor survives without changing the road.
road.reset(rockSeed);
const corridorPiece = road.pieces.find(piece => piece.type === 'rockField');
const corridorZ = corridorPiece.warningZ + corridorPiece.data.hazardStartZ + 15;
const corridorEnemy = {
  bumpJumpActive: true,
  bumpJumpDestroyed: false,
  vehicleType: 'sedan',
  z: corridorZ,
  lane: sampleClearPathCenter(
    corridorPiece.data.clearPathPoints,
    corridorZ - corridorPiece.warningZ
  ),
  halfLength: 2.2,
  halfWidth: 1.15
};
road.update({
  distance: corridorPiece.warningZ - 200,
  previousDistance: corridorPiece.warningZ - 201,
  lateral: 0,
  previousLateral: 0,
  jumping: true,
  jumpHeight: 10,
  enemies: [corridorEnemy]
});
assert.equal(corridorEnemy.bumpJumpDestroyed, false);
assert.equal(corridorPiece.suppressed, false,
  'a jumping player or an NPC in the clear corridor cannot turn the hazard into asphalt');

// A pursuer that misses the rock corridor dies, while the road hazard remains visible.
road.reset(rockSeed);
const conflictPiece = road.pieces.find(piece => piece.type === 'rockField');
const conflictRock = conflictPiece.data.obstacles[0];
const conflict = {
  bumpJumpActive: true,
  bumpJumpDestroyed: false,
  vehicleType: 'sedan',
  z: conflictPiece.warningZ + conflictRock.z,
  lane: conflictRock.x,
  halfLength: 2.2,
  halfWidth: 1.15,
  model: { visible: true }
};
road.update({
  distance: conflictPiece.warningZ - 200,
  previousDistance: conflictPiece.warningZ - 201,
  lateral: 0,
  previousLateral: 0,
  jumping: true,
  jumpHeight: 10,
  enemies: [conflict]
});
assert.equal(conflict.bumpJumpDestroyed, true);
assert.equal(conflict.bumpJumpActive, false);
assert.equal(conflict.bumpJumpRoadHazardDestroyed, true);
assert.equal(conflict.model.visible, false);
assert.equal(conflictPiece.suppressed, false);
assert.equal(conflictPiece.data.warningGroup.visible, true);
assert.equal(conflictPiece.data.obstacleMesh.visible, true);
assert.equal(conflictPiece.data.clearGuides.visible, true);

// The bridge and gap hazard collision rules are checked without NPC interference.
const manualRoad = new BumpJumpRoadSystem(scene);
function installManualPiece(type, group) {
  manualRoad.clear();
  manualRoad.metrics = metrics;
  manualRoad.random = null;
  manualRoad.addPiece(type, 0, group);
  return manualRoad.pieces[0];
}
let manualPiece;

const manualRock = installManualPiece(
  'rockField',
  createRockFieldPiece({ metrics, seed: 205 })
);
const manualRoute = getRoadHazardRouteTarget(
  { z: -200, speed: 50, halfLength: 2 },
  [manualRock]
);
assert.ok(manualRoute);
approx(manualRoute.lane, manualRock.data.clearPathPoints[0].centerX);

manualPiece = installManualPiece(
  'narrowBridge', createNarrowBridgePiece({ metrics, seed: 206 })
);
const bridgeRoute = getRoadHazardRouteTarget(
  { z: -200, speed: 50, halfLength: 2 },
  [manualPiece]
);
approx(bridgeRoute.lane, manualPiece.data.centerX);

manualPiece = installManualPiece(
  'washedOutRoad', createWashedOutRoadPiece({ metrics, seed: 207 })
);
const sideBridgeRoute = getRoadHazardRouteTarget(
  { z: -200, speed: 50, halfLength: 2 },
  [manualPiece]
);
approx(sideBridgeRoute.lane, manualPiece.data.sideBridgeCenterX);

manualPiece = installManualPiece(
  'washedOutBridge', createWashedOutBridgePiece({ metrics, seed: 208 })
);
assert.equal(getRoadHazardRouteTarget(
  { z: -200, speed: 50, halfLength: 2 },
  [manualPiece]
), null, 'a required-jump gap has no ground route for an NPC');

const gap = manualPiece.data.gaps[0];
const tooLateJump = manualRoad.update({
  distance: (gap.startZ + gap.endZ) / 2,
  previousDistance: (gap.startZ + gap.endZ) / 2,
  lateral: 0,
  previousLateral: 0,
  jumping: true,
  jumpHeight: 0.5
});
assert.equal(tooLateJump.collision, true,
  'a jump that has not risen clear before the gap remains fatal');
const gapEnemy = {
  bumpJumpActive: true,
  bumpJumpDestroyed: false,
  vehicleType: 'sedan',
  z: (gap.startZ + gap.endZ) / 2,
  lane: 0,
  halfLength: 2.2,
  halfWidth: 1.15,
  model: { visible: true }
};
manualRoad.update({
  distance: -100, previousDistance: -101,
  lateral: 0, previousLateral: 0,
  enemies: [gapEnemy]
});
assert.equal(gapEnemy.bumpJumpDestroyed, true,
  'an NPC that reaches a jump-only gap is destroyed');

// Semis are deliberately held at jump-only gaps rather than destroyed.
const semiAtGap = {
  bumpJumpActive: true,
  bumpJumpDestroyed: false,
  vehicleType: 'semi',
  z: (gap.startZ + gap.endZ) / 2,
  lane: 0,
  halfLength: 11,
  halfWidth: 1.56
};
manualRoad.update({
  distance: -100, previousDistance: -101,
  lateral: 0, previousLateral: 0,
  enemies: [semiAtGap]
});
assert.equal(semiAtGap.bumpJumpDestroyed, false,
  'a semi is not destroyed by a hazard it must stop before');

// NPCs that miss the narrow bridge or side route are destroyed at the hazard.
manualPiece = installManualPiece(
  'narrowBridge', createNarrowBridgePiece({ metrics, seed: 209 })
);
const bridgeMidpoint = (manualPiece.data.bridgeStartZ +
  manualPiece.data.bridgeEndZ) / 2;
const bridgeMiss = {
  bumpJumpActive: true,
  bumpJumpDestroyed: false,
  vehicleType: 'box-truck',
  z: bridgeMidpoint,
  lane: manualPiece.data.bridgeWidth / 2 + 2,
  halfLength: 3.73,
  halfWidth: 1.37
};
manualRoad.update({
  distance: -100, previousDistance: -101,
  lateral: 0, previousLateral: 0,
  enemies: [bridgeMiss]
});
assert.equal(bridgeMiss.bumpJumpDestroyed, true,
  'a bumper NPC leaving the narrow bridge deck is destroyed');

manualPiece = installManualPiece(
  'washedOutRoad', createWashedOutRoadPiece({ metrics, seed: 210 })
);
const sideRouteMiss = {
  bumpJumpActive: true,
  bumpJumpDestroyed: false,
  vehicleType: 'sedan',
  z: (manualPiece.data.gapStartZ + manualPiece.data.gapEndZ) / 2,
  lane: 0,
  halfLength: 2.2,
  halfWidth: 1.15
};
manualRoad.update({
  distance: -100, previousDistance: -101,
  lateral: 0, previousLateral: 0,
  enemies: [sideRouteMiss]
});
assert.equal(sideRouteMiss.bumpJumpDestroyed, true,
  'a bumper NPC that misses the side bridge is destroyed');

manualPiece = installManualPiece(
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

// A second jump-button press during ascent is ignored and the arc continues.
const noCancelController = new BumpJumpController();
noCancelController.update(1 / 60, 40, true);
noCancelController.update(1 / 60, 40, false);
const risingMotion = noCancelController.update(0.10, 40, false);
assert.equal(risingMotion.phase, 'rise');
assert.equal(risingMotion.peakReached, false);
const heightBeforeRepress = risingMotion.height;
const ignoredRepress = noCancelController.update(1 / 60, 40, true);
assert.equal(ignoredRepress.phase, 'rise');
assert.equal(ignoredRepress.forcedDrop, false);
assert.ok(ignoredRepress.height > heightBeforeRepress,
  'a second press cannot force an early descent');
assert.equal(ignoredRepress.inAir, true);

const peakDropController = new BumpJumpController();
peakDropController.update(1 / 60, 40, true);
peakDropController.update(1 / 60, 40, false);
let peakMotion = null;
for (let i = 0; i < 60; i++) {
  peakMotion = peakDropController.update(1 / 60, 40, false);
  if (peakMotion.peakReached) break;
}
assert.equal(peakMotion.peakReached, true, 'the full jump apex is recorded');
const peakHeight = peakMotion.height;
peakMotion = peakDropController.update(1 / 60, 40, true);
assert.equal(peakMotion.phase, 'fall');
assert.equal(peakMotion.peakReached, true);
assert.equal(peakMotion.forcedDrop, false);
assert.ok(peakMotion.height < peakHeight,
  'a second press after the peak does not change the natural descent');

// Stomps remain unavailable before the apex and possible during the real descent.
function makeContactPair() {
  const player = {
    z: 0, prevZ: 0, lane: 0, prevLane: 0,
    halfLength: 2.2, halfWidth: 1.07
  };
  const enemy = {
    bumpJumpActive: true, bumpJumpDestroyed: false,
    z: 0, prevZ: 0, lane: 0, prevLane: 0,
    halfLength: 2.2, halfWidth: 1.15, vehicleHeight: 1.4
  };
  return { player, enemy };
}
let pair = makeContactPair();
new BumpJumpInteractions().update({
  jumpMotion: {
    launched: true, inAir: true, phase: 'rise',
    height: 1, peakReached: false
  },
  previousHeight: 2,
  player: pair.player,
  enemies: [pair.enemy]
});
assert.equal(pair.enemy.bumpJumpDestroyed, false,
  'a pre-apex rise cannot kill an NPC');

pair = makeContactPair();
new BumpJumpInteractions().update({
  jumpMotion: {
    launched: true, inAir: true, phase: 'fall',
    height: 1, peakReached: true
  },
  previousHeight: 2,
  player: pair.player,
  enemies: [pair.enemy]
});
assert.equal(pair.enemy.bumpJumpDestroyed, true,
  'a stomp remains possible after the jump reached peak height');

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
