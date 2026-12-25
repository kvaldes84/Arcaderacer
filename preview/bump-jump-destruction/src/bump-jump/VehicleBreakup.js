import * as THREE from '../../vendor/three.module.js';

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
  ])
});

function worldPosition(object) {
  object.updateWorldMatrix(true, false);
  return object.getWorldPosition(new THREE.Vector3());
}

function makePiece(scene, object, origin, side, index, name) {
  const center = worldPosition(object);
  const bounds = new THREE.Box3().setFromObject(object);
  const bottomOffset = Math.max(0, center.y - bounds.min.y);
  const radial = center.clone().sub(origin);
  if (radial.lengthSq() < 1e-5) radial.set(side, 0.2, index % 2 ? 1 : -1);
  radial.normalize();
  return {
    object,
    name,
    velocity: new THREE.Vector3(
      radial.x * 2.1 + side * 0.65,
      2.7 + (index % 3) * 0.28,
      radial.z * 1.8 + (index % 2 ? 0.85 : -0.85)
    ),
    angularVelocity: new THREE.Vector3(
      2.4 + (index % 3) * 0.7,
      3.1 + (index % 2) * 1.1,
      (side * (2.8 + (index % 4) * 0.55))
    ),
    floorY: bottomOffset + 0.035,
    bounced: false
  };
}

function detachAssembly(scene, objects, origin, side, index, name) {
  const liveObjects = objects.filter(object => object?.parent);
  if (!liveObjects.length) return null;
  const center = new THREE.Vector3();
  for (const object of liveObjects) center.add(worldPosition(object));
  center.multiplyScalar(1 / liveObjects.length);

  const assembly = new THREE.Group();
  assembly.name = 'bump-jump-debris-' + name;
  assembly.position.copy(scene.worldToLocal(center.clone()));
  scene.add(assembly);
  scene.updateMatrixWorld(true);
  for (const object of liveObjects) assembly.attach(object);
  assembly.updateWorldMatrix(true, true);
  return makePiece(scene, assembly, origin, side, index, name);
}

/** Detach only existing, separately modeled assemblies and real wheel pivots. */
export function createVehicleBreakup(scene, model, modelId, side = 1) {
  if (!scene || !model || !model.userData || model.userData.bumpJumpBreakupApplied) return [];
  model.userData.bumpJumpBreakupApplied = true;
  model.updateWorldMatrix(true, true);
  scene.updateMatrixWorld(true);
  const origin = worldPosition(model);
  const direction = Math.sign(side) || 1;
  const pieces = [];
  let index = 0;

  // Two wheels on the impact-facing side leave the opposite pair attached.
  const wheels = Array.isArray(model.userData.wheels) ? model.userData.wheels : [];
  const impactSideWheels = wheels.filter(wheel => Math.sign(wheel.position.x) === direction);
  const selectedWheels = impactSideWheels.length >= 2
    ? impactSideWheels.slice(0, 2)
    : wheels.slice(0, 2);
  for (const wheel of selectedWheels) {
    if (!wheel?.parent) continue;
    scene.attach(wheel);
    pieces.push(makePiece(scene, wheel, origin, direction, index++, 'wheel'));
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
          const piece = detachAssembly(scene, sideParts, origin, sign, index, rule.id + (sign < 0 ? '-left' : '-right'));
          if (piece) { pieces.push(piece); index++; }
        }
      } else {
        const piece = detachAssembly(scene, matching, origin, direction, index, rule.id);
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
