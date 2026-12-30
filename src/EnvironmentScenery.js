import * as THREE from '../vendor/three.module.js';
import { CONFIG } from './config.js';
import { ForestComposition } from './ForestComposition.js';
import { DesertComposition } from './DesertComposition.js';
import { SnowComposition } from './SnowComposition.js';
import { GeographicLandmarkSystem } from './world/GeographicLandmarkSystem.js';

const PROP_COUNT = 192;
const PROP_SPACING = 19;
const HIDDEN_SCALE = 0.001;
const COAST_SEGMENT_LENGTH = 60;
// Keep at least two visibility horizons ahead of the player, plus the ten
// trailing segments used by the rolling geometry window.
const COAST_SEGMENT_COUNT = Math.max(
  80,
  Math.ceil(CONFIG.ROAD.FOG_FAR * 2 / COAST_SEGMENT_LENGTH) + 12
);
const CITY_BLOCK_COUNT = 192;
const CITY_DISTRICT_LENGTH = 480;
const CITY_SIDEWALK_WIDTH = 3.2;
const CITY_DISTRICTS = Object.freeze([
  Object.freeze({
    id: 'commercial', height: [12, 26], width: [22, 28], length: [20.05, 20.55],
    palette: [0xd5aaa6, 0xd9b7ac, 0xcbb0b6, 0xd9bfae],
    familyWeights: [0.50, 0.08, 0.18, 0.06, 0.18]
  }),
  Object.freeze({
    id: 'downtown', height: [38, 76], width: [22, 29], length: [20.05, 20.55],
    palette: [0xc5d7e5, 0xcbdce8, 0xbfd1e1, 0xd0dfe8],
    familyWeights: [0.08, 0.42, 0.12, 0.04, 0.34]
  }),
  Object.freeze({
    id: 'residential', height: [18, 38], width: [24, 32], length: [20.05, 20.55],
    palette: [0xd1c0b4, 0xcbbfd3, 0xdac8b8, 0xc6c5d2],
    familyWeights: [0.08, 0.08, 0.58, 0.08, 0.18]
  }),
  Object.freeze({
    id: 'warehouse', height: [12, 30], width: [28, 36], length: [20.05, 20.55],
    palette: [0xc8c3bf, 0xd4c4b4, 0xbecbd0, 0xd0c5be],
    familyWeights: [0.08, 0.04, 0.12, 0.66, 0.10]
  })
]);
const CITY_BUILDING_TYPES = Object.freeze([
  Object.freeze({ id: 'storefront', heightScale: 0.92, widthScale: 1.02 }),
  Object.freeze({ id: 'glass-tower', heightScale: 1.18, widthScale: 0.88 }),
  Object.freeze({ id: 'apartment', heightScale: 0.96, widthScale: 1.00 }),
  Object.freeze({ id: 'industrial', heightScale: 0.78, widthScale: 1.10 }),
  Object.freeze({ id: 'art-deco', heightScale: 1.08, widthScale: 0.94 })
]);
const CITY_DISTRICT_SEQUENCE = Object.freeze([0, 1, 2, 0, 1, 3, 2, 1]);

const COAST_SHORE_OFFSET = CONFIG.ROAD.BARRIER_CENTER + CONFIG.ROAD.BARRIER_THICKNESS / 2 + 0.12;
const COAST_BEACH_WIDTH = 48;
const COAST_SEA_LEVEL = 0;
const COAST_CLIFF_THRESHOLD = 1.5;
// Horizon silhouettes are intentionally buried below the visible horizon line.
// Their authored bases otherwise expose flat bottom faces against the sky.
const HORIZON_BASELINE_SINK = 65;
// Keep the sea edge well beyond the farthest visible world, including elevated viewpoints.
const COAST_OCEAN_WIDTH = Math.max(180, CONFIG.ROAD.FOG_FAR * 2.5);
const ENVIRONMENT_DEFINITIONS = Object.freeze([
  {
    id: 'coast',
    props: [
      { id: 'palm', color: 0x4d986c, weight: 0.46, scale: [0.78, 1.18], offset: [22, 54] },
      { id: 'dune', color: 0xd6b77b, weight: 0.30, scale: [0.75, 1.45], offset: [28, 60] },
      { id: 'coastal-rock', color: 0x8c8d91, weight: 0.24, scale: [0.7, 1.65], offset: [22, 56] }
    ],
    horizon: 'islands'
  },
  {
    id: 'desert',
    props: [
      { id: 'cactus', color: 0x54885a, weight: 0.34, scale: [0.72, 1.28], offset: [20, 55] },
      { id: 'mesa', color: 0xb97843, weight: 0.40, scale: [0.78, 1.55], offset: [34, 70] },
      { id: 'dry-shrub', color: 0x9b7548, weight: 0.26, scale: [0.65, 1.35], offset: [18, 52] }
    ],
    horizon: 'mesas'
  },
  {
    id: 'forest',
    props: [
      { id: 'pine', color: 0x246b4b, weight: 0.56, scale: [0.78, 1.42], offset: [24, 58] },
      { id: 'forest-rock', color: 0x747d72, weight: 0.24, scale: [0.7, 1.55], offset: [22, 55] },
      { id: 'stump', color: 0x79523c, weight: 0.20, scale: [0.75, 1.3], offset: [18, 50] }
    ],
    horizon: 'ridge'
  },
  {
    id: 'city',
    // Building massing is generated as continuous rows below; this pool is
    // reserved for regularly spaced street furniture.
    props: [
      { id: 'city-streetlight', color: 0xe9c77d, weight: 1, scale: [0.88, 1.08], offset: [13.8, 14.6] }
    ],
    horizon: 'skyline'
  },
  {
    id: 'snow',
    props: [
      { id: 'snow-pine', color: 0x467d83, weight: 0.48, scale: [0.8, 1.4], offset: [24, 58] },
      { id: 'snowbank', color: 0xe5edf2, weight: 0.30, scale: [0.8, 1.5], offset: [28, 60] },
      { id: 'ice-rock', color: 0x8fa8b8, weight: 0.22, scale: [0.75, 1.5], offset: [22, 55] }
    ],
    horizon: 'peaks'
  }
]);

function hash01(value) {
  let x = Math.imul(value | 0, 0x45d9f3b);
  x = Math.imul(x ^ (x >>> 16), 0x45d9f3b);
  x = (x ^ (x >>> 16)) >>> 0;
  return x / 4294967296;
}


