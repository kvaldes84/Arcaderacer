import assert from 'node:assert/strict';
import * as THREE from '../vendor/three.module.js';
import { CONFIG } from '../src/config.js';
import { createCar, createCamaroIROCZ, animateCar } from '../src/vehicles.js';

const TRIANGLE_BUDGET = 4497;
const MATERIAL_BUDGET = 11;
const LENGTH = 4.877;
const WIDTH = LENGTH * 0.398;
const TARGET = {
  widthLength: 0.398,
  heightLength: 0.261,
  wheelbaseLength: 0.564,
  wheelDiameterLength: 0.149,
  frontTrackLength: 0.317,
  rearTrackLength: 0.316,
  frontTireWidthLength: 0.060,
  rearTireWidthLength: 0.067,
  relativeLength: 1.000
};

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

function close(actual, target, tolerance, message) {
  assert.ok(Math.abs(actual - target) <= tolerance, message + ': ' + actual + ' vs ' + target);
}

function ratio(actual, target, message, tolerance = 0.03) {
  const relativeError = Math.abs(actual - target) / target;
  assert.ok(relativeError <= tolerance,
    message + ': ' + actual.toFixed(5) + ' vs ' + target.toFixed(5) +
    ' (' + (relativeError * 100).toFixed(2) + '% error)');
}

const defaultCar = createCar(CONFIG.COLORS.PLAYER, 0);
const car = createCamaroIROCZ();
car.updateMatrixWorld(true);
const data = car.userData;
const triangleReport = countTriangles(car);
const shell = boundsOf(data.shell);
const overall = boundsOf(data.body);
const shellWidth = shell.size.x;
const shellLength = shell.size.z;
const shellTopY = shell.bounds.max.y;
const shellFloorY = shell.bounds.min.y;
const wheels = data.wheels;
const frontWheels = wheels.filter(pivot => pivot.userData.front);
const rearWheels = wheels.filter(pivot => !pivot.userData.front);
const leftFront = frontWheels.find(pivot => pivot.position.x < 0);
const rightFront = frontWheels.find(pivot => pivot.position.x > 0);
const leftRear = rearWheels.find(pivot => pivot.position.x < 0);
const rightRear = rearWheels.find(pivot => pivot.position.x > 0);

assert.equal(data.geometryRevision, 'camaro-iroc-z-loft-v5',
  'geometry revision is exposed for QA confirmation invalidation');
assert.equal(data.geometryProfile.length, 17,
  'all 17 exact brief stations are present');
assert.deepEqual(data.geometryTargets, TARGET,
  'model publishes the post-style geometry targets');
close(data.dimensions.length, LENGTH, 1e-8, 'Camaro length');
ratio(shellWidth / LENGTH, TARGET.widthLength, 'measured body width / length');
ratio(shellTopY / LENGTH, TARGET.heightLength, 'measured ground-to-roof height / length');
ratio(shellLength / LENGTH, TARGET.relativeLength, 'measured relative length');
ratio(Math.abs(leftFront.position.z - leftRear.position.z) / LENGTH,
  TARGET.wheelbaseLength, 'measured wheelbase / length');
ratio(leftFront.userData.wheelRadius * 2 / LENGTH,
  TARGET.wheelDiameterLength, 'measured wheel diameter / length', 0.10);
ratio(Math.abs(rightFront.position.x - leftFront.position.x) / LENGTH,
  TARGET.frontTrackLength, 'measured front track / length');
ratio(Math.abs(rightRear.position.x - leftRear.position.x) / LENGTH,
  TARGET.rearTrackLength, 'measured rear track / length');
ratio(leftFront.userData.tireWidth / LENGTH, TARGET.frontTireWidthLength,
  'measured front tire width / length', 0.10);
ratio(leftRear.userData.tireWidth / LENGTH, TARGET.rearTireWidthLength,
  'measured rear tire width / length', 0.10);
close(shellFloorY / LENGTH, 0.033, 0.002, 'sill/floor ground clearance target');
close(data.dimensions.frontOverhang / LENGTH, 0.207, 1e-8, 'front overhang ratio');
close(data.dimensions.rearOverhang / LENGTH, 0.229, 1e-8, 'rear overhang ratio');

assert.equal(wheels.length, 4, 'four separate wheel pivots are present');
assert.equal(frontWheels.length, 2, 'two and only two wheels steer');
assert.equal(rearWheels.length, 2, 'two rear wheels do not steer');
assert.ok(wheels.every(pivot =>
  pivot.userData.tire?.isMesh &&
  Number.isFinite(pivot.userData.wheelRadius) &&
  pivot.userData.spokes?.length === 5 &&
  pivot.userData.spokes.every(spoke => spoke.name === 'five-spoke-alloy-spoke') &&
  pivot.userData.hub?.isMesh &&
  pivot.userData.rim?.isMesh &&
  pivot.userData.centerCap?.isMesh),
  'all four wheels use the same five-spoke wheel, hub, rim and cap construction');
