import * as THREE from '../vendor/three.module.js';
import { CONFIG } from './config.js';
const C = CONFIG.ROAD;
// The shared road path remains unchanged by default. Bump & Jump can
// temporarily flatten isolated hazard zones for every vehicle and the road
// mesh, then clear the override before another game mode starts.
const bumpJumpRoadPath = { zones: [], version: 0 };
const smoothstep01 = value => {
  const t = Math.max(0, Math.min(1, value));
  return t * t * (3 - 2 * t);
};

export function roadXBase(z) {
  const d = Math.max(0, Math.min(1, z / 14000));
  return Math.sin(z * 0.0011) * (20 + 20 * d) +
    Math.sin(z * 0.00037) * 24 +
    Math.sin(z * 0.0026) * (4 + 15 * d) +
    Math.sin(z * 0.0048) * (1 + 5 * d);
}

export function roadYBase(z) {
  return Math.sin(z * 0.0019) * C.HILL_A + Math.sin(z * 0.00051) * C.HILL_B;
}

export function setBumpJumpRoadPathZones(zones = []) {
  bumpJumpRoadPath.zones = [...zones]
    .filter(zone => Number.isFinite(zone.warningZ) &&
      Number.isFinite(zone.zoneEndZ) &&
      Number.isFinite(zone.centerX) &&
      Number.isFinite(zone.centerY) &&
      zone.zoneEndZ > zone.warningZ)
    .sort((a, b) => a.warningZ - b.warningZ);
  bumpJumpRoadPath.version++;
  return bumpJumpRoadPath.version;
}

export function getBumpJumpRoadPathVersion() {
  return bumpJumpRoadPath.version;
}

function getFlattenedCoordinate(z, axis) {
  const base = axis === 'x' ? roadXBase : roadYBase;
  for (const zone of bumpJumpRoadPath.zones) {
    const transition = Number.isFinite(zone.transitionLength) && zone.transitionLength > 0
      ? zone.transitionLength : CONFIG.CAR.MAX_SPEED * 2;
    const start = zone.warningZ;
    const end = zone.zoneEndZ;
    if (z < start - transition || z > end + transition) continue;
    const center = axis === 'x' ? zone.centerX : zone.centerY;
    if (z < start) {
      const blend = smoothstep01((z - (start - transition)) / transition);
      return base(z) + (center - base(z)) * blend;
    }
    if (z <= end) return center;
    const blend = smoothstep01((z - end) / transition);
    return center + (base(z) - center) * blend;
  }
  return base(z);
}

export function roadX(z) {
  return getFlattenedCoordinate(z, 'x');
}
export function roadY(z) {
  return getFlattenedCoordinate(z, 'y');
}
export function groundY(z) {
  return roadY(z) - C.SURFACE_HALF_THICKNESS;
}
const ROAD_CURVE_STEP = 4;

