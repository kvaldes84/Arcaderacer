import * as THREE from '../vendor/three.module.js';
import { CONFIG } from './config.js';

const GROUND_DRIFT_COUNT = 36;
const SNOW_DRIFT_SURFACE_TOP_OFFSET = CONFIG.ROAD.SURFACE_HALF_THICKNESS * 2 + .018;
const ROAD_FRAME_COMPONENTS = Object.freeze([
  'tangentX', 'tangentY', 'tangentZ',
  'lateralX', 'lateralY', 'lateralZ',
  'upX', 'upY', 'upZ'
]);
const FLAKE_COUNT = 180;
const PROFILE_CYCLE = 560 * 5;

const hash = value => {
  let x = Math.imul(value | 0, 0x45d9f3b);
  x = Math.imul(x ^ (x >>> 16), 0x45d9f3b);
  return ((x ^ (x >>> 16)) >>> 0) / 4294967296;
};

const clamp = (value, min, max) => Math.max(min, Math.min(max, value));

function pointSegmentDistance(px, py, ax, ay, bx, by) {
  const dx = bx - ax;
  const dy = by - ay;
  const lengthSquared = dx * dx + dy * dy;
  const t = lengthSquared > 1e-8
    ? clamp(((px - ax) * dx + (py - ay) * dy) / lengthSquared, 0, 1)
    : 0;
  return Math.hypot(px - (ax + dx * t), py - (ay + dy * t));
}

function makeFlakeAtlas() {
  const tile = 64;
  const variants = 4;
  const width = tile * variants;
  const data = new Uint8Array(width * tile * 4);
  for (let variant = 0; variant < variants; variant++) {
    for (let y = 0; y < tile; y++) {
      for (let x = 0; x < tile; x++) {
        const px = ((x + .5) / tile - .5) * 2;
        const py = ((y + .5) / tile - .5) * 2;
        const radius = Math.hypot(px, py);
        let mask = 0;
        if (variant === 0) {
          // Six-armed dendritic flake with short, alternating branchlets.
          let distance = 2;
          for (let arm = 0; arm < 6; arm++) {
            const angle = arm * Math.PI / 3;
            const ax = Math.cos(angle), ay = Math.sin(angle);
            distance = Math.min(distance, pointSegmentDistance(px, py, 0, 0, ax * .86, ay * .86) - .045);
            for (const branchRadius of [.34, .52, .70]) {
              const bx = ax * branchRadius, by = ay * branchRadius;
              for (const sign of [-1, 1]) {
                const branchAngle = angle + sign * Math.PI * .27;
                distance = Math.min(distance, pointSegmentDistance(
                  px, py, bx, by,
                  bx + Math.cos(branchAngle) * .20,
                  by + Math.sin(branchAngle) * .20
                ) - .025);
              }
            }
          }
          distance = Math.min(distance, radius - .105);
          mask = 1 - clamp(distance * 24 + .5, 0, 1);
        } else if (variant === 1) {
          const angle = Math.atan2(py, px);
          const lobes = .58 + .28 * Math.cos(angle * 6) + .08 * Math.cos(angle * 12 + .4);
          const edge = lobes - radius;
          mask = clamp(edge * 17 + .5, 0, 1);
        } else if (variant === 2) {
          const angle = Math.atan2(py, px);
          const edge = .78 + .12 * Math.sin(angle * 5 + .7) +
            .07 * Math.sin(angle * 9 - .4) - radius;
          mask = clamp(edge * 15 + .5, 0, 1);
        } else {
          const a = Math.hypot(px + .16, py - .02);
          const b = Math.hypot(px - .13, py + .08);
          const c = Math.hypot(px, py - .16);
          const d = Math.min(a - .43, b - .36, c - .27);
          mask = clamp(.5 - d * 13, 0, 1);
        }
        const edgeFade = clamp((1.03 - radius) * 8, 0, 1);
        const alpha = Math.round(255 * mask * edgeFade);
        const index = (y * width + variant * tile + x) * 4;
        data[index] = 255;
        data[index + 1] = 255;
        data[index + 2] = 255;
        data[index + 3] = alpha;
      }
    }
  }
  const texture = new THREE.DataTexture(data, width, tile, THREE.RGBAFormat);
  texture.colorSpace = THREE.SRGBColorSpace;
  texture.magFilter = THREE.LinearFilter;
  texture.minFilter = THREE.LinearFilter;
  texture.wrapS = THREE.ClampToEdgeWrapping;
  texture.wrapT = THREE.ClampToEdgeWrapping;
  texture.generateMipmaps = false;
  texture.needsUpdate = true;
  return texture;
}