assert.ok(wheels.every(pivot => pivot.userData.tireWidth > 0),
  'each tyre has an explicit per-axle width');
assert.ok(Math.abs(leftFront.userData.tireWidth - rightFront.userData.tireWidth) < 1e-8 &&
  Math.abs(leftRear.userData.tireWidth - rightRear.userData.tireWidth) < 1e-8,
  'left and right tyres match exactly within each axle');
assert.ok(leftRear.userData.tireWidth > leftFront.userData.tireWidth,
  'rear tyres are visibly wider than front tyres');
assert.equal(data.wheelArches.length, 4,
  'four separate hard-edged wheel arch lips align with wheel assemblies');

assert.equal(data.mirrors.length, 2, 'a matched sport mirror pair is present');
assert.equal(data.roofRails.length, 2, 'the T-top has two painted outer rails');
assert.equal(data.tTopPanels.length, 2, 'the T-top has two separate removable glass panes');
assert.equal(data.externalComponents.cabin.sideGlass.length, 4,
  'both door windows and both quarter windows are separate panes');
assert.ok(data.windshield?.isMesh && data.rearHatch?.isMesh,
  'windshield and fastback hatch glass are separate physical meshes');
assert.equal(data.rearHatchFrames.length, 2,
  'rear hatch glass has two distinct side reveal rails');
assert.equal(data.bPillars.length, 2,
  'both side windows have a structural B-pillar divider between the door and quarter glass');
assert.equal(data.rearQuarterPanels.length, 2,
  'both rear sail panels are present as separate painted shell components');
assert.ok(data.rearCabinInterior?.isGroup &&
  data.rearSeatBack?.isMesh && data.rearParcelShelf?.isMesh,
  'rear glass is backed by a visible seat bulkhead and parcel shelf');
assert.ok(data.externalComponents.cabin.roof.centreBar?.isMesh,
  'T-top roof includes its structural longitudinal centre bar');
assert.ok(data.externalComponents.cabin.roof.frontHeader?.isMesh &&
  data.externalComponents.cabin.roof.rearHeader?.isMesh,
  'T-top roof has front and rear cross headers');
assert.ok(data.externalComponents.cabin.rearGlassFrame.every(frame => frame.isMesh),
  'rear window side framing is separate physical geometry');

assert.ok(data.frontFascia?.isGroup && data.rearFascia?.isGroup &&
  data.frontBumper?.isMesh && data.rearBumper?.isMesh,
  'front and rear fascia/bumper assemblies are explicit');
assert.equal(data.headlights.length, 4, 'two rectangular headlights per side are present');
assert.equal(data.headlightHousings.length, 4, 'each headlight has a separate shallow gasket');
assert.equal(data.fogLights.length, 2, 'two low-mounted fog lamps are present');
assert.ok(data.headlights.every((lens, index) =>
  lens.position.z > data.headlightHousings[index].position.z &&
  lens.position.z - data.headlightHousings[index].position.z >= 0.009),
  'headlight lenses sit on the exterior plane, not deep inside the fascia');
assert.ok(data.taillightBandBacking?.isMesh,
  'the six separate tail lenses sit over one continuous recessed black tail-lamp band');
assert.equal(data.taillightHousings.length, 2,
  'rear has two separately mounted black-backed light assemblies');
assert.equal(data.taillights.length, 6,
  'each tail assembly has red/amber/red lens divisions');
assert.equal(data.brakeLights.length, 1,
  'only the integrated spoiler stop lamp is an extra brake-light mesh');
assert.equal(data.brakeLights[0], data.rearSpoiler.stopLamp,
  'the stop lamp is the same unique spoiler component, not a duplicate rear overlay');
const tailBounds = data.taillights.map(light => new THREE.Box3().setFromObject(light));
for (let i = 0; i < tailBounds.length; i++) {
  for (let j = i + 1; j < tailBounds.length; j++) {
    assert.ok(!tailBounds[i].intersectsBox(tailBounds[j]),
      'no two tail lens sections overlap');
  }
}
assert.ok(data.headlights.every(light => light.material.emissiveIntensity > 0),
  'headlamps are emissive');
assert.ok(data.taillights.every(light =>
  light.material.type === 'MeshBasicMaterial' || light.material.emissiveIntensity > 0),
  'red tail lamps are emissive and amber segments use a bright physical lens material');
assert.ok(data.brakeLights.every(light => !light.visible),
  'integrated brake light starts off');
assert.ok(data.rearSpoiler?.blade?.isMesh && data.rearSpoiler.supports.length === 2,
  'rear spoiler blade and both supports are present');
assert.ok(data.groundEffects.length === 2 &&
  data.externalComponents.trim.groundEffects.length === 2,
  'both lower body ground-effects skirts are present and mapped');
assert.ok(data.exhaustTip?.isMesh &&
  data.exhaustTip.name === 'stainless-rear-exhaust-tip',
  'the rear fascia includes one stainless exhaust outlet');
