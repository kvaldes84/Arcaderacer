import assert from 'node:assert/strict';
import * as THREE from '../vendor/three.module.js';
import { CONFIG } from '../src/config.js';
import { SnowComposition, SNOW_COMPOSITION_PROFILES } from '../src/SnowComposition.js';
import { EnvironmentScenery } from '../src/EnvironmentScenery.js';

let roadOffset = 0;
const road = (z, lateral = 0, target = null) => {
  const roadX = roadOffset + Math.sin(z * .001) * 12;
  const yaw = Math.atan2(
    Math.sin((z + 3) * .001) * 12 - Math.sin((z - 3) * .001) * 12, 6
  );
  const pitch = Math.atan2(.004 * Math.cos(z * .002), 1);
  const sinYaw = Math.sin(yaw), cosYaw = Math.cos(yaw);
  const sinPitch = Math.sin(pitch), cosPitch = Math.cos(pitch);
  const lateralX = cosYaw;
  const lateralY = 0;
  const lateralZ = -sinYaw;
  const tangentX = sinYaw * cosPitch;
  const tangentY = sinPitch;
  const tangentZ = cosYaw * cosPitch;
  const upX = -sinYaw * sinPitch;
  const upY = cosPitch;
  const upZ = -cosYaw * sinPitch;
  const point = target || {};
  point.x = roadX + lateralX * lateral;
  point.y = Math.sin(z * .002) * 2 + lateralY * lateral;
  point.z = z + lateralZ * lateral;
  point.heading = yaw;
  point.lateralX = lateralX; point.lateralY = lateralY; point.lateralZ = lateralZ;
  point.tangentX = tangentX; point.tangentY = tangentY; point.tangentZ = tangentZ;
  point.upX = upX; point.upY = upY; point.upZ = upZ;
  return point;
};

assert.deepEqual(SNOW_COMPOSITION_PROFILES.map(profile => profile.id), [
  'alpine-conifer-forest',
  'subalpine-meadow',
  'glacial-moraine',
  'frozen-lake-basin',
  'wind-scoured-ridge'
]);

for (const profile of SNOW_COMPOSITION_PROFILES) {
  for (const key of ['trees', 'understory', 'snow', 'geology']) {
    assert.ok(Math.abs(profile[key].reduce((sum, weight) => sum + weight, 0) - 1) < 1e-6,
      key + ' profile weights are normalized');
    assert.ok(profile[key + 'Density'] >= 0 && Number.isFinite(profile[key + 'Density']),
      key + ' density is finite and non-negative');
  }
  assert.ok(profile.windExposure >= .15 && profile.windExposure <= 1);
  assert.ok(profile.bankDensity >= .8 && profile.bankDensity <= 1);
}

const scene = new THREE.Scene();
const composition = new SnowComposition(scene, road, 3420);
assert.equal(composition.group.visible, false, 'Snow composition starts hidden until Snow is selected');
assert.deepEqual(Object.keys(composition.layers), ['trees', 'understory', 'snow', 'geology']);
assert.equal(composition.getCompositionProfile(0).fromId, 'alpine-conifer-forest');
assert.equal(composition.getCompositionProfile(560).fromId, 'subalpine-meadow');
assert.equal(composition.getCompositionProfile(1120).fromId, 'glacial-moraine');
assert.equal(composition.getCompositionProfile(1680).fromId, 'frozen-lake-basin');
assert.equal(composition.getCompositionProfile(2240).fromId, 'wind-scoured-ridge');
assert.equal(composition.getCompositionProfile(0).lakeDensity, 0);
assert.equal(composition.getCompositionProfile(1680).lakeDensity, 1,
  'the frozen-lake basin has an explicit lake-surface feature');
for (const distance of [0, 280, 560 * .78, 560, 1120, 1680, 2240, 2800]) {
  assert.ok(Math.abs(composition.getWindExposure(distance) -
    composition.getCompositionProfile(distance).windExposure) < 1e-8,
    'lightweight wind exposure sampling matches the full regional profile');
}
const roadSampleTarget = new THREE.Vector3();
assert.equal(composition.weather.sampleRoadPoint(120, 4, roadSampleTarget), roadSampleTarget,
  'weather updates reuse caller-owned road sample vectors');
