import assert from 'node:assert/strict';
import * as THREE from '../vendor/three.module.js';
import { CONFIG } from '../src/config.js';
import { BumpJumpMountainPath, BUMP_JUMP_MOUNTAIN_CYCLE_LENGTH } from '../src/bump-jump/BumpJumpMountainPath.js';
import { BumpJumpRoadSystem } from '../src/bump-jump/BumpJumpRoadSystem.js';
import { ChaseCamera } from '../src/camera.js';
import { Track, roadY, roadYBase, getBumpJumpMountainPath, setBumpJumpRoadPathZones } from '../src/track.js';
import { clearRoadPatternPath } from '../src/road/RoadPatternPath.js';

const close = (a, b, tolerance = 1e-6) =>
  assert.ok(Math.abs(a - b) <= tolerance, `${a} differs from ${b}`);

const first = new BumpJumpMountainPath(0xB00B1E);
const repeat = new BumpJumpMountainPath(0xB00B1E);
const other = new BumpJumpMountainPath(0xB00B1F);
const samples = [0, 120, 600, 900, 1500, 2400, 3100, 4200, 5900, 6000, 8200, 12000];
assert.deepEqual(samples.map(z => first.sampleElevation(z)),
  samples.map(z => repeat.sampleElevation(z)),
  'the same seed reproduces the same mountain elevation');
assert.notDeepEqual(samples.map(z => first.sampleElevation(z)),
  samples.map(z => other.sampleElevation(z)),
  'different seeds vary the mountain profile');

for (let cycle = 0; cycle < 8; cycle++) {
  const start = cycle * BUMP_JUMP_MOUNTAIN_CYCLE_LENGTH;
  close(first.sampleElevation(start), 0);
  close(first.sampleElevation(start + BUMP_JUMP_MOUNTAIN_CYCLE_LENGTH), 0);
  close(first.sampleGrade(start), 0);
  close(first.sampleGrade(start + BUMP_JUMP_MOUNTAIN_CYCLE_LENGTH), 0);
  for (let z = start; z < start + BUMP_JUMP_MOUNTAIN_CYCLE_LENGTH; z += 5) {
    const elevation = first.sampleElevation(z);
    const grade = first.sampleGrade(z);
    assert.ok(Number.isFinite(elevation) && Number.isFinite(grade));
    assert.ok(Math.abs(grade) <= 0.15 + 1e-9,
      'the generated grade never exceeds the 15% design ceiling');
  }
  const leftHeight = first.sampleElevation(start + BUMP_JUMP_MOUNTAIN_CYCLE_LENGTH - 0.01);
  const rightHeight = first.sampleElevation(start + BUMP_JUMP_MOUNTAIN_CYCLE_LENGTH + 0.01);
  assert.ok(Math.abs(leftHeight - rightHeight) < 0.01,
    'cycle boundaries are continuous in elevation');
  assert.ok(Math.abs(first.sampleGrade(start + BUMP_JUMP_MOUNTAIN_CYCLE_LENGTH - 0.01) -
    first.sampleGrade(start + BUMP_JUMP_MOUNTAIN_CYCLE_LENGTH + 0.01)) < 0.002,
  'cycle boundaries are continuous in grade');
  for (let z = start + 15; z < start + BUMP_JUMP_MOUNTAIN_CYCLE_LENGTH - 15; z += 73) {
    const derivative = (first.sampleElevation(z + 0.05) -
      first.sampleElevation(z - 0.05)) / 0.1;
    assert.ok(Math.abs(derivative - first.sampleGrade(z)) < 1e-4,
      'sampled elevation and reported grade share the same smooth derivative');
  }
}

assert.ok(first.cache.size <= 4, 'profile cache remains bounded during long-distance sampling');

let observedBase = false;
let observedSteep = false;
let observedVerySteep = false;
let observedExtreme = false;
for (let seed = 1; seed <= 320; seed++) {
  const path = new BumpJumpMountainPath(seed);
  let maximum = 0;
  for (let z = 0; z <= BUMP_JUMP_MOUNTAIN_CYCLE_LENGTH; z += 5) {
    maximum = Math.max(maximum, Math.abs(path.sampleGrade(z)));
  }
  observedBase ||= maximum >= 0.05 && maximum <= 0.08;
  observedSteep ||= maximum >= 0.09 && maximum <= 0.10;
  observedVerySteep ||= maximum >= 0.11 && maximum <= 0.12;
  observedExtreme ||= maximum >= 0.13 && maximum <= 0.15;
}
assert.ok(observedBase, 'normal mountain cycles include sustained 5–8% grades');
assert.ok(observedSteep, 'some cycles include occasional 9–10% sections');
assert.ok(observedVerySteep, 'some cycles include rare 11–12% sections');
assert.ok(observedExtreme, 'some cycles include exceptional 13–15% sections');

