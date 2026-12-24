import assert from 'node:assert/strict';
import * as THREE from '../vendor/three.module.js';
import { CONFIG } from '../src/config.js';
import { createBroncoII } from '../src/vehicles/BroncoIIEddieBauer.js';
import { animateCar } from '../src/vehicles.js';

function triangleReport(root) {
  let triangles = 0, meshes = 0;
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
  root.traverse(object => { if (object.name === name) matches.push(object); });
  return matches;
}
function boundsOf(mesh) {
  mesh.geometry.computeBoundingBox();
  return mesh.geometry.boundingBox;
}

const physicsBefore = { ...CONFIG.CAR };
const car = createBroncoII();
car.updateMatrixWorld(true);
const report = triangleReport(car);
const shellBounds = boundsOf(car.userData.shell);
const shellSize = new THREE.Vector3();
shellBounds.getSize(shellSize);
const bodyBounds = new THREE.Box3().setFromObject(car.userData.body);
const bodySize = new THREE.Vector3();
bodyBounds.getSize(bodySize);
const sideWindowHeight = name => {
  const b = boundsOf(named(car, name)[0]);
  return b.max.y - b.min.y;
};
const sideWindowLength = name => {
  const b = boundsOf(named(car, name)[0]);
  return b.max.z - b.min.z;
};
const contactY = car.userData.wheels[0].position.y -
  car.userData.wheels[0].userData.wheelRadius;
const roofHeight = shellBounds.max.y + car.userData.body.position.y - contactY;
const headlamp = named(car, 'bronco-front-headlamp-lens')[0];
const dims = car.userData.dimensions;

assert.equal(car.name, 'player-1989-ford-bronco-ii-eddie-bauer-4x4');
assert.equal(car.userData.vehicleName, '1989 Ford Bronco II Eddie Bauer 4x4');
assert.ok(car.userData.shell?.isMesh, 'one solid extruded body shell is present');
assert.ok(car.userData.cabin?.isGroup, 'the enclosed greenhouse uses the assembled body root');
assert.ok(shellSize.x > 1.72 && shellSize.x < 1.74,
  'solid shell matches Ford 68-inch body width');
assert.ok(Math.abs(shellSize.z - 4.06) < 0.04,
  'body length follows the 29.6-inch front and 38.2-inch rear overhangs around the 94-inch wheelbase');
assert.ok(Math.abs(roofHeight - (70.4 * 0.0254 + (0.44 - 0.3445))) < 0.01,
  'roof height above tyre contact matches Ford 70.4-inch 4WD height');
assert.ok(bodySize.x > 2.0 && bodySize.x < 2.3,
  'body envelope includes close-mounted swingaway mirrors without an oversized track');
assert.equal(named(car, 'bronco-interior-cabin-backdrop').length, 1);
assert.ok(Math.abs(dims.wheelbase - 94 * 0.0254) < 1e-9);
assert.ok(Math.abs(dims.overallLength - 161.9 * 0.0254) < 1e-9);
assert.ok(Math.abs(dims.bodyWidth - 68 * 0.0254) < 1e-9);
assert.ok(Math.abs(dims.overallHeight - 70.4 * 0.0254) < 1e-9);
assert.ok(dims.windshieldRakeDegrees > 38 && dims.windshieldRakeDegrees < 43,
  'windshield has the factory-style rearward rake rather than an upright flat pane');
assert.ok(dims.rearGlassRakeDegrees > 22 && dims.rearGlassRakeDegrees < 27,
  'rear liftgate glass has a distinct rearward angle');
const shellRay = new THREE.Raycaster();
shellRay.set(new THREE.Vector3(2,0.40,1.19),new THREE.Vector3(-1,0,0));
shellRay.far=3;
assert.equal(shellRay.intersectObject(car.userData.shell,false).length,0,
  'the front wheel arch is a real opening in the solid body profile');
shellRay.set(new THREE.Vector3(2,1.40,0.30),new THREE.Vector3(-1,0,0));
shellRay.far=3;
assert.equal(shellRay.intersectObject(car.userData.shell,false).length,0,
  'the side-window aperture is cut through the body shell');
shellRay.set(new THREE.Vector3(2,0.96,0.30),new THREE.Vector3(-1,0,0));
shellRay.far=3;
assert.ok(shellRay.intersectObject(car.userData.shell,false).length>0,
  'the painted lower door/body structure remains solid below the window');

assert.equal(car.userData.wheels.length, 4);
const front = car.userData.wheels.filter(w => w.userData.front);
const rear = car.userData.wheels.filter(w => !w.userData.front);
assert.equal(front.length, 2);
assert.equal(rear.length, 2);
assert.ok(Math.abs(Math.abs(front[0].position.x - front[1].position.x) - 56.7 * 0.0254) < 1e-9,
  'front tread follows the 56.7-inch factory dimension');
