import assert from 'node:assert/strict';
import * as THREE from '../vendor/three.module.js';
import { createTrafficVehicle, disposeTrafficVehicleInstance } from '../src/vehicles.js';
import { createVehicleModel } from '../src/vehicles/VehicleCatalog.js';
import { BumpJumpEnemies } from '../src/bump-jump/EnemyField.js';
import { BumpJumpDestructionController } from '../src/bump-jump/BumpJumpDestructionController.js';
import { createVehicleBreakup, updateVehicleBreakup, disposeVehicleBreakup } from '../src/bump-jump/VehicleBreakup.js';

const scene = new THREE.Scene();

function checkOrdinaryCarBreakupIsolation() {
  for (const id of ['default', 'iroc', 'f40', 'mustang']) {
    const first = createVehicleModel(id, { paintIndex: 0 });
    const second = createVehicleModel(id, { paintIndex: 0 });
    scene.add(first, second);
    const firstWheels = first.userData.wheels.slice();
    const secondWheels = second.userData.wheels.slice();
    const pieces = createVehicleBreakup(scene, first, id, -1);
    assert.ok(pieces.length >= 2, id + ' detaches actual wheel assemblies');
    assert.equal(firstWheels.filter(wheel => wheel.parent === scene).length, 2,
      id + ' detaches only the two wheels on the impact-facing side');
    assert.ok(secondWheels.every(wheel => wheel.parent === second),
      id + ' does not detach parts from another vehicle instance');
    if (id === 'f40' || id === 'mustang') {
      assert.ok(pieces.length > 2, id + ' also detaches separately modeled body assemblies');
    }
    updateVehicleBreakup(pieces, 0.05);
    assert.ok(pieces.every(piece => Number.isFinite(piece.object.position.x) &&
      Number.isFinite(piece.object.rotation.z)), id + ' debris motion remains finite');
    disposeVehicleBreakup(pieces);
    assert.equal(pieces.length, 0);
    assert.ok(secondWheels.every(wheel => wheel.parent === second),
      id + ' cleanup leaves the independent instance intact');
    scene.remove(first, second);
    disposeTrafficVehicleInstance(first);
    disposeTrafficVehicleInstance(second);
  }
}

checkOrdinaryCarBreakupIsolation();

function checkHeavyTruckBreakup() {
  for (const side of [-1, 1]) {
    for (const [id, index, expectedNames] of [
      ['box-truck', 6, ['box-truck-front-wheel', 'box-truck-rear-wheel', 'box-truck-cab', 'box-truck-cargo-body']],
      ['semi', 7, ['semi-tractor-wheel', 'semi-trailer-wheel', 'semi-tractor', 'semi-trailer']]
    ]) {
      const model = createTrafficVehicle(index, id === 'semi' ? 0xe3e8ec : 0x3f9eff);
      const roadCenterY = 6.5;
      model.position.set(0, roadCenterY + model.userData.rootGroundOffset, 120);
      scene.add(model);
      const originalWheels = model.userData.wheels.slice();
      const cab = model.userData.body;
      const cargo = model.userData.trailerBody;
      const pieces = createVehicleBreakup(scene, model, id, side);
      assert.deepEqual(pieces.map(piece => piece.name).sort(), expectedNames.slice().sort(),
        id + ' exposes the expected bounded component set');
      assert.equal(pieces.length, 4, id + ' breakup stays within four independently animated pieces');

      const cabPiece = pieces.find(piece => piece.name === (id === 'semi' ? 'semi-tractor' : 'box-truck-cab'));
      const cargoPiece = pieces.find(piece => piece.name === (id === 'semi' ? 'semi-trailer' : 'box-truck-cargo-body'));
      assert.ok(cabPiece && cargoPiece, id + ' separates its two major modeled assemblies');
      assert.equal(cab.parent, cabPiece.object, id + ' cab/tractor remains inside its detached assembly');
      assert.equal(cargo.parent, cargoPiece.object, id + ' cargo/trailer remains inside its detached assembly');
      const detachedWheels = originalWheels.filter(wheel => wheel.parent === scene);
      assert.equal(detachedWheels.length, 2, id + ' sheds two impact-side wheel assemblies');
      assert.ok(detachedWheels.every(wheel => Math.sign(wheel.position.x) === side),
        id + ' sheds wheels from the impact-facing side only');
      assert.ok(originalWheels.every(wheel =>
        wheel.parent === scene || pieces.some(piece => piece.object === wheel.parent)),
        id + ' keeps every remaining wheel attached to the correct moving assembly');

      const trailerYawBefore = cargoPiece.object.rotation.y;
      updateVehicleBreakup(pieces, 0.05);
      assert.ok(pieces.every(piece => Number.isFinite(piece.object.position.x) &&
        Number.isFinite(piece.object.position.y) && Number.isFinite(piece.object.rotation.z)),
        id + ' component motion remains finite');
      if (id === 'semi') {
        assert.ok(Math.sign(cargoPiece.object.rotation.y - trailerYawBefore) === side,
          'semi trailer swings around its modeled fifth-wheel pivot in the impact direction');
      }
      assert.ok(pieces.every(piece => Number.isFinite(piece.floorY) && piece.floorY > roadCenterY),
        id + ' debris floor follows the elevated road surface rather than world zero');
      disposeVehicleBreakup(pieces);
      assert.equal(pieces.length, 0, id + ' cleanup releases every detached assembly');
      scene.remove(model);
      disposeTrafficVehicleInstance(model);
    }
  }
}

