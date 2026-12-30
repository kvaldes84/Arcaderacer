import * as THREE from '../../vendor/three.module.js';
import { CONFIG } from '../config.js';
import {
  createSeededRandom,
  getJumpGapLimits,
  uniformBetween
} from './RoadHazardPlanner.js';

const DEFAULT_ROAD_WIDTH = CONFIG.ROAD.WIDTH;
const DEFAULT_SURFACE_THICKNESS = CONFIG.ROAD.SURFACE_THICKNESS;
const ROAD_MARK_COLOR = 0xf7f0df;
const GUIDE_COLOR = 0x39e4d2;
const ROCK_PALETTE = Object.freeze([0xd86b3f, 0xc75a34, 0xe18a49, 0x94513b, 0xf0a75a]);
const CITY_WORK_PALETTE = Object.freeze([0x747d86, 0x9aa2a8, 0xe3a33e, 0xf0e6cf, 0x4c5963]);
const CITY_CARGO_PALETTE = Object.freeze([0x9b6c3f, 0xb8834b, 0xd09a5d, 0x805b3c]);
const CITY_VEHICLE_PALETTE = Object.freeze([0x3d79a8, 0xb94e45, 0xd8d8d1, 0x566b78]);

function chooseCityObstacleColor(random, kind) {
  const palette = kind === 'barrier' ? CITY_WORK_PALETTE :
    kind === 'cargo' ? CITY_CARGO_PALETTE : CITY_VEHICLE_PALETTE;
  return palette[Math.floor(random() * palette.length)];
}

const positive = (value, name) => {
  if (!Number.isFinite(value) || value <= 0) {
    throw new RangeError(name + ' must be a finite positive number');
  }
  return value;
};

function addMesh(group, geometry, material, x, y, z) {
  const mesh = new THREE.Mesh(geometry, material);
  mesh.position.set(x, y, z);
  mesh.castShadow = true;
  mesh.receiveShadow = true;
  group.add(mesh);
  return mesh;
}

function makeRoadSurface(group, length, roadWidth, options = {}) {
  const thickness = options.surfaceThickness ?? DEFAULT_SURFACE_THICKNESS;
  const roadMaterial = new THREE.MeshStandardMaterial({
    color: options.roadColor ?? 0x343b48,
    roughness: 0.96,
    metalness: 0,
    flatShading: false
  });
  const surface = addMesh(
    group,
    new THREE.BoxGeometry(roadWidth, thickness, length),
    roadMaterial,
    0,
    -thickness / 2,
    length / 2
  );
  surface.name = 'bump-jump-road-surface';

  const edgeMaterial = new THREE.MeshStandardMaterial({
    color: ROAD_MARK_COLOR,
    roughness: 0.85,
    flatShading: true
  });
  const edgeGeometry = new THREE.BoxGeometry(0.18, 0.045, length);
  const edgeOffset = roadWidth / 2 - 0.55;
  addMesh(group, edgeGeometry, edgeMaterial, -edgeOffset, 0.035, length / 2);
  addMesh(group, edgeGeometry, edgeMaterial, edgeOffset, 0.035, length / 2);

  const dashGeometry = new THREE.BoxGeometry(0.13, 0.04, 6.5);
  const dashMaterial = new THREE.MeshStandardMaterial({
    color: ROAD_MARK_COLOR,
    roughness: 0.9,
    flatShading: true
  });
  const dividerOffsets = [-0.216, 0, 0.216].map(fraction => roadWidth * fraction);
  const dashCountPerDivider = Math.ceil(length / 18);
  const dashes = new THREE.InstancedMesh(
    dashGeometry,
    dashMaterial,
    dividerOffsets.length * dashCountPerDivider
  );
  const dummy = new THREE.Object3D();
  let index = 0;
  for (const x of dividerOffsets) {
    for (let z = 8; z < length; z += 18) {
      dummy.position.set(x, 0.035, z);
      dummy.rotation.set(0, 0, 0);
      dummy.scale.set(1, 1, 1);
      dummy.updateMatrix();
      dashes.setMatrixAt(index++, dummy.matrix);
    }
  }
  dashes.count = index;
  dashes.instanceMatrix.needsUpdate = true;
  dashes.frustumCulled = false;
  dashes.name = 'bump-jump-lane-dashes';
  group.add(dashes);

  return surface;
}

export function createOpenRoadPiece({
  length = CONFIG.CAR.MAX_SPEED * 8,
  roadWidth = DEFAULT_ROAD_WIDTH,
  roadColor
} = {}) {
  positive(length, 'length');
  positive(roadWidth, 'roadWidth');

  const group = new THREE.Group();
  group.name = 'bump-jump-open-road-piece';
  makeRoadSurface(group, length, roadWidth, { roadColor });
  group.userData.roadPiece = Object.freeze({
    type: 'openRoad',
    length,
    roadWidth,
    startsStraight: true,
    endsStraight: true,
    startsFlat: true,
    endsFlat: true,
    fullWidthAtStart: true,
    fullWidthAtEnd: true
  });
  return group;
}

export function sampleClearPathCenter(points, z) {
  if (!Array.isArray(points) || points.length === 0) {
    throw new TypeError('clear-path points are required');
  }
  if (z <= points[0].z) return points[0].centerX;
  const last = points[points.length - 1];
  if (z >= last.z) return last.centerX;

  let low = 0;
  let high = points.length - 1;
  while (low + 1 < high) {
    const middle = (low + high) >> 1;
    if (points[middle].z <= z) low = middle;
    else high = middle;
  }
  const a = points[low];
  const b = points[high];
  const t = (z - a.z) / Math.max(1e-8, b.z - a.z);
  return a.centerX + (b.centerX - a.centerX) * t;
}

function createClearPath(random, hazardStartZ, hazardLength, maxShiftDistance, laneWidth, roadWidth, clearWidth) {
  const availableOffset = Math.max(0, roadWidth / 2 - clearWidth / 2 - 0.2);
  const shiftSize = Math.min(laneWidth, availableOffset);
  const laneSteps = shiftSize >= 0.5 ? [-shiftSize, 0, shiftSize] : [0];
  const segmentCount = Math.max(1, Math.ceil(hazardLength / maxShiftDistance));
  const interval = hazardLength / segmentCount;
  let laneIndex = laneSteps.length === 1 ? 0 : Math.floor(random() * 3);
  const points = [];

  for (let i = 0; i <= segmentCount; i++) {
    if (i > 0 && laneSteps.length > 1) {
      const move = Math.floor(random() * 3) - 1;
      laneIndex = Math.max(0, Math.min(2, laneIndex + move));
    }
    points.push({
      z: hazardStartZ + i * interval,
      centerX: laneSteps[laneIndex]
    });
  }

  return points;
}

