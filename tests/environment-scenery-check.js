import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import * as THREE from '../vendor/three.module.js';
import { CONFIG } from '../src/config.js';
import { EnvironmentScenery, ENVIRONMENT_DEFINITIONS } from '../src/EnvironmentScenery.js';

const scene = new THREE.Scene();
const horizon = new THREE.Group();
scene.add(horizon);
let roadOffset = 0;
const scenery = new EnvironmentScenery(
  scene,
  z => ({ x: roadOffset + Math.sin(z * 0.001) * 12, y: Math.sin(z * 0.002) * 2 }),
  horizon
);

assert.equal(ENVIRONMENT_DEFINITIONS.length, 5, 'all five named environments have dedicated definitions');
assert.deepEqual(ENVIRONMENT_DEFINITIONS.map(environment => environment.id),
  CONFIG.ENVIRONMENTS.map(environment => environment.prop),
  'scenery registry order and IDs match the active game environment configuration');
assert.equal(scenery.environments.length, 5);
assert.equal(scenery.horizonProfiles.length, 5);
assert.equal(scenery.props.length, 180, 'scenery uses a fixed-size recycled prop pool');
assert.equal(scenery.ringLength, 180 * 19, 'the scenery recycle ring preserves uniform prop spacing');

const expectedArchetypes = [
  ['palm', 'dune', 'coastal-rock'],
  ['cactus', 'mesa', 'dry-shrub'],
  ['pine', 'forest-rock', 'stump'],
  ['lowrise', 'tower', 'streetlight'],
  ['snow-pine', 'snowbank', 'ice-rock']
];

for (let environmentIndex = 0; environmentIndex < 5; environmentIndex++) {
  const environment = scenery.environments[environmentIndex];
  assert.deepEqual(environment.archetypes.map(item => item.id), expectedArchetypes[environmentIndex]);
  assert.equal(environment.archetypes.length, 3);
  for (const item of environment.archetypes) {
    assert.equal(item.mesh.count, 180, 'each archetype uses a fixed-size instanced pool');
    assert.ok(item.geometry.attributes.position.count > 0, item.id + ' has renderable geometry');
    assert.ok(item.geometry.boundingBox.min.y >= -0.15, item.id + ' does not sink materially below the ground plane');
    const halfWidth = Math.max(Math.abs(item.geometry.boundingBox.min.x), Math.abs(item.geometry.boundingBox.max.x));
    assert.ok(item.offset[0] >= CONFIG.ROAD.BARRIER_CENTER + halfWidth * item.scale[1] + 0.5,
      item.id + ' remains clear of the road barrier at maximum scale');
  }
  scenery.setEnvironment(environmentIndex, environmentIndex * 1000);
  assert.equal(scenery.activeIndex, environmentIndex);
  assert.equal(environment.group.visible, true);
  assert.equal(scenery.horizonProfiles[environmentIndex].visible, true);
  assert.equal(scenery.environments.filter(entry => entry.group.visible).length, 1,
    'only one environment prop group is visible at a time');
  assert.equal(scenery.horizonProfiles.filter(group => group.visible).length, 1,
    'only one environment horizon profile is visible at a time');
  assert.ok(scenery.props.every(prop => prop.archetypeIndex >= 0 && prop.archetypeIndex < 3));
}

scenery.setEnvironment(0, 0);
const coastHorizon = scenery.horizonProfiles[0];
assert.equal(coastHorizon.children[0].count, 6,
  'coast distance scene contains six sparse cloud clusters');
const cloudGeometry = coastHorizon.children[0].geometry;
assert.ok(cloudGeometry.boundingBox.max.y > cloudGeometry.boundingBox.min.y,
  'coast clouds use a level, rounded cluster silhouette rather than inverted pointed forms');
const firstCloud = new THREE.Matrix4();
coastHorizon.children[0].getMatrixAt(0, firstCloud);
assert.ok(firstCloud.elements[13] > 100, 'coast clouds sit high in the sky');
assert.equal(scenery.coastline.group.visible, true, 'the coast displays a dedicated shoreline and ocean');
assert.ok(scenery.coastline.beach.isMesh && scenery.coastline.ocean.isMesh,
  'shoreline and ocean use terrain-conformed surface meshes');
assert.ok(scenery.coastline.waterMaterial.isMeshStandardMaterial,
  'ocean uses the standard material path for reliable rendering');
assert.ok(scenery.coastline.ocean.geometry.attributes.position.count > 64 * 100,
  'ocean surface has enough subdivisions to follow changing terrain elevation');
const beachPositions = scenery.coastline.beach.geometry.attributes.position;
const oceanPositions = scenery.coastline.ocean.geometry.attributes.position;
for (let i = 0; i < beachPositions.count; i += 17) {
  const z = beachPositions.getZ(i);
  const expectedY = Math.sin(z * 0.002) * 2 + 0.10;
  assert.ok(Math.abs(beachPositions.getY(i) - expectedY) < 0.015,
    'beach vertices conform to the ground height along hills');
}
for (let i = 0; i < oceanPositions.count; i += 29) {
  const z = oceanPositions.getZ(i);
  const expectedY = Math.sin(z * 0.002) * 2 + 0.14;
  assert.ok(Math.abs(oceanPositions.getY(i) - expectedY) < 0.015,
    'ocean vertices conform to the ground height along hills');
}
assert.ok(scenery.props.every(prop => prop.side === -1),
  'coast props remain on the land side opposite the ocean');
