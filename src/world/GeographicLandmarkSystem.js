import * as THREE from '../../vendor/three.module.js';
import { sampleRoadRelativeGroundPosition } from './RoadRelativeTerrain.js';

const LOOKAHEAD_METERS = 3600;
const CLEANUP_BEHIND_METERS = 2800;
const UPDATE_INTERVAL_METERS = 24;

const LANDMARK_ARCHETYPES = Object.freeze({
  'coastal-headland': { kind: 'rock-ridge', side: -1, offset: 210, scale: 1.22, palette: 'coast' },
  'coastal-ridge': { kind: 'coastal-ridge', side: -1, offset: 204, scale: 1.2, palette: 'coast' },
  'inland-ridge': { kind: 'rock-ridge', side: 1, offset: 200, scale: 1.18, palette: 'earth' },
  'desert-mesa-field': { kind: 'mesa-field', side: 1, offset: 180, scale: 1.3, palette: 'desert' },
  'weathered-mesa': { kind: 'mesa-field', side: -1, offset: 195, scale: 1.12, palette: 'desert' },
  'wooded-ridge': { kind: 'forest-ridge', side: 1, offset: 195, scale: 1.12, palette: 'forest' },
  'forest-canopy-line': { kind: 'tree-line', side: 1, offset: 194, scale: 1.02, palette: 'forest' },
  'forest-edge-clearance': { kind: 'tree-line', side: -1, offset: 188, scale: 0.96, palette: 'forest' },
  'distant-city-skyline': { kind: 'skyline', side: 1, offset: 185, scale: 1.24, palette: 'city' },
  'urban-entry-structure': { kind: 'urban-gate', side: -1, offset: 172, scale: 1.02, palette: 'city' },
  'city-skyline-receding': { kind: 'skyline', side: 1, offset: 185, scale: 1.18, palette: 'city' },
  'distant-snow-peaks': { kind: 'alpine-ridge', side: 1, offset: 150, scale: 1.38, palette: 'snow' },
  'alpine-pass-marker': { kind: 'pass-marker', side: 1, offset: 150, scale: 1.0, palette: 'snow' },
  'alpine-summit': { kind: 'alpine-ridge', side: -1, offset: 150, scale: 1.34, palette: 'snow' },
  'forest-valley': { kind: 'forest-ridge', side: -1, offset: 190, scale: 1.06, palette: 'forest' },
  'coastal-waterline': { kind: 'coastal-ridge', side: -1, offset: 190, scale: 1.18, palette: 'coast' },
  'coastal-waterline-receding': { kind: 'coastal-ridge', side: -1, offset: 190, scale: 1.16, palette: 'coast' },
  'forest-valley-receding': { kind: 'forest-ridge', side: -1, offset: 190, scale: 1.06, palette: 'forest' },
  'highland-ridge': { kind: 'alpine-ridge', side: 1, offset: 150, scale: 1.38, palette: 'snow' },
  'woodland-canopy': { kind: 'tree-line', side: 1, offset: 194, scale: 1.02, palette: 'forest' }
});

const hashString = value => {
  let hash = 2166136261;
  for (let index = 0; index < value.length; index++) {
    hash ^= value.charCodeAt(index);
    hash = Math.imul(hash, 16777619);
  }
  return hash >>> 0;
};

const random01 = (seed, salt = 0) => {
  let value = Math.imul((seed ^ salt) >>> 0, 0x45d9f3b);
  value = Math.imul(value ^ (value >>> 16), 0x45d9f3b);
  return ((value ^ (value >>> 16)) >>> 0) / 4294967296;
};