clearRoadPatternPath();
const scene = new THREE.Scene();
const road = new BumpJumpRoadSystem(scene);
const forestIndex = CONFIG.ENVIRONMENTS.findIndex(item => item.name === 'FOREST');
assert.equal(forestIndex, 2);
road.reset(0x12345678, forestIndex);
assert.ok(getBumpJumpMountainPath(), 'Forest Bump & Jump activates its dedicated elevation provider');
const forestRoadY = roadY(1000);
assert.notEqual(forestRoadY, roadYBase(1000),
  'Forest Bump & Jump uses mountain elevation through the shared road coordinate');
let maximumCombinedGrade = 0;
for (let z = 1; z < BUMP_JUMP_MOUNTAIN_CYCLE_LENGTH - 1; z += 5) {
  maximumCombinedGrade = Math.max(maximumCombinedGrade,
    Math.abs((roadY(z + 0.5) - roadY(z - 0.5))));
}
assert.ok(maximumCombinedGrade <= 0.15 + 0.002,
  'the actual Bump & Jump Forest road remains within the 15% grade envelope');

const camera = new ChaseCamera(new THREE.PerspectiveCamera(65, 1, 0.1, 2000));
assert.equal(camera.isForestMountainExperienceActive(1000), true,
  'the normal chase camera recognizes Bump & Jump Forest elevation');

const trackProbe = { theme: forestIndex };
assert.equal(Track.prototype.isForestMountainTerrainActive.call(trackProbe), true,
  'Forest terrain activates for the dedicated Bump & Jump provider');
trackProbe.theme = 1;
assert.equal(Track.prototype.isForestMountainTerrainActive.call(trackProbe), false,
  'mountain terrain does not leak into other Bump & Jump environments');

for (const piece of road.pieces) {
  close(piece.group.position.y,
    roadY(piece.warningZ) + CONFIG.ROAD.SURFACE_HALF_THICKNESS,
    1e-5);
  close(piece.zone.centerY, roadY(piece.warningZ), 1e-5);
}
setBumpJumpRoadPathZones(road.getPathZones());
const zone = road.getPathZones()[0];
if (zone) {
  const midpoint = zone.warningZ + (zone.zoneEndZ - zone.warningZ) / 2;
  close(roadY(midpoint), zone.centerY, 1e-5);
}
setBumpJumpRoadPathZones([]);

const expectedMountainHazards = new Set([
  'rockField', 'narrowBridge', 'washedOutRoad',
  'washedOutBridge', 'linkedBridgeJumps'
]);
const observedMountainHazards = new Set();
for (let seed = 1; seed <= 160 && observedMountainHazards.size < expectedMountainHazards.size; seed++) {
  road.reset(seed, forestIndex);
  road.planAhead(14000);
  for (const piece of road.pieces) {
    observedMountainHazards.add(piece.type);
    const roadHeight = roadY(piece.warningZ);
    close(piece.zone.centerY, roadHeight, 1e-5);
    close(piece.group.position.y,
      roadHeight + CONFIG.ROAD.SURFACE_HALF_THICKNESS, 1e-5);
  }
  setBumpJumpRoadPathZones(road.getPathZones());
  const path = getBumpJumpMountainPath();
  for (const piece of road.pieces) {
    const zone = piece.zone;
    const midpoint = zone.warningZ + (zone.zoneEndZ - zone.warningZ) / 2;
    close(roadY(midpoint), zone.centerY, 1e-5);
    const transitionStart = zone.warningZ - zone.transitionLength;
    const transitionEnd = zone.zoneEndZ + zone.transitionLength;
    close(roadY(transitionStart),
      roadYBase(0) + path.sampleElevation(transitionStart), 1e-5);
    close(roadY(transitionEnd),
      roadYBase(0) + path.sampleElevation(transitionEnd), 1e-5);
  }
  setBumpJumpRoadPathZones([]);
}
assert.deepEqual([...observedMountainHazards].sort(),
  [...expectedMountainHazards].sort(),
  'all five existing hazard types remain schedulable on Bump & Jump Forest mountain roads');

road.clear();
assert.equal(getBumpJumpMountainPath(), null,
  'clearing Bump & Jump removes its dedicated mountain provider');
close(roadY(1000), roadYBase(1000), 1e-7);
assert.equal(camera.isForestMountainExperienceActive(1000), false,
  'the camera returns to legacy behavior after Bump & Jump cleanup');

road.reset(0x12345678, 0);
assert.equal(getBumpJumpMountainPath(), null,
  'non-Forest Bump & Jump never activates mountain elevation');
close(roadY(1000), roadYBase(1000), 1e-7);
road.clear();

console.log('Bump & Jump Forest mountain-road checks passed.');
