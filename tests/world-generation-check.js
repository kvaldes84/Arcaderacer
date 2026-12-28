import assert from 'node:assert/strict';
import {
  WORLD_GENERATOR_VERSION,
  generateWorldDescriptor
} from '../src/world/ProceduralWorldGenerator.js';
import {
  WORLD_COORDINATE_SYSTEM,
  getMacroCellAddress,
  getMacroCellBounds,
  getMacroCellKey,
  normalizedWorldPoint,
  validateWorldBounds
} from '../src/world/WorldCoordinates.js';
import { deriveWorldSeed, createWorldRng, normalizeWorldSeed } from '../src/world/WorldSeed.js';
import { WorldFieldSampler, sampleWorldFields } from '../src/world/WorldFieldSampler.js';
import { WORLD_GEOLOGY_IDS, WORLD_REGION_IDS, WORLD_SCHEMA_VERSION } from '../src/world/WorldSchema.js';
import { validateWorldDescriptor } from '../src/world/WorldDescriptorValidator.js';
import { getWorldGeographicConnection, validateWorldGeographyGraph } from '../src/world/WorldGeographyGraph.js';

const bounds = Object.freeze({ minX: -20000, maxX: 20000, minZ: -25000, maxZ: 25000 });
const worldWidth = bounds.maxX - bounds.minX;
const world = generateWorldDescriptor({ seed: 1984, bounds });
const report = validateWorldDescriptor(world);
assert.equal(report.valid, true, report.errors.join('; '));
assert.equal(world.generatorVersion, WORLD_GENERATOR_VERSION);
assert.equal(world.schemaVersion, WORLD_SCHEMA_VERSION);
assert.deepEqual(world.topology.requiredRegionIds, WORLD_REGION_IDS);
assert.equal(validateWorldGeographyGraph(world.geographicAdjacency.connections, WORLD_REGION_IDS).valid, true);
let orderedTriples = 0;
for (const a of WORLD_REGION_IDS) for (const b of WORLD_REGION_IDS) for (const cId of WORLD_REGION_IDS) {
  if (a === b || a === cId || b === cId) continue;
  assert.ok(getWorldGeographicConnection(a, b), 'every ordered Cup selection can connect first to second region');
  assert.ok(getWorldGeographicConnection(b, cId), 'every ordered Cup selection can connect second to third region');
  orderedTriples++;
}
assert.equal(orderedTriples, 60, 'all 5P3 ordered selections are represented by the geographic adjacency graph');
assert.ok(!getWorldGeographicConnection('desert', 'snow').via.includes('mountain-descent'), 'desert-to-snow connector uses an ascent profile');
assert.ok(getWorldGeographicConnection('snow', 'desert').via.includes('mountain-descent'), 'snow-to-desert connector uses a descent profile');
assert.equal(Object.isFrozen(world), true);
assert.equal(Object.isFrozen(world.regions), true);
assert.equal(WORLD_COORDINATE_SYSTEM.upAxis, 'y');
assert.equal(WORLD_COORDINATE_SYSTEM.positiveNorth, true);

const repeated = generateWorldDescriptor({ seed: 1984, bounds });
assert.deepEqual(repeated, world, 'same seed, version and bounds reproduce the same world descriptor');
const other = generateWorldDescriptor({ seed: 1985, bounds });
assert.notDeepEqual(other.coastline.points, world.coastline.points, 'independent world seeds produce different coastline geometry');
assert.notEqual(other.worldId, world.worldId);

