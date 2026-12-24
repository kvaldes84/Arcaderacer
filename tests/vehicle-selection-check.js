import assert from 'node:assert/strict';
import * as THREE from '../vendor/three.module.js';
import { CONFIG } from '../src/config.js';
import { Physics } from '../src/physics.js';
import { animateCar, createTrafficVehicle } from '../src/vehicles.js';
import {
  VEHICLE_CATALOG, NPC_RACER_VEHICLE_IDS, getSelectedVehicleId,
  setSelectedVehicleId, getSelectedPaintIndex, setSelectedPaintIndex, createVehicleModel
} from '../src/vehicles/VehicleCatalog.js';
import { RaceSim } from '../src/race/RaceSim.js';
import { BumpJumpEnemies } from '../src/bump-jump/EnemyField.js';
import { Traffic } from '../src/traffic.js';
import { createRng } from '../src/rng/mulberry32.js';

const values = new Map();
Object.defineProperty(globalThis, 'localStorage', {
  configurable: true,
  value: {
    getItem: key => values.has(key) ? values.get(key) : null,
    setItem: (key, value) => values.set(key, String(value)),
    removeItem: key => values.delete(key)
  }
});

assert.equal(getSelectedVehicleId(), 'default',
  'a fresh install defaults to the original player vehicle');
assert.equal(setSelectedVehicleId('f40'), 'f40');
assert.equal(getSelectedVehicleId(), 'f40',
  'the selected vehicle is restored from the one persistent selection key');
assert.equal(setSelectedVehicleId('not-a-vehicle'), 'default',
  'invalid saved IDs safely fall back to the default vehicle');
assert.deepEqual(VEHICLE_CATALOG.map(vehicle => vehicle.paints.length), [4,4,4,4,4], 'each vehicle has four paint designs');
assert.equal(getSelectedPaintIndex('bronco2'), 0, 'Bronco II defaults to its Eddie Bauer two-tone design');
assert.equal(setSelectedPaintIndex('bronco2', 3), 3, 'Bronco II can select the fourth paint');
assert.equal(getSelectedPaintIndex('bronco2'), 3, 'Bronco II paint choice persists');
const broncoPaints = VEHICLE_CATALOG.find(vehicle => vehicle.id === 'bronco2').paints;
assert.equal(broncoPaints[3].secondary, broncoPaints[3].body, 'Bronco II silver-gray design is one-tone');
values.clear();

const taskAPhysics = JSON.stringify(CONFIG.CAR);
const physicsBaseline = new Physics();
const vehicleIds = VEHICLE_CATALOG.map(vehicle => vehicle.id);
const boundsAudit = [];
const trafficManager = new Traffic(new THREE.Scene());
assert.deepEqual(vehicleIds, ['default', 'iroc', 'f40', 'mustang', 'bronco2'],
  'the catalogue contains the default and exactly four approved new vehicles');
assert.deepEqual(VEHICLE_CATALOG.map(vehicle => vehicle.name),
  ['MAIN', 'IROC', 'F40', 'GT', 'BRONCO II'],
  'vehicle selection displays the approved concise names in catalogue order');

