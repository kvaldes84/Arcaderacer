import assert from 'node:assert/strict';
import * as THREE from '../vendor/three.module.js';
import { CONFIG } from '../src/config.js';
import { BumpJumpRoadSystem } from '../src/bump-jump/BumpJumpRoadSystem.js';
import {
  createOpenRoadPiece,
  createRockFieldPiece,
  createNarrowBridgePiece,
  createWashedOutRoadPiece,
  createWashedOutBridgePiece,
  createLinkedBridgeJumpsPiece,
  sampleClearPathCenter
} from '../src/bump-jump/RoadPieces.js';
import {
  createSeededRandom,
  deriveRoadRuntimeMetrics,
  getJumpGapLimits
} from '../src/bump-jump/RoadHazardPlanner.js';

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


const narrowBridge = createNarrowBridgePiece({ metrics, seed: 91 });
const narrowData = narrowBridge.userData.roadPiece;
assert.equal(narrowData.type, 'narrowBridge');
assert.ok(narrowData.warningLead >= 2 * metrics.u);
assert.ok(narrowData.hazardLength >= metrics.narrowBridgeMinLength);
assert.ok(narrowData.hazardLength <= metrics.narrowBridgeMaxLength);
approx(narrowData.bridgeWidth, metrics.roadWidth * 0.5);
assert.deepEqual(narrowData.replaceSurfaceRanges, [{
  start: narrowData.bridgeStartZ, end: narrowData.bridgeEndZ
}]);
assert.equal(narrowData.openEdgeRanges.length, 1,
  'the narrow bridge removes solid roadside rails');
assert.ok(narrowBridge.children.some(child =>
  child.name === 'bump-jump-road-hazard-water'));
assert.ok(narrowBridge.children.some(child =>
  child.name === 'bump-jump-road-hazard-bridge-deck'));
assert.equal(narrowData.openRoadRanges.length, 0);

const washedRoad = createWashedOutRoadPiece({ metrics, seed: 92 });
const washedRoadData = washedRoad.userData.roadPiece;
const washedRoadLimits = getJumpGapLimits(metrics, metrics.jMin, 0.30, 0.50);
assert.equal(washedRoadData.type, 'washedOutRoad');
assert.ok(washedRoadLimits.valid(washedRoadData.gapLength));
assert.ok(washedRoadData.warningLead >= metrics.u);
assert.ok(washedRoadData.sideBridgeWidth >= metrics.sideBridgeWidth - 1e-8);
assert.ok(washedRoadData.sideBridgeStartZ <= washedRoadData.gapStartZ - metrics.u + 1e-8);
assert.ok(washedRoadData.sideBridgeEndZ >= washedRoadData.gapEndZ +
  0.5 * metrics.u - 1e-8);
assert.equal(washedRoadData.openRoadRanges.length, 1);
assert.equal(washedRoadData.openRoadRanges[0].start, washedRoadData.gapStartZ);
assert.equal(washedRoadData.openRoadRanges[0].end, washedRoadData.gapEndZ);
assert.equal(washedRoadData.openEdgeRanges.length, 1);
assert.ok(washedRoad.children.some(child =>
  child.name === 'bump-jump-road-hazard-bridge-deck'));
assert.ok(washedRoad.children.some(child =>
  child.name === 'bump-jump-road-hazard-water'));

const washedBridge = createWashedOutBridgePiece({ metrics, seed: 93 });
const washedBridgeData = washedBridge.userData.roadPiece;
const washedBridgeLimits = getJumpGapLimits(metrics, metrics.jMin, 0.40, 0.60);
assert.equal(washedBridgeData.type, 'washedOutBridge');
assert.ok(washedBridgeLimits.valid(washedBridgeData.gapLength));
assert.ok(washedBridgeLimits.launchWindowSeconds(washedBridgeData.gapLength) >= 1);
assert.ok(washedBridgeData.gapStartZ >=
  metrics.jumpWarningLead(washedBridgeData.gapLength));
assert.ok(washedBridgeData.runout >=
  metrics.jumpRunout(washedBridgeData.gapLength));
assert.equal(washedBridgeData.jumpCount, 1);
assert.ok(washedBridge.children.some(child =>
  child.name === 'bump-jump-road-hazard-takeoff-stripe'));
assert.equal(washedBridge.children.some(child =>
  child.name === 'bump-jump-road-hazard-bridge-deck'), false);

const linkedJumps = createLinkedBridgeJumpsPiece({ metrics, seed: 94 });
const linkedData = linkedJumps.userData.roadPiece;
assert.equal(linkedData.type, 'linkedBridgeJumps');
assert.equal(linkedData.gaps.length, 2);
assert.equal(linkedData.jumpCount, 2);
assert.equal(linkedData.requiredJumpEvents, 1);
for (const gap of linkedData.gaps) {
  assert.ok(washedBridgeLimits.valid(gap.length));
  assert.ok(washedBridgeLimits.launchWindowSeconds(gap.length) >= 1);
}
assert.ok(linkedData.interGapRun >=
  metrics.airDistanceAtMaxSpeed - linkedData.gaps[0].length +
    Math.max(2.5 * metrics.u, metrics.accelerationDistance) - 1e-8);
