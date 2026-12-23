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

function boundsOf(objects) {
  const bounds = new THREE.Box3();
  for (const object of objects) bounds.expandByObject(object);
  const size = new THREE.Vector3();
  bounds.getSize(size);
  return { bounds, size: size.toArray() };
}

const defaultCar = createCar(CONFIG.COLORS.PLAYER, 0);
const car = createCamaroIROCZ();
car.updateMatrixWorld(true);
const triangleReport = countTriangles(car);
const shellBounds = boundsOf([car.userData.shell]);
const [shellWidth, shellHeight, shellLength] = shellBounds.size;
const overall = boundsOf([car.userData.body, ...car.userData.wheels]);
const [overallWidth, overallHeight, overallLength] = overall.size;

assert.equal(car.userData.wheels.length, 4, 'Camaro has four separate wheel pivots');
assert.ok(car.userData.body && car.userData.shell && car.userData.cabin,
  'Camaro has a separate body shell and shaped cabin');
assert.ok(car.userData.frontFascia?.isMesh && car.userData.rearFascia?.isMesh &&
  car.userData.frontBumper?.isMesh && car.userData.rearBumper?.isMesh,
  'front and rear integrated bumper/fascia structures are explicit component meshes');
assert.equal(car.userData.mirrors.length, 2,
  'left and right body-colour sport mirrors are explicit parts');
assert.equal(car.userData.roofRails.length, 2,
  'the T-top has two painted outer roof rails');
assert.equal(car.userData.tTopPanels.length, 2,
  'the T-top has two separate removable glass panels');
assert.equal(car.userData.rearHatchFrames.length, 2,
  'the sloping rear hatch glass has two separate side frames');
assert.equal(car.userData.rearQuarterPanels.length, 2,
  'left and right painted rear sail panels close the hatch-to-body gaps');
assert.ok(car.userData.rearCabinInterior?.isGroup &&
  car.userData.rearSeatBack?.isMesh && car.userData.rearParcelShelf?.isMesh,
  'the rear cabin has a visible seat-back and parcel-shelf structure');
assert.equal(car.userData.externalComponents.cabin.sideGlass.length, 4,
  'both door windows and both quarter windows are tracked as separate parts');
assert.ok(car.userData.windshield?.isMesh && car.userData.rearHatch?.isMesh,
  'Camaro has separate windscreen and sloping rear hatch glazing');
assert.ok(car.userData.shadow?.isMesh, 'Camaro has a dedicated ground shadow');
assert.ok(car.userData.jumpTarget?.isGroup, 'Camaro retains the Bump & Jump ground reticle');
assert.ok(car.userData.wheels.every(pivot =>
  pivot.userData?.tire && Number.isFinite(pivot.userData.wheelRadius)),
  'each wheel pivot exposes its tire spin node and correct wheel radius');
assert.equal(car.userData.wheels.filter(pivot => pivot.userData.front).length, 2,
  'only the front two wheel pivots are flagged for steering');

assert.ok(Math.abs(shellWidth - 1.850) <= 0.015,
  'body shell width matches the 1.850 m factory dimension excluding mirrors');
assert.ok(Math.abs(shellLength - 4.877) <= 0.015,
  'body shell length matches the 4.877 m factory dimension');
assert.ok(shellHeight > 0.55 && shellHeight < 0.75,
  'lower body shell remains a low sports-coupe hull rather than a tall box');
assert.ok(Math.abs(car.userData.dimensions.height - 1.275) <= 1e-8,
  'road-to-roof height metadata matches 1.275 m');
assert.ok(Math.abs(car.userData.dimensions.wheelbase - 2.565) <= 1e-8,
  'wheelbase metadata matches 2.565 m');
assert.ok(Math.abs(car.userData.dimensions.wheelTrack / car.userData.dimensions.width - 0.83) <= 1e-8,
  'wheel track ratio matches 0.83');
assert.ok(Math.abs(car.userData.dimensions.wheelRadius - 4.877 * 0.133 / 2) <= 1e-8,
  'wheel radius follows the 13.3 percent diameter design ratio');

const leftFront = car.userData.wheels.find(pivot => pivot.userData.front && pivot.position.x < 0);
const leftRear = car.userData.wheels.find(pivot => !pivot.userData.front && pivot.position.x < 0);
const rightFront = car.userData.wheels.find(pivot => pivot.userData.front && pivot.position.x > 0);
assert.ok(Math.abs(leftFront.position.z - leftRear.position.z - 2.565) <= 1e-8,
  'front and rear axle centres match the required wheelbase');
assert.ok(Math.abs(rightFront.position.x - leftFront.position.x - 1.5355) <= 1e-8,
  'wheel track centre-to-centre matches 83 percent of body width');
assert.ok(Math.abs(overallHeight - 1.275) < 0.02,
  'tire-to-roof height matches the factory height target');
assert.ok(overallWidth > 2.05 && overallWidth < 2.35,
  'only compact sport mirrors extend beyond the 1.85 m body width');
assert.ok(overallLength <= 4.90,
  'fascia lamps and spoiler remain inside the overall length tolerance');

assert.equal(car.userData.headlights.length, 4,
  'the front has four separate recessed rectangular headlamp lenses');