function createWarningSigns(group, roadWidth, z, style = 'rock') {
  const postMaterial = new THREE.MeshStandardMaterial({
    color: 0x51565b, roughness: 0.9, flatShading: true
  });
  const boardMaterial = new THREE.MeshStandardMaterial({
    color: 0xffc34e, roughness: 0.82, flatShading: true
  });
  const symbolMaterial = new THREE.MeshStandardMaterial({
    color: 0x302b29, roughness: 1, flatShading: true
  });

  for (const side of [-1, 1]) {
    const x = side * (roadWidth / 2 + 2.1);
    addMesh(group, new THREE.BoxGeometry(0.18, 2.5, 0.18), postMaterial, x, 1.25, z);
    addMesh(group, new THREE.BoxGeometry(2.9, 2.0, 0.18), boardMaterial, x, 3.0, z);

    if (style === 'construction') {
      // Urban work-zone board: a bold barricade stripe, not a wilderness icon.
      const stripe = addMesh(group, new THREE.BoxGeometry(1.95, 0.22, 0.22),
        symbolMaterial, x, 3.0, z - 0.14);
      stripe.rotation.z = -0.42;
      addMesh(group, new THREE.BoxGeometry(0.20, 0.92, 0.22),
        symbolMaterial, x - 0.62, 3.0, z - 0.14);
      addMesh(group, new THREE.BoxGeometry(0.20, 0.92, 0.22),
        symbolMaterial, x + 0.62, 3.0, z - 0.14);
    } else if (style === 'utility') {
      // Utility-work pictogram: exposed service line and two access risers.
      addMesh(group, new THREE.BoxGeometry(1.72, 0.16, 0.22),
        symbolMaterial, x, 2.95, z - 0.14);
      for (const offset of [-0.68, 0.68]) {
        addMesh(group, new THREE.BoxGeometry(0.18, 0.92, 0.22),
          symbolMaterial, x + offset, 3.32, z - 0.14);
      }
    } else if (style === 'bridge') {
      addMesh(group, new THREE.BoxGeometry(1.85, 0.18, 0.22),
        symbolMaterial, x, 3.15, z - 0.14);
      for (const offset of [-0.72, 0.72]) {
        addMesh(group, new THREE.BoxGeometry(0.16, 0.9, 0.20),
          symbolMaterial, x + offset, 3.58, z - 0.14);
      }
    } else if (style === 'gap') {
      for (const offset of [-0.72, 0.72]) {
        addMesh(group, new THREE.BoxGeometry(0.22, 1.25, 0.22),
          symbolMaterial, x + offset, 3.05, z - 0.14);
      }
      addMesh(group, new THREE.BoxGeometry(0.55, 0.16, 0.18),
        symbolMaterial, x, 2.55, z - 0.14);
    } else {
      const firstRock = addMesh(
        group, new THREE.DodecahedronGeometry(0.62, 0),
        symbolMaterial, x - 0.38, 3.0, z - 0.12
      );
      firstRock.scale.set(1.0, 0.72, 0.35);
      const secondRock = addMesh(
        group, new THREE.DodecahedronGeometry(0.48, 0),
        symbolMaterial, x + 0.48, 2.84, z - 0.12
      );
      secondRock.scale.set(1.0, 0.8, 0.35);
    }
  }
}

function createRockInstances(group, obstacles, theme = 'default') {
  if (!obstacles.length) return;
  const isCity = theme === 'city';
  const geometry = isCity
    ? new THREE.BoxGeometry(1, 1, 1)
    : new THREE.DodecahedronGeometry(1, 0);
  const material = new THREE.MeshStandardMaterial({
    color: 0xffffff,
    roughness: 1,
    metalness: 0,
    flatShading: true
  });
  const mesh = new THREE.InstancedMesh(geometry, material, obstacles.length);
  mesh.name = isCity
    ? 'bump-jump-city-work-zone-obstacles'
    : 'bump-jump-rock-field-obstacles';
  mesh.castShadow = true;
  mesh.receiveShadow = true;
  mesh.frustumCulled = false;
  const dummy = new THREE.Object3D();

  obstacles.forEach((rock, index) => {
    // The City profile uses low-poly concrete work barriers and cargo blocks.
    // Their visible height remains aligned with the unchanged hazard collision.
    const visibleHeight = rock.radius * rock.heightScale * 2;
    dummy.position.set(rock.x, visibleHeight / 2 + 0.04, rock.z);
    dummy.rotation.set(
      isCity ? 0 : rock.rotationX,
      rock.rotationY,
      isCity ? 0 : rock.rotationZ
    );
    dummy.scale.set(
      isCity ? rock.radius * 1.45 : rock.radius,
      visibleHeight,
      isCity ? rock.radius * 0.72 : rock.radius
    );
    dummy.updateMatrix();
    mesh.setMatrixAt(index, dummy.matrix);
    mesh.setColorAt(index, new THREE.Color(rock.color));
  });

  mesh.instanceMatrix.needsUpdate = true;
  if (mesh.instanceColor) mesh.instanceColor.needsUpdate = true;
  group.add(mesh);
  return mesh;
}


