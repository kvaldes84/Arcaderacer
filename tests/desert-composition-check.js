import assert from 'node:assert/strict';
import * as THREE from '../vendor/three.module.js';
import { CONFIG } from '../src/config.js';
import { DesertComposition, DESERT_COMPOSITION_PROFILES } from '../src/DesertComposition.js';
import { EnvironmentScenery } from '../src/EnvironmentScenery.js';

const scene = new THREE.Scene();
const road = (z, lateral = 0, target = null) => {
  const yaw = Math.atan2(Math.sin((z + 3) * .001) * 12 - Math.sin((z - 3) * .001) * 12, 6);
  const sinYaw = Math.sin(yaw), cosYaw = Math.cos(yaw);
  const point = target || {};
  point.x = Math.sin(z * .001) * 12 + cosYaw * lateral;
  point.y = Math.sin(z * .002) * 2;
  point.z = z - sinYaw * lateral;
  point.heading = yaw;
  point.lateralX = cosYaw; point.lateralY = 0; point.lateralZ = -sinYaw;
  point.tangentX = sinYaw; point.tangentY = 0; point.tangentZ = cosYaw;
  point.upX = 0; point.upY = 1; point.upZ = 0;
  return point;
};
const composition = new DesertComposition(scene, road, 3420);
assert.deepEqual(DESERT_COMPOSITION_PROFILES.map(profile => profile.id), [
  'open-mesa-country','canyon-passages','rocky-plateaus','desert-settlement','dry-valley'
]);
assert.deepEqual(Object.keys(composition.layers), ['geology','vegetation','human']);
for (const profile of DESERT_COMPOSITION_PROFILES) {
  for (const key of ['geology','vegetation','human']) {
    assert.ok(Math.abs(profile[key].reduce((sum, weight) => sum + weight, 0) - 1) < 1e-6,
      key + ' weights are normalized');
  }
}
for (let index = 0; index < 5; index++) {
  assert.equal(composition.getCompositionProfile(index * 620).fromId, DESERT_COMPOSITION_PROFILES[index].id);
}
assert.ok(composition.getCompositionProfile(496).blend > 0 && composition.getCompositionProfile(496).blend < 1);
const canyon = composition.getCompositionProfile(620);
assert.ok(canyon.geology[5] > .39 && canyon.geologyOffset[0] === 48,
  'canyon passages retain their intended geological identity');

const roadEdge = CONFIG.ROAD.BARRIER_CENTER + CONFIG.ROAD.BARRIER_THICKNESS / 2;
const requiredClearance = roadEdge + 4.5;
const reference = new THREE.Matrix4();
let activeTotal = 0;
for (const layer of Object.values(composition.layers)) {
  for (const entry of layer.meshes) {
    assert.ok(entry.geometry.attributes.position.count > 0 && entry.geometry.userData.baseAtZero,
      entry.id + ' geometry has a grounded base');
    assert.equal(entry.mesh.count, layer.stations * 2);
    if (['spire','ridge','boulder'].includes(entry.id)) {
      assert.ok(entry.geometry.userData.baseSupportRadius >= .78,
        entry.id + ' has a broad lower support footprint');
    }
  }
  for (const slot of layer.slots) {
    for (let side = 0; side < 2; side++) {
      const instanceIndex = slot.slot * 2 + side;
      let active = null;
      for (const entry of layer.meshes) {
        const matrix = new THREE.Matrix4();
        entry.mesh.getMatrixAt(instanceIndex, matrix);
        const position = new THREE.Vector3();
        const rotation = new THREE.Quaternion();
        const scale = new THREE.Vector3();
        matrix.decompose(position, rotation, scale);
        if (scale.x > .01) {
          assert.equal(active, null, 'each roadside slot activates only one archetype');
          active = { entry, position, rotation, scale, matrix };
        }
      }
      if (!active) continue;
      activeTotal++;
      const roadPoint = road(slot.z);
      const previous = road(slot.z - 3);
      const next = road(slot.z + 3);
      const roadYaw = Math.atan2(next.x - previous.x, next.z - previous.z);
      const objectYaw = new THREE.Euler().setFromQuaternion(active.rotation, 'YXZ').y;
      const delta = objectYaw - roadYaw;
      const [halfX, halfZ] = active.entry.geometry.userData.horizontalHalfExtents;
      const footprint = halfX * active.scale.x * Math.abs(Math.cos(delta)) +
        halfZ * active.scale.z * Math.abs(Math.sin(delta));
      const centerOffset = Math.hypot(active.position.x - roadPoint.x, active.position.z - roadPoint.z);
      assert.ok(centerOffset - footprint >= requiredClearance - .05,
        layer.key + '/' + active.entry.id + ' full geometry footprint clears the road boundary');
      assert.ok(Math.abs(active.position.y - (roadPoint.y + .025)) < 1e-4,
        layer.key + '/' + active.entry.id + ' rests on the local road-height datum');
    }
  }
}
assert.ok(activeTotal > 0, 'composition produces active roadside content');
composition.layers.geology.meshes[0].mesh.getMatrixAt(0, reference);
const referenceElements = reference.elements.slice();
const initialSlots = Object.values(composition.layers).flatMap(layer => layer.slots.map(slot => [slot.z, slot.generation]));
composition.update(240);
composition.update(3420 * 4 + 250);
for (const layer of Object.values(composition.layers)) {
  assert.ok(layer.slots.every(slot => slot.z >= composition.distance - 100),
    'long-run recycling keeps every fixed slot ahead of the player');
}
composition.reset(0);
assert.deepEqual(Object.values(composition.layers).flatMap(layer => layer.slots.map(slot => [slot.z, slot.generation])), initialSlots);
const repeated = new THREE.Matrix4();
composition.layers.geology.meshes[0].mesh.getMatrixAt(0, repeated);
assert.deepEqual(repeated.elements, referenceElements, 'same-distance reset reproduces exact instance transforms');
composition.dispose();

const environmentScene = new THREE.Scene();
const horizon = new THREE.Group();
environmentScene.add(horizon);
const environment = new EnvironmentScenery(environmentScene, road, horizon);
assert.equal(environment.horizonProfiles[1].children.length, 3, 'Desert horizon uses three depth bands');
assert.deepEqual(environment.horizonProfiles[1].children.map(layer => layer.count), [11,15,19]);
environment.setEnvironment(1, 0);
assert.equal(environment.desertComposition.group.visible, true);
assert.ok(environment.environments[1].archetypes.every(archetype => !archetype.mesh.visible));
environment.setEnvironment(2, 1000);
assert.equal(environment.desertComposition.group.visible, false);
assert.equal(environment.forestComposition.group.visible, true);
environment.dispose();
console.log('Desert composition checks passed: full object footprints clear the road and rock forms have broad grounded bases.');
