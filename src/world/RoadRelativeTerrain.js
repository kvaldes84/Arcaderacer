import * as THREE from '../../vendor/three.module.js';
import { ROAD_ENVIRONMENT_ORDER } from '../road/RoadPatternCatalog.js';
import { ROAD_RELATIVE_TERRAIN_PROFILES } from './RoadRelativeFieldSampler.js';

const TERRAIN_COLUMNS = Object.freeze([
  0, 1.2, 3.2, 6.2, 11.2, 19.2, 31.2, 46.2, 48, 64.2, 87.2,
  115.2, 147.2, 187.2, 237.2, 287.2
]);
const TERRAIN_REACH = TERRAIN_COLUMNS[TERRAIN_COLUMNS.length - 1];
const COAST_BEACH_WIDTH = 48;
const COAST_SEA_LEVEL = 0;
const COAST_CLIFF_THRESHOLD = 1.5;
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
  const fromOuter = fromPalette.outer;
  const toOuter = toPalette.outer;
  // Coast sand belongs only on the ocean-facing side. The inland side
  // stays grassy right up to the road instead of inheriting the beach's
  // sand-colored inner band.
  const fromEdgeBlend = side === 1 && fromId === 'coast' ? 1 : edgeBlend;
  const toEdgeBlend = side === 1 && toId === 'coast' ? 1 : edgeBlend;
  fromColor.copy(fromPalette.inner).lerp(fromOuter, fromEdgeBlend);
  toColor.copy(toPalette.inner).lerp(toOuter, toEdgeBlend);
  mixedColor.copy(fromColor).lerp(toColor, field.blend);
  const shade = (field.detailNoise - 0.5) * 0.045;
  mixedColor.r = clamp(mixedColor.r + shade);
  mixedColor.g = clamp(mixedColor.g + shade);
  mixedColor.b = clamp(mixedColor.b + shade);
  return mixedColor;
}

