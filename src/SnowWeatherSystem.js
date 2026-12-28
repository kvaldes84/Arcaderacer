import * as THREE from '../vendor/three.module.js';

const STREAK_COUNT = 88;
const FLAKE_COUNT = 180;
const PROFILE_CYCLE = 560 * 5;

const hash = value => {
  let x = Math.imul(value | 0, 0x45d9f3b);
  x = Math.imul(x ^ (x >>> 16), 0x45d9f3b);
  return ((x ^ (x >>> 16)) >>> 0) / 4294967296;
};

function makeStreakTexture() {
  const width = 64;
  const height = 16;
  const data = new Uint8Array(width * height * 4);
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      const dx = (x - (width - 1) / 2) / 31;
      const dy = (y - (height - 1) / 2) / 7.5;
      const falloff = Math.max(0, 1 - dx * dx - dy * dy);
      const offset = (y * width + x) * 4;
      data[offset] = 255;
      data[offset + 1] = 255;
      data[offset + 2] = 255;
      data[offset + 3] = Math.round(210 * falloff * falloff);
    }
  }
  const texture = new THREE.DataTexture(data, width, height, THREE.RGBAFormat);
  texture.colorSpace = THREE.SRGBColorSpace;
  texture.needsUpdate = true;
  return texture;
}

/**
 * Bounded, deterministic wind presentation for the Snow environment.
 * All particles are recycled; no per-frame scene objects are allocated.
 */
export class SnowWeatherSystem {
  constructor(parent, getRoadPoint, getProfile) {
    if (!parent || typeof getRoadPoint !== 'function' || typeof getProfile !== 'function') {
      throw new TypeError('SnowWeatherSystem requires a parent, road resolver and profile resolver');
    }
    this.parent = parent;
    this.getRoadPoint = getRoadPoint;
    this.getProfile = getProfile;
    this.group = new THREE.Group();
    this.group.name = 'snow-gust-weather';
    parent.add(this.group);
    this.dummy = new THREE.Object3D();
    this.pointScratch = new THREE.Vector3();
    this.previousScratch = new THREE.Vector3();
    this.nextScratch = new THREE.Vector3();
    this.time = 0;
    this.distance = 0;
    this.origin = 0;
    this.previousDistance = 0;
    this.direction = 1;
    this.gust = 0;

    this.streakTexture = makeStreakTexture();
    this.streakGeometry = new THREE.PlaneGeometry(1, 1);
    this.streakMaterial = new THREE.MeshBasicMaterial({
      color: 0xf1f7fb,
      map: this.streakTexture,
      transparent: true,
      opacity: .28,
      depthWrite: false,
      side: THREE.DoubleSide
    });
    this.streakMesh = new THREE.InstancedMesh(this.streakGeometry, this.streakMaterial, STREAK_COUNT);
    this.streakMesh.name = 'snow-ground-blow-streaks';
    this.streakMesh.frustumCulled = false;
    this.streakMesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    this.group.add(this.streakMesh);
    this.streaks = Array.from({ length: STREAK_COUNT }, (_, index) => ({
      index,
      zOffset: 30 + hash(index * 17 + 3) * 540,
      lateral: 0,
      length: 3.5 + hash(index * 23 + 7) * 6,
      thickness: .48 + hash(index * 31 + 11) * .92,
      generation: 0
    }));

    this.flakePositions = new Float32Array(FLAKE_COUNT * 3);
    this.flakeGeometry = new THREE.BufferGeometry();
    this.flakeGeometry.setAttribute('position', new THREE.BufferAttribute(this.flakePositions, 3));
    this.flakeMaterial = new THREE.PointsMaterial({
      color: 0xf5f9ff,
      size: 2.2,
      sizeAttenuation: true,
      transparent: true,
      opacity: .32,
      depthWrite: false
    });
    this.flakes = new THREE.Points(this.flakeGeometry, this.flakeMaterial);
    this.flakes.name = 'snow-airborne-fine-particles';
    this.flakes.frustumCulled = false;
    this.group.add(this.flakes);
    this.flakeStates = Array.from({ length: FLAKE_COUNT }, (_, index) => ({
      index,
      zOffset: 25 + hash(index * 41 + 13) * 620,
      lateral: 0,
      height: .45 + hash(index * 47 + 19) * 9.5,
      baseHeight: .45 + hash(index * 47 + 19) * 9.5,
      drift: .65 + hash(index * 53 + 29) * .9,
      generation: 0
    }));
    this.reset(0);
  }

  reset(distance = 0) {
    this.distance = distance;
    this.previousDistance = distance;
    this.origin = distance;
    this.time = 0;
    const cycle = Math.floor(Math.max(0, distance - this.origin) / PROFILE_CYCLE);
    this.direction = hash(cycle * 104729 + 0x71a5) < .5 ? -1 : 1;
    this.streaks.forEach(particle => {
      const seed = particle.index * 17 + Math.floor(distance) + 3;
      particle.zOffset = 24 + hash(seed) * 520;
      particle.lateral = -this.direction * (14 + hash(seed + 5) * 10);
      particle.length = 3.5 + hash(particle.index * 23 + 7) * 6;
      particle.thickness = .48 + hash(particle.index * 31 + 11) * .92;
      particle.generation = 0;
    });
    this.flakeStates.forEach(particle => {
      const seed = particle.index * 41 + Math.floor(distance) + 13;
      particle.zOffset = 28 + hash(seed) * 610;
      particle.lateral = -this.direction * (18 + hash(seed + 5) * 34);
      particle.baseHeight = .45 + hash(particle.index * 47 + 19) * 9.5;
      particle.height = particle.baseHeight;
      particle.drift = .65 + hash(particle.index * 53 + 29) * .9;
      particle.generation = 0;
    });
    this.update(distance, 0);
  }

