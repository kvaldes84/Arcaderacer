import assert from 'node:assert/strict';
import * as THREE from '../vendor/three.module.js';
import { EnvironmentScenery } from '../src/EnvironmentScenery.js';

const scene = new THREE.Scene();
const horizon = new THREE.Group();
scene.add(horizon);
const road = z => ({ x: Math.sin(z * .001) * 12, y: Math.sin(z * .002) * 2, z });
const scenery = new EnvironmentScenery(scene, road, horizon);
scenery.setEnvironment(0, 0);

const coastPropMaterial = scenery.environments[0].archetypes[0].material;
const desertPropMaterial = scenery.environments[1].archetypes[0].material;
const coastHorizonMaterial = scenery.horizonProfiles[0].children[0].material;
scenery.setTransition(0, 1, 0.5, 100);
const snowFlakeOpacity = scenery.snowComposition.weather.flakeMaterial.uniforms.uTransitionOpacity.value;
const snowGroundOpacity = scenery.snowComposition.weather.groundMaterial.uniforms.uOpacity.value;

assert.equal(scenery.activeIndex, 1, 'incoming environment owns the active procedural update');
assert.equal(scenery.environments[0].group.visible, true, 'outgoing roadside composition remains visible');
assert.equal(scenery.environments[1].group.visible, true, 'incoming roadside composition becomes visible');
assert.equal(scenery.horizonProfiles[0].visible, true);
assert.equal(scenery.horizonProfiles[1].visible, true);
assert.ok(Math.abs(coastPropMaterial.opacity - 0.5) < 1e-6);
assert.ok(Math.abs(desertPropMaterial.opacity - 0.5) < 1e-6);
assert.ok(Math.abs(coastHorizonMaterial.opacity - 0.5) < 1e-6);
assert.equal(coastPropMaterial.transparent, true);
assert.equal(coastPropMaterial.depthWrite, false);
assert.equal(snowFlakeOpacity, 1, 'inactive Snow shader remains untouched outside its transition');
assert.equal(snowGroundOpacity, 0.18, 'inactive Snow weather uniforms retain their authored values');

scenery.setTransition(0, 1, 0.75, 400);
assert.ok(Math.abs(coastPropMaterial.opacity - 0.25) < 1e-6);
assert.ok(Math.abs(desertPropMaterial.opacity - 0.75) < 1e-6);

scenery.setTransition(0, 1, 1, 740);
assert.equal(scenery.environments[0].group.visible, false);
assert.equal(scenery.horizonProfiles[0].visible, false);
assert.equal(scenery.environments[1].group.visible, true);
assert.equal(scenery.horizonProfiles[1].visible, true);
assert.equal(coastPropMaterial.opacity, 1, 'outgoing material restores its authored opacity');
assert.equal(desertPropMaterial.opacity, 1, 'incoming material restores its authored opacity');
assert.equal(coastPropMaterial.transparent, false, 'outgoing material restores opaque rendering');
assert.equal(coastPropMaterial.depthWrite, true, 'outgoing material restores depth writing');

scenery.reset(0, 2);
assert.equal(scenery.environments.filter(environment => environment.group.visible).length, 1,
  'reset returns to a single active environment without stale transition visibility');
assert.equal(scenery.transitionState, null);
scenery.dispose();
console.log('Environment scenery transition checks passed.');