checkHeavyTruckBreakup();
function checkSUVPickupBreakup() {
  for (const side of [-1, 1]) {
    for (const [id, index, expectedNames, mainParts] of [
      ['suv', 3, ['suv-front-wheel', 'suv-rear-wheel', 'suv-cabin', 'suv-front-clip'], ['cabin', 'frontClip']],
      ['pickup', 4, ['pickup-front-wheel', 'pickup-rear-wheel', 'pickup-cab', 'pickup-bed'], ['cabin', 'cargoBed']]
    ]) {
      const model = createTrafficVehicle(index, id === 'suv' ? 0x38a9e8 : 0xd58a36);
      const second = createTrafficVehicle(index, 0x34c99a);
      model.position.set(0, 6.5 + model.userData.rootGroundOffset, 140);
      scene.add(model, second);
      const originalWheels = model.userData.wheels.slice();
      const secondAssemblies = mainParts.map(key => model === second ? null : second.userData[key]);
      const pieces = createVehicleBreakup(scene, model, id, side);
      assert.deepEqual(pieces.map(piece => piece.name).sort(), expectedNames.slice().sort(),
        id + ' detaches its modeled heavy-vehicle assemblies');
      assert.equal(pieces.length, 4, id + ' breakup stays within four independently animated pieces');
      const cabinPiece = pieces.find(piece => piece.name === (id === 'suv' ? 'suv-cabin' : 'pickup-cab'));
      const secondaryPiece = pieces.find(piece => piece.name === (id === 'suv' ? 'suv-front-clip' : 'pickup-bed'));
      assert.equal(model.userData[mainParts[0]].parent, cabinPiece.object,
        id + ' primary upper assembly is detached as one unit');
      assert.equal(model.userData[mainParts[1]].parent, secondaryPiece.object,
        id + ' secondary assembly is detached as one unit');
      const detachedWheels = originalWheels.filter(wheel => wheel.parent === scene);
      assert.equal(detachedWheels.length, 2, id + ' sheds exactly two impact-side wheels');
      assert.ok(detachedWheels.every(wheel => Math.sign(wheel.position.x) === side),
        id + ' sheds wheels from the impact-facing side only');
      assert.ok(originalWheels.every(wheel =>
        wheel.parent === model || wheel.parent === scene ||
        pieces.some(piece => piece.object === wheel.parent)),
        id + ' keeps remaining wheels attached to the vehicle or their moving assembly');
      assert.ok(second.userData[mainParts[0]].parent === second.userData.body &&
        second.userData[mainParts[1]].parent === second.userData.body,
        id + ' does not detach components from a second vehicle instance');
      updateVehicleBreakup(pieces, 0.05);
      assert.ok(pieces.every(piece => Number.isFinite(piece.object.position.x) &&
        Number.isFinite(piece.object.position.y) && Number.isFinite(piece.object.rotation.z)),
        id + ' breakup motion remains finite');
      assert.ok(pieces.every(piece => Number.isFinite(piece.floorY) && piece.floorY > 6.5),
        id + ' debris floor follows elevated road geometry');
      disposeVehicleBreakup(pieces);
      assert.equal(pieces.length, 0, id + ' cleanup releases every detached assembly');
      scene.remove(model, second);
      disposeTrafficVehicleInstance(model);
      disposeTrafficVehicleInstance(second);
    }
  }
}