const FLAKE_VERTEX_SHADER = [
  'attribute float instanceVariant;',
  'attribute float instanceOpacity;',
  'varying vec2 vUv;',
  'varying float vVariant;',
  'varying float vOpacity;',
  'void main() {',
  '  vUv = uv;',
  '  vVariant = instanceVariant;',
  '  vOpacity = instanceOpacity;',
  '  vec4 mvPosition = modelViewMatrix * instanceMatrix * vec4(position, 1.0);',
  '  gl_Position = projectionMatrix * mvPosition;',
  '}'
].join('\n');

const FLAKE_FRAGMENT_SHADER = [
  'uniform sampler2D uFlakeAtlas;',
  'uniform vec3 uTint;',
  'uniform float uTransitionOpacity;',
  'varying vec2 vUv;',
  'varying float vVariant;',
  'varying float vOpacity;',
  'void main() {',
  '  vec2 atlasUv = vec2((vUv.x + vVariant) * 0.25, vUv.y);',
  '  float shape = texture2D(uFlakeAtlas, atlasUv).a;',
  '  float alpha = shape * vOpacity * uTransitionOpacity;',
  '  if (alpha < 0.012) discard;',
  '  gl_FragColor = vec4(uTint, alpha);',
  '  #include <tonemapping_fragment>',
  '  #include <colorspace_fragment>',
  '}'
].join('\n');

const GROUND_VERTEX_SHADER = [
  'varying vec2 vUv;',
  'void main() {',
  '  vUv = uv;',
  '  vec4 mvPosition = modelViewMatrix * instanceMatrix * vec4(position, 1.0);',
  '  gl_Position = projectionMatrix * mvPosition;',
  '}'
].join('\n');

const GROUND_FRAGMENT_SHADER = [
  'uniform float uTime;',
  'uniform float uOpacity;',
  'uniform float uTransitionOpacity;',
  'uniform float uGust;',
  'varying vec2 vUv;',
  'float hash21(vec2 p) {',
  '  p = fract(p * vec2(123.34, 456.21));',
  '  p += dot(p, p + 45.32);',
  '  return fract(p.x * p.y);',
  '}',
  'float noise2(vec2 p) {',
  '  vec2 i = floor(p);',
  '  vec2 f = fract(p);',
  '  f = f * f * (3.0 - 2.0 * f);',
  '  return mix(mix(hash21(i), hash21(i + vec2(1.0, 0.0)), f.x),',
  '    mix(hash21(i + vec2(0.0, 1.0)), hash21(i + vec2(1.0, 1.0)), f.x), f.y);',
  '}',
  'void main() {',
  '  vec2 flowUv = vUv * vec2(9.0, 5.0) + vec2(-uTime * (0.18 + uGust * 0.24), uTime * 0.035);',
  '  float broad = noise2(flowUv);',
  '  float fine = noise2(flowUv * 2.7 + 13.4);',
  '  float across = smoothstep(0.0, 0.16, vUv.y) * (1.0 - smoothstep(0.78, 1.0, vUv.y));',
  '  float along = smoothstep(0.0, 0.14, vUv.x) * (1.0 - smoothstep(0.82, 1.0, vUv.x));',
  '  float breakup = smoothstep(0.24, 0.68, broad * 0.72 + fine * 0.28);',
  '  float wisps = smoothstep(0.38, 0.78, noise2(flowUv * vec2(0.65, 1.9) + 4.1));',
  '  float alpha = across * along * breakup * (0.42 + wisps * 0.58) * uOpacity * uTransitionOpacity;',
  '  if (alpha < 0.008) discard;',
  '  gl_FragColor = vec4(vec3(0.84, 0.91, 0.96), alpha);',
  '  #include <tonemapping_fragment>',
  '  #include <colorspace_fragment>',
  '}'
].join('\n');