const oceanTimeBefore = scenery.coastline.waterMaterial.userData.time;
scenery.update(1, 0);
assert.ok(scenery.coastline.waterMaterial.userData.time > oceanTimeBefore,
  'ocean waves animate while the coast environment is active');

const forestHorizon = scenery.horizonProfiles[2];
for (const layer of forestHorizon.children) {
  const matrix = new THREE.Matrix4();
  layer.getMatrixAt(0, matrix);
  const scaleY = Math.hypot(matrix.elements[4], matrix.elements[5], matrix.elements[6]);
  assert.ok(Math.abs(matrix.elements[13] - scaleY / 2) < 1e-4,
    'forest mountain and distant tree silhouettes sit on the horizon ground line');
}

scenery.setEnvironment(2, 2000);
const forest = scenery.environments[2];
for (const prop of scenery.props) {
  const archetype = forest.archetypes[prop.archetypeIndex];
  const matrix = new THREE.Matrix4();
  archetype.mesh.getMatrixAt(prop.slot, matrix);
  const scaleY = Math.hypot(matrix.elements[4], matrix.elements[5], matrix.elements[6]);
  const worldBottom = matrix.elements[13] + archetype.geometry.boundingBox.min.y * scaleY;
  const expectedGround = Math.sin(prop.z * 0.002) * 2;
  assert.ok(Math.abs(worldBottom - expectedGround) < 1e-3,
    'forest roadside props contact the actual ground mesh instead of floating');
}

scenery.setEnvironment(3, 1000);
const city = scenery.environments[3];
assert.equal(city.cityBlocks.mesh.count, 160, 'city has a separate dense building layer');
assert.equal(city.group.visible, true, 'city building layer is visible with the city environment');
const cityHorizon = scenery.horizonProfiles[3].children[0];
const cityBuildingMatrix = new THREE.Matrix4();
cityHorizon.getMatrixAt(0, cityBuildingMatrix);
const cityBuildingHeight = Math.hypot(
  cityBuildingMatrix.elements[4], cityBuildingMatrix.elements[5], cityBuildingMatrix.elements[6]
);
assert.ok(Math.abs(cityBuildingMatrix.elements[13] - cityBuildingHeight / 2) < 1e-4,
  'distant city buildings are grounded instead of floating above the skyline base');
const firstCityBlockZ = city.cityBlocks.props[0].z;
const cityBlockMatrix = new THREE.Matrix4();
city.cityBlocks.mesh.getMatrixAt(0, cityBlockMatrix);
const cityBlockHeight = Math.hypot(cityBlockMatrix.elements[4], cityBlockMatrix.elements[5], cityBlockMatrix.elements[6]);
const cityBlockGround = Math.sin(firstCityBlockZ * 0.002) * 2;
assert.ok(Math.abs(cityBlockMatrix.elements[13] - cityBlockHeight / 2 - cityBlockGround) < 1e-3,
  'midground city buildings rest on the terrain ground line');
scenery.update(firstCityBlockZ + 101, 3);
assert.ok(city.cityBlocks.props[0].z > firstCityBlockZ,
  'city buildings recycle ahead of the player without accumulating objects');

// Restore the snow environment before checking road-path alignment below.
scenery.setEnvironment(4, 4000);
const alignmentProp = scenery.props[0];
const alignmentMesh = scenery.environments[4].archetypes[alignmentProp.archetypeIndex].mesh;
const alignmentBefore = new THREE.Matrix4();
alignmentMesh.getMatrixAt(alignmentProp.slot, alignmentBefore);
roadOffset += 25;
scenery.refreshRoadAlignment();
const alignmentAfter = new THREE.Matrix4();
alignmentMesh.getMatrixAt(alignmentProp.slot, alignmentAfter);
assert.ok(Math.abs(alignmentAfter.elements[12] - alignmentBefore.elements[12] - 25) < 1e-4,
  'scenery matrices refresh when the underlying road path changes');

const initialZ = scenery.props[0].z;
scenery.update(initialZ + 101, scenery.activeIndex);
assert.equal(scenery.props[0].z - scenery.props[179].z, 19,
  'recycled first prop remains evenly spaced after the final prop');
scenery.update(initialZ + scenery.ringLength * 2 + 150, scenery.activeIndex);
assert.ok(scenery.props[0].z >= initialZ + scenery.ringLength * 2,
  'large distance advances recycle props until they are ahead of the player');

const trackSource = readFileSync(new URL('../src/track.js', import.meta.url), 'utf8');
assert.match(trackSource, /this\.moon\.position\.set\(0, 90, 1600\)/,
  'moon is placed behind the farthest environment horizon geometry');
assert.match(trackSource, /this\.horizon\.add\(this\.moon\)/,
  'moon remains part of the shared background scene');

scenery.reset(0, 0);
assert.equal(scenery.activeIndex, 0);
assert.ok(scenery.props[0].z >= 0 && scenery.props[0].z < 100);
scenery.dispose();

console.log('Environment scenery checks passed: five unique prop sets, five distinct horizon profiles, instancing, switching, recycling and disposal.');