assert.ok(Math.abs(Math.abs(rear[0].position.x - rear[1].position.x) - 56.9 * 0.0254) < 1e-9,
  'rear tread follows the 56.9-inch factory dimension');
assert.ok(car.userData.wheels.every(w =>
  Math.abs(w.userData.wheelRadius - 0.44) < 1e-9 &&
  Math.abs(w.userData.wheelWidth - 0.25) < 1e-9 &&
  w.userData.tire?.isMesh &&
  Math.abs(w.position.y - (CONFIG.CAR.WHEEL_CENTER_Y - 0.02 + 0.44 - 0.3445)) < 1e-9),
  'all four truck tyres are larger and wider than the standard car wheels');
assert.equal(named(car, 'bronco-five-spoke-alloy-detail').length, 20,
  'each of four 15-inch alloy wheels has five spokes on both faces');
assert.equal(named(car, 'bronco-five-lug-wheel-hub').length, 4);
assert.equal(named(car, 'bronco-fifteen-inch-alloy-rim').length, 4);
assert.equal(named(car, 'bronco-outlined-white-letter-sidewall-ring').length, 4);
assert.equal(named(car, 'bronco-front-wheel-arch-lip').length, 2);
assert.equal(named(car, 'bronco-rear-wheel-arch-lip').length, 2);
assert.ok(Math.abs(dims.transferCaseClearance - (9.3 * 0.0254 + 0.44 - 0.3445)) < 0.01,
  'transfer-case underside reproduces the 9.3-inch unloaded ground clearance');
assert.ok(named(car, 'bronco-front-differential-housing').every(mesh =>
  Math.abs(mesh.position.y + car.userData.body.position.y - mesh.geometry.parameters.radius * 0.88 -
    contactY - (7.3 * 0.0254 + 0.44 - 0.3445)) < 0.02),
  'front differential sits lower than the transfer case, near the 7.3-inch axle clearance');
assert.equal(named(car, 'bronco-underbody-centre-pan').length, 1);
assert.equal(named(car, 'bronco-ladder-frame-rail').length, 2);

assert.equal(named(car, 'bronco-front-headlamp-lens').length, 2);
assert.ok(headlamp.scale.x <= 0.25 && headlamp.scale.y <= 0.18,
  'headlamp lenses remain compact, not oversized blocks');
assert.equal(named(car, 'bronco-front-grille-opening').length, 1);
assert.equal(named(car, 'bronco-front-grille-horizontal-bar').length, 4);
assert.equal(named(car, 'bronco-front-grille-vertical-bar').length, 3);
assert.equal(named(car, 'bronco-front-oval-emblem').length, 1);
assert.equal(named(car, 'bronco-front-amber-turn-signal').length, 2);
assert.equal(named(car, 'bronco-front-bright-wraparound-bumper').length, 1);
assert.equal(named(car, 'bronco-front-fog-lamp').length, 0);
assert.equal(named(car, 'bronco-grille-guard').length, 0);

assert.equal(named(car, 'bronco-windshield-glass').length, 1);
assert.ok(boundsOf(named(car, 'bronco-windshield-glass')[0]).max.z > 0.44,
  'windshield glazing sits ahead of the painted shell face instead of being covered by it');
assert.ok(boundsOf(named(car, 'bronco-rear-window-glass')[0]).max.z < -1.99,
  'rear glazing sits outside the rear body face instead of being covered by it');
const windshieldRay = new THREE.Raycaster();
windshieldRay.set(new THREE.Vector3(0,1.45,1.20),new THREE.Vector3(0,0,-1));
windshieldRay.far=0.90;
const windshieldShellHits=windshieldRay.intersectObject(car.userData.shell,false);
if (windshieldShellHits.length) {
  const g=car.userData.shell.geometry, p=g.attributes.position, h=windshieldShellHits[0], base=h.faceIndex*3;
  console.log('WINDSHIELD OFFENDING TRIANGLE',JSON.stringify({point:h.point.toArray(),vertices:[0,1,2].map(j=>[p.getX(base+j),p.getY(base+j),p.getZ(base+j)]),normal:[h.face.normal.x,h.face.normal.y,h.face.normal.z]}));
}
assert.equal(windshieldShellHits.length,0,
  'no painted body-shell panel protrudes through the front windshield');
assert.ok(windshieldRay.intersectObject(named(car,'bronco-windshield-glass')[0],false).length>0,
  'the windshield glass remains visible after removing the shell panel');
assert.equal(named(car, 'bronco-front-door-glass').length, 2);
assert.equal(named(car, 'bronco-rear-privacy-quarter-glass').length, 2);
assert.ok(sideWindowHeight('bronco-front-door-glass') >= 0.46 &&
  sideWindowHeight('bronco-front-door-glass') <= 0.49,
  'front door glass has a controlled, compact height');
