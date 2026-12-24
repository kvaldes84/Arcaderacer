import assert from 'node:assert/strict';
import * as THREE from '../vendor/three.module.js';
import { CONFIG } from '../src/config.js';
import { createBroncoII } from '../src/vehicles/BroncoIIEddieBauer.js';
import { animateCar } from '../src/vehicles.js';

function triangleReport(root) {
  let triangles = 0;
  let meshes = 0;
  const materials = new Set();
  root.traverse(object => {
    if (!object.isMesh || !object.geometry) return;
    meshes++;
    triangles += (object.geometry.index?.count ??
      object.geometry.getAttribute('position')?.count ?? 0) / 3;
    for (const material of Array.isArray(object.material) ? object.material : [object.material]) {
      if (material) materials.add(material.type);
    }
  });
  return { triangles, meshes, materialTypes: [...materials].sort() };
}

function named(root, name) {
  const matches = [];
  root.traverse(object => {
    if (object.name === name) matches.push(object);
  });
  return matches;
}

const physicsBefore = { ...CONFIG.CAR };
const car = createBroncoII();
car.updateMatrixWorld(true);
const report = triangleReport(car);
const bounds = new THREE.Box3().setFromObject(car.userData.body);
const size = new THREE.Vector3();
bounds.getSize(size);
const vehicleBounds = new THREE.Box3().setFromObject(car);
const vehicleSize = new THREE.Vector3();
vehicleBounds.getSize(vehicleSize);
car.userData.shell.geometry.computeBoundingBox();
const shellSize = new THREE.Vector3();
car.userData.shell.geometry.boundingBox.getSize(shellSize);
const sideWindowHeight = name => {
  const mesh = named(car, name)[0];
  mesh.geometry.computeBoundingBox();
  return mesh.geometry.boundingBox.max.y - mesh.geometry.boundingBox.min.y;
};
const headlamp = named(car, 'bronco-front-headlamp-lens')[0];
const roofPanel = named(car, 'bronco-roof-panel')[0];
roofPanel.geometry.computeBoundingBox();
const roofHeightAboveTyreContact = roofPanel.geometry.boundingBox.max.y -
  (car.userData.wheels[0].position.y - car.userData.wheels[0].userData.wheelRadius);

assert.equal(car.name, 'player-1989-ford-bronco-ii-eddie-bauer-4x4');
assert.equal(car.userData.vehicleName, '1989 Ford Bronco II Eddie Bauer 4x4');
assert.ok(car.userData.shell?.isMesh, 'Bronco II has a dedicated continuous lower body shell');
assert.ok(car.userData.cabin?.isGroup, 'Bronco II has a separate enclosed SUV greenhouse');
assert.ok(size.x > 2.05 && size.x < 2.35, 'body envelope includes the narrow body and bright swingaway mirrors');
assert.ok(shellSize.x > 1.70 && shellSize.x < 1.80,
  'body shell matches the 68-inch factory body width in this model scale');
assert.ok(vehicleSize.y > 1.60 && vehicleSize.y < 1.90, 'complete model remains within the compact-SUV height envelope');
assert.ok(Math.abs(roofHeightAboveTyreContact - 1.788) < 0.03,
  'roof panel to tyre contact height follows the factory 70.4-inch 4WD overall height');
assert.ok(size.z > 4.20 && size.z < 4.75, 'overall envelope includes the rear spare carrier');

assert.equal(car.userData.wheels.length, 4, 'four independent wheel pivots exist');
const front = car.userData.wheels.filter(wheel => wheel.userData.front);
const rear = car.userData.wheels.filter(wheel => !wheel.userData.front);
assert.equal(front.length, 2);
assert.equal(rear.length, 2);
assert.ok(Math.abs(Math.abs(front[0].position.x - front[1].position.x) - 1.44) < 1e-9,
  'wheel track matches the factory 56.7-inch front tread');
assert.ok(Math.abs(Math.abs(rear[0].position.x - rear[1].position.x) - 1.44) < 1e-9,
  'wheel track matches the factory 56.9-inch rear tread');
assert.ok(car.userData.wheels.every(wheel =>
  wheel.userData.wheelRadius === 0.345 && wheel.userData.wheelWidth === 0.205 &&
  wheel.userData.tire?.isMesh && Math.abs(wheel.position.y - (CONFIG.CAR.WHEEL_CENTER_Y - 0.02)) < 1e-9),
  'all four 15-inch all-season wheel assemblies expose matching tyre dimensions and spin nodes');
assert.equal(named(car, 'bronco-five-spoke-wheel-detail').length, 20,
  'all four factory-style cast-aluminium wheels have five matching spokes');
