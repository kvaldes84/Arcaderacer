import assert from 'node:assert/strict';
import * as THREE from '../vendor/three.module.js';
import { createTrafficVehicle, disposeTrafficVehicleInstance } from '../src/vehicles.js';
import { createVehicleModel } from '../src/vehicles/VehicleCatalog.js';
import { BumpJumpEnemies } from '../src/bump-jump/EnemyField.js';
import { BumpJumpDestructionController } from '../src/bump-jump/BumpJumpDestructionController.js';

const scene = new THREE.Scene();
const controller = new BumpJumpDestructionController(scene, { maxActiveWrecks: 3 });

function makeEnemy(vehicleType, model, id) {
  scene.add(model);
  return {
    id, vehicleType, vehicleModelId: vehicleType, model,
    speed: 30, z: 100, lane: 0, vehicleHeight: 1.5,
    physics: { lateralVelocity: 2, spin: 0.2 },
    bumpJumpActive: false, bumpJumpDestroyed: true
  };
}

const trafficA = createTrafficVehicle(0, 0x22d7d0);
const trafficB = createTrafficVehicle(1, 0xffd447);
const sharedMeshA = (() => {
  let found = null;
  trafficA.traverse(object => { if (!found && object.isMesh) found = object; });
  return found;
})();
const sharedMeshB = (() => {
  let found = null;
  trafficB.traverse(object => { if (!found && object.isMesh) found = object; });
  return found;
})();
assert.ok(sharedMeshA && sharedMeshB);
assert.equal(sharedMeshA.geometry, sharedMeshB.geometry,
  'traffic instances should retain shared immutable geometry');
let sharedGeometryDisposals = 0;
sharedMeshA.geometry.addEventListener('dispose', () => sharedGeometryDisposals++);

const enemyA = makeEnemy('sedan', trafficA, 'wreck-a');
assert.equal(controller.capture(enemyA, 'stomp'), true);
assert.equal(enemyA.bumpJumpDestructionTransferred, true);
assert.equal(trafficA.visible, true, 'captured wreck becomes visible after gameplay hid it');
assert.equal(trafficA.userData.shadow.visible, false);
assert.equal(trafficA.userData.jumpTarget.visible, false);
assert.equal(controller.activeCount, 1);
assert.equal(controller.capture(enemyA, 'stomp'), false,
  'a destruction event must be captured only once');

const focusAtStart = controller.getCameraFocus();
assert.ok(focusAtStart, 'a destruction event requests a temporary camera focus');
assert.equal(focusAtStart.position.y > trafficA.position.y, true);
assert.equal(focusAtStart.weight, 0, 'camera focus eases in instead of snapping');
const impactBurst = controller.active[0].impactBurst;
assert.equal(scene.children.includes(impactBurst.group), true,
  'a bright impact burst is added to the scene with the wreck');
const initialRingScale = impactBurst.ring.scale.x;

const enemyField = new BumpJumpEnemies([], scene);
enemyField.pool.push(enemyA);
enemyField.active.push(enemyA);
enemyField.removeFromGameplay(enemyA);
assert.equal(enemyField.pool.includes(enemyA), false);
assert.equal(scene.children.includes(trafficA), true,
  'gameplay removal must not remove a model owned by the destruction controller');
assert.equal(trafficA.userData.bumpJumpOwnedResources.disposed, undefined,
  'gameplay removal must not dispose transferred wreck resources');

controller.update(0.05);
assert.ok(Number.isFinite(trafficA.position.y));
assert.ok(Number.isFinite(trafficA.rotation.z));
assert.ok(impactBurst.ring.scale.x > initialRingScale,
  'the impact ring visibly expands during the animation');
assert.ok(controller.getCameraFocus().weight > 0,
  'camera focus eases toward the wreck over multiple frames');

const semiStompModel = createTrafficVehicle(7, 0xe3e8ec);
const semiStomp = makeEnemy('semi', semiStompModel, 'semi-stomp');
assert.equal(controller.capture(semiStomp, 'stomp'), false,
  'semi stomp must not activate destruction presentation');
assert.equal(semiStomp.bumpJumpDestructionTransferred, undefined);

const semiDebrisModel = createTrafficVehicle(7, 0xe3e8ec);
const semiDebris = makeEnemy('semi', semiDebrisModel, 'semi-debris');
assert.equal(controller.capture(semiDebris, 'debris-hazard'), true,
  'the existing semi debris-hazard destruction outcome is eligible');

const customA = createVehicleModel('f40', { paintIndex: 0 });
const customB = createVehicleModel('f40', { paintIndex: 0 });
const ownedGeometry = customA.userData.bumpJumpOwnedResources.geometries[0];
assert.ok(ownedGeometry, 'custom vehicle should expose instance-owned geometry');
let ownedGeometryDisposals = 0;
ownedGeometry.addEventListener('dispose', () => ownedGeometryDisposals++);
const customEnemy = makeEnemy('sedan', customA, 'custom-wreck');
assert.equal(controller.capture(customEnemy, 'stomp'), true);

controller.reset();
assert.equal(controller.activeCount, 0);
assert.equal(controller.getCameraFocus(), null);
assert.equal(scene.children.includes(trafficA), false);
assert.equal(scene.children.includes(semiDebrisModel), false);
assert.equal(scene.children.includes(customA), false);
assert.equal(scene.children.includes(impactBurst.group), false,
  'reset removes temporary impact effects as well as wreck models');
assert.ok(ownedGeometryDisposals > 0,
  'instance-owned custom geometry should be disposed after wreck cleanup');
assert.equal(sharedGeometryDisposals, 0,
  'shared traffic geometry must never be disposed with one wreck');
assert.ok(sharedMeshB.geometry.attributes.position,
  'another vehicle instance must retain usable shared geometry');
assert.equal(customB.userData.bumpJumpOwnedResources.disposed, undefined,
  'cleaning one custom vehicle must not dispose another instance');

// Release test-only models that were intentionally not transferred to the controller.
scene.remove(semiStompModel);
disposeTrafficVehicleInstance(semiStompModel);
disposeTrafficVehicleInstance(trafficB);
disposeTrafficVehicleInstance(customB);

console.log('Bump & Jump destruction visibility checks passed.');
