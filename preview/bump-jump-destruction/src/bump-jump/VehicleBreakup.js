import * as THREE from '../../vendor/three.module.js';
import { CONFIG } from '../config.js';

const COMPONENT_RULES = Object.freeze({
  f40: Object.freeze([
    { id: 'front-bumper', match: /^f40-(?:front-bumper-lower|front-air-dam|front-central-intake|front-brake-duct|front-fog-lamp)$/ },
    { id: 'rear-wing', match: /^f40-(?:rear-wing-support-(?:left|right)|full-width-rear-wing-main-plane|rear-wing-endplate-(?:left|right))$/ },
    { id: 'side-mirror', match: /^f40-side-mirror-(?:stem|housing|glass)$/, bySide: true }
  ]),
  mustang: Object.freeze([
    { id: 'front-bumper', match: /^mustang-(?:front-bumper-fascia|front-air-dam|front-center-grille-opening|front-lower-grille)$/ },
    { id: 'rear-wing', match: /^mustang-(?:rear-wing-support-(?:left|right)|single-hatch-spoiler)$/ },
    { id: 'rear-bumper', match: /^mustang-rear-bumper-valance$/ },
    { id: 'side-mirror', match: /^mustang-mirror-(?:stem|housing|glass)$/, bySide: true }
  ]),
  bronco2: Object.freeze([
    { id: 'front-bumper', match: /^bronco-front-(?:bright-wraparound-bumper|bumper-rub-strip|bumper-corner-return)$/ },
    { id: 'rear-bumper', match: /^bronco-rear-(?:bright-step-bumper|bumper-rub-strip|bumper-step-pad)$/ }
  ])
});

function worldPosition(object) {
  object.updateWorldMatrix(true, false);
  return object.getWorldPosition(new THREE.Vector3());
}

function makePiece(scene, object, origin, side, index, name, groundY, motion = {}) {
  const pivot = worldPosition(object);
  const bounds = new THREE.Box3().setFromObject(object);
  const floorOffset = pivot.y - bounds.min.y;
  const radial = pivot.clone().sub(origin);
  if (radial.lengthSq() < 1e-5) radial.set(side, 0.2, index % 2 ? 1 : -1);
  radial.normalize();
  return {
    object,
    name,
    velocity: new THREE.Vector3(
      radial.x * (motion.radialSpeedX ?? 2.1) + side * (motion.sideImpulse ?? 0.65),
      motion.lift ?? 2.7 + (index % 3) * 0.28,
      radial.z * (motion.radialSpeedZ ?? 1.8) + (motion.forwardImpulse ?? (index % 2 ? 0.85 : -0.85))
    ),
    angularVelocity: new THREE.Vector3(
      motion.angularX ?? 2.4 + (index % 3) * 0.7,
      motion.angularY ?? 3.1 + (index % 2) * 1.1,
      motion.angularZ ?? side * (2.8 + (index % 4) * 0.55)
    ),
    floorY: groundY + floorOffset + 0.035,
    bounced: false
  };
}

function boundsCenter(objects) {
  const bounds = new THREE.Box3();
  for (const object of objects) bounds.expandByObject(object);
  if (bounds.isEmpty()) {
    const center = new THREE.Vector3();
    for (const object of objects) center.add(worldPosition(object));
    return center.multiplyScalar(1 / Math.max(1, objects.length));
  }
  return bounds.getCenter(new THREE.Vector3());
}

function detachAssembly(scene, objects, origin, side, index, name, groundY, motion = {}) {
  const liveObjects = objects.filter(object => object?.parent);
  if (!liveObjects.length) return null;
  scene.updateMatrixWorld(true);
  const center = boundsCenter(liveObjects);
  const assembly = new THREE.Group();
  assembly.name = 'bump-jump-debris-' + name;
  assembly.position.copy(scene.worldToLocal(center.clone()));
  scene.add(assembly);
  scene.updateMatrixWorld(true);
  for (const object of liveObjects) assembly.attach(object);
  assembly.updateWorldMatrix(true, true);
  return makePiece(scene, assembly, origin, side, index, name, groundY, motion);
}

