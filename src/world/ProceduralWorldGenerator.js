import { createWorldRng, deriveWorldSeed, normalizeWorldSeed, WORLD_SEED_HASH_VERSION } from './WorldSeed.js';
import { validateWorldBounds, worldPointFromNormalized } from './WorldCoordinates.js';
import { WORLD_GEOGRAPHIC_CONNECTIONS, WORLD_GEOGRAPHY_GRAPH_VERSION } from './WorldGeographyGraph.js';
import { WORLD_REGION_IDS, WORLD_SCHEMA_VERSION } from './WorldSchema.js';

export const WORLD_GENERATOR_VERSION = 1;
export { WORLD_REGION_IDS, WORLD_SCHEMA_VERSION } from './WorldSchema.js';

const clamp = (value, min, max) => Math.max(min, Math.min(max, value));

function deepFreeze(value) {
  if (!value || typeof value !== 'object' || Object.isFrozen(value)) return value;
  for (const child of Object.values(value)) deepFreeze(child);
  return Object.freeze(value);
}

function worldPoint(u, v, bounds) {
  const point = worldPointFromNormalized(u, v, bounds);
  return { x: point.x, z: point.z };
}

function coastUAtV(points, v) {
  if (v <= points[0].v) return points[0].u;
  const last = points[points.length - 1];
  if (v >= last.v) return last.u;
  for (let i = 1; i < points.length; i++) {
    const a = points[i - 1], b = points[i];
    if (v > b.v) continue;
    const t = (v - a.v) / (b.v - a.v);
    const p0 = points[Math.max(0, i - 2)];
    const p3 = points[Math.min(points.length - 1, i + 1)];
    const t2 = t * t, t3 = t2 * t;
    const u = 0.5 * (
      2 * a.u +
      (-p0.u + b.u) * t +
      (2 * p0.u - 5 * a.u + 4 * b.u - p3.u) * t2 +
      (-p0.u + 3 * a.u - 3 * b.u + p3.u) * t3
    );
    return clamp(u, 0.05, 0.28);
  }
  return last.u;
}

function createCoastline(seed, bounds) {
  const rng = createWorldRng(seed, 'geography.coastline');
  const points = [];
  const count = 33;
  const phaseA = rng() * Math.PI * 2;
  const phaseB = rng() * Math.PI * 2;
  for (let i = 0; i < count; i++) {
    const v = i / (count - 1);
    const broad = Math.sin(v * Math.PI * 2.2 + phaseA) * 0.026;
    const medium = Math.sin(v * Math.PI * 6.4 + phaseB) * 0.011;
    const local = (rng() - 0.5) * 0.008;
    const u = clamp(0.13 + broad + medium + local, 0.075, 0.235);
    points.push({ ...worldPoint(u, v, bounds), u, v });
  }
  return points;
}

function createMountainRidge(seed, bounds) {
  const rng = createWorldRng(seed, 'geography.mountain-ridge');
  const points = [];
  const count = 19;
  const phase = rng() * Math.PI * 2;
  for (let i = 0; i < count; i++) {
    const t = i / (count - 1);
    const v = 0.18 + t * 0.70;
    const bend = Math.sin(v * Math.PI * 2.1 + phase) * 0.038;
    const local = (rng() - 0.5) * 0.018;
    const u = clamp(0.72 + bend + local, 0.62, 0.86);
    points.push({ ...worldPoint(u, v, bounds), u, v });
  }
  return points;
}

function createRiver(seed, bounds, coastline, ridge) {
  const rng = createWorldRng(seed, 'geography.river.primary');
  const source = ridge[Math.floor(ridge.length * 0.68)];
  const mouthV = 0.34 + rng() * 0.12;
  const mouthU = coastUAtV(coastline, mouthV) + 0.012;
  const mouth = worldPoint(mouthU, mouthV, bounds);
  const points = [];
  const count = 17;
  const phase = rng() * Math.PI * 2;
  for (let i = 0; i < count; i++) {
    const t = i / (count - 1);
    const meander = Math.sin(t * Math.PI * 2.4 + phase) * bounds.width * 0.018;
    const x = source.x + (mouth.x - source.x) * t + meander;
    const z = source.z + (mouth.z - source.z) * t;
    points.push({ x, z });
  }
  return [{ id: 'primary-river', points }];
}

function createRegion(id, centerU, centerV, radiusXFraction, radiusZFraction, rotation, bounds) {
  const center = worldPoint(centerU, centerV, bounds);
  return {
    id,
    core: { ...center },
    footprint: {
      centerX: center.x,
      centerZ: center.z,
      radiusX: bounds.width * radiusXFraction,
      radiusZ: bounds.height * radiusZFraction,
      rotationRadians: rotation
    }
  };
}

