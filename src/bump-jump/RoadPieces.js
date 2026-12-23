import * as THREE from '../../vendor/three.module.js';
import { CONFIG } from '../config.js';
import { createSeededRandom, uniformBetween } from './RoadHazardPlanner.js';

const DEFAULT_ROAD_WIDTH = CONFIG.ROAD.WIDTH;
const DEFAULT_SURFACE_THICKNESS = CONFIG.ROAD.SURFACE_THICKNESS;
const ROAD_MARK_COLOR = 0xf7f0df;
const GUIDE_COLOR = 0x39e4d2;
const ROCK_PALETTE = Object.freeze([0xd86b3f, 0xc75a34, 0xe18a49, 0x94513b, 0xf0a75a]);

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

function createWarningSigns(group, roadWidth, z) {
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

function createRockInstances(group, obstacles) {
  if (!obstacles.length) return;
  const geometry = new THREE.DodecahedronGeometry(1, 0);
  const material = new THREE.MeshStandardMaterial({
    color: 0xffffff,
    roughness: 1,
    metalness: 0,
    flatShading: true
  });
  const mesh = new THREE.InstancedMesh(geometry, material, obstacles.length);
  mesh.name = 'bump-jump-rock-field-obstacles';
  mesh.castShadow = true;
  mesh.receiveShadow = true;
  mesh.frustumCulled = false;
  const dummy = new THREE.Object3D();

  obstacles.forEach((rock, index) => {
    // The dodecahedron rests on the shared road surface instead of sinking
    // into the asphalt; collision height uses this same visible rock profile.
    dummy.position.set(rock.x, rock.radius * rock.heightScale + 0.04, rock.z);
    dummy.rotation.set(rock.rotationX, rock.rotationY, rock.rotationZ);
    dummy.scale.set(rock.radius, rock.radius * rock.heightScale, rock.radius);
    dummy.updateMatrix();
    mesh.setMatrixAt(index, dummy.matrix);
    mesh.setColorAt(index, new THREE.Color(rock.color));
  });

  mesh.instanceMatrix.needsUpdate = true;
  if (mesh.instanceColor) mesh.instanceColor.needsUpdate = true;
  group.add(mesh);
  return mesh;
}

function createClearPathGuides(group, points, clearWidth, roadWidth) {
  const guideGeometry = new THREE.BoxGeometry(0.17, 0.045, 3.0);
  const guideMaterial = new THREE.MeshBasicMaterial({ color: GUIDE_COLOR });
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

export function createRockFieldPiece({
  metrics,
  random,
  seed = 1,
  length,
  roadWidth = metrics?.roadWidth ?? DEFAULT_ROAD_WIDTH,
  carWidth = metrics?.carWidth ?? CONFIG.CAR.BODY_HALF_WIDTH * 2,
  laneWidth = roadWidth / 4.9,
  clearWidth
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
  group.name = 'bump-jump-rock-field-piece';
  // Keep the existing Track asphalt mesh visible. Track.update() rebuilds it
  // against the flattened Bump & Jump path, preserving the active asphalt
  // texture, theme tint, edges and lane markings through this rock-only piece.
  const warningZ = 0;
  const warningGroup = new THREE.Group();
  warningGroup.name = 'bump-jump-rock-warning-signs';
  createWarningSigns(warningGroup, roadWidth, warningZ);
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
      obstacles.push({
        x: rockX,
        z: rockZ,
        radius: rockRadius,
        heightScale: uniformBetween(rng, 0.68, 1.22),
        rotationX: uniformBetween(rng, -0.18, 0.18),
        rotationY: uniformBetween(rng, 0, Math.PI * 2),
        rotationZ: uniformBetween(rng, -0.18, 0.18),
        color: ROCK_PALETTE[Math.floor(rng() * ROCK_PALETTE.length)]
      });
    }
  }

  const obstacleMesh = createRockInstances(group, obstacles);
  const clearGuides = createClearPathGuides(group, clearPath, safeClearWidth, roadWidth);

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
    warningGroup,
    obstacleMesh,
    clearGuides
  });
  return group;
}