function createCityObstacleInstances(group, obstacles) {
  const cityGroup = new THREE.Group();
  cityGroup.name = 'bump-jump-city-incident-and-cargo-obstacles';
  group.add(cityGroup);

  const buckets = {
    barrier: obstacles.filter(item => item.kind === 'barrier'),
    cargo: obstacles.filter(item => item.kind === 'cargo'),
    vehicle: obstacles.filter(item => item.kind === 'vehicle')
  };
  const makeInstances = (name, geometry, material, count) => {
    if (!count) return null;
    const mesh = new THREE.InstancedMesh(geometry, material, count);
    mesh.name = name;
    mesh.castShadow = true;
    mesh.receiveShadow = true;
    mesh.frustumCulled = false;
    cityGroup.add(mesh);
    return mesh;
  };
  const dummy = new THREE.Object3D();
  const write = (mesh, index, item, position, scale, rotation, color) => {
    dummy.position.copy(position);
    dummy.scale.copy(scale);
    dummy.rotation.copy(rotation);
    dummy.updateMatrix();
    mesh.setMatrixAt(index, dummy.matrix);
    if (color != null) mesh.setColorAt(index, new THREE.Color(color));
  };
  const makeMaterial = () => new THREE.MeshStandardMaterial({
    color: 0xffffff, roughness: 0.9, metalness: 0.02, flatShading: true
  });

  // Construction barriers: the collision envelope remains the existing
  // circular obstacle radius; the visible blocks fit entirely inside it.
  const barrierGeometry = new THREE.BoxGeometry(1, 1, 1);
  const barriers = buckets.barrier.length ? makeInstances(
    'bump-jump-city-concrete-barriers', barrierGeometry, makeMaterial(),
    buckets.barrier.length
  ) : null;
  const stripeGeometry = new THREE.BoxGeometry(1, 0.14, 1);
  const stripes = buckets.barrier.length ? makeInstances(
    'bump-jump-city-barrier-stripes', stripeGeometry, makeMaterial(),
    buckets.barrier.length
  ) : null;
  if (barriers && stripes) buckets.barrier.forEach((item, index) => {
    const height = item.radius * item.heightScale * 2;
    const rotation = new THREE.Euler(0, item.rotationY, 0);
    write(barriers, index, item,
      new THREE.Vector3(item.x, height / 2 + 0.04, item.z),
      new THREE.Vector3(item.radius * 1.7, height, item.radius * 0.7),
      rotation, item.color);
    write(stripes, index, item,
      new THREE.Vector3(item.x, height * 0.70 + 0.04, item.z),
      new THREE.Vector3(item.radius * 1.68, 1, item.radius * 0.68),
      rotation, 0xe5a33e);
  });
  if (barriers) barriers.instanceMatrix.needsUpdate = true;
  if (barriers?.instanceColor) barriers.instanceColor.needsUpdate = true;
  if (stripes) stripes.instanceMatrix.needsUpdate = true;
  if (stripes?.instanceColor) stripes.instanceColor.needsUpdate = true;

  // Commercial cargo spill: low-poly pallet/crate blocks use warm timber tones.
  const cargo = buckets.cargo.length ? makeInstances(
    'bump-jump-city-cargo-crates', new THREE.BoxGeometry(1, 1, 1),
    makeMaterial(), buckets.cargo.length
  ) : null;
  if (cargo) buckets.cargo.forEach((item, index) => {
    const height = item.radius * item.heightScale * 2;
    write(cargo, index, item,
      new THREE.Vector3(item.x, height / 2 + 0.04, item.z),
      new THREE.Vector3(item.radius * 1.3, height, item.radius * 1.3),
      new THREE.Euler(0, item.rotationY, 0), item.color);
  });
  if (cargo) cargo.instanceMatrix.needsUpdate = true;
  if (cargo?.instanceColor) cargo.instanceColor.needsUpdate = true;

  // Disabled urban vehicles: separate instanced body, cabin and wheels keep
  // the silhouette readable without allocating a unique mesh per vehicle.
  const vehicleBody = buckets.vehicle.length ? makeInstances(
    'bump-jump-city-incident-vehicle-bodies', new THREE.BoxGeometry(1, 1, 1),
    makeMaterial(), buckets.vehicle.length
  ) : null;
  const vehicleCabin = buckets.vehicle.length ? makeInstances(
    'bump-jump-city-incident-vehicle-cabins', new THREE.BoxGeometry(1, 1, 1),
    makeMaterial(), buckets.vehicle.length
  ) : null;
  const wheels = buckets.vehicle.length ? makeInstances(
    'bump-jump-city-incident-vehicle-wheels',
    new THREE.CylinderGeometry(0.22, 0.22, 0.18, 8),
    new THREE.MeshStandardMaterial({ color: 0x202329, roughness: 1, flatShading: true }),
    buckets.vehicle.length * 4
  ) : null;
  if (vehicleBody && vehicleCabin && wheels) buckets.vehicle.forEach((item, index) => {
    const height = item.radius * item.heightScale * 2;
    const bodyHeight = height * 0.62;
    const cabinHeight = height * 0.38;
    const yaw = item.rotationY;
    write(vehicleBody, index, item,
      new THREE.Vector3(item.x, bodyHeight / 2 + 0.04, item.z),
      new THREE.Vector3(item.radius * 1.2, bodyHeight, item.radius * 1.4),
      new THREE.Euler(0, yaw, 0), item.color);
    write(vehicleCabin, index, item,
      new THREE.Vector3(item.x, bodyHeight + cabinHeight / 2 + 0.04, item.z - 0.08),
      new THREE.Vector3(item.radius * 0.9, cabinHeight, item.radius * 0.72),
      new THREE.Euler(0, yaw, 0), 0x35434d);
    let wheelIndex = index * 4;
    for (const side of [-1, 1]) {
      for (const axle of [-1, 1]) {
        const localX = side * item.radius * 0.52;
        const localZ = axle * item.radius * 0.45;
        const cosine = Math.cos(yaw);
        const sine = Math.sin(yaw);
        const wheelPosition = new THREE.Vector3(
          item.x + localX * cosine + localZ * sine,
          0.24,
          item.z - localX * sine + localZ * cosine
        );
        write(wheels, wheelIndex++, item, wheelPosition,
          new THREE.Vector3(1, 1, 1),
          new THREE.Euler(0, yaw, Math.PI / 2), null);
      }
    }
  });
  if (vehicleBody) vehicleBody.instanceMatrix.needsUpdate = true;
  if (vehicleBody?.instanceColor) vehicleBody.instanceColor.needsUpdate = true;
  if (vehicleCabin) vehicleCabin.instanceMatrix.needsUpdate = true;
  if (vehicleCabin?.instanceColor) vehicleCabin.instanceColor.needsUpdate = true;
  if (wheels) wheels.instanceMatrix.needsUpdate = true;

  return cityGroup;
}

