import * as THREE from '../vendor/three.module.js';
import { CONFIG } from './config.js';
const C = CONFIG.ROAD;
export function roadX(z) {
  const d = Math.max(0, Math.min(1, z / 14000));
  return Math.sin(z * 0.0011) * (20 + 20 * d) +
    Math.sin(z * 0.00037) * 24 +
    Math.sin(z * 0.0026) * (4 + 15 * d) +
    Math.sin(z * 0.0048) * (1 + 5 * d);
}
export function roadY(z) {
  return Math.sin(z * 0.0019) * C.HILL_A + Math.sin(z * 0.00051) * C.HILL_B;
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
  const positions = new Float32Array((rows + 1) * 4 * 3);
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

    if (row === rows) continue;
    const a = row * 4;
    const b = (row + 1) * 4;
    // Top and underside.
    indices.push(a, b, a + 1, a + 1, b, b + 1);
    indices.push(a + 2, a + 3, b + 2, a + 3, b + 3, b + 2);
    // Left and right longitudinal faces.
    indices.push(a, a + 2, b, a + 2, b + 2, b);
    indices.push(a + 1, b + 1, a + 3, a + 3, b + 1, b + 3);
  }

  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.BufferAttribute(positions, 3));
  geometry.setIndex(indices);
  geometry.computeVertexNormals();
  return geometry;
}

const material = (color, flatShading = true) => new THREE.MeshStandardMaterial({ color, roughness: 1, flatShading });

