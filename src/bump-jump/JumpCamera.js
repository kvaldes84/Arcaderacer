import * as THREE from '../../vendor/three.module.js';
import { CONFIG } from '../config.js';
import { roadX } from '../track.js';

const clamp = (value, min, max) => Math.max(min, Math.min(max, value));
const smoothstep = value => {
  const t = clamp(value, 0, 1);
  return t * t * (3 - 2 * t);
};
const radians = degrees => degrees * Math.PI / 180;

export class BumpJumpCamera {
  constructor(camera, config = CONFIG.BUMP_JUMP.JUMP_CAMERA) {
    this.camera = camera;
    this.config = config;
    this.targetPosition = new THREE.Vector3();
    this.targetQuaternion = new THREE.Quaternion();
    this.scratchDirection = new THREE.Vector3();
    this.recoveryStart = null;
    this.recoveryElapsed = 0;
    this.orbitDirection = 1;
    this.active = false;
  }

  reset() {
    this.recoveryStart = null;
    this.recoveryElapsed = 0;
    this.orbitDirection = 1;
    this.active = false;
  }

  get recovering() {
    return !!this.recoveryStart;
  }

  interrupt() {
    if (!this.active && !this.recoveryStart) return;
    this.recoveryStart = {
      position: this.camera.position.clone(),
      quaternion: this.camera.quaternion.clone(),
      fov: this.camera.fov
    };
    this.recoveryElapsed = 0;
    this.active = false;
  }

  update(dt, jumpState, player, enemies, normalPose, reducedMotion = false) {
    const safeDt = Number.isFinite(dt) ? Math.max(0, dt) : 0;
    if (!jumpState?.inAir || reducedMotion) {
      if (this.active) {
        this.recoveryStart = {
          position: this.camera.position.clone(),
          quaternion: this.camera.quaternion.clone(),
          fov: this.camera.fov
        };
        this.recoveryElapsed = 0;
        this.active = false;
      }
      return this.updateRecovery(safeDt, normalPose);
    }

    if (!this.active) this.orbitDirection = this.chooseOrbitDirection(player, enemies);
    this.active = true;
    this.recoveryStart = null;
    this.recoveryElapsed = 0;

    const peakFov = normalPose.fov + this.config.HOLD_FOV_OFFSET;
    const yaw = player.rotation.y +
      this.orbitDirection * radians(this.config.ORBIT_MAX_ANGLE_DEGREES);
    const forwardX = Math.sin(yaw);
    const forwardZ = Math.cos(yaw);
    const distance = this.config.APEX_DISTANCE - this.config.ORBIT_PUSH_IN;
    const groundY = player.position.y - (jumpState.height || 0);
    const peakHeight = CONFIG.BUMP_JUMP.JUMP.MAX_HEIGHT + 1.65 +
      this.config.APEX_HEIGHT_ABOVE_ROOF;

    this.camera.up.set(0, 1, 0);
    this.camera.position.set(
      player.position.x - forwardX * distance,
      groundY + peakHeight,
      player.position.z - forwardZ * distance
    );

    const frameNdcY = 1 - 2 * this.config.APEX_FRAME_POSITION;
    const frameAngle = Math.atan(
      frameNdcY * Math.tan(radians(peakFov * 0.5))
    );
    const visualCenterY = player.position.y + 0.75;
    const targetY = visualCenterY - Math.tan(frameAngle) * distance;
    this.camera.lookAt(player.position.x, targetY, player.position.z);
    this.targetPosition.copy(this.camera.position);
    this.targetQuaternion.copy(this.camera.quaternion);

    // Blend the ordinary chase pose continuously toward the established peak
    // view, then back to the ordinary view as the car descends.
    const blend = smoothstep(jumpState.heightRatio || 0);
    this.camera.position.copy(normalPose.position).lerp(this.targetPosition, blend);
    this.camera.quaternion.copy(normalPose.quaternion)
      .slerp(this.targetQuaternion, blend);
    this.camera.fov = normalPose.fov +
      (peakFov - normalPose.fov) * blend;
    this.camera.updateProjectionMatrix();

    return {
      phase: jumpState.phase,
      motionBlur: false,
      recovering: false,
      blend,
      distance,
      pitch: this.getAppliedPitch()
    };
  }

  getAppliedPitch() {
    const direction = this.scratchDirection.set(0, 0, -1)
      .applyQuaternion(this.camera.quaternion);
    return Math.atan2(
      -direction.y,
      Math.hypot(direction.x, direction.z)
    ) * 180 / Math.PI;
  }

  updateRecovery(dt, normalPose) {
    if (!this.recoveryStart) return { phase: 'none', recovering: false };
    this.recoveryElapsed += dt;
    const progress = clamp(
      this.recoveryElapsed / Math.max(1e-6, this.config.RECOVERY_SECONDS), 0, 1
    );
    const eased = smoothstep(progress);
    this.camera.position.lerpVectors(
      this.recoveryStart.position, normalPose.position, eased
    );
    this.camera.quaternion.copy(this.recoveryStart.quaternion)
      .slerp(normalPose.quaternion, eased);
    this.camera.fov = this.recoveryStart.fov +
      (normalPose.fov - this.recoveryStart.fov) * eased;
    this.camera.updateProjectionMatrix();

    if (progress >= 1) {
      this.camera.position.copy(normalPose.position);
      this.camera.quaternion.copy(normalPose.quaternion);
      this.camera.fov = normalPose.fov;
      this.recoveryStart = null;
      this.recoveryElapsed = 0;
      return { phase: 'none', recovering: false, complete: true };
    }
    return { phase: 'RECOVERY', recovering: true, progress };
  }

  chooseOrbitDirection(player, enemies) {
    const nearby = (enemies || []).filter(enemy =>
      enemy.bumpJumpActive !== false &&
      Math.abs(enemy.z - player.position.z) < 90 &&
      Math.abs(enemy.model.position.x - player.position.x) < CONFIG.ROAD.HALF_WIDTH + 1
    );
    let leftCrowding = 0;
    let rightCrowding = 0;
    for (const enemy of nearby) {
      const side = enemy.model.position.x - player.position.x;
      const rangeWeight = 1 - Math.min(1, Math.abs(enemy.z - player.position.z) / 90);
      if (side < 0) leftCrowding += rangeWeight;
      else rightCrowding += rangeWeight;
    }
    const leftRoadSpace = CONFIG.ROAD.HALF_WIDTH + player.position.x -
      roadX(player.position.z);
    const rightRoadSpace = CONFIG.ROAD.HALF_WIDTH -
      (player.position.x - roadX(player.position.z));
    const leftScore = leftRoadSpace - leftCrowding * 3;
    const rightScore = rightRoadSpace - rightCrowding * 3;
    return leftScore >= rightScore ? 1 : -1;
  }
}