export class GeographicLandmarkSystem {
  constructor(scene) {
    if (!scene || typeof scene.add !== 'function') {
      throw new TypeError('GeographicLandmarkSystem requires a Three.js scene.');
    }
    this.scene = scene;
    this.routeSession = null;
    this.instances = new Map();
    this.journeyScratch = [];
    this.groundScratch = {};
    this.lastUpdateStation = -Infinity;
    this.geometries = {
      rockPeak: new THREE.ConeGeometry(1, 1, 7, 2),
      mesa: new THREE.CylinderGeometry(0.66, 1, 1, 7, 1),
      tree: new THREE.ConeGeometry(0.56, 1, 6, 2),
      trunk: new THREE.CylinderGeometry(0.075, 0.12, 1, 5, 1),
      building: new THREE.BoxGeometry(1, 1, 1),
      beam: new THREE.BoxGeometry(1, 1, 1)
    };
    this.materials = {
      coast: new THREE.MeshStandardMaterial({ color: 0x77766c, roughness: 1, flatShading: true }),
      earth: new THREE.MeshStandardMaterial({ color: 0x80644e, roughness: 1, flatShading: true }),
      desert: new THREE.MeshStandardMaterial({ color: 0xb9794d, roughness: 1, flatShading: true }),
      forest: new THREE.MeshStandardMaterial({ color: 0x385a43, roughness: 1, flatShading: true }),
      foliage: new THREE.MeshStandardMaterial({ color: 0x244a38, roughness: 1, flatShading: true }),
      trunk: new THREE.MeshStandardMaterial({ color: 0x574438, roughness: 1, flatShading: true }),
      city: new THREE.MeshStandardMaterial({ color: 0x45515e, roughness: 0.92, metalness: 0.08 }),
      cityLight: new THREE.MeshStandardMaterial({
        color: 0x8daeb8, emissive: 0x345a67, emissiveIntensity: 0.7, roughness: 0.7
      }),
      snow: new THREE.MeshStandardMaterial({ color: 0x82929b, roughness: 1, flatShading: true }),
      snowCap: new THREE.MeshStandardMaterial({ color: 0xe2e9e9, roughness: 1, flatShading: true })
    };
  }

  setRouteSession(session = null) {
    if (session !== null && (
      typeof session.getGeographicJourneysInRange !== 'function' ||
      typeof session.sampleRoadSurface !== 'function' ||
      typeof session.sampleTerrainField !== 'function'
    )) {
      throw new TypeError('Landmark route session must expose geographic journeys and road-relative terrain sampling.');
    }
    if (session === this.routeSession) return this;
    this.clearInstances();
    this.routeSession = session;
    this.lastUpdateStation = -Infinity;
    return this;
  }

  addMesh(group, geometry, material, position, scale, rotationY = 0) {
    const mesh = new THREE.Mesh(geometry, material);
    mesh.position.set(position[0], position[1], position[2]);
    mesh.scale.set(scale[0], scale[1], scale[2]);
    mesh.rotation.y = rotationY;
    mesh.castShadow = false;
    mesh.receiveShadow = true;
    group.add(mesh);
    return mesh;
  }

  addPeak(group, material, x, z, width, height, depth, rotation = 0) {
    return this.addMesh(group, this.geometries.rockPeak, material,
      [x, height * 0.5, z], [width, height, depth], rotation);
  }

  addTree(group, x, z, height, seed) {
    const width = height * (0.2 + random01(seed, 17) * 0.07);
    this.addMesh(group, this.geometries.trunk, this.materials.trunk,
      [x, height * 0.13, z], [width * 0.22, height * 0.26, width * 0.22]);
    this.addMesh(group, this.geometries.tree, this.materials.foliage,
      [x, height * 0.58, z], [width, height * 0.84, width], random01(seed, 23) * 0.3);
  }