/**
 * Snow-only weather presentation. Particle fields are bounded and reusable;
 * gameplay state is read-only and never modified by this system.
 */
export class SnowWeatherSystem {
  constructor(parent, getRoadPoint, getWindExposure) {
    if (!parent || typeof getRoadPoint !== 'function' || typeof getWindExposure !== 'function') {
      throw new TypeError('SnowWeatherSystem requires a parent, road resolver and profile resolver');
    }
    this.parent = parent;
    this.getRoadPoint = getRoadPoint;
    this.getWindExposure = getWindExposure;
    this.group = new THREE.Group();
    this.group.name = 'snow-gust-weather';
    parent.add(this.group);

    this.dummy = new THREE.Object3D();
    this.pointScratch = new THREE.Vector3();
    this.frameLateral = new THREE.Vector3();
    this.frameUp = new THREE.Vector3();
    this.frameTangent = new THREE.Vector3();
    this.frameMatrix = new THREE.Matrix4();
    this.cameraPosition = new THREE.Vector3();
    this.previousCameraPosition = new THREE.Vector3();
    this.cameraQuaternion = new THREE.Quaternion();
    this.previousCameraQuaternion = new THREE.Quaternion();
    this.hasRealCameraPose = false;
    this.inverseCameraQuaternion = new THREE.Quaternion();
    this.localPosition = new THREE.Vector3();
    this.worldPosition = new THREE.Vector3();
    this.relativeVelocity = new THREE.Vector3();
    this.cameraVelocityWorld = new THREE.Vector3();
    this.rotationQuaternion = new THREE.Quaternion();
    this.rollAxis = new THREE.Vector3(0, 0, 1);
    this.time = 0;
    this.distance = 0;
    this.origin = 0;
    this.previousDistance = 0;
    this.direction = 1;
    this.gust = 0;
    this.strength = 0;
    this.windSpeed = 0;
    this.activeGroundCount = GROUND_DRIFT_COUNT;
    this.activeFlakeCount = FLAKE_COUNT;

    this.groundGeometry = new THREE.PlaneGeometry(1, 1);
    this.groundMaterial = new THREE.ShaderMaterial({
      uniforms: {
        uTime: { value: 0 },
        uOpacity: { value: .18 },
        uTransitionOpacity: { value: 1 },
        uGust: { value: .25 }
      },
      vertexShader: GROUND_VERTEX_SHADER,
      fragmentShader: GROUND_FRAGMENT_SHADER,
      transparent: true,
      depthWrite: false,
      side: THREE.DoubleSide
    });
    this.groundMesh = new THREE.InstancedMesh(this.groundGeometry, this.groundMaterial, GROUND_DRIFT_COUNT);
    this.groundMesh.name = 'snow-ground-drift-ribbons';
    this.groundMesh.frustumCulled = false;
    this.groundMesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    this.group.add(this.groundMesh);
    this.groundStates = Array.from({ length: GROUND_DRIFT_COUNT }, (_, index) => ({
      index,
      zOffset: 24 + hash(index * 17 + 3) * 520,
      lateral: 0,
      length: 5 + hash(index * 23 + 7) * 9,
      width: .9 + hash(index * 31 + 11) * 1.9,
      generation: 0
    }));

    this.flakeAtlas = makeFlakeAtlas();
    this.flakeGeometry = new THREE.PlaneGeometry(1, 1);
    this.flakeVariants = new Float32Array(FLAKE_COUNT);
    this.flakeOpacities = new Float32Array(FLAKE_COUNT);
    this.flakeGeometry.setAttribute('instanceVariant',
      new THREE.InstancedBufferAttribute(this.flakeVariants, 1));
    this.flakeGeometry.setAttribute('instanceOpacity',
      new THREE.InstancedBufferAttribute(this.flakeOpacities, 1));
    this.flakeMaterial = new THREE.ShaderMaterial({
      uniforms: {
        uFlakeAtlas: { value: this.flakeAtlas },
        uTint: { value: new THREE.Color(0xe6f1fa) },
        uTransitionOpacity: { value: 1 }
      },
      vertexShader: FLAKE_VERTEX_SHADER,
      fragmentShader: FLAKE_FRAGMENT_SHADER,
      transparent: true,
      depthWrite: false,
      side: THREE.DoubleSide
    });
    this.flakeMesh = new THREE.InstancedMesh(this.flakeGeometry, this.flakeMaterial, FLAKE_COUNT);
    this.flakeMesh.name = 'snow-airborne-instanced-flakes';
    this.flakeMesh.frustumCulled = false;
    this.flakeMesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    this.group.add(this.flakeMesh);

    // Retained as an inspectable position buffer for deterministic regression tests.
    this.flakePositions = new Float32Array(FLAKE_COUNT * 3);
    this.flakeStates = Array.from({ length: FLAKE_COUNT }, (_, index) => ({
      index,
      x: (hash(index * 41 + 13) - .5) * 82,
      y: -2 + hash(index * 47 + 19) * 16,
      z: -18 - hash(index * 43 + 17) * 82,
      size: .32 + hash(index * 53 + 29) * .78,
      variant: Math.floor(hash(index * 59 + 31) * 4),
      opacity: .22 + hash(index * 61 + 37) * .42,
      rotation: hash(index * 67 + 41) * Math.PI * 2,
      rotationSpeed: (hash(index * 71 + 43) - .5) * 2.4,
      flutter: hash(index * 73 + 47) * Math.PI * 2,
      generation: 0
    }));
    this.reset(0);
  }

