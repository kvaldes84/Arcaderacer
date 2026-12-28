import * as THREE from '../vendor/three.module.js';
import { CONFIG } from './config.js';
import { roadX, roadY, getBumpJumpMountainPath, isBumpJumpRoadFrameActive, sampleRoadFrame } from './track.js';
import { getActiveRoadPatternPath } from './road/RoadPatternPath.js';

export class ChaseCamera {
  constructor(camera) {
    this.camera = camera;
    camera.position.set(0, 8, -15);
    this.normalPosition = camera.position.clone();
    this.normalTarget = new THREE.Vector3();
    this.desiredPosition = new THREE.Vector3();
    this.frameScratch = {};
    this.cameraPoseScratch = {};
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

    if (isBumpJumpRoadFrameActive()) {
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
      const targetFrame = sampleRoadFrame(distance + c.LOOK_AHEAD, this.targetFrameScratch);
      const forestMountainActive = this.isForestMountainExperienceActive(distance);
      const targetLead = forestMountainActive
        ? THREE.MathUtils.clamp(targetFrame.y - frame.y, -8, 8) * 0.35
        : 0;
      const grade = forestMountainActive ? frame.grade : 0;
      const verticalDamping = 4 + Math.min(2, Math.abs(grade) * 10);
      const cameraLateral = lateral * 0.24 - steer * c.SWAY * swayScale;
      const cameraHeight = c.HEIGHT + ratio * 0.5;
      const horizontalTangentLength = Math.hypot(frame.tangentX, frame.tangentZ);
      const horizontalTangentX = horizontalTangentLength > 1e-9
        ? frame.tangentX / horizontalTangentLength : 0;
      const horizontalTangentZ = horizontalTangentLength > 1e-9
        ? frame.tangentZ / horizontalTangentLength : 1;
      // Preserve the original chase-camera framing: height and follow distance
      // are anchored to the player's current road elevation, not a second road
      // sample behind the car. Only the horizontal backward vector follows
      // route heading, so hills cannot silently lift/drop the camera relative
      // to the vehicle and make the game appear zoomed out.
      this.desiredPosition.set(
        frame.x + frame.lateralX * cameraLateral - horizontalTangentX * c.DISTANCE,
        frame.y + cameraHeight + frame.lateralY * cameraLateral,
        frame.z + frame.lateralZ * cameraLateral - horizontalTangentZ * c.DISTANCE
      );
      this.normalPosition.x = THREE.MathUtils.damp(this.normalPosition.x, this.desiredPosition.x, 3.5, dt);
      this.normalPosition.y = THREE.MathUtils.damp(this.normalPosition.y, this.desiredPosition.y, verticalDamping, dt);
      this.normalPosition.z = THREE.MathUtils.damp(this.normalPosition.z, this.desiredPosition.z, 3.5, dt);
      this.normalTarget.set(
        targetFrame.x + targetFrame.lateralX * lateral * 0.1,
        frame.y + 2 + targetLead + targetFrame.lateralY * lateral * 0.1,
        targetFrame.z + targetFrame.lateralZ * lateral * 0.1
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
