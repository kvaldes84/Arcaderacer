import assert from 'node:assert/strict';
import * as THREE from '../vendor/three.module.js';
import { CONFIG } from '../src/config.js';
import { createMustangGT50 } from '../src/vehicles/MustangGT50.js';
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

function named(root, name) {
  const matches = [];
  root.traverse(object => {
    if (object.name === name) matches.push(object);
  });
  return matches;
}

const physicsBefore = { ...CONFIG.CAR };
const car = createMustangGT50();
car.updateMatrixWorld(true);
const report = triangleReport(car);
const bounds = new THREE.Box3().setFromObject(car.userData.body);
const size = new THREE.Vector3();
bounds.getSize(size);

assert.equal(car.name, 'player-1989-mustang-gt-50-hatchback');
assert.equal(car.userData.vehicleName, '1989 Ford Mustang GT 5.0 Hatchback');
assert.ok(car.userData.shell?.isMesh, 'Mustang has a dedicated continuous Fox-body shell');
assert.ok(car.userData.cabin?.isGroup, 'Mustang has a separate enclosed hatchback greenhouse');
assert.ok(size.x > 1.95 && size.x < 2.5, 'Mustang has a broad but controlled body width');
assert.ok(size.z > 3.9 && size.z < 4.6, 'Mustang has the expected long Fox-body footprint');
assert.ok(size.y > 1.15 && size.y < 1.55, 'Mustang remains a low coupe/hatchback');

assert.equal(car.userData.wheels.length, 4, 'four independent wheel pivots exist');
const front = car.userData.wheels.filter(wheel => wheel.userData.front);
const rear = car.userData.wheels.filter(wheel => !wheel.userData.front);
assert.equal(front.length, 2);
assert.equal(rear.length, 2);
assert.ok(car.userData.wheels.every(wheel =>
  wheel.userData.wheelRadius === 0.355 && wheel.userData.wheelWidth === 0.285),
  'all four wheel assemblies use matching tyre dimensions');
assert.equal(named(car, 'mustang-sixteen-spoke-detail').length, 64,
  'all four factory-style wheels have sixteen spokes');

assert.equal(named(car, 'mustang-front-headlamp-lens').length, 2,
  'two flush halogen headlamp lenses are present');
assert.equal(named(car, 'mustang-front-amber-corner-marker').length, 2);
assert.equal(named(car, 'mustang-round-hella-fog-lamp').length, 2,
  'paired round lower fog lamps are present');
assert.equal(named(car, 'mustang-front-center-grille-opening').length, 1);
assert.equal(named(car, 'mustang-door-glass').length, 2);
assert.equal(named(car, 'mustang-rear-quarter-glass').length, 2);
assert.equal(named(car, 'mustang-hatch-glass').length, 1);
assert.equal(named(car, 'mustang-a-pillar').length, 2);
assert.equal(named(car, 'mustang-b-pillar').length, 2);
assert.equal(named(car, 'mustang-c-pillar').length, 2);
assert.equal(named(car, 'mustang-mirror-housing').length, 2);
assert.equal(named(car, 'mustang-rear-sail-panel').length, 0,
  'component naming is explicit; side sail panels are represented individually');
assert.equal(named(car, 'mustang-left-rear-sail-panel').length, 1);
assert.equal(named(car, 'mustang-right-rear-sail-panel').length, 1);
assert.equal(named(car, 'mustang-flared-rocker-molding').length, 2);
assert.equal(named(car, 'mustang-front-rocker-spat').length, 2);
assert.equal(named(car, 'mustang-rear-rocker-spat').length, 2);
assert.equal(named(car, 'mustang-single-hatch-spoiler').length, 1);
assert.equal(named(car, 'mustang-rear-wing-support-left').length, 1);
assert.equal(named(car, 'mustang-rear-wing-support-right').length, 1);
assert.equal(named(car, 'mustang-integrated-high-mounted-stop-lamp').length, 1);
assert.equal(named(car, 'mustang-taillight-dark-housing').length, 2);
assert.equal(named(car, 'mustang-taillight-red-section').length, 2);
assert.equal(named(car, 'mustang-taillight-amber-section').length, 2);
assert.equal(named(car, 'mustang-taillight-reverse-section').length, 2);
assert.equal(named(car, 'mustang-taillight-louver').length, 10);

assert.ok(car.userData.externalComponents &&
  car.userData.externalComponents['main-fox-body-shell']?.[0] === car.userData.shell,
  'component map references the actual body shell mesh');
assert.equal(car.userData.externalComponents['sixteen-spoke-detail']?.length, 64,
  'component map exposes all actual wheel spokes');
assert.ok(car.userData.shadow?.isMesh && car.userData.jumpTarget?.isGroup,
  'standard shadow and Bump & Jump reticle remain available');
assert.ok(car.userData.driverWindowAnchor instanceof THREE.Vector3 &&
  car.userData.driverWindowAnchor.x < 0, 'driver bubble anchor is on the left window');
assert.ok(report.triangles <= 4497, 'Mustang stays within the audited triangle ceiling');
assert.deepEqual({ ...CONFIG.CAR }, physicsBefore,
  'creating the Mustang does not change shared driving physics');

animateCar(car, 48, 0.5, 0.05);
assert.ok(front.every(wheel => Math.abs(wheel.rotation.y) > 0),
  'front wheels steer through the shared animation path');
assert.ok(car.userData.wheels.every(wheel => Math.abs(wheel.userData.tire.rotation.x) > 0),
  'all four wheels spin through the shared animation path');
assert.deepEqual({ ...CONFIG.CAR }, physicsBefore,
  'Mustang animation leaves shared driving physics unchanged');

console.log('1989 Mustang GT 5.0 model check:', JSON.stringify({
  bounds: { width: size.x, height: size.y, length: size.z },
  triangleReport: report,
  wheels: { front: front.length, rear: rear.length },
  spokeCount: named(car, 'mustang-sixteen-spoke-detail').length,
  rearLampUnits: named(car, 'mustang-taillight-dark-housing').length
}));
