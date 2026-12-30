import * as THREE from '../vendor/three.module.js';
import { CONFIG } from './config.js';

const HIDDEN_SCALE = 0.001;
const LAYER_DEFINITIONS = Object.freeze({
  // The primary canopy now forms a continuous roadside forest wall at PC
  // viewing distances; larger crowns overlap without entering the road corridor.
  trees: Object.freeze({
    stations: 320, density: 1.00, offset: [32, 68], size: [25, 39],
    variants: ['conifer', 'broadleaf', 'snag'], seed: 0x19a31,
    maxFootprint: 16, phase: 0.2, profileKey: 'trees'
  }),
  // A second, deeper tree band closes the gaps behind the roadside canopy and
  // gives the forest a layered horizon instead of two isolated rows of props.
  backgroundTrees: Object.freeze({
    stations: 280, density: 1.08, offset: [72, 126], size: [30, 44],
    variants: ['conifer', 'broadleaf', 'snag'], seed: 0x5d913,
    maxFootprint: 20, phase: 0.9, profileKey: 'trees'
  }),
  understory: Object.freeze({
    stations: 420, density: 0.96, offset: [18, 34], size: [3.2, 5.2],
    variants: ['fern', 'shrub'], seed: 0x2b741,
    maxFootprint: 2.5, phase: 1.7
  }),
  floor: Object.freeze({
    stations: 240, density: 0.82, offset: [18, 31], size: [1.8, 3.8],
    variants: ['rock', 'fallen-log', 'stump'], seed: 0x3c852,
    maxFootprint: 2.8, phase: 2.8
  })
});

const FOREST_COMPOSITION_PROFILES = Object.freeze([
  Object.freeze({ id: 'old-growth', treeDensity: 1.28, understoryDensity: 1.18, floorDensity: 1.04, treeScale: 1.20, understoryScale: 1.12, floorScale: 1.02, clearingStrength: 0.08, treeVariants: Object.freeze([0.42, 0.48, 0.10]), understoryVariants: Object.freeze([0.66, 0.34]), floorVariants: Object.freeze([0.22, 0.40, 0.38]), moisture: 0.62, sunExposure: 0.25, elevation: 0.18, mistScale: 0.85 }),
  Object.freeze({ id: 'shaded-ravine', treeDensity: 1.22, understoryDensity: 1.48, floorDensity: 1.20, treeScale: 1.08, understoryScale: 1.24, floorScale: 1.12, clearingStrength: 0.04, treeVariants: Object.freeze([0.24, 0.64, 0.12]), understoryVariants: Object.freeze([0.80, 0.20]), floorVariants: Object.freeze([0.16, 0.48, 0.36]), moisture: 0.96, sunExposure: 0.12, elevation: 0.26, mistScale: 1.50 }),
  Object.freeze({ id: 'open-woodland', treeDensity: 0.72, understoryDensity: 0.98, floorDensity: 0.82, treeScale: 0.98, understoryScale: 1.02, floorScale: 0.92, clearingStrength: 0.94, treeVariants: Object.freeze([0.24, 0.68, 0.08]), understoryVariants: Object.freeze([0.44, 0.56]), floorVariants: Object.freeze([0.25, 0.38, 0.37]), moisture: 0.38, sunExposure: 0.95, elevation: 0.22, mistScale: 0.08 }),
  Object.freeze({ id: 'mountain-slope', treeDensity: 1.12, understoryDensity: 0.82, floorDensity: 1.34, treeScale: 0.96, understoryScale: 0.84, floorScale: 1.28, clearingStrength: 0.18, treeVariants: Object.freeze([0.82, 0.08, 0.10]), understoryVariants: Object.freeze([0.30, 0.70]), floorVariants: Object.freeze([0.48, 0.30, 0.22]), moisture: 0.26, sunExposure: 0.64, elevation: 0.92, mistScale: 0.50 }),
  Object.freeze({ id: 'regrowth', treeDensity: 1.12, understoryDensity: 1.52, floorDensity: 1.28, treeScale: 0.70, understoryScale: 1.18, floorScale: 1.08, clearingStrength: 0.38, treeVariants: Object.freeze([0.18, 0.74, 0.08]), understoryVariants: Object.freeze([0.72, 0.28]), floorVariants: Object.freeze([0.18, 0.44, 0.38]), moisture: 0.56, sunExposure: 0.78, elevation: 0.46, mistScale: 0.25 })
]);
const FOREST_PROFILE_LENGTH = 360;

