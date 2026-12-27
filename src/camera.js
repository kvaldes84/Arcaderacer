import * as THREE from '../vendor/three.module.js';
import { CONFIG } from './config.js';
import { roadX, roadY, getBumpJumpMountainPath } from './track.js';
import { getActiveRoadPatternPath } from './road/RoadPatternPath.js';

export class ChaseCamera {
  constructor(camera) {
    this.camera = camera;
    camera.position.set(0, 8, -15);
    this.normalPosition = camera.position.clone();
    this.normalTarget = new THREE.Vector3();
    this.normalFov = camera.fov;
  }

  isForestMountainExperienceActive(distance) {
    if (getBumpJumpMountainPath()) return true;
    const path = getActiveRoadPatternPath();
    if (!path || path.experienceProfiles?.forest !== 'forest-mountain-pass-v1') return false;
    const environmentIndex = path.environmentAt
      ? path.getEnvironmentAt(distance)
      : path.fixedEnvironmentIndex;
    return environmentIndex === 2;
  }

  update(dt, distance, lateral, steer, speed, lockedInActive = false, capturePose = false) {
    const c = CONFIG.CAMERA;
    const ratio = speed / CONFIG.CAR.MAX_SPEED;
    const swayScale = lockedInActive ? 0.55 : 1;
    const forestMountainActive = this.isForestMountainExperienceActive(distance);
    const currentRoadY = roadY(distance);
    const aheadRoadY = forestMountainActive
      ? roadY(distance + c.LOOK_AHEAD)
      : currentRoadY;
    const grade = forestMountainActive
      ? (roadY(distance + 8) - roadY(distance - 8)) / 16
      : 0;
    const targetLead = forestMountainActive
      ? THREE.MathUtils.clamp(aheadRoadY - currentRoadY, -8, 8) * 0.35
      : 0;
    const verticalDamping = forestMountainActive
      ? 4 + Math.min(2, Math.abs(grade) * 10)
      : 4;
    const x = roadX(distance) + lateral * 0.24 - steer * c.SWAY * swayScale;
    const y = currentRoadY + c.HEIGHT + ratio * 0.5;

    // Only the Forest mountain-pass profile receives elevation-aware camera
    // anticipation. Other environments and Bump & Jump retain legacy behavior.
    this.normalPosition.x = THREE.MathUtils.damp(this.normalPosition.x, x, 3.5, dt);
    this.normalPosition.y = THREE.MathUtils.damp(this.normalPosition.y, y, verticalDamping, dt);
    this.normalPosition.z = distance - c.DISTANCE;
    this.normalFov = THREE.MathUtils.damp(
      this.normalFov, c.FOV + ratio * c.MAX_FOV_PUSH, 3, dt
    );
    this.normalTarget.set(
      roadX(distance) + lateral * 0.1,
      currentRoadY + 2 + targetLead,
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
