import * as THREE from '../../vendor/three.module.js';

const LOCAL_UP = new THREE.Vector3(0, 1, 0);
const LOCAL_FORWARD = new THREE.Vector3(0, 0, 1);

export function createRoadFrameTransformScratch() {
  return {
    lateral: new THREE.Vector3(),
    up: new THREE.Vector3(),
    tangent: new THREE.Vector3(),
    basis: new THREE.Matrix4(),
    orientation: new THREE.Quaternion(),
    yaw: new THREE.Quaternion(),
    roll: new THREE.Quaternion()
  };
}

/**
 * Place an Object3D on a sampled road frame.
 * Object local axes are X=lateral, Y=road-up, Z=forward.
 * localYaw and localRoll are applied in that road-local basis.
 */
export function setObjectOnRoadFrame(
  object,
  frame,
  lateralOffset = 0,
  verticalOffset = 0,
  localYaw = 0,
  localRoll = 0,
  scratch
) {
  if (!object?.position || !object?.quaternion || !frame || !scratch) {
    throw new TypeError('Road-frame transform requires an Object3D, sampled frame and reusable scratch.');
  }
  if (![lateralOffset, verticalOffset, localYaw, localRoll].every(Number.isFinite)) {
    throw new TypeError('Road-frame transform offsets and rotations must be finite.');
  }

  object.position.set(
    frame.x + frame.lateralX * lateralOffset + frame.upX * verticalOffset,
    frame.y + frame.lateralY * lateralOffset + frame.upY * verticalOffset,
    frame.z + frame.lateralZ * lateralOffset + frame.upZ * verticalOffset
  );

  scratch.lateral.set(frame.lateralX, frame.lateralY, frame.lateralZ);
  scratch.up.set(frame.upX, frame.upY, frame.upZ);
  scratch.tangent.set(frame.tangentX, frame.tangentY, frame.tangentZ);
  scratch.basis.makeBasis(scratch.lateral, scratch.up, scratch.tangent);
  scratch.orientation.setFromRotationMatrix(scratch.basis);
  if (localYaw !== 0) {
    scratch.yaw.setFromAxisAngle(LOCAL_UP, localYaw);
    scratch.orientation.multiply(scratch.yaw);
  }
  if (localRoll !== 0) {
    scratch.roll.setFromAxisAngle(LOCAL_FORWARD, localRoll);
    scratch.orientation.multiply(scratch.roll);
  }
  object.quaternion.copy(scratch.orientation);
  return object;
}