function sampleForestProfile(distance) {
  const position = Math.max(0, distance) / FOREST_PROFILE_LENGTH;
  const zone = Math.floor(position);
  const from = FOREST_COMPOSITION_PROFILES[zone % FOREST_COMPOSITION_PROFILES.length];
  const to = FOREST_COMPOSITION_PROFILES[(zone + 1) % FOREST_COMPOSITION_PROFILES.length];
  const progress = position - zone;
  const transition = THREE.MathUtils.clamp((progress - 0.58) / 0.30, 0, 1);
  const blend = transition * transition * (3 - 2 * transition);
  const result = { fromId: from.id, toId: to.id, blend };
  for (const key of ['treeDensity','understoryDensity','floorDensity','treeScale','understoryScale','floorScale','clearingStrength','moisture','sunExposure','elevation','mistScale']) result[key] = THREE.MathUtils.lerp(from[key], to[key], blend);
  for (const key of ['treeVariants','understoryVariants','floorVariants']) result[key] = from[key].map((value,index)=>THREE.MathUtils.lerp(value,to[key][index],blend));
  return result;
}

function hash01(value) {
  let x = Math.imul(value | 0, 0x45d9f3b);
  x = Math.imul(x ^ (x >>> 16), 0x45d9f3b);
  x = (x ^ (x >>> 16)) >>> 0;
  return x / 4294967296;
}

function mergeParts(parts, fallbackColor) {
  const positions = [];
  const colors = [];
  const indices = [];
  let vertexOffset = 0;
  for (const part of parts) {
    const geometry = part.geometry;
    const rotation = new THREE.Euler(...(part.rotation || [0, 0, 0]));
    const matrix = new THREE.Matrix4().compose(
      new THREE.Vector3(...(part.position || [0, 0, 0])),
      new THREE.Quaternion().setFromEuler(rotation),
      new THREE.Vector3(...(part.scale || [1, 1, 1]))
    );
    geometry.applyMatrix4(matrix);
    const attribute = geometry.getAttribute('position');
    const color = new THREE.Color(part.color ?? fallbackColor);
    for (let i = 0; i < attribute.count; i++) {
      positions.push(attribute.getX(i), attribute.getY(i), attribute.getZ(i));
      colors.push(color.r, color.g, color.b);
    }
    if (geometry.index) {
      for (const index of geometry.index.array) indices.push(index + vertexOffset);
    } else {
      for (let i = 0; i < attribute.count; i++) indices.push(i + vertexOffset);
    }
    vertexOffset += attribute.count;
    geometry.dispose();
  }
  const result = new THREE.BufferGeometry();
  result.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  result.setAttribute('color', new THREE.Float32BufferAttribute(colors, 3));
  result.setIndex(indices);
  result.computeVertexNormals();
  result.computeBoundingBox();
  result.computeBoundingSphere();
  return result;
}