function createRoadGeometry(startZ) {
  const rows = Math.max(8, Math.ceil(C.SEGMENT_LENGTH / ROAD_CURVE_STEP));
  const centerZ = startZ + C.SEGMENT_LENGTH / 2;
  const centerX = roadX(centerZ);
  const centerY = roadY(centerZ);
  const halfWidth = C.WIDTH / 2;
  const halfThickness = C.SURFACE_HALF_THICKNESS;
  const cutouts = bumpJumpRoadPath.zones.flatMap(zone => [
    ...(zone.openRoadRanges || []),
    ...(zone.replaceSurfaceRanges || [])
  ].map(range => ({
    start: zone.warningZ + range.start,
    end: zone.warningZ + range.end
  })));
  const positions = new Float32Array((rows + 1) * 4 * 3);
  const uvs = new Float32Array((rows + 1) * 4 * 2);
  const indices = [];

  for (let row = 0; row <= rows; row++) {
    const worldZ = startZ + C.SEGMENT_LENGTH * row / rows;
    const localX = roadX(worldZ) - centerX;
    const localY = roadY(worldZ) - centerY;
    const localZ = worldZ - centerZ;
    const base = row * 12;
    positions.set([
      localX - halfWidth, localY + halfThickness, localZ,
      localX + halfWidth, localY + halfThickness, localZ,
      localX - halfWidth, localY - halfThickness, localZ,
      localX + halfWidth, localY - halfThickness, localZ
    ], base);
    const v = (worldZ - startZ) / 20;
    uvs.set([0, v, 1, v, 0, v, 1, v], row * 8);

    if (row === rows) continue;
    const nextWorldZ = startZ + C.SEGMENT_LENGTH * (row + 1) / rows;
    const isCutout = cutouts.some(range =>
      worldZ >= range.start - 1e-6 && nextWorldZ <= range.end + 1e-6
    );
    if (isCutout) continue;
    const a = row * 4;
    const b = (row + 1) * 4;
    // Top, underside, and longitudinal sides are omitted only across the
    // aligned cutout rows, producing a true road opening for washed-out tiles.
    indices.push(a, b, a + 1, a + 1, b, b + 1);
    indices.push(a + 2, a + 3, b + 2, a + 3, b + 3, b + 2);
    indices.push(a, a + 2, b, a + 2, b + 2, b);
    indices.push(a + 1, b + 1, a + 3, a + 3, b + 1, b + 3);
  }

  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.BufferAttribute(positions, 3));
  geometry.setAttribute('uv', new THREE.BufferAttribute(uvs, 2));
  geometry.setIndex(indices);
  geometry.computeVertexNormals();
  return geometry;
}

function createRoadsideGeometry(startZ, offsetX, width, height, offsetY) {
  const rows = Math.max(8, Math.ceil(C.SEGMENT_LENGTH / ROAD_CURVE_STEP));
  const centerZ = startZ + C.SEGMENT_LENGTH / 2;
  const centerX = roadX(centerZ);
  const centerY = roadY(centerZ);
  const positions = new Float32Array((rows + 1) * 4 * 3);
  const indices = [];

  for (let row = 0; row <= rows; row++) {
    const worldZ = startZ + C.SEGMENT_LENGTH * row / rows;
    const x = roadX(worldZ) - centerX + offsetX;
    const y = roadY(worldZ) - centerY + offsetY;
    const z = worldZ - centerZ;
    positions.set([
      x - width / 2, y + height / 2, z,
      x + width / 2, y + height / 2, z,
      x - width / 2, y - height / 2, z,
      x + width / 2, y - height / 2, z
    ], row * 12);
    if (row === rows) continue;
    const a = row * 4, b = (row + 1) * 4;
    indices.push(a, b, a + 1, a + 1, b, b + 1);
    indices.push(a + 2, a + 3, b + 2, a + 3, b + 3, b + 2);
    indices.push(a, a + 2, b, a + 2, b + 2, b);
    indices.push(a + 1, b + 1, a + 3, a + 3, b + 1, b + 3);
  }
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.BufferAttribute(positions, 3));
  geometry.setIndex(indices);
  geometry.computeVertexNormals();
  return geometry;
}

function mergeRoadsideGeometries(geometries) {
  const vertexCount = geometries.reduce((n, g) => n + g.attributes.position.count, 0);
  const indexCount = geometries.reduce((n, g) => n + g.index.count, 0);
  const positions = new Float32Array(vertexCount * 3);
  const indices = new Uint32Array(indexCount);
  let vertexOffset = 0, indexOffset = 0;
  for (const geometry of geometries) {
    positions.set(geometry.attributes.position.array, vertexOffset * 3);
    const source = geometry.index.array;
    for (let i = 0; i < source.length; i++) indices[indexOffset + i] = source[i] + vertexOffset;
    vertexOffset += geometry.attributes.position.count;
    indexOffset += source.length;
    geometry.dispose();
  }
  const merged = new THREE.BufferGeometry();
  merged.setAttribute('position', new THREE.BufferAttribute(positions, 3));
  merged.setIndex(new THREE.BufferAttribute(indices, 1));
  merged.computeVertexNormals();
  return merged;
}

function createPairedRoadsideGeometry(startZ, centerOffsetX, width, height, offsetY) {
  return mergeRoadsideGeometries([-1, 1].map(sign =>
    createRoadsideGeometry(startZ, sign * centerOffsetX, width, height, offsetY)));
}