const transition = composition.getCompositionProfile(560 * .78);
assert.ok(transition.blend > 0 && transition.blend < 1,
  'regional identities blend gradually instead of switching abruptly');
composition.weather.reset(0, null);
composition.weather.update(0, 1 / 60, null, 1);
const fullFlakeCount = composition.weather.activeFlakeCount;
const fullGroundCount = composition.weather.activeGroundCount;
const fullWindStrength = composition.weather.strength;
composition.weather.update(1, 1 / 60, null, 0.5);
assert.ok(composition.weather.activeFlakeCount > 0 &&
  composition.weather.activeFlakeCount < fullFlakeCount,
  'incoming alpine weather increases particle density gradually with regional influence');
assert.ok(composition.weather.activeGroundCount > 0 &&
  composition.weather.activeGroundCount < fullGroundCount,
  'ground drift density follows the same geographic climate influence');
assert.ok(composition.weather.strength < fullWindStrength,
  'wind gust strength follows the changing alpine climate influence');
composition.weather.update(2, 1 / 60, null, 0);
assert.equal(composition.weather.activeFlakeCount, 0,
  'snowfall particles are inactive outside the alpine climate region');
assert.equal(composition.weather.activeGroundCount, 0,
  'ground drift particles are inactive outside the alpine climate region');
assert.equal(composition.weather.strength, 0,
  'alpine wind strength returns to zero outside the alpine climate region');
assert.equal(composition.weather.windSpeed, 0,
  'alpine wind speed returns to zero outside the alpine climate region');
composition.weather.update(3, 1 / 60, null, 1); // Restore the full pool for subsequent capacity checks.
composition.weather.update(4, 1 / 60, null, 0.5, 0.2);
const shelteredWindStrength = composition.weather.strength;
const shelteredWindSpeed = composition.weather.windSpeed;
composition.weather.update(5, 1 / 60, null, 0.5, 0.9);
assert.ok(composition.weather.strength > shelteredWindStrength,
  'geographic wind exposure increases alpine wind strength within the same climate influence');
assert.ok(composition.weather.windSpeed > shelteredWindSpeed,
  'geographic wind exposure increases alpine wind speed within the same climate influence');
composition.weather.update(6, 1 / 60, null, 1); // Restore the full pool for subsequent capacity checks.

const roadEdge = CONFIG.ROAD.BARRIER_CENTER + CONFIG.ROAD.BARRIER_THICKNESS / 2;
const requiredClearance = roadEdge + 4.5;
let activeCount = 0;
for (const [name, layer] of Object.entries(composition.layers)) {
  for (const entry of layer.meshes) {
    assert.equal(entry.mesh.count, layer.stations * 2, name + '/' + entry.id + ' uses a fixed instance pool');
    assert.ok(entry.geometry.attributes.position.count > 0, entry.id + ' has renderable geometry');
    assert.ok(entry.geometry.boundingBox.min.y >= -1e-4, entry.id + ' does not materially sink below its ground datum');
    assert.ok(entry.geometry.userData.baseAtZero, entry.id + ' has geometry rooted at its ground datum');
    if (['moraine', 'ice-spire', 'boulder'].includes(entry.id)) {
      assert.ok(entry.geometry.userData.baseSupportRadius >= .82,
        entry.id + ' has a broad, terrain-supported lower footprint');
    }
  }

  for (const slot of layer.slots) {
    for (let side = 0; side < 2; side++) {
      const index = slot.slot * 2 + side;
      let active = null;
      for (const entry of layer.meshes) {
        const matrix = new THREE.Matrix4();
        entry.mesh.getMatrixAt(index, matrix);
        const position = new THREE.Vector3();
        const rotation = new THREE.Quaternion();
        const scale = new THREE.Vector3();
        matrix.decompose(position, rotation, scale);
        if (scale.x > .01) {
          assert.equal(active, null, name + ' slot activates only one archetype');
          active = { entry, position, rotation, scale };
        }
      }
      if (!active) continue;
      activeCount++;
      const roadPoint = road(slot.z);
      const footprint = active.entry.geometry.userData.horizontalRadius * active.scale.x;
      const centerOffset = Math.hypot(active.position.x - roadPoint.x, active.position.z - roadPoint.z);
      assert.ok(centerOffset - footprint >= requiredClearance - .06,
        name + '/' + active.entry.id + ' full conservative footprint clears the road and barrier');
      assert.ok(Math.abs(active.position.y - (roadPoint.y + .025)) < 1e-4,
        name + '/' + active.entry.id + ' is grounded to the local road-height datum');
    }
  }
}
assert.ok(activeCount > 0, 'Snow composition produces visible roadside scenery');