function createClearPathGuides(group, points, clearWidth, roadWidth, theme = 'default') {
  const guideGeometry = new THREE.BoxGeometry(0.17, 0.045, 3.0);
  const guideMaterial = new THREE.MeshBasicMaterial({
    color: theme === 'city' ? 0xffbd55 : GUIDE_COLOR
  });
  const zStart = points[0].z;
  const zEnd = points[points.length - 1].z;
  const countPerSide = Math.ceil((zEnd - zStart) / 12) + 1;
  const mesh = new THREE.InstancedMesh(guideGeometry, guideMaterial, countPerSide * 2);
  mesh.name = 'bump-jump-clear-path-guides';
  mesh.frustumCulled = false;
  const dummy = new THREE.Object3D();
  let index = 0;

  for (let z = zStart + 5; z < zEnd; z += 12) {
    const center = sampleClearPathCenter(points, z);
    for (const side of [-1, 1]) {
      const x = center + side * clearWidth / 2;
      if (Math.abs(x) >= roadWidth / 2 - 0.08) continue;
      dummy.position.set(x, 0.055, z);
      dummy.rotation.set(0, 0, 0);
      dummy.scale.set(1, 1, 1);
      dummy.updateMatrix();
      mesh.setMatrixAt(index++, dummy.matrix);
    }
  }

  mesh.count = index;
  mesh.instanceMatrix.needsUpdate = true;
  group.add(mesh);
  return mesh;
}


const ROAD_CURVE_STEP = 4;
const alignUp = (value, interval) => Math.ceil(value / interval - 1e-10) * interval;
const alignDown = (value, interval) => Math.floor(value / interval + 1e-10) * interval;

function createRoadWarningGroup(group, roadWidth, style = 'rock') {
  const warningGroup = new THREE.Group();
  warningGroup.name = 'bump-jump-road-warning-signs';
  createWarningSigns(warningGroup, roadWidth, 0, style);
  group.add(warningGroup);
  return warningGroup;
}

function createUrbanExcavation(group, roadWidth, startZ, endZ, options = {}) {
  const width = options.width ?? roadWidth + 18;
  const depth = Math.max(0.1, endZ - startZ);
  const material = new THREE.MeshStandardMaterial({
    color: 0x202832, roughness: 0.96, metalness: 0.04, flatShading: true
  });
  const geometry = new THREE.PlaneGeometry(width, depth);
  geometry.rotateX(-Math.PI / 2);
  const trench = addMesh(group, geometry, material,
    options.centerX ?? 0, options.y ?? -0.92, (startZ + endZ) / 2);
  trench.name = 'bump-jump-urban-excavation';
  trench.receiveShadow = true;

  // Two visible utility conduits make the opening read as street infrastructure
  // work rather than water or a natural ravine.
  const conduitMaterial = new THREE.MeshStandardMaterial({
    color: 0x8d9aa3, roughness: 0.72, metalness: 0.35, flatShading: true
  });
  for (const offset of [-0.22, 0.22]) {
    const conduit = addMesh(group,
      new THREE.CylinderGeometry(0.16, 0.16, depth, 8),
      conduitMaterial, (options.centerX ?? 0) + offset * roadWidth,
      (options.y ?? -0.92) + 0.22, (startZ + endZ) / 2);
    conduit.rotation.x = Math.PI / 2;
    conduit.name = 'bump-jump-utility-conduit';
  }
  return trench;
}

function createCityLaneBarriers(group, centerX, width, startZ, endZ) {
  const depth = endZ - startZ;
  if (depth <= 0) return;
  const barrierMaterial = new THREE.MeshStandardMaterial({
    color: 0x858d94, roughness: 0.9, metalness: 0.03, flatShading: true
  });
  const stripeMaterial = new THREE.MeshStandardMaterial({
    color: 0xe5a33e, roughness: 0.82, flatShading: true
  });
  for (const side of [-1, 1]) {
    // Keep the barrier fully outside the vehicle-safe deck envelope.
    const x = centerX + side * (width / 2 + 1.20);
    const barrier = addMesh(group,
      new THREE.BoxGeometry(0.50, 0.88, depth),
      barrierMaterial, x, 0.44, (startZ + endZ) / 2);
    barrier.name = 'bump-jump-city-concrete-barrier';
    const stripe = addMesh(group,
      new THREE.BoxGeometry(0.54, 0.18, depth),
      stripeMaterial, x, 0.73, (startZ + endZ) / 2);
    stripe.name = 'bump-jump-city-barrier-marking';
  }
}

function createWaterSurface(group, roadWidth, startZ, endZ, options = {}) {
  const width = options.width ?? roadWidth + 18;
  const y = options.y ?? -0.9;
  const material = new THREE.MeshStandardMaterial({
    color: options.color ?? 0x079edb,
    roughness: 0.34,
    metalness: 0.08,
    flatShading: true
  });
  const geometry = new THREE.PlaneGeometry(width, Math.max(0.1, endZ - startZ));
  geometry.rotateX(-Math.PI / 2);
  const water = addMesh(
    group, geometry, material,
    options.centerX ?? 0, y, (startZ + endZ) / 2
  );
  water.name = 'bump-jump-road-hazard-water';
  water.receiveShadow = true;
  return water;
}

function createBridgeDeck(group, width, startZ, endZ, options = {}) {
  const centerX = options.centerX ?? 0;
  const depth = endZ - startZ;
  const deckMaterial = new THREE.MeshStandardMaterial({
    color: options.color ?? 0x9b9a91,
    roughness: 0.94,
    metalness: 0.02,
    flatShading: true
  });
  const deck = addMesh(
    group,
    new THREE.BoxGeometry(width, options.thickness ?? 0.28, depth),
    deckMaterial,
    centerX,
    -(options.thickness ?? 0.28) / 2,
    (startZ + endZ) / 2
  );
  deck.name = 'bump-jump-road-hazard-bridge-deck';

  const edgeMaterial = new THREE.MeshStandardMaterial({
    color: 0xf5e8c8, roughness: 0.9, flatShading: true
  });
  for (const side of [-1, 1]) {
    addMesh(
      group, new THREE.BoxGeometry(0.16, 0.055, depth),
      edgeMaterial,
      centerX + side * (width / 2 - 0.12),
      0.035,
      (startZ + endZ) / 2
    );
  }

  const plankSpacing = options.plankSpacing ?? 2.8;
  const plankCount = Math.max(1, Math.floor(depth / plankSpacing));
  const plankGeometry = new THREE.BoxGeometry(width - 0.22, 0.045, 0.10);
  const plankMaterial = new THREE.MeshStandardMaterial({
    color: options.plankColor ?? 0x6e7a7f,
    roughness: 0.98,
    flatShading: true
  });
  const planks = new THREE.InstancedMesh(plankGeometry, plankMaterial, plankCount);
  planks.name = 'bump-jump-road-hazard-bridge-planks';
  const dummy = new THREE.Object3D();
  for (let i = 0; i < plankCount; i++) {
    dummy.position.set(
      centerX,
      0.035,
      startZ + (i + 0.5) * depth / plankCount
    );
    dummy.rotation.set(0, 0, 0);
    dummy.scale.set(1, 1, 1);
    dummy.updateMatrix();
    planks.setMatrixAt(i, dummy.matrix);
  }
  planks.instanceMatrix.needsUpdate = true;
  planks.frustumCulled = false;
  group.add(planks);
  return deck;
}