function setRoadAlignedInstance(mesh, index, worldZ, centerX, centerY, centerZ, offsetX, offsetY) {
  const angle = Math.atan2(roadX(worldZ + 1) - roadX(worldZ - 1), 2);
  const pitch = -Math.atan2(roadY(worldZ + 1) - roadY(worldZ - 1), 2);
  const rotation = new THREE.Euler(pitch, angle, 0, 'YXZ');
  const quaternion = new THREE.Quaternion().setFromEuler(rotation);
  this.dummy.position.set(
    roadX(worldZ) - centerX + offsetX,
    roadY(worldZ) - centerY + offsetY,
    worldZ - centerZ
  );
  this.dummy.quaternion.copy(quaternion);
  this.dummy.scale.set(1, 1, 1);
  this.dummy.updateMatrix();
  mesh.setMatrixAt(index, this.dummy.matrix);
}

function createAsphaltTexture() {
  const canvas = document.createElement('canvas');
  canvas.width = canvas.height = 128;
  const context = canvas.getContext('2d');
  const image = context.createImageData(128, 128);
  for (let i = 0; i < image.data.length; i += 4) {
    const grain = 116 + Math.random() * 24;
    image.data[i] = grain;
    image.data[i + 1] = grain;
    image.data[i + 2] = grain + 2;
    image.data[i + 3] = 255;
  }
  context.putImageData(image, 0, 0);
  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  texture.wrapS = THREE.RepeatWrapping;
  texture.wrapT = THREE.RepeatWrapping;
  texture.repeat.set(1, 6);
  texture.generateMipmaps = true;
  texture.minFilter = THREE.LinearMipmapLinearFilter;
  texture.magFilter = THREE.LinearFilter;
  return texture;
}

const material = (color, flatShading = true) => new THREE.MeshStandardMaterial({ color, roughness: 1, flatShading });

export class Track {
  constructor(scene) {
    this.scene = scene;
    this.distance = 0;
    this.theme = -1;
    this.nextMarkerZ = CONFIG.GAME.GAME_UNITS_PER_MILE;
    this.segments = [];
    this.bumpJumpRoadZones = [];
    this.roadPathVersion = getBumpJumpRoadPathVersion();
    this.dummy = new THREE.Object3D();
    this.buildSky();
    this.buildRoad();
    this.buildProps();
    this.buildGate();
    this.applyTheme(0);
  }

  buildSky() {
    const canvas = document.createElement('canvas');
    canvas.width = 2;
    canvas.height = 256;
    const ctx = canvas.getContext('2d');
    const gradient = ctx.createLinearGradient(0, 0, 0, 256);
    gradient.addColorStop(0, '#5279b9');
    gradient.addColorStop(0.58, '#ffb18c');
    gradient.addColorStop(1, '#ffe0a0');
    ctx.fillStyle = gradient;
    ctx.fillRect(0, 0, 2, 256);
    const texture = new THREE.CanvasTexture(canvas);
    texture.colorSpace = THREE.SRGBColorSpace;
    this.skyCtx = ctx;
    this.skyTexture = texture;
    this.scene.background = texture;
    this.scene.fog = new THREE.Fog(0xf6a78f, C.FOG_NEAR, C.FOG_FAR);
    this.horizon = new THREE.Group();
    this.scene.add(this.horizon);
    const sun = new THREE.Mesh(new THREE.SphereGeometry(30, 16, 10), new THREE.MeshBasicMaterial({ color: 0xffe7a0 }));
    sun.position.set(0, 90, 850);
    this.horizon.add(sun);
    for (let layer = 0; layer < 3; layer++) {
      const group = new THREE.Group();
      for (let i = 0; i < 24; i++) {
        const height = 55 + Math.random() * 90;
        const mesh = new THREE.Mesh(
          new THREE.ConeGeometry(65 + Math.random() * 55, height, 5),
          material([0x7771a1, 0x595c83, 0x3f4969][layer])
        );
        mesh.position.set((i - 12) * 145, height / 2 - 15, 1050 + layer * 170);
        group.add(mesh);
      }
      this.horizon.add(group);
    }
  }