function detachPivotAssembly(scene, model, objects, localPivot, origin, side, index, name, groundY, motion = {}) {
  const liveObjects = objects.filter(object => object?.parent);
  if (!liveObjects.length) return null;
  model.updateWorldMatrix(true, true);
  scene.updateMatrixWorld(true);
  const pivotWorld = model.localToWorld(localPivot.clone());
  const assembly = new THREE.Group();
  assembly.name = 'bump-jump-debris-' + name;
  assembly.position.copy(scene.worldToLocal(pivotWorld.clone()));
  scene.add(assembly);
  scene.updateMatrixWorld(true);
  for (const object of liveObjects) assembly.attach(object);
  assembly.updateWorldMatrix(true, true);
  return makePiece(scene, assembly, origin, side, index, name, groundY, motion);
}

function detachWheel(scene, wheel, origin, side, index, name, groundY, motion = {}) {
  if (!wheel?.parent) return null;
  scene.attach(wheel);
  return makePiece(scene, wheel, origin, side, index, name, groundY, {
    radialSpeedX: 2.7, radialSpeedZ: 2.4, sideImpulse: 1.25,
    lift: 2.5, forwardImpulse: 0.35,
    angularX: 5.1, angularY: 3.8, angularZ: side * 4.4,
    ...motion
  });
}

function impactSideWheel(wheels, side, predicate, order) {
  return wheels
    .filter(wheel => predicate(wheel) && Math.sign(wheel.position.x) === side)
    .sort(order)[0] || null;
}

function createSUVBreakup(scene, model, origin, side, groundY) {
  const data = model.userData;
  const cabin = data.cabin;
  const frontClip = data.frontClip;
  const wheels = Array.isArray(data.wheels) ? data.wheels.slice() : [];
  if (!cabin || !frontClip || wheels.length < 4) return [];

  const frontWheels = wheels.filter(wheel => wheel.position.z > 0);
  const rearWheels = wheels.filter(wheel => wheel.position.z < 0);
  const frontImpactWheel = impactSideWheel(frontWheels, side, () => true,
    (a, b) => Math.abs(b.position.x) - Math.abs(a.position.x));
  const rearImpactWheel = impactSideWheel(rearWheels, side, () => true,
    (a, b) => Math.abs(b.position.x) - Math.abs(a.position.x));
  const pieces = [];
  let index = 0;
  for (const [wheel, name] of [
    [frontImpactWheel, 'suv-front-wheel'], [rearImpactWheel, 'suv-rear-wheel']
  ]) {
    const piece = detachWheel(scene, wheel, origin, side, index++, name, groundY, {
      radialSpeedX: 1.8, radialSpeedZ: 1.55, sideImpulse: 0.95,
      lift: 2.1, forwardImpulse: 0.25, angularX: 4.1, angularY: 3.0, angularZ: side * 3.8
    });
    if (piece) pieces.push(piece);
  }
  const cabinPiece = detachAssembly(scene, [cabin], origin, side, index++,
    'suv-cabin', groundY, {
      radialSpeedX: 0.65, radialSpeedZ: 0.8, sideImpulse: 1.1,
      lift: 1.7, forwardImpulse: 0.4, angularX: 1.9, angularY: 1.1, angularZ: side * 1.8
    });
  if (cabinPiece) pieces.push(cabinPiece);
  const frontPiece = detachAssembly(scene, [frontClip], origin, side, index++,
    'suv-front-clip', groundY, {
      radialSpeedX: 0.9, radialSpeedZ: 1.0, sideImpulse: 1.3,
      lift: 1.45, forwardImpulse: 1.1, angularX: 2.2, angularY: 1.0, angularZ: side * 2.1
    });
  if (frontPiece) pieces.push(frontPiece);
  return pieces;
}