assert.equal(named(car, 'bronco-five-lug-wheel-hub').length, 4);
assert.equal(named(car, 'bronco-five-spoke-wheel-rim').length, 4);
assert.equal(named(car, 'bronco-outlined-white-letter-sidewall-ring').length, 8,
  'outlined white-letter sidewall treatment is repeated on both sides of all four tyres');
assert.equal(named(car, 'bronco-front-wheel-arch-lip').length, 2);
assert.equal(named(car, 'bronco-rear-wheel-arch-lip').length, 2);
assert.ok(named(car, 'bronco-front-wheel-arch-lip').every(mesh =>
  Math.abs(Math.abs(mesh.position.x) - 0.87) < 1e-9),
  'front arch lips sit on the narrowed body side instead of inside the tyre');
assert.ok(named(car, 'bronco-rear-wheel-arch-lip').every(mesh =>
  Math.abs(Math.abs(mesh.position.x) - 0.87) < 1e-9),
  'rear arch lips sit on the narrowed body side instead of inside the tyre');
assert.ok(Math.abs((CONFIG.CAR.WHEEL_CENTER_Y - 0.02) - 0.345 - 0.065) < 1e-9,
  '27.1-inch tyre radius keeps the original showroom ground contact without changing shared settings');

assert.equal(named(car, 'bronco-front-headlamp-lens').length, 2,
  'the 1989 aero front end has two separate rectangular headlamp lenses');
assert.equal(named(car, 'bronco-front-headlamp-bright-frame').length, 2);
assert.ok(headlamp.scale.x <= 0.30 && headlamp.scale.y <= 0.22,
  'headlamp lenses stay compact within the 1989 grille/headlamp layout');
assert.equal(named(car, 'bronco-front-amber-turn-signal').length, 2);
assert.equal(named(car, 'bronco-front-grille-opening').length, 1);
assert.equal(named(car, 'bronco-front-grille-horizontal-bar').length, 4);
assert.equal(named(car, 'bronco-front-grille-vertical-bar').length, 3);
assert.equal(named(car, 'bronco-front-oval-emblem').length, 1);
assert.equal(named(car, 'bronco-front-bright-wraparound-bumper').length, 1);
assert.equal(named(car, 'bronco-front-bumper-rub-strip').length, 1);
assert.equal(named(car, 'bronco-front-amber-turn-signal').length, 2);
assert.equal(named(car, 'bronco-front-fog-lamp').length, 0,
  'the XL Sport-only fog lamps are not added to this Eddie Bauer configuration');
assert.equal(named(car, 'bronco-grille-guard').length, 0,
  'the XL Sport-only brush/grille guard is not added');

assert.equal(named(car, 'bronco-windshield-glass').length, 1);
assert.equal(named(car, 'bronco-front-door-glass').length, 2,
  'the 1989 side doors use one pane per side, without pre-1989 vent windows');
assert.equal(named(car, 'bronco-rear-privacy-quarter-glass').length, 2);
assert.ok(sideWindowHeight('bronco-front-door-glass') <= 0.55,
  'front door windows are shorter with a more substantial lower door panel');
assert.ok(sideWindowHeight('bronco-rear-privacy-quarter-glass') <= 0.55,
  'rear privacy glass is not vertically oversized');
assert.ok(named(car, 'bronco-rear-privacy-quarter-glass').every(mesh => {
  mesh.geometry.computeBoundingBox();
  return mesh.geometry.boundingBox.max.z - mesh.geometry.boundingBox.min.z <= 1.35;
}), 'rear privacy glass has a thicker rear pillar and shorter side profile');
assert.equal(named(car, 'bronco-rear-window-glass').length, 1);
assert.equal(named(car, 'bronco-roof-panel').length, 1);
assert.equal(named(car, 'bronco-a-pillar').length, 2);
assert.equal(named(car, 'bronco-b-pillar').length, 2);
assert.equal(named(car, 'bronco-c-pillar').length, 2);
assert.equal(named(car, 'bronco-roof-side-rail').length, 2);
assert.equal(named(car, 'bronco-rear-window-side-frame').length, 2);
assert.equal(named(car, 'bronco-swingaway-mirror-housing').length, 2);
assert.equal(named(car, 'bronco-swingaway-mirror-stem').length, 2);
assert.equal(named(car, 'bronco-front-windshield-wiper').length, 2);
assert.equal(named(car, 'bronco-rear-window-defroster-line').length, 6);
assert.equal(named(car, 'bronco-rear-window-wiper-arm').length, 1);
assert.equal(named(car, 'bronco-rear-window-wiper-blade').length, 1);