function createForestGeometry(id) {
  const parts = [];
  const cylinder = (top, bottom, height, segments = 6) =>
    new THREE.CylinderGeometry(top, bottom, height, segments);
  const cone = (radius, height, segments = 7) =>
    new THREE.ConeGeometry(radius, height, segments);
  const blob = () => new THREE.IcosahedronGeometry(1, 1);

  if (id === 'conifer') {
    parts.push({ geometry: cylinder(0.018, 0.035, 0.78, 5), position: [0, 0.39, 0], color: 0x79533d });
    for (let tier = 0; tier < 4; tier++) {
      const radius = 0.34 - tier * 0.055;
      const height = 0.40 - tier * 0.035;
      parts.push({
        geometry: cone(radius, height, 7),
        position: [0, 0.32 + tier * 0.19, 0],
        color: [0x285c43, 0x326d4d, 0x397852, 0x477f59][tier]
      });
    }
  } else if (id === 'broadleaf') {
    parts.push({ geometry: cylinder(0.025, 0.045, 0.72, 5), position: [0, 0.36, 0], color: 0x79533d });
    parts.push({ geometry: cylinder(0.012, 0.022, 0.40, 5), position: [-0.12, 0.68, 0], rotation: [0, 0, -0.34], color: 0x79533d });
    parts.push({ geometry: cylinder(0.012, 0.022, 0.36, 5), position: [0.13, 0.70, 0.02], rotation: [0, 0, 0.38], color: 0x79533d });
    parts.push({ geometry: blob(), position: [-0.16, 0.73, 0], scale: [0.31, 0.26, 0.30], color: 0x3d8055 });
    parts.push({ geometry: blob(), position: [0.16, 0.78, 0.02], scale: [0.30, 0.27, 0.31], color: 0x4b8d5c });
    parts.push({ geometry: blob(), position: [0, 0.88, -0.02], scale: [0.31, 0.27, 0.31], color: 0x5a9664 });
    parts.push({ geometry: blob(), position: [0, 0.65, 0.12], scale: [0.24, 0.22, 0.25], color: 0x36754e });
  } else if (id === 'snag') {
    parts.push({ geometry: cylinder(0.018, 0.045, 0.92, 5), position: [0, 0.46, 0], color: 0x76533f });
    parts.push({ geometry: cylinder(0.008, 0.018, 0.38, 5), position: [-0.10, 0.60, 0], rotation: [0, 0, -0.62], color: 0x76533f });
    parts.push({ geometry: cylinder(0.008, 0.018, 0.31, 5), position: [0.11, 0.73, 0.02], rotation: [0, 0, 0.60], color: 0x76533f });
    parts.push({ geometry: cone(0.07, 0.16, 5), position: [0, 0.95, 0], color: 0x9a765b });
  } else if (id === 'fern') {
    for (let frond = 0; frond < 7; frond++) {
      const angle = frond * Math.PI * 2 / 7;
      parts.push({
        geometry: cone(0.075, 0.66, 5),
        position: [Math.cos(angle) * 0.13, 0.31, Math.sin(angle) * 0.13],
        rotation: [Math.cos(angle) * 0.66, 0, -Math.sin(angle) * 0.66],
        color: frond % 2 ? 0x4e9663 : 0x6ba56c
      });
    }
    parts.push({ geometry: cone(0.10, 0.50, 5), position: [0, 0.25, 0], color: 0x397b52 });
  } else if (id === 'shrub') {
    parts.push({ geometry: blob(), position: [0, 0.30, 0], scale: [0.40, 0.28, 0.34], color: 0x477f54 });
    parts.push({ geometry: blob(), position: [-0.22, 0.25, 0.08], scale: [0.26, 0.22, 0.27], color: 0x5c965f });
    parts.push({ geometry: blob(), position: [0.20, 0.31, -0.06], scale: [0.27, 0.24, 0.28], color: 0x39734d });
  } else if (id === 'rock') {
    parts.push({ geometry: blob(), position: [0, 0.28, 0], scale: [0.48, 0.30, 0.42], color: 0x777f78 });
    parts.push({ geometry: blob(), position: [0.25, 0.18, 0.12], scale: [0.26, 0.18, 0.25], color: 0x92958a });
  } else if (id === 'fallen-log') {
    parts.push({ geometry: cylinder(0.09, 0.12, 0.92, 6), position: [0, 0.13, 0], rotation: [0, 0, Math.PI / 2], color: 0x77523a });
    parts.push({ geometry: cylinder(0.10, 0.10, 0.035, 6), position: [0.47, 0.13, 0], rotation: [0, 0, Math.PI / 2], color: 0xb78a5e });
  } else if (id === 'stump') {
    parts.push({ geometry: cylinder(0.10, 0.15, 0.42, 6), position: [0, 0.21, 0], color: 0x76513a });
    parts.push({ geometry: cylinder(0.15, 0.13, 0.035, 6), position: [0, 0.43, 0], color: 0xb58b61 });
  }

  const geometry = mergeParts(parts, 0x4b8057);
  const minY = geometry.boundingBox.min.y;
  if (Math.abs(minY) > 1e-4) geometry.translate(0, -minY, 0);
  geometry.computeBoundingBox();
  geometry.computeBoundingSphere();
  geometry.userData.forestArchetype = id;
  geometry.userData.baseAtZero = Math.abs(geometry.boundingBox.min.y) < 1e-5;
  return geometry;
}

