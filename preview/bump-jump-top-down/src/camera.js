import * as THREE from '../vendor/three.module.js';
import { CONFIG } from './config.js';
import { roadX, roadY, getBumpJumpMountainPath, isBumpJumpRoadFrameActive, sampleRoadFrame } from './track.js';
import { getActiveRoadPatternPath } from './road/RoadPatternPath.js';
import { computeChaseCameraFraming } from './world/ChaseCameraFraming.js';

const FOREST_MOUNTAIN_EXPERIENCE_PROFILES = new Set([
  'forest-mountain-pass-v1', 'forest-uphill', 'forest-downhill'
]);

export class ChaseCamera {
  constructor(camera) {
    this.camera = camera;
    camera.position.set(0, 8, -15);
    this.normalPosition = camera.position.clone();
    this.normalTarget = new THREE.Vector3();
    this.desiredPosition = new THREE.Vector3();
    this.frameScratch = {};
    this.targetFrameScratch = {};
    this.cameraPoseScratch = {};
    this.normalFov = camera.fov;
    this.routeSession = null;
  }

  setRouteSession(session = null) {
    if (session !== null && (typeof session.sampleFrame !== 'function' ||
        typeof session.getEnvironmentAt !== 'function')) {
      throw new TypeError('ChaseCamera route session must expose frame and environment sampling.');
    }
    this.routeSession = session;
    return this;
  }

  isForestMountainExperienceActive(distance) {
    if (getBumpJumpMountainPath()) return true;
    const path = this.routeSession || getActiveRoadPatternPath();
    if (!path) return false;
    const environment = path.environmentAt
      ? path.getEnvironmentAt(distance)
      : path.fixedEnvironmentIndex;
    if (environment !== 2 && environment !== 'forest') return false;

    if (typeof path.getExperienceProfileAtSegment === 'function') {
      const firstSegment = path.config?.environmentSchedule?.[0];
      const segmentSpan = firstSegment
        ? firstSegment.endStation - firstSegment.startStation : Infinity;
      const segmentIndex = Number.isFinite(segmentSpan) && segmentSpan > 0
        ? Math.floor(Math.max(0, distance) / segmentSpan) : null;
      const profileId = path.getExperienceProfileAtSegment(environment, segmentIndex);
      return FOREST_MOUNTAIN_EXPERIENCE_PROFILES.has(profileId);
    }
    return path.experienceProfiles?.forest === 'forest-mountain-pass-v1';
  }

  update(dt, distance, lateral, steer, speed, lockedInActive = false, capturePose = false) {
    const c = CONFIG.CAMERA;
    const ratio = speed / CONFIG.CAR.MAX_SPEED;
    const swayScale = lockedInActive ? 0.55 : 1;

    if (isBumpJumpRoadFrameActive()) {
      const currentRoadY = roadY(distance);
      // Isolated preview composition: a true orthographic overhead camera.
      // Positive world Z is screen-up, so the player sits below centre and
      // approaching hazards remain readable ahead.
      const x = roadX(distance) + lateral * 0.24 - steer * c.SWAY * swayScale;
      const z = distance + 24;
      this.normalPosition.set(x, currentRoadY + 68, z);
      this.normalTarget.set(x, currentRoadY, z);
      this.camera.up.set(0, 0, 1);
    } else {
      const frame = this.routeSession
        ? this.routeSession.sampleFrame(distance, this.frameScratch)
        : sampleRoadFrame(distance, this.frameScratch);
      const targetFrame = this.routeSession
        ? this.routeSession.sampleFrame(distance + c.LOOK_AHEAD, this.targetFrameScratch)
        : sampleRoadFrame(distance + c.LOOK_AHEAD, this.targetFrameScratch);
      const forestMountainActive = this.isForestMountainExperienceActive(distance);
      const targetLead = forestMountainActive
        ? THREE.MathUtils.clamp(targetFrame.y - frame.y, -8, 8) * 0.35
        : 0;
      const grade = forestMountainActive ? frame.grade : 0;
      const verticalDamping = 4 + Math.min(2, Math.abs(grade) * 10);
      const cameraLateral = lateral * 0.24 - steer * c.SWAY * swayScale;
      const cameraHeight = c.HEIGHT + ratio * 0.5;
      // Keep the original chase-camera distance/height relative to the
      // player while allowing the horizontal backward vector to follow bends.
      const cameraPose = computeChaseCameraFraming(frame, targetFrame, {
        cameraLateral,
        cameraHeight,
        cameraDistance: c.DISTANCE,
        targetLateral: lateral * 0.1,
        targetHeight: 2 + targetLead
      }, this.cameraPoseScratch);
      this.desiredPosition.set(cameraPose.positionX, cameraPose.positionY, cameraPose.positionZ);
      this.normalPosition.x = THREE.MathUtils.damp(this.normalPosition.x, this.desiredPosition.x, 3.5, dt);
      this.normalPosition.y = THREE.MathUtils.damp(this.normalPosition.y, this.desiredPosition.y, verticalDamping, dt);
      // Preserve the original instant longitudinal follow; smoothing Z makes
      // the camera trail farther behind at speed and reads as an unwanted zoom-out.
      this.normalPosition.z = this.desiredPosition.z;
      this.normalTarget.set(cameraPose.targetX, cameraPose.targetY, cameraPose.targetZ);
      this.camera.up.set(frame.upX, frame.upY, frame.upZ);
    }

    if (this.camera.isOrthographicCamera) {
      this.camera.position.copy(this.normalPosition);
      this.camera.up.set(0, 0, 1);
      this.camera.lookAt(this.normalTarget);
      this.camera.updateProjectionMatrix();
      if (!capturePose) return null;
      return {
        position: this.normalPosition.clone(),
        quaternion: this.camera.quaternion.clone(),
        fov: 50
      };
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