assert.equal(composition.lakeMesh.count, 40, 'frozen lake uses a fixed, bounded surface-instance pool');
assert.equal(composition.lakeRimMesh.count, 40, 'frozen lake shoreline uses a fixed, bounded rim pool');
let activeLakePanels = 0;
for (const slot of composition.lakeSlots) {
  const matrix = new THREE.Matrix4();
  composition.lakeMesh.getMatrixAt(slot.slot, matrix);
  const position = new THREE.Vector3();
  const rotation = new THREE.Quaternion();
  const scale = new THREE.Vector3();
  matrix.decompose(position, rotation, scale);
  if (scale.x <= .01) continue;
  activeLakePanels++;
  const profile = composition.getCompositionProfile(slot.z);
  assert.ok(profile.lakeDensity > .01, 'lake panels only appear during the frozen-lake regional transition');
  const roadPoint = road(slot.z);
  const centerOffset = Math.hypot(position.x - roadPoint.x, position.z - roadPoint.z);
  assert.ok(centerOffset - scale.x / 2 >= requiredClearance - .06,
    'the complete frozen-lake surface clears the road barrier and safety margin');
  const groundY = roadPoint.y - CONFIG.ROAD.SURFACE_HALF_THICKNESS;
  assert.ok(position.y + .0125 >= groundY - .002 && position.y - .0125 <= groundY + .002,
    'frozen lake surface intersects the ground datum without floating above it');
  const rim = new THREE.Matrix4();
  composition.lakeRimMesh.getMatrixAt(slot.slot, rim);
  const rimPosition = new THREE.Vector3();
  const rimScale = new THREE.Vector3();
  rim.decompose(rimPosition, new THREE.Quaternion(), rimScale);
  assert.ok(Math.abs(rimPosition.y - (roadPoint.y - CONFIG.ROAD.SURFACE_HALF_THICKNESS + .19)) < .02,
    'snow shoreline berm is grounded to the local ground datum');
}
assert.ok(activeLakePanels >= 4, 'frozen-lake profile creates a continuous sequence of overlapping ice panels');

// Cup/Endless road-point callbacks already return terrain-ground positions;
// the legacy road slab correction must not be applied a second time.
composition.routeSessionActive = true;
composition.weather.routeSessionActive = true;
composition.updateLake(0, true);
let routeModeLakePanels = 0;
for (const slot of composition.lakeSlots) {
  const matrix = new THREE.Matrix4();
  composition.lakeMesh.getMatrixAt(slot.slot, matrix);
  const position = new THREE.Vector3();
  const scale = new THREE.Vector3();
  matrix.decompose(position, new THREE.Quaternion(), scale);
  if (scale.x <= .01) continue;
  routeModeLakePanels++;
  const groundPoint = road(slot.z);
  assert.ok(Math.abs(position.y - (groundPoint.y - .006)) < 1e-4,
    'route-mode lake surface is anchored just above terrain instead of being lowered by road slab thickness');
  const rim = new THREE.Matrix4();
  composition.lakeRimMesh.getMatrixAt(slot.slot, rim);
  assert.ok(Math.abs(rim.elements[13] - (groundPoint.y + .19)) < 1e-4,
    'route-mode lake rim is anchored to terrain instead of the legacy road-bottom datum');
}
assert.ok(routeModeLakePanels >= 4, 'route-mode frozen-lake panels remain populated after switching anchor space');
composition.routeSessionActive = false;
composition.weather.routeSessionActive = false;
composition.updateLake(0, true); // Restore legacy placement before deterministic reset comparisons.