function createLayerMesh(group, id, count) {
  const geometry = createForestGeometry(id);
  const material = new THREE.MeshStandardMaterial({
    color: 0xffffff,
    vertexColors: true,
    roughness: 1,
    flatShading: true
  });
  if (id === 'conifer' || id === 'broadleaf' || id === 'snag' || id === 'fern' || id === 'shrub') {
    material.userData.windTime = 0;
    material.onBeforeCompile = shader => {
      shader.uniforms.uForestWindTime = { value: material.userData.windTime };
      shader.vertexShader = shader.vertexShader.replace(
        '#include <common>',
        '#include <common>\nuniform float uForestWindTime;'
      ).replace(
        '#include <begin_vertex>',
        '#include <begin_vertex>\nfloat forestWindWeight = smoothstep(0.12, 0.92, position.y);\ntransformed.x += sin(uForestWindTime * 0.82 + position.y * 5.0 + position.z * 2.0) * forestWindWeight * 0.012;'
      );
      material.userData.shader = shader;
    };
    material.customProgramCacheKey = () => 'forest-foliage-wind-v1';
  }
  const mesh = new THREE.InstancedMesh(geometry, material, count);
  mesh.name = 'forest-' + id;
  mesh.frustumCulled = false;
  mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
  group.add(mesh);
  return { id, geometry, material, mesh };
}

export class ForestComposition {
  constructor(scene, getRoadPoint, ringLength = 3420) {
    if (!scene || typeof getRoadPoint !== 'function') {
      throw new TypeError('ForestComposition requires a scene and road-position resolver');
    }
    this.scene = scene;
    this.getRoadPoint = getRoadPoint;
    this.ringLength = Math.max(1, ringLength);
    this.routeSessionActive = false;
    this.group = new THREE.Group();
    this.group.name = 'forest-ecology-composition';
    this.group.visible = false;
    this.scene.add(this.group);
    this.dummy = new THREE.Object3D();
    this.distance = 0;
    this.profileOrigin = 0;
    this.windTime = 0;
    this.layers = {};
    for (const [name, definition] of Object.entries(LAYER_DEFINITIONS)) {
      const count = definition.stations * 2;
      const meshes = definition.variants.map(id => createLayerMesh(this.group, id, count));
      this.layers[name] = {
        ...definition,
        name,
        meshes,
        slots: Array.from({ length: definition.stations }, (_, slot) => ({
          slot, z: 60 + slot * (this.ringLength / definition.stations), generation: 0
        })),
        nextIndex: 0,
        instanceCount: count
      };
    }
    const mistGeometry = new THREE.SphereGeometry(1, 8, 6);
    const mistMaterial = new THREE.MeshBasicMaterial({
      color: 0xc9d9d0, transparent: true, opacity: 0.105,
      depthWrite: false, side: THREE.DoubleSide
    });
    this.mist = new THREE.InstancedMesh(mistGeometry, mistMaterial, 24);
    this.mist.name = 'forest-morning-valley-mist';
    this.mist.frustumCulled = false;
    this.mist.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    this.group.add(this.mist);
    this.mistSlots = Array.from({ length: 12 }, (_, slot) => ({
      slot, z: 130 + slot * 285, generation: 0
    }));
    this.mistNextIndex = 0;
    this.reset(0);
  }

  getCompositionProfile(distance) {
    return sampleForestProfile(Math.max(0, distance - this.profileOrigin));
  }