function createLandmarks(regions, coastline, ridge, bounds) {
  const byId = Object.fromEntries(regions.map(region => [region.id, region]));
  const headlandV = 0.43;
  const headlandU = coastUAtV(coastline, headlandV) + 0.008;
  const ridgePoint = ridge[Math.floor(ridge.length * 0.56)];
  const coastPoint = worldPoint(headlandU, headlandV, bounds);
  return [
    { id: 'coastal-headland', kind: 'coastal-landform', position: coastPoint, regionId: 'coast' },
    { id: 'city-skyline', kind: 'urban-skyline-anchor', position: { ...byId.city.core }, regionId: 'city' },
    { id: 'southern-mesa-field', kind: 'desert-landform-anchor', position: { ...byId.desert.core }, regionId: 'desert' },
    { id: 'forested-ridge', kind: 'mountain-landform-anchor', position: { x: ridgePoint.x, z: ridgePoint.z }, regionId: 'forest' },
    { id: 'alpine-summit', kind: 'alpine-landform-anchor', position: { ...byId.snow.core }, regionId: 'snow' }
  ];
}

export function generateWorldDescriptor({ seed, bounds, generatorVersion = WORLD_GENERATOR_VERSION } = {}) {
  if (!Number.isInteger(generatorVersion) || generatorVersion < 1) {
    throw new RangeError('World generator version must be a positive integer.');
  }
  const normalizedSeed = normalizeWorldSeed(seed);
  const worldBounds = validateWorldBounds(bounds);
  const coastline = createCoastline(normalizedSeed, worldBounds);
  const ridge = createMountainRidge(normalizedSeed, worldBounds);
  const coast = createRegion(
    'coast',
    coastUAtV(coastline, 0.46) + 0.045,
    0.46,
    0.105,
    0.43,
    0,
    worldBounds
  );
  const cityRng = createWorldRng(normalizedSeed, 'region.city');
  const desertRng = createWorldRng(normalizedSeed, 'region.desert');
  const forestRng = createWorldRng(normalizedSeed, 'region.forest');
  const snowRng = createWorldRng(normalizedSeed, 'region.snow');
  const city = createRegion(
    'city',
    coastUAtV(coastline, 0.73) + 0.19 + cityRng() * 0.035,
    0.70 + (cityRng() - 0.5) * 0.055,
    0.105,
    0.105,
    (cityRng() - 0.5) * 0.35,
    worldBounds
  );
  const desert = createRegion(
    'desert',
    0.46 + (desertRng() - 0.5) * 0.10,
    0.17 + desertRng() * 0.055,
    0.19,
    0.145,
    (desertRng() - 0.5) * 0.28,
    worldBounds
  );
  const forestRidgePoint = ridge[7 + Math.floor(forestRng() * 4)];
  const forest = createRegion(
    'forest',
    forestRidgePoint.u - 0.10,
    forestRidgePoint.v,
    0.215,
    0.285,
    (forestRng() - 0.5) * 0.22,
    worldBounds
  );
  const summitPoint = ridge[12 + Math.floor(snowRng() * 4)];
  const snow = createRegion(
    'snow',
    summitPoint.u,
    summitPoint.v,
    0.09,
    0.115,
    (snowRng() - 0.5) * 0.18,
    worldBounds
  );
  const regions = [coast, city, desert, forest, snow];
  const rivers = createRiver(normalizedSeed, worldBounds, coastline, ridge);
  const landmarks = createLandmarks(regions, coastline, ridge, worldBounds);
  const worldId = 'world-v' + generatorVersion + '-' + normalizedSeed.toString(16).padStart(8, '0');
  const descriptor = {
    schemaVersion: WORLD_SCHEMA_VERSION,
    generatorVersion,
    worldId,
    seed: normalizedSeed,
    seedHashVersion: WORLD_SEED_HASH_VERSION,
    coordinateSystem: 'right-handed-y-up-x-east-z-north-meters',
    bounds: worldBounds,
    landmass: { id: 'mainland', oceanSide: 'west', coastlineId: 'primary-coast' },
    coastline: { id: 'primary-coast', points: coastline },
    mountainRange: { id: 'main-range', ridge },
    rivers,
    regions,
    landmarks,
    geographicAdjacency: {
      version: WORLD_GEOGRAPHY_GRAPH_VERSION,
      connections: WORLD_GEOGRAPHIC_CONNECTIONS
    },
    topology: {
      requiredRegionIds: [...WORLD_REGION_IDS],
      southernRegionId: 'desert',
      coastalRegionId: 'coast',
      cityRegionId: 'city',
      mountainForestRegionId: 'forest',
      alpineRegionId: 'snow'
    },
    generationSeeds: {
      world: normalizedSeed,
      coastline: deriveWorldSeed(normalizedSeed, 'geography.coastline'),
      mountainRidge: deriveWorldSeed(normalizedSeed, 'geography.mountain-ridge'),
      riverPrimary: deriveWorldSeed(normalizedSeed, 'geography.river.primary'),
      elevation: deriveWorldSeed(normalizedSeed, 'noise.elevation'),
      detail: deriveWorldSeed(normalizedSeed, 'noise.detail'),
      climate: deriveWorldSeed(normalizedSeed, 'noise.climate'),
      geology: deriveWorldSeed(normalizedSeed, 'noise.geology')
    }
  };
  return deepFreeze(descriptor);
}