for (const id of vehicleIds) {
  const model = createVehicleModel(id);
  const data = model.userData;
  model.updateMatrixWorld(true);
  const measured = new THREE.Box3().makeEmpty();
  measured.expandByObject(data.body, true);
  const measuredSize = new THREE.Vector3();
  measured.getSize(measuredSize);
  assert.ok(data.geometryBounds && data.vehicleBounds,
    id + ' exposes measured physical geometry and a gameplay collision envelope');
  assert.equal(data.geometryBounds.halfWidth, Math.max(Math.abs(measured.min.x), Math.abs(measured.max.x)),
    id + ' geometry width encloses the body on both sides of the vehicle root');
  assert.equal(data.geometryBounds.halfLength, Math.max(Math.abs(measured.min.z), Math.abs(measured.max.z)),
    id + ' geometry length encloses the body at both ends of the vehicle root');
  assert.ok(Math.abs(data.geometryBounds.height - measuredSize.y) < 1e-6,
    id + ' geometry height is measured from its physical body envelope');

  assert.equal(data.wheels?.length, 4, id + ' exposes the four shared wheel pivots');
  assert.ok(data.motion && data.shadow?.isMesh && data.jumpTarget?.isGroup,
    id + ' exposes the shared animation, shadow, and jump-reticle interfaces');
  assert.ok(data.driverWindowAnchor?.isVector3,
    id + ' exposes its driver-window anchor');
  assert.equal(data.rootGroundOffset, CONFIG.CAR.ROOT_GROUND_OFFSET,
    id + ' uses the shared player root-ground offset');
  assert.ok(Array.isArray(data.brakeLights),
    id + ' exposes a consistent brake-light collection');
  assert.ok(data.wheels.every(wheel => wheel.userData.tire?.isMesh),
    id + ' has animated tire meshes on all four pivots');
  const wheelBefore = data.wheels.map(wheel => wheel.userData.tire.rotation.x);
  animateCar(model, 38, 0.35, 1 / 60);
  assert.ok(data.wheels.every((wheel, index) =>
    Math.abs(wheel.userData.tire.rotation.x - wheelBefore[index]) > 0),
  id + ' wheels animate through the shared animation function');
  assert.equal(JSON.stringify(CONFIG.CAR), taskAPhysics,
    id + ' construction and animation do not alter any Task A vehicle physics value');
  assert.deepEqual(new Physics(), physicsBaseline,
    id + ' uses the same Physics class and initial state as every other vehicle');
  if (id === 'default') {
    assert.equal(data.vehicleBounds.halfWidth, CONFIG.TIME.CAR_WIDTH / 2,
      'default collision width remains unchanged');
    assert.equal(data.vehicleBounds.halfLength, CONFIG.TRAFFIC.COLLISION_DISTANCE / 2,
      'default collision length remains unchanged');
    assert.equal(data.vehicleBounds.barrierHalfWidth, CONFIG.CAR.BODY_HALF_WIDTH,
      'default barrier envelope remains unchanged');
    assert.equal(data.vehicleBounds.bumpHeight, CONFIG.BUMP_JUMP.COLLISIONS.PLAYER_HEIGHT,
      'default Bump & Jump vertical envelope remains unchanged');
  } else {
    assert.equal(data.vehicleBounds.halfWidth, data.geometryBounds.halfWidth,
      id + ' collision width exactly follows its measured geometry');
    assert.equal(data.vehicleBounds.halfLength, data.geometryBounds.halfLength,
      id + ' collision length exactly follows its measured geometry');
    assert.equal(data.vehicleBounds.barrierHalfWidth, data.geometryBounds.halfWidth,
      id + ' road-edge and barrier width exactly follows its measured geometry');
    assert.equal(data.vehicleBounds.bumpHeight, data.geometryBounds.heightAboveRoad,
      id + ' Bump & Jump vertical envelope reaches the measured roof from road level');
  }

  trafficManager.setPlayerBounds(data.vehicleBounds);
  assert.equal(trafficManager.playerState.halfWidth, data.vehicleBounds.halfWidth,
    id + ' Endless traffic collision width uses the selected model envelope');
  assert.equal(trafficManager.playerState.halfLength, data.vehicleBounds.halfLength,
    id + ' Endless traffic collision length uses the selected model envelope');

  const sim = new RaceSim({
    seed: 0xB0A + vehicleIds.indexOf(id),
    playerVehicleId: id,
    playerVehicleBounds: data.vehicleBounds,
    vehicleBoundsByRacerId: { 'npc-1': data.vehicleBounds }
  });
  const simPlayer = sim.getPlayer();
  assert.equal(simPlayer.vehicleModelId, id,
    id + ' selected model identity reaches the Cup simulation');
  assert.equal(simPlayer.halfWidth, data.vehicleBounds.halfWidth,
    id + ' Cup collision width uses the selected model envelope');
  assert.equal(simPlayer.halfLength, data.vehicleBounds.halfLength,
    id + ' Cup collision length uses the selected model envelope');
  assert.equal(simPlayer.barrierHalfWidth, data.vehicleBounds.barrierHalfWidth,
    id + ' Cup barrier width uses the selected model envelope');
  const simNpc = sim.racers.find(racer => racer.id === 'npc-1');
  assert.equal(simNpc.halfWidth, data.vehicleBounds.halfWidth,
    id + ' Cup opponent model bounds can be assigned from its rendered model');
  boundsAudit.push({
    id,
    geometry: {
      width: Number(data.geometryBounds.width.toFixed(3)),
      height: Number(data.geometryBounds.height.toFixed(3)),
      roofAboveRoad: Number(data.geometryBounds.heightAboveRoad.toFixed(3)),
      length: Number(data.geometryBounds.length.toFixed(3))
    },
    collision: {
      halfWidth: Number(data.vehicleBounds.halfWidth.toFixed(3)),
      halfLength: Number(data.vehicleBounds.halfLength.toFixed(3)),
      barrierHalfWidth: Number(data.vehicleBounds.barrierHalfWidth.toFixed(3)),
      bumpHeight: Number(data.vehicleBounds.bumpHeight.toFixed(3))
    }
  });
}

