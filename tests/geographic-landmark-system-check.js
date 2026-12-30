import assert from 'node:assert/strict';
import * as THREE from '../vendor/three.module.js';
import { getRoadCrossSectionProfile } from '../src/track.js';
import { RoadRouteSession } from '../src/world/RoadRouteSession.js';
import { GeographicLandmarkSystem } from '../src/world/GeographicLandmarkSystem.js';

const span = 3 * 1609.344;
const session = new RoadRouteSession({
  mode: 'ENDLESS',
  seed: 0x1A2B3C4D,
  environmentSchedule: ['city', 'coast', 'desert', 'forest', 'snow', 'forest'].map((environmentId, index) => ({
    startStation: index * span,
    endStation: (index + 1) * span,
    environmentId
  })),
  repeatEnvironmentSchedule: true,
  transitionDistance: 1207,
  activeBehindMeters: 600,
  activeAheadMeters: 3600,
  frameOverlapMeters: 64,
  maxRetainedSamples: 8192,
  crossSectionProfile: getRoadCrossSectionProfile()
});
session.ensureRange(0, 3600);

const scene = new THREE.Scene();
const landmarks = new GeographicLandmarkSystem(scene);
landmarks.setRouteSession(session);

session.advanceWindow(500);
landmarks.update(500);
assert.equal(landmarks.instances.size, 1,
  'the first authored landmark is streamed before the player reaches its station');
const first = [...landmarks.instances.values()][0];
assert.equal(first.group.userData.landmarkId, 'city-skyline-receding');
assert.ok([
  first.group.position.x, first.group.position.y, first.group.position.z,
  first.group.userData.routeStation, first.group.userData.lateral
].every(Number.isFinite), 'landmark anchors are finite road-relative world coordinates');
const anchoredPosition = first.group.position.clone();
const anchoredMeshPosition = first.group.children[0].position.clone();

const landmarkKey = item => item.group.userData.transitionId + ':' + item.group.userData.landmarkId;
const seenLandmarks = new Set([...landmarks.instances.values()].map(landmarkKey));
session.advanceWindow(2500);
landmarks.update(2500);
for (const item of landmarks.instances.values()) seenLandmarks.add(landmarkKey(item));
assert.equal(landmarks.instances.size, 3,
  'all three City-to-Coast landmarks enter the active forward world window');
const sameLandmark = [...landmarks.instances.values()].find(item =>
  item.group.userData.landmarkId === 'city-skyline-receding');
assert.ok(sameLandmark, 'the first landmark remains resident while it is ahead or near the player');
assert.ok(sameLandmark.group.position.distanceTo(anchoredPosition) < 1e-6,
  'landmark base remains fixed as the player advances');
assert.ok(sameLandmark.group.children[0].position.distanceTo(anchoredMeshPosition) < 1e-6,
  'each landmark mesh remains independently ground-anchored after creation');

const cleanupScene = new THREE.Scene();
const cleanupLandmarks = new GeographicLandmarkSystem(cleanupScene);
cleanupLandmarks.setRouteSession(session);
const cleanupStart = first.station - 100;
session.advanceWindow(cleanupStart);
cleanupLandmarks.update(cleanupStart);
const cleanupKey = [...cleanupLandmarks.instances.entries()].find(([, item]) =>
  item.group.userData.landmarkId === 'city-skyline-receding')?.[0];
assert.ok(cleanupKey, 'cleanup regression creates the same first landmark');
const cleanupInstance = cleanupLandmarks.instances.get(cleanupKey);
session.advanceWindow(cleanupInstance.station + 99);
cleanupLandmarks.update(cleanupInstance.station + 99);
assert.ok(cleanupLandmarks.instances.has(cleanupKey),
  'a landmark remains until it has passed 100 metres behind the player');
session.advanceWindow(cleanupInstance.station + 125);
cleanupLandmarks.update(cleanupInstance.station + 125);
assert.ok(!cleanupLandmarks.instances.has(cleanupKey),
  'a landmark is removed at the same behind-camera threshold as roadside props');
cleanupLandmarks.dispose();

session.advanceWindow(6000);
landmarks.update(6000);
session.advanceWindow(7000);
landmarks.update(7000);
assert.ok(![...landmarks.instances.values()].some(item =>
  item.group.userData.landmarkId === 'city-skyline-receding'),
  'landmarks are recycled only after they have receded behind the cleanup window');
assert.ok(landmarks.instances.size <= 8,
  'the landmark instance set remains bounded across adjacent geographic journeys');

for (let station = 10000; station <= 50000; station += 3000) {
  session.advanceWindow(station);
  landmarks.update(station);
  for (const item of landmarks.instances.values()) seenLandmarks.add(landmarkKey(item));
  assert.ok(landmarks.instances.size <= 9,
    'long Endless landmark streaming remains bounded at station ' + station);
}
assert.ok([...landmarks.instances.values()].every(item =>
  Number.isFinite(item.group.position.x + item.group.position.y + item.group.position.z)),
  'all active landmarks remain anchored to finite world positions');
assert.equal(seenLandmarks.size, 18,
  'all eighteen transition-specific landmarks in the six-segment cycle have world-anchored procedural archetypes');

landmarks.dispose();
assert.equal(scene.children.length, 0, 'landmark disposal removes all world-anchored landmark groups');
session.dispose();
console.log('Geographic landmark system checks passed.');