  resolveCameraPose(distance, motion) {
    const camera = motion?.camera;
    if (camera?.position && camera?.quaternion) {
      this.cameraPosition.copy(camera.position);
      this.cameraQuaternion.copy(camera.quaternion);
      return true;
    } else {
      const roadFrame = this.sampleRoadPoint(distance, 0, this.pointScratch);
      this.cameraPosition.set(
        roadFrame.x - roadFrame.tangentX * 15 + roadFrame.upX * 7,
        roadFrame.y - roadFrame.tangentY * 15 + roadFrame.upY * 7,
        roadFrame.z - roadFrame.tangentZ * 15 + roadFrame.upZ * 7
      );
      this.frameLateral.set(roadFrame.lateralX, roadFrame.lateralY, roadFrame.lateralZ);
      this.frameUp.set(roadFrame.upX, roadFrame.upY, roadFrame.upZ);
      this.frameTangent.set(roadFrame.tangentX, roadFrame.tangentY, roadFrame.tangentZ);
      this.frameMatrix.makeBasis(this.frameLateral, this.frameUp, this.frameTangent);
      this.cameraQuaternion.setFromRotationMatrix(this.frameMatrix);
      return false;
    }
  }

  sampleRoadPoint(z, lateral, target) {
    const point = this.getRoadPoint(z, lateral, target);
    if (point !== target) {
      target.set(point.x, point.y, point.z);
      for (const key of ROAD_FRAME_COMPONENTS) target[key] = point[key];
    }
    for (const key of ROAD_FRAME_COMPONENTS) {
      if (!Number.isFinite(target[key])) {
        throw new TypeError('Snow weather road resolver must provide a finite 3D route frame.');
      }
    }
    return target;
  }

  respawnGround(particle, distance) {
    particle.generation++;
    const seed = particle.index * 65537 + particle.generation * 7919 + Math.floor(this.origin);
    particle.zOffset = 70 + hash(seed + 3) * 480;
    particle.lateral = -this.direction * (13 + hash(seed + 7) * 12);
    particle.length = 5 + hash(seed + 11) * 9;
    particle.width = .9 + hash(seed + 13) * 1.9;
  }

  respawnFlake(particle) {
    particle.generation++;
    const seed = particle.index * 104729 + particle.generation * 7919 + Math.floor(this.origin);
    particle.x = (hash(seed + 3) - .5) * 92;
    particle.y = -2 + hash(seed + 7) * 16;
    particle.z = -18 - hash(seed + 11) * 82;
    particle.size = .32 + hash(seed + 13) * .78;
    particle.variant = Math.floor(hash(seed + 17) * 4);
    particle.opacity = .22 + hash(seed + 19) * .42;
    particle.rotation = hash(seed + 23) * Math.PI * 2;
    particle.rotationSpeed = (hash(seed + 29) - .5) * 2.4;
    particle.flutter = hash(seed + 31) * Math.PI * 2;
    this.flakeVariants[particle.index] = particle.variant;
  }