function checkBroncoIIHeavyBreakup() {
  for (const side of [-1, 1]) {
    const model = createVehicleModel('bronco2', { paintIndex: 0 });
    model.position.set(0, 6.5 + model.userData.rootGroundOffset, 160);
    scene.add(model);
    const originalWheels = model.userData.wheels.slice();
    const pieces = createVehicleBreakup(scene, model, 'bronco2', side);
    assert.deepEqual(pieces.map(piece => piece.name).sort(),
      ['front-bumper', 'rear-bumper', 'wheel', 'wheel'].sort(),
      'Bronco II breakup uses its actual bumpers and impact-side wheels');
    assert.equal(originalWheels.filter(wheel => wheel.parent === scene).length, 2,
      'Bronco II sheds only the two wheels on the impact-facing side');
    assert.ok(originalWheels.filter(wheel => wheel.parent === scene)
      .every(wheel => Math.sign(wheel.position.x) === side),
      'Bronco II wheel selection follows the impact side');
    for (const id of ['front-bumper', 'rear-bumper']) {
      const piece = pieces.find(candidate => candidate.name === id);
      assert.ok(piece.object.children.some(child => child.name.startsWith('bronco-')),
        'Bronco II ' + id + ' uses existing modeled geometry');
    }
    updateVehicleBreakup(pieces, 0.05);
    assert.ok(pieces.every(piece => Number.isFinite(piece.object.position.x) &&
      Number.isFinite(piece.object.rotation.z)), 'Bronco II breakup motion remains finite');
    disposeVehicleBreakup(pieces);
    scene.remove(model);
    disposeTrafficVehicleInstance(model);
  }
}

checkSUVPickupBreakup();
checkBroncoIIHeavyBreakup();

