import assert from 'node:assert/strict';
import * as THREE from '../vendor/three.module.js';
import { CONFIG } from '../src/config.js';
import { BumpJumpRoadSystem, getBumpJumpRoadRuntimeMetrics } from '../src/bump-jump/BumpJumpRoadSystem.js';
import { sampleClearPathCenter } from '../src/bump-jump/RoadPieces.js';
import {
  roadX,
  roadXBase,
  roadY,
  roadYBase,
  setBumpJumpRoadPathZones
} from '../src/track.js';

const approx = (actual, expected, tolerance = 1e-7) =>
  assert.ok(Math.abs(actual - expected) <= tolerance, actual + ' != ' + expected);

const metrics = getBumpJumpRoadRuntimeMetrics();
assert.equal(metrics.vMax, CONFIG.CAR.MAX_SPEED);
assert.equal(metrics.u, CONFIG.CAR.MAX_SPEED);
assert.equal(metrics.jMin, CONFIG.BUMP_JUMP.JUMP.MIN_SPEED);
assert.equal(metrics.airTime, CONFIG.BUMP_JUMP.JUMP.DURATION_SECONDS);
assert.ok(metrics.accelerationDistance > 0);
assert.ok(metrics.laneChangeDistance > 0);

const testMile = 2;
const testMileDistance = testMile * CONFIG.GAME.GAME_UNITS_PER_MILE;
const expectedWarningZ = Math.ceil(
  ((testMile + 0.68) * CONFIG.GAME.GAME_UNITS_PER_MILE) /
    CONFIG.ROAD.SEGMENT_LENGTH
) * CONFIG.ROAD.SEGMENT_LENGTH;
const seed = 0x51a7e;

const scene = new THREE.Scene();
const road = new BumpJumpRoadSystem(scene);
const zones = road.reset(seed);
assert.equal(zones.length, 1, 'the first integrated run contains one rock-field preview');
assert.equal(road.pieces.length, 1);

const piece = road.pieces[0];
const layout = piece.data;
assert.equal(piece.type, 'rockField');
assert.equal(piece.warningZ, expectedWarningZ,
  'temporary test warning is placed late in mile 2, clear of the mile-2 semi spawn');
assert.equal(piece.warningZ % CONFIG.ROAD.SEGMENT_LENGTH, 0,
  'the piece begins on a recycled road-segment boundary');
assert.equal(piece.zoneEndZ % CONFIG.ROAD.SEGMENT_LENGTH, 0,
  'the piece ends on a recycled road-segment boundary');
assert.ok(piece.hazardStartZ - piece.warningZ >= 3 * metrics.u);
assert.ok(layout.hazardLength >= metrics.rockMinLength - 1e-7);
assert.ok(layout.hazardLength <= metrics.rockMaxLength + 1e-7);
assert.ok(layout.clearWidth >= Math.max(metrics.roadWidth * 0.42, metrics.carWidth * 1.5));
assert.ok(layout.runout >= metrics.u);
assert.equal(piece.group.position.x, roadXBase(piece.warningZ));
approx(piece.group.position.y,
  roadYBase(piece.warningZ) + CONFIG.ROAD.SURFACE_HALF_THICKNESS);
assert.ok(scene.children.includes(piece.group));
let hasReplacementAsphalt = false;
piece.group.traverse(node => {
  if (node.name === 'bump-jump-road-surface') hasReplacementAsphalt = true;
});
assert.equal(hasReplacementAsphalt, false,
  'rock fields reuse the shared asphalt instead of introducing a differently tinted surface');

for (const rockItem of layout.obstacles) {
  assert.ok(rockItem.z >= layout.hazardStartZ && rockItem.z <= layout.hazardEndZ);
  const clearCenter = sampleClearPathCenter(layout.clearPathPoints, rockItem.z);
  assert.ok(Math.abs(rockItem.x - clearCenter) >=
    layout.clearWidth / 2 + rockItem.radius + 0.30 - 1e-7);
}

const thirdMileMarker = 3 * CONFIG.GAME.GAME_UNITS_PER_MILE;
assert.ok(piece.hazardEndZ < thirdMileMarker,
  'the third-mile marker is beyond the rock hazard');
assert.ok(piece.zoneEndZ > thirdMileMarker,
  'the third-mile marker lies in the clear runout, not inside the hazard');

// Verify the shared coordinate helpers flatten only the configured Bump & Jump zone.
const originalX = roadXBase(piece.warningZ);
const originalY = roadYBase(piece.warningZ);
setBumpJumpRoadPathZones(zones);
const centerSampleZ = piece.warningZ + (piece.zoneEndZ - piece.warningZ) / 2;
approx(roadX(centerSampleZ), originalX);
approx(roadY(centerSampleZ), originalY);
const transitionStart = piece.warningZ - zones[0].transitionLength;
approx(roadX(transitionStart), roadXBase(transitionStart));
approx(roadY(transitionStart), roadYBase(transitionStart));
const afterTransition = piece.zoneEndZ + zones[0].transitionLength;
approx(roadX(afterTransition), roadXBase(afterTransition));
approx(roadY(afterTransition), roadYBase(afterTransition));
setBumpJumpRoadPathZones([]);
approx(roadX(centerSampleZ), roadXBase(centerSampleZ));
approx(roadY(centerSampleZ), roadYBase(centerSampleZ));

// A rock intersecting the player's swept body is lethal; sufficient jump height clears it.
const targetRock = layout.obstacles[Math.floor(layout.obstacles.length / 2)];
assert.ok(targetRock);
const targetZ = piece.warningZ + targetRock.z;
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
  jumpHeight: 10
});
assert.equal(jumped.collision, false);

// A nearby vehicle that remains before the hazard must not suppress the field.
road.reset(seed);
const clearPiece = road.pieces[0];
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
assert.ok(approachingSemi.z + approachingSemi.halfLength < clearPiece.hazardStartZ,
  'the semi clears the hazard boundary before the player arrives');
road.update({
  distance: clearPiece.hazardStartZ - 1,
  previousDistance: clearPiece.hazardStartZ - 2,
  lateral: 0,
  previousLateral: 0,
  enemies: [approachingSemi]
});
assert.equal(clearPiece.suppressed, false,
  'a semi that clears the hazard before the player reaches it does not suppress the field');

// A pursuer at the same distance but inside the designated clear corridor
// must not hide a rock field; the current lane does not intersect any boulder.
road.reset(seed);
const corridorPiece = road.pieces[0];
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
  'a pursuer in the clear corridor does not suppress the road hazard');

// Existing traffic/debris in the field suppresses its boulders when it actually
// occupies a boulder footprint.
road.reset(seed);
const conflictPiece = road.pieces[0];
const conflictRock = targetRock;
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
assert.equal(conflictPiece.group.visible, true);
assert.equal(conflictPiece.data.warningGroup.visible, false);
assert.equal(conflictPiece.data.obstacleMesh.visible, false);
assert.equal(conflictPiece.data.clearGuides.visible, false);
assert.equal(conflictPiece.group.visible, true,
  'suppression hides only the rock-field decorations, not the shared Track road');

const firstLayout = road.pieces[0].data.obstacles.map(item => ({ ...item }));
const firstWarning = road.pieces[0].warningZ;
road.reset(seed);
assert.equal(road.pieces[0].warningZ, firstWarning);
assert.deepEqual(road.pieces[0].data.obstacles, firstLayout,
  'the same run seed produces the same road layout');

road.clear();
assert.equal(road.pieces.length, 0);
assert.equal(road.pathZones.length, 0);
assert.equal(scene.children.length, 0);

console.log('Bump & Jump road-system checks passed.');