  reset(distance = 0, motion = null) {
    this.distance = distance;
    this.previousDistance = distance;
    this.origin = distance;
    this.time = 0;
    const cycle = 0;
    this.direction = hash(cycle * 104729 + 0x71a5) < .5 ? -1 : 1;
    this.groundStates.forEach(particle => {
      const seed = particle.index * 17 + Math.floor(distance) + 3;
      particle.zOffset = 24 + hash(seed) * 520;
      particle.lateral = -this.direction * (13 + hash(seed + 5) * 12);
      particle.length = 5 + hash(particle.index * 23 + 7) * 9;
      particle.width = .9 + hash(particle.index * 31 + 11) * 1.9;
      particle.generation = 0;
    });
    this.flakeStates.forEach(particle => {
      particle.x = (hash(particle.index * 41 + 13) - .5) * 82;
      particle.y = -2 + hash(particle.index * 47 + 19) * 16;
      particle.z = -18 - hash(particle.index * 43 + 17) * 82;
      particle.size = .32 + hash(particle.index * 53 + 29) * .78;
      particle.variant = Math.floor(hash(particle.index * 59 + 31) * 4);
      particle.opacity = .22 + hash(particle.index * 61 + 37) * .42;
      particle.rotation = hash(particle.index * 67 + 41) * Math.PI * 2;
      particle.rotationSpeed = (hash(particle.index * 71 + 43) - .5) * 2.4;
      particle.flutter = hash(particle.index * 73 + 47) * Math.PI * 2;
      particle.generation = 0;
      this.flakeVariants[particle.index] = particle.variant;
    });
    this.flakeGeometry.attributes.instanceVariant.needsUpdate = true;
    this.hasRealCameraPose = this.resolveCameraPose(distance, motion);
    this.previousCameraPosition.copy(this.cameraPosition);
    this.previousCameraQuaternion.copy(this.cameraQuaternion);
    this.update(distance, 0, motion);
  }