assert.equal(composition.bankMesh.count, 320, 'plow-created roadside snowbanks use a fixed, bounded two-sided instance pool');
assert.equal(composition.bankSlots.length, 160);
assert.ok(composition.bankGeometry.userData.baseAtZero, 'plow banks have a grounded base plane');
let activeBanks = 0;
let bankAlignmentIndex = -1;
for (const slot of composition.bankSlots) {
  for (let side = 0; side < 2; side++) {
    const index = slot.slot * 2 + side;
    const matrix = new THREE.Matrix4();
    composition.bankMesh.getMatrixAt(index, matrix);
    const position = new THREE.Vector3();
    const rotation = new THREE.Quaternion();
    const scale = new THREE.Vector3();
    matrix.decompose(position, rotation, scale);
    if (scale.x <= .01) continue;
    activeBanks++;
    if (bankAlignmentIndex < 0) bankAlignmentIndex = index;
    const roadPoint = road(slot.z);
    const centerOffset = Math.hypot(position.x - roadPoint.x, position.z - roadPoint.z);
    assert.ok(centerOffset - scale.x / 2 >= roadEdge + .38 - .06,
      'full plow-bank footprint remains outside the barrier with a shoulder gap');
    const bankOffset = roadEdge + .38 + scale.x / 2;
    const bankPoint = road(slot.z, (side ? 1 : -1) * bankOffset);
    const bankPositionError = Math.hypot(
      position.x - (bankPoint.x + bankPoint.upX * .012),
      position.y - (bankPoint.y + bankPoint.upY * .012),
      position.z - (bankPoint.z + bankPoint.upZ * .012)
    );
    assert.ok(bankPositionError < 5e-4,
      `plow-created snowbanks are grounded along the local road-up axis (error=${bankPositionError}, slot=${slot.z}, side=${side}, offset=${bankOffset}, width=${scale.x})`);
    const bankUp = new THREE.Vector3(matrix.elements[4], matrix.elements[5], matrix.elements[6]).normalize();
    assert.ok(bankUp.dot(new THREE.Vector3(bankPoint.upX, bankPoint.upY, bankPoint.upZ)) > .9999,
      'plow-created snowbanks inherit the full road grade and banking');
    assert.ok(scale.y >= .58 && scale.y <= 1.22);
  }
}
assert.ok(activeBanks > 200, 'both shoulders receive continuous, varied plow-created snowbanks');
assert.equal(composition.weather.groundMesh.count, 36, 'ground drift uses a bounded instanced ribbon pool');
assert.ok(composition.weather.groundMaterial.isMeshBasicMaterial &&
  composition.weather.groundMaterial.transparent &&
  composition.weather.groundMaterial.alphaTest > 0 &&
  composition.weather.groundMaterial.toneMapped === false,
  'ground drift uses a stable alpha-textured material without a custom fragment shader');
assert.equal(composition.weather.groundTexture.image.width, 256,
  'ground drift uses a generated alpha texture rather than shader-only plane rendering');
const groundTexturePixels = composition.weather.groundTexture.image.data;
assert.ok(groundTexturePixels.every((value, index) => index % 4 === 3 || value === 255) &&
  groundTexturePixels.some((value, index) => index % 4 === 3 && value > 0) &&
  groundTexturePixels.some((value, index) => index % 4 === 3 && value === 0),
  'ground-drift texture contains only white RGB with a soft transparent alpha mask, never black texels');
