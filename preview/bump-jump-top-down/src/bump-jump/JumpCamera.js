import * as THREE from '../../vendor/three.module.js';
import { CONFIG } from '../config.js';
import { roadX } from '../track.js';

const clamp = (value, min, max) => Math.max(min, Math.min(max, value));
const lerp = (a, b, t) => a + (b - a) * t;
const smoothstep = value => {
  const t = clamp(value, 0, 1);
  return t * t * (3 - 2 * t);
};
const easeOut = value => 1 - Math.pow(1 - clamp(value, 0, 1), 3);
const easeIn = value => Math.pow(clamp(value, 0, 1), 3);
const radians = degrees => degrees * Math.PI / 180;
const feet = value => value * 0.3048;

export class BumpJumpCamera {
  constructor(camera, config = CONFIG.BUMP_JUMP.JUMP_CAMERA) {
    this.camera = camera;
    this.config = config;
    this.scratchDirection = new THREE.Vector3();
    this.targetPosition = new THREE.Vector3();
    this.targetQuaternion = new THREE.Quaternion();
    this.peakPlayer = {
      position: new THREE.Vector3(),
      rotation: new THREE.Euler(),
      userData: null
    };
    this.recoveryDirection = new THREE.Vector3();
    this.normalDirection = new THREE.Vector3();
    this.scratchPoint = new THREE.Vector3();
    this.scratchShadow = new THREE.Vector3();
    this.scratchCorners = Array.from({ length: 8 }, () => new THREE.Vector3());
    this.reset();
  }

