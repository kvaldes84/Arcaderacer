import * as THREE from '../vendor/three.module.js';
import { CONFIG } from './config.js';

function setFrameVelocity(particle, frame, lateralSpeed, upSpeed, forwardSpeed) {
  particle.vx = frame.lateralX * lateralSpeed + frame.upX * upSpeed + frame.tangentX * forwardSpeed;
  particle.vy = frame.lateralY * lateralSpeed + frame.upY * upSpeed + frame.tangentY * forwardSpeed;
  particle.vz = frame.lateralZ * lateralSpeed + frame.upZ * upSpeed + frame.tangentZ * forwardSpeed;
}

export class Effects {
  constructor(scene) {
    const count = CONFIG.EFFECTS.DUST_COUNT;
    this.items = Array.from({ length: count }, () => ({ life: 0, x: 0, y: 0, z: 0, vx: 0, vy: 0, vz: 0, gravity: 0 }));
    this.sparkItems = Array.from({ length: 20 }, () => ({ life: 0, x: 0, y: 0, z: 0, vx: 0, vy: 0, vz: 0 }));
    this.cursor = 0;
    this.sparkCursor = 0;
    this.wispItems = Array.from({ length: 20 }, () => ({ life: 0, x: 0, y: 0, z: 0, vx: 0, vy: 0, vz: 0, strength: 0 }));
    this.wispCursor = 0;
    this.wispPositions = new Float32Array(this.wispItems.length * 3);
    this.positions = new Float32Array(count * 3);
    this.sparkPositions = new Float32Array(this.sparkItems.length * 3);

    this.geometry = new THREE.BufferGeometry();
    this.geometry.setAttribute('position', new THREE.BufferAttribute(this.positions, 3));
    this.points = new THREE.Points(this.geometry, new THREE.PointsMaterial({
      color: 0xd5c4a0, size: 2.2, transparent: true, opacity: 0.65, depthWrite: false
    }));
    scene.add(this.points);

    this.sparkGeometry = new THREE.BufferGeometry();
    this.sparkGeometry.setAttribute('position', new THREE.BufferAttribute(this.sparkPositions, 3));
    this.sparks = new THREE.Points(this.sparkGeometry, new THREE.PointsMaterial({
      color: 0xffc15c, size: 1.8, transparent: true, opacity: 0.95, depthWrite: false
    }));
    scene.add(this.sparks);

    this.wispGeometry = new THREE.BufferGeometry();
    this.wispGeometry.setAttribute('position', new THREE.BufferAttribute(this.wispPositions, 3));
    this.wisps = new THREE.Points(this.wispGeometry, new THREE.PointsMaterial({
      color: 0x8ffaff, size: 1.6, transparent: true, opacity: 0.42, depthWrite: false
    }));
    scene.add(this.wisps);
  }

  emit(x, y, z, frame = null) {
    const particle = this.items[this.cursor];
    this.cursor = (this.cursor + 1) % this.items.length;
    particle.life = CONFIG.EFFECTS.DUST_LIFETIME;
    particle.x = x;
    particle.y = y;
    particle.z = z;
    const lateralSpeed = (Math.random() - 0.5) * 8;
    const forwardSpeed = -2 - Math.random() * 6;
    if (frame) setFrameVelocity(particle, frame, lateralSpeed, 2, forwardSpeed);
    else {
      particle.vx = lateralSpeed;
      particle.vy = 2;
      particle.vz = forwardSpeed;
    }
    particle.gravity = 0;
  }

  emitJumpBurst(x, y, z, count = 16, spread = 1) {
    const particleCount = Math.max(0, Math.min(this.items.length, Math.floor(count)));
    const safeSpread = Math.max(0, Number.isFinite(spread) ? spread : 1);
    for (let i = 0; i < particleCount; i++) {
      const particle = this.items[this.cursor];
      this.cursor = (this.cursor + 1) % this.items.length;
      const angle = Math.random() * Math.PI * 2;
      const speed = (1.4 + Math.random() * 4.2) * safeSpread;
      particle.life = 0.42 + Math.random() * 0.22;
      particle.x = x + (Math.random() - 0.5) * 0.8 * safeSpread;
      particle.y = y + Math.random() * 0.12;
      particle.z = z + (Math.random() - 0.5) * 1.0 * safeSpread;
      particle.vx = Math.cos(angle) * speed;
      particle.vy = 1.0 + Math.random() * 3.8;
      particle.gravity = 7.5;
      particle.vz = Math.sin(angle) * speed;
    }
  }