  buildLandmarkGroup(landmark, seed) {
    const definition = LANDMARK_ARCHETYPES[landmark.id];
    if (!definition) return null;
    const group = new THREE.Group();
    group.name = 'geographic-landmark-' + landmark.id;
    group.userData.landmarkId = landmark.id;
    group.userData.lifecycle = landmark.lifecycle;
    const scale = definition.scale * (0.92 + random01(seed, 3) * 0.16);
    group.userData.landmarkScale = scale;
    const rockMaterial = this.materials[definition.palette] || this.materials.earth;

    if (definition.kind === 'rock-ridge' || definition.kind === 'coastal-ridge') {
      for (let index = 0; index < 6; index++) {
        const x = (index - 2.5) * 17;
        const height = 34 + random01(seed, 100 + index) * 58;
        const width = 15 + random01(seed, 200 + index) * 15;
        this.addPeak(group, rockMaterial, x, (random01(seed, 300 + index) - 0.5) * 22,
          width, height, width * (0.72 + random01(seed, 400 + index) * 0.32),
          random01(seed, 500 + index) * Math.PI);
      }
    } else if (definition.kind === 'mesa-field') {
      for (let index = 0; index < 5; index++) {
        const height = 28 + random01(seed, 600 + index) * 54;
        const radius = 13 + random01(seed, 700 + index) * 13;
        this.addMesh(group, this.geometries.mesa, rockMaterial,
          [(index - 2) * 24, height * 0.5, (random01(seed, 800 + index) - 0.5) * 32],
          [radius, height, radius * (0.72 + random01(seed, 900 + index) * 0.35)],
          random01(seed, 1000 + index) * Math.PI);
      }
    } else if (definition.kind === 'forest-ridge' || definition.kind === 'tree-line') {
      for (let index = 0; index < 7; index++) {
        const height = 28 + random01(seed, 1100 + index) * 48;
        this.addTree(group, (index - 3) * 18, (random01(seed, 1200 + index) - 0.5) * 30, height, seed + index);
      }
      if (definition.kind === 'forest-ridge') {
        for (let index = 0; index < 3; index++) {
          const height = 18 + random01(seed, 1300 + index) * 24;
          this.addPeak(group, rockMaterial, (index - 1) * 32, 15, 12, height, 13);
        }
      }
    } else if (definition.kind === 'skyline') {
      for (let index = 0; index < 8; index++) {
        const height = 42 + random01(seed, 1400 + index) * 110;
        const width = 12 + random01(seed, 1500 + index) * 12;
        const depth = 15 + random01(seed, 1600 + index) * 12;
        const x = (index - 3.5) * 17;
        this.addMesh(group, this.geometries.building, this.materials.city,
          [x, height * 0.5, (random01(seed, 1700 + index) - 0.5) * 34],
          [width, height, depth]);
        if (index % 2 === 0) {
          this.addMesh(group, this.geometries.building, this.materials.cityLight,
            [x, height * 0.58, (random01(seed, 1700 + index) - 0.5) * 34 + depth * 0.51],
            [width * 0.34, height * 0.22, 0.16]);
        }
      }
    } else if (definition.kind === 'urban-gate' || definition.kind === 'pass-marker') {
      const material = definition.kind === 'urban-gate' ? this.materials.city : this.materials.snowCap;
      const pillarWidth = definition.kind === 'urban-gate' ? 5 : 3.2;
      const pillarHeight = definition.kind === 'urban-gate' ? 48 : 26;
      this.addMesh(group, this.geometries.building, material,
        [-16, pillarHeight * 0.5, 0], [pillarWidth, pillarHeight, 5]);
      this.addMesh(group, this.geometries.building, material,
        [16, pillarHeight * 0.5, 0], [pillarWidth, pillarHeight, 5]);
      this.addMesh(group, this.geometries.beam, material,
        [0, pillarHeight + 2, 0], [42, 4, 5]);
      if (definition.kind === 'pass-marker') {
        this.addPeak(group, this.materials.snow, -31, 0, 18, 36, 18);
        this.addPeak(group, this.materials.snow, 31, 0, 18, 36, 18);
      }
    } else if (definition.kind === 'alpine-ridge') {
      for (let index = 0; index < 7; index++) {
        const height = 72 + random01(seed, 1800 + index) * 105;
        const width = 20 + random01(seed, 1900 + index) * 18;
        const x = (index - 3) * 23;
        const z = (random01(seed, 2000 + index) - 0.5) * 30;
        const capHeight = height * 0.35;
        this.addPeak(group, this.materials.snow, x, z, width, height, width * 0.8);
        this.addMesh(group, this.geometries.rockPeak, this.materials.snowCap,
          [x, height - capHeight * 0.5, z],
          [width * 0.55, capHeight, width * 0.55]);
      }
    }
    return group;
  }

