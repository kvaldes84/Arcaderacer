import assert from 'node:assert/strict';
import * as THREE from '../vendor/three.module.js';
import { EnvironmentScenery } from '../src/EnvironmentScenery.js';

const scene = new THREE.Scene();
const horizon = new THREE.Group();
scene.add(horizon);
const road = (z, lateral = 0, target = null) => {
  const heading = Math.atan2(.012 * Math.cos(z * .001), 1);
  const lateralX = Math.cos(heading), lateralZ = -Math.sin(heading);
  const point = target || {};
  point.x = Math.sin(z * .001) * 12 + lateralX * lateral;
  point.y = Math.sin(z * .002) * 2;
  point.z = z + lateralZ * lateral;
  point.heading = heading;
  point.lateralX = lateralX; point.lateralY = 0; point.lateralZ = lateralZ;
  point.tangentX = Math.sin(heading); point.tangentY = 0; point.tangentZ = Math.cos(heading);
  point.upX = 0; point.upY = 1; point.upZ = 0;
  return point;
};
const scenery = new EnvironmentScenery(scene, road, horizon);
scenery.setEnvironment(0, 0);

const coastPropMaterial = scenery.environments[0].archetypes[0].material;
const desertPropMaterial = scenery.environments[1].archetypes[0].material;
const coastHorizonMaterial = scenery.horizonProfiles[0].children[0].material;
const coastOpacity = coastPropMaterial.opacity;
const desertOpacity = desertPropMaterial.opacity;
const coastHorizonOpacity = coastHorizonMaterial.opacity;
const coastTransparent = coastPropMaterial.transparent;
const coastDepthWrite = coastPropMaterial.depthWrite;

scenery.setGeographicTransition(0, 1, 0.5, 100);
assert.equal(scenery.activeIndex, 1, 'incoming environment owns the active procedural update');
assert.equal(scenery.environments[0].group.visible, true, 'outgoing physical region remains present during the journey');
assert.equal(scenery.environments[1].group.visible, true, 'incoming physical region is present during the journey');
assert.equal(scenery.horizonProfiles[0].visible, true);
assert.equal(scenery.horizonProfiles[1].visible, true);
assert.equal(coastPropMaterial.opacity, coastOpacity, 'outgoing scenery is never opacity-faded');
assert.equal(desertPropMaterial.opacity, desertOpacity, 'incoming scenery is never opacity-faded');
assert.equal(coastHorizonMaterial.opacity, coastHorizonOpacity, 'horizon materials retain authored opacity');
assert.equal(coastPropMaterial.transparent, coastTransparent, 'transition does not change transparency state');
assert.equal(coastPropMaterial.depthWrite, coastDepthWrite, 'transition does not disable depth writing');

scenery.setGeographicTransition(0, 1, 0.75, 400);
assert.equal(coastPropMaterial.opacity, coastOpacity);
assert.equal(desertPropMaterial.opacity, desertOpacity);

scenery.setGeographicTransition(0, 1, 1, 740);
assert.equal(scenery.environments[0].group.visible, false);
assert.equal(scenery.horizonProfiles[0].visible, false);
assert.equal(scenery.environments[1].group.visible, true);
assert.equal(scenery.horizonProfiles[1].visible, true);
assert.equal(coastPropMaterial.opacity, coastOpacity);
assert.equal(desertPropMaterial.opacity, desertOpacity);
assert.equal(coastPropMaterial.transparent, coastTransparent);
assert.equal(coastPropMaterial.depthWrite, coastDepthWrite);

scenery.reset(0, 2);
assert.equal(scenery.environments.filter(environment => environment.group.visible).length, 1,
  'reset returns to a single active environment without stale transition visibility');
assert.equal(scenery.transitionState, null);

for (let fromIndex = 0; fromIndex < 5; fromIndex++) {
  const toIndex = (fromIndex + 1) % 5;
  scenery.reset(0, fromIndex);
  scenery.setGeographicTransition(fromIndex, toIndex, 0.4, 100);
  for (const root of scenery.getTransitionRoots(fromIndex)) {
    assert.equal(root.visible, true, 'outgoing geographic content remains visible during each directed journey');
  }
  for (const root of scenery.getTransitionRoots(toIndex)) {
    assert.equal(root.visible, true, 'incoming geographic content is visible during each directed journey');
  }
  scenery.setGeographicTransition(fromIndex, toIndex, 1, 1380);
  for (const root of scenery.getTransitionRoots(fromIndex)) {
    assert.equal(root.visible, false, 'outgoing geographic content recedes after the journey completes');
  }
  for (const root of scenery.getTransitionRoots(toIndex)) {
    assert.equal(root.visible, true, 'destination geographic content remains after completion');
  }
}
scenery.reset(0, 3);
const incomingSnowCamera = new THREE.PerspectiveCamera();
incomingSnowCamera.position.set(-11, 8, 920);
scenery.setGeographicTransition(3, 4, 0.5, 100, { camera: incomingSnowCamera });
assert.ok(scenery.snowComposition.weather.previousCameraPosition.distanceTo(incomingSnowCamera.position) < 1e-6,
  'incoming Snow weather initializes against the live camera');
scenery.setGeographicTransition(3, 4, 1, 1380);

scenery.reset(0, 4);
const transitionCamera = new THREE.PerspectiveCamera();
transitionCamera.position.set(17, 9, 1260);
transitionCamera.quaternion.setFromAxisAngle(new THREE.Vector3(0, 1, 0), 0.18);
const snowFlakeBaseOpacity = scenery.snowComposition.weather.flakeMaterial.uniforms.uTransitionOpacity.value;
const snowGroundBaseOpacity = scenery.snowComposition.weather.groundMaterial.uniforms.uTransitionOpacity.value;
scenery.setGeographicTransition(4, 0, 0.5, 100, { camera: transitionCamera });
assert.ok(scenery.snowComposition.weather.previousCameraPosition.distanceTo(transitionCamera.position) < 1e-6,
  'outgoing Snow weather reanchors to the live camera before resuming after inactivity');
assert.equal(scenery.snowComposition.weather.flakeMaterial.uniforms.uTransitionOpacity.value, snowFlakeBaseOpacity,
  'airborne snow shader is not opacity-faded during a geographic journey');
assert.equal(scenery.snowComposition.weather.groundMaterial.uniforms.uTransitionOpacity.value, snowGroundBaseOpacity,
  'ground drift shader is not opacity-faded during a geographic journey');
scenery.setGeographicTransition(4, 0, 1, 1380);
assert.equal(scenery.snowComposition.weather.flakeMaterial.uniforms.uTransitionOpacity.value, snowFlakeBaseOpacity,
  'airborne snow shader restores its pre-transition opacity');
assert.equal(scenery.snowComposition.weather.groundMaterial.uniforms.uTransitionOpacity.value, snowGroundBaseOpacity,
  'ground drift shader restores its pre-transition opacity');
scenery.dispose();
console.log('Environment scenery transition checks passed.');
