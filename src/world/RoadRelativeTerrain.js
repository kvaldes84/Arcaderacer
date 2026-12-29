import * as THREE from '../../vendor/three.module.js';
import { ROAD_ENVIRONMENT_ORDER } from '../road/RoadPatternCatalog.js';
import { ROAD_RELATIVE_TERRAIN_PROFILES } from './RoadRelativeFieldSampler.js';

const TERRAIN_COLUMNS = Object.freeze([
  0, 1.2, 3.2, 6.2, 11.2, 19.2, 31.2, 46.2, 64.2, 87.2,
  115.2, 147.2, 187.2, 237.2, 287.2
]);
const TERRAIN_REACH = TERRAIN_COLUMNS[TERRAIN_COLUMNS.length - 1];
const ENVIRONMENT_COLORS = Object.freeze(Object.fromEntries(
  ROAD_ENVIRONMENT_ORDER.map(id => {
    const profile = ROAD_RELATIVE_TERRAIN_PROFILES[id];
    return [id, Object.freeze({
      inner: new THREE.Color(profile.innerColor),
      outer: new THREE.Color(profile.outerColor),
      water: new THREE.Color(profile.waterColor)
    })];
  })
));

const clamp = (value, min = 0, max = 1) => Math.max(min, Math.min(max, value));
const smoothstep = value => {
  const t = clamp(value);
  return t * t * (3 - 2 * t);
};

function colorForField(field, side, edgeBlend, fromColor, toColor, mixedColor) {
  const fromId = ROAD_ENVIRONMENT_ORDER[field.fromEnvironmentIndex];
  const toId = ROAD_ENVIRONMENT_ORDER[field.toEnvironmentIndex];
  const fromPalette = ENVIRONMENT_COLORS[fromId];
  const toPalette = ENVIRONMENT_COLORS[toId];
  const fromOuter = side < 0 && fromId === 'coast' ? fromPalette.water : fromPalette.outer;
  const toOuter = side < 0 && toId === 'coast' ? toPalette.water : toPalette.outer;
  fromColor.copy(fromPalette.inner).lerp(fromOuter, edgeBlend);
  toColor.copy(toPalette.inner).lerp(toOuter, edgeBlend);
  mixedColor.copy(fromColor).lerp(toColor, field.blend);
  const shade = (field.detailNoise - 0.5) * 0.045;
  mixedColor.r = clamp(mixedColor.r + shade);
  mixedColor.g = clamp(mixedColor.g + shade);
  mixedColor.b = clamp(mixedColor.b + shade);
  return mixedColor;
}

export function createRoadRelativeTerrainGeometry({
  routeSession,
  startStation,
  segmentLength,
  sampleStep = 4
}) {
  if (!routeSession || typeof routeSession.sampleRoadSurface !== 'function' ||
      typeof routeSession.sampleTerrainField !== 'function' ||
      ![startStation, segmentLength, sampleStep].every(Number.isFinite) ||
      startStation < 0 || segmentLength <= 0 || sampleStep <= 0) {
    throw new TypeError('Road-relative terrain geometry requires a live route session and finite segment dimensions.');
  }

  const centerStation = startStation + segmentLength / 2;
  const centerSurface = routeSession.sampleRoadSurface(centerStation, 0, {});
  const centerX = centerSurface.x;
  const centerY = centerSurface.y;
  const rows = Math.max(8, Math.ceil(segmentLength / sampleStep));
  const columns = TERRAIN_COLUMNS.length;
  const verticesPerSide = (rows + 1) * columns;
  const positions = new Float32Array(verticesPerSide * 2 * 3);
  const colors = new Float32Array(verticesPerSide * 2 * 3);
  const indices = new Uint32Array(rows * (columns - 1) * 6 * 2);
  const fieldScratch = {};
  const surfaceScratch = {};
  const fromColor = new THREE.Color();
  const toColor = new THREE.Color();
  const mixedColor = new THREE.Color();
  const roadEdge = routeSession.terrainFieldSampler.roadEdge;
  let indexOffset = 0;

  for (let sideIndex = 0; sideIndex < 2; sideIndex++) {
    const side = sideIndex === 0 ? -1 : 1;
    const vertexOffset = sideIndex * verticesPerSide;
    for (let row = 0; row <= rows; row++) {
      const station = startStation + segmentLength * row / rows;
      for (let column = 0; column < columns; column++) {
        const offset = TERRAIN_COLUMNS[column];
        const lateral = side * (roadEdge + offset);
        const field = routeSession.sampleTerrainField(station, lateral, fieldScratch);
        const surface = routeSession.sampleRoadSurface(station, lateral, surfaceScratch);
        const worldX = surface.x + surface.normalX * field.heightOffset;
        const worldY = surface.y + surface.normalY * field.heightOffset;
        const worldZ = surface.z + surface.normalZ * field.heightOffset;
        const vertexIndex = vertexOffset + row * columns + column;
        positions.set([
          worldX - centerX,
          worldY - centerY,
          worldZ - centerStation
        ], vertexIndex * 3);

        const edgeBlend = smoothstep(offset / TERRAIN_REACH);
        const color = colorForField(field, side, edgeBlend, fromColor, toColor, mixedColor);
        colors.set([color.r, color.g, color.b], vertexIndex * 3);
      }
    }

    for (let row = 0; row < rows; row++) {
      for (let column = 0; column < columns - 1; column++) {
        const a = vertexOffset + row * columns + column;
        const b = a + columns;
        indices[indexOffset++] = a;
        indices[indexOffset++] = b;
        indices[indexOffset++] = a + 1;
        indices[indexOffset++] = a + 1;
        indices[indexOffset++] = b;
        indices[indexOffset++] = b + 1;
      }
    }
  }

  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.BufferAttribute(positions, 3));
  geometry.setAttribute('color', new THREE.BufferAttribute(colors, 3));
  geometry.setIndex(new THREE.BufferAttribute(indices, 1));
  geometry.computeVertexNormals();
  geometry.computeBoundingBox();
  geometry.computeBoundingSphere();
  geometry.userData.roadRelativeTerrain = true;
  geometry.userData.startStation = startStation;
  geometry.userData.segmentLength = segmentLength;
  geometry.userData.centerX = centerX;
  geometry.userData.centerY = centerY;
  geometry.userData.centerStation = centerStation;
  geometry.userData.rows = rows;
  geometry.userData.columnsPerSide = columns;
  return geometry;
}