assert.ok(data.hoodVents.length === 2,
  'paired hood louvres are represented as separate geometry');

const features = data.externalComponents.featureLines;
assert.ok(features.noseCrease?.isMesh, 'nose crease is explicit hard-edged geometry');
assert.ok(features.hoodLeadingEdge?.isMesh, 'leading hood edge is explicit');
assert.equal(features.fenderCrests.length, 2, 'two front-to-rear fender crest lines exist');
assert.equal(features.hoodShutLines.length, 2, 'two hood shut lines exist');
assert.equal(features.beltlineCreases.length, 2, 'beltline creases run along both sides');
assert.equal(features.doorShutLines.length, 4, 'front and rear door shut lines exist on both sides');
assert.equal(features.doorHandles.length, 2, 'both recessed door handles exist');
assert.equal(features.rockerFeatures.length, 2, 'both rocker/side-skirt feature lines exist');
assert.equal(features.wheelArches.length, 4, 'all four wheel arch lips are mapped');
assert.ok(features.windshieldFrame.length >= 3, 'windshield surround has distinct geometry');
assert.ok(features.roofToHatchTransition?.isMesh, 'roof-to-hatch transition is explicit');
assert.equal(features.rearHatchFrames.length, 2, 'both hatch glass side edges are mapped');
assert.ok(features.spoilerLip?.isMesh, 'rear spoiler lip is mapped');
assert.equal(features.taillightBand.length, 2, 'taillight band has a hard upper/lower outline');
assert.ok(features.rearBumperStep?.isMesh, 'rear bumper step is explicit');

assert.ok(data.driverWindowAnchor instanceof THREE.Vector3 &&
  data.driverWindowAnchor.x < 0 && data.driverWindowAnchor.y > 0.8,
  'driver-window speech-bubble anchor is at the driver-side glass');
assert.ok(data.shadow?.isMesh, 'dedicated ground shadow is present');
close(data.shadow.scale.x * 2 / WIDTH, 1, 1e-8, 'shadow width matches body footprint');
close(data.shadow.scale.y * 2 / LENGTH, 1, 1e-8, 'shadow length matches body footprint');
assert.ok(data.jumpTarget?.isGroup, 'Bump & Jump reticle is retained');
assert.equal(data.rootGroundOffset, CONFIG.CAR.ROOT_GROUND_OFFSET,
  'model root ground offset remains compatible with audited road baseline');

assert.ok(triangleReport.triangles <= TRIANGLE_BUDGET,
  'Camaro triangle count ' + triangleReport.triangles + ' stays within ' + TRIANGLE_BUDGET);
assert.equal(triangleReport.materialCount, MATERIAL_BUDGET,
  'model has the same material budget as the default car');
assert.deepEqual(triangleReport.materialTypes,
  ['MeshBasicMaterial', 'MeshStandardMaterial'],
  'model uses only the established material types');
assert.deepEqual({ ...CONFIG.CAR }, {
  ACCELERATION: 34, BRAKING: 65, DRAG: 8, MAX_SPEED: 76,
  STEERING: 19, HIGH_SPEED_STEERING: 0.5, OFFROAD_DRAG: 35,
  COLLISION_SPEED_LOSS: 24, COLLISION_SPIN: 2.8, BODY_HALF_WIDTH: 1.07,
  BARRIER_IMPACT_SPEED_LOSS: 14, BARRIER_IMPACT_SPIN: 1.8,
  BARRIER_IMPACT_COOLDOWN: 0.65, LATERAL_RESPONSE: 10,
  MAX_LATERAL_SPEED: 13.5, WHEEL_RADIUS: 0.39,
  WHEEL_CENTER_Y: 0.43, ROOT_GROUND_OFFSET: 0.11000000000000001
}, 'all shared player physics constants remain unchanged');
assert.equal(defaultCar.userData.driverWindowAnchor.x, -1.12,
  'default vehicle anchor is unchanged');

animateCar(car, 42, 0.5, 0.05);
assert.ok(wheels.every(pivot => Math.abs(pivot.userData.tire.rotation.x) > 0),
  'all four wheel assemblies spin');
assert.ok(frontWheels.every(pivot => Math.abs(pivot.rotation.y) > 0),
  'both front wheel assemblies steer');
assert.ok(rearWheels.every(pivot => Math.abs(pivot.rotation.y) === 0),
  'rear wheels remain unsteered');
assert.ok(data.brakeLights.every(light => !light.visible),
  'spoiler brake light remains dark during acceleration');
animateCar(car, 0, 0, 0.05);
assert.ok(data.brakeLights.every(light => light.visible),
  'spoiler brake light illuminates during strong deceleration');

console.log('Camaro IROC-Z lofted model check:', JSON.stringify({
  geometryRevision: data.geometryRevision,
  geometryCheck: data.geometryCheck,
  shellBounds: { width: shellWidth, length: shellLength, topY: shellTopY, sillY: shellFloorY },
  dimensions: data.dimensions,
  triangleReport
}));