assert.equal(composition.weather.flakeMesh.count, 180, 'airborne snow uses a bounded instanced flake pool');
assert.ok(composition.weather.flakeMaterial.isShaderMaterial, 'airborne flakes use a custom silhouette shader');
assert.equal(composition.weather.flakeAtlas.image.width, 256, 'four distinct procedural snow silhouettes are packed into the atlas');
assert.equal(composition.weather.flakeStates.length, 180, 'airborne snow dust uses a fixed particle pool');
assert.ok(composition.getCompositionProfile(2240).windExposure >
  composition.getCompositionProfile(0).windExposure,
  'exposed ridge weather is stronger than sheltered conifer forest weather');
composition.weather.update(0, 1 / 60);
const firstGroundParticle = composition.weather.groundStates[0];
const firstGroundStation = composition.weather.distance + firstGroundParticle.zOffset;
const firstGroundPoint = road(firstGroundStation, firstGroundParticle.lateral);
const firstGroundMatrix = new THREE.Matrix4();
composition.weather.groundMesh.getMatrixAt(firstGroundParticle.index, firstGroundMatrix);
const expectedGroundLift = CONFIG.ROAD.SURFACE_HALF_THICKNESS * 2 + .018 + .055 + composition.weather.strength * .16;
assert.ok(Math.abs(firstGroundMatrix.elements[12] -
  (firstGroundPoint.x + firstGroundPoint.upX * expectedGroundLift)) < 1e-4 &&
  Math.abs(firstGroundMatrix.elements[13] -
  (firstGroundPoint.y + firstGroundPoint.upY * expectedGroundLift)) < 1e-4 &&
  Math.abs(firstGroundMatrix.elements[14] -
  (firstGroundPoint.z + firstGroundPoint.upZ * expectedGroundLift)) < 1e-4,
  'snow drift ribbons are offset along road-up rather than world-Y');
assert.ok(firstGroundMatrix.elements[8] * firstGroundPoint.upX +
  firstGroundMatrix.elements[9] * firstGroundPoint.upY +
  firstGroundMatrix.elements[10] * firstGroundPoint.upZ > .9999,
  'snow drift ribbon plane follows the full 3D road surface frame');
assert.ok(Math.abs(composition.weather.cameraPosition.x -
  (road(0).x - road(0).tangentX * 15 + road(0).upX * 7)) < 1e-4,
  'fallback weather camera position follows the route tangent and road-up axes');
const fallbackForward = new THREE.Vector3(0, 0, 1).applyQuaternion(composition.weather.cameraQuaternion);
assert.ok(fallbackForward.dot(new THREE.Vector3(road(0).tangentX, road(0).tangentY, road(0).tangentZ)) > .9999,
  'fallback weather camera orientation follows the route tangent');
const actualWeatherCamera = {
  position: new THREE.Vector3(120, 16, 44),
  quaternion: new THREE.Quaternion()
};
composition.weather.update(0, 1 / 60, { camera: actualWeatherCamera, speed: 40 });
assert.ok(composition.weather.cameraVelocityWorld.length() < 1e-6,
  'first chase-camera pose reanchors without creating a false wind velocity');
actualWeatherCamera.position.x += 1;
composition.weather.update(0, 1 / 60, { camera: actualWeatherCamera, speed: 40 });
assert.ok(Math.abs(composition.weather.cameraVelocityWorld.x - 60) < 1e-5,
  'subsequent chase-camera movement contributes its real velocity');
composition.weather.update(0, 1 / 60, { speed: 40 });
assert.ok(composition.weather.cameraVelocityWorld.length() < 1e-6,
  'returning to the road-frame fallback also avoids a false camera-velocity spike');
assert.ok(Number.isFinite(composition.weather.gust) && composition.weather.gust >= .16 &&
  composition.weather.gust <= 1, 'gust intensity remains finite and bounded');
assert.ok([...composition.weather.flakePositions].every(Number.isFinite),
  'airborne snow particle positions remain finite');
assert.equal(composition.weather.group.parent, composition.group,
  'weather effects remain isolated inside the Snow environment lifecycle');
const initialGust = composition.weather.gust;
for (let frame = 0; frame < 60; frame++) composition.weather.update(0, 1 / 60);
assert.notEqual(composition.weather.gust, initialGust,
  'gust intensity changes over time rather than remaining a static effect');