  buildRoad() {
    const groundGeometry = new THREE.PlaneGeometry(5000, 5000, 1, 128);
    groundGeometry.rotateX(-Math.PI / 2);
    this.ground = new THREE.Mesh(groundGeometry, material(0x419d80));
    this.ground.frustumCulled = false;
    this.scene.add(this.ground);
    this.updateGround();

    // Reuse immutable materials and instanced base geometries across segments.
    // Combine each left/right pair into one mesh per material.
    this.roadMaterials = {
      road: new THREE.MeshStandardMaterial({ color: 0x41475f, map: createAsphaltTexture(), roughness: 0.96, metalness: 0, flatShading: false }),
      shoulder: material(0xf1eee7, false),
      edge: material(0xffffff, false),
      barrier: material(0x9aa5ad, false),
      strip: material(0xffffff),
      post: material(0x68737c),
      dash: material(0xf6f1d8)
    };
    this.roadDetailGeometries = {
      strip: new THREE.BoxGeometry(1.5, 0.06, 5),
      post: new THREE.BoxGeometry(0.2, 1.05, 0.22),
      dash: new THREE.BoxGeometry(0.14, 0.045, 7)
    };

    for (let i = 0; i < C.SEGMENT_COUNT; i++) {
      const startZ = i * C.SEGMENT_LENGTH;
      const group = new THREE.Group();
      const roadMesh = new THREE.Mesh(createRoadGeometry(startZ), this.roadMaterials.road);
      group.add(roadMesh);
      const detailGroup = new THREE.Group();
      group.add(detailGroup);
      const shoulder = new THREE.Mesh(createPairedRoadsideGeometry(startZ, 11.6, 1.5, 0.34, 0.02), this.roadMaterials.shoulder);
      const strips = new THREE.InstancedMesh(this.roadDetailGeometries.strip, this.roadMaterials.strip, 24);
      const edge = new THREE.Mesh(createPairedRoadsideGeometry(startZ, 9.8, 0.16, 0.05, 0.2), this.roadMaterials.edge);
      const barrier = new THREE.Mesh(createPairedRoadsideGeometry(startZ, C.BARRIER_CENTER, C.BARRIER_THICKNESS, 0.24, 1.02), this.roadMaterials.barrier);
      const barrierPosts = new THREE.InstancedMesh(this.roadDetailGeometries.post, this.roadMaterials.post, 24);
      const dashes = new THREE.InstancedMesh(this.roadDetailGeometries.dash, this.roadMaterials.dash, 24);
      detailGroup.add(shoulder, edge, barrier, strips, barrierPosts, dashes);
      // Keep culling disabled for recycled curved segments; see regression coverage.
      const roadMeshes = [roadMesh, shoulder, edge, barrier, strips, barrierPosts, dashes];
      for (const mesh of roadMeshes) mesh.frustumCulled = false;
      this.scene.add(group);
      this.segments.push({
        group, detailGroup, roadMesh, shoulder, edge, barrier, strips, barrierPosts, dashes,
        start: startZ, geometryStart: startZ, detailsInitialized: false
      });
    }
  }

  updateGround() {
    const positions = this.ground.geometry.attributes.position;
    for (let i = 0; i < positions.count; i++) {
      const worldZ = this.distance + 500 + positions.getZ(i);
      positions.setY(i, groundY(worldZ));
    }
    positions.needsUpdate = true;
    this.ground.geometry.computeVertexNormals();
    this.ground.position.set(roadX(this.distance), 0, this.distance + 500);
  }

