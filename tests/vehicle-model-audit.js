import assert from 'node:assert/strict';
import * as THREE from '../vendor/three.module.js';
import { CONFIG } from '../src/config.js';
import { createCar } from '../src/vehicles.js';

function countTriangles(root) {
  let triangles = 0;
  let meshes = 0;
  const materials = new Set();
  root.traverse(object => {
    if (!object.isMesh || !object.geometry) return;
    meshes++;
    const indexCount = object.geometry.index?.count;
    const positionCount = object.geometry.getAttribute('position')?.count || 0;
    triangles += (indexCount ?? positionCount) / 3;
    for (const material of Array.isArray(object.material) ? object.material : [object.material]) {
      if (material) materials.add(material.type);
    }
  });
  return { triangles, meshes, materialTypes: [...materials].sort() };
}

function getBodyAndWheelBounds(car) {
  car.updateMatrixWorld(true);
  const bounds = new THREE.Box3();
  bounds.makeEmpty();
  bounds.expandByObject(car.userData.body);
  for (const wheel of car.userData.wheels) bounds.expandByObject(wheel);
  const size = new THREE.Vector3();
  bounds.getSize(size);
  return { min: bounds.min.toArray(), max: bounds.max.toArray(), size: size.toArray() };
}

const car = createCar(CONFIG.COLORS.PLAYER, 0);
const triangles = countTriangles(car);
const report = {
  root: {
    name: car.name,
    position: car.position.toArray(),
    rotation: car.rotation.toArray(),
    scale: car.scale.toArray(),
    origin: [0, 0, 0],
    forwardAxis: '+Z'
  },
  body: {
    name: car.userData.body.name,
    position: car.userData.body.position.toArray(),
    scale: car.userData.body.scale.toArray()
  },
  wheelPivots: car.userData.wheels.map((wheel, index) => ({
    index,
    name: wheel.name,
    position: wheel.position.toArray(),
    front: !!wheel.userData.front,
    tireRadius: CONFIG.CAR.WHEEL_RADIUS
  })),
  bounds: getBodyAndWheelBounds(car),
  shadow: {
    geometry: car.userData.shadow.geometry.type,
    position: car.userData.shadow.position.toArray(),
    scale: car.userData.shadow.scale.toArray(),
    opacity: car.userData.shadow.material.opacity,
    radius: 1.65
  },
  triangleAudit: triangles,
  physics: { ...CONFIG.CAR },
  collision: {
    bodyHalfWidthForBarrierAndBumpJump: CONFIG.CAR.BODY_HALF_WIDTH,
    bodyWidthForCloseCalls: CONFIG.TIME.CAR_WIDTH,
    standardHalfLength: CONFIG.TRAFFIC.COLLISION_DISTANCE / 2,
    bumpJumpHalfLength: CONFIG.TRAFFIC.COLLISION_DISTANCE / 2,
    bumpJumpPlayerHeight: CONFIG.BUMP_JUMP.COLLISIONS.PLAYER_HEIGHT,
    racerPairLateralEnvelope: CONFIG.TRAFFIC.COLLISION_LATERAL,
    racerPairLongitudinalEnvelope: CONFIG.TRAFFIC.COLLISION_DISTANCE
  }
};

assert.equal(car.userData.wheels.length, 4, 'default car has four independent wheel pivots');
assert.ok(car.userData.wheels.every(wheel => wheel.userData?.tire), 'each wheel pivot exposes its tire spin node');
assert.ok(car.userData.shadow?.isMesh, 'default car has a ground shadow mesh');
assert.equal(CONFIG.CAR.MAX_SPEED, 76);
console.log('DEFAULT PLAYER VEHICLE AUDIT ' + JSON.stringify(report));
car.traverse(object => {
  if (object.geometry && object !== car.userData.shadow) object.geometry.dispose?.();
});