assert.equal(car.userData.headlightHousings.length, 4,
  'each headlamp has its own dark recessed housing');
assert.equal(car.userData.fogLights.length, 2,
  'two low-mounted fog/driving lamps are present');
assert.equal(car.userData.taillights.length, 6,
  'the rear has two separated tricolour lamp assemblies with three lens sections each');
assert.equal(car.userData.taillightHousings.length, 2,
  'the rear has two physically separate lamp housings');
assert.equal(car.userData.brakeLights.length, 1,
  'only the integrated spoiler stop lamp is an additional brake-light mesh; rear red lenses are not duplicated');
assert.equal(car.userData.brakeLights[0], car.userData.rearSpoiler.stopLamp,
  'the spoiler stop lamp remains the sole independently animated brake lamp');
assert.ok(car.userData.headlights.every((light, index) =>
  light.position.z > car.userData.headlightHousings[index].position.z &&
  light.position.z + 0.009 >= 2.43 && light.position.z + 0.009 <= 2.44),
  'the four headlamp lenses sit nearly flush with the front fascia rather than deep inside it');
assert.ok(car.userData.taillights.every(light =>
  light.position.z < -2.42 && light.position.z > -2.44),
  'the rear tricolour lenses sit flush to the rear fascia');
const tailBounds = car.userData.taillights.map(light => new THREE.Box3().setFromObject(light));
for (let i = 0; i < tailBounds.length; i++) {
  for (let j = i + 1; j < tailBounds.length; j++) {
    assert.ok(!tailBounds[i].intersectsBox(tailBounds[j]),
      'individual tricolour taillight lenses never overlap one another');
  }
}
const stopLampBounds = new THREE.Box3().setFromObject(car.userData.brakeLights[0]);
for (const lensBounds of tailBounds) {
  assert.ok(!stopLampBounds.intersectsBox(lensBounds),
    'the integrated spoiler stop lamp does not overlap a rear tail-lamp segment');
}
assert.ok(car.userData.headlights.every(light => light.material.emissiveIntensity > 0),
  'headlamps use emissive material');
assert.ok(car.userData.fogLights.every(light => light.material.emissiveIntensity > 0),
  'fog/driving lamps use emissive material');
assert.ok(car.userData.taillights.every(light => light.material.emissiveIntensity > 0),
  'tail lamp sections use emissive materials');
assert.ok(car.userData.brakeLights.every(light => !light.visible),
  'brake lamps start off');
assert.ok(car.userData.hoodVents && car.userData.groundEffects && car.userData.rearSpoiler,
  'the IROC hood, ground-effects skirts, and integrated-stop-lamp rear spoiler are present');
assert.equal(car.userData.wheelSpokeCount, 5,
  'each IROC alloy wheel is a five-spoke design');
assert.ok(car.userData.wheels.every(pivot =>
  pivot.userData.spokes?.length === 5 &&
  pivot.userData.spokes.every(spoke => spoke.name === 'five-spoke-alloy-spoke') &&
  pivot.userData.hub?.isMesh && pivot.userData.rim?.isMesh &&
  pivot.userData.centerCap?.isMesh),
  'all four wheels use the same five-spoke, rim, hub and centre-cap assembly');

assert.ok(car.userData.driverWindowAnchor instanceof THREE.Vector3 &&
  car.userData.driverWindowAnchor.x < 0 &&
  car.userData.driverWindowAnchor.y > 0.85,
  'driver bubble anchor sits at the left-side driver window');
assert.ok(Math.abs(car.userData.shadow.scale.x * 2 * 1.65 - 1.85) < 1e-8,
  'shadow width matches the body footprint');
assert.ok(Math.abs(car.userData.shadow.scale.y * 2 * 1.65 - 4.877) < 1e-8,
  'shadow length matches the body footprint');

assert.ok(triangleReport.triangles <= 4497,
  'Camaro triangle count stays within 25 percent of the 3,598-triangle default');
assert.deepEqual(triangleReport.materialTypes,
  ['MeshBasicMaterial', 'MeshStandardMaterial'],
  'Camaro uses the same material types as the default car');
assert.equal(triangleReport.materialCount, 11,
  'Camaro retains the default model material count');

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
  "default driver's existing anchor remains unchanged");

animateCar(car, 42, 0.5, 0.05);
assert.ok(car.userData.wheels.every(pivot =>
  Math.abs(pivot.userData.tire.rotation.x) > 0),
  'all four wheels visibly spin');
assert.ok(Math.abs(leftFront.rotation.y) > 0,
  'front wheels visibly steer');
assert.ok(car.userData.brakeLights.every(light => !light.visible),
  'brake lamps remain dark during acceleration');
animateCar(car, 0, 0, 0.05);
assert.ok(car.userData.brakeLights.every(light => light.visible),
  'all brake lamps illuminate during strong deceleration');

console.log('Camaro IROC-Z redesign check:', JSON.stringify({
  shell: { width: shellWidth, bodyHeight: shellHeight, length: shellLength },
  dimensions: car.userData.dimensions,
  overallBounds: [overallWidth, overallHeight, overallLength],
  triangleReport,
  collision: {
    halfWidth: car.userData.halfWidth,
    halfLength: car.userData.halfLength,
    height: car.userData.vehicleHeight
  }
}));