  buildProps() {
    const count = 180;
    this.trunks = new THREE.InstancedMesh(new THREE.CylinderGeometry(0.45, 0.7, CONFIG.SCENERY.TREE_TRUNK_HEIGHT, 5), material(0x79503b), count);
    this.crowns = [
      new THREE.InstancedMesh(new THREE.ConeGeometry(4.5, CONFIG.SCENERY.TREE_CROWN_HEIGHT, 5), material(0x168c75), count),
      new THREE.InstancedMesh(new THREE.IcosahedronGeometry(4.1, 1), material(0x168c75), count),
      new THREE.InstancedMesh(new THREE.ConeGeometry(3.1, CONFIG.SCENERY.TREE_CROWN_HEIGHT * 1.25, 6), material(0x168c75), count)
    ];
    this.shrubs = new THREE.InstancedMesh(new THREE.IcosahedronGeometry(1.5, 0), material(0x168c75), count);
    this.rocks = new THREE.InstancedMesh(new THREE.DodecahedronGeometry(CONFIG.SCENERY.ROCK_RADIUS, 0), material(0x827c83), count);
    this.buildings = new THREE.InstancedMesh(new THREE.BoxGeometry(1, 1, 1), material(0xd76b61), count);
    this.signPoles = new THREE.InstancedMesh(new THREE.CylinderGeometry(0.12, 0.12, CONFIG.SCENERY.SIGN_POLE_HEIGHT, 5), material(0xece7df), count);
    this.signs = new THREE.InstancedMesh(new THREE.BoxGeometry(1, 1, 1), material(0xffdf6b), count);
    this.scene.add(this.trunks, ...this.crowns, this.shrubs, this.rocks, this.buildings, this.signPoles, this.signs);
    for (const mesh of [this.trunks, ...this.crowns, this.shrubs, this.rocks, this.buildings, this.signPoles, this.signs]) mesh.frustumCulled = false;
    this.props = Array.from({ length: count }, (_, i) => ({
      z: 50 + i * 19, side: i % 2 ? 1 : -1, offset: 15 + Math.random() * 48, type: i % 6
    }));
    this.updateProps();
  }

  randomPropType() {
    const random = Math.random();
    const kind = CONFIG.ENVIRONMENTS[this.theme]?.prop || 'coast';
    return kind === 'city'
      ? (random < 0.38 ? 3 : random < 0.68 ? 4 : random < 0.82 ? 5 : 6)
      : kind === 'desert'
        ? (random < 0.38 ? 5 : random < 0.58 ? 6 : random < 0.78 ? 4 : 3)
        : kind === 'forest'
          ? (random < 0.34 ? 0 : random < 0.58 ? 1 : random < 0.78 ? 2 : random < 0.9 ? 6 : 5)
          : kind === 'snow'
            ? (random < 0.36 ? 0 : random < 0.58 ? 2 : random < 0.78 ? 5 : 6)
            : (random < 0.28 ? 0 : random < 0.48 ? 1 : random < 0.64 ? 2 : random < 0.82 ? 6 : 5);
  }

