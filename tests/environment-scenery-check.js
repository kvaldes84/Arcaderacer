import assert from 'node:assert/strict';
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
assert.equal(scenery.coastline.group.visible, true, 'the coast displays a dedicated shoreline and ocean');
assert.equal(scenery.coastline.beach.count, 64, 'the beach uses a recycled instanced segment pool');
assert.equal(scenery.coastline.ocean.count, 64, 'the animated ocean uses a recycled instanced segment pool');
assert.ok(scenery.props.every(prop => prop.side === -1),
  'coast props remain on the land side opposite the ocean');
const oceanTimeBefore = scenery.coastline.waterMaterial.uniforms.uTime.value;
scenery.update(1, 0);
assert.ok(scenery.coastline.waterMaterial.uniforms.uTime.value > oceanTimeBefore,
  'ocean waves animate while the coast environment is active');

scenery.setEnvironment(3, 1000);
const city = scenery.environments[3];
assert.equal(city.cityBlocks.mesh.count, 160, 'city has a separate dense building layer');
assert.equal(city.group.visible, true, 'city building layer is visible with the city environment');
const firstCityBlockZ = city.cityBlocks.props[0].z;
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

scenery.reset(0, 0);
assert.equal(scenery.activeIndex, 0);
assert.ok(scenery.props[0].z >= 0 && scenery.props[0].z < 100);
scenery.dispose();

console.log('Environment scenery checks passed: five unique prop sets, five distinct horizon profiles, instancing, switching, recycling and disposal.');