function createTakeoffStrip(group, roadWidth, gapStartZ, depth, theme = 'default') {
  const stripeWidth = Math.max(0.36, depth / 8);
  const stripeCount = Math.max(2, Math.floor(depth / stripeWidth));
  const materialA = new THREE.MeshStandardMaterial({
    color: theme === 'city' ? 0xffe2a3 : 0xf5e6cc,
    roughness: 0.82, flatShading: true
  });
  const materialB = new THREE.MeshStandardMaterial({
    color: theme === 'city' ? 0xe39a35 : 0xf14f43,
    roughness: 0.82, flatShading: true
  });
  const startZ = gapStartZ - depth;
  for (let i = 0; i < stripeCount; i++) {
    const material = i % 2 ? materialA : materialB;
    const stripe = addMesh(
      group,
      new THREE.BoxGeometry(roadWidth, 0.055, depth / stripeCount * 0.62),
      material,
      0,
      0.038,
      startZ + (i + 0.5) * depth / stripeCount
    );
    stripe.name = 'bump-jump-road-hazard-takeoff-stripe';
  }
}

function createSideRouteSigns(group, roadWidth, z, bridgeSide) {
  const postMaterial = new THREE.MeshStandardMaterial({
    color: 0x50575d, roughness: 0.9
  });
  const boardMaterial = new THREE.MeshStandardMaterial({
    color: 0xffd05d, roughness: 0.82, flatShading: true
  });
  const arrowMaterial = new THREE.MeshStandardMaterial({
    color: 0x27333a, roughness: 0.9, flatShading: true
  });
  for (const side of [-1, 1]) {
    const x = side * (roadWidth / 2 + 2.1);
    addMesh(group, new THREE.BoxGeometry(0.16, 2.1, 0.16),
      postMaterial, x, 1.05, z);
    addMesh(group, new THREE.BoxGeometry(2.25, 1.35, 0.16),
      boardMaterial, x, 2.38, z);
    const direction = bridgeSide;
    addMesh(group, new THREE.BoxGeometry(1.02, 0.14, 0.12),
      arrowMaterial, x, 2.38, z - 0.12);
    const head = addMesh(
      group, new THREE.ConeGeometry(0.48, 0.78, 4),
      arrowMaterial, x + direction * 0.55, 2.38, z - 0.12
    );
    head.rotation.z = -direction * Math.PI / 2;
  }
}

function createLinkedJumpMarker(group, roadWidth) {
  const x = -roadWidth / 2 - 2.1;
  const post = new THREE.MeshStandardMaterial({
    color: 0x4e555b, roughness: 0.9
  });
  const board = new THREE.MeshStandardMaterial({
    color: 0xffd05d, roughness: 0.84, flatShading: true
  });
  const ink = new THREE.MeshStandardMaterial({
    color: 0x27333a, roughness: 0.9, flatShading: true
  });
  addMesh(group, new THREE.BoxGeometry(0.16, 2.0, 0.16), post, x, 1.0, 0);
  addMesh(group, new THREE.BoxGeometry(2.35, 1.55, 0.18), board, x, 2.35, 0);
  const symbol = new THREE.Group();
  symbol.position.set(x, 2.35, -0.14);
  group.add(symbol);
  const slashA = new THREE.Mesh(new THREE.BoxGeometry(0.12, 0.95, 0.10), ink);
  slashA.rotation.z = Math.PI / 4;
  slashA.position.x = -0.55;
  const slashB = slashA.clone();
  slashB.rotation.z = -Math.PI / 4;
  slashB.position.x = -0.55;
  symbol.add(slashA, slashB);
  for (const [yy, xx, ww] of [
    [0.38, 0.48, 0.55], [0, 0.70, 1.0], [-0.38, 0.48, 0.55]
  ]) {
    const bar = new THREE.Mesh(new THREE.BoxGeometry(ww, 0.12, 0.10), ink);
    bar.position.set(xx, yy, 0);
    symbol.add(bar);
  }
  const diagonal = new THREE.Mesh(new THREE.BoxGeometry(0.12, 0.86, 0.10), ink);
  diagonal.rotation.z = Math.PI / 4;
  diagonal.position.set(0.94, 0, 0);
  symbol.add(diagonal);
}

function pickStepAligned(random, min, max, step = ROAD_CURVE_STEP) {
  const lower = alignUp(min, step);
  const upper = alignDown(max, step);
  if (upper < lower) {
    throw new RangeError('no valid road-hazard length fits the road geometry step');
  }
  const count = Math.floor((upper - lower) / step) + 1;
  return lower + Math.floor(random() * count) * step;
}

function makeHazardGroup(name, roadWidth, warningStyle, theme = 'default') {
  const group = new THREE.Group();
  group.name = name;
  const cityStyle = theme === 'city'
    ? (warningStyle === 'gap' ? 'utility' :
      (warningStyle === 'rock' || warningStyle === 'bridge') ? 'construction' : warningStyle)
    : warningStyle;
  const warningGroup = createRoadWarningGroup(group, roadWidth, cityStyle);
  return { group, warningGroup };
}

function makePieceMetadata(type, roadWidth, properties) {
  return Object.freeze({
    type,
    roadWidth,
    startsStraight: true,
    endsStraight: true,
    startsFlat: true,
    endsFlat: true,
    fullWidthAtStart: true,
    fullWidthAtEnd: true,
    ...properties
  });
}