  reset() {
    this.active = false;
    this.recoveryElapsed = 0;
    this.recoveryStart = null;
    this.orbitDirection = 1;
    this.lastVisibilityDistance = null;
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
    if (this.camera.isOrthographicCamera) {
      const airborne = !!jumpState?.inAir;
      const heightRatio = Math.max(0, Math.min(1, jumpState?.heightRatio || 0));
      if (!player.userData.topDownBaseScale) {
        player.userData.topDownBaseScale = player.scale.clone();
      }
      // A small screen-space size cue keeps the jump legible without changing
      // world-space height, collision tests, or the ground-plane camera.
      player.scale.copy(player.userData.topDownBaseScale)
        .multiplyScalar(1 + heightRatio * 0.22);
      this.active = airborne;
      this.recoveryStart = null;
      this.recoveryElapsed = 0;
      if (airborne) {
        // Keep the camera within 10 ft of the car roof at jump apex. Blend
        // from the normal overhead height during ascent so the approach is smooth.
        const groundY = player.position.y - (jumpState.height || 0);
        const roofClearance = feet(10);
        const targetCameraY = player.position.y +
          CONFIG.BUMP_JUMP.COLLISIONS.PLAYER_HEIGHT + roofClearance;
        this.camera.position.y = lerp(
          groundY + 68,
          targetCameraY,
          smoothstep(heightRatio)
        );
      }
      this.camera.up.set(0, 0, 1);
      this.camera.lookAt(
        this.camera.position.x,
        player.position.y - (jumpState.height || 0),
        this.camera.position.z
      );
      this.camera.updateProjectionMatrix();
      return {
        phase: jumpState?.phase || 'none',
        recovering: false,
        blend: heightRatio,
        topDown: true
      };
    }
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

    // Use the established peak HOLD composition as the target. The view itself
    // stays familiar; only the transition into and out of it is blended.
    const peakHeight = CONFIG.BUMP_JUMP.JUMP.MAX_HEIGHT;
    this.peakPlayer.position.copy(player.position);
    this.peakPlayer.position.y = player.position.y -
      (jumpState.height || 0) + peakHeight;
    this.peakPlayer.rotation.copy(player.rotation);
    this.peakPlayer.userData = player.userData;
    const peakState = {
      phase: 'HOLD',
      phaseProgress: 1,
      height: peakHeight,
      phaseDurations: {
        RISE: CONFIG.BUMP_JUMP.JUMP.RISE_SECONDS,
        HOLD: 2
      }
    };
    const target = this.phasePose('HOLD', peakState, this.peakPlayer, normalPose);
    const safePose = this.fitVisibility(target, this.peakPlayer, enemies);
    this.applyPose(safePose, this.peakPlayer.position, this.peakPlayer.rotation.y);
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
    const direction = this.scratchDirection.set(0, 0, -1).applyQuaternion(this.camera.quaternion);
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

  phasePose(phase, jumpState, player, normalPose) {
    const c = this.config;
    const normalDirection = new THREE.Vector3(0, 0, -1).applyQuaternion(normalPose.quaternion);
    const normalPitch = Math.atan2(
      -normalDirection.y,
      Math.hypot(normalDirection.x, normalDirection.z)
    ) * 180 / Math.PI;
    const carYaw = player.rotation.y;
    const forward = new THREE.Vector3(Math.sin(carYaw), 0, Math.cos(carYaw));
    const normalDistance = Math.max(0, this.scratchPoint
      .copy(player.position).sub(normalPose.position).dot(forward));
    const groundY = player.position.y - (jumpState.height || 0);
    const normalHeight = normalPose.position.y - groundY;
    const apexHeight = CONFIG.BUMP_JUMP.JUMP.MAX_HEIGHT +
      1.65 + c.APEX_HEIGHT_ABOVE_ROOF;
    const fov = normalPose.fov;
    const riseDuration = Math.max(0, jumpState.phaseDurations?.RISE || 0);
    const holdDuration = Math.max(0, jumpState.phaseDurations?.HOLD || 0);
    let distance = normalDistance;
    let height = normalHeight;
    let pitch = normalPitch;
    let yawOffset = 0;
    let fovOffset = 0;

    if (phase === 'SQUASH') {
      const p = clamp(jumpState.phaseProgress || 0, 0, 1);
      // Reserve the first tenth of RISE as a continuation window if SQUASH
      // is too short to finish the launch whip on its own.
      const combined = p / 1.1;
      distance = lerp(normalDistance, c.LAUNCH_DISTANCE, easeOut(combined));
    } else if (phase === 'RISE') {
      const p = clamp(jumpState.phaseProgress || 0, 0, 1);
      const riseSeconds = p * riseDuration;
      const launchEndSeconds = riseDuration * 0.35;
      const closeWindow = Math.min(c.CLOSE_POSITION_MAX_HOLD_SECONDS, launchEndSeconds);
      if (riseSeconds <= closeWindow || launchEndSeconds <= closeWindow) {
        distance = c.LAUNCH_DISTANCE;
      } else {
        const retreat = clamp(
          (riseSeconds - closeWindow) /
          Math.max(1e-6, launchEndSeconds - closeWindow), 0, 1
        );
        distance = lerp(c.LAUNCH_DISTANCE, c.LAUNCH_DISTANCE + feet(2), smoothstep(retreat));
      }

      if (p <= 0.35) {
        pitch = normalPitch - c.LAUNCH_UP_TILT_DEGREES;
        fovOffset = c.RISE_FOV_INITIAL_OFFSET;
      } else if (p <= 0.60) {
        const t = (p - 0.35) / 0.25;
        pitch = lerp(normalPitch - c.LAUNCH_UP_TILT_DEGREES, normalPitch, t);
        fovOffset = lerp(c.RISE_FOV_INITIAL_OFFSET, c.RISE_FOV_SETTLED_OFFSET, t);
        distance = lerp(distance, c.LAUNCH_DISTANCE + feet(2), smoothstep(t));
      } else {
        const t = smoothstep((p - 0.60) / 0.40);
        distance = lerp(c.LAUNCH_DISTANCE + feet(2), c.APEX_DISTANCE, t);
        height = lerp(normalHeight, apexHeight, t);
        pitch = lerp(normalPitch, c.APEX_PITCH_DEGREES, t);
        fovOffset = lerp(c.RISE_FOV_SETTLED_OFFSET, c.HOLD_FOV_OFFSET, t);
      }
    } else if (phase === 'HOLD') {
      const p = clamp(jumpState.phaseProgress || 0, 0, 1);
      const orbitProgress = clamp(
        (p - c.ORBIT_START_PROGRESS) / Math.max(1e-6, 1 - c.ORBIT_START_PROGRESS),
        0, 1
      );
      const permittedAngle = Math.min(
        c.ORBIT_MAX_ANGLE_DEGREES,
        c.ORBIT_MAX_RATE_DEGREES * holdDuration * (1 - c.ORBIT_START_PROGRESS)
      );
      distance = c.APEX_DISTANCE - c.ORBIT_PUSH_IN * orbitProgress;
      height = apexHeight;
      pitch = c.APEX_PITCH_DEGREES;
      yawOffset = this.orbitDirection * radians(permittedAngle) * orbitProgress;
      fovOffset = c.HOLD_FOV_OFFSET;
    } else if (phase === 'TIP') {
      const p = clamp(jumpState.phaseProgress || 0, 0, 1);
      distance = lerp(c.APEX_DISTANCE - c.ORBIT_PUSH_IN, c.TIP_DISTANCE, p);
      height = apexHeight;
      pitch = lerp(c.APEX_PITCH_DEGREES, c.TIP_PITCH_DEGREES, p);
      yawOffset = this.orbitDirection * radians(Math.min(
        c.ORBIT_MAX_ANGLE_DEGREES,
        c.ORBIT_MAX_RATE_DEGREES * holdDuration * (1 - c.ORBIT_START_PROGRESS)
      ));
      fovOffset = lerp(c.HOLD_FOV_OFFSET, c.TIP_FOV_OFFSET, p);
    } else if (phase === 'FALL') {
      const p = clamp(jumpState.phaseProgress || 0, 0, 1);
      const orbitAngle = Math.min(
        c.ORBIT_MAX_ANGLE_DEGREES,
        c.ORBIT_MAX_RATE_DEGREES * holdDuration * (1 - c.ORBIT_START_PROGRESS)
      );
      const orbitAtStart = this.orbitDirection * radians(orbitAngle);
      if (p <= c.FALL_DIVE_START_PROGRESS) {
        yawOffset = orbitAtStart *
          (1 - smoothstep(p / Math.max(1e-6, c.FALL_DIVE_START_PROGRESS)));
        distance = c.TIP_DISTANCE;
        height = apexHeight;
        pitch = c.TIP_PITCH_DEGREES;
        fovOffset = c.TIP_FOV_OFFSET;
      } else {
        const t = (p - c.FALL_DIVE_START_PROGRESS) /
          Math.max(1e-6, 1 - c.FALL_DIVE_START_PROGRESS);
        const dive = easeIn(t);
        yawOffset = 0;
        distance = lerp(c.TIP_DISTANCE, c.LANDING_DISTANCE, dive);
        height = lerp(apexHeight, normalHeight, dive);
        pitch = lerp(c.TIP_PITCH_DEGREES, normalPitch, dive);
        const fovReturn = p <= c.FALL_FOV_RETURN_PROGRESS
          ? 0
          : smoothstep((p - c.FALL_FOV_RETURN_PROGRESS) /
            Math.max(1e-6, 1 - c.FALL_FOV_RETURN_PROGRESS));
        fovOffset = c.TIP_FOV_OFFSET * (1 - fovReturn);
      }
    } else if (phase === 'SETTLE') {
      distance = c.LANDING_DISTANCE;
      height = normalHeight;
      pitch = normalPitch;
      fovOffset = 0;
    }

    return {
      phase, distance, height, pitch, yawOffset, fov: fov + fovOffset,
      normalPitch, normalHeight, normalDistance, groundY
    };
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

  fitVisibility(target, player, enemies) {
    // The launch sequence is the sole exception: the close-up may temporarily
    // move the shadow and opponents out of view as the car blasts past the lens.
    if (target.phase === 'SQUASH' || target.phase === 'RISE') {
      return { ...target, visibilityAdjusted: false };
    }
    const candidates = [];
    const distanceValues = [
      target.distance,
      Math.max(target.distance, this.config.VISIBILITY_MIN_DISTANCE),
      Math.max(target.distance, feet(18)),
      Math.max(target.distance, feet(24)),
      Math.max(target.distance, feet(32)),
      Math.max(target.distance, feet(40)),
      Math.max(target.distance, feet(48)),
      Math.max(target.distance, this.config.MAX_VISIBILITY_DISTANCE)
    ];
    const heightValues = [
      target.height,
      target.height + 1.5,
      target.height + 3.0,
      target.height + 5.0
    ];
    const pitchValues = target.phase === 'SETTLE' ||
      (target.phase === 'FALL' &&
        (target.phaseProgress || 0) <= this.config.FALL_DIVE_START_PROGRESS)
      ? [
          target.pitch,
          Math.max(target.pitch, 36),
          Math.max(target.pitch, 42),
          Math.max(target.pitch, 50),
          Math.max(target.pitch, 58),
          Math.max(target.pitch, 64)
        ]
      : [target.pitch];

    for (const distance of [...new Set(distanceValues)]) {
      for (const height of [...new Set(heightValues)]) {
        for (const pitch of [...new Set(pitchValues)]) {
          const candidate = { ...target, distance, height, pitch };
          const landingPhase = target.phase === 'SETTLE' ||
            (target.phase === 'FALL' &&
              (target.phaseProgress || 0) > this.config.FALL_DIVE_START_PROGRESS);
          const score = Math.abs(distance - target.distance) * 2.5 +
            Math.abs(height - target.height) * (landingPhase ? 8 : 4) +
            Math.abs(pitch - target.pitch) * (landingPhase ? 2.0 : 0.035);
          candidates.push({ ...candidate, score });
        }
      }
    }

    // Candidates are ordered from the requested composition to progressively
    // safer alternatives. Stop as soon as a valid frame is found to keep the
    // per-frame projection cost bounded.
    candidates.sort((a, b) => a.score - b.score);
    for (const candidate of candidates) {
      if (!this.isVisible(candidate, player, enemies)) continue;
      return {
        ...candidate,
        visibilityAdjusted:
          Math.abs(candidate.distance - target.distance) > 1e-4 ||
          Math.abs(candidate.height - target.height) > 1e-4 ||
          Math.abs(candidate.pitch - target.pitch) > 1e-4
      };
    }

    return {
      ...target,
      distance: Math.max(target.distance, this.config.VISIBILITY_MIN_DISTANCE),
      // Never drop the camera below the requested jump view merely because
      // an unusually crowded scene has no fully safe candidate.
      height: target.height,
      pitch: target.pitch,
      visibilityAdjusted: true
    };
  }

  isVisible(pose, player, enemies) {
    this.applyPose(pose, player.position, player.rotation.y);
    this.camera.updateMatrixWorld(true);
    const margin = this.config.VISIBILITY_MARGIN;
    const shadow = player.userData.shadow;
    if (!shadow) return true;

    shadow.getWorldPosition(this.scratchShadow);
    const carBounds = this.projectPlayerBounds(player);
    if (carBounds.minX < -margin || carBounds.maxX > margin ||
        carBounds.minY < -margin || carBounds.maxY > margin) return false;

    // The shadow center sits directly below the car and is naturally occluded
    // by its body. Require several points around the visible shadow perimeter.
    const yaw = player.rotation.y;
    const forwardX = Math.sin(yaw), forwardZ = Math.cos(yaw);
    const rightX = Math.cos(yaw), rightZ = -Math.sin(yaw);
    const radiusX = Math.max(1.0, shadow.scale.x * 0.82);
    const radiusZ = Math.max(1.0, shadow.scale.y * 0.82);
    let visibleShadowEdges = 0;
    for (let i = 0; i < 8; i++) {
      const angle = i * Math.PI / 4;
      const dx = Math.cos(angle) * radiusX;
      const dz = Math.sin(angle) * radiusZ;
      this.scratchPoint.set(
        this.scratchShadow.x + rightX * dx + forwardX * dz,
        this.scratchShadow.y + 0.03,
        this.scratchShadow.z + rightZ * dx + forwardZ * dz
      );
      if (!this.isPointVisible(this.scratchPoint, margin)) continue;
      this.scratchPoint.project(this.camera);
      const overlapsCar = this.scratchPoint.x >= carBounds.minX &&
        this.scratchPoint.x <= carBounds.maxX &&
        this.scratchPoint.y >= carBounds.minY &&
        this.scratchPoint.y <= carBounds.maxY;
      if (!overlapsCar) visibleShadowEdges++;
    }
    if (visibleShadowEdges < 2) return false;

    for (const enemy of enemies || []) {
      if (!enemy.bumpJumpActive || enemy.bumpJumpDestroyed) continue;
      const deltaZ = enemy.z - player.position.z;
      if (deltaZ < -6 || deltaZ > 60) continue;
      const deltaLane = enemy.model.position.x - player.position.x;
      if (Math.abs(deltaLane) > CONFIG.ROAD.HALF_WIDTH + 1) continue;
      this.scratchPoint.set(
        enemy.model.position.x,
        enemy.model.position.y + Math.min(1.2, enemy.vehicleHeight * 0.45),
        enemy.model.position.z
      );
      if (!this.isPointVisible(this.scratchPoint, margin)) return false;
      this.scratchPoint.project(this.camera);
      if (this.scratchPoint.x >= carBounds.minX && this.scratchPoint.x <= carBounds.maxX &&
          this.scratchPoint.y >= carBounds.minY && this.scratchPoint.y <= carBounds.maxY) {
        return false;
      }
    }
    return true;
  }

  projectPlayerBounds(player) {
    const yaw = player.rotation.y;
    const forwardX = Math.sin(yaw), forwardZ = Math.cos(yaw);
    const rightX = Math.cos(yaw), rightZ = -Math.sin(yaw);
    let minX = Infinity, maxX = -Infinity, minY = Infinity, maxY = -Infinity;
    const position = player.position;
    const halfWidth = 1.08, halfLength = 2.1, height = 1.65;
    for (const dx of [-halfWidth, halfWidth]) {
      for (const dz of [-halfLength, halfLength]) {
        for (const dy of [0.08, height]) {
          const point = this.scratchPoint.set(
            position.x + rightX * dx + forwardX * dz,
            position.y + dy,
            position.z + rightZ * dx + forwardZ * dz
          ).project(this.camera);
          minX = Math.min(minX, point.x);
          maxX = Math.max(maxX, point.x);
          minY = Math.min(minY, point.y);
          maxY = Math.max(maxY, point.y);
        }
      }
    }
    return { minX, maxX, minY, maxY };
  }

  isPointVisible(point, margin = 0.96) {
    const projected = point.clone().project(this.camera);
    return projected.z >= -1 && projected.z <= 1 &&
      Math.abs(projected.x) <= margin &&
      Math.abs(projected.y) <= margin;
  }

  applyPose(pose, carPosition, carYaw) {
    const yaw = carYaw + (pose.yawOffset || 0);
    const forwardX = Math.sin(yaw);
    const forwardZ = Math.cos(yaw);
    this.camera.up.set(0, 1, 0);
    this.camera.position.set(
      carPosition.x - forwardX * pose.distance,
      pose.groundY + pose.height,
      carPosition.z - forwardZ * pose.distance
    );

    const launchView = pose.phase === 'SQUASH' || pose.phase === 'RISE';
    const heldFallView = pose.phase === 'FALL' &&
      (pose.phaseProgress || 0) <= this.config.FALL_DIVE_START_PROGRESS;
    const normalLandingView = pose.phase === 'SETTLE';
    const lateFallProgress = pose.phase === 'FALL'
      ? clamp(
          ((pose.phaseProgress || 0) - this.config.FALL_FOV_RETURN_PROGRESS) /
          Math.max(1e-6, 1 - this.config.FALL_FOV_RETURN_PROGRESS), 0, 1
        )
      : 0;
    const normalPitchBlend = smoothstep(lateFallProgress);

    if (!launchView && !heldFallView && !normalLandingView) {
      // The camera orbits around the car but always aims at it. The aim point
      // sits just below the visual center, placing the car 35% down from top.
      const frameNdcY = 1 - 2 * this.config.APEX_FRAME_POSITION;
      const frameAngle = Math.atan(
        frameNdcY * Math.tan(radians(this.camera.fov * 0.5))
      );
      const horizontalDistance = Math.hypot(
        carPosition.x - this.camera.position.x,
        carPosition.z - this.camera.position.z
      );
      const visualCenterY = carPosition.y + 0.75;
      const targetY = visualCenterY - Math.tan(frameAngle) * horizontalDistance;
      this.camera.lookAt(carPosition.x, targetY, carPosition.z);

      // In the final third of FALL, unwind the car-centered aiming toward the
      // normal chase pitch. This reaches the normal angle by the end of FALL.
      if (normalPitchBlend > 0) {
        const framePitch = this.getAppliedPitch();
        const pitch = radians(lerp(framePitch, pose.pitch, normalPitchBlend));
        const direction = this.scratchDirection.set(
          Math.sin(yaw) * Math.cos(pitch),
          -Math.sin(pitch),
          Math.cos(yaw) * Math.cos(pitch)
        );
        this.camera.lookAt(
          this.camera.position.x + direction.x * 100,
          this.camera.position.y + direction.y * 100,
          this.camera.position.z + direction.z * 100
        );
      }
    } else {
      // Launch: keep the original chase direction so the car shoots upward
      // through the frame. Early FALL: hold vertical aim while the car drops
      // away. SETTLE uses normal-view height and pitch.
      const pitch = radians(pose.pitch);
      const direction = this.scratchDirection.set(
        Math.sin(yaw) * Math.cos(pitch),
        -Math.sin(pitch),
        Math.cos(yaw) * Math.cos(pitch)
      );
      this.camera.lookAt(
        this.camera.position.x + direction.x * 100,
        this.camera.position.y + direction.y * 100,
        this.camera.position.z + direction.z * 100
      );
    }
    this.camera.fov = pose.fov;
    this.camera.updateProjectionMatrix();
  }
}
