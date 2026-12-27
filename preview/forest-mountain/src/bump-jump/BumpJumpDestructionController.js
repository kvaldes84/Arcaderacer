import * as THREE from '../../vendor/three.module.js';
import { disposeTrafficVehicleInstance } from '../vehicles.js';
import { getBumpJumpDestructionProfile } from './DestructionProfiles.js';
import { createVehicleBreakup, updateVehicleBreakup, disposeVehicleBreakup } from './VehicleBreakup.js';

const clamp = (value, min, max) => Math.max(min, Math.min(max, value));
const RING_GEOMETRY = new THREE.TorusGeometry(1, 0.075, 8, 28);
const FLASH_GEOMETRY = new THREE.SphereGeometry(1, 12, 8);
const SHARD_GEOMETRY = new THREE.OctahedronGeometry(0.16, 0);
const SPARK_GEOMETRY = new THREE.OctahedronGeometry(0.055, 0);
const SMOKE_GEOMETRY = new THREE.SphereGeometry(1, 8, 6);
const SHARD_COUNT = 7;
const CAMERA_FOCUS_SECONDS = 0.82;

/** Presentation-only ownership for vehicles already destroyed by gameplay. */
export class BumpJumpDestructionController {
  constructor(scene, { maxActiveWrecks = 8 } = {}) {
    this.scene = scene;
    this.maxActiveWrecks = Math.max(1, Math.floor(maxActiveWrecks));
    this.active = [];
    this.free = [];
    this.cameraFocusPosition = new THREE.Vector3();
    this.cameraFocusElapsed = 0;
    this.cameraFocusRemaining = 0;
  }

  createImpactBurst(position, vehicleType = '') {
    const impactScale = vehicleType === 'player' ? 1.48 : vehicleType === 'semi' ? 1.55 :
      vehicleType === 'box-truck' ? 1.28 :
      (vehicleType === 'suv' || vehicleType === 'pickup' || vehicleType === 'bronco2') ? 1.16 : 1;
    const group = new THREE.Group();
    group.position.copy(position);
    const ringMaterial = new THREE.MeshBasicMaterial({
      color: 0xff9b38, transparent: true, opacity: 0.95,
      depthWrite: false, blending: THREE.AdditiveBlending, toneMapped: false
    });
    const flashMaterial = new THREE.MeshBasicMaterial({
      color: 0xfff4cf, transparent: true, opacity: 0.9,
      depthWrite: false, blending: THREE.AdditiveBlending, toneMapped: false
    });
    const shardMaterial = new THREE.MeshBasicMaterial({
      color: 0xffd16b, transparent: true, opacity: 1,
      depthWrite: false, blending: THREE.AdditiveBlending, toneMapped: false
    });
    const ring = new THREE.Mesh(RING_GEOMETRY, ringMaterial);
    ring.rotation.x = Math.PI / 2;
    ring.scale.setScalar(0.16 * impactScale);
    const flash = new THREE.Mesh(FLASH_GEOMETRY, flashMaterial);
    flash.scale.setScalar(0.22 * impactScale);
    group.add(ring, flash);
    const shards = [];
    const shardCount = vehicleType === 'player' ? 12 : SHARD_COUNT;
    for (let i = 0; i < shardCount; i++) {
      const shard = new THREE.Mesh(SHARD_GEOMETRY, shardMaterial);
      const angle = (Math.PI * 2 * i) / shardCount;
      const speed = (2.6 + (i % 3) * 0.65) * impactScale;
      shard.position.set(Math.cos(angle) * 0.18 * impactScale, 0.25 * impactScale + (i % 2) * 0.12,
        Math.sin(angle) * 0.18 * impactScale);
      group.add(shard);
      shards.push({
        mesh: shard, vx: Math.cos(angle) * speed,
        vy: 2.4 + (i % 3) * 0.45, vz: Math.sin(angle) * speed
      });
    }
    const sparks = [];
    const smoke = [];
    let sparkMaterial = null;
    let smokeMaterial = null;
    if (vehicleType === 'player') {
      sparkMaterial = new THREE.MeshBasicMaterial({
        color: 0xffb13b, transparent: true, opacity: 1,
        depthWrite: false, blending: THREE.AdditiveBlending, toneMapped: false
      });
      smokeMaterial = new THREE.MeshBasicMaterial({
        color: 0x454b52, transparent: true, opacity: 0.34,
        depthWrite: false, toneMapped: false
      });
      for (let i = 0; i < 14; i++) {
        const angle = (Math.PI * 2 * i) / 14;
        const spark = new THREE.Mesh(SPARK_GEOMETRY, sparkMaterial);
        spark.position.set(Math.cos(angle) * 0.28, 0.34 + (i % 3) * 0.08,
          Math.sin(angle) * 0.28);
        group.add(spark);
        sparks.push({
          mesh: spark, vx: Math.cos(angle) * (3.2 + (i % 3) * 0.6),
          vy: 2.8 + (i % 4) * 0.55, vz: Math.sin(angle) * (3.2 + (i % 3) * 0.6)
        });
      }
      for (let i = 0; i < 3; i++) {
        const puff = new THREE.Mesh(SMOKE_GEOMETRY, smokeMaterial);
        puff.position.set((i - 1) * 0.18, 0.34 + i * 0.12, (i - 1) * 0.12);
        puff.scale.set(0.22 + i * 0.035, 0.18 + i * 0.025, 0.22 + i * 0.035);
        group.add(puff);
        smoke.push({ mesh: puff, rise: 0.72 + i * 0.12 });
      }
    }
    this.scene.add(group);
    return {
      group, ring, flash, shards, sparks, smoke,
      ringMaterial, flashMaterial, shardMaterial, sparkMaterial, smokeMaterial,
      elapsed: 0, impactScale
    };
  }