export class Track {
  constructor(scene) {
    this.scene = scene;
    this.distance = 0;
    this.theme = -1;
    this.nextMarkerZ = CONFIG.GAME.GAME_UNITS_PER_MILE;
    this.segments = [];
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

    for (let i = 0; i < C.SEGMENT_COUNT; i++) {
      const group = new THREE.Group();
      const roadMesh = new THREE.Mesh(createRoadGeometry(i * C.SEGMENT_LENGTH), material(0x41475f, false));
      group.add(roadMesh);
      const detailGroup = new THREE.Group();
      group.add(detailGroup);
      const shoulders = new THREE.InstancedMesh(new THREE.BoxGeometry(1.5, 0.34, C.SEGMENT_LENGTH), material(0xf1eee7), 2);
      const strips = new THREE.InstancedMesh(new THREE.BoxGeometry(1.5, 0.06, 5), material(0xffffff), 24);
      const edges = new THREE.InstancedMesh(new THREE.BoxGeometry(0.16, 0.05, C.SEGMENT_LENGTH), material(0xffffff), 2);
      const barriers = new THREE.InstancedMesh(new THREE.BoxGeometry(C.BARRIER_THICKNESS, 0.24, C.SEGMENT_LENGTH), material(0x9aa5ad), 2);
      const barrierPosts = new THREE.InstancedMesh(new THREE.BoxGeometry(0.2, 1.05, 0.22), material(0x68737c), 24);
      const dashes = new THREE.InstancedMesh(new THREE.BoxGeometry(0.14, 0.045, 7), material(0xf6f1d8), 16);
      let k = 0;
      for (const x of [-11.6, 11.6]) {
        this.dummy.position.set(x, 0.02, 0);
        this.dummy.scale.set(1, 1, 1);
        this.dummy.updateMatrix();
        shoulders.setMatrixAt(k++, this.dummy.matrix);
        for (let j = 0; j < 12; j++) {
          this.dummy.position.set(x, 0.22, -60 + j * 10);
          this.dummy.updateMatrix();
          const index = (x > 0 ? 12 : 0) + j;
          strips.setMatrixAt(index, this.dummy.matrix);
          strips.setColorAt(index, new THREE.Color(j % 2 ? 0xf5eee0 : 0xf04e64));
        }
      }
      k = 0;
      for (const x of [-9.8, 9.8]) {
        this.dummy.position.set(x, 0.2, 0);
        this.dummy.updateMatrix();
        edges.setMatrixAt(k++, this.dummy.matrix);
      }
      k = 0;
      for (const x of [-C.BARRIER_CENTER, C.BARRIER_CENTER]) {
        this.dummy.position.set(x, 1.02, 0);
        this.dummy.updateMatrix();
        barriers.setMatrixAt(k++, this.dummy.matrix);
      }
      k = 0;
      for (const x of [-12.65, 12.65]) {
        for (let j = 0; j < 12; j++) {
          this.dummy.position.set(x, 0.68, -55 + j * 10);
          this.dummy.updateMatrix();
          barrierPosts.setMatrixAt(k++, this.dummy.matrix);
        }
      }
      k = 0;
      for (const x of [-3.3, 3.3]) {
        for (let j = 0; j < 8; j++) {
          this.dummy.position.set(x, 0.2, -53 + j * 16);
          this.dummy.updateMatrix();
          dashes.setMatrixAt(k++, this.dummy.matrix);
        }
      }
      for (const mesh of [shoulders, strips, edges, barriers, barrierPosts, dashes]) {
        mesh.instanceMatrix.needsUpdate = true;
        mesh.computeBoundingSphere();
        detailGroup.add(mesh);
      }
      this.scene.add(group);
      this.segments.push({ group, detailGroup, roadMesh, start: i * C.SEGMENT_LENGTH });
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
    this.crowns = new THREE.InstancedMesh(new THREE.ConeGeometry(4.5, CONFIG.SCENERY.TREE_CROWN_HEIGHT, 5), material(0x168c75), count);
    this.rocks = new THREE.InstancedMesh(new THREE.DodecahedronGeometry(CONFIG.SCENERY.ROCK_RADIUS, 0), material(0x827c83), count);
    this.buildings = new THREE.InstancedMesh(new THREE.BoxGeometry(1, 1, 1), material(0xd76b61), count);
    this.signPoles = new THREE.InstancedMesh(new THREE.CylinderGeometry(0.12, 0.12, CONFIG.SCENERY.SIGN_POLE_HEIGHT, 5), material(0xece7df), count);
    this.signs = new THREE.InstancedMesh(new THREE.BoxGeometry(1, 1, 1), material(0xffdf6b), count);
    this.scene.add(this.trunks, this.crowns, this.rocks, this.buildings, this.signPoles, this.signs);
    for (const mesh of [this.trunks, this.crowns, this.rocks, this.buildings, this.signPoles, this.signs]) mesh.frustumCulled = false;
    this.props = Array.from({ length: count }, (_, i) => ({
      z: 50 + i * 19, side: i % 2 ? 1 : -1, offset: 15 + Math.random() * 48, type: i % 6
    }));
    this.updateProps();
  }

  randomPropType() {
    const random = Math.random();
    const kind = CONFIG.ENVIRONMENTS[this.theme]?.prop || 'coast';
    return kind === 'city'
      ? (random < 0.45 ? 3 : random < 0.82 ? 4 : 5)
      : kind === 'desert'
        ? (random < 0.65 ? 5 : random < 0.85 ? 4 : 3)
        : kind === 'forest'
          ? (random < 0.75 ? 0 : random < 0.9 ? 1 : 5)
          : kind === 'snow'
            ? (random < 0.6 ? 0 : random < 0.8 ? 5 : 4)
            : (random < 0.6 ? 0 : random < 0.8 ? 4 : 5);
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

      this.dummy.position.set(x, y + (tree ? CONFIG.SCENERY.TREE_TRUNK_HEIGHT / 2 : 0), prop.z);
      this.dummy.scale.set(tree ? 1 : 0.001, tree ? 1 : 0.001, tree ? 1 : 0.001);
      this.dummy.updateMatrix();
      this.trunks.setMatrixAt(i, this.dummy.matrix);

      this.dummy.position.set(x, y + (tree ? CONFIG.SCENERY.TREE_TRUNK_HEIGHT + (CONFIG.SCENERY.TREE_CROWN_HEIGHT / 2) - 2 : 0), prop.z);
      this.dummy.scale.setScalar(tree ? 1 : 0.001);
      this.dummy.updateMatrix();
      this.crowns.setMatrixAt(i, this.dummy.matrix);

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
    for (const mesh of [this.trunks, this.crowns, this.rocks, this.buildings, this.signPoles, this.signs]) {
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
    this.crowns.material.color.set(theme.trees);
    this.horizon.position.z = this.distance;
  }

  setNextMarker(mile) {
    this.nextMarkerZ = mile * CONFIG.GAME.MARKER_INTERVAL * CONFIG.GAME.GAME_UNITS_PER_MILE;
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
    for (const segment of this.segments) {
      const previousStart = segment.start;
      while (segment.start + C.SEGMENT_LENGTH < distance - C.SEGMENT_LENGTH) segment.start += total;
      if (segment.start !== previousStart) {
        const previousGeometry = segment.roadMesh.geometry;
        segment.roadMesh.geometry = createRoadGeometry(segment.start);
        previousGeometry.dispose();
      }
      const z = segment.start + C.SEGMENT_LENGTH / 2;
      segment.group.position.set(roadX(z), roadY(z), z);
      segment.group.rotation.set(0, 0, 0);
      segment.detailGroup.rotation.y = (roadX(z + 2) - roadX(z - 2)) / 4;
      segment.detailGroup.rotation.x = -(roadY(z + 1) - roadY(z - 1)) / 2;
    }
    this.updateGround();
    this.horizon.position.z = distance;
    const mile = Math.floor(distance / CONFIG.GAME.GAME_UNITS_PER_MILE);
    this.applyTheme(Math.floor(mile / 3) % CONFIG.ENVIRONMENTS.length);
    this.updateProps();
    this.gate.position.set(roadX(this.nextMarkerZ), roadY(this.nextMarkerZ) + C.SURFACE_HALF_THICKNESS, this.nextMarkerZ);
  }
}