  updateLayerSlot(layer, slot) {
    const definition = layer;
    const profile = this.getCompositionProfile(slot.z);
    const environmentWeight = THREE.MathUtils.clamp(this.environmentWeightAt?.(slot.z) ?? 1, 0, 1);
    const road = this.getRoadPoint(slot.z);
    const needsNeighborSamples = !Number.isFinite(road.heading) ||
      !Number.isFinite(road.curvature) || !Number.isFinite(road.grade) ||
      !Number.isFinite(road.lateralX) || !Number.isFinite(road.lateralZ);
    const previous = needsNeighborSamples ? this.getRoadPoint(slot.z - 3) : null;
    const next = needsNeighborSamples ? this.getRoadPoint(slot.z + 3) : null;
    const yaw = Number.isFinite(road.heading)
      ? road.heading
      : Math.atan2(next.x - previous.x, next.z - previous.z);
    const curvature = Number.isFinite(road.curvature)
      ? road.curvature
      : Math.atan2(
        Math.sin(Math.atan2(next.x - road.x, next.z - road.z) -
          Math.atan2(road.x - previous.x, road.z - previous.z)),
        Math.cos(Math.atan2(next.x - road.x, next.z - road.z) -
          Math.atan2(road.x - previous.x, road.z - previous.z))
      ) / 3;
    const turnStrength = THREE.MathUtils.clamp(Math.abs(curvature) * 24, 0, 1);
    const outsideTurnSide = curvature > 0 ? -1 : 1;
    const normalX = Number.isFinite(road.lateralX) ? road.lateralX : Math.cos(yaw);
    const normalZ = Number.isFinite(road.lateralZ) ? road.lateralZ : -Math.sin(yaw);
    for (let sideIndex = 0; sideIndex < 2; sideIndex++) {
      const side = sideIndex === 0 ? -1 : 1;
      const seed = slot.slot * 977 + slot.generation * 7919 +
        definition.seed + sideIndex * 104729;
      const clusterWave = (Math.sin((slot.z + side * 71) * 0.009 + definition.phase) + 1) * 0.5;
      const clearingWave = (Math.sin((slot.z + side * 67) * 0.021 + definition.phase * 1.7) + 1) * 0.5;
      const clearingProgress = THREE.MathUtils.clamp((clearingWave - 0.22) / 0.56, 0, 1);
      const clearingCluster = clearingProgress * clearingProgress * (3 - 2 * clearingProgress);
      const roadElevation = THREE.MathUtils.clamp((road.y + 2) / 4, 0, 1);
      const grade = Math.abs(Number.isFinite(road.grade) ? road.grade : (next.y - previous.y) / 6);
      // Local noise breaks up each authored profile while broad profile zones
      // establish recognizable old-growth, ravine, clearing, slope and regrowth.
      const moistureZone = Math.floor(slot.z / 280);
      const moistureNoise = hash01(moistureZone * 7919 + sideIndex * 104729 + 0x4d21);
      const moisture = THREE.MathUtils.lerp(moistureNoise, profile.moisture, 0.62);
      const exposureZone = Math.floor(slot.z / 430);
      const exposureNoise = hash01(exposureZone * 3571 + sideIndex * 65537 + 0x2a17);
      const sunExposure = THREE.MathUtils.lerp(exposureNoise, profile.sunExposure, 0.62);
      const elevation = THREE.MathUtils.lerp(roadElevation, profile.elevation, 0.38);
      const profileKey = definition.profileKey || definition.name;
      // Profile fields use singular "tree" while the placement layer is named "trees".
      const profileField = profileKey === 'trees' ? 'tree' : profileKey;
      const profileDensity = profile[profileField + 'Density'];
      const curveDensity = side === outsideTurnSide
        ? 1 + turnStrength * 0.16
        : 1 - turnStrength * 0.18;
      const clearingMultiplier = profileKey === 'trees'
        ? 1 - profile.clearingStrength * (1 - clearingCluster) * 0.94
        : definition.name === 'understory'
          ? 1 - profile.clearingStrength * (1 - clearingCluster) * 0.24 : 1;
      const localDensity = definition.density * profileDensity * environmentWeight * (0.58 + clusterWave * 0.62) *
        curveDensity * clearingMultiplier *
        (definition.name === 'understory' ? 0.88 + moisture * 0.24 :
          definition.name === 'floor' ? 0.90 + grade * 0.35 : 1);
      const active = hash01(seed + 11) < localDensity;
      let weights;
      if (profileKey === 'trees') {
        weights = [profile.treeVariants[0] * (0.92 + elevation * 0.18), profile.treeVariants[1] * (0.92 + moisture * 0.14), profile.treeVariants[2] * (0.86 + grade * 0.42)];
      } else if (definition.name === 'understory') {
        weights = [profile.understoryVariants[0] * (0.90 + moisture * 0.18), profile.understoryVariants[1] * (0.90 + (1 - moisture) * 0.18)];
      } else {
        weights = [profile.floorVariants[0] * (0.90 + grade * 0.30), profile.floorVariants[1] * (0.92 + moisture * 0.12), profile.floorVariants[2] * (0.92 + (1 - moisture) * 0.12)];
      }
      const weightTotal = weights.reduce((sum, weight) => sum + weight, 0);
      let variantRoll = hash01(seed + 23) * weightTotal;
      let variantIndex = weights.length - 1;
      for (let candidate = 0; candidate < weights.length; candidate++) {
        variantRoll -= weights[candidate];
        if (variantRoll <= 0) {
          variantIndex = candidate;
          break;
        }
      }
      const profileScale = profile[profileField + 'Scale'];
      const size = (definition.size[0] +
        hash01(seed + 37) * (definition.size[1] - definition.size[0])) * profileScale;
      const offset = definition.offset[0] +
        hash01(seed + 53) * (definition.offset[1] - definition.offset[0]);
      const terrainPoint = this.getRoadPoint(slot.z, side * offset);
      const worldX = Number.isFinite(terrainPoint.x)
        ? terrainPoint.x : road.x + side * normalX * offset;
      const worldZ = Number.isFinite(terrainPoint.z)
        ? terrainPoint.z : road.z + side * normalZ * offset;
      const groundY = (Number.isFinite(terrainPoint.y) ? terrainPoint.y : road.y) +
        (definition.name === 'trees' ? 0 : 0.025);
      const instanceIndex = slot.slot * 2 + sideIndex;
      for (let variant = 0; variant < definition.meshes.length; variant++) {
        const entry = definition.meshes[variant];
        const visible = active && variant === variantIndex;
        const rotation = hash01(seed + 71) * Math.PI * 2 + yaw;
        this.dummy.position.set(visible ? worldX : 0, visible ? groundY : 0, visible ? worldZ : 0);
        this.dummy.rotation.set(0, rotation, 0);
        if (!visible) {
          this.dummy.scale.setScalar(HIDDEN_SCALE);
        } else if (profileKey === 'trees') {
          const height = size;
          const widthFactor = definition.name === 'backgroundTrees' ? 0.58 : 0.50;
          const widthRange = definition.name === 'backgroundTrees' ? 0.14 : 0.14;
          const width = height * (widthFactor + hash01(seed + 83) * widthRange);
          this.dummy.scale.set(width, height, width);
        } else {
          this.dummy.scale.setScalar(size);
        }
        this.dummy.updateMatrix();
        entry.mesh.setMatrixAt(instanceIndex, this.dummy.matrix);
        if (visible) {
          const tint = 0.88 + hash01(seed + 97) * 0.20;
          entry.mesh.setColorAt(instanceIndex, new THREE.Color(tint, tint, tint));
        }
      }
    }
  }