function createPickupBreakup(scene, model, origin, side, groundY) {
  const data = model.userData;
  const cab = data.cabin;
  const bed = data.cargoBed;
  const wheels = Array.isArray(data.wheels) ? data.wheels.slice() : [];
  if (!cab || !bed || wheels.length < 4) return [];

  const frontWheels = wheels.filter(wheel => wheel.position.z > 0);
  const rearWheels = wheels.filter(wheel => wheel.position.z < 0);
  const frontImpactWheel = impactSideWheel(frontWheels, side, () => true,
    (a, b) => Math.abs(b.position.x) - Math.abs(a.position.x));
  const rearImpactWheel = impactSideWheel(rearWheels, side, () => true,
    (a, b) => Math.abs(b.position.x) - Math.abs(a.position.x));
  const pieces = [];
  let index = 0;
  for (const [wheel, name] of [
    [frontImpactWheel, 'pickup-front-wheel'], [rearImpactWheel, 'pickup-rear-wheel']
  ]) {
    const piece = detachWheel(scene, wheel, origin, side, index++, name, groundY, {
      radialSpeedX: 1.9, radialSpeedZ: 1.65, sideImpulse: 1.0,
      lift: 2.2, forwardImpulse: 0.3, angularX: 4.3, angularY: 3.1, angularZ: side * 4.0
    });
    if (piece) pieces.push(piece);
  }
  const cabPiece = detachAssembly(scene, [cab, ...frontWheels.filter(wheel => wheel !== frontImpactWheel)],
    origin, side, index++, 'pickup-cab', groundY, {
      radialSpeedX: 0.7, radialSpeedZ: 0.8, sideImpulse: 1.25,
      lift: 1.8, forwardImpulse: 0.7, angularX: 2.0, angularY: 1.1, angularZ: side * 2.0
    });
  if (cabPiece) pieces.push(cabPiece);
  const bedPiece = detachAssembly(scene, [bed, ...rearWheels.filter(wheel => wheel !== rearImpactWheel)],
    origin, side, index++, 'pickup-bed', groundY, {
      radialSpeedX: 0.5, radialSpeedZ: 0.55, sideImpulse: 0.9,
      lift: 1.35, forwardImpulse: -1.1, angularX: 1.35, angularY: 0.8, angularZ: -side * 1.3
    });
  if (bedPiece) pieces.push(bedPiece);
  return pieces;
}

function createBoxTruckBreakup(scene, model, origin, side, groundY) {
  const data = model.userData;
  const cab = data.body;
  const cargo = data.trailerBody;
  const wheels = Array.isArray(data.wheels) ? data.wheels.slice() : [];
  if (!cab || !cargo || wheels.length < 6) return [];

  // The front axle belongs to the cab; the tandem rear axles belong to the cargo body.
  const frontWheels = wheels.filter(wheel => wheel.position.z > 1.5);
  const rearWheels = wheels.filter(wheel => wheel.position.z < 0);
  const frontImpactWheel = impactSideWheel(
    frontWheels, side, () => true,
    (a, b) => Math.abs(b.position.x) - Math.abs(a.position.x)
  );
  const rearImpactWheel = impactSideWheel(
    rearWheels, side, () => true,
    (a, b) => a.position.z - b.position.z || Math.abs(b.position.x) - Math.abs(a.position.x)
  );

  const pieces = [];
  let index = 0;
  for (const [wheel, name] of [[frontImpactWheel, 'box-truck-front-wheel'], [rearImpactWheel, 'box-truck-rear-wheel']]) {
    const piece = detachWheel(scene, wheel, origin, side, index++, name, groundY);
    if (piece) pieces.push(piece);
  }

  const cabMotion = {
    radialSpeedX: 1.0, radialSpeedZ: 1.2, sideImpulse: 1.8,
    lift: 2.4, forwardImpulse: 2.4,
    angularX: 2.8, angularY: 1.4, angularZ: side * 2.7
  };
  const cargoMotion = {
    radialSpeedX: 0.9, radialSpeedZ: 1.1, sideImpulse: 1.2,
    lift: 1.8, forwardImpulse: -1.3,
    angularX: 1.8, angularY: 0.9, angularZ: -side * 1.8
  };
  const cabPiece = detachAssembly(
    scene, [cab, ...frontWheels.filter(wheel => wheel !== frontImpactWheel)],
    origin, side, index++, 'box-truck-cab', groundY, cabMotion
  );
  if (cabPiece) pieces.push(cabPiece);
  const cargoPiece = detachAssembly(
    scene, [cargo, ...rearWheels.filter(wheel => wheel !== rearImpactWheel)],
    origin, side, index++, 'box-truck-cargo-body', groundY, cargoMotion
  );
  if (cargoPiece) pieces.push(cargoPiece);
  return pieces;
}