const sampler = new WorldFieldSampler(world);
const samples = {};
for (const region of world.regions) {
  const sample = sampler.sample(region.core.x, region.core.z, {});
  samples[region.id] = sample;
  for (const key of [
    'elevationMeters', 'landMask', 'coastDistanceMeters', 'riverDistanceMeters',
    'waterDistanceMeters', 'temperatureC', 'moisture', 'aridity',
    'snowSuitability', 'slope', 'terrainRoughness', 'windExposure',
    'roadSuitability', 'vegetationSuitability', 'transitionWeight'
  ]) {
    assert.ok(Number.isFinite(sample[key]), region.id + ' has finite ' + key);
  }
  assert.ok(sample.moisture >= 0 && sample.moisture <= 1);
  assert.ok(sample.aridity >= 0 && sample.aridity <= 1);
  assert.ok(sample.roadSuitability >= 0 && sample.roadSuitability <= 1);
  assert.ok(sample.windExposure >= 0 && sample.windExposure <= 1);
  assert.ok(sample.vegetationSuitability >= 0 && sample.vegetationSuitability <= 1);
  assert.ok(sample.terrainRoughness >= 0 && sample.terrainRoughness <= 1);
  assert.ok(sample.regionWeights instanceof Float32Array);
  assert.equal(sample.regionWeights.length, WORLD_REGION_IDS.length);
  assert.ok(sample.geologyWeights instanceof Float32Array);
  assert.equal(sample.geologyWeights.length, WORLD_GEOLOGY_IDS.length);
  for (const value of sample.geologyWeights) assert.ok(value >= 0 && value <= 1);
  const total = sample.regionWeights.reduce((sum, value) => sum + value, 0) + sample.transitionWeight;
  assert.ok(Math.abs(total - 1) < 1e-5, region.id + ' region and transition influences normalize');
}
assert.ok(samples.coast.regionWeights[0] > 0.2, 'coast core has coastal influence');
assert.ok(samples.city.regionWeights[1] > 0.2, 'city core has urban influence');
assert.ok(samples.desert.regionWeights[2] > 0.2, 'desert core has arid-region influence');
assert.ok(samples.forest.regionWeights[3] > 0.2, 'forest core has forest-region influence');
assert.ok(samples.snow.regionWeights[4] > 0.2, 'snow core has alpine-region influence');
assert.ok(samples.city.elevationMeters < 500, 'city is generated in a lowland');
assert.ok(samples.desert.aridity > samples.forest.aridity, 'desert is drier than the mountain forest');
assert.ok(samples.snow.elevationMeters > samples.forest.elevationMeters + 250, 'alpine core is higher than forest core');
assert.ok(samples.snow.snowSuitability > 0.2, 'alpine core has snow-supporting elevation and climate');
assert.ok(samples.forest.mountainInfluence > 0.15, 'forest core belongs to the mountain system');

const coastPoint = world.coastline.points[Math.floor(world.coastline.points.length / 2)];
const oceanPoint = { x: coastPoint.x - worldWidth * 0.05, z: coastPoint.z };
assert.ok(sampler.sample(oceanPoint.x, oceanPoint.z, {}).landMask < 0.5, 'ocean lies west of the coastline');
assert.ok(sampler.sample(coastPoint.x + worldWidth * 0.08, coastPoint.z, {}).landMask > 0.9, 'land lies east of the coastline');
const shorelineU = coastPoint.u;
const shorelineX = bounds.minX + shorelineU * worldWidth;
assert.ok(Math.abs(sampler.sampleElevation(shorelineX, coastPoint.z)) < 1e-9, 'shoreline elevation is continuous at sea level');
assert.ok(sampler.sampleElevation(shorelineX - 1, coastPoint.z) < sampler.sampleElevation(shorelineX + 1, coastPoint.z), 'terrain elevation transitions continuously from ocean to land');

const river = world.rivers[0];
assert.ok(sampler.sampleElevation(river.points[0].x, river.points[0].z) >
  sampler.sampleElevation(river.points.at(-1).x, river.points.at(-1).z),
'primary river descends from the mountain toward the coast');

const reusableOut = {};
const firstSample = sampleWorldFields(world, world.regions[0].core.x, world.regions[0].core.z, reusableOut);
const secondSample = sampleWorldFields(world, world.regions[1].core.x, world.regions[1].core.z, reusableOut);
assert.equal(firstSample, secondSample, 'sampling reuses the caller-owned output object');
assert.ok(secondSample.elevationMeters >= 0);