  sampleRoadPoint(z, lateral, target) {
    const point = this.getRoadPoint(z, lateral, target);
    if (point !== target) target.set(point.x, point.y, point.z);
    return target;
  }

  respawnStreak(particle, distance) {
    particle.generation++;
    const seed = particle.index * 65537 + particle.generation * 7919 + Math.floor(this.origin);
    particle.zOffset = 90 + hash(seed + 3) * 540;
    particle.lateral = -this.direction * (14 + hash(seed + 7) * 10);
    particle.length = 3.5 + hash(seed + 11) * 6;
    particle.thickness = .48 + hash(seed + 13) * .92;
  }

  respawnFlake(particle) {
    particle.generation++;
    const seed = particle.index * 104729 + particle.generation * 7919 + Math.floor(this.origin);
    particle.zOffset = 35 + hash(seed + 3) * 610;
    particle.lateral = -this.direction * (18 + hash(seed + 7) * 34);
    particle.height = .4 + hash(seed + 11) * 10;
    particle.baseHeight = particle.height;
    particle.drift = .65 + hash(seed + 13) * 1.1;
  }

  update(distance, deltaSeconds = 1 / 60) {
    const delta = THREE.MathUtils.clamp(Number.isFinite(deltaSeconds) ? deltaSeconds : 0, 0, .05);
    const backwards = distance < this.previousDistance;
    if (backwards) this.reset(distance);
    const distanceDelta = Math.max(0, distance - this.previousDistance);
    this.previousDistance = distance;
    this.distance = distance;
    this.time += delta;

    const profile = this.getProfile(distance);
    const exposure = THREE.MathUtils.clamp(profile.windExposure ?? .5, .15, 1);
    const cycle = Math.floor(Math.max(0, distance - this.origin) / PROFILE_CYCLE);
    this.direction = hash(cycle * 104729 + 0x71a5) < .5 ? -1 : 1;
    const primary = Math.max(0, Math.sin(this.time * .58 + distance * .00125 + .9));
    const secondary = Math.max(0, Math.sin(this.time * .31 + distance * .00057 + 2.1));
    const gust = .16 + .84 * Math.pow(primary, 2.6) * (.78 + .22 * secondary);
    this.gust = gust;
    const strength = exposure * gust;
    const windSpeed = 2.2 + 13.5 * strength;

    for (const particle of this.streaks) {
      particle.zOffset -= distanceDelta;
      particle.lateral += this.direction * windSpeed * delta;
      if (particle.zOffset < -22 || this.direction * particle.lateral > 23) {
        this.respawnStreak(particle, distance);
      }
      const z = distance + particle.zOffset;
      const point = this.sampleRoadPoint(z, particle.lateral, this.pointScratch);
      const previous = this.sampleRoadPoint(z - 2, 0, this.previousScratch);
      const next = this.sampleRoadPoint(z + 2, 0, this.nextScratch);
      const roadYaw = Math.atan2(next.x - previous.x, next.z - previous.z);
      const visible = hash(particle.index * 193 + particle.generation * 17 + 5) < .22 + strength * .78;
      this.dummy.position.set(point.x, point.y + .10 + strength * .28, point.z);
      this.dummy.rotation.set(-Math.PI / 2, roadYaw, 0);
      this.dummy.scale.set(
        visible ? particle.length * (.48 + strength * .78) : .001,
        visible ? particle.thickness * (.65 + strength * .75) : .001,
        1
      );
      this.dummy.updateMatrix();
      this.streakMesh.setMatrixAt(particle.index, this.dummy.matrix);
    }
    this.streakMesh.instanceMatrix.needsUpdate = true;
    this.streakMaterial.opacity = .12 + strength * .28;

    for (const particle of this.flakeStates) {
      particle.zOffset -= distanceDelta * .72;
      particle.lateral += this.direction * windSpeed * particle.drift * delta;
      particle.height = particle.baseHeight + Math.sin(this.time * 1.7 + particle.index) * .32 + strength * .28;
      if (particle.zOffset < -24 || this.direction * particle.lateral > 54) {
        this.respawnFlake(particle);
      }
      const point = this.sampleRoadPoint(distance + particle.zOffset, particle.lateral, this.pointScratch);
      const offset = particle.index * 3;
      this.flakePositions[offset] = point.x;
      this.flakePositions[offset + 1] = point.y + particle.height;
      this.flakePositions[offset + 2] = point.z;
    }
    this.flakeGeometry.attributes.position.needsUpdate = true;
    this.flakeMaterial.opacity = .12 + strength * .32;
    this.flakeMaterial.size = 1.8 + strength * 1.2;
  }

  refreshRoadAlignment() {
    this.update(this.distance, 0);
  }

  dispose() {
    this.parent.remove(this.group);
    this.group.remove(this.streakMesh, this.flakes);
    this.streakMesh.dispose();
    this.streakGeometry.dispose();
    this.streakMaterial.dispose();
    this.streakTexture.dispose();
    this.flakeGeometry.dispose();
    this.flakeMaterial.dispose();
  }
}