export function createNarrowBridgePiece({
  metrics,
  random,
  seed = 1,
  roadWidth = metrics?.roadWidth ?? DEFAULT_ROAD_WIDTH,
  theme = 'default'
} = {}) {
  if (!metrics || typeof metrics !== 'object') {
    throw new TypeError('runtime road metrics are required');
  }
  positive(roadWidth, 'roadWidth');
  const rng = typeof random === 'function' ? random : createSeededRandom(seed);
  const bridgeLength = pickStepAligned(
    rng, metrics.narrowBridgeMinLength, metrics.narrowBridgeMaxLength
  );
  const warningLead = metrics.narrowBridgeWarningLead;
  const bridgeStartZ = alignUp(warningLead, ROAD_CURVE_STEP);
  const bridgeEndZ = bridgeStartZ + bridgeLength;
  const totalLength = alignUp(
    bridgeEndZ + metrics.u,
    CONFIG.ROAD.SEGMENT_LENGTH
  );
  const { group, warningGroup } = makeHazardGroup(
    'bump-jump-narrow-bridge-piece', roadWidth, 'bridge', theme
  );
  // In City, this existing narrow-deck encounter becomes a temporary lane
  // diversion around damaged street infrastructure, not a bridge or tunnel.
  if (theme === 'city') {
    createUrbanExcavation(group, roadWidth, bridgeStartZ - 8, bridgeEndZ + 8, {
      width: roadWidth + 18, y: -0.90
    });
  } else {
    createWaterSurface(group, roadWidth, bridgeStartZ - 8, bridgeEndZ + 8, {
      width: roadWidth + 18, y: -0.90
    });
  }
  createBridgeDeck(group, metrics.narrowBridgeWidth, bridgeStartZ, bridgeEndZ, {
    color: theme === 'city' ? 0x77828b : 0x8d9694,
    plankColor: theme === 'city' ? 0xd1a04b : 0xb7b6a7,
    plankSpacing: theme === 'city' ? 1.8 : 2.5
  });
  if (theme === 'city') {
    createCityLaneBarriers(group, 0, metrics.narrowBridgeWidth,
      bridgeStartZ, bridgeEndZ);
  }

  group.userData.roadPiece = makePieceMetadata('narrowBridge', roadWidth, {
    warningZ: 0,
    warningLead,
    hazardStartZ: bridgeStartZ,
    hazardEndZ: bridgeEndZ,
    hazardLength: bridgeLength,
    runout: totalLength - bridgeEndZ,
    totalLength,
    zoneEndZ: totalLength,
    bridgeWidth: metrics.narrowBridgeWidth,
    bridgeStartZ,
    bridgeEndZ,
    centerX: 0,
    markerRanges: [{ start: bridgeStartZ, end: bridgeEndZ }],
    hazardRanges: [{ start: bridgeStartZ, end: bridgeEndZ }],
    replaceSurfaceRanges: [{ start: bridgeStartZ, end: bridgeEndZ }],
    openRoadRanges: [],
    openEdgeRanges: [{ start: bridgeStartZ, end: bridgeEndZ }],
    warningGroup,
    decorations: group.children.filter(child => child !== warningGroup)
  });
  return group;
}

export function createWashedOutRoadPiece({
  metrics,
  random,
  seed = 1,
  roadWidth = metrics?.roadWidth ?? DEFAULT_ROAD_WIDTH,
  sideBridgeWidth = metrics?.sideBridgeWidth ?? roadWidth * 0.33,
  theme = 'default'
} = {}) {
  if (!metrics || typeof metrics !== 'object') {
    throw new TypeError('runtime road metrics are required');
  }
  positive(roadWidth, 'roadWidth');
  positive(sideBridgeWidth, 'sideBridgeWidth');
  const rng = typeof random === 'function' ? random : createSeededRandom(seed);
  const limits = getJumpGapLimits(metrics, metrics.jMin, 0.30, 0.50);
  const gapLength = pickStepAligned(rng, limits.minGap, limits.maxGap);
  const gapStartZ = alignUp(metrics.washedOutRoadWarningLead, ROAD_CURVE_STEP);
  const gapEndZ = gapStartZ + gapLength;
  const bridgeStartZ = Math.max(0, gapStartZ - metrics.u);
  const bridgeEndZ = gapEndZ + metrics.washedOutRoadRunout;
  const side = rng() < 0.5 ? -1 : 1;
  const bridgeCenterX = side * roadWidth * 0.22;
  const totalLength = alignUp(
    bridgeEndZ + metrics.u,
    CONFIG.ROAD.SEGMENT_LENGTH
  );
  const { group, warningGroup } = makeHazardGroup(
    'bump-jump-washed-out-road-piece', roadWidth, 'gap', theme
  );
  if (theme === 'city') {
    createUrbanExcavation(group, roadWidth, gapStartZ - 8, gapEndZ + 8, {
      width: roadWidth + 18, y: -1.05
    });
  } else {
    createWaterSurface(group, roadWidth, gapStartZ - 8, gapEndZ + 8, {
      width: roadWidth + 18, y: -1.05
    });
  }
  createBridgeDeck(group, sideBridgeWidth, bridgeStartZ, bridgeEndZ, {
    centerX: bridgeCenterX,
    color: theme === 'city' ? 0x77828b : 0x9a9380,
    plankColor: theme === 'city' ? 0xd1a04b : 0xc9ad7d,
    plankSpacing: theme === 'city' ? 1.8 : 2.25
  });
  createSideRouteSigns(
    group, roadWidth, Math.max(12, gapStartZ - 0.45 * metrics.u), side
  );

  group.userData.roadPiece = makePieceMetadata('washedOutRoad', roadWidth, {
    warningZ: 0,
    warningLead: metrics.washedOutRoadWarningLead,
    hazardStartZ: gapStartZ,
    hazardEndZ: gapEndZ,
    hazardLength: gapLength,
    runout: totalLength - gapEndZ,
    totalLength,
    zoneEndZ: totalLength,
    gapStartZ,
    gapEndZ,
    gapLength,
    jumpSpeed: metrics.jMin,
    sideBridgeWidth,
    sideBridgeSide: side,
    sideBridgeCenterX: bridgeCenterX,
    sideBridgeStartZ: bridgeStartZ,
    sideBridgeEndZ: bridgeEndZ,
    markerRanges: [{ start: gapStartZ, end: gapEndZ }],
    hazardRanges: [{ start: gapStartZ, end: gapEndZ }],
    replaceSurfaceRanges: [],
    openRoadRanges: [{ start: gapStartZ, end: gapEndZ }],
    openEdgeRanges: [{ start: gapStartZ, end: gapEndZ }],
    warningGroup,
    decorations: group.children.filter(child => child !== warningGroup)
  });
  return group;
}