  update(distance, deltaSeconds = 1 / 60, motion = null, climateWeight = 1, regionalWindExposure = null) {
    const delta = THREE.MathUtils.clamp(Number.isFinite(deltaSeconds) ? deltaSeconds : 0, 0, .05);
    if (distance < this.previousDistance) this.reset(distance, motion);
    const distanceDelta = Math.max(0, distance - this.previousDistance);
    this.previousDistance = distance;
    this.distance = distance;
    this.time += delta;

    const weatherWeight = THREE.MathUtils.clamp(Number.isFinite(climateWeight) ? climateWeight : 1, 0, 1);
    const exposureSource = Number.isFinite(regionalWindExposure)
      ? regionalWindExposure : this.getWindExposure(distance) ?? .5;
    const exposure = THREE.MathUtils.clamp(exposureSource, .15, 1);
    const cycle = Math.floor(Math.max(0, distance - this.origin) / PROFILE_CYCLE);
    this.direction = hash(cycle * 104729 + 0x71a5) < .5 ? -1 : 1;
    const primary = Math.max(0, Math.sin(this.time * .58 + distance * .00125 + .9));
    const secondary = Math.max(0, Math.sin(this.time * .31 + distance * .00057 + 2.1));
    const gust = .16 + .84 * Math.pow(primary, 2.6) * (.78 + .22 * secondary);
    this.gust = gust;
    const strength = exposure * gust * weatherWeight;
    this.strength = strength;
    const windSpeed = weatherWeight <= 0.001 ? 0 : (2.2 + 13.5 * exposure * gust) * weatherWeight;
    this.windSpeed = windSpeed;
    const forwardSpeed = Number.isFinite(motion?.speed)
      ? Math.max(0, motion.speed)
      : (delta > 1e-5 ? distanceDelta / delta : 0);
    const lateralVelocity = Number.isFinite(motion?.lateralVelocity) ? motion.lateralVelocity : 0;
    const steer = Number.isFinite(motion?.steer) ? motion.steer : 0;
    const wakeStrength = clamp(Math.abs(lateralVelocity) * .025 + Math.abs(steer) * .08, 0, .24);

    // Renderer quality adapts weather density without allocating or disposing
    // meshes. Newly reactivated slots are respawned around the current camera.
    let variantsChanged = false;
    const renderScale = Number.isFinite(motion?.renderScale) ? motion.renderScale : 1;
    const qualityDensity = motion?.qualityMode === 'LOW' ? .68
      : motion?.qualityMode === 'HIGH' ? 1
      : clamp(.5 + renderScale * .5, .65, 1);
    const nextGroundCount = Math.round(GROUND_DRIFT_COUNT * qualityDensity * weatherWeight);
    const nextFlakeCount = Math.round(FLAKE_COUNT * qualityDensity * weatherWeight);
    if (nextGroundCount > this.activeGroundCount) {
      for (let i = this.activeGroundCount; i < nextGroundCount; i++) {
        this.respawnGround(this.groundStates[i], distance);
      }
    }
    if (nextFlakeCount > this.activeFlakeCount) {
      for (let i = this.activeFlakeCount; i < nextFlakeCount; i++) {
        this.respawnFlake(this.flakeStates[i]);
        variantsChanged = true;
      }
    }
    this.activeGroundCount = nextGroundCount;
    this.activeFlakeCount = nextFlakeCount;
    this.groundMesh.count = nextGroundCount;
    this.flakeMesh.count = nextFlakeCount;

    const hasCameraPose = this.resolveCameraPose(distance, motion);
    if (hasCameraPose !== this.hasRealCameraPose) {
      // A reset/refresh can use the road-frame fallback before a real chase
      // camera is available (or vice versa). Re-anchor either source change
      // instead of interpreting the pose offset as vehicle velocity.
      this.previousCameraPosition.copy(this.cameraPosition);
      this.previousCameraQuaternion.copy(this.cameraQuaternion);
    }
    this.hasRealCameraPose = hasCameraPose;
    this.inverseCameraQuaternion.copy(this.cameraQuaternion).invert();
    this.cameraVelocityWorld.subVectors(this.cameraPosition, this.previousCameraPosition);
    if (delta > 1e-5) this.cameraVelocityWorld.multiplyScalar(1 / delta);
    else this.cameraVelocityWorld.set(0, 0, 0);

    // World-space snow is advected by wind; camera motion naturally supplies
    // the opposing vehicle-relative component seen by the player.
    this.relativeVelocity.set(
      this.direction * windSpeed,
      0,
      0
    ).sub(this.cameraVelocityWorld).applyQuaternion(this.inverseCameraQuaternion);

    for (let groundIndex = 0; groundIndex < this.activeGroundCount; groundIndex++) {
      const particle = this.groundStates[groundIndex];
      particle.zOffset -= distanceDelta;
      particle.lateral += this.direction * windSpeed * delta;
      if (particle.zOffset < -24 || this.direction * particle.lateral > 24) {
        this.respawnGround(particle, distance);
      }
      const z = distance + particle.zOffset;
      const point = this.sampleRoadPoint(z, particle.lateral, this.pointScratch);
      const lift = SNOW_DRIFT_SURFACE_TOP_OFFSET + .055 + strength * .16;
      this.dummy.position.set(
        point.x + point.upX * lift,
        point.y + point.upY * lift,
        point.z + point.upZ * lift
      );
      this.frameLateral.set(point.lateralX, point.lateralY, point.lateralZ);
      this.frameTangent.set(-point.tangentX, -point.tangentY, -point.tangentZ);
      this.frameUp.set(point.upX, point.upY, point.upZ);
      this.frameMatrix.makeBasis(this.frameLateral, this.frameTangent, this.frameUp);
      this.dummy.quaternion.setFromRotationMatrix(this.frameMatrix);
      this.dummy.rotateZ(this.direction * (.10 + strength * .24));
      this.dummy.scale.set(particle.length * (.52 + strength * .64), particle.width, 1);
      this.dummy.updateMatrix();
      this.groundMesh.setMatrixAt(particle.index, this.dummy.matrix);
    }
    this.groundMesh.instanceMatrix.needsUpdate = true;
    this.groundMaterial.uniforms.uTime.value = this.time;
    this.groundMaterial.uniforms.uOpacity.value = .12 + strength * .24;
    this.groundMaterial.uniforms.uGust.value = clamp(strength + wakeStrength, 0, 1);

    const relativeSpeed = Math.max(this.relativeVelocity.length(), forwardSpeed);
    for (let flakeIndex = 0; flakeIndex < this.activeFlakeCount; flakeIndex++) {
      const particle = this.flakeStates[flakeIndex];
      particle.flutter += delta * (1.1 + strength * 1.8 + Math.abs(steer) * .35);
      const flutterX = Math.sin(particle.flutter) * (.18 + strength * .42 + wakeStrength * .32);
      const flutterY = Math.cos(particle.flutter * .73) * .12;

      // Convert the previous camera-relative position to world space before
      // wind advection, then express it in the current camera frame. This
      // preserves particle world positions through camera yaw and pitch changes.
      this.localPosition.set(particle.x, particle.y, particle.z);
      this.worldPosition.copy(this.localPosition)
        .applyQuaternion(this.previousCameraQuaternion)
        .add(this.previousCameraPosition);
      this.worldPosition.x += (this.direction * windSpeed + flutterX + steer * .12) * delta;
      this.worldPosition.y -= (1.8 + particle.size * .9) * delta;
      this.worldPosition.y += flutterY * delta;
      this.localPosition.copy(this.worldPosition)
        .sub(this.cameraPosition)
        .applyQuaternion(this.inverseCameraQuaternion);
      particle.x = this.localPosition.x;
      particle.y = this.localPosition.y;
      particle.z = this.localPosition.z;
      particle.rotation += particle.rotationSpeed * delta * (1 + strength * .45 + Math.abs(steer) * .18);
      if (particle.x < -52 || particle.x > 52 || particle.y < -5 || particle.y > 20 ||
          particle.z > 16 || particle.z < -118) {
        this.respawnFlake(particle);
        variantsChanged = true;
      }

      this.localPosition.set(particle.x, particle.y, particle.z);
      this.worldPosition.copy(this.localPosition).applyQuaternion(this.cameraQuaternion).add(this.cameraPosition);
      const depth = clamp(1 - Math.abs(particle.z) / 145, .24, 1);
      const speedStretch = particle.variant === 3 ? 1 : 1 + Math.min(.85, relativeSpeed * .012);
      this.dummy.position.copy(this.worldPosition);
      this.rotationQuaternion.setFromAxisAngle(this.rollAxis, particle.rotation);
      this.dummy.quaternion.copy(this.cameraQuaternion).multiply(this.rotationQuaternion);
      this.dummy.scale.set(particle.size * speedStretch, particle.size * .78, 1);
      this.dummy.updateMatrix();
      this.flakeMesh.setMatrixAt(particle.index, this.dummy.matrix);
      this.flakeOpacities[particle.index] = particle.opacity * depth * (.72 + strength * .28);
      const offset = particle.index * 3;
      this.flakePositions[offset] = this.worldPosition.x;
      this.flakePositions[offset + 1] = this.worldPosition.y;
      this.flakePositions[offset + 2] = this.worldPosition.z;
    }
    this.flakeMesh.instanceMatrix.needsUpdate = true;
    this.flakeGeometry.attributes.instanceOpacity.needsUpdate = true;
    if (variantsChanged) this.flakeGeometry.attributes.instanceVariant.needsUpdate = true;
    this.previousCameraPosition.copy(this.cameraPosition);
    this.previousCameraQuaternion.copy(this.cameraQuaternion);
  }

  refreshRoadAlignment() {
    this.update(this.distance, 0);
  }

  dispose() {
    this.parent.remove(this.group);
    this.group.remove(this.groundMesh, this.flakeMesh);
    this.groundMesh.dispose();
    this.groundGeometry.dispose();
    this.groundMaterial.dispose();
    this.flakeMesh.dispose();
    this.flakeGeometry.dispose();
    this.flakeMaterial.dispose();
    this.flakeAtlas.dispose();
  }
}