function createSemiBreakup(scene, model, origin, side, groundY) {
  const data = model.userData;
  const tractor = data.body;
  const trailer = data.trailerBody;
  const wheels = Array.isArray(data.wheels) ? data.wheels.slice() : [];
  if (!tractor || !trailer || wheels.length < 12) return [];

  // The tractor's front/tandem wheels and the trailer's tandem wheels are separate assemblies.
  const tractorWheels = wheels.filter(wheel => wheel.position.z > 0);
  const trailerWheels = wheels.filter(wheel => wheel.position.z < 0);
  const impactTractorWheel = impactSideWheel(
    tractorWheels, side, () => true,
    (a, b) => b.position.z - a.position.z
  );
  const impactTrailerWheel = impactSideWheel(
    trailerWheels, side, () => true,
    (a, b) => a.position.z - b.position.z || Math.abs(b.position.x) - Math.abs(a.position.x)
  );

  const pieces = [];
  let index = 0;
  for (const [wheel, name] of [
    [impactTractorWheel, 'semi-tractor-wheel'],
    [impactTrailerWheel, 'semi-trailer-wheel']
  ]) {
    const piece = detachWheel(scene, wheel, origin, side, index++, name, groundY);
    if (piece) pieces.push(piece);
  }

  const tractorMotion = {
    radialSpeedX: 0.9, radialSpeedZ: 0.8, sideImpulse: 1.5,
    lift: 1.9, forwardImpulse: 1.8,
    angularX: 1.7, angularY: 1.0, angularZ: side * 1.8
  };
  const trailerMotion = {
    radialSpeedX: 0.25, radialSpeedZ: 0.25, sideImpulse: 1.1,
    lift: 1.25, forwardImpulse: -2.0,
    angularX: 0.85, angularY: side * 2.8, angularZ: -side * 1.1
  };
  const tractorPiece = detachAssembly(
    scene, [tractor, ...tractorWheels.filter(wheel => wheel !== impactTractorWheel)],
    origin, side, index++, 'semi-tractor', groundY, tractorMotion
  );
  if (tractorPiece) pieces.push(tractorPiece);

  // The trailer is pivoted at the existing fifth-wheel connection, so its yaw
  // swing is supported by the actual tractor/trailer hierarchy rather than a fake body hinge.
  const trailerPiece = detachPivotAssembly(
    scene, model, [trailer, ...trailerWheels.filter(wheel => wheel !== impactTrailerWheel)],
    new THREE.Vector3(0, 0, 4.35), origin, side, index++,
    'semi-trailer', groundY, trailerMotion
  );
  if (trailerPiece) pieces.push(trailerPiece);
  return pieces;
}

