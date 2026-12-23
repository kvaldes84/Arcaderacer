import * as THREE from '../vendor/three.module.js';
import { CONFIG } from './config.js';
import { roadX, roadY } from './track.js';

export class ChaseCamera {
  constructor(camera) {
    this.camera = camera;
    camera.position.set(0, 8, -15);
  }

  update(dt, distance, lateral, steer, speed, lockedInActive = false, jumpPose = null) {
    const c = CONFIG.CAMERA;
    const ratio = speed / CONFIG.CAR.MAX_SPEED;
    const swayScale = lockedInActive ? 0.55 : 1;
    const x = roadX(distance) + lateral * 0.24 - steer * c.SWAY * swayScale;
    const y = roadY(distance) + c.HEIGHT + ratio * 0.5;
    const followHeight = Math.max(0, jumpPose?.heightFollow || 0);
    const pullback = Math.max(0, jumpPose?.pullback || 0);
    const fovBoost = Math.max(0, jumpPose?.fovBoost || 0);
    const shakeX = jumpPose?.shakeX || 0;
    const shakeY = jumpPose?.shakeY || 0;

    this.camera.position.x = THREE.MathUtils.damp(this.camera.position.x, x, 3.5, dt) + shakeX;
    this.camera.position.y = THREE.MathUtils.damp(
      this.camera.position.y, y + followHeight, 4, dt
    ) + shakeY;
    this.camera.position.z = distance - c.DISTANCE - pullback;
    this.camera.fov = THREE.MathUtils.damp(
      this.camera.fov,
      c.FOV + ratio * c.MAX_FOV_PUSH + fovBoost,
      3,
      dt
    );
    this.camera.updateProjectionMatrix();
    this.camera.lookAt(
      roadX(distance) + lateral * 0.1,
      roadY(distance) + 2 + followHeight * 0.30,
      distance + c.LOOK_AHEAD
    );
  }
}
