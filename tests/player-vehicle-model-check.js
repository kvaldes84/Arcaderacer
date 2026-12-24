import assert from 'node:assert/strict';
import * as THREE from '../vendor/three.module.js';
import { CONFIG } from '../src/config.js';
import { createCar, createIROC, animateCar } from '../src/vehicles.js';

function countTriangles(root) {
  let triangles = 0;
  let meshes = 0;
  const materials = new Set();
  const materialTypes = new Set();
  root.traverse(object => {
    if (!object.isMesh || !object.geometry) return;
    meshes++;
    const indexCount = object.geometry.index?.count;
    const positionCount = object.geometry.getAttribute('position')?.count || 0;
    triangles += (indexCount ?? positionCount) / 3;
    for (const material of Array.isArray(object.material) ? object.material : [object.material]) {
      if (!material) continue;
      materials.add(material);
      materialTypes.add(material.type);
    }
  });
  return { triangles, meshes, materialCount: materials.size, materialTypes: [...materialTypes].sort() };
}

function boundsOf(object) {
  object.updateMatrixWorld(true);
  const bounds = new THREE.Box3().setFromObject(object);
  const size = new THREE.Vector3();
  bounds.getSize(size);
  return { bounds, size };
}

const defaultCar = createCar(CONFIG.COLORS.PLAYER, 0);
const car = createIROC();
car.updateMatrixWorld(true);
const data = car.userData;
const defaultShell = defaultCar.userData.body.children.find(child => child.isMesh);
const irocBounds = boundsOf(data.body);
const defaultBounds = boundsOf(defaultCar.userData.body);
const report = countTriangles(car);
const wheels = data.wheels;
const frontWheels = wheels.filter(pivot => pivot.userData.front);
const rearWheels = wheels.filter(pivot => !pivot.userData.front);

assert.equal(car.name, 'player-iroc', 'new preview model is identified as IROC');
assert.equal(data.vehicleName, 'IROC', 'showcase name is IROC, not a production Camaro model name');
assert.ok(data.shell?.isMesh && data.body?.isGroup && data.cabin?.isGroup,
  'IROC uses a conventional body shell and separate simple coupe cabin');
assert.equal(data.shell.geometry, defaultShell.geometry,
  'IROC reuses the same low-poly body-shell geometry as the existing player cars');
assert.equal(wheels.length, 4, 'four standard wheel pivots are present');
assert.equal(frontWheels.length, 2, 'two front wheel pivots steer');
assert.equal(rearWheels.length, 2, 'two rear wheel pivots remain fixed');
assert.ok(wheels.every(pivot =>
  pivot.userData.tire?.isMesh &&
  pivot.userData.front === (pivot.position.z > 0) &&
  pivot.userData.wheelRadius === CONFIG.CAR.WHEEL_RADIUS),
  'all wheels use the established tire and pivot structure');
assert.ok(wheels.every(pivot => pivot.userData.tire.children.length === 6),
  'each wheel uses the same hub and five simple spokes without extra rim detailing');

assert.ok(irocBounds.size.z > irocBounds.size.x,
  'the model has a sports-coupe lengthwise silhouette');
assert.ok(irocBounds.size.x > defaultBounds.size.x * 0.95,
  'the car keeps a wide planted stance');
assert.ok(irocBounds.size.y > 1.0 && irocBounds.size.y < 1.7,
  'the model has a low coupe roof without a fixed factory height target');

assert.ok(data.driverWindowAnchor instanceof THREE.Vector3 &&
  data.driverWindowAnchor.x < 0 && data.driverWindowAnchor.y > 0.8,
  'driver speech bubble anchor is on the driver side');
assert.ok(data.shadow?.isMesh && data.shadowBaseScale instanceof THREE.Vector3,
  'the model has a reusable footprint shadow');
assert.ok(data.jumpTarget?.isGroup,
  'the standard Bump & Jump ground reticle is retained');
assert.equal(data.rootGroundOffset, CONFIG.CAR.ROOT_GROUND_OFFSET,
  'the model aligns to the existing road ground offset');
assert.equal(data.brakeLights.length, 1,
  'there is one simple integrated high-mounted brake lamp');
assert.equal(data.brakeLights[0], data.rearSpoilerStop,
  'the brake lamp is the single defined spoiler stop-lamp component');

const named = [];
car.traverse(object => { if (object.name) named.push(object.name); });
assert.ok(named.includes('iroc-sprung-body'), 'body group is named');
assert.ok(named.includes('front-wheel-pivot') === false,
  'wheel pivots follow the same unnamed group convention as the default car');

assert.ok(!('geometryProfile' in data) && !('geometryTargets' in data) &&
  !('geometryCheck' in data) && !('halfWidth' in data) && !('halfLength' in data) &&
  !('dimensions' in data),
  'IROC does not carry fixed body dimensions, station targets, or geometry review metadata');
assert.ok(report.triangles < 3000,
  'the simplified IROC model stays substantially lighter than the audited default car');
assert.ok(report.materialTypes.includes('MeshStandardMaterial') &&
  report.materialTypes.includes('MeshBasicMaterial'),
  'model uses the same material families as the existing player cars');

const originalPhysics = { ...CONFIG.CAR };
animateCar(car, 42, 0.5, 0.05);
assert.ok(wheels.every(pivot => Math.abs(pivot.userData.tire.rotation.x) > 0),
  'all four wheels spin through the existing animation function');
assert.ok(frontWheels.every(pivot => Math.abs(pivot.rotation.y) > 0),
  'front wheels steer through the existing animation function');
assert.ok(rearWheels.every(pivot => Math.abs(pivot.rotation.y) === 0),
  'rear wheels stay unsteered');
assert.ok(data.brakeLights.every(light => !light.visible),
  'integrated brake lamp stays off while accelerating');
animateCar(car, 0, 0, 0.05);
assert.ok(data.brakeLights.every(light => light.visible),
  'integrated brake lamp illuminates during strong deceleration');
assert.deepEqual({ ...CONFIG.CAR }, originalPhysics,
  'IROC construction and animation do not modify shared vehicle physics');

console.log('Simplified IROC model check:', JSON.stringify({
  bounds: {
    width: irocBounds.size.x,
    height: irocBounds.size.y,
    length: irocBounds.size.z
  },
  triangleReport: report,
  wheelCount: wheels.length,
  oldDimensionTargets: 'not used'
}));
