import * as THREE from '../vendor/three.module.js';
import { CONFIG } from './config.js';

export const FOREST_TERRAIN_EDGE = CONFIG.ROAD.BARRIER_CENTER +
  CONFIG.ROAD.BARRIER_THICKNESS / 2 + 0.25;
const TERRAIN_EDGE = FOREST_TERRAIN_EDGE;
const TERRAIN_REACH = 180;
const TERRAIN_COLUMNS = Object.freeze([
  0, 1.2, 3.2, 6.2, 11.2, 19.2, 31.2, 46.2, 64.2, 87.2,
  115.2, 147.2, 187.2, 237.2, 287.2
].map(offset => TERRAIN_EDGE + offset));
const clamp = (value, min, max) => Math.max(min, Math.min(max, value));

export function sampleForestTerrainOffset(lateral, worldZ = 0) {
  if (!Number.isFinite(lateral)) return 0;
  const distance = Math.max(0, Math.abs(lateral) - TERRAIN_EDGE);
  if (distance <= 0) return 0;
  const t = clamp(distance / TERRAIN_REACH, 0, 1);
  const eased = t * t * (3 - 2 * t);
  const side = lateral >= 0 ? 1 : -1;
  const base = side > 0 ? 32 * eased : -38 * eased;
  const undulation = Math.sin(worldZ * 0.0037 + Math.abs(lateral) * 0.011) *
    1.4 * Math.sin(Math.PI * t);
  return base + undulation;
}

export function createForestTerrainGeometry({
  startZ,
  segmentLength,
  centerX,
  centerY,
  roadXAt,
  roadYAt,
  surfaceHalfThickness
}) {
  if (![startZ, segmentLength, centerX, centerY, surfaceHalfThickness].every(Number.isFinite) ||
      typeof roadXAt !== 'function' || typeof roadYAt !== 'function' || segmentLength <= 0) {
    throw new TypeError('Forest terrain requires a finite road segment and coordinate samplers.');
  }

  const rows = Math.max(8, Math.ceil(segmentLength / 4));
  const columns = TERRAIN_COLUMNS.length;
  const verticesPerSide = (rows + 1) * columns;
  const positions = new Float32Array(verticesPerSide * 2 * 3);
  const colors = new Float32Array(verticesPerSide * 2 * 3);
  const indices = [];
  const mountainBase = new THREE.Color(0x526b48);
  const mountainRock = new THREE.Color(0x89816a);
  const valleyBase = new THREE.Color(0x34594f);
  const valleyRock = new THREE.Color(0x66766a);

  for (let sideIndex = 0; sideIndex < 2; sideIndex++) {
    const side = sideIndex === 0 ? -1 : 1;
    const vertexOffset = sideIndex * verticesPerSide;
    const fromColor = side > 0 ? mountainBase : valleyBase;
    const toColor = side > 0 ? mountainRock : valleyRock;

    for (let row = 0; row <= rows; row++) {
      const worldZ = startZ + segmentLength * row / rows;
      const roadX = roadXAt(worldZ);
      const roadY = roadYAt(worldZ);
      const yaw = Math.atan2(roadXAt(worldZ + 2) - roadXAt(worldZ - 2), 4);
      const normalX = Math.cos(yaw);
      const normalZ = -Math.sin(yaw);

      for (let column = 0; column < columns; column++) {
        const lateral = side * TERRAIN_COLUMNS[column];
        const worldX = roadX + normalX * lateral;
        const displacedZ = worldZ + normalZ * lateral;
        const worldY = roadY - surfaceHalfThickness +
          sampleForestTerrainOffset(lateral, worldZ);
        const index = vertexOffset + row * columns + column;
        positions.set([
          worldX - centerX,
          worldY - centerY,
          displacedZ - (startZ + segmentLength / 2)
        ], index * 3);

        const t = clamp((Math.abs(lateral) - TERRAIN_EDGE) / TERRAIN_REACH, 0, 1);
        const rockBlend = smoothstep(t) * 0.74;
        const noise = (Math.sin(worldZ * 0.019 + lateral * 0.037) +
          Math.sin(worldZ * 0.007 - lateral * 0.021)) * 0.035;
        const color = fromColor.clone().lerp(toColor, clamp(rockBlend + noise, 0, 1));
        colors.set([color.r, color.g, color.b], index * 3);
      }
    }

    for (let row = 0; row < rows; row++) {
      for (let column = 0; column < columns - 1; column++) {
        const a = vertexOffset + row * columns + column;
        const b = a + columns;
        indices.push(a, b, a + 1, a + 1, b, b + 1);
      }
    }
  }

  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.BufferAttribute(positions, 3));
  geometry.setAttribute('color', new THREE.BufferAttribute(colors, 3));
  geometry.setIndex(indices);
  geometry.computeVertexNormals();
  geometry.computeBoundingBox();
  geometry.computeBoundingSphere();
  geometry.userData.forestTerrain = true;
  geometry.userData.rows = rows;
  geometry.userData.columnsPerSide = columns;
  return geometry;
}

function smoothstep(value) {
  const t = clamp(value, 0, 1);
  return t * t * (3 - 2 * t);
}