  updateProps() {
    const total = C.SEGMENT_COUNT * C.SEGMENT_LENGTH;
    for (let i = 0; i < this.props.length; i++) {
      const prop = this.props[i];
      if (prop.z < this.distance - 100) {
        prop.z += total;
        prop.offset = 15 + Math.random() * 48;
        prop.type = this.randomPropType();
      }
      const x = roadX(prop.z) + prop.side * prop.offset;
      const y = groundY(prop.z);
      const tree = prop.type < 3;
      const shrub = prop.type === 6;

      this.dummy.position.set(x, y + (tree ? CONFIG.SCENERY.TREE_TRUNK_HEIGHT / 2 : 0), prop.z);
      this.dummy.scale.set(tree ? 1 : 0.001, tree ? 1 : 0.001, tree ? 1 : 0.001);
      this.dummy.updateMatrix();
      this.trunks.setMatrixAt(i, this.dummy.matrix);

      const crownY = prop.type === 1 ? CONFIG.SCENERY.TREE_TRUNK_HEIGHT + 2.8 :
        prop.type === 2 ? CONFIG.SCENERY.TREE_TRUNK_HEIGHT + (CONFIG.SCENERY.TREE_CROWN_HEIGHT * 1.25 * 0.88 / 2) - 1.3 :
          CONFIG.SCENERY.TREE_TRUNK_HEIGHT + (CONFIG.SCENERY.TREE_CROWN_HEIGHT / 2) - 2;
      for (let crownType = 0; crownType < this.crowns.length; crownType++) {
        const active = prop.type === crownType;
        this.dummy.position.set(x, y + (active ? crownY : 0), prop.z);
        this.dummy.scale.setScalar(active ? (crownType === 1 ? 1.05 : crownType === 2 ? 0.88 : 1) : 0.001);
        this.dummy.updateMatrix();
        this.crowns[crownType].setMatrixAt(i, this.dummy.matrix);
      }

      this.dummy.position.set(x, y + (shrub ? 1.1 : 0), prop.z);
      this.dummy.scale.setScalar(shrub ? 1 : 0.001);
      this.dummy.updateMatrix();
      this.shrubs.setMatrixAt(i, this.dummy.matrix);

      // DodecahedronGeometry is centered on its origin; half-height is its radius.
      this.dummy.position.set(x, y + (prop.type === 5 ? CONFIG.SCENERY.ROCK_RADIUS : 0), prop.z);
      this.dummy.scale.setScalar(prop.type === 5 ? 1 : 0.001);
      this.dummy.updateMatrix();
      this.rocks.setMatrixAt(i, this.dummy.matrix);

      this.dummy.position.set(x, y + (prop.type === 3 ? CONFIG.SCENERY.BUILDING_HEIGHT / 2 : 0), prop.z);
      this.dummy.scale.set(prop.type === 3 ? 5 : 0.001, prop.type === 3 ? CONFIG.SCENERY.BUILDING_HEIGHT : 0.001, prop.type === 3 ? 5 : 0.001);
      this.dummy.updateMatrix();
      this.buildings.setMatrixAt(i, this.dummy.matrix);

      this.dummy.position.set(x, y + (prop.type === 4 ? CONFIG.SCENERY.SIGN_POLE_HEIGHT / 2 : 0), prop.z);
      this.dummy.scale.set(prop.type === 4 ? 0.18 : 0.001, prop.type === 4 ? 1 : 0.001, prop.type === 4 ? 0.18 : 0.001);
      this.dummy.updateMatrix();
      this.signPoles.setMatrixAt(i, this.dummy.matrix);

      this.dummy.position.set(x, y + (prop.type === 4 ? CONFIG.SCENERY.SIGN_POLE_HEIGHT : 0), prop.z);
      this.dummy.scale.set(prop.type === 4 ? CONFIG.SCENERY.SIGN_WIDTH : 0.001, prop.type === 4 ? CONFIG.SCENERY.SIGN_HEIGHT : 0.001, prop.type === 4 ? CONFIG.SCENERY.SIGN_DEPTH : 0.001);
      this.dummy.updateMatrix();
      this.signs.setMatrixAt(i, this.dummy.matrix);
    }
    for (const mesh of [this.trunks, ...this.crowns, this.shrubs, this.rocks, this.buildings, this.signPoles, this.signs]) {
      mesh.instanceMatrix.needsUpdate = true;
    }
  }

  buildGate() {
    this.gate = new THREE.Group();
    const glow = new THREE.MeshStandardMaterial({ color: 0x51f2e7, emissive: 0x25d9ca, emissiveIntensity: 2 });
    const post = new THREE.BoxGeometry(0.65, 12, 0.65);
    for (const x of [-10, 10]) {
      const mesh = new THREE.Mesh(post, glow);
      mesh.position.set(x, 6, 0);
      this.gate.add(mesh);
    }
    const top = new THREE.Mesh(new THREE.BoxGeometry(22, 0.65, 0.65), glow);
    top.position.y = 12;
    this.gate.add(top);
    const label = new THREE.Mesh(new THREE.BoxGeometry(8, 1.2, 0.5), new THREE.MeshBasicMaterial({ color: 0xffffff }));
    label.position.y = 14;
    this.gate.add(label);
    this.scene.add(this.gate);
  }