composition.weather.reset(0);
const initialWeatherMatrix = new THREE.Matrix4();
composition.weather.groundMesh.getMatrixAt(0, initialWeatherMatrix);
const initialWeatherElements = initialWeatherMatrix.elements.slice();
const initialWeatherFlakes = [...composition.weather.flakePositions];

const initialMatrix = new THREE.Matrix4();
composition.layers.trees.meshes[0].mesh.getMatrixAt(0, initialMatrix);
const initialElements = initialMatrix.elements.slice();
let lakeAlignmentIndex = -1;
for (let index = 0; index < composition.lakeMesh.count; index++) {
  const matrix = new THREE.Matrix4();
  composition.lakeMesh.getMatrixAt(index, matrix);
  if (Math.hypot(matrix.elements[0], matrix.elements[1], matrix.elements[2]) > .01) {
    lakeAlignmentIndex = index;
    break;
  }
}
assert.ok(lakeAlignmentIndex >= 0, 'an active frozen lake panel is available for lifecycle tests');
const initialLakeMatrix = new THREE.Matrix4();
composition.lakeMesh.getMatrixAt(lakeAlignmentIndex, initialLakeMatrix);
const initialLakeElements = initialLakeMatrix.elements.slice();
const initialLakeSlots = composition.lakeSlots.map(slot => [slot.z, slot.generation]);
const initialBankMatrix = new THREE.Matrix4();
composition.bankMesh.getMatrixAt(bankAlignmentIndex, initialBankMatrix);
const initialBankElements = initialBankMatrix.elements.slice();
const initialBankSlots = composition.bankSlots.map(slot => [slot.z, slot.generation]);
const initialSlots = Object.values(composition.layers)
  .flatMap(layer => layer.slots.map(slot => [slot.z, slot.generation]));
composition.update(250);
composition.update(3420 * 4 + 250);
for (const layer of Object.values(composition.layers)) {
  assert.ok(layer.slots.every(slot => slot.z >= composition.distance - 100),
    'fixed-size slots recycle ahead of the player');
}
assert.ok(composition.lakeSlots.every(slot => slot.z >= composition.distance - 100),
  'frozen lake panels recycle ahead of the player with a bounded cursor');
assert.ok(composition.bankSlots.every(slot => slot.z >= composition.distance - 100),
  'plow-bank segments recycle ahead of the player with a bounded cursor');
composition.reset(0);
const repeated = new THREE.Matrix4();
composition.layers.trees.meshes[0].mesh.getMatrixAt(0, repeated);
assert.deepEqual(repeated.elements, initialElements, 'same-distance reset reproduces deterministic transforms');
const repeatedLake = new THREE.Matrix4();
composition.lakeMesh.getMatrixAt(lakeAlignmentIndex, repeatedLake);
assert.deepEqual(repeatedLake.elements, initialLakeElements,
  'same-distance reset reproduces deterministic frozen lake placement');
assert.deepEqual(composition.lakeSlots.map(slot => [slot.z, slot.generation]), initialLakeSlots);
const repeatedBank = new THREE.Matrix4();
composition.bankMesh.getMatrixAt(bankAlignmentIndex, repeatedBank);
assert.deepEqual(repeatedBank.elements, initialBankElements,
  'same-distance reset reproduces deterministic snowbank placement');
assert.deepEqual(composition.bankSlots.map(slot => [slot.z, slot.generation]), initialBankSlots);
const repeatedWeatherMatrix = new THREE.Matrix4();
composition.weather.groundMesh.getMatrixAt(0, repeatedWeatherMatrix);
assert.deepEqual(repeatedWeatherMatrix.elements, initialWeatherElements,
  'same-distance reset reproduces deterministic wind streak placement');
assert.deepEqual([...composition.weather.flakePositions], initialWeatherFlakes,
  'same-distance reset reproduces deterministic airborne snow positions');