assert.ok(sideWindowHeight('bronco-rear-privacy-quarter-glass') >= 0.44 &&
  sideWindowHeight('bronco-rear-privacy-quarter-glass') <= 0.48,
  'privacy quarter glass is smaller than the earlier oversized pane');
assert.ok(sideWindowLength('bronco-rear-privacy-quarter-glass') > 1.50 &&
  sideWindowLength('bronco-rear-privacy-quarter-glass') < 1.60,
  'rear quarter glass fills the cabin bay but leaves a substantial C-pillar');
assert.equal(named(car, 'bronco-a-pillar').length, 2);
assert.equal(named(car, 'bronco-b-pillar').length, 2);
assert.equal(named(car, 'bronco-c-pillar').length, 2);
assert.equal(named(car, 'bronco-roof-side-rail').length, 2);
assert.equal(named(car, 'bronco-rear-window-side-frame').length, 2);
assert.equal(named(car, 'bronco-swingaway-mirror-housing').length, 2);
assert.equal(named(car, 'bronco-front-windshield-wiper').length, 2);
assert.equal(named(car, 'bronco-rear-window-defroster-line').length, 6);
assert.equal(named(car, 'bronco-rear-window-wiper-arm').length, 1);
assert.equal(named(car, 'bronco-rear-window-wiper-blade').length, 1);

assert.equal(named(car, 'bronco-eddie-bauer-two-tone-side-panel').length, 2);
assert.equal(named(car, 'bronco-upper-accent-stripe').length, 2);
assert.equal(named(car, 'bronco-lower-accent-stripe').length, 2);
assert.equal(named(car, 'bronco-fuel-filler-door').length, 1);
assert.equal(named(car, 'bronco-rear-liftgate-lower-panel').length, 1);
assert.equal(named(car, 'bronco-rear-taillight-housing').length, 2);
assert.equal(named(car, 'bronco-rear-taillight-red-upper').length, 2);
assert.equal(named(car, 'bronco-rear-taillight-amber-section').length, 2);
assert.equal(named(car, 'bronco-rear-taillight-reverse-section').length, 2);
assert.equal(named(car, 'bronco-rear-bright-step-bumper').length, 1);
assert.equal(named(car, 'bronco-swingaway-spare-tire').length, 1);
assert.equal(named(car, 'bronco-swingaway-spare-cargo-cover').length, 1);
assert.equal(named(car, 'bronco-spare-carrier-hinge-post').length, 1);

assert.ok(car.userData.externalComponents?.['main-body-shell']?.[0] === car.userData.shell,
  'component map references the actual solid body shell');
assert.equal(car.userData.externalComponents['five-spoke-alloy-detail']?.length, 20);
assert.equal(car.userData.externalComponents['rear-privacy-quarter-glass']?.length, 2);
assert.equal(car.userData.externalComponents['rear-window-defroster-line']?.length, 6);
assert.ok(car.userData.shadow?.isMesh && car.userData.jumpTarget?.isGroup);
assert.ok(car.userData.driverWindowAnchor instanceof THREE.Vector3 &&
  car.userData.driverWindowAnchor.x < 0);
assert.ok(car.userData.bumpJumpOwnedResources?.geometries.length > 0 &&
  car.userData.bumpJumpOwnedResources?.materials.length > 0);
assert.ok(report.triangles <= 4497,
  'Bronco II triangle ceiling: ' + report.triangles + ' actual, 4497 allowed');
assert.deepEqual({ ...CONFIG.CAR }, physicsBefore,
  'creating the Bronco II does not change shared driving physics');

animateCar(car,48,0.5,0.05);
assert.ok(front.every(w => Math.abs(w.rotation.y)>0),
  'front wheels steer through the shared animation path');
assert.ok(car.userData.wheels.every(w => Math.abs(w.userData.tire.rotation.x)>0),
  'all four tyres spin through the shared animation path');
assert.deepEqual({ ...CONFIG.CAR }, physicsBefore,
  'Bronco II animation leaves shared driving physics unchanged');

console.log('1989 Ford Bronco II Eddie Bauer silhouette rebuild:', JSON.stringify({
  shellBounds: { width: shellSize.x, height: shellSize.y, length: shellSize.z },
  roofHeightAboveTyreContact: roofHeight,
  bodyBounds: { width: bodySize.x, height: bodySize.y, length: bodySize.z },
  windowHeights: {
    frontDoor: sideWindowHeight('bronco-front-door-glass'),
    rearQuarter: sideWindowHeight('bronco-rear-privacy-quarter-glass')
  },
  dimensions: dims,
  triangleReport: report,
  wheelAssemblies: car.userData.wheels.length,
  spokes: named(car, 'bronco-five-spoke-alloy-detail').length
}));
