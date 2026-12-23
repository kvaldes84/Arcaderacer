import * as THREE from '../../vendor/three.module.js';
import { CONFIG } from '../config.js';
import { roadX, roadY } from '../track.js';
import { getBumpJumpDifficulty } from './DifficultyCurve.js';

const DEBRIS = CONFIG.BUMP_JUMP.DEBRIS;

export class SemiDebrisField {
  constructor(scene) {
    this.scene = scene;
    this.hazards = [];
    this.warnings = [];
    this.semiDropState = new WeakMap();
    this.nextId = 1;
  }

  createWarning() {
    const group = new THREE.Group();
    group.userData.isDebrisWarning = true;
    const ring = new THREE.Mesh(
      new THREE.TorusGeometry(2.15, 0.12, 8, 32),
      new THREE.MeshBasicMaterial({ color: 0xffdf42, transparent: true, opacity: 0.95 })
    );
    ring.rotation.x = Math.PI / 2;
    const beacon = new THREE.Mesh(
      new THREE.CylinderGeometry(0.10, 0.10, 1.0, 8),
      new THREE.MeshBasicMaterial({ color: 0xff6a32, transparent: true, opacity: 0.85 })
    );
    beacon.position.y = 0.55;
    const arrow = new THREE.Mesh(
      new THREE.ConeGeometry(0.34, 0.72, 4),
      new THREE.MeshBasicMaterial({ color: 0xfff2a0 })
    );
    arrow.position.y = 1.35;
    group.add(ring, beacon, arrow);
    this.scene.add(group);
    return group;
  }

  createDebrisModel() {
    const group = new THREE.Group();
    const rubber = new THREE.MeshStandardMaterial({
      color: 0x20252c, roughness: 0.92, metalness: 0.02
    });
    const wood = new THREE.MeshStandardMaterial({
      color: 0x8b6036, roughness: 0.9
    });
    const metal = new THREE.MeshStandardMaterial({
      color: 0x737b82, roughness: 0.72, metalness: 0.35
    });
    const tireGeometry = new THREE.TorusGeometry(0.48, 0.17, 8, 16);
    const tireA = new THREE.Mesh(tireGeometry, rubber);
    tireA.rotation.x = Math.PI / 2;
    tireA.position.set(-0.58, 0.20, 0.05);
    const tireB = tireA.clone();
    tireB.position.set(0.58, 0.20, -0.12);
    const crate = new THREE.Mesh(new THREE.BoxGeometry(1.05, 0.52, 0.92), wood);
    crate.position.set(0.02, 0.28, 0.15);
    const strap = new THREE.Mesh(new THREE.BoxGeometry(1.10, 0.055, 0.96), metal);
    strap.position.set(0.02, 0.52, 0.15);
    group.add(tireA, tireB, crate, strap);
    group.userData.rootGroundOffset = 0;
    this.scene.add(group);
    return group;
  }

  scheduleDrop(semi, playerDistance, dropState) {
    const targetZ = playerDistance + DEBRIS.TARGET_AHEAD;
    const warning = {
      id: 'bump-debris-warning-' + this.nextId++,
      semiId: semi.id,
      z: targetZ,
      lane: semi.lane,
      remaining: DEBRIS.WARNING_SECONDS,
      model: this.createWarning()
    };
    this.warnings.push(warning);
    dropState.dropCount++;
    dropState.nextDropDistance = playerDistance + DEBRIS.TARGET_AHEAD +
      Math.max(150, dropState.repeatDistance);
  }

  createHazard(warning) {
    const model = this.createDebrisModel();
    const hazard = {
      id: 'bump-debris-' + this.nextId++,
      sourceSemiId: warning.semiId,
      z: warning.z,
      prevZ: warning.z,
      lane: warning.lane,
      prevLane: warning.lane,
      halfLength: DEBRIS.HALF_LENGTH,
      halfWidth: DEBRIS.HALF_WIDTH,
      height: DEBRIS.HEIGHT,
      bumpJumpActive: true,
      bumpJumpDestroyed: false,
      bumpJumpCleared: false,
      model
    };
    this.hazards.push(hazard);
  }

  removeModel(model) {
    model.traverse?.(child => {
      child.geometry?.dispose?.();
      if (Array.isArray(child.material)) {
        for (const material of child.material) material.dispose?.();
      } else {
        child.material?.dispose?.();
      }
    });
    this.scene.remove(model);
  }

  place(model, z, lane, time = 0) {
    model.position.set(
      roadX(z) + lane,
      roadY(z) + CONFIG.ROAD.SURFACE_HALF_THICKNESS + 0.04,
      z
    );
    if (model.userData?.isDebrisWarning) {
      model.rotation.y = Math.sin(time * 5) * 0.08;
      const pulse = 1 + 0.10 * Math.sin(time * 8);
      model.scale.setScalar(pulse);
    }
  }

  update(dt, playerDistance, enemies, difficulty = getBumpJumpDifficulty(playerDistance)) {
    for (const semi of enemies) {
      if (!semi.bumpJumpActive || semi.vehicleType !== 'semi') continue;
      let state = this.semiDropState.get(semi);
      if (!state) {
        state = { dropCount: 0, nextDropDistance: playerDistance,
          repeatDistance: difficulty.debrisRepeatDistance };
        this.semiDropState.set(semi, state);
      }
      state.repeatDistance = difficulty.debrisRepeatDistance;
      if (state.dropCount >= difficulty.debrisDropsPerSemi) continue;
      const gap = semi.z - playerDistance;
      if (gap > 0 && gap <= DEBRIS.TRIGGER_GAP &&
          playerDistance >= state.nextDropDistance) {
        this.scheduleDrop(semi, playerDistance, state);
      }
    }

    for (let i = this.warnings.length - 1; i >= 0; i--) {
      const warning = this.warnings[i];
      warning.remaining -= Math.max(0, dt);
      this.place(warning.model, warning.z, warning.lane,
        DEBRIS.WARNING_SECONDS - Math.max(0, warning.remaining));
      if (warning.remaining <= 0) {
        this.removeModel(warning.model);
        this.createHazard(warning);
        this.warnings.splice(i, 1);
      }
    }

    for (let i = this.hazards.length - 1; i >= 0; i--) {
      const hazard = this.hazards[i];
      this.place(hazard.model, hazard.z, hazard.lane);
      if (!hazard.bumpJumpActive || hazard.bumpJumpDestroyed ||
          hazard.bumpJumpCleared ||
          playerDistance > hazard.z + DEBRIS.CLEANUP_BEHIND) {
        hazard.bumpJumpActive = false;
        hazard.model.visible = false;
        this.removeModel(hazard.model);
        this.hazards.splice(i, 1);
      }
    }
  }

  reset() {
    for (const warning of this.warnings) this.removeModel(warning.model);
    for (const hazard of this.hazards) this.removeModel(hazard.model);
    this.warnings.length = 0;
    this.hazards.length = 0;
    this.semiDropState = new WeakMap();
    this.nextId = 1;
  }
}
