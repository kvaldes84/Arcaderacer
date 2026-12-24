import * as THREE from '../../vendor/three.module.js';
import { CONFIG } from '../config.js';

// Measure the physical body assembly, including mirrors, bumpers, and body-mounted
// equipment. Wheels are excluded to match the default car's established body envelope.
// Shadows and the Bump & Jump ground reticle are presentation effects, not geometry.
export function attachVehicleGeometryBounds(root) {
  const body = root.userData?.body;
  const wheels = root.userData?.wheels;
  if (!body || !Array.isArray(wheels) || wheels.length !== 4) {
    throw new Error('Vehicle geometry bounds require a body group and four wheel pivots.');
  }

  root.updateMatrixWorld(true);
  const bounds = new THREE.Box3().makeEmpty();
  bounds.expandByObject(body, true);
  if (bounds.isEmpty()) throw new Error('Vehicle geometry bounds could not be measured.');

  const size = new THREE.Vector3();
  bounds.getSize(size);
  const roadSurfaceY = CONFIG.ROAD.SURFACE_HALF_THICKNESS - CONFIG.CAR.ROOT_GROUND_OFFSET;
  const geometryBounds = Object.freeze({
    min: Object.freeze(bounds.min.toArray()),
    max: Object.freeze(bounds.max.toArray()),
    width: size.x,
    height: size.y,
    heightAboveRoad: Math.max(0, bounds.max.y - roadSurfaceY),
    length: size.z,
    halfWidth: size.x / 2,
    halfLength: size.z / 2
  });
  root.userData.geometryBounds = geometryBounds;
  // Non-default models use their measured physical envelope in every mode.
  root.userData.vehicleBounds = Object.freeze({
    ...geometryBounds,
    barrierHalfWidth: geometryBounds.halfWidth,
    bumpHalfWidth: geometryBounds.halfWidth,
    bumpHalfLength: geometryBounds.halfLength,
    bumpHeight: geometryBounds.heightAboveRoad
  });
  return root;
}

// Preserve the default car's established gameplay envelope exactly. This is
// the compatibility baseline against which the other selectable models are fit.
export function applyDefaultVehicleBounds(root, config) {
  const geometryBounds = root.userData?.geometryBounds;
  if (!geometryBounds) throw new Error('Default vehicle geometry bounds have not been measured.');
  root.userData.vehicleBounds = Object.freeze({
    ...geometryBounds,
    halfWidth: config.TIME.CAR_WIDTH / 2,
    halfLength: config.TRAFFIC.COLLISION_DISTANCE / 2,
    barrierHalfWidth: config.CAR.BODY_HALF_WIDTH,
    bumpHalfWidth: config.CAR.BODY_HALF_WIDTH,
    bumpHalfLength: config.TRAFFIC.COLLISION_DISTANCE / 2,
    bumpHeight: config.BUMP_JUMP.COLLISIONS.PLAYER_HEIGHT
  });
  return root;
}
