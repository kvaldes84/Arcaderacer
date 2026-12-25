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
    this.targetPosition = new THREE.Vector3();
    this.targetQuaternion = new THREE.Quaternion();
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

  update(dt, jumpState, player, enemies, normalPose, _reducedMotion = false) {
    const safeDt = Number.isFinite(dt) ? Math.max(0, dt) : 0;
    if (!jumpState?.inAir) {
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

    // Reuse the existing fully-qualified HOLD pose as the camera target. This
    // retains its established orbit, framing, FOV and visibility corrections;
    // only the transition into and out of that view is changed.
    const peakState = {
      phase: 'HOLD',
      phaseProgress: 1,
      height: jumpState.height || 0,
      phaseDurations: {
        RISE: CONFIG.BUMP_JUMP.JUMP.RISE_SECONDS,
        HOLD: 2
      }
    };
    const target = this.phasePose('HOLD', peakState, player, normalPose);
    const safePose = this.fitVisibility(target, player, enemies);
    this.applyPose(safePose, player.position, player.rotation.y);
    this.targetPosition.copy(this.camera.position);
    this.targetQuaternion.copy(this.camera.quaternion);
    const targetFov = this.camera.fov;

    const blend = smoothstep(jumpState.heightRatio || 0);
    this.camera.position.copy(normalPose.position).lerp(this.targetPosition, blend);
    this.camera.quaternion.copy(normalPose.quaternion)
      .slerp(this.targetQuaternion, blend);
    this.camera.fov = lerp(normalPose.fov, targetFov, blend);
    this.camera.updateProjectionMatrix();

    return {
      phase: jumpState.phase || 'jump',
      motionBlur: false,
      recovering: false,
      blend,
      visibilityAdjusted: safePose.visibilityAdjusted,
      distance: safePose.distance,
      pitch: this.getAppliedPitch(),
      height: safePose.height,
      normalPitch: safePose.normalPitch,
      normalHeight: safePose.normalHeight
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
    const duration = this.config.RECOVERY_SECONDS;
    const progress = clamp(this.recoveryElapsed / Math.max(1e-6, duration), 0, 1);
    const eased = easeOut(progress);
    this.camera.position.lerpVectors(
      this.recoveryStart.position, normalPose.position, eased
    );
    this.camera.quaternion.copy(this.recoveryStart.quaternion)
      .slerp(normalPose.quaternion, eased);
    this.camera.fov = lerp(this.recoveryStart.fov, normalPose.fov, eased);
    this.camera.updateProjectionMatrix();
    if (progress >= 1) {
      this.camera.position.copy(normalPose.position);
      this.camera.quaternion.copy(normalPose.quaternion);
      this.camera.fov = normalPose.fov;
      this.recoveryStart = null;
      this.recoveryElapsed = 0;
      this.lastVisibilityDistance = null;
      return { phase: 'none', recovering: false, complete: true };
    }
    return { phase: 'RECOVERY', recovering: true, progress };
  }


