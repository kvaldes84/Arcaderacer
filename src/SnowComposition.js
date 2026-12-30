import * as THREE from '../vendor/three.module.js';
import { CONFIG } from './config.js';
import { SnowWeatherSystem } from './SnowWeatherSystem.js';

const PROFILE_LENGTH = 560;
const LAKE_SLOT_COUNT = 40;
const ROAD_EDGE = CONFIG.ROAD.BARRIER_CENTER + CONFIG.ROAD.BARRIER_THICKNESS / 2;
const ROAD_CLEARANCE = 4.5;
const HIDDEN_SCALE = 0.001;

export const SNOW_COMPOSITION_PROFILES = Object.freeze([
  Object.freeze({
    id: 'alpine-conifer-forest',
    trees: [.62, .30, .08], understory: [.42, .38, .20], snow: [.72, .20, .08], geology: [.50, .38, .12],
    treesDensity: 1.04, understoryDensity: .92, snowDensity: .84, geologyDensity: .42, lakeDensity: 0,
    scale: 1.0, geologyOffset: [92, 158], windExposure: .34, bankDensity: .84
  }),
  Object.freeze({
    id: 'subalpine-meadow',
    trees: [.30, .42, .28], understory: [.26, .54, .20], snow: [.78, .16, .06], geology: [.30, .55, .15],
    treesDensity: .58, understoryDensity: .74, snowDensity: 1.16, geologyDensity: .52, lakeDensity: 0,
    scale: .94, geologyOffset: [100, 174], windExposure: .58, bankDensity: .90
  }),
  Object.freeze({
    id: 'glacial-moraine',
    trees: [.12, .20, .68], understory: [.12, .22, .66], snow: [.30, .26, .44], geology: [.12, .52, .36],
    treesDensity: .36, understoryDensity: .42, snowDensity: .82, geologyDensity: .98, lakeDensity: 0,
    scale: 1.12, geologyOffset: [78, 142], windExposure: .86, bankDensity: .95
  }),
  Object.freeze({
    id: 'frozen-lake-basin',
    trees: [.26, .38, .36], understory: [.25, .55, .20], snow: [.86, .10, .04], geology: [.20, .24, .56],
    treesDensity: .48, understoryDensity: .54, snowDensity: 1.20, geologyDensity: .38, lakeDensity: 1,
    scale: .98, geologyOffset: [118, 190], windExposure: .94, bankDensity: .98
  }),
  Object.freeze({
    id: 'wind-scoured-ridge',
    trees: [.10, .20, .70], understory: [.12, .18, .70], snow: [.40, .44, .16], geology: [.10, .54, .36],
    treesDensity: .28, understoryDensity: .36, snowDensity: 1.02, geologyDensity: .88, lakeDensity: 0,
    scale: 1.06, geologyOffset: [72, 138], windExposure: 1, bankDensity: .96
  })
]);

const LAYERS = Object.freeze({
  trees: Object.freeze({ key: 'trees', stations: 180, offset: [32, 72], size: [16, 27], variants: ['spruce', 'fir', 'snag'], seed: 0x19d31 }),
  understory: Object.freeze({ key: 'understory', stations: 220, offset: [19, 38], size: [3.0, 6.2], variants: ['dwarf-pine', 'shrub', 'snow-rock'], seed: 0x2ae42 }),
  snow: Object.freeze({ key: 'snow', stations: 200, offset: [23, 48], size: [5.5, 10.5], variants: ['drift', 'wind-drift', 'ice-slab'], seed: 0x3bf53 }),
  geology: Object.freeze({ key: 'geology', stations: 110, offset: [84, 158], size: [17, 30], variants: ['moraine', 'ice-spire', 'boulder'], seed: 0x4c064 })
});

const hash = value => {
  let x = Math.imul(value | 0, 0x45d9f3b);
  x = Math.imul(x ^ (x >>> 16), 0x45d9f3b);
  return ((x ^ (x >>> 16)) >>> 0) / 4294967296;
};