assert.ok(named(car, 'bronco-eddie-bauer-two-tone-side-panel').every(mesh => {
  mesh.geometry.computeBoundingBox();
  return mesh.geometry.boundingBox.max.y <= 0.90;
}), 'lower two-tone panels follow tight wheel-arch contours rather than oversized cut-outs');
assert.equal(named(car, 'bronco-eddie-bauer-two-tone-side-panel').length, 2,
  'the Cabernet Red and Light Sandalwood scheme has shaped left/right lower panels');
assert.equal(named(car, 'bronco-upper-accent-stripe').length, 2);
assert.equal(named(car, 'bronco-lower-accent-stripe').length, 2);
assert.equal(named(car, 'bronco-fuel-filler-door').length, 1);
assert.equal(named(car, 'bronco-rear-bright-step-bumper').length, 1);
assert.equal(named(car, 'bronco-rear-bumper-rub-strip').length, 1);
assert.equal(named(car, 'bronco-rear-taillight-housing').length, 2);
assert.equal(named(car, 'bronco-rear-taillight-red-upper').length, 2);
assert.equal(named(car, 'bronco-rear-taillight-amber-section').length, 2);
assert.equal(named(car, 'bronco-rear-taillight-reverse-section').length, 2);

assert.equal(named(car, 'bronco-swingaway-spare-tire').length, 1);
assert.equal(named(car, 'bronco-swingaway-spare-cargo-cover').length, 1);
assert.equal(named(car, 'bronco-spare-carrier-hinge-post').length, 1);
assert.equal(named(car, 'bronco-spare-carrier-upper-arm').length, 1);
assert.equal(named(car, 'bronco-spare-carrier-lower-arm').length, 1);
assert.equal(named(car, 'bronco-spare-carrier-upper-brace').length, 1);
assert.equal(named(car, 'bronco-spare-carrier-lower-brace').length, 1);
assert.equal(named(car, 'bronco-rear-liftgate-lower-panel').length, 1);

assert.ok(car.userData.externalComponents &&
  car.userData.externalComponents['main-body-shell']?.[0] === car.userData.shell,
  'component map references the actual continuous body-shell mesh');
assert.equal(car.userData.externalComponents['five-spoke-wheel-detail']?.length, 20,
  'component map exposes the actual twenty wheel spokes');
assert.equal(car.userData.externalComponents['rear-privacy-quarter-glass']?.length, 2);
assert.equal(car.userData.externalComponents['rear-window-defroster-line']?.length, 6);
assert.ok(car.userData.shadow?.isMesh && car.userData.jumpTarget?.isGroup,
  'standard ground shadow and Bump & Jump reticle remain available');
assert.ok(car.userData.driverWindowAnchor instanceof THREE.Vector3 &&
  car.userData.driverWindowAnchor.x < 0,
  'driver bubble anchor is on the left-side front window');
assert.ok(car.userData.bumpJumpOwnedResources?.geometries.length > 0 &&
  car.userData.bumpJumpOwnedResources?.materials.length > 0,
  'the model tracks its own disposable geometry and material resources');
assert.ok(report.triangles <= 4497, `Bronco II triangle ceiling: ${report.triangles} actual, 4497 allowed`);
assert.deepEqual({ ...CONFIG.CAR }, physicsBefore,
  'creating the Bronco II does not change shared driving physics');

animateCar(car, 48, 0.5, 0.05);
assert.ok(front.every(wheel => Math.abs(wheel.rotation.y) > 0),
  'front wheels steer through the shared animation path');
assert.ok(car.userData.wheels.every(wheel => Math.abs(wheel.userData.tire.rotation.x) > 0),
  'all four tyres spin through the shared animation path');
assert.deepEqual({ ...CONFIG.CAR }, physicsBefore,
  'Bronco II animation leaves shared driving physics unchanged');

console.log('1989 Ford Bronco II Eddie Bauer model check:', JSON.stringify({
  bodyBounds: { width: size.x, height: size.y, length: size.z },
  roofHeightAboveTyreContact,
  shellBounds: { width: shellSize.x, height: shellSize.y, length: shellSize.z },
  windowHeights: {
    frontDoor: sideWindowHeight('bronco-front-door-glass'),
    rearQuarter: sideWindowHeight('bronco-rear-privacy-quarter-glass')
  },
  frontTread: Math.abs(front[0].position.x - front[1].position.x),
  completeVehicleBounds: { width: vehicleSize.x, height: vehicleSize.y, length: vehicleSize.z },
  triangleReport: report,
  wheels: { front: front.length, rear: rear.length },
  fiveSpokeDetails: named(car, 'bronco-five-spoke-wheel-detail').length,
  rearLampUnits: named(car, 'bronco-rear-taillight-housing').length,
  swingawaySpare: named(car, 'bronco-swingaway-spare-tire').length
}));