  updateLayer(layer, distance, force = false) {
    let changed = false;
    if (force) {
      for (const slot of layer.slots) {
        slot.z = distance + (this.routeSessionActive ? CONFIG.ROAD.FOG_FAR : 60) + slot.slot * (this.ringLength / layer.stations);
        slot.generation = Math.floor(distance / this.ringLength);
        this.updateLayerSlot(layer, slot);
      }
      layer.nextIndex = 0;
      changed = true;
    } else {
      let processed = 0;
      while (processed < layer.slots.length) {
        const slot = layer.slots[layer.nextIndex];
        if (slot.z >= distance - 100) break;
        do {
          slot.z += this.ringLength;
          slot.generation++;
        } while (slot.z < distance - 100);
        this.updateLayerSlot(layer, slot);
        layer.nextIndex = (layer.nextIndex + 1) % layer.slots.length;
        processed++;
        changed = true;
      }
    }
    if (changed) {
      for (const entry of layer.meshes) {
        entry.mesh.instanceMatrix.needsUpdate = true;
        if (entry.mesh.instanceColor) entry.mesh.instanceColor.needsUpdate = true;
      }
    }
  }

  updateMistSlot(slot) {
    const road = this.getRoadPoint(slot.z);
    const side = slot.slot % 2 ? 1 : -1;
    const seed = slot.slot * 811 + slot.generation * 3571 + 0x6f19;
    const profile = this.getCompositionProfile(slot.z);
    const environmentWeight = THREE.MathUtils.clamp(this.environmentWeightAt?.(slot.z) ?? 1, 0, 1);
    const offset = 48 + hash01(seed + 1) * 38;
    const mistPoint = this.getRoadPoint(slot.z, side * offset);
    let yaw = Number.isFinite(mistPoint.heading) ? mistPoint.heading : road.heading;
    if (!Number.isFinite(yaw)) {
      const previous = this.getRoadPoint(slot.z - 3);
      const next = this.getRoadPoint(slot.z + 3);
      yaw = Math.atan2(next.x - previous.x, next.z - previous.z);
    }
    this.dummy.position.set(
      mistPoint.x,
      mistPoint.y + 2.2 + hash01(seed + 2) * 1.5,
      mistPoint.z
    );
    this.dummy.rotation.set(0, yaw, 0);
    this.dummy.scale.set((24 + hash01(seed + 3) * 18) * profile.mistScale * environmentWeight, 1.8, (7 + hash01(seed + 4) * 5) * profile.mistScale * environmentWeight);
    this.dummy.updateMatrix();
    this.mist.setMatrixAt(slot.slot * 2, this.dummy.matrix);
    this.dummy.position.x += mistPoint.lateralX * side * 18;
    this.dummy.position.y += mistPoint.lateralY * side * 18;
    this.dummy.position.z += mistPoint.lateralZ * side * 18;
    this.dummy.scale.set((18 + hash01(seed + 5) * 13) * profile.mistScale * environmentWeight, 1.4, (6 + hash01(seed + 6) * 4) * profile.mistScale * environmentWeight);
    this.dummy.updateMatrix();
    this.mist.setMatrixAt(slot.slot * 2 + 1, this.dummy.matrix);
  }