function mergeParts(parts, defaultColor) {
  const positions = [];
  const colors = [];
  const indices = [];
  let vertexOffset = 0;
  for (const part of parts) {
    const geometry = part.geometry;
    const rotation = part.direction
      ? new THREE.Quaternion().setFromUnitVectors(
        new THREE.Vector3(0, 1, 0), new THREE.Vector3(...part.direction).normalize()
      )
      : new THREE.Quaternion().setFromEuler(new THREE.Euler(...(part.rotation || [0, 0, 0])));
    const matrix = new THREE.Matrix4().compose(
      new THREE.Vector3(...(part.position || [0, 0, 0])),
      rotation,
      new THREE.Vector3(...(part.scale || [1, 1, 1]))
    );
    geometry.applyMatrix4(matrix);
    const attribute = geometry.getAttribute('position');
    const partColor = new THREE.Color(part.color ?? defaultColor);
    for (let i = 0; i < attribute.count; i++) {
      positions.push(attribute.getX(i), attribute.getY(i), attribute.getZ(i));
      colors.push(partColor.r, partColor.g, partColor.b);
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

function makePropGeometry(id, defaultColor) {
  const cylinder = (radiusTop, radiusBottom, height, segments = 5) =>
    new THREE.CylinderGeometry(radiusTop, radiusBottom, height, segments, 1);
  const box = (w, h, d) => new THREE.BoxGeometry(w, h, d);
  const cone = (radius, height, segments = 5) => new THREE.ConeGeometry(radius, height, segments);
  const sphere = () => new THREE.IcosahedronGeometry(1, 1);
  const parts = [];

  if (id === 'palm') {
    parts.push({ geometry: cylinder(0.28, 0.48, 12, 5), position: [0, 6, 0], rotation: [0, 0, -0.035], color: 0x79513a });
    for (let i = 0; i < 8; i++) {
      const angle = i * Math.PI * 2 / 8;
      const direction = [Math.cos(angle) * 0.82, -0.36, Math.sin(angle) * 0.82];
      parts.push({
        geometry: cone(0.48, 7.4, 5),
        position: [Math.cos(angle) * 3.0, 10.1, Math.sin(angle) * 3.0],
        direction,
        color: i % 2 ? 0x43875e : 0x559f70
      });
    }
  } else if (id === 'dune') {
    parts.push({ geometry: sphere(), position: [0, 2.1, 0], scale: [6.8, 2.1, 4.8] });
    parts.push({ geometry: sphere(), position: [3.4, 1.5, 1.2], scale: [3.8, 1.5, 3.0] });
  } else if (id === 'coastal-rock' || id === 'forest-rock' || id === 'ice-rock') {
    parts.push({ geometry: sphere(), position: [0, 3.0, 0], scale: [3.8, 3.0, 3.1] });
    parts.push({ geometry: sphere(), position: [2.1, 2.0, -0.8], scale: [2.4, 2.0, 2.5] });
  } else if (id === 'cactus') {
    parts.push({ geometry: cylinder(0.62, 0.82, 8, 6), position: [0, 4, 0], color: 0x4f8654 });
    parts.push({ geometry: cylinder(0.38, 0.48, 3.1, 5), position: [1.05, 4.7, 0], rotation: [0, 0, -Math.PI / 2] });
    parts.push({ geometry: cylinder(0.34, 0.43, 2.6, 5), position: [1.95, 6.0, 0] });
    parts.push({ geometry: cylinder(0.34, 0.44, 2.6, 5), position: [-1.0, 5.1, 0], rotation: [0, 0, Math.PI / 2] });
    parts.push({ geometry: cylinder(0.30, 0.4, 2.2, 5), position: [-1.85, 6.2, 0] });
  } else if (id === 'mesa') {
    parts.push({ geometry: cylinder(5.6, 8.8, 16, 5), position: [0, 8, 0] });
    parts.push({ geometry: cylinder(6.4, 6.8, 2.2, 5), position: [0, 16.2, 0], color: 0xd29a62 });
  } else if (id === 'dry-shrub') {
    parts.push({ geometry: sphere(), position: [0, 1.6, 0], scale: [2.8, 1.6, 2.4] });
    parts.push({ geometry: cylinder(0.12, 0.2, 2.8, 4), position: [0.6, 2.3, 0], rotation: [0, 0, -0.5] });
    parts.push({ geometry: cylinder(0.12, 0.2, 2.4, 4), position: [-0.7, 2.1, 0], rotation: [0, 0, 0.55] });
  } else if (id === 'pine' || id === 'snow-pine') {
    parts.push({ geometry: cylinder(0.32, 0.55, 10, 5), position: [0, 5, 0], color: 0x76533e });
    const snow = id === 'snow-pine';
    for (let i = 0; i < 3; i++) {
      const radius = 4.8 - i * 1.0;
      const height = 8.2 - i * 0.9;
      parts.push({ geometry: cone(radius, height, 6), position: [0, 4.1 + i * 3.4, 0], color: snow ? 0x477c69 : 0x246b4b });
      if (snow) {
        // Keep the upper snow highlight and add a broader lower-edge snow lip to each tier.
        parts.push({
          geometry: cone(radius * 0.76, height * 0.78, 6),
          position: [0, 4.45 + i * 3.4, 0],
          scale: [1.0, 0.18, 1.0],
          color: 0xeaf2f5
        });
        parts.push({
          geometry: cone(radius * 0.88, height * 0.30, 6),
          position: [0, 2.65 + i * 3.4, 0],
          scale: [1.0, 0.72, 1.0],
          color: 0xf4f8fa
        });
      }
    }
  } else if (id === 'stump') {
    parts.push({ geometry: cylinder(1.0, 1.3, 2.2, 6), position: [0, 1.1, 0] });
    parts.push({ geometry: cylinder(1.1, 1.0, 0.18, 6), position: [0, 2.2, 0], color: 0xc19a70 });
  } else if (id === 'lowrise') {
    parts.push({ geometry: box(9, 12, 8), position: [0, 6, 0] });
    parts.push({ geometry: box(7, 3, 7), position: [0.6, 13.5, 0], color: 0xd49a79 });
    parts.push({ geometry: box(3, 1.2, 3), position: [-1.4, 15.6, 0], color: 0x8f6875 });
  } else if (id === 'tower') {
    parts.push({ geometry: box(7, 20, 7), position: [0, 10, 0] });
    parts.push({ geometry: box(5.5, 4, 5.5), position: [0, 22, 0], color: 0x8999ad });
    parts.push({ geometry: box(2.2, 3, 2.2), position: [0, 25.5, 0], color: 0xe0b77c });
  } else if (id === 'streetlight') {
    parts.push({ geometry: cylinder(0.10, 0.14, 11, 5), position: [0, 5.5, 0], color: 0x59616a });
    parts.push({ geometry: cylinder(0.10, 0.10, 3.0, 5), position: [1.3, 10.8, 0], rotation: [0, 0, Math.PI / 2] });
    parts.push({ geometry: box(0.8, 0.35, 0.65), position: [2.55, 10.65, 0], color: 0xffe4a2 });
  } else if (id === 'city-streetlight') {
    // Compact lamp head keeps the pole entirely within the sidewalk strip.
    parts.push({ geometry: cylinder(0.10, 0.14, 10.8, 5), position: [0, 5.4, 0], color: 0x59616a });
    parts.push({ geometry: cylinder(0.13, 0.13, 0.42, 5), position: [0, 10.85, 0], color: 0x59616a });
    parts.push({ geometry: box(0.72, 0.22, 0.48), position: [0, 10.55, 0], color: 0xffe4a2 });
  } else if (id === 'snowbank') {
    parts.push({ geometry: sphere(), position: [0, 1.6, 0], scale: [6.2, 1.6, 4.2] });
    parts.push({ geometry: sphere(), position: [2.6, 1.7, 0.5], scale: [3.0, 1.7, 2.8] });
  }

  return mergeParts(parts, defaultColor);
}


function makeCityBuildingGeometry(familyIndex = 0) {
  const box = (w, h, d) => new THREE.BoxGeometry(w, h, d);
  const parts = [];
  const add = (w, h, d, x, y, z, color, rotation = [0, 0, 0]) =>
    parts.push({ geometry: box(w, h, d), position: [x, y, z], rotation, color });
  const windowOnX = (x, y, z, width, height, color = 0x8eb4c5) =>
    add(0.018, height, width, x, y, z, color);
  const windowOnZ = (z, y, x, width, height, color = 0x8eb4c5) =>
    add(width, height, 0.018, x, y, z, color);
  const floorBand = (y, color = 0x4b5268) => {
    add(1.006, 0.018, 0.018, 0, y, -0.505, color);
    add(1.006, 0.018, 0.018, 0, y, 0.505, color);
  };

  if (familyIndex === 0) {
    // Neon Run commercial strip: broad, low shopfronts with glass bays,
    // colored awnings, a strong sign band and a set-back upper story.
    add(1, 0.80, 1, 0, 0.40, 0, 0xd8b6a5);
    add(0.78, 0.18, 0.82, 0, 0.89, 0, 0xc9a99b);
    add(1.035, 0.035, 1.035, 0, 0.9825, 0, 0x393d55);
    add(1.08, 0.045, 0.16, 0, 0.49, 0.49, 0xffb85f);
    add(1.08, 0.045, 0.16, 0, 0.49, -0.49, 0xff8c73);
    for (const x of [-0.51, 0.51]) {
      for (let bay = 0; bay < 4; bay++) {
        const z = -0.36 + bay * 0.24;
        windowOnX(x, 0.27, z, 0.19, 0.38, bay % 2 ? 0x83b6c5 : 0x6e9eae);
        add(0.035, 0.43, 0.018, x * 1.005, 0.27, z - 0.105, 0xf2c18e);
        add(0.035, 0.43, 0.018, x * 1.005, 0.27, z + 0.105, 0xf2c18e);
        windowOnX(x, 0.73, z, 0.13, 0.085, 0x687d91);
      }
    }
    for (const z of [-0.51, 0.51]) {
      for (let bay = 0; bay < 3; bay++) {
        const x = -0.30 + bay * 0.30;
        windowOnZ(z, 0.73, x, 0.16, 0.085, 0x687d91);
      }
    }
    add(0.06, 0.035, 0.62, -0.40, 0.55, 0.51, 0xffe2a1);
    add(0.06, 0.035, 0.62, 0.40, 0.55, -0.51, 0xffd38a);
    floorBand(0.62, 0x554a55);
  } else if (familyIndex === 1) {
    // Glass tower: narrow curtain-wall shaft, stepped crown and antenna.
    add(1, 0.15, 1, 0, 0.075, 0, 0x596879);
    add(0.72, 0.72, 0.72, 0, 0.51, 0, 0x78a8ba);
    add(0.50, 0.08, 0.50, 0, 0.91, 0, 0x9eb9c7);
    add(0.045, 0.10, 0.045, 0, 0.99, 0, 0xe9c17a);
    for (const x of [-0.37, 0.37]) {
      add(0.035, 0.74, 0.035, x, 0.51, 0, 0xb2cbd2);
      for (let floor = 0; floor < 8; floor++) {
        const y = 0.19 + floor * 0.085;
        for (const z of [-0.22, 0, 0.22]) windowOnX(x * 0.99, y, z, 0.12, 0.065, floor % 3 ? 0x79aebe : 0xffc98c);
      }
    }
    for (const z of [-0.37, 0.37]) {
      add(0.035, 0.74, 0.035, 0, 0.51, z, 0xb2cbd2);
      for (let floor = 0; floor < 8; floor++) {
        const y = 0.19 + floor * 0.085;
        for (const x of [-0.22, 0, 0.22]) windowOnZ(z * 0.99, y, x, 0.12, 0.065, floor % 3 ? 0x79aebe : 0xffc98c);
      }
    }
    add(0.82, 0.025, 0.82, 0, 0.16, 0, 0x343f56);
  } else if (familyIndex === 2) {
    // Apartments: substantial mid-rise massing, repeating projecting
    // balconies, visible railings and rooftop service penthouse.
    add(1, 0.88, 0.92, 0, 0.44, 0, 0xd2bcae);
    add(0.72, 0.10, 0.72, 0, 0.93, 0, 0x8c7774);
    add(0.28, 0.08, 0.28, 0.12, 0.97, -0.10, 0xb4a49a);
    for (const x of [-0.51, 0.51]) {
      for (let floor = 0; floor < 5; floor++) {
        const y = 0.20 + floor * 0.145;
        for (const z of [-0.30, 0, 0.30]) {
          windowOnX(x, y + 0.035, z, 0.15, 0.095, 0x7896a5);
          add(0.15, 0.025, 0.22, x * 1.075, y - 0.035, z, 0xd9c9b9);
          add(0.018, 0.055, 0.22, x * 1.12, y + 0.005, z - 0.10, 0x687887);
          add(0.018, 0.055, 0.22, x * 1.12, y + 0.005, z + 0.10, 0x687887);
        }
      }
    }
    for (const z of [-0.47, 0.47]) {
      for (let floor = 0; floor < 5; floor++) {
        const y = 0.20 + floor * 0.145;
        for (const x of [-0.25, 0, 0.25]) windowOnZ(z, y + 0.035, x, 0.14, 0.095, 0x7896a5);
      }
    }
    add(0.04, 0.20, 0.04, -0.30, 0.90, -0.24, 0x76645d);
    add(0.04, 0.20, 0.04, 0.30, 0.90, 0.24, 0x76645d);
  } else if (familyIndex === 3) {
    // Industrial sheds: low broad volume, sawtooth roof, loading doors,
    // metal cladding, vents and a short exhaust stack.
    add(1, 0.60, 1, 0, 0.30, 0, 0xb1aaa0);
    add(0.52, 0.14, 1.02, -0.24, 0.67, 0, 0x777e83, [0, 0, -0.16]);
    add(0.52, 0.14, 1.02, 0.24, 0.67, 0, 0x92999b, [0, 0, 0.16]);
    for (const x of [-0.51, 0.51]) {
      for (const z of [-0.32, 0, 0.32]) {
        add(0.025, 0.36, 0.23, x, 0.22, z, 0x4c5661);
        add(0.032, 0.035, 0.26, x * 1.01, 0.405, z, 0xd7b27e);
      }
    }
    for (let band = 0; band < 5; band++) {
      const y = 0.12 + band * 0.105;
      add(0.016, 0.012, 0.98, -0.505, y, 0, 0x777d82);
      add(0.016, 0.012, 0.98, 0.505, y, 0, 0x777d82);
    }
    const vent = new THREE.CylinderGeometry(0.055, 0.07, 0.20, 6);
    parts.push({ geometry: vent, position: [-0.28, 0.84, -0.28], color: 0x555f67 });
    const vent2 = new THREE.CylinderGeometry(0.045, 0.06, 0.16, 6);
    parts.push({ geometry: vent2, position: [0.28, 0.82, 0.28], color: 0x626b70 });
  } else {
    // Art Deco landmark: stepped setbacks, strong vertical pilasters,
    // symmetrical window bays and a compact illuminated crown.
    add(1, 0.66, 1, 0, 0.33, 0, 0xd6c2a4);
    add(0.82, 0.18, 0.82, 0, 0.75, 0, 0xc7ad91);
    add(0.62, 0.12, 0.62, 0, 0.90, 0, 0xe0c8a7);
    add(0.30, 0.08, 0.30, 0, 0.98, 0, 0x9e8179);
    for (const x of [-0.48, 0.48]) {
      add(0.045, 0.88, 0.045, x, 0.44, 0, 0xf0d9b5);
      for (let floor = 0; floor < 6; floor++) {
        const y = 0.15 + floor * 0.12;
        for (const z of [-0.28, 0, 0.28]) windowOnX(x * 1.02, y, z, 0.12, 0.075, 0x6f8791);
      }
    }
    for (const z of [-0.48, 0.48]) {
      for (let floor = 0; floor < 6; floor++) {
        const y = 0.15 + floor * 0.12;
        for (const x of [-0.28, 0, 0.28]) windowOnZ(z, y, x, 0.12, 0.075, 0x6f8791);
      }
    }
    add(0.72, 0.025, 0.72, 0, 0.67, 0, 0x514c58);
  }

  const geometry = mergeParts(parts, 0xc8c8ce);
  // Normalize each authored silhouette to a 0..1 vertical envelope. The
  // instance Y scale therefore represents its true finished building height.
  const authoredHeight = geometry.boundingBox.max.y;
  if (!(authoredHeight > 0)) throw new Error('City building geometry must have positive height');
  geometry.scale(1, 1 / authoredHeight, 1);
  geometry.computeBoundingBox();
  geometry.computeBoundingSphere();
  geometry.userData.cityBuildingType = CITY_BUILDING_TYPES[familyIndex]?.id || 'unknown';
  geometry.userData.baseAtZero = Math.abs(geometry.boundingBox.min.y) < 1e-6;
  return geometry;
}

function makeCityBuildingMaterial(familyIndex) {
  const profiles = [
    { roughness: 0.88, metalness: 0.025, emissive: 0x24131a, emissiveIntensity: 0.16 },
    { roughness: 0.30, metalness: 0.34, emissive: 0x132b3a, emissiveIntensity: 0.42 },
    { roughness: 0.92, metalness: 0.015, emissive: 0x21151a, emissiveIntensity: 0.12 },
    { roughness: 0.76, metalness: 0.16, emissive: 0x1a1b1c, emissiveIntensity: 0.10 },
    { roughness: 0.68, metalness: 0.075, emissive: 0x251a17, emissiveIntensity: 0.20 }
  ];
  const profile = profiles[familyIndex];
  return new THREE.MeshStandardMaterial({
    color: 0xffffff,
    vertexColors: true,
    roughness: profile.roughness,
    metalness: profile.metalness,
    emissive: profile.emissive,
    emissiveIntensity: profile.emissiveIntensity,
    flatShading: true
  });
}

function makeHorizonProfile(id, parent) {
  const group = new THREE.Group();
  group.userData.horizonMaterials = [];
  parent.add(group);
  const addInstances = (geometry, color, count, configure) => {
    const material = new THREE.MeshStandardMaterial({
      color, roughness: 1, flatShading: true,
      transparent: true, opacity: 1, depthWrite: false
    });
    group.userData.horizonMaterials.push(material);
    const mesh = new THREE.InstancedMesh(geometry, material, count);
    mesh.frustumCulled = false;
    const dummy = new THREE.Object3D();
    for (let i = 0; i < count; i++) {
      const spec = configure(i);
      const baselineSink = id === 'islands' ? 0 : HORIZON_BASELINE_SINK;
      dummy.position.set(spec.x, spec.y - baselineSink, spec.z);
      dummy.rotation.set(spec.rx || 0, spec.ry || 0, spec.rz || 0);
      dummy.scale.set(spec.sx, spec.sy, spec.sz);
      dummy.updateMatrix();
      mesh.setMatrixAt(i, dummy.matrix);
    }
    mesh.instanceMatrix.needsUpdate = true;
    group.add(mesh);
  };

  if (id === 'islands') {
    // Sparse high cloud clusters replace the old low boulder/island silhouettes.
    const cloudGeometry = mergeParts([
      { geometry: new THREE.SphereGeometry(1, 12, 8), position: [-0.58, -0.08, 0], scale: [0.78, 0.38, 0.52] },
      { geometry: new THREE.SphereGeometry(1, 12, 8), position: [0.08, 0.02, 0], scale: [0.92, 0.48, 0.62] },
      { geometry: new THREE.SphereGeometry(1, 12, 8), position: [0.72, -0.08, 0], scale: [0.68, 0.34, 0.48] },
      { geometry: new THREE.SphereGeometry(1, 12, 8), position: [-0.18, 0.28, 0], scale: [0.48, 0.36, 0.42] },
      { geometry: new THREE.SphereGeometry(1, 12, 8), position: [0.42, 0.22, 0], scale: [0.42, 0.32, 0.38] }
    ], 0xe6e8e8);
    addInstances(cloudGeometry, 0xe6e8e8, 6, i => ({
      x: (i - 2.5) * 235,
      y: 120 + (i % 3) * 9,
      z: 900 + (i % 3) * 125,
      sx: 42 + (i % 2) * 12, sy: 15 + (i % 2) * 3, sz: 18 + (i % 2) * 5
    }));
  } else if (id === 'mesas') {
    // Three atmospheric depth bands give the horizon varied silhouettes and scale.
    addInstances(new THREE.CylinderGeometry(0.62, 1, 1, 5), 0x8d5c43, 11, i => ({
      x: (i - 5) * 138 + (i % 3) * 19, y: 28 + (i % 4) * 9, z: 690 + (i % 3) * 54,
      sx: 58 + (i % 4) * 13, sy: 66 + (i % 3) * 18, sz: 48 + (i % 5) * 11
    }));
    addInstances(new THREE.CylinderGeometry(0.78, 1, 1, 6), 0xa87552, 15, i => ({
      x: (i - 7) * 116 + (i % 4) * 13, y: 42 + (i % 5) * 8, z: 1030 + (i % 4) * 92,
      sx: 72 + (i % 4) * 12, sy: 88 + (i % 3) * 18, sz: 62 + (i % 5) * 9
    }));
    addInstances(new THREE.ConeGeometry(1, 1, 6), 0xc08b66, 19, i => ({
      x: (i - 9) * 104 + (i % 5) * 11, y: 34 + (i % 4) * 7, z: 1500 + (i % 5) * 105,
      sx: 92 + (i % 3) * 16, sy: 112 + (i % 4) * 20, sz: 76 + (i % 4) * 12
    }));
  } else if (id === 'ridge') {
    addInstances(new THREE.ConeGeometry(1, 1, 5), 0x536e68, 20, i => {
      const sy = 90 + (i % 4) * 14;
      return {
        x: (i - 9.5) * 75, y: sy / 2, z: 850 + (i % 4) * 100,
        sx: 62 + (i % 3) * 8, sy, sz: 48 + (i % 5) * 8
      };
    });
    addInstances(new THREE.ConeGeometry(1, 1, 5), 0x244f3d, 42, i => {
      const sy = 35 + (i % 5) * 9;
      return {
        x: (i - 20.5) * 34, y: sy / 2, z: 760 + (i % 3) * 42,
        sx: 12 + (i % 3) * 3, sy, sz: 12 + (i % 4) * 3
      };
    });
  } else if (id === 'skyline') {
    // Clustered skyline with a stepped central core and shorter outer blocks.
    addInstances(new THREE.BoxGeometry(1, 1, 1), 0x555d7d, 72, i => {
      const lane = i % 24;
      const row = Math.floor(i / 24);
      const centerBias = 1 - Math.min(1, Math.abs(lane - 11.5) / 12);
      const sy = 42 + centerBias * 78 + ((i * 7) % 5) * 8 + row * 4;
      return {
        x: (lane - 11.5) * 35 + (row - 1) * 18,
        y: sy / 2,
        z: 760 + row * 105 + ((i * 13) % 4) * 24,
        sx: 24 + ((i * 5) % 4) * 5,
        sy,
        sz: 22 + ((i * 3) % 4) * 6
      };
    });
  } else if (id === 'peaks') {
    // Three mountain depth bands create a layered alpine skyline rather than a single row of isolated cones.
    addInstances(new THREE.ConeGeometry(1, 1, 6), 0x526d7b, 26, i => {
      const height = 92 + (i % 5) * 16;
      return {
        x: (i - 12.5) * 68 + (i % 3) * 12, y: height / 2, z: 760 + (i % 4) * 72,
        sx: 58 + (i % 4) * 13, sy: height, sz: 48 + (i % 3) * 12
      };
    });
    addInstances(new THREE.ConeGeometry(1, 1, 7), 0x718b9a, 22, i => {
      const height = 158 + (i % 5) * 20;
      return {
        x: (i - 10.5) * 82 + (i % 4) * 9, y: height / 2, z: 1160 + (i % 5) * 88,
        sx: 64 + (i % 4) * 14, sy: height, sz: 54 + (i % 3) * 12
      };
    });
    addInstances(new THREE.ConeGeometry(1, 1, 7), 0x9aaebc, 18, i => {
      const height = 205 + (i % 5) * 24;
      return {
        x: (i - 8.5) * 98 + (i % 3) * 16, y: height / 2, z: 1760 + (i % 4) * 120,
        sx: 78 + (i % 4) * 16, sy: height, sz: 64 + (i % 3) * 14
      };
    });
    addInstances(new THREE.ConeGeometry(1, 1, 7), 0xe0e9ed, 18, i => {
      const height = 205 + (i % 5) * 24;
      return {
        x: (i - 8.5) * 98 + (i % 3) * 16, y: height * .84, z: 1760 + (i % 4) * 120,
        sx: (78 + (i % 4) * 16) * .38, sy: height * .32,
        sz: (64 + (i % 3) * 14) * .38
      };
    });
  }
  return group;
}

export class EnvironmentScenery {
  constructor(scene, getRoadPoint, horizonParent, getRoadSurfacePoint = getRoadPoint) {
    if (!scene || typeof getRoadPoint !== 'function' || !horizonParent) {
      throw new TypeError('EnvironmentScenery requires a scene, road-position resolver and horizon parent');
    }
    this.scene = scene;
    this.getRoadPoint = getRoadPoint;
    this.getRoadSurfacePoint = getRoadSurfacePoint;
    this.horizonParent = horizonParent;
    this.baseRingLength = Math.max(
      CONFIG.ROAD.SEGMENT_COUNT * CONFIG.ROAD.SEGMENT_LENGTH,
      PROP_COUNT * PROP_SPACING
    );
    this.ringLength = this.baseRingLength;
    this.dummy = new THREE.Object3D();
    this.frameLateral = new THREE.Vector3();
    this.frameUp = new THREE.Vector3();
    this.frameTangent = new THREE.Vector3();
    this.frameMatrix = new THREE.Matrix4();
    this.distance = 0;
    this.activeIndex = -1;
    this.transitionState = null;
    this.routeSession = null;
    this.activeGeographicCompositions = new Set();
    this.geographicRegionScratch = { environmentAffinity: {}, regionWeights: [] };
    this.nextPropIndex = 0;
    this.props = Array.from({ length: PROP_COUNT }, (_, slot) => ({
      slot, generation: 0, z: 10 + slot * (this.ringLength / PROP_COUNT), side: slot % 2 ? 1 : -1, offset: 24
    }));
    if (CONFIG.ENVIRONMENTS.length !== ENVIRONMENT_DEFINITIONS.length ||
      ENVIRONMENT_DEFINITIONS.some((definition, index) =>
        CONFIG.ENVIRONMENTS[index]?.prop !== definition.id)) {
      throw new Error('Environment scenery definitions must match CONFIG.ENVIRONMENTS order and IDs');
    }
    this.environments = ENVIRONMENT_DEFINITIONS.map(definition => this.createEnvironment(definition));
    this.horizonProfiles = ENVIRONMENT_DEFINITIONS.map(definition =>
      makeHorizonProfile(definition.horizon, this.horizonParent)
    );
    for (const group of this.horizonProfiles) group.visible = false;
    this.coastline = this.createCoastline();
    this.forestComposition = new ForestComposition(this.scene, this.getRoadPoint, this.ringLength);
    this.desertComposition = new DesertComposition(this.scene, this.getRoadPoint, this.ringLength);
    this.snowComposition = new SnowComposition(this.scene, this.getRoadPoint, this.ringLength);
    const environmentWeightAt = environmentId => station => {
      if (!this.routeSession?.getGeographicRegionAt) return 1;
      const region = this.routeSession.getGeographicRegionAt(station, this.geographicRegionScratch);
      const weight = region.compositionAffinity?.[environmentId] ??
        region.environmentAffinity?.[environmentId] ?? 0;
      return THREE.MathUtils.clamp(weight, 0, 1);
    };
    this.forestComposition.environmentWeightAt = environmentWeightAt('forest');
    this.desertComposition.environmentWeightAt = environmentWeightAt('desert');
    this.snowComposition.environmentWeightAt = environmentWeightAt('snow');
    this.landmarkSystem = new GeographicLandmarkSystem(this.scene);
  }

  setRouteSession(session = null) {
    this.routeSession = session;
    const activeAhead = Number(session?.config?.activeAheadMeters) || 0;
    const frameOverlap = Number(session?.config?.frameOverlapMeters) || 64;
    const drawHorizon = Math.max(0, Number(CONFIG.ROAD.FOG_FAR) || 0);
    // Route-mode pools must fit inside the rolling frame window. When leaving
    // Cup/Endless, restore the full legacy pool span used by Bump & Jump; a
    // null session has no rolling-window limit and must never collapse pools.
    const availablePoolSpan = activeAhead + frameOverlap - drawHorizon;
    this.ringLength = session
      ? Math.max(1, Math.min(this.baseRingLength, availablePoolSpan))
      : this.baseRingLength;
    for (const composition of [this.forestComposition, this.desertComposition, this.snowComposition]) {
      if (!composition) continue;
      composition.ringLength = this.ringLength;
      composition.routeSessionActive = Boolean(session);
      if (composition.weather) composition.weather.routeSessionActive = Boolean(session);
    }
    this.coastline.worldAnchor = session ? this.createCoastWorldAnchor(session) : null;
    this.coastline.segmentIndex = Number.NaN;
    this.landmarkSystem.setRouteSession(session);
    this.activeGeographicCompositions?.clear();
    if (session) {
      // Route-relative terrain owns the beach surface; retain only the separate sea-level ocean.
      this.coastline.beach.visible = false;
      this.coastline.cliff.visible = false;
    } else {
      this.coastline.beach.visible = true;
      this.coastline.cliff.visible = true;
      this.coastline.waterMaterial.transparent = false;
      this.coastline.waterMaterial.opacity = 1;
      this.coastline.waterMaterial.depthWrite = true;
    }
  }

  createEnvironment(definition) {
    const group = new THREE.Group();
    group.name = 'environment-' + definition.id;
    const archetypes = definition.props.map(spec => {
      const geometry = makePropGeometry(spec.id, spec.color);
      const material = new THREE.MeshStandardMaterial({ color: 0xffffff, vertexColors: true, roughness: 1, flatShading: true });
      const mesh = new THREE.InstancedMesh(geometry, material, PROP_COUNT);
      mesh.name = definition.id + '-' + spec.id;
      mesh.frustumCulled = false;
      mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
      group.add(mesh);
      return { ...spec, geometry, material, mesh };
    });
    let cityBlocks = null;
    if (definition.id === 'city') {
      const familyMeshes = Array.from({ length: CITY_BUILDING_TYPES.length }, (_, familyIndex) => {
        const geometry = makeCityBuildingGeometry(familyIndex);
        const material = makeCityBuildingMaterial(familyIndex);
        const mesh = new THREE.InstancedMesh(geometry, material, CITY_BLOCK_COUNT * 2);
        mesh.name = 'city-building-' + CITY_BUILDING_TYPES[familyIndex].id;
        mesh.frustumCulled = false;
        mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
        group.add(mesh);
        return { geometry, material, mesh, type: CITY_BUILDING_TYPES[familyIndex] };
      });
      const geometry = familyMeshes[0].geometry;
      const mesh = familyMeshes[0].mesh;
      const material = familyMeshes[0].material;
      const sidewalkGeometry = new THREE.BoxGeometry(1, 1, 1);
      const sidewalkMaterial = new THREE.MeshStandardMaterial({
        color: 0x656879, roughness: 1, flatShading: true
      });
      const sidewalks = new THREE.InstancedMesh(
        sidewalkGeometry, sidewalkMaterial, CITY_BLOCK_COUNT * 2
      );
      sidewalks.name = 'city-continuous-sidewalks';
      sidewalks.frustumCulled = false;
      sidewalks.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
      group.add(sidewalks);
      cityBlocks = {
        geometry, material, mesh, familyMeshes, buildingTypes: CITY_BUILDING_TYPES,
        sidewalkGeometry, sidewalkMaterial, sidewalks,
        props: Array.from({ length: CITY_BLOCK_COUNT }, (_, slot) => ({
          slot, generation: 0, z: 0
        })),
        nextIndex: 0
      };
    }
    this.scene.add(group);
    group.visible = false;
    return { ...definition, group, archetypes, cityBlocks };
  }


  createCoastline() {
    const group = new THREE.Group();
    group.name = 'coastline-ocean-and-beach';
    const beachMaterial = new THREE.MeshStandardMaterial({
      color: 0xd9c18f, roughness: 1, flatShading: true, side: THREE.DoubleSide
    });
    const beach = new THREE.Mesh(new THREE.BufferGeometry(), beachMaterial);
    beach.name = 'coast-sandy-shore';
    beach.frustumCulled = false;

    const cliffMaterial = new THREE.MeshStandardMaterial({
      color: 0x8b7866, roughness: 1, flatShading: true, side: THREE.DoubleSide
    });
    const cliff = new THREE.Mesh(new THREE.BufferGeometry(), cliffMaterial);
    cliff.name = 'coast-cliff-face';
    cliff.frustumCulled = false;

    const waterMaterial = new THREE.MeshStandardMaterial({
      color: 0x12617b, roughness: 0.28, metalness: 0.08, side: THREE.DoubleSide
    });
    waterMaterial.onBeforeCompile = shader => {
      shader.uniforms.uTime = { value: waterMaterial.userData.time || 0 };
      shader.vertexShader = shader.vertexShader.replace(
        '#include <common>',
        '#include <common>\nuniform float uTime;\nvarying float vOceanWave;'
      ).replace(
        '#include <begin_vertex>',
        '#include <begin_vertex>\nvOceanWave = sin(position.x * 0.075 + position.z * 0.11 + uTime * 1.35) + sin(position.x * 0.035 - position.z * 0.065 + uTime * 0.82) * 0.65;'
      );
      shader.fragmentShader = shader.fragmentShader.replace(
        '#include <common>',
        '#include <common>\nuniform float uTime;\nvarying float vOceanWave;'
      ).replace(
        '#include <color_fragment>',
        '#include <color_fragment>\nfloat ripple = sin(vOceanWave * 3.0 + uTime * 1.7);\nfloat foam = smoothstep(0.72, 0.96, ripple);\ndiffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.58, 0.82, 0.86), foam * 0.24);\ndiffuseColor.rgb *= 0.94 + 0.06 * sin(uTime * 0.6 + vOceanWave);'
      );
      waterMaterial.userData.shader = shader;
    };
    waterMaterial.customProgramCacheKey = () => 'coast-static-sea-level-ripples-v4';
    const ocean = new THREE.Mesh(new THREE.BufferGeometry(), waterMaterial);
    ocean.name = 'coast-static-ocean';
    ocean.frustumCulled = false;
    group.add(beach, cliff, ocean);
    this.scene.add(group);
    group.visible = false;
    return {
      group, beach, beachMaterial, cliff, cliffMaterial,
      ocean, waterMaterial, segmentIndex: Number.NaN, time: 0
    };
  }

  getCoastWaterElevation(fallbackRoadY, station) {
    const sample = sampleStation => {
      const target = Math.max(0, sampleStation);
      return this.routeSession?.samplePosition
        ? this.routeSession.samplePosition(target, {}).y
        : this.getRoadSurfacePoint(target).y;
    };
    // The caller supplies the road surface at the ocean-facing road edge, not
    // the centerline. This accounts for crossfall and banking before clearance.
    const roadY = Number.isFinite(fallbackRoadY)
      ? fallbackRoadY
      : Number.isFinite(station) ? sample(station) : 0;
    const beforeY = Number.isFinite(station) ? sample(station - 3) : roadY;
    const afterY = Number.isFinite(station) ? sample(station + 3) : roadY;
    const grade = Math.abs(afterY - beforeY) / 6;
    // Keep the sea at its authored datum when the road is above it. If a
    // legacy road profile falls below sea level, lower the local water surface
    // by a clearance derived from the road section and its current grade.
    const clearance = CONFIG.ROAD.SURFACE_HALF_THICKNESS * 2 +
      grade * CONFIG.ROAD.BARRIER_CENTER;
    return Math.min(COAST_SEA_LEVEL, roadY - clearance);
  }

  createCoastWorldAnchor(session, cycleIndex = 0) {
    const entry = session?.config?.environmentSchedule?.find(item => item.environmentId === 'coast');
    if (!entry) return null;
    const cycleOffset = session.config.repeatEnvironmentSchedule
      ? cycleIndex * session.config.cycleLength : 0;
    // Anchor the fixed ocean plane to the road direction immediately after
    // the geographic handoff, not to a later midpoint that may already curve.
    const station = cycleOffset + (Number.isFinite(entry.endStation)
      ? entry.startStation + Math.min(60, (entry.endStation - entry.startStation) * 0.02)
      : entry.startStation + 300);
    const samplePosition = typeof session.samplePosition === 'function'
      ? sampleStation => session.samplePosition(sampleStation, {})
      : sampleStation => this.getRoadPoint(sampleStation);
    const center = samplePosition(station);
    const previous = samplePosition(Math.max(0, station - 3));
    const next = samplePosition(station + 3);
    const dx = next.x - previous.x;
    const dz = next.z - previous.z;
    const length = Math.hypot(dx, dz);
    if (![center.x, center.y, center.z, dx, dz, length].every(Number.isFinite) || length < 1e-6) {
      return null;
    }
    // The Coast route can sit below the global sea datum after accumulated
    // rolling elevation. A fixed sea plane at Y=0 would then cut through the
    // road. Find a conservative route-wide minimum and keep one level ocean
    // below the full Coast corridor, including its transition shoulders.
    const transition = Math.max(0, Number(session.config.transitionDistance) || 0);
    const coastStart = Math.max(0, cycleOffset + entry.startStation - transition);
    const coastEnd = cycleOffset + entry.endStation + transition;
    const roadWidth = Number(session.config.crossSectionProfile?.roadWidth) || CONFIG.ROAD.HALF_WIDTH * 2;
    const surfaceThickness = Number(session.config.crossSectionProfile?.surfaceThickness) ||
      CONFIG.ROAD.SURFACE_HALF_THICKNESS * 2;
    const sampleStep = Math.max(4, Math.min(24, Number(session.config.sampleStepMeters) || 12));
    let minimumRoadCenterY = Infinity;
    if (session.engine && Number.isFinite(coastEnd) && coastEnd >= coastStart) {
      for (let sampleStation = coastStart; sampleStation <= coastEnd; sampleStation += sampleStep) {
        minimumRoadCenterY = Math.min(minimumRoadCenterY, session.engine.sampleY(sampleStation));
      }
      minimumRoadCenterY = Math.min(minimumRoadCenterY, session.engine.sampleY(coastEnd));
    }
    if (!Number.isFinite(minimumRoadCenterY)) minimumRoadCenterY = center.y;
    // The lateral allowance covers banking/crossfall at the ocean-facing road
    // edge; the extra clearance prevents z-fighting or contact at the lowest
    // sampled point. This is a single horizontal plane for the whole Coast.
    const edgeAllowance = roadWidth * 0.25 + surfaceThickness * 0.5;
    const waterY = minimumRoadCenterY - edgeAllowance - 0.08;
    session.coastWaterLevel = waterY;
    const tangentX = dx / length;
    const tangentZ = dz / length;
    return {
      station,
      cycleIndex,
      x: center.x,
      y: center.y,
      z: center.z,
      waterY,
      tangentX,
      tangentZ,
      lateralX: tangentZ,
      lateralZ: -tangentX
    };
  }

  buildStaticCoastSurfaceGeometry(distance, startOffset, width, segmentsX, segmentsZ, heightAt) {
    const anchor = this.coastline.worldAnchor;
    if (!anchor) return this.buildCoastSurfaceGeometry(
      distance, startOffset, width, segmentsX, segmentsZ, heightAt
    );
    const template = new THREE.PlaneGeometry(width, COAST_SEGMENT_LENGTH, segmentsX, segmentsZ);
    template.rotateX(-Math.PI / 2);
    const templatePositions = template.getAttribute('position');
    const templateIndices = template.index.array;
    const verticesPerSegment = templatePositions.count;
    const positions = new Float32Array(COAST_SEGMENT_COUNT * verticesPerSegment * 3);
    const indices = new (positions.length / 3 > 65535 ? Uint32Array : Uint16Array)(
      COAST_SEGMENT_COUNT * templateIndices.length
    );
    const segmentIndex = Math.floor(distance / COAST_SEGMENT_LENGTH);
    let vertexOffset = 0;
    let indexOffset = 0;
    const samplePosition = station => this.getRoadPoint(station);
    for (let segment = 0; segment < COAST_SEGMENT_COUNT; segment++) {
      const centerAlong = (segmentIndex + segment - 10) * COAST_SEGMENT_LENGTH +
        COAST_SEGMENT_LENGTH / 2;
      for (let vertex = 0; vertex < verticesPerSegment; vertex++) {
        const lateralT = (templatePositions.getX(vertex) + width / 2) / width;
        const station = Math.max(0,
          anchor.station + centerAlong + templatePositions.getZ(vertex));
        const center = samplePosition(station);
        const previous = samplePosition(Math.max(0, station - 3));
        const next = samplePosition(station + 3);
        const tangentX = next.x - previous.x;
        const tangentZ = next.z - previous.z;
        const tangentLength = Math.hypot(tangentX, tangentZ);
        if (![center.x, center.z, tangentLength].every(Number.isFinite) || tangentLength < 1e-6) {
          throw new Error('Coast ocean requires a finite horizontal route frame at every shoreline station');
        }
        // Follow the coastline in plan view, but keep every water vertex on the
        // single fixed sea plane for this journey. The shoreline and sand band
        // therefore turn with the route without tilting the ocean surface.
        const lateralX = tangentZ / tangentLength;
        const lateralZ = -tangentX / tangentLength;
        const offset = startOffset + lateralT * width;
        const index = (segment * verticesPerSegment + vertex) * 3;
        positions[index] = center.x - lateralX * offset;
        positions[index + 1] = anchor.waterY;
        positions[index + 2] = center.z - lateralZ * offset;
      }
      for (let i = 0; i < templateIndices.length; i += 3) {
        indices[indexOffset++] = templateIndices[i] + vertexOffset;
        indices[indexOffset++] = templateIndices[i + 2] + vertexOffset;
        indices[indexOffset++] = templateIndices[i + 1] + vertexOffset;
      }
      vertexOffset += verticesPerSegment;
    }
    const geometry = new THREE.BufferGeometry();
    geometry.setAttribute('position', new THREE.BufferAttribute(positions, 3));
    geometry.setIndex(new THREE.BufferAttribute(indices, 1));
    geometry.computeVertexNormals();
    geometry.computeBoundingSphere();
    template.dispose();
    geometry.userData.staticCoastlineAnchor = anchor;
    geometry.userData.routeFollowingShoreline = true;
    geometry.userData.fixedWaterElevation = anchor.waterY;
    return geometry;
  }

  buildCoastSurfaceGeometry(distance, startOffset, width, segmentsX, segmentsZ, heightAt, roadEdgeLateral = null) {
    const template = new THREE.PlaneGeometry(width, COAST_SEGMENT_LENGTH, segmentsX, segmentsZ);
    template.rotateX(-Math.PI / 2);
    const templatePositions = template.getAttribute('position');
    const templateIndices = template.index.array;
    const verticesPerSegment = templatePositions.count;
    const positions = new Float32Array(COAST_SEGMENT_COUNT * verticesPerSegment * 3);
    const indices = new (positions.length / 3 > 65535 ? Uint32Array : Uint16Array)(
      COAST_SEGMENT_COUNT * templateIndices.length
    );
    const segmentIndex = Math.floor(distance / COAST_SEGMENT_LENGTH);
    let vertexOffset = 0;
    let indexOffset = 0;

    for (let segment = 0; segment < COAST_SEGMENT_COUNT; segment++) {
      const centerZ = (segmentIndex + segment - 10) * COAST_SEGMENT_LENGTH +
        COAST_SEGMENT_LENGTH / 2;
      for (let vertex = 0; vertex < verticesPerSegment; vertex++) {
        const lateralT = (templatePositions.getX(vertex) + width / 2) / width;
        const worldZ = centerZ + templatePositions.getZ(vertex);
        const point = this.getRoadSurfacePoint(worldZ);
        const oceanSideRoad = roadEdgeLateral === null
          ? point
          : this.getRoadSurfacePoint(worldZ, roadEdgeLateral);
        const previous = this.getRoadSurfacePoint(worldZ - 3);
        const next = this.getRoadSurfacePoint(worldZ + 3);
        const yaw = Math.atan2(next.x - previous.x, 6);
        const normalX = Math.cos(yaw);
        const normalZ = -Math.sin(yaw);
        const offset = startOffset + lateralT * width;
        const index = (segment * verticesPerSegment + vertex) * 3;
        positions[index] = point.x - normalX * offset;
        positions[index + 1] = heightAt(point.y, lateralT, worldZ, oceanSideRoad.y);
        positions[index + 2] = worldZ - normalZ * offset;
      }
      for (let i = 0; i < templateIndices.length; i += 3) {
        indices[indexOffset++] = templateIndices[i] + vertexOffset;
        indices[indexOffset++] = templateIndices[i + 2] + vertexOffset;
        indices[indexOffset++] = templateIndices[i + 1] + vertexOffset;
      }
      vertexOffset += verticesPerSegment;
    }

    const geometry = new THREE.BufferGeometry();
    geometry.setAttribute('position', new THREE.BufferAttribute(positions, 3));
    geometry.setIndex(new THREE.BufferAttribute(indices, 1));
    geometry.computeVertexNormals();
    geometry.computeBoundingSphere();
    template.dispose();
    return geometry;
  }

  buildCoastCliffGeometry(distance) {
    const positions = [];
    const indices = [];
    const segmentIndex = Math.floor(distance / COAST_SEGMENT_LENGTH);
    const seaLevel = COAST_SEA_LEVEL;
    const cliffThreshold = COAST_CLIFF_THRESHOLD;
    for (let segment = 0; segment < COAST_SEGMENT_COUNT; segment++) {
      const centerZ = (segmentIndex + segment - 10) * COAST_SEGMENT_LENGTH +
        COAST_SEGMENT_LENGTH / 2;
      const rows = 12;
      for (let row = 0; row <= rows; row++) {
        const worldZ = centerZ - COAST_SEGMENT_LENGTH / 2 + COAST_SEGMENT_LENGTH * row / rows;
        const point = this.getRoadSurfacePoint(worldZ);
        const previous = this.getRoadSurfacePoint(worldZ - 3);
        const next = this.getRoadSurfacePoint(worldZ + 3);
        const yaw = Math.atan2(next.x - previous.x, 6);
        const normalX = Math.cos(yaw);
        const normalZ = -Math.sin(yaw);
        const landY = point.y;
        const cliffTop = landY > seaLevel + cliffThreshold ? landY : seaLevel;
        const x = point.x - normalX * (CONFIG.ROAD.BARRIER_CENTER + CONFIG.ROAD.BARRIER_THICKNESS / 2 + 0.12);
        const z = worldZ - normalZ * (CONFIG.ROAD.BARRIER_CENTER + CONFIG.ROAD.BARRIER_THICKNESS / 2 + 0.12);
        positions.push(x, cliffTop, z, x, seaLevel + 0.015, z);
        if (row === 0) continue;
        const a = (segment * (rows + 1) + row - 1) * 2;
        const b = a + 2;
        if (cliffTop > seaLevel + cliffThreshold || positions[a * 3 + 1] > seaLevel + cliffThreshold) {
          indices.push(a, b, a + 1, a + 1, b, b + 1);
        }
      }
    }
    const geometry = new THREE.BufferGeometry();
    geometry.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
    geometry.setIndex(indices);
    geometry.computeVertexNormals();
    geometry.computeBoundingSphere();
    return geometry;
  }

  updateCoastline(distance, force = false) {
    const coast = this.coastline;
    if (!coast) return;
    coast.time += 1 / 60;
    coast.waterMaterial.userData.time = coast.time;
    if (coast.waterMaterial.userData.shader) {
      coast.waterMaterial.userData.shader.uniforms.uTime.value = coast.time;
    }
    if (this.routeSession) {
      const cycleIndex = this.routeSession.config?.repeatEnvironmentSchedule
        ? Math.floor(Math.max(0, distance) / this.routeSession.config.cycleLength) : 0;
      if (!coast.worldAnchor || coast.worldAnchor.cycleIndex !== cycleIndex) {
        coast.worldAnchor = this.createCoastWorldAnchor(this.routeSession, cycleIndex);
      }
    }
    const anchor = this.routeSession ? coast.worldAnchor : null;
    const segmentStation = anchor ? distance - anchor.station : distance;
    const segmentIndex = Math.floor(segmentStation / COAST_SEGMENT_LENGTH);
    if (!force && segmentIndex === coast.segmentIndex) return;
    coast.segmentIndex = segmentIndex;

    const shoreOffset = COAST_SHORE_OFFSET;
    const beachWidth = COAST_BEACH_WIDTH;
    const seaLevel = COAST_SEA_LEVEL;
    const cliffThreshold = COAST_CLIFF_THRESHOLD;
    const oldBeach = coast.beach.geometry;
    const oldCliff = coast.cliff.geometry;
    const oldOcean = coast.ocean.geometry;
    const waterHeightCache = new Map();
    const coastWaterHeightAt = (roadY, lateralT, station, oceanEdgeRoadY = roadY) => {
      if (Number.isFinite(anchor?.waterY)) return anchor.waterY;
      const key = Math.round(station * 1000);
      if (!waterHeightCache.has(key)) {
        waterHeightCache.set(key, this.getCoastWaterElevation(oceanEdgeRoadY, station));
      }
      return waterHeightCache.get(key);
    };
    coast.beach.geometry = this.buildCoastSurfaceGeometry(
      distance, shoreOffset, beachWidth, 4, 12,
      (landY, t) => landY > seaLevel + cliffThreshold
        ? seaLevel + 0.015
        : landY + (seaLevel - landY) * t + 0.015
    );
    if (anchor) {
      coast.cliff.visible = false;
      const terrainRoadEdge = Number(this.routeSession?.terrainFieldSampler?.roadEdge);
      const oceanStartOffset = (Number.isFinite(terrainRoadEdge) ? terrainRoadEdge : shoreOffset) +
        beachWidth - 1.25; // Deliberately overlap the sand edge to prevent shoreline cracks.
      coast.ocean.geometry = this.buildStaticCoastSurfaceGeometry(
        segmentStation, oceanStartOffset, COAST_OCEAN_WIDTH, 12, 12,
        coastWaterHeightAt
      );
    } else {
      coast.cliff.geometry = this.buildCoastCliffGeometry(distance);
      coast.ocean.geometry = this.buildCoastSurfaceGeometry(
        distance, shoreOffset + beachWidth, COAST_OCEAN_WIDTH, 12, 12,
        (roadY, lateralT, station, oceanEdgeRoadY = roadY) => this.getCoastWaterElevation(oceanEdgeRoadY, station),
        -CONFIG.ROAD.HALF_WIDTH
      );
      oldCliff.dispose();
    }
    oldBeach.dispose();
    oldOcean.dispose();
  }


  updateCityBlock(block, city) {
    const region = this.routeSession?.getGeographicRegionAt
      ? this.routeSession.getGeographicRegionAt(block.z, this.geographicRegionScratch)
      : null;
    const cityWeight = region?.compositionAffinity?.city ??
      region?.environmentAffinity?.city ?? 0;
    if (this.routeSession && cityWeight <= 0.04) {
      block.instances = null;
      for (let sideIndex = 0; sideIndex < 2; sideIndex++) {
        this.dummy.position.set(0, 0, 0);
        this.dummy.scale.setScalar(HIDDEN_SCALE);
        this.dummy.updateMatrix();
        city.sidewalks.setMatrixAt(block.slot * 2 + sideIndex, this.dummy.matrix);
      }
      return;
    }
    const point = this.getRoadPoint(block.z);
    const previous = this.getRoadPoint(block.z - 3);
    const next = this.getRoadPoint(block.z + 3);
    const yaw = Number.isFinite(point.heading)
      ? point.heading
      : Math.atan2(next.x - previous.x, next.z - previous.z);
    const seed = block.slot * 977 + block.generation * 7919 + 0x51f15e;
    const districtSlot = Math.floor(block.z / CITY_DISTRICT_LENGTH) % CITY_DISTRICT_SEQUENCE.length;
    const districtIndex = CITY_DISTRICT_SEQUENCE[
      (districtSlot + CITY_DISTRICT_SEQUENCE.length) % CITY_DISTRICT_SEQUENCE.length
    ];
    const district = CITY_DISTRICTS[districtIndex];

    // Every longitudinal slot creates a matched pair. Both rows share a
    // consistent frontage setback and rotate with the local road tangent.
    for (let sideIndex = 0; sideIndex < 2; sideIndex++) {
      const side = sideIndex === 0 ? -1 : 1;
      const instanceSeed = seed + sideIndex * 104729;
      const randomRange = (range, salt) =>
        range[0] + hash01(instanceSeed + salt) * (range[1] - range[0]);
      const familyPick = hash01(instanceSeed + 41);
      const familyWeights = district.familyWeights;
      const familyTotal = familyWeights.reduce((sum, weight) => sum + weight, 0);
      let familyRoll = familyPick * familyTotal;
      let familyIndex = familyWeights.length - 1;
      for (let candidate = 0; candidate < familyWeights.length; candidate++) {
        familyRoll -= familyWeights[candidate];
        if (familyRoll <= 0) {
          familyIndex = candidate;
          break;
        }
      }
      const buildingType = CITY_BUILDING_TYPES[familyIndex];
      const height = randomRange(district.height, 1) * buildingType.heightScale;
      const width = randomRange(district.width, 2) * buildingType.widthScale;
      const frontage = randomRange(district.length, 3);
      const familyGeometry = city.familyMeshes[familyIndex].geometry;
      const lateralHalfExtent = Math.max(
        Math.abs(familyGeometry.boundingBox.min.x),
        Math.abs(familyGeometry.boundingBox.max.x)
      );
      const horizontalLateralLength = Math.hypot(point.lateralX, point.lateralZ);
      const frontageBase = CONFIG.ROAD.BARRIER_CENTER + CONFIG.ROAD.BARRIER_THICKNESS / 2 +
        CITY_SIDEWALK_WIDTH;
      // Buildings stay upright in world space while the sidewalk follows road
      // banking. Compensate the lateral offset so the horizontal service gap
      // remains stable instead of shrinking with the bank projection.
      const offset = frontageBase +
        (width * lateralHalfExtent + 0.75) / Math.max(horizontalLateralLength, 0.1);

      block.familyIndices ||= [];
      block.familyIndices[sideIndex] = familyIndex;
      const buildingPoint = this.getRoadPoint(block.z, side * offset);
      const buildingX = buildingPoint.x;
      const buildingZ = buildingPoint.z;
      const buildingGroundY = this.routeSession
        ? buildingPoint.y
        : buildingPoint.y - CONFIG.ROAD.SURFACE_HALF_THICKNESS;
      const color = new THREE.Color(
        district.palette[Math.floor(hash01(instanceSeed + 5) * district.palette.length)]
      );
      // Store only active instance data. The family meshes are compacted into
      // dense per-type ranges after recycling, avoiding hundreds of tiny hidden
      // instances being submitted to the GPU for every architectural family.
      block.instances ||= [];
      block.instances[sideIndex] = {
        familyIndex,
        x: buildingX,
        y: buildingGroundY,
        z: buildingZ,
        yaw,
        width,
        height,
        frontage,
        color
      };

      const sidewalkOffset = CONFIG.ROAD.BARRIER_CENTER +
        CONFIG.ROAD.BARRIER_THICKNESS / 2 + CITY_SIDEWALK_WIDTH / 2;
      const sidewalkPoint = this.getRoadPoint(block.z, side * sidewalkOffset);
      this.dummy.position.set(
        sidewalkPoint.x + sidewalkPoint.upX * 0.09,
        sidewalkPoint.y + sidewalkPoint.upY * 0.09,
        sidewalkPoint.z + sidewalkPoint.upZ * 0.09
      );
      this.frameLateral.set(sidewalkPoint.lateralX, sidewalkPoint.lateralY, sidewalkPoint.lateralZ);
      this.frameUp.set(sidewalkPoint.upX, sidewalkPoint.upY, sidewalkPoint.upZ);
      this.frameTangent.set(sidewalkPoint.tangentX, sidewalkPoint.tangentY, sidewalkPoint.tangentZ);
      this.frameMatrix.makeBasis(this.frameLateral, this.frameUp, this.frameTangent);
      this.dummy.quaternion.setFromRotationMatrix(this.frameMatrix);
      this.dummy.scale.set(CITY_SIDEWALK_WIDTH, 0.18, this.ringLength / CITY_BLOCK_COUNT);
      this.dummy.updateMatrix();
      city.sidewalks.setMatrixAt(block.slot * 2 + sideIndex, this.dummy.matrix);
    }
  }

  rebuildCityFamilyInstances(city) {
    const counts = new Uint16Array(city.familyMeshes.length);
    for (const block of city.props) {
      for (let sideIndex = 0; sideIndex < 2; sideIndex++) {
        const instance = block.instances?.[sideIndex];
        if (!instance) continue;
        const family = city.familyMeshes[instance.familyIndex];
        const instanceIndex = counts[instance.familyIndex]++;
        this.dummy.position.set(instance.x, instance.y, instance.z);
        this.dummy.rotation.set(0, instance.yaw, 0);
        this.dummy.scale.set(instance.width, instance.height, instance.frontage);
        this.dummy.updateMatrix();
        family.mesh.setMatrixAt(instanceIndex, this.dummy.matrix);
        family.mesh.setColorAt(instanceIndex, instance.color);
        instance.instanceIndex = instanceIndex;
      }
    }

    for (let familyIndex = 0; familyIndex < city.familyMeshes.length; familyIndex++) {
      const mesh = city.familyMeshes[familyIndex].mesh;
      mesh.count = counts[familyIndex];
      mesh.instanceMatrix.needsUpdate = true;
      if (mesh.instanceColor) mesh.instanceColor.needsUpdate = true;
    }
  }

  updateCityBlocks(environment, distance, force = false) {
    const city = environment?.cityBlocks;
    if (!city) return;
    const spacing = this.ringLength / CITY_BLOCK_COUNT;
    let changed = false;
    if (force) {
      for (const block of city.props) {
        block.z = distance + CONFIG.ROAD.FOG_FAR + block.slot * spacing;
        block.generation = Math.floor(distance / this.ringLength);
        this.updateCityBlock(block, city);
      }
      city.nextIndex = 0;
      changed = true;
    } else {
      let processed = 0;
      while (processed < city.props.length) {
        const block = city.props[city.nextIndex];
        if (block.z >= distance - 100) break;
        do {
          block.z += this.ringLength;
          block.generation++;
        } while (block.z < distance - 100);
        this.updateCityBlock(block, city);
        city.nextIndex = (city.nextIndex + 1) % city.props.length;
        processed++;
        changed = true;
      }
    }
    if (changed) {
      this.rebuildCityFamilyInstances(city);
      city.sidewalks.instanceMatrix.needsUpdate = true;
    }
  }

  selectArchetype(environment, value) {
    let total = 0;
    for (const spec of environment.props) total += spec.weight;
    let pick = value * total;
    for (let i = 0; i < environment.props.length; i++) {
      pick -= environment.props[i].weight;
      if (pick <= 0) return i;
    }
    return environment.props.length - 1;
  }

  updateProp(prop, environment) {
    let environmentIndex = this.activeIndex;
    const region = this.routeSession?.getGeographicRegionAt?.(prop.z, {});
    const affinity = region?.compositionAffinity || region?.environmentAffinity;
    if (affinity) {
      const total = Object.values(affinity).reduce((sum, weight) => sum + Math.max(0, weight), 0);
      let roll = hash01(prop.slot * 977 + prop.generation * 7919 + 83) * total;
      for (const [id, weight] of Object.entries(affinity)) {
        roll -= Math.max(0, weight);
        if (roll <= 0) {
          const candidate = ENVIRONMENT_DEFINITIONS.findIndex(entry => entry.id === id);
          if (candidate >= 0) environmentIndex = candidate;
          break;
        }
      }
    }
    environment = this.environments[environmentIndex];
    const seed = prop.slot * 977 + prop.generation * 7919 + environmentIndex * 104729;
    const previousIndex = prop.activeEnvironmentIndex;
    const previousEnvironments = Number.isInteger(previousIndex) && this.environments[previousIndex]
      ? [this.environments[previousIndex]]
      : this.environments;
    for (const previousEnvironment of previousEnvironments) {
      for (const entry of previousEnvironment.archetypes) {
        this.dummy.scale.setScalar(HIDDEN_SCALE);
        this.dummy.position.set(0, -10000, 0);
        this.dummy.updateMatrix();
        entry.mesh.setMatrixAt(prop.slot, this.dummy.matrix);
      }
    }
    const archetypeIndex = this.selectArchetype(environment, hash01(seed));
    const archetype = environment.archetypes[archetypeIndex];
    const size = archetype.scale[0] + hash01(seed + 17) * (archetype.scale[1] - archetype.scale[0]);
    // Coast scenery frames both sides of the road. The negative side is the
    // shoreline side, so keep those props entirely inside the beach band.
    // Alternating coast slots guarantees the opposite side is never barren.
    prop.side = environmentIndex === 0
      ? (prop.slot % 2 === 0 ? -1 : 1)
      : (hash01(seed + 31) < 0.5 ? -1 : 1);
    prop.offset = archetype.offset[0] +
      hash01(seed + 47) * (archetype.offset[1] - archetype.offset[0]);
    const horizontalFootprint = Math.max(
      Math.abs(archetype.geometry.boundingBox.min.x),
      Math.abs(archetype.geometry.boundingBox.max.x),
      Math.abs(archetype.geometry.boundingBox.min.z),
      Math.abs(archetype.geometry.boundingBox.max.z)
    ) * size;
    if (environmentIndex === 0 && prop.side < 0) {
      const beachMinimum = COAST_SHORE_OFFSET + horizontalFootprint + 1.5;
      const beachMaximum = COAST_SHORE_OFFSET + COAST_BEACH_WIDTH - horizontalFootprint - 1.5;
      prop.offset = THREE.MathUtils.clamp(prop.offset, beachMinimum, beachMaximum);
    }
    prop.archetypeIndex = archetypeIndex;
    prop.size = size;
    prop.rotation = (hash01(seed + 61) - 0.5) * 0.28;

    const offsetPoint = this.getRoadPoint(prop.z, prop.side * prop.offset);
    const worldX = offsetPoint.x;
    const worldZ = offsetPoint.z;
    let groundY = offsetPoint.y;
    if (environmentIndex === 0 && prop.side < 0 && !this.routeSession) {
      const beachT = THREE.MathUtils.clamp((prop.offset - COAST_SHORE_OFFSET) / COAST_BEACH_WIDTH, 0, 1);
      groundY = offsetPoint.y > COAST_SEA_LEVEL + COAST_CLIFF_THRESHOLD
        ? COAST_SEA_LEVEL + 0.015
        : offsetPoint.y + (COAST_SEA_LEVEL - offsetPoint.y) * beachT + 0.015;
    } else if (environmentIndex === 4) {
      // Seat snow props against the highest sampled point beneath their footprint.
      const footprint = Math.max(
        Math.abs(archetype.geometry.boundingBox.min.x),
        Math.abs(archetype.geometry.boundingBox.max.x),
        Math.abs(archetype.geometry.boundingBox.min.z),
        Math.abs(archetype.geometry.boundingBox.max.z)
      ) * size;
      const radius = Math.min(footprint * 0.65, 10);
      for (const [along, lateral] of [
        [radius, radius], [radius, -radius],
        [-radius, radius], [-radius, -radius]
      ]) {
        const support = this.getRoadPoint(prop.z + along, prop.side * prop.offset + lateral);
        if (Number.isFinite(support.y)) groundY = Math.max(groundY, support.y);
      }
      groundY += 0.015;
    }

    for (let i = 0; i < environment.archetypes.length; i++) {
      const entry = environment.archetypes[i];
      const active = i === archetypeIndex;
      this.dummy.position.set(worldX, groundY, worldZ);
      this.dummy.rotation.set(0, prop.rotation, 0);
      const scale = active ? size : HIDDEN_SCALE;
      this.dummy.scale.setScalar(scale);
      this.dummy.updateMatrix();
      entry.mesh.setMatrixAt(prop.slot, this.dummy.matrix);
      if (active) {
        const variation = 0.88 + hash01(seed + 73) * 0.22;
        const tint = new THREE.Color(variation, variation, variation);
        entry.mesh.setColorAt(prop.slot, tint);
      }
    }
    prop.activeEnvironmentIndex = environmentIndex;
    prop.archetypeIndex = archetypeIndex;
  }

  clearTransition() {
    this.transitionState = null;
  }

  applyGeographicRegionVisibility(distance = this.distance, weatherMotion = null) {
    if (!this.routeSession?.getGeographicRegionAt) return null;
    const region = this.routeSession.getGeographicRegionAt(distance, this.geographicRegionScratch);
    const weightFor = id => region.compositionAffinity?.[id] ??
      region.environmentAffinity?.[id] ?? 0;
    const active = id => weightFor(id) > 0.04;
    for (let index = 0; index < this.environments.length; index++) {
      const id = ENVIRONMENT_DEFINITIONS[index].id;
      const weight = Math.max(0, weightFor(id));
      // All route-relative prop pools remain resident; each instance is
      // assigned to the geographic region at its own route station.
      this.environments[index].group.visible = true;
      // Overlapping regions can contribute multiple distant silhouettes. Minor
      // affinities still shape terrain and roadside content without cluttering the horizon.
      const horizon = this.horizonProfiles[index];
      const horizonWeight = THREE.MathUtils.clamp(weight, 0, 1);
      horizon.visible = horizonWeight > 0.015;
      for (const material of horizon.userData.horizonMaterials || []) {
        material.opacity = horizonWeight;
      }
      for (const entry of this.environments[index].archetypes) {
        // Keep every pooled instance mesh resident. Instances are assigned by
        // their own route station and are recycled only after passing behind.
        entry.mesh.visible = true;
      }
    }

    const setComposition = (id, root, shouldShow, reset) => {
      const wasActive = this.activeGeographicCompositions.has(id);
      root.visible = shouldShow;
      if (shouldShow && !wasActive) reset?.();
      if (shouldShow) this.activeGeographicCompositions.add(id);
      else this.activeGeographicCompositions.delete(id);
    };
    // Coast water belongs to the current geographic region and its blend
    // corridor only. A future Coast segment in the repeating route schedule
    // must never keep today's ocean visible in another environment.
    const environmentBlend = this.routeSession.getEnvironmentBlendAt?.(distance, {}) ?? null;
    const scheduledCoastWeight = environmentBlend
      ? environmentBlend.fromEnvironmentIndex === 0 && environmentBlend.toEnvironmentIndex === 0
        ? 1
        : environmentBlend.fromEnvironmentIndex === 0 ? 1 - environmentBlend.blend
          : environmentBlend.toEnvironmentIndex === 0 ? environmentBlend.blend : 0
      : weightFor('coast');
    // Ocean visibility follows the actual environment schedule, not the wider
    // geographic composition affinity, so Coast water cannot linger into Desert.
    const coastWeight = THREE.MathUtils.clamp(scheduledCoastWeight, 0, 1);
    setComposition('coast', this.coastline.group, coastWeight > 0.015,
      () => this.updateCoastline(distance, true));
    this.coastline.beach.visible = false;
    this.coastline.cliff.visible = false;
    // The route-relative terrain blends its sand band with Coast affinity.
    // Fade the ocean with the same weight so it cannot appear fully formed
    // before the beach reaches the shoreline during City -> Coast handoff.
    this.coastline.waterMaterial.transparent = coastWeight < 0.999;
    this.coastline.waterMaterial.opacity = coastWeight;
    this.coastline.waterMaterial.depthWrite = coastWeight >= 0.999;
    this.coastline.ocean.visible = coastWeight > 0.015;
    setComposition('desert', this.desertComposition.group, active('desert'), () => this.desertComposition.reset(distance));
    setComposition('forest', this.forestComposition.group, active('forest'), () => this.forestComposition.reset(distance));
    setComposition('snow', this.snowComposition.group, active('snow'), () => this.snowComposition.reset(distance, weatherMotion));
    const city = this.environments[3];
    setComposition('city-group', city.group, true, null);
    if (city.cityBlocks) {
      // Keep the City instance pools resident and station-filtered. This lets
      // future City blocks enter at the far horizon before the player reaches
      // the City transition, instead of spawning beside the car.
      for (const family of city.cityBlocks.familyMeshes) family.mesh.visible = true;
      city.cityBlocks.sidewalks.visible = true;
      if (!this.activeGeographicCompositions.has('city-instances')) {
        this.updateCityBlocks(city, distance, true);
        this.activeGeographicCompositions.add('city-instances');
      }
    }
    return region;
  }

  setGeographicTransition(fromIndex, toIndex, progress, distance = this.distance, weatherMotion = null) {
    if (!Number.isInteger(fromIndex) || !Number.isInteger(toIndex) ||
        fromIndex < 0 || toIndex < 0 ||
        fromIndex >= this.environments.length || toIndex >= this.environments.length ||
        !Number.isFinite(progress)) {
      throw new TypeError('Geographic transition requires valid environment indices and finite progress.');
    }
    const blend = THREE.MathUtils.clamp(progress, 0, 1);
    if (fromIndex === toIndex) {
      this.clearTransition();
      this.setEnvironment(toIndex, distance, weatherMotion);
      return;
    }
    if (!this.routeSession?.getGeographicRegionAt) {
      throw new Error('Geographic journeys require a route session with spatial region sampling.');
    }
    if (this.activeIndex !== toIndex) {
      if (fromIndex === 4 && this.activeIndex === fromIndex) {
        this.snowComposition.weather.reset(distance, weatherMotion);
      }
      this.setEnvironment(toIndex, distance, weatherMotion);
    }
    this.transitionState = { fromIndex, toIndex, progress: blend };
    this.applyGeographicRegionVisibility(distance, weatherMotion);
    if (blend >= 1 - 1e-6) this.clearTransition();
  }

  setEnvironment(index, distance = this.distance, weatherMotion = null) {
    const nextIndex = Math.max(0, Math.min(ENVIRONMENT_DEFINITIONS.length - 1, Math.trunc(index)));
    const previousIndex = this.activeIndex;
    this.activeIndex = nextIndex;
    this.distance = distance;
    if (this.routeSession) {
      this.applyGeographicRegionVisibility(distance, weatherMotion);
    } else {
      for (let i = 0; i < this.environments.length; i++) {
        this.environments[i].group.visible = i === nextIndex;
        const horizon = this.horizonProfiles[i];
        const horizonActive = i === nextIndex;
        horizon.visible = horizonActive;
        for (const material of horizon.userData.horizonMaterials || []) material.opacity = horizonActive ? 1 : 0;
        for (const entry of this.environments[i].archetypes) {
          entry.mesh.visible = i !== 1 && i !== 2 && i !== 4;
        }
      }
      this.coastline.group.visible = nextIndex === 0;
      this.forestComposition.group.visible = nextIndex === 2;
      this.desertComposition.group.visible = nextIndex === 1;
      this.snowComposition.group.visible = nextIndex === 4;
      const city = this.environments[3];
      if (city.cityBlocks) {
        const cityActive = nextIndex === 3;
        for (const family of city.cityBlocks.familyMeshes) family.mesh.visible = cityActive;
        city.cityBlocks.sidewalks.visible = cityActive;
      }
    }
    // Once route-relative prop stations are initialized, environment handoffs must
    // not regenerate objects that are still ahead of or beside the camera. Their
    // existing world stations remain authoritative until each prop passes behind.
    if (this.routeSession && previousIndex >= 0) return;
    const environment = this.environments[nextIndex];
    const firstPropOffset = this.routeSession ? CONFIG.ROAD.FOG_FAR : 50;
    const propSpacing = this.routeSession ? this.ringLength / PROP_COUNT : PROP_SPACING;
    for (const prop of this.props) {
      prop.z = distance + firstPropOffset + prop.slot * propSpacing;
      prop.generation = Math.floor(distance / this.ringLength);
      this.updateProp(prop, environment);
    }
    this.nextPropIndex = 0;
    for (const entry of this.environments.flatMap(item => item.archetypes)) {
      entry.mesh.instanceMatrix.needsUpdate = true;
      if (entry.mesh.instanceColor) entry.mesh.instanceColor.needsUpdate = true;
    }
    if (!this.routeSession) {
      if (nextIndex === 0) this.updateCoastline(distance, true);
      if (nextIndex === 1) this.desertComposition.reset(distance);
      if (nextIndex === 2) this.forestComposition.reset(distance);
      if (nextIndex === 4) this.snowComposition.reset(distance, weatherMotion);
      if (nextIndex === 3) this.updateCityBlocks(environment, distance, true);
    }
  }

  refreshRoadAlignment() {
    if (this.activeIndex < 0) return;
    // Route-session scenery is already positioned from immutable route
    // stations and the active RoadFrameTable. A global legacy refresh can
    // sample recycled stations outside the rolling frame window; route mode
    // realigns each slot when it is created or recycled instead.
    if (this.routeSession) return;
    const environment = this.environments[this.activeIndex];
    for (const prop of this.props) this.updateProp(prop, environment);
    for (const entry of environment.archetypes) {
      entry.mesh.instanceMatrix.needsUpdate = true;
      if (entry.mesh.instanceColor) entry.mesh.instanceColor.needsUpdate = true;
    }
    if (this.activeIndex === 0) this.updateCoastline(this.distance, true);
    if (this.activeIndex === 1) this.desertComposition.refreshRoadAlignment();
    if (this.activeIndex === 2) this.forestComposition.refreshRoadAlignment();
    if (this.activeIndex === 4) this.snowComposition.refreshRoadAlignment();
    if (this.activeIndex === 3) this.updateCityBlocks(environment, this.distance, true);
  }

  reset(distance, index) {
    this.clearTransition();
    this.activeGeographicCompositions.clear();
    this.distance = distance;
    this.activeIndex = -1;
    this.setEnvironment(index, distance);
  }

  update(distance, index, deltaSeconds = 1 / 60, weatherMotion = null) {
    const previousDistance = this.distance;
    const environmentChanged = index !== this.activeIndex;
    this.distance = distance;
    if (environmentChanged) this.setEnvironment(index, distance);
    const environment = this.environments[this.activeIndex];
    const resetRing = !environmentChanged &&
      (distance < previousDistance || distance - previousDistance > this.ringLength);
    let changed = false;

    if (resetRing) {
      const firstPropOffset = this.routeSession ? CONFIG.ROAD.FOG_FAR : 50;
      const propSpacing = this.routeSession ? this.ringLength / PROP_COUNT : PROP_SPACING;
      for (const prop of this.props) {
        prop.z = distance + firstPropOffset + prop.slot * propSpacing;
        prop.generation = Math.floor(distance / this.ringLength);
        this.updateProp(prop, environment);
      }
      this.nextPropIndex = 0;
      changed = true;
    } else {
      let processed = 0;
      while (processed < this.props.length) {
        const prop = this.props[this.nextPropIndex];
        if (prop.z >= distance - 100) break;
        do {
          prop.z += this.ringLength;
          prop.generation++;
        } while (prop.z < distance - 100);
        this.updateProp(prop, environment);
        this.nextPropIndex = (this.nextPropIndex + 1) % this.props.length;
        processed++;
        changed = true;
      }
    }

    if (changed) {
      const entries = this.routeSession
        ? this.environments.flatMap(item => item.archetypes)
        : environment.archetypes;
      for (const entry of entries) {
        entry.mesh.instanceMatrix.needsUpdate = true;
        if (entry.mesh.instanceColor) entry.mesh.instanceColor.needsUpdate = true;
      }
    }
    if (this.routeSession) {
      this.landmarkSystem.update(distance);
      const region = this.applyGeographicRegionVisibility(distance, weatherMotion);
      const compositionWeight = id => region?.compositionAffinity?.[id] ??
        region?.environmentAffinity?.[id] ?? 0;
      if (compositionWeight('coast') > 0.04) this.updateCoastline(distance);
      if (compositionWeight('desert') > 0.04) this.desertComposition.update(distance);
      if (compositionWeight('forest') > 0.04) this.forestComposition.update(distance);
      if (compositionWeight('snow') > 0.04) {
        this.snowComposition.update(distance, deltaSeconds, weatherMotion,
          compositionWeight('snow'), region.windExposure);
      }
      this.updateCityBlocks(this.environments[3], distance, resetRing);
    } else {
      if (this.activeIndex === 0) this.updateCoastline(distance);
      if (this.activeIndex === 1) this.desertComposition.update(distance);
      if (this.activeIndex === 2) this.forestComposition.update(distance);
      if (this.activeIndex === 4) this.snowComposition.update(distance, deltaSeconds, weatherMotion);
      if (this.activeIndex === 3) this.updateCityBlocks(environment, distance, resetRing);
    }
  }

  dispose() {
    this.landmarkSystem.dispose();
    for (const environment of this.environments) {
      this.scene.remove(environment.group);
      for (const entry of environment.archetypes) {
        entry.mesh.dispose();
        entry.geometry.dispose();
        entry.material.dispose();
      }
    }
    for (const environment of this.environments) {
      if (environment.cityBlocks) {
        const city = environment.cityBlocks;
        for (const family of city.familyMeshes) {
          environment.group.remove(family.mesh);
          family.mesh.dispose();
          family.geometry.dispose();
          family.material.dispose();
        }
        environment.group.remove(city.sidewalks);
        city.sidewalks.dispose();
        city.sidewalkGeometry.dispose();
        city.sidewalkMaterial.dispose();
      }
    }
    this.forestComposition.dispose();
    this.desertComposition.dispose();
    this.snowComposition.dispose();
    this.scene.remove(this.coastline.group);
    this.coastline.beach.geometry.dispose();
    this.coastline.cliff.geometry.dispose();
    this.coastline.ocean.geometry.dispose();
    this.coastline.beachMaterial.dispose();
    this.coastline.cliffMaterial.dispose();
    this.coastline.waterMaterial.dispose();
    for (const group of this.horizonProfiles) {
      group.parent?.remove(group);
      group.traverse(object => {
        if (!object.isInstancedMesh) return;
        object.dispose();
        object.geometry.dispose();
        object.material.dispose();
      });
    }
  }
}

export { ENVIRONMENT_DEFINITIONS };