function checkPlayerCrashPresentation() {
  const playerController = new BumpJumpDestructionController(scene, { maxActiveWrecks: 6 });
  for (const id of ['default', 'iroc', 'f40', 'mustang', 'bronco2']) {
    const original = createVehicleModel(id, { paintIndex: 0 });
    const wreck = createVehicleModel(id, { paintIndex: 0 });
    scene.add(original, wreck);
    const originalWheels = original.userData.wheels.slice();
    const crashVehicle = {
      id: 'player-crash-' + id,
      vehicleType: 'player',
      vehicleModelId: id,
      model: wreck,
      physics: { lateralVelocity: 2.5, spin: 0.4 },
      lane: 0,
      vehicleHeight: original.userData.vehicleBounds?.heightAboveRoad ?? 1.4
    };
    assert.equal(playerController.capture(crashVehicle, 'player-crash'), true,
      id + ' creates a dedicated player wreck');
    assert.equal(original.visible, true,
      id + ' keeps the reusable player model visible and untouched');
    assert.ok(originalWheels.every(wheel => wheel.parent === original),
      id + ' does not detach components from the reusable player model');
    assert.ok(wreck.userData.bumpJumpBreakupApplied,
      id + ' applies breakup only to the dedicated crash instance');
    assert.ok(playerController.active[0].duration >= 2.5,
      id + ' uses the longer player-specific crash presentation');
    assert.equal(playerController.active[0].impactBurst.shards.length, 12,
      id + ' receives the larger player-only impact burst');
    const shardDirections = playerController.active[0].impactBurst.shards.map(shard =>
      Math.round(Math.atan2(shard.mesh.position.z, shard.mesh.position.x) * 1000)
    );
    assert.equal(new Set(shardDirections).size, 12,
      id + ' spreads player impact fragments across twelve distinct directions');
    assert.equal(playerController.active[0].impactBurst.sparks.length, 14,
      id + ' receives a separate fourteen-spark impact spray');
    assert.equal(playerController.active[0].impactBurst.smoke.length, 3,
      id + ' receives a three-puff smoke burst');
    let sparksDisposed = false;
    let smokeDisposed = false;
    playerController.active[0].impactBurst.sparkMaterial.addEventListener('dispose', () => {
      sparksDisposed = true;
    });
    playerController.active[0].impactBurst.smokeMaterial.addEventListener('dispose', () => {
      smokeDisposed = true;
    });
    assert.ok(playerController.active[0].breakup.length >= 2,
      id + ' detaches supported real components or wheel assemblies');
    playerController.update(0.05);
    assert.ok(Number.isFinite(wreck.position.y) &&
      Number.isFinite(wreck.rotation.z), id + ' player wreck motion remains finite');
    assert.ok(playerController.active[0].impactBurst.sparkMaterial.opacity < 1 &&
      playerController.active[0].impactBurst.smokeMaterial.opacity < 0.34,
      id + ' sparks and smoke fade cleanly during the impact sequence');
    playerController.reset();
    assert.equal(sparksDisposed, true, id + ' disposes the player spark material during cleanup');
    assert.equal(smokeDisposed, true, id + ' disposes the player smoke material during cleanup');
    assert.equal(scene.children.includes(wreck), false,
      id + ' crash instance is removed during deterministic cleanup');
    assert.ok(originalWheels.every(wheel => wheel.parent === original),
      id + ' retains all original player components after cleanup');
    scene.remove(original);
    disposeTrafficVehicleInstance(original);
  }
}

checkPlayerCrashPresentation();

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

const heavyController = new BumpJumpDestructionController(scene, { maxActiveWrecks: 3 });
const boxOneModel = createTrafficVehicle(6, 0xff8a36);
const boxTwoModel = createTrafficVehicle(6, 0x39d99a);
const semiOneModel = createTrafficVehicle(7, 0xe3e8ec);
const semiTwoModel = createTrafficVehicle(7, 0xb9c1c8);
const boxOne = makeEnemy('box-truck', boxOneModel, 'box-one');
const boxTwo = makeEnemy('box-truck', boxTwoModel, 'box-two');
const semiOne = makeEnemy('semi', semiOneModel, 'semi-one');
const semiTwo = makeEnemy('semi', semiTwoModel, 'semi-two');
assert.equal(heavyController.capture(boxOne, 'stomp'), true);
assert.equal(heavyController.capture(boxOne, 'stomp'), false,
  'repeated box-truck destruction events are captured only once');
assert.equal(heavyController.capture(boxTwo, 'collision'), true);
assert.equal(heavyController.capture(semiOne, 'debris-hazard'), true);
assert.equal(heavyController.capture(semiTwo, 'debris-hazard'), true);
assert.equal(heavyController.activeCount, 3,
  'active heavy wrecks remain within the configured presentation cap');
assert.equal(scene.children.includes(boxOneModel), false,
  'the oldest wreck is released when the active-wreck cap is reached');
heavyController.update(0.05);
heavyController.reset();
assert.equal(heavyController.activeCount, 0,
  'reset deterministically cleans multiple simultaneous heavy wrecks');
assert.ok([boxOneModel, boxTwoModel, semiOneModel, semiTwoModel].every(model =>
  !scene.children.includes(model)), 'all captured heavy models are removed during cleanup');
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