  capture(vehicle, cause = vehicle?.bumpJumpDestructionCause || 'unknown') {
    if (!vehicle || vehicle.bumpJumpDestructionCaptured) return false;
    vehicle.bumpJumpDestructionCaptured = true;
    // Semis receive this presentation only for the existing debris-hazard outcome.
    if (vehicle.vehicleType === 'semi' && cause !== 'debris-hazard') return false;
    const model = vehicle.model;
    if (!model || !model.userData) return false;
    if (this.active.length >= this.maxActiveWrecks) this.releaseAt(0);

    const profile = getBumpJumpDestructionProfile(vehicle.vehicleType);
    const side = Math.sign(vehicle.physics?.lateralVelocity ||
      vehicle.physics?.spin || vehicle.lane || 1);
    const stomp = cause === 'stomp';
    const burstPosition = model.position.clone();
    burstPosition.y += Math.max(0.45, (vehicle.vehicleHeight || 1.4) * 0.42);
    // Every supported class uses its modeled assemblies; gameplay still owns
    // the destruction decision and detached pieces remain presentation-only.
    const breakup = createVehicleBreakup(
      this.scene, model, vehicle.vehicleModelId || vehicle.vehicleType, side
    );
    const wreck = this.free.pop() || {};
    Object.assign(wreck, {
      vehicle, model, cause, elapsed: 0, duration: profile.duration, breakup,
      baseY: model.position.y, verticalVelocity: profile.lift,
      angularVelocityX: profile.pitchRate * (stomp ? -1 : 1),
      angularVelocityY: clamp((vehicle.physics?.spin || 0) * 0.35, -1.2, 1.2),
      angularVelocityZ: profile.rollRate * side, damping: profile.damping,
      impactBurst: this.createImpactBurst(burstPosition, vehicle.vehicleType)
    });

    vehicle.bumpJumpDestructionTransferred = true;
    model.visible = true;
    if (model.userData.shadow) model.userData.shadow.visible = false;
    if (model.userData.jumpTarget) model.userData.jumpTarget.visible = false;
    this.active.push(wreck);
    // Briefly glance toward the wreck so it cannot disappear behind the chase view.
    this.cameraFocusPosition.copy(burstPosition);
    this.cameraFocusElapsed = 0;
    this.cameraFocusRemaining = CAMERA_FOCUS_SECONDS;
    return true;
  }

  getCameraFocus() {
    if (this.cameraFocusRemaining <= 0) return null;
    return {
      position: this.cameraFocusPosition,
      weight: Math.min(
        clamp(this.cameraFocusElapsed / 0.14, 0, 1),
        clamp(this.cameraFocusRemaining / 0.24, 0, 1)
      )
    };
  }