  updateMist(distance, force = false) {
    let changed = false;
    if (force) {
      for (const slot of this.mistSlots) {
        slot.z = distance + (this.routeSessionActive ? CONFIG.ROAD.FOG_FAR : 150) + slot.slot * (this.routeSessionActive ? this.ringLength / this.mistSlots.length : 285);
        slot.generation = Math.floor(distance / this.ringLength);
        this.updateMistSlot(slot);
      }
      this.mistNextIndex = 0;
      changed = true;
    } else {
      let processed = 0;
      while (processed < this.mistSlots.length) {
        const slot = this.mistSlots[this.mistNextIndex];
        if (slot.z >= distance - 100) break;
        do {
          slot.z += this.ringLength;
          slot.generation++;
        } while (slot.z < distance - 100);
        this.updateMistSlot(slot);
        this.mistNextIndex = (this.mistNextIndex + 1) % this.mistSlots.length;
        processed++;
        changed = true;
      }
    }
    if (changed) this.mist.instanceMatrix.needsUpdate = true;
  }

  reset(distance = 0) {
    this.distance = distance;
    this.profileOrigin = distance;
    for (const layer of Object.values(this.layers)) this.updateLayer(layer, distance, true);
    this.updateMist(distance, true);
  }

  update(distance) {
    const previousDistance = this.distance;
    const resetRing = distance < previousDistance ||
      distance - previousDistance > this.ringLength;
    if (distance < previousDistance) this.profileOrigin = distance;
    this.distance = distance;
    this.windTime += 1 / 60;
    for (const layer of Object.values(this.layers)) this.updateLayer(layer, distance, resetRing);
    this.updateMist(distance, resetRing);
    for (const name of ['trees', 'understory']) {
      for (const entry of this.layers[name].meshes) {
        entry.material.userData.windTime = this.windTime;
        if (entry.material.userData.shader) {
          entry.material.userData.shader.uniforms.uForestWindTime.value = this.windTime;
        }
      }
    }
  }

  refreshRoadAlignment() {
    for (const layer of Object.values(this.layers)) {
      for (const slot of layer.slots) this.updateLayerSlot(layer, slot);
      for (const entry of layer.meshes) {
        entry.mesh.instanceMatrix.needsUpdate = true;
        if (entry.mesh.instanceColor) entry.mesh.instanceColor.needsUpdate = true;
      }
    }
    for (const slot of this.mistSlots) this.updateMistSlot(slot);
    this.mist.instanceMatrix.needsUpdate = true;
  }

  dispose() {
    this.scene.remove(this.group);
    for (const layer of Object.values(this.layers)) {
      for (const entry of layer.meshes) {
        this.group.remove(entry.mesh);
        entry.mesh.dispose();
        entry.geometry.dispose();
        entry.material.dispose();
      }
    }
    this.group.remove(this.mist);
    this.mist.dispose();
    this.mist.geometry.dispose();
    this.mist.material.dispose();
  }
}