const largerBounds = { minX: -40000, maxX: 40000, minZ: -50000, maxZ: 50000 };
const scaledWorld = generateWorldDescriptor({ seed: 1984, bounds: largerBounds });
for (let i = 0; i < WORLD_REGION_IDS.length; i++) {
  const a = normalizedWorldPoint(world.regions[i].core.x, world.regions[i].core.z, bounds);
  const b = normalizedWorldPoint(scaledWorld.regions[i].core.x, scaledWorld.regions[i].core.z, largerBounds);
  assert.ok(Math.abs(a.u - b.u) < 1e-12 && Math.abs(a.v - b.v) < 1e-12,
    'region topology is scale-independent and does not lock map dimensions');
}

const address = getMacroCellAddress(-19800, -24700, bounds, 256);
assert.equal(getMacroCellKey(address), '0:1');
assert.deepEqual(getMacroCellBounds(address, bounds, 256), {
  minX: -20000, maxX: -19744, minZ: -24744, maxZ: -24488, width: 256, height: 256
});
assert.equal(getMacroCellBounds({ column: 999, row: 999 }, bounds, 256), null);
const edgeAddress = getMacroCellAddress(bounds.maxX, bounds.maxZ, bounds, 256);
const edgeBounds = getMacroCellBounds(edgeAddress, bounds, 256);
assert.equal(edgeBounds.maxX, bounds.maxX, 'maximum world boundary belongs to the final macro cell');
assert.equal(edgeBounds.maxZ, bounds.maxZ, 'maximum world boundary belongs to the final macro cell');
assert.deepEqual(getMacroCellAddress(-20001, -25001, bounds, 256), { column: -1, row: -1 });
assert.throws(() => getMacroCellAddress(0, 0, bounds, 0), RangeError);
assert.throws(() => validateWorldBounds({ minX: 1, maxX: 1, minZ: 0, maxZ: 1 }), RangeError);
assert.equal(normalizeWorldSeed('world-alpha'), normalizeWorldSeed('world-alpha'));
assert.notEqual(deriveWorldSeed(12, 'terrain'), deriveWorldSeed(12, 'climate'));
assert.notEqual(deriveWorldSeed(12, 'terrain', 'tile', 4, 7), deriveWorldSeed(12, 'terrain', 'tile', 4, 8));
const rngA = createWorldRng(12, 'content.tree', 4, 7);
const rngB = createWorldRng(12, 'content.tree', 4, 7);
assert.deepEqual([rngA(), rngA(), rngA()], [rngB(), rngB(), rngB()]);

for (let seed = 0; seed < 32; seed++) {
  const candidate = generateWorldDescriptor({ seed, bounds });
  const candidateReport = validateWorldDescriptor(candidate);
  assert.equal(candidateReport.valid, true,
    'accepted deterministic world seed ' + seed + ' validates: ' + candidateReport.errors.join('; '));
}

const invalid = validateWorldDescriptor({ schemaVersion: 1, bounds: { minX: 0, maxX: 0, minZ: 0, maxZ: 1 } });
assert.equal(invalid.valid, false, 'invalid world bounds are rejected');
const clippedFootprint = structuredClone(world);
clippedFootprint.regions[0].footprint.radiusX = bounds.maxX - bounds.minX;
assert.equal(validateWorldDescriptor(clippedFootprint).valid, false, 'region footprints cannot extend outside the world bounds');
const invalidTopology = structuredClone(world);
invalidTopology.topology.requiredRegionIds = ['coast', 'city'];
assert.equal(validateWorldDescriptor(invalidTopology).valid, false, 'required world topology cannot omit environments');
const invalidRegionRoles = structuredClone(world);
invalidRegionRoles.topology.southernRegionId = 'forest';
assert.equal(validateWorldDescriptor(invalidRegionRoles).valid, false, 'required geographic region roles cannot be reassigned');
const invalidSeedManifest = structuredClone(world);
delete invalidSeedManifest.generationSeeds.riverPrimary;
assert.equal(validateWorldDescriptor(invalidSeedManifest).valid, false, 'world generation seed manifest must remain complete');
console.log('Procedural world generation checks passed.');