function createJumpGapData(metrics, random, fractionMin, fractionMax) {
  const limits = getJumpGapLimits(
    metrics, metrics.jMin, fractionMin, fractionMax
  );
  const gapLength = pickStepAligned(random, limits.minGap, limits.maxGap);
  return { gapLength, limits };
}

function createJumpWaterAndTakeoff(group, roadWidth, gaps, metrics, theme = 'default') {
  for (const gap of gaps) {
    // City openings are utility excavations; other environments retain water.
    if (theme === 'city') {
      createUrbanExcavation(group, roadWidth, gap.startZ - 8, gap.endZ + 8, {
        width: roadWidth + 22, y: -1.15
      });
    } else {
      createWaterSurface(group, roadWidth, gap.startZ - 8, gap.endZ + 8, {
        width: roadWidth + 22,
        y: -1.15
      });
    }
    createTakeoffStrip(
      group, roadWidth, gap.startZ, metrics.takeoffBandDepth, theme
    );
  }
}

export function createWashedOutBridgePiece({
  metrics,
  random,
  seed = 1,
  roadWidth = metrics?.roadWidth ?? DEFAULT_ROAD_WIDTH,
  theme = 'default'
} = {}) {
  if (!metrics || typeof metrics !== 'object') {
    throw new TypeError('runtime road metrics are required');
  }
  positive(roadWidth, 'roadWidth');
  const rng = typeof random === 'function' ? random : createSeededRandom(seed);
  const { gapLength } = createJumpGapData(metrics, rng, 0.40, 0.60);
  const gapStartZ = alignUp(
    metrics.jumpWarningLead(gapLength),
    ROAD_CURVE_STEP
  );
  const gapEndZ = gapStartZ + gapLength;
  const minimumRunout = metrics.jumpRunout(gapLength);
  const totalLength = alignUp(
    gapEndZ + minimumRunout,
    CONFIG.ROAD.SEGMENT_LENGTH
  );
  const gap = { startZ: gapStartZ, endZ: gapEndZ, length: gapLength };
  const { group, warningGroup } = makeHazardGroup(
    'bump-jump-washed-out-bridge-piece', roadWidth, 'gap', theme
  );
  createJumpWaterAndTakeoff(group, roadWidth, [gap], metrics, theme);

  group.userData.roadPiece = makePieceMetadata('washedOutBridge', roadWidth, {
    warningZ: 0,
    warningLead: gapStartZ,
    hazardStartZ: gapStartZ,
    hazardEndZ: gapEndZ,
    hazardLength: gapLength,
    runout: totalLength - gapEndZ,
    totalLength,
    zoneEndZ: totalLength,
    jumpSpeed: metrics.jMin,
    gapStartZ,
    gapEndZ,
    gapLength,
    gaps: [gap],
    jumpCount: 1,
    requiredJumpEvents: 1,
    markerRanges: [{ start: gapStartZ, end: gapEndZ }],
    hazardRanges: [{ start: gapStartZ, end: gapEndZ }],
    replaceSurfaceRanges: [],
    openRoadRanges: [{ start: gapStartZ, end: gapEndZ }],
    openEdgeRanges: [{ start: gapStartZ, end: gapEndZ }],
    warningGroup,
    decorations: group.children.filter(child => child !== warningGroup)
  });
  return group;
}

export function createLinkedBridgeJumpsPiece({
  metrics,
  random,
  seed = 1,
  roadWidth = metrics?.roadWidth ?? DEFAULT_ROAD_WIDTH,
  theme = 'default'
} = {}) {
  if (!metrics || typeof metrics !== 'object') {
    throw new TypeError('runtime road metrics are required');
  }
  positive(roadWidth, 'roadWidth');
  const rng = typeof random === 'function' ? random : createSeededRandom(seed);
  const first = createJumpGapData(metrics, rng, 0.40, 0.60);
  const second = createJumpGapData(metrics, rng, 0.40, 0.60);
  const firstStartZ = alignUp(
    metrics.jumpWarningLead(first.gapLength),
    ROAD_CURVE_STEP
  );
  const firstEndZ = firstStartZ + first.gapLength;
  const interGapRun = metrics.airDistanceAtMaxSpeed - first.gapLength +
    Math.max(2.5 * metrics.u, metrics.accelerationDistance);
  const secondStartZ = alignUp(
    firstEndZ + interGapRun,
    ROAD_CURVE_STEP
  );
  const secondEndZ = secondStartZ + second.gapLength;
  const runout = metrics.jumpRunout(second.gapLength);
  const totalLength = alignUp(
    secondEndZ + runout,
    CONFIG.ROAD.SEGMENT_LENGTH
  );
  const gaps = [
    { startZ: firstStartZ, endZ: firstEndZ, length: first.gapLength },
    { startZ: secondStartZ, endZ: secondEndZ, length: second.gapLength }
  ];
  const { group, warningGroup } = makeHazardGroup(
    'bump-jump-linked-bridge-jumps-piece', roadWidth, 'gap', theme
  );
  createJumpWaterAndTakeoff(group, roadWidth, gaps, metrics, theme);
  createLinkedJumpMarker(group, roadWidth);

  group.userData.roadPiece = makePieceMetadata('linkedBridgeJumps', roadWidth, {
    warningZ: 0,
    warningLead: firstStartZ,
    hazardStartZ: firstStartZ,
    hazardEndZ: secondEndZ,
    hazardLength: first.gapLength + second.gapLength,
    runout: totalLength - secondEndZ,
    totalLength,
    zoneEndZ: totalLength,
    jumpSpeed: metrics.jMin,
    gaps,
    jumpCount: 2,
    requiredJumpEvents: 1,
    interGapRun,
    markerRanges: gaps.map(gap => ({ start: gap.startZ, end: gap.endZ })),
    hazardRanges: gaps.map(gap => ({ start: gap.startZ, end: gap.endZ })),
    replaceSurfaceRanges: [],
    openRoadRanges: gaps.map(gap => ({ start: gap.startZ, end: gap.endZ })),
    openEdgeRanges: gaps.map(gap => ({ start: gap.startZ, end: gap.endZ })),
    warningGroup,
    decorations: group.children.filter(child => child !== warningGroup)
  });
  return group;
}

