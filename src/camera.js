import * as THREE from '../vendor/three.module.js';
import { CONFIG } from './config.js';
import { roadX, roadY, getBumpJumpMountainPath, sampleRoadFrame } from './track.js';
import { getActiveRoadPatternPath } from './road/RoadPatternPath.js';

export class ChaseCamera {
  constructor(camera) {
    this.camera = camera;
    camera.position.set(0, 8, -15);
    this.normalPosition = camera.position.clone();
    this.normalTarget = new THREE.Vector3();
    this.desiredPosition = new THREE.Vector3();
    this.frameScratch = {};
    this.cameraFrameScratch = {};
    this.targetFrameScratch = {};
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

    if (getBumpJumpMountainPath()) {
      const forestMountainActive = true;
      const currentRoadY = roadY(distance);
      const aheadRoadY = roadY(distance + c.LOOK_AHEAD);
      const grade = (roadY(distance + 8) - roadY(distance - 8)) / 16;
      const targetLead = THREE.MathUtils.clamp(aheadRoadY - currentRoadY, -8, 8) * 0.35;
      const verticalDamping = 4 + Math.min(2, Math.abs(grade) * 10);
      const x = roadX(distance) + lateral * 0.24 - steer * c.SWAY * swayScale;
      const y = currentRoadY + c.HEIGHT + ratio * 0.5;
      this.normalPosition.x = THREE.MathUtils.damp(this.normalPosition.x, x, 3.5, dt);
      this.normalPosition.y = THREE.MathUtils.damp(this.normalPosition.y, y, verticalDamping, dt);
      this.normalPosition.z = distance - c.DISTANCE;
      this.normalTarget.set(
        roadX(distance) + lateral * 0.1,
        currentRoadY + 2 + targetLead,
        distance + c.LOOK_AHEAD
      );
      this.camera.up.set(0, 1, 0);
    } else {
      const frame = sampleRoadFrame(distance, this.frameScratch);
      const cameraStation = Math.max(0, distance - c.DISTANCE);
      const cameraFrame = sampleRoadFrame(cameraStation, this.cameraFrameScratch);
      const targetFrame = sampleRoadFrame(distance + c.LOOK_AHEAD, this.targetFrameScratch);
      const forestMountainActive = this.isForestMountainExperienceActive(distance);
      const targetLead = forestMountainActive
        ? THREE.MathUtils.clamp(targetFrame.y - frame.y, -8, 8) * 0.35
        : 0;
      const grade = forestMountainActive ? frame.grade : 0;
      const verticalDamping = 4 + Math.min(2, Math.abs(grade) * 10);
      const cameraLateral = lateral * 0.24 - steer * c.SWAY * swayScale;
      const cameraHeight = c.HEIGHT + ratio * 0.5;
      const behindRemainder = Math.max(0, c.DISTANCE - distance);
      this.desiredPosition.set(
        cameraFrame.x + cameraFrame.lateralX * cameraLateral + cameraFrame.upX * cameraHeight - cameraFrame.tangentX * behindRemainder,
        cameraFrame.y + cameraFrame.lateralY * cameraLateral + cameraFrame.upY * cameraHeight - cameraFrame.tangentY * behindRemainder,
        cameraFrame.z + cameraFrame.lateralZ * cameraLateral + cameraFrame.upZ * cameraHeight - cameraFrame.tangentZ * behindRemainder
      );
      this.normalPosition.x = THREE.MathUtils.damp(this.normalPosition.x, this.desiredPosition.x, 3.5, dt);
      this.normalPosition.y = THREE.MathUtils.damp(this.normalPosition.y, this.desiredPosition.y, verticalDamping, dt);
      this.normalPosition.z = THREE.MathUtils.damp(this.normalPosition.z, this.desiredPosition.z, 3.5, dt);
      this.normalTarget.set(
        targetFrame.x + targetFrame.lateralX * lateral * 0.1 + targetFrame.upX * (2 + targetLead),
        targetFrame.y + targetFrame.lateralY * lateral * 0.1 + targetFrame.upY * (2 + targetLead),
        targetFrame.z + targetFrame.lateralZ * lateral * 0.1 + targetFrame.upZ * (2 + targetLead)
      );
      this.camera.up.set(frame.upX, frame.upY, frame.upZ);
    }

    this.normalFov = THREE.MathUtils.damp(
      this.normalFov, c.FOV + ratio * c.MAX_FOV_PUSH, 3, dt
    );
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