function mergeParts(parts) {
  const positions = [];
  const colors = [];
  const indices = [];
  let vertexOffset = 0;
  let baseSupportRadius = 0;
  for (const part of parts) {
    baseSupportRadius = Math.max(baseSupportRadius, part.geometry.userData.baseSupportRadius || 0);
    const geometry = part.geometry;
    const matrix = new THREE.Matrix4().compose(
      new THREE.Vector3(...(part.position || [0, 0, 0])),
      new THREE.Quaternion().setFromEuler(new THREE.Euler(...(part.rotation || [0, 0, 0]))),
      new THREE.Vector3(...(part.scale || [1, 1, 1]))
    );
    geometry.applyMatrix4(matrix);
    const attribute = geometry.getAttribute('position');
    const color = new THREE.Color(part.color);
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
  result.userData.baseAtZero = Math.abs(result.boundingBox.min.y) < 1e-5;
  result.userData.baseSupportRadius = baseSupportRadius;
  result.userData.horizontalRadius = Math.max(
    Math.abs(result.boundingBox.min.x), Math.abs(result.boundingBox.max.x),
    Math.abs(result.boundingBox.min.z), Math.abs(result.boundingBox.max.z)
  );
  return result;
}

function makeRockGeometry(kind) {
  const ringsByKind = {
    moraine: [[0, .86], [.10, 1], [.34, .90], [.62, .66], [.84, .30], [.92, .04]],
    ice: [[0, .82], [.12, 1], [.32, .72], [.58, .44], [.82, .16], [1, .015]],
    boulder: [[0, .84], [.08, 1], [.30, .96], [.62, .72], [.86, .30], [.90, .025]]
  };
  const rings = ringsByKind[kind];
  const sides = 7;
  const positions = [];
  const indices = [];
  for (let ring = 0; ring < rings.length; ring++) {
    const [y, radius] = rings[ring];
    for (let side = 0; side < sides; side++) {
      const angle = side / sides * Math.PI * 2;
      const irregular = 1 + (hash(ring * 43 + side * 29 + kind.length * 17) - .5) * .18;
      positions.push(Math.cos(angle) * radius * irregular, y, Math.sin(angle) * radius * irregular);
    }
  }
  for (let ring = 0; ring < rings.length - 1; ring++) {
    for (let side = 0; side < sides; side++) {
      const a = ring * sides + side;
      const b = ring * sides + (side + 1) % sides;
      const c = (ring + 1) * sides + side;
      const d = (ring + 1) * sides + (side + 1) % sides;
      indices.push(a, c, b, b, c, d);
    }
  }
  const center = positions.length / 3;
  positions.push(0, 0, 0);
  for (let side = 0; side < sides; side++) indices.push(center, side, (side + 1) % sides);
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geometry.setIndex(indices);
  geometry.computeVertexNormals();
  geometry.computeBoundingBox();
  geometry.computeBoundingSphere();
  geometry.userData.baseSupportRadius = .82;
  return geometry;
}

function makeSnowGeometry(id) {
  const parts = [];
  const add = (geometry, position, scale, color, rotation = [0, 0, 0]) =>
    parts.push({ geometry, position, scale, color, rotation });
  const cylinder = (top, bottom, height, segments = 6) => new THREE.CylinderGeometry(top, bottom, height, segments);
  const cone = (radius, height, segments = 7) => new THREE.ConeGeometry(radius, height, segments);
  const sphere = () => new THREE.IcosahedronGeometry(1, 1);

  if (id === 'spruce' || id === 'fir') {
    add(cylinder(.035, .065, .86, 5), [0, .43, 0], [1, 1, 1], 0x765b49);
    const tiers = id === 'spruce'
      ? [[.27, .38, .48], [.48, .31, .42], [.68, .22, .34]]
      : [[.25, .44, .48], [.45, .38, .44], [.64, .31, .39], [.81, .20, .30]];
    for (let i = 0; i < tiers.length; i++) {
      const [y, radius, height] = tiers[i];
      add(cone(radius, height, 7), [0, y + height * .42, 0], [1, 1, 1],
        i % 2 ? 0x315f58 : 0x3d7166);
      add(cone(radius * .66, height * .38, 7), [0, y + height * .72, 0], [1, 1, 1],
        i % 2 ? 0xeaf1f1 : 0xf7f8f5);
    }
  } else if (id === 'snag') {
    add(cylinder(.045, .085, .92, 5), [0, .46, 0], [1, 1, 1], 0x746052);
    for (const [x, y, z, rz] of [[.14, .55, 0, -.62], [-.12, .70, .02, .58], [.08, .78, -.04, -.45]]) {
      add(cylinder(.018, .035, .34, 4), [x, y, z], [1, 1, 1], 0x806b58, [0, 0, rz]);
    }
  } else if (id === 'dwarf-pine') {
    add(cylinder(.035, .06, .24, 5), [0, .12, 0], [1, 1, 1], 0x755844);
    add(cone(.42, .64, 7), [0, .34, 0], [1, 1, 1], 0x3c6a5c);
    add(cone(.30, .22, 7), [0, .48, 0], [1, 1, 1], 0xe8efed);
  } else if (id === 'shrub') {
    add(sphere(), [-.18, .22, 0], [.30, .22, .27], 0x6c877b);
    add(sphere(), [.16, .20, .08], [.28, .19, .25], 0x82998d);
    add(sphere(), [0, .24, -.14], [.24, .23, .22], 0x9aaea5);
  } else if (id === 'snow-rock') {
    add(makeRockGeometry('boulder'), [0, 0, 0], [.58, .42, .54], 0x879ca6);
    add(sphere(), [.10, .23, -.04], [.32, .15, .28], 0xf0f4f4);
  } else if (id === 'drift') {
    add(new THREE.BoxGeometry(1.25, .04, .76), [0, .02, 0], [1, 1, 1], 0xe8eff1);
    add(sphere(), [-.12, .24, 0], [.88, .20, .58], 0xe8eff1);
    add(sphere(), [.38, .18, .12], [.50, .14, .44], 0xf5f7f6);
  } else if (id === 'wind-drift') {
    add(sphere(), [0, .15, 0], [1, .15, .48], 0xd9e5e9);
    add(sphere(), [.12, .22, -.08], [.72, .17, .40], 0xf2f5f5);
  } else if (id === 'ice-slab') {
    add(new THREE.BoxGeometry(1, .22, .62), [0, .11, 0], [1, 1, 1], 0x8eb6c5);
    add(new THREE.BoxGeometry(.82, .08, .52), [.04, .25, .01], [1, 1, 1], 0xc5dce3, [0, .08, -.035]);
  } else if (id === 'moraine' || id === 'ice-spire' || id === 'boulder') {
    const kind = id === 'moraine' ? 'moraine' : id === 'ice-spire' ? 'ice' : 'boulder';
    add(makeRockGeometry(kind), [0, 0, 0], [1, 1, 1],
      id === 'ice-spire' ? 0x8fb9c9 : id === 'moraine' ? 0x6e8290 : 0x788b92);
    if (id === 'ice-spire') {
      add(cone(.25, .46, 6), [.04, .70, 0], [.78, .72, .78], 0xd8e9ed);
    } else if (id === 'moraine') {
      add(makeRockGeometry('boulder'), [.30, .04, .08], [.54, .54, .52], 0x91a3a8);
      add(sphere(), [-.12, .34, .04], [.34, .16, .30], 0xe0e9eb);
    } else {
      add(sphere(), [.20, .28, -.06], [.42, .20, .36], 0x9aabb0);
    }
  }

  const geometry = mergeParts(parts);
  geometry.userData.baseAtZero = Math.abs(geometry.boundingBox.min.y) < 1e-4;
  return {
    geometry,
    material: new THREE.MeshStandardMaterial({
      color: 0xffffff, vertexColors: true, roughness: id === 'ice-slab' || id === 'ice-spire' ? .62 : .94,
      metalness: id === 'ice-slab' || id === 'ice-spire' ? .12 : .015, flatShading: true
    })
  };
}

function makePlowBankGeometry() {
  const longitudinalRows = 9;
  const crossSection = [-.5, -.40, -.25, -.08, .12, .31, .43, .5];
  const heightProfile = [0, .30, .67, .94, 1, .73, .34, 0];
  const positions = [];
  const colors = [];
  const indices = [];
  for (let row = 0; row <= longitudinalRows; row++) {
    const z = row / longitudinalRows - .5;
    const longitudinalVariation = .82 + .18 * Math.sin(row * 1.71 + .6) +
      .07 * Math.sin(row * 3.13);
    const endTaper = Math.min(1, row / 2, (longitudinalRows - row) / 2);
    for (let section = 0; section < crossSection.length; section++) {
      const x = crossSection[section];
      const edge = section === 0 || section === crossSection.length - 1;
      const localVariation = 1 + .06 * Math.sin(row * 2.37 + section * 1.91);
      const y = edge ? 0 : heightProfile[section] * longitudinalVariation * localVariation * endTaper;
      positions.push(x, y, z);
      const snowTop = THREE.MathUtils.clamp(y * 1.35, 0, 1);
      colors.push(.75 + snowTop * .20, .77 + snowTop * .20, .78 + snowTop * .21);
    }
  }
  const stride = crossSection.length;
  for (let row = 0; row < longitudinalRows; row++) {
    for (let section = 0; section < stride - 1; section++) {
      const a = row * stride + section;
      const b = a + 1;
      const c = (row + 1) * stride + section;
      const d = c + 1;
      indices.push(a, c, b, b, c, d);
    }
  }
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geometry.setAttribute('color', new THREE.Float32BufferAttribute(colors, 3));
  geometry.setIndex(indices);
  geometry.computeVertexNormals();
  geometry.computeBoundingBox();
  geometry.computeBoundingSphere();
  geometry.userData.baseAtZero = Math.abs(geometry.boundingBox.min.y) < 1e-5;
  geometry.userData.horizontalRadius = .5;
  return geometry;
}

function sampleProfile(distance) {
  const position = Math.max(0, distance) / PROFILE_LENGTH;
  const zone = Math.floor(position);
  const from = SNOW_COMPOSITION_PROFILES[zone % SNOW_COMPOSITION_PROFILES.length];
  const to = SNOW_COMPOSITION_PROFILES[(zone + 1) % SNOW_COMPOSITION_PROFILES.length];
  const progress = position - zone;
  const t = THREE.MathUtils.clamp((progress - .64) / .28, 0, 1);
  const blend = t * t * (3 - 2 * t);
  const result = {
    fromId: from.id, toId: to.id, blend,
    scale: THREE.MathUtils.lerp(from.scale, to.scale, blend),
    geologyOffset: [
      THREE.MathUtils.lerp(from.geologyOffset[0], to.geologyOffset[0], blend),
      THREE.MathUtils.lerp(from.geologyOffset[1], to.geologyOffset[1], blend)
    ]
  };
  result.lakeDensity = THREE.MathUtils.lerp(from.lakeDensity, to.lakeDensity, blend);
  result.windExposure = THREE.MathUtils.lerp(from.windExposure, to.windExposure, blend);
  result.bankDensity = THREE.MathUtils.lerp(from.bankDensity, to.bankDensity, blend);
  for (const key of ['trees', 'understory', 'snow', 'geology']) {
    result[key] = from[key].map((value, index) => THREE.MathUtils.lerp(value, to[key][index], blend));
    result[key + 'Density'] = THREE.MathUtils.lerp(from[key + 'Density'], to[key + 'Density'], blend);
  }
  return result;
}

export class SnowComposition {
  constructor(scene, getRoadPoint, ringLength = 3420) {
    if (!scene || typeof getRoadPoint !== 'function') {
      throw new TypeError('SnowComposition requires a scene and road-point resolver');
    }
    this.scene = scene;
    this.getRoadPoint = getRoadPoint;
    this.ringLength = Math.max(1, ringLength);
    this.routeSessionActive = false;
    this.group = new THREE.Group();
    this.group.name = 'snow-regional-composition';
    this.group.visible = false;
    scene.add(this.group);
    this.dummy = new THREE.Object3D();
    this.frameLateral = new THREE.Vector3();
    this.frameUp = new THREE.Vector3();
    this.frameTangent = new THREE.Vector3();
    this.frameMatrix = new THREE.Matrix4();
    this.layers = {};
    this.lakeGeometry = new THREE.BoxGeometry(1, .025, 1);
    this.lakeMaterial = new THREE.MeshStandardMaterial({
      color: 0x789eaf, roughness: .28, metalness: .08, flatShading: true
    });
    this.lakeMesh = new THREE.InstancedMesh(this.lakeGeometry, this.lakeMaterial, LAKE_SLOT_COUNT);
    this.lakeMesh.name = 'snow-frozen-lake-surfaces';
    this.lakeMesh.frustumCulled = false;
    this.lakeMesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    this.group.add(this.lakeMesh);
    this.lakeRimGeometry = new THREE.BoxGeometry(2.4, .38, 1);
    this.lakeRimMaterial = new THREE.MeshStandardMaterial({ color: 0xe7eff0, roughness: .96, flatShading: true });
    this.lakeRimMesh = new THREE.InstancedMesh(this.lakeRimGeometry, this.lakeRimMaterial, LAKE_SLOT_COUNT);
    this.lakeRimMesh.name = 'snow-frozen-lake-shoreline';
    this.lakeRimMesh.frustumCulled = false;
    this.lakeRimMesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    this.group.add(this.lakeRimMesh);
    this.lakeSlots = Array.from({ length: LAKE_SLOT_COUNT }, (_, slot) => ({ slot, z: 0, generation: 0 }));
    this.nextLakeIndex = 0;
    this.bankGeometry = makePlowBankGeometry();
    this.bankMaterial = new THREE.MeshStandardMaterial({
      color: 0xffffff, vertexColors: true, roughness: .97, flatShading: true,
      side: THREE.DoubleSide
    });
    this.bankMesh = new THREE.InstancedMesh(this.bankGeometry, this.bankMaterial, 160 * 2);
    this.bankMesh.name = 'snow-plow-roadside-windrows';
    this.bankMesh.frustumCulled = false;
    this.bankMesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    this.group.add(this.bankMesh);
    this.bankSlots = Array.from({ length: 160 }, (_, slot) => ({ slot, z: 0, generation: 0 }));
    this.nextBankIndex = 0;
    this.distance = 0;
    this.origin = 0;
    this.weather = new SnowWeatherSystem(this.group, this.getRoadPoint,
      distance => this.getWindExposure(distance));

    for (const [name, definition] of Object.entries(LAYERS)) {
      const meshes = definition.variants.map(id => {
        const entry = makeSnowGeometry(id);
        const mesh = new THREE.InstancedMesh(entry.geometry, entry.material, definition.stations * 2);
        mesh.name = 'snow-' + id;
        mesh.frustumCulled = false;
        mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
        this.group.add(mesh);
        return { ...entry, id, mesh };
      });
      this.layers[name] = {
        ...definition, meshes,
        slots: Array.from({ length: definition.stations }, (_, slot) => ({ slot, z: 0, generation: 0 })),
        next: 0
      };
    }
    this.reset(0);
  }

  getCompositionProfile(distance) {
    return sampleProfile(Math.max(0, distance - this.origin));
  }

  getWindExposure(distance) {
    const position = Math.max(0, distance - this.origin) / PROFILE_LENGTH;
    const zone = Math.floor(position);
    const from = SNOW_COMPOSITION_PROFILES[zone % SNOW_COMPOSITION_PROFILES.length];
    const to = SNOW_COMPOSITION_PROFILES[(zone + 1) % SNOW_COMPOSITION_PROFILES.length];
    const progress = position - zone;
    const t = THREE.MathUtils.clamp((progress - .64) / .28, 0, 1);
    const blend = t * t * (3 - 2 * t);
    return THREE.MathUtils.lerp(from.windExposure, to.windExposure, blend);
  }

  choose(weights, value) {
    let pick = value * weights.reduce((sum, weight) => sum + weight, 0);
    for (let i = 0; i < weights.length; i++) {
      pick -= weights[i];
      if (pick <= 0) return i;
    }
    return weights.length - 1;
  }

  place(layer, slot) {
    const profile = this.getCompositionProfile(slot.z);
    const seed = slot.slot * 977 + slot.generation * 7919 + layer.seed;
    let fallbackYaw = 0;
    let fallbackYawResolved = false;

    for (let sideIndex = 0; sideIndex < 2; sideIndex++) {
      const side = sideIndex ? 1 : -1;
      const randomSeed = seed + sideIndex * 104729;
      const key = layer.key;
      const weights = profile[key];
      const density = profile[key + 'Density'];
      const environmentWeight = THREE.MathUtils.clamp(this.environmentWeightAt?.(slot.z) ?? 1, 0, 1);
      const cluster = .62 + .52 * (Math.sin((slot.z + side * 83) * .008 + layer.seed * .0001) + 1) * .5;
      const active = hash(randomSeed + 11) < density * cluster * environmentWeight;
      const variantIndex = this.choose(weights, hash(randomSeed + 23));
      const variant = layer.variants[variantIndex];
      const baseSize = layer.size[0] + hash(randomSeed + 37) * (layer.size[1] - layer.size[0]);
      const size = baseSize * profile.scale * (.88 + hash(randomSeed + 41) * .24);
      const entry = layer.meshes[variantIndex];
      const footprint = entry.geometry.userData.horizontalRadius * size;
      const offsetRange = key === 'geology' ? profile.geologyOffset : layer.offset;
      const requestedOffset = offsetRange[0] + hash(randomSeed + 53) * (offsetRange[1] - offsetRange[0]);
      const safeOffset = Math.max(requestedOffset, ROAD_EDGE + ROAD_CLEARANCE + footprint);
      const point = this.getRoadPoint(slot.z, side * safeOffset);
      const x = Number.isFinite(point.x) ? point.x : 0;
      const z = Number.isFinite(point.z) ? point.z : slot.z;
      const y = (Number.isFinite(point.y) ? point.y : 0) + .025;
      const index = slot.slot * 2 + sideIndex;

      for (let meshIndex = 0; meshIndex < layer.meshes.length; meshIndex++) {
        const meshEntry = layer.meshes[meshIndex];
        const visible = active && meshIndex === variantIndex;
        this.dummy.position.set(visible ? x : 0, visible ? y : 0, visible ? z : 0);
        let roadYaw = point.heading;
        if (!Number.isFinite(roadYaw)) {
          if (!fallbackYawResolved) {
            const previous = this.getRoadPoint(slot.z - 3);
            const next = this.getRoadPoint(slot.z + 3);
            fallbackYaw = Math.atan2(next.x - previous.x, next.z - previous.z);
            fallbackYawResolved = true;
          }
          roadYaw = fallbackYaw;
        }
        this.dummy.rotation.set(0, roadYaw + (hash(randomSeed + 71) - .5) * .34, 0);
        this.dummy.scale.setScalar(visible ? size : HIDDEN_SCALE);
        this.dummy.updateMatrix();
        meshEntry.mesh.setMatrixAt(index, this.dummy.matrix);
        if (meshEntry.mesh.instanceColor) {
          meshEntry.mesh.setColorAt(index, new THREE.Color(.88 + hash(randomSeed + 89) * .22, .88 + hash(randomSeed + 97) * .22, .88 + hash(randomSeed + 101) * .22));
        }
      }
    }
  }

  updateLayer(layer, distance, force = false) {
    let changed = false;
    if (force) {
      for (const slot of layer.slots) {
        slot.z = distance + (this.routeSessionActive ? CONFIG.ROAD.FOG_FAR : 60) + slot.slot * this.ringLength / layer.stations;
        slot.generation = Math.floor(distance / this.ringLength);
        this.place(layer, slot);
      }
      layer.next = 0;
      changed = true;
    } else {
      let processed = 0;
      while (processed < layer.slots.length) {
        const slot = layer.slots[layer.next];
        if (slot.z >= distance - 100) break;
        do {
          slot.z += this.ringLength;
          slot.generation++;
        } while (slot.z < distance - 100);
        this.place(layer, slot);
        layer.next = (layer.next + 1) % layer.slots.length;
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

  reset(distance = 0, weatherMotion = null) {
    this.distance = distance;
    this.origin = distance;
    for (const layer of Object.values(this.layers)) this.updateLayer(layer, distance, true);
    for (const slot of this.lakeSlots) {
      slot.z = distance + (this.routeSessionActive ? CONFIG.ROAD.FOG_FAR : 60) + slot.slot * this.ringLength / LAKE_SLOT_COUNT;
      slot.generation = Math.floor(distance / this.ringLength);
      this.placeLakeSlot(slot);
    }
    this.nextLakeIndex = 0;
    for (const slot of this.bankSlots) {
      slot.z = distance + (this.routeSessionActive ? CONFIG.ROAD.FOG_FAR : 60) + slot.slot * this.ringLength / this.bankSlots.length;
      slot.generation = Math.floor(distance / this.ringLength);
      this.placeBankSlot(slot);
    }
    this.nextBankIndex = 0;
    this.bankMesh.instanceMatrix.needsUpdate = true;
    if (this.bankMesh.instanceColor) this.bankMesh.instanceColor.needsUpdate = true;
    this.weather.reset(distance, weatherMotion);
    this.lakeMesh.instanceMatrix.needsUpdate = true;
    this.lakeRimMesh.instanceMatrix.needsUpdate = true;
    if (this.lakeMesh.instanceColor) this.lakeMesh.instanceColor.needsUpdate = true;
    if (this.lakeRimMesh.instanceColor) this.lakeRimMesh.instanceColor.needsUpdate = true;
  }

  placeLakeSlot(slot) {
    const profile = this.getCompositionProfile(slot.z);
    const density = THREE.MathUtils.clamp(profile.lakeDensity * (this.environmentWeightAt?.(slot.z) ?? 1), 0, 1);
    const seed = slot.slot * 1877 + slot.generation * 7919 + 0x5a71d;
    const cycle = Math.floor(Math.max(0, slot.z - this.origin) / (PROFILE_LENGTH * SNOW_COMPOSITION_PROFILES.length));
    const side = hash(cycle * 104729 + 0x4a17) < .5 ? -1 : 1;
    const width = 118 + hash(seed + 17) * 58;
    const length = 124 + hash(seed + 29) * 24;
    const offset = ROAD_EDGE + ROAD_CLEARANCE + width / 2 + 7;
    const point = this.getRoadPoint(slot.z, side * offset);
    let roadYaw = point.heading;
    if (!Number.isFinite(roadYaw)) {
      const previous = this.getRoadPoint(slot.z - 3);
      const next = this.getRoadPoint(slot.z + 3);
      roadYaw = Math.atan2(next.x - previous.x, next.z - previous.z);
    }
    const visibleWidth = width * density;
    const visible = density > .015;
    const surfaceIndex = slot.slot;
    // Legacy road samples are taken from the road's lower face; route-mode
    // samples already return the actual terrain ground. Do not subtract the
    // road slab thickness a second time in Cup/Endless.
    const legacyRoadBottomOffset = this.routeSessionActive ? 0 : CONFIG.ROAD.SURFACE_HALF_THICKNESS;

    this.dummy.position.set(visible ? point.x : 0,
      visible ? point.y - legacyRoadBottomOffset - .006 : 0,
      visible ? point.z : 0);
    this.dummy.rotation.set(0, roadYaw, 0);
    this.dummy.scale.set(visible ? visibleWidth : HIDDEN_SCALE, 1, visible ? length : HIDDEN_SCALE);
    this.dummy.updateMatrix();
    this.lakeMesh.setMatrixAt(surfaceIndex, this.dummy.matrix);
    this.lakeMesh.setColorAt(surfaceIndex, new THREE.Color(
      .88 + hash(seed + 31) * .12,
      .94 + hash(seed + 37) * .06,
      .98 + hash(seed + 41) * .02
    ));

    const shorePoint = this.getRoadPoint(slot.z, side * (offset - visibleWidth / 2 + 1.2));
    this.dummy.position.set(visible ? shorePoint.x : 0,
      visible ? shorePoint.y - legacyRoadBottomOffset + .19 : 0,
      visible ? shorePoint.z : 0);
    this.dummy.rotation.set(0, roadYaw, 0);
    this.dummy.scale.set(1, 1, visible ? length : HIDDEN_SCALE);
    this.dummy.updateMatrix();
    this.lakeRimMesh.setMatrixAt(surfaceIndex, this.dummy.matrix);
    this.lakeRimMesh.setColorAt(surfaceIndex, new THREE.Color(.94 + hash(seed + 47) * .06, .96, .97));
  }

  updateLake(distance, force = false) {
    let changed = false;
    if (force) {
      for (const slot of this.lakeSlots) {
        slot.z = distance + (this.routeSessionActive ? CONFIG.ROAD.FOG_FAR : 60) + slot.slot * this.ringLength / LAKE_SLOT_COUNT;
        slot.generation = Math.floor(distance / this.ringLength);
        this.placeLakeSlot(slot);
      }
      changed = true;
      this.nextLakeIndex = 0;
    } else {
      let processed = 0;
      while (processed < this.lakeSlots.length) {
        const slot = this.lakeSlots[this.nextLakeIndex];
        if (slot.z >= distance - 100) break;
        do {
          slot.z += this.ringLength;
          slot.generation++;
        } while (slot.z < distance - 100);
        this.placeLakeSlot(slot);
        this.nextLakeIndex = (this.nextLakeIndex + 1) % this.lakeSlots.length;
        processed++;
        changed = true;
      }
    }
    if (changed) {
      this.lakeMesh.instanceMatrix.needsUpdate = true;
      this.lakeRimMesh.instanceMatrix.needsUpdate = true;
      if (this.lakeMesh.instanceColor) this.lakeMesh.instanceColor.needsUpdate = true;
      if (this.lakeRimMesh.instanceColor) this.lakeRimMesh.instanceColor.needsUpdate = true;
    }
  }

  placeBankSlot(slot) {
    const profile = this.getCompositionProfile(slot.z);
    const seed = slot.slot * 3253 + slot.generation * 7919 + 0x6b19;
    const environmentWeight = THREE.MathUtils.clamp(this.environmentWeightAt?.(slot.z) ?? 1, 0, 1);
    const active = hash(seed + 7) < profile.bankDensity * environmentWeight *
      (.92 + .08 * Math.sin(slot.z * .006 + slot.slot * .17));
    for (let sideIndex = 0; sideIndex < 2; sideIndex++) {
      const side = sideIndex ? 1 : -1;
      const width = 3.4 + hash(seed + sideIndex * 101 + 13) * 1.35;
      const height = .58 + hash(seed + sideIndex * 103 + 19) * .64;
      const length = this.ringLength / this.bankSlots.length *
        (1.02 + hash(seed + sideIndex * 107 + 23) * .13);
      const offset = ROAD_EDGE + .38 + width / 2;
      const point = this.getRoadPoint(slot.z, side * offset);
      const index = slot.slot * 2 + sideIndex;
      const lift = .012;
      this.dummy.position.set(
        active ? point.x + point.upX * lift : 0,
        active ? point.y + point.upY * lift : 0,
        active ? point.z + point.upZ * lift : 0
      );
      this.frameLateral.set(point.lateralX, point.lateralY, point.lateralZ);
      this.frameUp.set(point.upX, point.upY, point.upZ);
      this.frameTangent.set(point.tangentX, point.tangentY, point.tangentZ);
      this.frameMatrix.makeBasis(this.frameLateral, this.frameUp, this.frameTangent);
      this.dummy.quaternion.setFromRotationMatrix(this.frameMatrix);
      this.dummy.rotateY((hash(seed + sideIndex * 109 + 29) - .5) * .025);
      this.dummy.scale.set(active ? width : HIDDEN_SCALE, active ? height : HIDDEN_SCALE,
        active ? length : HIDDEN_SCALE);
      this.dummy.updateMatrix();
      this.bankMesh.setMatrixAt(index, this.dummy.matrix);
      this.bankMesh.setColorAt(index, new THREE.Color(
        .91 + hash(seed + sideIndex * 113 + 31) * .08,
        .93 + hash(seed + sideIndex * 127 + 37) * .07,
        .94 + hash(seed + sideIndex * 131 + 41) * .06
      ));
    }
  }

  updateBanks(distance, force = false) {
    let changed = false;
    if (force) {
      for (const slot of this.bankSlots) {
        slot.z = distance + (this.routeSessionActive ? CONFIG.ROAD.FOG_FAR : 60) + slot.slot * this.ringLength / this.bankSlots.length;
        slot.generation = Math.floor(distance / this.ringLength);
        this.placeBankSlot(slot);
      }
      this.nextBankIndex = 0;
      changed = true;
    } else {
      let processed = 0;
      while (processed < this.bankSlots.length) {
        const slot = this.bankSlots[this.nextBankIndex];
        if (slot.z >= distance - 100) break;
        do {
          slot.z += this.ringLength;
          slot.generation++;
        } while (slot.z < distance - 100);
        this.placeBankSlot(slot);
        this.nextBankIndex = (this.nextBankIndex + 1) % this.bankSlots.length;
        processed++;
        changed = true;
      }
    }
    if (changed) {
      this.bankMesh.instanceMatrix.needsUpdate = true;
      if (this.bankMesh.instanceColor) this.bankMesh.instanceColor.needsUpdate = true;
    }
  }

  update(distance, deltaSeconds = 1 / 60, weatherMotion = null, climateWeight = 1, regionalWindExposure = null) {
    const previousDistance = this.distance;
    const reset = distance < previousDistance || distance - previousDistance > this.ringLength;
    if (distance < previousDistance) this.origin = distance;
    this.distance = distance;
    for (const layer of Object.values(this.layers)) this.updateLayer(layer, distance, reset);
    this.updateLake(distance, reset);
    this.updateBanks(distance, reset);
    this.weather.update(distance, deltaSeconds, weatherMotion, climateWeight, regionalWindExposure);
  }

  refreshRoadAlignment() {
    for (const layer of Object.values(this.layers)) {
      for (const slot of layer.slots) this.place(layer, slot);
      for (const entry of layer.meshes) {
        entry.mesh.instanceMatrix.needsUpdate = true;
        if (entry.mesh.instanceColor) entry.mesh.instanceColor.needsUpdate = true;
      }
    }
    for (const slot of this.lakeSlots) this.placeLakeSlot(slot);
    for (const slot of this.bankSlots) this.placeBankSlot(slot);
    this.bankMesh.instanceMatrix.needsUpdate = true;
    if (this.bankMesh.instanceColor) this.bankMesh.instanceColor.needsUpdate = true;
    this.weather.refreshRoadAlignment();
    this.lakeMesh.instanceMatrix.needsUpdate = true;
    this.lakeRimMesh.instanceMatrix.needsUpdate = true;
    if (this.lakeMesh.instanceColor) this.lakeMesh.instanceColor.needsUpdate = true;
    if (this.lakeRimMesh.instanceColor) this.lakeRimMesh.instanceColor.needsUpdate = true;
  }

  dispose() {
    this.scene.remove(this.group);
    this.weather.dispose();
    this.group.remove(this.bankMesh);
    this.bankMesh.dispose();
    this.bankGeometry.dispose();
    this.bankMaterial.dispose();
    this.group.remove(this.lakeMesh, this.lakeRimMesh);
    this.lakeMesh.dispose();
    this.lakeRimMesh.dispose();
    this.lakeGeometry.dispose();
    this.lakeMaterial.dispose();
    this.lakeRimGeometry.dispose();
    this.lakeRimMaterial.dispose();
    for (const layer of Object.values(this.layers)) {
      for (const entry of layer.meshes) {
        this.group.remove(entry.mesh);
        entry.mesh.dispose();
        entry.geometry.dispose();
        entry.material.dispose();
      }
    }
  }
}