assert.equal(linkedData.openRoadRanges.length, 2);
assert.equal(linkedData.markerRanges.length, 2);
assert.ok(linkedJumps.children.some(child =>
  child.name === 'bump-jump-road-hazard-takeoff-stripe'));
assert.ok(linkedJumps.children.some(child =>
  child.name === 'bump-jump-road-warning-signs'));

// City profile: urban construction/utility visuals replace wilderness assets,
// while preserving the same hazard metadata and legal geometry.
const cityRockField = createRockFieldPiece({ ...options, theme: 'city' });
const cityObstacleMesh = cityRockField.children.find(child =>
  child.name === 'bump-jump-city-incident-and-cargo-obstacles');
assert.ok(cityObstacleMesh instanceof THREE.Group);
assert.ok(cityObstacleMesh.children.some(child =>
  child.name === 'bump-jump-city-concrete-barriers'));
assert.ok(cityObstacleMesh.children.some(child =>
  child.name === 'bump-jump-city-cargo-crates'));
assert.ok(cityObstacleMesh.children.some(child =>
  child.name === 'bump-jump-city-incident-vehicle-bodies'));
assert.equal(cityRockField.userData.roadPiece.type, 'rockField',
  'City presentation does not change the collision hazard type');
assert.ok(cityRockField.userData.roadPiece.obstacles.every(obstacle =>
  obstacle.heightScale >= 0.42 && obstacle.heightScale <= 0.62
));

const cityNarrowBridge = createNarrowBridgePiece({ metrics, seed: 95, theme: 'city' });
assert.ok(cityNarrowBridge.children.some(child =>
  child.name === 'bump-jump-urban-excavation'));
const cityLaneBarriers = cityNarrowBridge.children.filter(child =>
  child.name === 'bump-jump-city-concrete-barrier');
assert.equal(cityLaneBarriers.length, 2);
for (const barrier of cityLaneBarriers) {
  assert.ok(Math.abs(barrier.position.x) - 0.25 >
    cityNarrowBridge.userData.roadPiece.bridgeWidth / 2 + 0.7,
    'temporary barriers stay outside the vehicle-safe lane-diversion deck');
}
assert.equal(cityNarrowBridge.children.some(child =>
  child.name === 'bump-jump-road-hazard-water'), false);

const cityWashedRoad = createWashedOutRoadPiece({ metrics, seed: 96, theme: 'city' });
const cityWashedBridge = createWashedOutBridgePiece({ metrics, seed: 97, theme: 'city' });
const cityLinkedJumps = createLinkedBridgeJumpsPiece({ metrics, seed: 98, theme: 'city' });
for (const cityPiece of [cityWashedRoad, cityWashedBridge, cityLinkedJumps]) {
  assert.ok(cityPiece.children.some(child =>
    child.name === 'bump-jump-urban-excavation'));
  assert.equal(cityPiece.children.some(child =>
    child.name === 'bump-jump-road-hazard-water'), false);
}
assert.equal(cityWashedRoad.userData.roadPiece.type, 'washedOutRoad');
assert.equal(cityWashedBridge.userData.roadPiece.type, 'washedOutBridge');
assert.equal(cityLinkedJumps.userData.roadPiece.type, 'linkedBridgeJumps');

// Integration check: the selected City environment reaches the live B&J planner.
const cityEnvironmentIndex = CONFIG.ENVIRONMENTS.findIndex(environment =>
  environment.name === 'CITY'
);
assert.ok(cityEnvironmentIndex >= 0, 'City environment exists');
const cityRoadSystem = new BumpJumpRoadSystem(new THREE.Scene());
cityRoadSystem.reset(0x51a7e, cityEnvironmentIndex);
cityRoadSystem.planAhead(20000);
assert.equal(cityRoadSystem.environmentIndex, cityEnvironmentIndex);
assert.equal(cityRoadSystem.theme, 'city');
assert.ok(cityRoadSystem.pieces.length > 0, 'City road planner schedules hazards');
assert.ok(cityRoadSystem.pieces.some(piece => piece.group.children.some(child =>
  child.name === 'bump-jump-urban-excavation' ||
  child.name === 'bump-jump-city-incident-and-cargo-obstacles' ||
  child.name === 'bump-jump-city-concrete-barrier'
)), 'live City hazards use the City visual profile');
cityRoadSystem.clear();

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
for (const piece of [
  narrowBridge, washedRoad, washedBridge, linkedJumps,
  cityRockField, cityNarrowBridge, cityWashedRoad, cityWashedBridge, cityLinkedJumps
]) {
  piece.traverse(node => {
    node.geometry?.dispose?.();
    if (node.material) {
      if (Array.isArray(node.material)) node.material.forEach(material => material.dispose());
      else node.material.dispose();
    }
  });
}

console.log('Bump & Jump road-piece checks passed.');