const weatherCamera = new THREE.PerspectiveCamera();
weatherCamera.position.set(0, 8, -15);
weatherCamera.lookAt(0, 3, 45);
composition.weather.reset(0, { camera: weatherCamera });
composition.weather.update(0, 1 / 60, {
  speed: 0, lateralVelocity: 0, steer: 0, camera: weatherCamera
});
const testFlakeIndex = composition.weather.flakeStates.findIndex(particle => particle.variant !== 3);
const stationaryFlakeMatrix = new THREE.Matrix4();
composition.weather.flakeMesh.getMatrixAt(testFlakeIndex, stationaryFlakeMatrix);
const stationaryFlakeScale = Math.hypot(
  stationaryFlakeMatrix.elements[0], stationaryFlakeMatrix.elements[1], stationaryFlakeMatrix.elements[2]
);
const stationaryGroundOpacity = composition.weather.groundMaterial.opacity;
const stationaryGroundTextureOffset = composition.weather.groundTexture.offset.x;
composition.weather.reset(0, { camera: weatherCamera });
composition.weather.update(0, 1 / 60, {
  speed: 72, lateralVelocity: 4.5, steer: .8, camera: weatherCamera
});
const movingFlakeMatrix = new THREE.Matrix4();
composition.weather.flakeMesh.getMatrixAt(testFlakeIndex, movingFlakeMatrix);
const movingFlakeScale = Math.hypot(
  movingFlakeMatrix.elements[0], movingFlakeMatrix.elements[1], movingFlakeMatrix.elements[2]
);
assert.ok(movingFlakeScale > stationaryFlakeScale,
  'airborne flakes gain restrained velocity stretch at racing speed');
assert.ok(composition.weather.groundMaterial.opacity > stationaryGroundOpacity &&
  composition.weather.groundTexture.offset.x !== stationaryGroundTextureOffset,
  'vehicle movement strengthens and advects nearby snow wisps through stable texture animation');
weatherCamera.position.x += .5;
weatherCamera.position.z += 1;
weatherCamera.lookAt(0, 3, 46);
composition.weather.update(0, 1 / 60, {
  speed: 72, lateralVelocity: 4.5, steer: .8, camera: weatherCamera
});
assert.ok(composition.weather.relativeVelocity.length() > 10,
  'camera translation and orientation contribute to apparent vehicle-relative snow motion');
assert.ok(Number.isFinite(composition.weather.groundMaterial.opacity) &&
  Number.isFinite(composition.weather.groundTexture.offset.x) &&
  Number.isFinite(composition.weather.groundTexture.offset.y),
  'ground-drift texture animation and opacity remain finite');

composition.weather.update(0, 1 / 60, {
  speed: 72, lateralVelocity: 0, steer: 0, camera: weatherCamera,
  qualityMode: 'LOW', renderScale: .72
});
assert.equal(composition.weather.groundMesh.count, 24,
  'LOW renderer quality reduces the active ground-drift instance count');
assert.equal(composition.weather.flakeMesh.count, 122,
  'LOW renderer quality reduces the active airborne-flake instance count');
composition.weather.update(0, 1 / 60, {
  speed: 72, lateralVelocity: 0, steer: 0, camera: weatherCamera,
  qualityMode: 'HIGH', renderScale: 1
});
assert.equal(composition.weather.groundMesh.count, 36,
  'restoring HIGH quality reactivates the complete ground-drift pool');
assert.equal(composition.weather.flakeMesh.count, 180,
  'restoring HIGH quality reactivates the complete airborne-flake pool');
assert.deepEqual(Object.values(composition.layers)
  .flatMap(layer => layer.slots.map(slot => [slot.z, slot.generation])), initialSlots);