/** Detach only existing, separately modeled assemblies and real wheel pivots. */
export function createVehicleBreakup(scene, model, modelId, side = 1) {
  if (!scene || !model || !model.userData || model.userData.bumpJumpBreakupApplied) return [];
  model.userData.bumpJumpBreakupApplied = true;
  model.updateWorldMatrix(true, true);
  scene.updateMatrixWorld(true);
  const origin = worldPosition(model);
  const direction = Math.sign(side) || 1;
  const rootGroundOffset = Number.isFinite(model.userData.rootGroundOffset)
    ? model.userData.rootGroundOffset : 0;
  const groundY = model.position.y - rootGroundOffset + CONFIG.ROAD.SURFACE_HALF_THICKNESS;

  if (modelId === 'suv') {
    return createSUVBreakup(scene, model, origin, direction, groundY);
  }
  if (modelId === 'pickup') {
    return createPickupBreakup(scene, model, origin, direction, groundY);
  }
  if (modelId === 'box-truck') {
    return createBoxTruckBreakup(scene, model, origin, direction, groundY);
  }
  if (modelId === 'semi') {
    return createSemiBreakup(scene, model, origin, direction, groundY);
  }

  const pieces = [];
  let index = 0;

  // Passenger cars lose only the two wheels on the impact-facing side.
  const wheels = Array.isArray(model.userData.wheels) ? model.userData.wheels : [];
  const impactSideWheels = wheels.filter(wheel => Math.sign(wheel.position.x) === direction);
  const selectedWheels = impactSideWheels.length >= 2
    ? impactSideWheels.slice(0, 2)
    : wheels.slice(0, 2);
  for (const wheel of selectedWheels) {
    const piece = detachWheel(scene, wheel, origin, direction, index++, 'wheel', groundY, {
      radialSpeedX: 2.1, radialSpeedZ: 1.8, sideImpulse: 0.65,
      lift: 2.7 + (index % 3) * 0.28,
      forwardImpulse: index % 2 ? 0.85 : -0.85,
      angularX: 2.4 + (index % 3) * 0.7,
      angularY: 3.1 + (index % 2) * 1.1,
      angularZ: direction * (2.8 + (index % 4) * 0.55)
    });
    if (piece) pieces.push(piece);
  }

  const rules = COMPONENT_RULES[modelId] || [];
  if (rules.length) {
    const candidates = [];
    model.traverse(object => {
      if (object.isMesh && object.parent && rules.some(rule => rule.match.test(object.name))) {
        candidates.push(object);
      }
    });
    for (const rule of rules) {
      const matching = candidates.filter(object => rule.match.test(object.name));
      if (!matching.length) continue;
      if (rule.bySide) {
        for (const sign of [-1, 1]) {
          const sideParts = matching.filter(object => Math.sign(worldPosition(object).x - origin.x) === sign);
          const piece = detachAssembly(scene, sideParts, origin, sign, index, rule.id + (sign < 0 ? '-left' : '-right'), groundY);
          if (piece) { pieces.push(piece); index++; }
        }
      } else {
        const piece = detachAssembly(scene, matching, origin, direction, index, rule.id, groundY);
        if (piece) { pieces.push(piece); index++; }
      }
    }
  }
  return pieces;
}

export function updateVehicleBreakup(pieces, dt) {
  const step = Math.max(0, Math.min(Number.isFinite(dt) ? dt : 0, 0.05));
  if (step <= 0) return;
  for (const piece of pieces || []) {
    const object = piece.object;
    if (!object) continue;
    piece.velocity.y -= 9.8 * step;
    object.position.addScaledVector(piece.velocity, step);
    object.rotation.x += piece.angularVelocity.x * step;
    object.rotation.y += piece.angularVelocity.y * step;
    object.rotation.z += piece.angularVelocity.z * step;
    if (object.position.y < piece.floorY) {
      object.position.y = piece.floorY;
      if (!piece.bounced) {
        piece.velocity.y = Math.max(0, -piece.velocity.y * 0.24);
        piece.velocity.x *= 0.62;
        piece.velocity.z *= 0.62;
        piece.angularVelocity.multiplyScalar(0.62);
        piece.bounced = true;
      } else {
        piece.velocity.y = 0;
        const damping = Math.exp(-2.8 * step);
        piece.velocity.x *= damping;
        piece.velocity.z *= damping;
        piece.angularVelocity.multiplyScalar(damping);
      }
    }
  }
}

export function disposeVehicleBreakup(pieces) {
  for (const piece of pieces || []) {
    piece.object?.parent?.remove(piece.object);
    piece.object = null;
  }
  if (Array.isArray(pieces)) pieces.length = 0;
}