  spark(x, y, z, frame = null) {
    const particle = this.sparkItems[this.sparkCursor];
    this.sparkCursor = (this.sparkCursor + 1) % this.sparkItems.length;
    particle.life = 0.28;
    particle.x = x;
    particle.y = y;
    particle.z = z;
    const lateralSpeed = (Math.random() - 0.5) * 7;
    const upSpeed = 1 + Math.random() * 5;
    const forwardSpeed = (Math.random() - 0.5) * 5;
    if (frame) setFrameVelocity(particle, frame, lateralSpeed, upSpeed, forwardSpeed);
    else {
      particle.vx = lateralSpeed;
      particle.vy = upSpeed;
      particle.vz = forwardSpeed;
    }
  }

  emitWisp(x, y, z, strength = 0.5, frame = null) {
    const particle = this.wispItems[this.wispCursor];
    this.wispCursor = (this.wispCursor + 1) % this.wispItems.length;
    particle.life = 0.38;
    particle.x = x;
    particle.y = y;
    particle.z = z;
    const lateralSpeed = (this.wispCursor % 2 ? 1 : -1) * (0.8 + strength * 1.4);
    const upSpeed = 0.15 + strength * 0.25;
    const forwardSpeed = -5 - strength * 5;
    if (frame) setFrameVelocity(particle, frame, lateralSpeed, upSpeed, forwardSpeed);
    else {
      particle.vx = lateralSpeed;
      particle.vy = upSpeed;
      particle.vz = forwardSpeed;
    }
    particle.strength = strength;
  }

  update(dt) {
    for (let i = 0; i < this.items.length; i++) {
      const particle = this.items[i];
      if (particle.life > 0) {
        particle.life -= dt;
        particle.x += particle.vx * dt;
        particle.y += particle.vy * dt;
        particle.vy -= (particle.gravity || 0) * dt;
        particle.z += particle.vz * dt;
      }
      const index = i * 3;
      this.positions[index] = particle.life > 0 ? particle.x : 0;
      this.positions[index + 1] = particle.life > 0 ? particle.y : -10000;
      this.positions[index + 2] = particle.life > 0 ? particle.z : 0;
    }

    for (let i = 0; i < this.sparkItems.length; i++) {
      const particle = this.sparkItems[i];
      if (particle.life > 0) {
        particle.life -= dt;
        particle.x += particle.vx * dt;
        particle.y += particle.vy * dt;
        particle.z += particle.vz * dt;
        particle.vy -= 12 * dt;
      }
      const index = i * 3;
      this.sparkPositions[index] = particle.life > 0 ? particle.x : 0;
      this.sparkPositions[index + 1] = particle.life > 0 ? particle.y : -10000;
      this.sparkPositions[index + 2] = particle.life > 0 ? particle.z : 0;
    }
    for (let i = 0; i < this.wispItems.length; i++) {
      const particle = this.wispItems[i];
      if (particle.life > 0) {
        particle.life -= dt;
        particle.x += particle.vx * dt;
        particle.y += particle.vy * dt;
        particle.z += particle.vz * dt;
      }
      const index = i * 3;
      this.wispPositions[index] = particle.life > 0 ? particle.x : 0;
      this.wispPositions[index + 1] = particle.life > 0 ? particle.y : -10000;
      this.wispPositions[index + 2] = particle.life > 0 ? particle.z : 0;
    }
    this.geometry.attributes.position.needsUpdate = true;
    this.sparkGeometry.attributes.position.needsUpdate = true;
    this.wispGeometry.attributes.position.needsUpdate = true;
  }

  reset() {
    for (const particle of this.items) particle.life = 0;
    for (const particle of this.sparkItems) particle.life = 0;
    for (const particle of this.wispItems) particle.life = 0;
  }
}