  applyTheme(index) {
    if (index === this.theme) return;
    this.theme = index;
    const theme = CONFIG.ENVIRONMENTS[index];
    this.scene.fog.color.set(theme.fog);
    const gradient = this.skyCtx.createLinearGradient(0, 0, 0, 256);
    gradient.addColorStop(0, theme.sky);
    gradient.addColorStop(0.62, theme.horizon);
    gradient.addColorStop(1, theme.horizon);
    this.skyCtx.fillStyle = gradient;
    this.skyCtx.fillRect(0, 0, 2, 256);
    this.skyTexture.needsUpdate = true;
    this.ground.material.color.set(theme.ground);
    for (const segment of this.segments) segment.group.children[0].material.color.set(theme.road);
    for (const crown of this.crowns) crown.material.color.set(theme.trees);
    this.shrubs.material.color.set(theme.trees);
    this.horizon.position.z = this.distance;
  }

  setNextMarker(mile) {
    this.nextMarkerZ = mile * CONFIG.GAME.MARKER_INTERVAL * CONFIG.GAME.GAME_UNITS_PER_MILE;
  }

  setBumpJumpRoadZones(zones = []) {
    this.bumpJumpRoadZones = [...zones].sort((a, b) => a.warningZ - b.warningZ);
    setBumpJumpRoadPathZones(this.bumpJumpRoadZones);
  }

  clearBumpJumpRoadZones() {
    if (!this.bumpJumpRoadZones.length) return;
    this.setBumpJumpRoadZones([]);
  }

  updateBumpJumpRoadPieceVisibility(segment) {
    const start = segment.start;
    const end = start + C.SEGMENT_LENGTH;
    const intersectsRanges = (zone, names) => names.some(name =>
      (zone[name] || []).some(range => {
        const rangeStart = zone.warningZ + range.start;
        const rangeEnd = zone.warningZ + range.end;
        return start < rangeEnd && end > rangeStart;
      })
    );
    const replaced = this.bumpJumpRoadZones.some(zone =>
      zone.replaceRoadSurface === true &&
      start >= zone.warningZ - 1e-5 && end <= zone.zoneEndZ + 1e-5
    );
    const changedSurface = this.bumpJumpRoadZones.some(zone =>
      intersectsRanges(zone, ['openRoadRanges', 'replaceSurfaceRanges'])
    );
    const removeRails = this.bumpJumpRoadZones.some(zone =>
      intersectsRanges(zone, ['openEdgeRanges', 'replaceSurfaceRanges'])
    );
    segment.roadMesh.visible = !replaced;
    // The geometry itself contains precise 4-unit cutouts. Hide markings and
    // roadside hardware on affected recycled segments so they do not cross
    // bridge decks or open gaps.
    segment.edge.visible = !changedSurface;
    segment.dashes.visible = !changedSurface;
    // Shoulder slabs and red/white rumble strips are road-edge details too.
    // They must not float above water or across a narrow replacement deck.
    segment.shoulder.visible = !changedSurface;
    segment.strips.visible = !changedSurface;
    segment.barrier.visible = !removeRails;
    segment.barrierPosts.visible = !removeRails;
  }

  reset(distance = 0) {
    this.distance = distance;
    const total = C.SEGMENT_COUNT * C.SEGMENT_LENGTH;
    const cycleStart = Math.floor(distance / total) * total;
    for (let i = 0; i < this.segments.length; i++) {
      this.segments[i].start = cycleStart + i * C.SEGMENT_LENGTH;
    }

    // Re-seed the scenery ring around the new heat's start distance. Track.update()
    // only advances segments and props, so a new heat must explicitly rewind them.
    this.theme = -1;
    const mile = Math.floor(distance / CONFIG.GAME.GAME_UNITS_PER_MILE);
    this.applyTheme(Math.floor(mile / 3) % CONFIG.ENVIRONMENTS.length);
    for (let i = 0; i < this.props.length; i++) {
      const prop = this.props[i];
      prop.z = distance + 50 + i * 19;
      prop.offset = 15 + Math.random() * 48;
      prop.type = this.randomPropType();
    }
    this.update(distance);
  }

