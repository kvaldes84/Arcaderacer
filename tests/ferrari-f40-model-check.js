import assert from 'node:assert/strict';
import * as THREE from '../vendor/three.module.js';
import { CONFIG } from '../src/config.js';
import { createFerrariF40 } from '../src/vehicles/FerrariF40.js';
import { animateCar } from '../src/vehicles.js';

function triangleReport(root) {
  let triangles = 0;
  let meshes = 0;
  root.traverse(object => {
    if (!object.isMesh || !object.geometry) return;
    meshes++;
    triangles += (object.geometry.index?.count ??
      object.geometry.getAttribute('position')?.count ?? 0) / 3;
  });
  return { triangles, meshes };
}

function named(root, prefix) {
  const matches = [];
  root.traverse(object => {
    if (object.name.startsWith(prefix)) matches.push(object);
  });
  return matches;
}

const physicsBefore = { ...CONFIG.CAR };
const car = createFerrariF40();
car.updateMatrixWorld(true);
const report = triangleReport(car);
const bounds = new THREE.Box3().setFromObject(car.userData.body);
const size = new THREE.Vector3();
bounds.getSize(size);

assert.equal(car.name, 'player-ferrari-f40-1988');
assert.equal(car.userData.vehicleName, '1988 Ferrari F40');
assert.ok(car.userData.shell?.isMesh, 'F40 has a dedicated wedge-shaped shell');
assert.ok(car.userData.cabin?.isGroup, 'F40 has a separate enclosed greenhouse');
assert.ok(size.z > size.x && size.x > 1.9, 'F40 retains a wide, low sports-car footprint');
assert.ok(size.y > 0.9 && size.y < 1.5, 'F40 remains a low supercar rather than a tall generic coupe');

assert.equal(car.userData.wheels.length, 4, 'four independent wheel pivots exist');
const front = car.userData.wheels.filter(wheel => wheel.userData.front);
const rear = car.userData.wheels.filter(wheel => !wheel.userData.front);
assert.equal(front.length, 2);
assert.equal(rear.length, 2);
assert.ok(front.every(wheel => wheel.userData.wheelRadius === 0.35 &&
  wheel.userData.wheelWidth === 0.27), 'front wheel package is matched');
assert.ok(rear.every(wheel => wheel.userData.wheelRadius === 0.37 &&
  wheel.userData.wheelWidth === 0.34), 'rear wheels are wider and slightly larger');

assert.equal(named(car, 'f40-pop-up-headlamp-cover').length, 2,
  'the front has two closed pop-up headlamp covers');
assert.equal(named(car, 'f40-headlamp-lens-under-cover').length, 2,
  'each pop-up cover has one lamp assembly beneath it');
assert.equal(named(car, 'f40-front-fog-lamp').length, 2,
  'two separate lower front fog lamps are present');
assert.equal(named(car, 'f40-recessed-side-air-intake').length, 2,
  'left and right side intakes are distinct');
assert.equal(named(car, 'f40-rear-window-louver').length, 8,
  'the rear screen has eight separate louvres');
assert.equal(named(car, 'f40-engine-cover-vent').length, 9,
  'the rear engine cover has separate ventilation slots');
assert.equal(named(car, 'f40-round-taillight-lens').length, 4,
  'the rear has exactly two round taillight lenses per side');
assert.equal(named(car, 'f40-full-width-rear-wing-main-plane').length, 1);
assert.equal(named(car, 'f40-rear-wing-support-').length, 2);
assert.equal(named(car, 'f40-side-mirror-housing').length, 2);
assert.equal(named(car, 'f40-a-pillar').length, 2);
assert.equal(named(car, 'f40-b-pillar').length, 2);
assert.equal(named(car, 'f40-c-pillar').length, 2);
assert.equal(named(car, 'f40-side-door-glass').length, 2);
assert.equal(named(car, 'f40-side-quarter-glass').length, 2);

assert.ok(car.userData.externalComponents &&
  car.userData.externalComponents['main-wedge-body-shell']?.[0] === car.userData.shell,
  'component map references the actual shell mesh');
assert.ok(car.userData.externalComponents['round-taillight-lens']?.length === 4,
  'component map exposes all four actual rear lamp lenses');

assert.ok(car.userData.shadow?.isMesh && car.userData.jumpTarget?.isGroup,
  'the standard shadow and Bump & Jump reticle remain available');
assert.ok(car.userData.driverWindowAnchor instanceof THREE.Vector3 &&
  car.userData.driverWindowAnchor.x < 0, 'driver bubble anchor is on the left window');
assert.ok(report.triangles <= 4497,
  'F40 stays within the audited 4,497-triangle per-model ceiling');
assert.deepEqual({ ...CONFIG.CAR }, physicsBefore,
  'creating the F40 does not change shared driving physics');

animateCar(car, 48, 0.5, 0.05);
assert.ok(front.every(wheel => Math.abs(wheel.rotation.y) > 0),
  'front wheels steer through the shared animation path');
assert.ok(car.userData.wheels.every(wheel => Math.abs(wheel.userData.tire.rotation.x) > 0),
  'all four wheels spin through the shared animation path');
assert.deepEqual({ ...CONFIG.CAR }, physicsBefore,
  'F40 animation leaves shared driving physics unchanged');

console.log('1988 Ferrari F40 model check:', JSON.stringify({
  bounds: { width: size.x, height: size.y, length: size.z },
  triangleReport: report,
  wheels: { front: front.length, rear: rear.length },
  rearLamps: named(car, 'f40-round-taillight-lens').length
}));