export function sampleRoadRelativeGroundPosition(routeSession, station, lateral, out = {}) {
  if (!routeSession || typeof routeSession.sampleRoadSurface !== 'function' ||
      typeof routeSession.sampleTerrainField !== 'function' ||
      !Number.isFinite(station) || !Number.isFinite(lateral)) {
    throw new TypeError('Road-relative ground sampling requires a live route session and finite coordinates.');
  }
  const surface = routeSession.sampleRoadSurface(station, lateral, out);
  const field = routeSession.sampleTerrainField(station, lateral, {});
  const distanceFromRoad = Math.max(0, Math.abs(lateral) - routeSession.terrainFieldSampler.roadEdge);
  const terrainBoundaryEnvelope = Number.isFinite(field.terrainBoundaryEnvelope)
    ? field.terrainBoundaryEnvelope : 1;
  const coastWeight = (field.fromEnvironmentIndex === 0 && field.toEnvironmentIndex === 0
    ? 1
    : field.fromEnvironmentIndex === 0 ? 1 - field.blend
      : field.toEnvironmentIndex === 0 ? field.blend : 0) * terrainBoundaryEnvelope;
  const terrainY = surface.y + surface.upY * field.heightOffset;
  let targetY = terrainY;
  if (lateral < 0 && coastWeight > 0 && distanceFromRoad <= COAST_BEACH_WIDTH) {
    const beachT = clamp(distanceFromRoad / COAST_BEACH_WIDTH);
    const coastWaterLevel = Number.isFinite(routeSession.coastWaterLevel)
      ? routeSession.coastWaterLevel : COAST_SEA_LEVEL;
    const beachY = distanceFromRoad <= 1e-4
      ? surface.y
      : surface.y > coastWaterLevel + COAST_CLIFF_THRESHOLD
        ? coastWaterLevel
        : surface.y + (coastWaterLevel - surface.y) * beachT;
    targetY = terrainY + (beachY - terrainY) * coastWeight;
  }
  const verticalOffset = Math.abs(surface.upY) > 1e-4
    ? (targetY - surface.y) / surface.upY
    : field.heightOffset;
  surface.x += surface.upX * verticalOffset;
  surface.y += surface.upY * verticalOffset;
  surface.z += surface.upZ * verticalOffset;
  surface.groundHeight = surface.y;
  surface.terrainField = field;
  return surface;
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
  const centerZ = centerSurface.z;
  const rows = Math.max(8, Math.ceil(segmentLength / sampleStep));
  const sampleRows = rows + 3;
  const columns = TERRAIN_COLUMNS.length;
  const verticesPerSide = sampleRows * columns;
  const positions = new Float32Array(verticesPerSide * 2 * 3);
  const colors = new Float32Array(verticesPerSide * 2 * 3);
  const fullIndices = new Uint32Array((rows + 2) * (columns - 1) * 6 * 2);
  const visibleIndices = new Uint32Array(rows * (columns - 1) * 6 * 2);
  const surfaceScratch = {};
  const fromColor = new THREE.Color();
  const toColor = new THREE.Color();
  const mixedColor = new THREE.Color();
  const roadEdge = routeSession.terrainFieldSampler.roadEdge;
  let indexOffset = 0;

  for (let sideIndex = 0; sideIndex < 2; sideIndex++) {
    const side = sideIndex === 0 ? -1 : 1;
    const vertexOffset = sideIndex * verticesPerSide;
    for (let row = 0; row < sampleRows; row++) {
      const station = startStation + segmentLength * (row - 1) / rows;
      for (let column = 0; column < columns; column++) {
        const offset = TERRAIN_COLUMNS[column];
        const lateral = side * (roadEdge + offset);
        const surface = sampleRoadRelativeGroundPosition(routeSession, station, lateral, surfaceScratch);
        const field = surface.terrainField;
        const worldX = surface.x;
        const worldY = surface.y;
        const worldZ = surface.z;
        const vertexIndex = vertexOffset + row * columns + column;
        positions.set([
          worldX - centerX,
          worldY - centerY,
          worldZ - centerZ
        ], vertexIndex * 3);

        const edgeBlend = smoothstep(offset / TERRAIN_REACH);
        const color = colorForField(field, side, edgeBlend, fromColor, toColor, mixedColor);
        colors.set([color.r, color.g, color.b], vertexIndex * 3);
      }
    }

    for (let row = 0; row < rows + 2; row++) {
      const station = startStation + segmentLength * (row - 1) / rows;
      const blend = routeSession.getEnvironmentBlendAt(station, {});
      const coastWeight = blend.fromEnvironmentIndex === 0 && blend.toEnvironmentIndex === 0
        ? 1
        : blend.fromEnvironmentIndex === 0 ? 1 - blend.blend
          : blend.toEnvironmentIndex === 0 ? blend.blend : 0;
      for (let column = 0; column < columns - 1; column++) {
        if (sideIndex === 0 && coastWeight > 0.001 && column >= 11) continue;
        const a = vertexOffset + row * columns + column;
        const b = a + columns;
        fullIndices[indexOffset++] = a;
        fullIndices[indexOffset++] = b;
        fullIndices[indexOffset++] = a + 1;
        fullIndices[indexOffset++] = a + 1;
        fullIndices[indexOffset++] = b;
        fullIndices[indexOffset++] = b + 1;
      }
    }
  }

  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.BufferAttribute(positions, 3));
  geometry.setAttribute('color', new THREE.BufferAttribute(colors, 3));
  geometry.setIndex(new THREE.BufferAttribute(fullIndices.subarray(0, indexOffset), 1));
  // Include one hidden row on either side while computing normals so adjacent
  // streamed chunks use the same two-sided derivative at their shared seam.
  geometry.computeVertexNormals();
  let visibleOffset = 0;
  for (let sideIndex = 0; sideIndex < 2; sideIndex++) {
    const vertexOffset = sideIndex * verticesPerSide;
    for (let row = 1; row <= rows; row++) {
      const station = startStation + segmentLength * (row - 1) / rows;
      const blend = routeSession.getEnvironmentBlendAt(station, {});
      const coastWeight = blend.fromEnvironmentIndex === 0 && blend.toEnvironmentIndex === 0
        ? 1
        : blend.fromEnvironmentIndex === 0 ? 1 - blend.blend
          : blend.toEnvironmentIndex === 0 ? blend.blend : 0;
      for (let column = 0; column < columns - 1; column++) {
        if (sideIndex === 0 && coastWeight > 0.001 && column >= 10) continue;
        const a = vertexOffset + row * columns + column;
        const b = a + columns;
        visibleIndices[visibleOffset++] = a;
        visibleIndices[visibleOffset++] = b;
        visibleIndices[visibleOffset++] = a + 1;
        visibleIndices[visibleOffset++] = a + 1;
        visibleIndices[visibleOffset++] = b;
        visibleIndices[visibleOffset++] = b + 1;
      }
    }
  }
  geometry.setIndex(new THREE.BufferAttribute(visibleIndices.subarray(0, visibleOffset), 1));
  geometry.computeBoundingBox();
  geometry.computeBoundingSphere();
  geometry.userData.roadRelativeTerrain = true;
  geometry.userData.startStation = startStation;
  geometry.userData.segmentLength = segmentLength;
  geometry.userData.centerX = centerX;
  geometry.userData.centerY = centerY;
  geometry.userData.centerZ = centerZ;
  geometry.userData.centerStation = centerStation;
  geometry.userData.rows = rows;
  geometry.userData.sampleRows = sampleRows;
  geometry.userData.columnsPerSide = columns;
  return geometry;
}
