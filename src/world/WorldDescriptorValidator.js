import { WORLD_REGION_IDS, WORLD_SCHEMA_VERSION } from './WorldSchema.js';
import { WORLD_SEED_HASH_VERSION } from './WorldSeed.js';
import { getGeographicRegion } from './GeographicRegionCatalog.js';
import { validateWorldGeographyGraph, WORLD_GEOGRAPHY_GRAPH_VERSION } from './WorldGeographyGraph.js';
import { WorldFieldSampler } from './WorldFieldSampler.js';
import { normalizedWorldPoint, validateWorldBounds } from './WorldCoordinates.js';

export function validateWorldDescriptor(world) {
  const errors = [];
  const warnings = [];
  if (!world || world.schemaVersion !== WORLD_SCHEMA_VERSION) {
    return Object.freeze({ valid: false, errors: Object.freeze(['Unsupported or missing world schema version.']), warnings: Object.freeze([]) });
  }
  let bounds;
  try {
    bounds = validateWorldBounds(world.bounds);
  } catch (error) {
    return Object.freeze({ valid: false, errors: Object.freeze([error.message]), warnings: Object.freeze([]) });
  }
  if (!Number.isInteger(world.generatorVersion) || world.generatorVersion < 1) errors.push('Generator version must be a positive integer.');
  if (world.seedHashVersion !== WORLD_SEED_HASH_VERSION) errors.push('Unsupported world seed hash version.');
  if (!Number.isInteger(world.seed) || world.seed < 0 || world.seed > 0xffffffff) errors.push('World seed must be an unsigned 32-bit integer.');
  if (world.coordinateSystem !== 'right-handed-y-up-x-east-z-north-meters') errors.push('World coordinate system is unsupported.');
  if (!world.topology || !Array.isArray(world.topology.requiredRegionIds) ||
      world.topology.requiredRegionIds.length !== WORLD_REGION_IDS.length ||
      WORLD_REGION_IDS.some((id, index) => world.topology.requiredRegionIds[index] !== id)) {
    errors.push('World topology must declare all required region IDs in canonical order.');
  }
  if (world.topology && (world.topology.southernRegionId !== 'desert' ||
      world.topology.coastalRegionId !== 'coast' || world.topology.cityRegionId !== 'city' ||
      world.topology.mountainForestRegionId !== 'forest' || world.topology.alpineRegionId !== 'snow')) {
    errors.push('World topology region roles do not match the required geographic layout.');
  }
  if (Number.isInteger(world.seed) && world.worldId !== 'world-v' + world.generatorVersion + '-' + world.seed.toString(16).padStart(8, '0')) {
    errors.push('World identity does not match its generator version and seed.');
  }
  if (!Array.isArray(world.regions)) errors.push('World regions must be an array.');
  if (!Array.isArray(world.coastline?.points) || world.coastline.points.length < 4) errors.push('World coastline requires at least four points.');
  if (!Array.isArray(world.mountainRange?.ridge) || world.mountainRange.ridge.length < 4) errors.push('World mountain ridge requires at least four points.');
  if (!Array.isArray(world.rivers)) errors.push('World rivers must be an array.');
  if (!Array.isArray(world.landmarks)) errors.push('World landmarks must be an array.');
  if (!world.landmass?.id || !world.coastline?.id || !world.mountainRange?.id) errors.push('Persistent landform identities are required.');
  const requiredSeedKeys = ['coastline', 'mountainRidge', 'riverPrimary', 'elevation', 'detail', 'climate', 'geology'];
  if (!world.generationSeeds || requiredSeedKeys.some(key => !Number.isInteger(world.generationSeeds[key]) || world.generationSeeds[key] < 0 || world.generationSeeds[key] > 0xffffffff)) {
    errors.push('World generation seed manifest is incomplete or invalid.');
  }
  if (world.geographicAdjacency?.version !== WORLD_GEOGRAPHY_GRAPH_VERSION) errors.push('Unsupported geographic adjacency graph version.');
  if (world.geographicAdjacency) {
    const graphReport = validateWorldGeographyGraph(world.geographicAdjacency.connections, WORLD_REGION_IDS);
    if (!graphReport.valid) errors.push(...graphReport.errors);
  }
  if (errors.length) return Object.freeze({ valid: false, errors: Object.freeze(errors), warnings: Object.freeze(warnings) });

  if (world.landmarks.some(item => !item || typeof item.id !== 'string') || new Set(world.landmarks.map(item => item.id)).size !== world.landmarks.length) {
    errors.push('Landmark IDs must be valid and unique.');
  }
  if (world.rivers.some(item => !item || typeof item.id !== 'string') || new Set(world.rivers.map(item => item.id)).size !== world.rivers.length) {
    errors.push('River IDs must be valid and unique.');
  }
  if (world.regions.some(region => !region || typeof region.id !== 'string') ||
      new Set(world.regions.map(region => region.id)).size !== world.regions.length) {
    errors.push('World region IDs must be valid and unique.');
    return Object.freeze({ valid: false, errors: Object.freeze(errors), warnings: Object.freeze(warnings) });
  }
  const regionMap = Object.fromEntries(world.regions.map(region => [region.id, region]));
  for (const id of WORLD_REGION_IDS) {
    const region = regionMap[id];
    if (!region || !region.core || !region.footprint) {
      errors.push('Required region is missing a core or footprint: ' + id);
      continue;
    }
    const f = region.footprint;
    if (![f.centerX, f.centerZ, f.radiusX, f.radiusZ, f.rotationRadians].every(Number.isFinite) ||
        f.radiusX <= 0 || f.radiusZ <= 0) {
      errors.push('Region footprint is invalid: ' + id);
    }
    if (![region.core.x, region.core.z].every(Number.isFinite)) errors.push('Region core coordinate is invalid: ' + id);
    const c = Math.cos(f.rotationRadians), s = Math.sin(f.rotationRadians);
    const extentX = Math.hypot(f.radiusX * c, f.radiusZ * s);
    const extentZ = Math.hypot(f.radiusX * s, f.radiusZ * c);
    if (f.centerX - extentX < bounds.minX || f.centerX + extentX > bounds.maxX ||
        f.centerZ - extentZ < bounds.minZ || f.centerZ + extentZ > bounds.maxZ) {
      errors.push('Region footprint extends outside world bounds: ' + id);
    }
  }
  if (errors.length) return Object.freeze({ valid: false, errors: Object.freeze(errors), warnings: Object.freeze(warnings) });

  const addPoint = (point, label) => {
    if (!point || !Number.isFinite(point.x) || !Number.isFinite(point.z)) {
      errors.push(label + ' has an invalid coordinate.');
      return;
    }
    if (point.x < bounds.minX || point.x > bounds.maxX || point.z < bounds.minZ || point.z > bounds.maxZ) {
      errors.push(label + ' lies outside world bounds.');
    }
  };
  for (const point of world.coastline.points) addPoint(point, 'Coastline point');
  for (const point of world.mountainRange.ridge) addPoint(point, 'Mountain ridge point');
  for (const river of world.rivers) {
    if (!Array.isArray(river.points) || river.points.length < 2) errors.push('River requires at least two points: ' + river.id);
    else for (const point of river.points) addPoint(point, 'River point ' + river.id);
  }
  for (const landmark of world.landmarks) addPoint(landmark.position, 'Landmark ' + landmark.id);
  for (const region of world.regions) addPoint(region.core, 'Region core ' + region.id);
  if (errors.length) return Object.freeze({ valid: false, errors: Object.freeze(errors), warnings: Object.freeze(warnings) });

  for (let i = 1; i < world.coastline.points.length; i++) {
    if (world.coastline.points[i].v <= world.coastline.points[i - 1].v) errors.push('Coastline points must be ordered from south to north.');
  }
  const desertV = normalizedWorldPoint(regionMap.desert.core.x, regionMap.desert.core.z, bounds).v;
  const cityV = normalizedWorldPoint(regionMap.city.core.x, regionMap.city.core.z, bounds).v;
  const forestV = normalizedWorldPoint(regionMap.forest.core.x, regionMap.forest.core.z, bounds).v;
  const snowV = normalizedWorldPoint(regionMap.snow.core.x, regionMap.snow.core.z, bounds).v;
  if (desertV >= 0.35) errors.push('Desert core must occupy the southern map region.');
  if (cityV <= 0.5) errors.push('City core must occupy a northern/coastal lowland.');
  if (snowV <= forestV) errors.push('Alpine snow core must be north of the lower forest core in the generated mountain layout.');
  const ridgeMeanU = world.mountainRange.ridge.reduce((sum, point) => sum + normalizedWorldPoint(point.x, point.z, bounds).u, 0) / world.mountainRange.ridge.length;
  if (ridgeMeanU <= 0.55) errors.push('Mountain range must occupy the eastern interior of the map.');
  if (world.landmass?.oceanSide !== 'west') errors.push('Current world layout requires the primary ocean on the west side.');

  let sampler;
  try {
    sampler = new WorldFieldSampler(world);
  } catch (error) {
    errors.push('World field sampler could not initialize: ' + error.message);
  }
  const metrics = {};
  if (sampler) {
    const samples = {};
    for (const id of WORLD_REGION_IDS) {
      const core = regionMap[id].core;
      samples[id] = sampler.sample(core.x, core.z, {});
    }
    metrics.coastElevationMeters = samples.coast.elevationMeters;
    metrics.cityElevationMeters = samples.city.elevationMeters;
    metrics.desertElevationMeters = samples.desert.elevationMeters;
    metrics.forestElevationMeters = samples.forest.elevationMeters;
    metrics.snowElevationMeters = samples.snow.elevationMeters;
    metrics.desertAridity = samples.desert.aridity;
    metrics.forestMoisture = samples.forest.moisture;
    metrics.snowSuitability = samples.snow.snowSuitability;
    for (const id of WORLD_REGION_IDS) {
      const profile = getGeographicRegion(id + '-core');
      const elevation = samples[id].elevationMeters;
      if (profile && (elevation < profile.elevationMeters[0] - 20 || elevation > profile.elevationMeters[1] + 20)) {
        errors.push(id + ' core elevation is outside its geographic region catalog range.');
      }
    }
    if (samples.coast.landMask < 0.5) errors.push('Coast core must be on the land side of the coastline.');
    if (samples.coast.coastDistanceMeters > bounds.width * 0.08) errors.push('Coast core must remain near the generated shoreline.');
    if (samples.city.coastDistanceMeters > bounds.width * 0.35) errors.push('City core must remain in the coastal lowland system.');
    if (samples.city.elevationMeters > 500) errors.push('City core is not in a plausible lowland.');
    if (samples.snow.elevationMeters <= samples.forest.elevationMeters + 250) errors.push('Alpine core must be materially higher than the forest core.');
    if (samples.desert.aridity <= samples.forest.aridity) errors.push('Desert core must be drier than the forest core.');
    if (samples.snow.snowSuitability < 0.2) warnings.push('Alpine core currently has weak snow suitability; review climate parameters.');
    if (samples.forest.mountainInfluence < 0.15) warnings.push('Forest core is not strongly associated with the mountain system.');
  }
  return Object.freeze({
    valid: errors.length === 0,
    errors: Object.freeze(errors),
    warnings: Object.freeze(warnings),
    metrics: Object.freeze(metrics)
  });
}