let alignmentIndex = -1;
let alignmentMesh = null;
for (const entry of composition.layers.trees.meshes) {
  for (let index = 0; index < entry.mesh.count; index++) {
    const matrix = new THREE.Matrix4();
    entry.mesh.getMatrixAt(index, matrix);
    if (Math.hypot(matrix.elements[0], matrix.elements[1], matrix.elements[2]) > .01) {
      alignmentIndex = index;
      alignmentMesh = entry.mesh;
      break;
    }
  }
  if (alignmentMesh) break;
}
assert.ok(alignmentMesh, 'an active tree instance is available for alignment testing');
const beforeAlignment = new THREE.Matrix4();
alignmentMesh.getMatrixAt(alignmentIndex, beforeAlignment);
const beforeLakeAlignment = new THREE.Matrix4();
composition.lakeMesh.getMatrixAt(lakeAlignmentIndex, beforeLakeAlignment);
const beforeBankAlignment = new THREE.Matrix4();
composition.bankMesh.getMatrixAt(bankAlignmentIndex, beforeBankAlignment);
roadOffset += 25;
composition.refreshRoadAlignment();
const afterAlignment = new THREE.Matrix4();
alignmentMesh.getMatrixAt(alignmentIndex, afterAlignment);
assert.ok(Math.abs(afterAlignment.elements[12] - beforeAlignment.elements[12] - 25) < 1e-4,
  'all Snow layers realign to a changed road path');
const afterLakeAlignment = new THREE.Matrix4();
composition.lakeMesh.getMatrixAt(lakeAlignmentIndex, afterLakeAlignment);
assert.ok(Math.abs(afterLakeAlignment.elements[12] - beforeLakeAlignment.elements[12] - 25) < 1e-4,
  'frozen lake surfaces realign with the changed road path');
const afterBankAlignment = new THREE.Matrix4();
composition.bankMesh.getMatrixAt(bankAlignmentIndex, afterBankAlignment);
assert.ok(Math.abs(afterBankAlignment.elements[12] - beforeBankAlignment.elements[12] - 25) < 1e-4,
  'plow-created snowbanks realign with the changed road path');
composition.dispose();
assert.equal(composition.group.parent, null, 'composition removes its group on disposal');

const environmentScene = new THREE.Scene();
const horizon = new THREE.Group();
environmentScene.add(horizon);
const scenery = new EnvironmentScenery(environmentScene, road, horizon);
assert.equal(scenery.horizonProfiles[4].children.length, 4,
  'Snow horizon uses near, middle, distant, and snowcap depth bands');
assert.deepEqual(scenery.horizonProfiles[4].children.map(mesh => mesh.count), [26, 22, 18, 18]);
for (const mountain of scenery.horizonProfiles[4].children.slice(0, 3)) {
  const matrix = new THREE.Matrix4();
  mountain.getMatrixAt(0, matrix);
  const height = Math.hypot(matrix.elements[4], matrix.elements[5], matrix.elements[6]);
  assert.ok(Math.abs(matrix.elements[13] - height / 2 + 65) < 1e-4,
    'each alpine mountain band buries its flat base below the visible horizon');
}
const farMountain = new THREE.Matrix4();
const snowcap = new THREE.Matrix4();
scenery.horizonProfiles[4].children[2].getMatrixAt(0, farMountain);
scenery.horizonProfiles[4].children[3].getMatrixAt(0, snowcap);
const mountainHeight = Math.hypot(farMountain.elements[4], farMountain.elements[5], farMountain.elements[6]);
const capHeight = Math.hypot(snowcap.elements[4], snowcap.elements[5], snowcap.elements[6]);
assert.ok(Math.abs(snowcap.elements[13] + capHeight / 2 + 65 - mountainHeight) < 1e-3,
  'far snowcaps remain attached to the buried upper mountain silhouette instead of floating separately');
scenery.setEnvironment(4, 0);
assert.equal(scenery.snowComposition.group.visible, true);
assert.ok(scenery.environments[4].archetypes.every(archetype => !archetype.mesh.visible),
  'legacy generic Snow scatter is hidden while the dedicated composition is active');
assert.equal(scenery.forestComposition.group.visible, false);
assert.equal(scenery.desertComposition.group.visible, false);
scenery.update(180, 4);
scenery.refreshRoadAlignment();
scenery.dispose();
console.log('Snow composition checks passed: five regional profiles, scenery and plow-bank instancing, weather pools, road clearance, grounding, determinism, recycling, horizon depth and lifecycle.');
