import assert from 'node:assert/strict';
import * as THREE from '../vendor/three.module.js';
import { CONFIG } from '../src/config.js';
import {
  createOpenRoadPiece,
  createRockFieldPiece,
  sampleClearPathCenter
} from '../src/bump-jump/RoadPieces.js';
import { createSeededRandom, deriveRoadRuntimeMetrics } from '../src/bump-jump/RoadHazardPlanner.js';

const metrics = deriveRoadRuntimeMetrics({
  maxSpeed: 76,
  airTime: 2.96,
  minJumpSpeed: 25,
  roadWidth: 22,
  carWidth: 2.15,
  accelerationDistance: 9.19,
  laneChangeDistance: 43.58
});

function approx(actual, expected, tolerance = 1e-7) {
  assert.ok(Math.abs(actual - expected) <= tolerance, actual + ' != ' + expected);
}

const openLength = metrics.u * 5;
const openRoad = createOpenRoadPiece({ length: openLength, roadWidth: metrics.roadWidth });
assert.equal(openRoad.userData.roadPiece.type, 'openRoad');
assert.equal(openRoad.userData.roadPiece.length, openLength);
assert.equal(openRoad.userData.roadPiece.fullWidthAtStart, true);
assert.equal(openRoad.userData.roadPiece.fullWidthAtEnd, true);
const openSurface = openRoad.children.find(child => child.name === 'bump-jump-road-surface');
assert.ok(openSurface, 'open-road surface is present');
openSurface.geometry.computeBoundingBox();
approx(openSurface.geometry.boundingBox.min.x, -metrics.roadWidth / 2);
approx(openSurface.geometry.boundingBox.max.x, metrics.roadWidth / 2);
approx(openSurface.geometry.boundingBox.min.z, -openLength / 2);
approx(openSurface.geometry.boundingBox.max.z, openLength / 2);

const options = {
  metrics,
  seed: 0x51a7e,
  laneWidth: 4.5
};
const first = createRockFieldPiece(options);
const second = createRockFieldPiece(options);
const layout = first.userData.roadPiece;
const secondLayout = second.userData.roadPiece;

assert.equal(layout.type, 'rockField');
assert.equal(layout.startsStraight && layout.endsStraight, true);
assert.equal(layout.startsFlat && layout.endsFlat, true);
assert.equal(layout.fullWidthAtStart && layout.fullWidthAtEnd, true);
assert.equal(layout.warningZ, 0);
assert.ok(layout.warningLead >= 3 * metrics.u);
assert.ok(layout.hazardStartZ - layout.warningZ >= 3 * metrics.u);
assert.ok(layout.hazardStartZ - layout.warningZ >= metrics.rockWarningLead);
assert.ok(layout.hazardLength >= metrics.rockMinLength);
assert.ok(layout.hazardLength <= metrics.rockMaxLength);
assert.ok(layout.runout >= metrics.u);
assert.equal(layout.zoneEndZ % CONFIG.ROAD.SEGMENT_LENGTH, 0);
approx(layout.clearWidth, secondLayout.clearWidth);
approx(layout.hazardLength, secondLayout.hazardLength);
assert.deepEqual(layout.clearPathPoints, secondLayout.clearPathPoints);
assert.deepEqual(layout.obstacles, secondLayout.obstacles);
assert.ok(layout.obstacles.length > 0, 'the rock field contains visible boulders');

const minimumClearWidth = Math.max(metrics.roadWidth * 0.42, metrics.carWidth * 1.5);
assert.ok(layout.clearWidth >= minimumClearWidth);
for (let i = 1; i < layout.clearPathPoints.length; i++) {
  const previous = layout.clearPathPoints[i - 1];
  const current = layout.clearPathPoints[i];
  assert.ok(current.z - previous.z <= metrics.maxClearLineShiftDistance + 1e-8,
    'clear line changes no faster than its allowed distance');
  assert.ok(Math.abs(current.centerX - previous.centerX) <= 4.5 + 1e-8,
    'clear line moves at most one lane per step');
}

for (const rock of layout.obstacles) {
  assert.ok(rock.z >= layout.hazardStartZ && rock.z <= layout.hazardEndZ);
  const center = sampleClearPathCenter(layout.clearPathPoints, rock.z);
  assert.ok(Math.abs(rock.x - center) >= layout.clearWidth / 2 + rock.radius + 0.30 - 1e-8,
    'no boulder intrudes into the clear driving corridor');
}

const seededA = createSeededRandom(123);
const seededB = createSeededRandom(123);
assert.deepEqual(
  Array.from({ length: 10 }, () => seededA()),
  Array.from({ length: 10 }, () => seededB())
);

const rockMesh = first.children.find(child => child.name === 'bump-jump-rock-field-obstacles');
assert.ok(rockMesh instanceof THREE.InstancedMesh);
assert.equal(rockMesh.count, layout.obstacles.length);
const roadSurface = first.children.find(child => child.name === 'bump-jump-road-surface');
assert.equal(roadSurface, undefined,
  'rock fields reuse the shared Track asphalt instead of drawing a differently tinted replacement');
const firstRock = layout.obstacles[0];
const firstRockMatrix = new THREE.Matrix4();
rockMesh.getMatrixAt(0, firstRockMatrix);
const firstRockPosition = new THREE.Vector3().setFromMatrixPosition(firstRockMatrix);
approx(firstRockPosition.y, firstRock.radius * firstRock.heightScale + 0.04);

assert.throws(() => createRockFieldPiece({
  metrics, seed: 1, length: metrics.rockMaxLength + 1
}), /outside its runtime limits/);
assert.throws(() => createRockFieldPiece({
  metrics, seed: 1, clearWidth: minimumClearWidth - 1
}), /outside its runtime limits/);

openRoad.traverse(node => {
  node.geometry?.dispose?.();
  if (node.material) {
    if (Array.isArray(node.material)) node.material.forEach(material => material.dispose());
    else node.material.dispose();
  }
});
first.traverse(node => {
  node.geometry?.dispose?.();
  if (node.material) {
    if (Array.isArray(node.material)) node.material.forEach(material => material.dispose());
    else node.material.dispose();
  }
});
second.traverse(node => {
  node.geometry?.dispose?.();
  if (node.material) {
    if (Array.isArray(node.material)) node.material.forEach(material => material.dispose());
    else node.material.dispose();
  }
});

console.log('Bump & Jump road-piece checks passed.');
