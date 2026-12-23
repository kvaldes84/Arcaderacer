import assert from 'node:assert/strict';
import * as THREE from '../vendor/three.module.js';
import { CONFIG } from '../src/config.js';
import { createCar, createCamaroIROCZ, animateCar } from '../src/vehicles.js';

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
      if (material) {
        materials.add(material);
        materialTypes.add(material.type);
      }
    }
  });
  return { triangles, meshes, materialCount: materials.size, materialTypes: [...materialTypes].sort() };
}

function sizeOf(object) {
  object.updateMatrixWorld(true);
  const bounds = new THREE.Box3().setFromObject(object);
  const size = new THREE.Vector3();
  bounds.getSize(size);
  return size.toArray();
}

const defaultCar = createCar(CONFIG.COLORS.PLAYER, 0);
const car = createCamaroIROCZ();
const triangleReport = countTriangles(car);
const shellSize = sizeOf(car.userData.shell);
const overallBounds = new THREE.Box3();
overallBounds.expandByObject(car.userData.body);
for (const wheel of car.userData.wheels) overallBounds.expandByObject(wheel);
const overallSize = new THREE.Vector3();
overallBounds.getSize(overallSize);

assert.equal(car.userData.wheels.length, 4, 'Camaro has four separate wheel pivots');
assert.ok(car.userData.body && car.userData.shell, 'Camaro has a separate body group and primary shell');
assert.ok(car.userData.shadow?.isMesh, 'Camaro has a dedicated ground shadow');
assert.ok(car.userData.jumpTarget?.isGroup, 'Camaro retains the Bump & Jump ground reticle');
assert.ok(car.userData.wheels.every(pivot => pivot.userData?.tire && Number.isFinite(pivot.userData.wheelRadius)),
  'each Camaro wheel pivot exposes its tire spin mesh and geometry-matched radius');
assert.ok(car.userData.wheels.filter(pivot => pivot.userData.front).length === 2,
  'only the front two wheel pivots are flagged for steering');

const [shellWidth, shellHeight, shellLength] = shellSize;
assert.ok(Math.abs(shellWidth - 1.850) <= 0.015, 'body width matches the 1.850 m factory dimension');
assert.ok(Math.abs(shellLength - 4.877) <= 0.015, 'body length matches the 4.877 m factory dimension');
assert.ok(Math.abs(car.userData.dimensions.height - 1.275) <= 1e-8, 'body height metadata matches 1.275 m');
assert.ok(Math.abs(car.userData.dimensions.wheelbase - 2.565) <= 1e-8, 'wheelbase metadata matches 2.565 m');
assert.ok(Math.abs(car.userData.dimensions.wheelTrack / car.userData.dimensions.width - 0.83) <= 1e-8,
  'wheel track ratio matches 0.83');
assert.ok(Math.abs(car.userData.dimensions.wheelRadius - 4.877 * 0.133 / 2) <= 1e-8,
  'wheel radius follows the design ratio');

const leftFront = car.userData.wheels.find(pivot => pivot.userData.front && pivot.position.x < 0);
const leftRear = car.userData.wheels.find(pivot => !pivot.userData.front && pivot.position.x < 0);
const rightFront = car.userData.wheels.find(pivot => pivot.userData.front && pivot.position.x > 0);
assert.ok(Math.abs(leftFront.position.z - leftRear.position.z - 2.565) <= 1e-8,
  'front and rear axle centers match the required wheelbase');
assert.ok(Math.abs(rightFront.position.x - leftFront.position.x - 1.5355) <= 1e-8,
  'wheel track center-to-center matches 83 percent of body width');
assert.ok(Math.abs(overallSize.x - 1.93) < 0.04, 'overall width includes only the intended modest mirror projection');
assert.ok(Math.abs(overallSize.z - 4.877) < 0.02, 'body and wheels remain within the specified length envelope');
assert.ok(Math.abs(overallSize.y - 1.275) < 0.02, 'overall tire-to-roof height matches the body height target');

assert.equal(car.userData.headlights.length, 2, 'separate headlight meshes are present');
assert.equal(car.userData.taillights.length, 1, 'separate full-width taillight mesh is present');
assert.equal(car.userData.brakeLights.length, 2, 'separate brake-light meshes are present');
assert.ok(car.userData.headlights.every(light => light.material.emissiveIntensity > 0),
  'headlights use an emissive material');
assert.ok(car.userData.taillights.every(light => light.material.emissiveIntensity > 0),
  'taillights use an emissive material');
assert.ok(car.userData.driverWindowAnchor instanceof THREE.Vector3 &&
  car.userData.driverWindowAnchor.x < 0,
  'driver bubble anchor is on the left-side driver window');
assert.ok(Math.abs(car.userData.shadow.scale.x * 2 * 1.65 - 1.85) < 1e-8,
  'shadow width matches the model body footprint');
assert.ok(Math.abs(car.userData.shadow.scale.y * 2 * 1.65 - 4.877) < 1e-8,
  'shadow length matches the model body footprint');

assert.ok(triangleReport.triangles <= 4497,
  'Camaro triangle count stays within 25 percent of the 3,598-triangle default');
assert.deepEqual(triangleReport.materialTypes, ['MeshBasicMaterial', 'MeshStandardMaterial'],
  'Camaro retains the same material types as the default car');
assert.equal(triangleReport.materialCount, 11,
  'Camaro retains the default model material count');
assert.ok(triangleReport.meshes <= 61 * 1.25,
  'Camaro rendered mesh count remains proportionate to the baseline');

const physicsBaseline = {
  ACCELERATION: 34, BRAKING: 65, DRAG: 8, MAX_SPEED: 76,
  STEERING: 19, HIGH_SPEED_STEERING: 0.5, OFFROAD_DRAG: 35,
  COLLISION_SPEED_LOSS: 24, COLLISION_SPIN: 2.8, BODY_HALF_WIDTH: 1.07,
  BARRIER_IMPACT_SPEED_LOSS: 14, BARRIER_IMPACT_SPIN: 1.8,
  BARRIER_IMPACT_COOLDOWN: 0.65, LATERAL_RESPONSE: 10,
  MAX_LATERAL_SPEED: 13.5, WHEEL_RADIUS: 0.39,
  WHEEL_CENTER_Y: 0.43, ROOT_GROUND_OFFSET: 0.11000000000000001
};
assert.deepEqual({ ...CONFIG.CAR }, physicsBaseline,
  'all shared player driving physics values remain at the audited default baseline');
assert.equal(defaultCar.userData.driverWindowAnchor.x, -1.12,
  'default driver's existing anchor remains unchanged');

animateCar(car, 42, 0.5, 0.05);
assert.ok(car.userData.wheels.every(pivot => Math.abs(pivot.userData.tire.rotation.x) > 0),
  'all four wheels visibly spin');
assert.ok(Math.abs(leftFront.rotation.y) > 0,
  'front wheels visibly steer');
assert.ok(car.userData.brakeLights.every(light => !light.visible),
  'brake lights remain dark during acceleration');
animateCar(car, 0, 0, 0.05);
assert.ok(car.userData.brakeLights.every(light => light.visible),
  'brake lights illuminate during strong deceleration');

console.log('Camaro IROC-Z geometry check:', JSON.stringify({
  body: { width: shellWidth, shellHeight, length: shellLength },
  wheels: car.userData.dimensions,
  overallBounds: overallSize.toArray(),
  triangleReport,
  collision: { halfWidth: car.userData.halfWidth, halfLength: car.userData.halfLength, height: car.userData.vehicleHeight }
}));

