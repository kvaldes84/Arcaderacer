import * as THREE from '../vendor/three.module.js';
import { CONFIG } from './config.js';
import { roadX, roadY } from './track.js';

export class ChaseCamera {
  constructor(camera) {
    this.camera = camera;
    camera.position.set(0, 8, -15);
    this.normalPosition = camera.position.clone();
    this.normalTarget = new THREE.Vector3();
    this.normalFov = camera.fov;
  }

  update(dt, distance, lateral, steer, speed, lockedInActive = false, capturePose = false) {
    const c = CONFIG.CAMERA;
    const ratio = speed / CONFIG.CAR.MAX_SPEED;
    const swayScale = lockedInActive ? 0.55 : 1;
    const x = roadX(distance) + lateral * 0.24 - steer * c.SWAY * swayScale;
    const y = roadY(distance) + c.HEIGHT + ratio * 0.5;

    // Maintain the ordinary chase-camera state independently from any temporary
    // Bump & Jump camera override. With no override, these produce the same view
    // and damping values as the original camera.
    this.normalPosition.x = THREE.MathUtils.damp(this.normalPosition.x, x, 3.5, dt);
    this.normalPosition.y = THREE.MathUtils.damp(this.normalPosition.y, y, 4, dt);
    this.normalPosition.z = distance - c.DISTANCE;
    this.normalFov = THREE.MathUtils.damp(
      this.normalFov, c.FOV + ratio * c.MAX_FOV_PUSH, 3, dt
    );
    this.normalTarget.set(
      roadX(distance) + lateral * 0.1,
      roadY(distance) + 2,
      distance + c.LOOK_AHEAD
    );

    this.camera.up.set(0, 1, 0);
    this.camera.position.copy(this.normalPosition);
    this.camera.fov = this.normalFov;
    this.camera.updateProjectionMatrix();
    this.camera.lookAt(this.normalTarget);

    if (!capturePose) return null;
    return {
      position: this.normalPosition.clone(),
      quaternion: this.camera.quaternion.clone(),
      fov: this.normalFov
    };
  }
}