  createLandmark(journey, landmark) {
    const definition = LANDMARK_ARCHETYPES[landmark.id];
    if (!definition) return null;
    const station = journey.startStation + landmark.at * journey.lengthMeters;
    const key = journey.id + ':' + Math.round(journey.boundaryStation) + ':' + landmark.id;
    const seed = hashString(key);
    const group = this.buildLandmarkGroup(landmark, seed);
    if (!group) return null;
    const lateral = definition.side * (
      this.routeSession.terrainFieldSampler.roadEdge + definition.offset
    );
    const anchor = sampleRoadRelativeGroundPosition(
      this.routeSession, station, lateral, this.groundScratch
    );
    const base = { x: anchor.x, y: anchor.y, z: anchor.z, heading: anchor.heading || 0 };
    const landmarkScale = group.userData.landmarkScale || 1;
    group.position.set(base.x, base.y, base.z);
    group.rotation.y = 0;
    for (const child of group.children) {
      const localX = child.position.x * landmarkScale;
      const localY = child.position.y * landmarkScale;
      const localZ = child.position.z * landmarkScale;
      const localRotationY = child.rotation.y;
      const childAnchor = sampleRoadRelativeGroundPosition(
        this.routeSession, station + localZ, lateral + localX, this.groundScratch
      );
      child.position.set(
        childAnchor.x - base.x,
        childAnchor.y - base.y + localY,
        childAnchor.z - base.z
      );
      child.scale.multiplyScalar(landmarkScale);
      child.rotation.y = (Number.isFinite(childAnchor.heading) ? childAnchor.heading : base.heading) +
        localRotationY;
    }
    group.userData.routeStation = station;
    group.userData.transitionId = journey.id;
    group.userData.boundaryStation = journey.boundaryStation;
    group.userData.lateral = lateral;
    this.scene.add(group);
    return { key, station, group };
  }

  update(distance) {
    if (!this.routeSession) return;
    if (!Number.isFinite(distance) || distance < 0) {
      throw new RangeError('Geographic landmark update requires a non-negative finite station.');
    }
    if (distance >= this.lastUpdateStation &&
        distance - this.lastUpdateStation < UPDATE_INTERVAL_METERS) return;
    this.lastUpdateStation = distance;
    const start = Math.max(0, distance - CLEANUP_BEHIND_METERS);
    const lookahead = Math.min(LOOKAHEAD_METERS,
      this.routeSession.config?.activeAheadMeters ?? LOOKAHEAD_METERS);
    const end = distance + lookahead;
    const sampleBehindLimit = this.routeSession.config?.activeBehindMeters ?? 0;
    const journeys = this.routeSession.getGeographicJourneysInRange(start, end, this.journeyScratch);
    for (const journey of journeys) {
      for (const landmark of journey.landmarks) {
        const station = journey.startStation + landmark.at * journey.lengthMeters;
        if (station < distance - CLEANUP_BEHIND_METERS ||
            station < distance - sampleBehindLimit || station > end) continue;
        const key = journey.id + ':' + Math.round(journey.boundaryStation) + ':' + landmark.id;
        if (!this.instances.has(key)) {
          const instance = this.createLandmark(journey, landmark);
          if (instance) this.instances.set(key, instance);
        }
      }
    }
    for (const [key, instance] of this.instances) {
      if (instance.station >= distance - CLEANUP_BEHIND_METERS) continue;
      this.scene.remove(instance.group);
      this.instances.delete(key);
    }
  }

  clearInstances() {
    for (const instance of this.instances.values()) this.scene.remove(instance.group);
    this.instances.clear();
  }

  dispose() {
    this.clearInstances();
    this.routeSession = null;
    for (const geometry of Object.values(this.geometries)) geometry.dispose();
    for (const material of Object.values(this.materials)) material.dispose();
    this.geometries = null;
    this.materials = null;
    this.journeyScratch = null;
    this.groundScratch = null;
    this.scene = null;
  }
}