  updateImpactBurst(burst, dt) {
    if (!burst) return;
    burst.elapsed += dt;
    const progress = clamp(burst.elapsed / 0.62, 0, 1);
    burst.ring.scale.setScalar((0.16 + progress * 3.1) * burst.impactScale);
    burst.ringMaterial.opacity = 0.95 * (1 - progress);
    burst.flash.scale.setScalar((0.22 + progress * 1.8) * burst.impactScale);
    burst.flashMaterial.opacity = 0.9 * (1 - progress);
    for (const shard of burst.shards) {
      shard.mesh.position.x += shard.vx * dt;
      shard.mesh.position.y += shard.vy * dt;
      shard.mesh.position.z += shard.vz * dt;
      shard.vy -= 8.5 * dt;
      shard.mesh.rotation.x += dt * 7;
      shard.mesh.rotation.y += dt * 9;
    }
    burst.shardMaterial.opacity = 1 - progress;
    if (burst.sparkMaterial) {
      for (const spark of burst.sparks) {
        spark.mesh.position.x += spark.vx * dt;
        spark.mesh.position.y += spark.vy * dt;
        spark.mesh.position.z += spark.vz * dt;
        spark.vy -= 5.2 * dt;
        spark.mesh.rotation.x += dt * 13;
        spark.mesh.rotation.y += dt * 17;
      }
      burst.sparkMaterial.opacity = 1 - progress;
    }
    if (burst.smokeMaterial) {
      for (const puff of burst.smoke) {
        puff.mesh.position.y += puff.rise * dt;
        puff.mesh.scale.multiplyScalar(1 + dt * 0.85);
      }
      burst.smokeMaterial.opacity = 0.34 * (1 - progress);
    }
  }

  releaseImpactBurst(burst) {
    if (!burst) return;
    this.scene.remove(burst.group);
    burst.ringMaterial.dispose();
    burst.flashMaterial.dispose();
    burst.shardMaterial.dispose();
    burst.sparkMaterial?.dispose();
    burst.smokeMaterial?.dispose();
  }

  update(dt) {
    const step = clamp(Number.isFinite(dt) ? dt : 0, 0, 0.05);
    if (step <= 0) return;
    if (this.cameraFocusRemaining > 0) {
      this.cameraFocusElapsed += step;
      this.cameraFocusRemaining = Math.max(0, this.cameraFocusRemaining - step);
    }
    for (let i = this.active.length - 1; i >= 0; i--) {
      const wreck = this.active[i];
      wreck.elapsed += step;
      wreck.verticalVelocity -= 9.8 * step;
      wreck.model.position.y += wreck.verticalVelocity * step;
      const floor = wreck.baseY + 0.035;
      if (wreck.model.position.y < floor) {
        wreck.model.position.y = floor;
        if (wreck.verticalVelocity < 0) wreck.verticalVelocity *= -0.2;
        if (Math.abs(wreck.verticalVelocity) < 0.35) wreck.verticalVelocity = 0;
      }
      const damping = Math.exp(-wreck.damping * step);
      wreck.angularVelocityX *= damping;
      wreck.angularVelocityY *= damping;
      wreck.angularVelocityZ *= damping;
      wreck.model.rotation.x += wreck.angularVelocityX * step;
      wreck.model.rotation.y += wreck.angularVelocityY * step;
      wreck.model.rotation.z += wreck.angularVelocityZ * step;
      this.updateImpactBurst(wreck.impactBurst, step);
      updateVehicleBreakup(wreck.breakup, step);
      if (wreck.elapsed >= wreck.duration) this.releaseAt(i);
    }
  }

  releaseAt(index) {
    const wreck = this.active[index];
    if (!wreck) return false;
    this.active.splice(index, 1);
    this.releaseImpactBurst(wreck.impactBurst);
    disposeVehicleBreakup(wreck.breakup);
    if (wreck.model) {
      wreck.model.visible = false;
      this.scene.remove(wreck.model);
      disposeTrafficVehicleInstance(wreck.model);
    }
    if (wreck.vehicle) wreck.vehicle.bumpJumpDestructionTransferred = false;
    wreck.vehicle = null;
    wreck.model = null;
    wreck.cause = null;
    wreck.impactBurst = null;
    this.free.push(wreck);
    return true;
  }

  reset() {
    for (let i = this.active.length - 1; i >= 0; i--) this.releaseAt(i);
    this.cameraFocusElapsed = 0;
    this.cameraFocusRemaining = 0;
  }

  get activeCount() {
    return this.active.length;
  }
}