const cupOpponentModels = new Set();
for (let seed = 1; seed <= 80; seed++) {
  const sim = new RaceSim({ seed });
  for (const racer of sim.racers) {
    if (!racer.isPlayer) cupOpponentModels.add(racer.vehicleModelId);
  }
}
for (const id of NPC_RACER_VEHICLE_IDS) {
  assert.ok(cupOpponentModels.has(id), 'Cup NPC randomization includes ' + id);
}

const enemyField = new BumpJumpEnemies([], new THREE.Scene());
enemyField.rng = createRng(0x5eedf00d);
const bumpEnemyModels = new Set();
for (let i = 0; i < 360; i++) {
  const typeIndex = [0, 1, 2, 3, 4, 5][i % 6];
  const enemy = enemyField.createPooledCar(typeIndex);
  if (['iroc', 'f40', 'mustang', 'bronco2'].includes(enemy.vehicleModelId)) {
    bumpEnemyModels.add(enemy.vehicleModelId);
    assert.equal(enemy.halfWidth, enemy.model.userData.vehicleBounds.halfWidth,
      enemy.vehicleModelId + ' Bump & Jump enemy width matches its rendered geometry');
    assert.equal(enemy.halfLength, enemy.model.userData.vehicleBounds.halfLength,
      enemy.vehicleModelId + ' Bump & Jump enemy length matches its rendered geometry');
    assert.equal(enemy.vehicleHeight, enemy.model.userData.vehicleBounds.bumpHeight,
      enemy.vehicleModelId + ' Bump & Jump enemy height matches its rendered geometry');
  }
}
for (const id of ['iroc', 'f40', 'mustang', 'bronco2']) {
  assert.ok(bumpEnemyModels.has(id), 'Bump & Jump enemy randomization includes ' + id);
}

for (let index = 0; index < 8; index++) {
  const trafficModel = createTrafficVehicle(index);
  assert.ok(!['player-iroc', 'player-ferrari-f40-1988',
    'player-1989-mustang-gt-50-hatchback',
    'player-1989-ford-bronco-ii-eddie-bauer-4x4'].includes(trafficModel.name),
  'civilian traffic type ' + index + ' does not use a new player model');
}

console.log('Task F vehicle selection and geometry-bounds checks passed:', JSON.stringify({
  selectableVehicles: vehicleIds,
  boundsAudit,
  cupOpponentModels: [...cupOpponentModels].sort(),
  bumpJumpEnemyModels: [...bumpEnemyModels].sort(),
  civilianTrafficUnchanged: true,
  physicsValuesIdentical: true
}));