export function createRockFieldPiece({
  metrics,
  random,
  seed = 1,
  length,
  roadWidth = metrics?.roadWidth ?? DEFAULT_ROAD_WIDTH,
  carWidth = metrics?.carWidth ?? CONFIG.CAR.BODY_HALF_WIDTH * 2,
  laneWidth = roadWidth / 4.9,
  clearWidth,
  theme = 'default'
} = {}) {
  if (!metrics || typeof metrics !== 'object') {
    throw new TypeError('runtime road metrics are required');
  }
  positive(roadWidth, 'roadWidth');
  positive(carWidth, 'carWidth');
  positive(laneWidth, 'laneWidth');
  positive(metrics.rockMinLength, 'metrics.rockMinLength');
  positive(metrics.rockMaxLength, 'metrics.rockMaxLength');
  positive(metrics.rockWarningLead, 'metrics.rockWarningLead');
  positive(metrics.maxClearLineShiftDistance, 'metrics.maxClearLineShiftDistance');

  const rng = typeof random === 'function' ? random : createSeededRandom(seed);
  const rockLength = length === undefined
    ? uniformBetween(rng, metrics.rockMinLength, metrics.rockMaxLength)
    : positive(length, 'length');
  if (rockLength < metrics.rockMinLength - 1e-8 ||
      rockLength > metrics.rockMaxLength + 1e-8) {
    throw new RangeError('rock field length is outside its runtime limits');
  }

  const minimumClearWidth = Math.max(roadWidth * 0.42, carWidth * 1.5);
  const maximumClearWidth = Math.min(roadWidth * 0.52, roadWidth - carWidth * 2);
  if (maximumClearWidth < minimumClearWidth) {
    throw new RangeError('road is too narrow to provide the required clear path');
  }
  const safeClearWidth = clearWidth === undefined
    ? uniformBetween(rng, minimumClearWidth, maximumClearWidth)
    : positive(clearWidth, 'clearWidth');
  if (safeClearWidth < minimumClearWidth - 1e-8 ||
      safeClearWidth > maximumClearWidth + 1e-8) {
    throw new RangeError('clear path width is outside its runtime limits');
  }

  const warningLead = Math.max(metrics.rockWarningLead, 3 * metrics.u);
  const hazardStartZ = warningLead;
  const hazardEndZ = hazardStartZ + rockLength;
  const minimumRunout = metrics.u;
  const unalignedEnd = hazardEndZ + minimumRunout;
  const totalLength = Math.ceil(unalignedEnd / CONFIG.ROAD.SEGMENT_LENGTH) *
    CONFIG.ROAD.SEGMENT_LENGTH;
  const runout = totalLength - hazardEndZ;
  const group = new THREE.Group();
  group.name = theme === 'city'
    ? 'bump-jump-city-work-zone-piece'
    : 'bump-jump-rock-field-piece';
  // Keep the existing Track asphalt mesh visible. Track.update() rebuilds it
  // against the flattened Bump & Jump path, preserving the active asphalt
  // texture, theme tint, edges and lane markings through this rock-only piece.
  const warningZ = 0;
  const warningGroup = new THREE.Group();
  warningGroup.name = 'bump-jump-rock-warning-signs';
  createWarningSigns(warningGroup, roadWidth, warningZ,
    theme === 'city' ? 'construction' : 'rock');
  group.add(warningGroup);

  const clearPath = createClearPath(
    rng, hazardStartZ, rockLength,
    metrics.maxClearLineShiftDistance,
    laneWidth, roadWidth, safeClearWidth
  );
  const clearHalf = safeClearWidth / 2;
  const obstacles = [];
  const rowSpacing = Math.max(7, Math.min(11, metrics.u * 0.12));
  const candidateSpacing = Math.max(2.3, roadWidth / 8.5);
  const edgeMargin = 1.9;

  for (let z = hazardStartZ + 4; z < hazardEndZ - 2; z += rowSpacing) {
    const rowJitter = uniformBetween(rng, -0.8, 0.8);
    for (let x = -roadWidth / 2 + edgeMargin; x <= roadWidth / 2 - edgeMargin; x += candidateSpacing) {
      const rockRadius = uniformBetween(rng, 1.15, 1.85);
      const rockX = x + rowJitter + uniformBetween(rng, -0.35, 0.35);
      const rockZ = z + uniformBetween(rng, -1.0, 1.0);
      if (Math.abs(rockX) + rockRadius > roadWidth / 2 - 0.12) continue;
      const actualPathCenter = sampleClearPathCenter(clearPath, rockZ);
      if (Math.abs(rockX - actualPathCenter) < clearHalf + rockRadius + 0.30) continue;
      const kind = theme === 'city'
        ? ['barrier', 'cargo', 'vehicle'][obstacles.length % 3]
        : 'rock';
      obstacles.push({
        x: rockX,
        z: rockZ,
        radius: rockRadius,
        heightScale: theme === 'city'
          ? uniformBetween(rng, 0.42, 0.62)
          : uniformBetween(rng, 0.68, 1.22),
        rotationX: uniformBetween(rng, -0.18, 0.18),
        rotationY: uniformBetween(rng, 0, Math.PI * 2),
        rotationZ: uniformBetween(rng, -0.18, 0.18),
        kind,
        color: theme === 'city'
          ? chooseCityObstacleColor(rng, kind)
          : ROCK_PALETTE[Math.floor(rng() * ROCK_PALETTE.length)]
      });
    }
  }

  const obstacleMesh = theme === 'city'
    ? createCityObstacleInstances(group, obstacles)
    : createRockInstances(group, obstacles);
  const clearGuides = createClearPathGuides(
    group, clearPath, safeClearWidth, roadWidth, theme
  );

  group.userData.roadPiece = Object.freeze({
    type: 'rockField',
    roadWidth,
    warningZ,
    warningLead,
    hazardStartZ,
    hazardEndZ,
    hazardLength: rockLength,
    runout,
    zoneEndZ: totalLength,
    totalLength,
    clearWidth: safeClearWidth,
    startsStraight: true,
    endsStraight: true,
    startsFlat: true,
    endsFlat: true,
    fullWidthAtStart: true,
    fullWidthAtEnd: true,
    clearPathPoints: clearPath,
    obstacles,
    hazardRanges: [{ start: hazardStartZ, end: hazardEndZ }],
    markerRanges: [{ start: hazardStartZ, end: hazardEndZ }],
    jumpCount: 0,
    requiredJumpEvents: 0,
    warningGroup,
    obstacleMesh,
    clearGuides,
    decorations: [
      ...(obstacleMesh ? [obstacleMesh] : []),
      clearGuides
    ]
  });
  return group;
}