  update(distance) {
    this.distance = distance;
    const total = C.SEGMENT_COUNT * C.SEGMENT_LENGTH;
    const roadPathChanged = this.roadPathVersion !== getBumpJumpRoadPathVersion();
    if (roadPathChanged) {
      for (const segment of this.segments) segment.geometryStart = Number.NaN;
      this.roadPathVersion = getBumpJumpRoadPathVersion();
    }
    for (const segment of this.segments) {
      while (segment.start + C.SEGMENT_LENGTH < distance - C.SEGMENT_LENGTH) segment.start += total;
      // Track the start used to build the actual geometry, not just the value
      // assigned by reset(). This catches resets that move start before update().
      const segmentGeometryChanged = segment.start !== segment.geometryStart;
      if (segmentGeometryChanged) {
        const previousGeometry = segment.roadMesh.geometry;
        segment.roadMesh.geometry = createRoadGeometry(segment.start);
        previousGeometry.dispose();
        segment.geometryStart = segment.start;
      }
      const z = segment.start + C.SEGMENT_LENGTH / 2;
      const centerX = roadX(z), centerY = roadY(z);
      segment.group.position.set(centerX, centerY, z);
      segment.group.rotation.set(0, 0, 0);
      this.updateBumpJumpRoadPieceVisibility(segment);
      if (segmentGeometryChanged) {
        for (const [mesh, offsetX, width, height, offsetY] of [
          [segment.shoulder, 11.6, 1.5, 0.34, 0.02],
          [segment.edge, 9.8, 0.16, 0.05, 0.2],
          [segment.barrier, C.BARRIER_CENTER, C.BARRIER_THICKNESS, 0.24, 1.02]
        ]) {
          const oldGeometry = mesh.geometry;
          mesh.geometry = createPairedRoadsideGeometry(segment.start, offsetX, width, height, offsetY);
          oldGeometry.dispose();
        }
      }
      // Instance bounds must be computed only after their transforms are populated.
      // Recompute on first setup and when a recycled segment receives new transforms.
      if (segmentGeometryChanged || !segment.detailsInitialized) {
        let index = 0;
        for (const sign of [-1, 1]) {
          for (let j = 0; j < 12; j++) {
            const worldZ = segment.start + C.SEGMENT_LENGTH / 2 - 60 + j * 10;
            setRoadAlignedInstance.call(this, segment.strips, index, worldZ, centerX, centerY, z, sign * 11.6, 0.22);
            segment.strips.setColorAt(index, new THREE.Color(j % 2 ? 0xf5eee0 : 0xf04e64));
            index++;
          }
        }
        segment.strips.instanceMatrix.needsUpdate = true;
        if (segment.strips.instanceColor) segment.strips.instanceColor.needsUpdate = true;

        index = 0;
        for (const sign of [-1, 1]) {
          for (let j = 0; j < 12; j++) {
            const worldZ = segment.start + C.SEGMENT_LENGTH / 2 - 55 + j * 10;
            setRoadAlignedInstance.call(this, segment.barrierPosts, index++, worldZ, centerX, centerY, z, sign * C.BARRIER_CENTER, 0.68);
          }
        }
        segment.barrierPosts.instanceMatrix.needsUpdate = true;

        index = 0;
        for (const laneOffset of [-4.75, 0, 4.75]) {
          for (let j = 0; j < 8; j++) {
            const worldZ = segment.start + C.SEGMENT_LENGTH / 2 - 53 + j * 16;
            setRoadAlignedInstance.call(this, segment.dashes, index++, worldZ, centerX, centerY, z, laneOffset, 0.2);
          }
        }
        segment.dashes.instanceMatrix.needsUpdate = true;

        segment.strips.computeBoundingSphere();
        segment.barrierPosts.computeBoundingSphere();
        segment.dashes.computeBoundingSphere();
        segment.detailsInitialized = true;
      }
    }
    this.updateGround();
    this.horizon.position.z = distance;
    const mile = Math.floor(distance / CONFIG.GAME.GAME_UNITS_PER_MILE);
    this.applyTheme(Math.floor(mile / 3) % CONFIG.ENVIRONMENTS.length);
    this.updateProps();
    this.gate.position.set(roadX(this.nextMarkerZ), roadY(this.nextMarkerZ) + C.SURFACE_HALF_THICKNESS, this.nextMarkerZ);
  }
}
