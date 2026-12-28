import { deriveWorldSeed } from './WorldSeed.js';
import { validateWorldBounds } from './WorldCoordinates.js';
import { WORLD_REGION_IDS } from './ProceduralWorldGenerator.js';

export const WORLD_GEOLOGY_IDS = Object.freeze(['coastal-sedimentary', 'alluvial', 'mountain-igneous', 'alpine-rock', 'urban-substrate']);

const clamp = (value, min = 0, max = 1) => Math.max(min, Math.min(max, value));
const smoothstep = value => {
  const t = clamp(value);
  return t * t * (3 - 2 * t);
};
const lerp = (a, b, t) => a + (b - a) * t;

function latticeHash(x, z, seed) {
  let value = seed ^ Math.imul(x | 0, 0x9e3779b1) ^ Math.imul(z | 0, 0x85ebca77);
  value = Math.imul(value ^ (value >>> 16), 0x7feb352d);
  value = Math.imul(value ^ (value >>> 15), 0x846ca68b);
  return ((value ^ (value >>> 16)) >>> 0) / 4294967295;
}

function valueNoise2D(x, z, seed) {
  const x0 = Math.floor(x), z0 = Math.floor(z);
  const tx = smoothstep(x - x0), tz = smoothstep(z - z0);
  const a = latticeHash(x0, z0, seed);
  const b = latticeHash(x0 + 1, z0, seed);
  const c = latticeHash(x0, z0 + 1, seed);
  const d = latticeHash(x0 + 1, z0 + 1, seed);
  return lerp(lerp(a, b, tx), lerp(c, d, tx), tz);
}

function fractalNoise(u, v, seed, octaves = 4) {
  let amplitude = 0.55, frequency = 1, total = 0, weight = 0;
  for (let i = 0; i < octaves; i++) {
    total += valueNoise2D(u * frequency, v * frequency, seed + i * 0x1f123bb5) * amplitude;
    weight += amplitude;
    amplitude *= 0.5;
    frequency *= 2.03;
  }
  return weight > 0 ? total / weight : 0.5;
}

function distanceToSegment(x, z, a, b) {
  const dx = b.x - a.x, dz = b.z - a.z;
  const lengthSq = dx * dx + dz * dz;
  const t = lengthSq > 1e-9 ? clamp(((x - a.x) * dx + (z - a.z) * dz) / lengthSq) : 0;
  const px = a.x + dx * t, pz = a.z + dz * t;
  return Math.hypot(x - px, z - pz);
}

function distanceToPolyline(x, z, points) {
  let distance = Infinity;
  for (let i = 1; i < points.length; i++) {
    distance = Math.min(distance, distanceToSegment(x, z, points[i - 1], points[i]));
  }
  return distance;
}

function ellipseWeight(x, z, footprint) {
  const dx = x - footprint.centerX, dz = z - footprint.centerZ;
  const c = Math.cos(footprint.rotationRadians), s = Math.sin(footprint.rotationRadians);
  const localX = c * dx + s * dz;
  const localZ = -s * dx + c * dz;
  const radius = Math.hypot(localX / footprint.radiusX, localZ / footprint.radiusZ);
  return 1 - smoothstep((radius - 0.72) / 0.48);
}

function coastUAtV(points, v) {
  if (v <= points[0].v) return points[0].u;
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
  return points[points.length - 1].u;
}

export class WorldFieldSampler {
  constructor(world) {
    if (!world || !Number.isInteger(world.schemaVersion) || !Array.isArray(world.regions)) {
      throw new TypeError('WorldFieldSampler requires a generated world descriptor.');
    }
    this.world = world;
    this.bounds = validateWorldBounds(world.bounds);
    this.regionMap = Object.fromEntries(world.regions.map(region => [region.id, region]));
    this.noiseSeeds = Object.freeze({
      elevation: world.generationSeeds?.elevation ?? deriveWorldSeed(world.seed, 'noise.elevation'),
      detail: world.generationSeeds?.detail ?? deriveWorldSeed(world.seed, 'noise.detail'),
      climate: world.generationSeeds?.climate ?? deriveWorldSeed(world.seed, 'noise.climate'),
      geology: world.generationSeeds?.geology ?? deriveWorldSeed(world.seed, 'noise.geology')
    });
    this.slopeSampleStep = Math.max(1, Math.min(this.bounds.width, this.bounds.height) / 4096);
  }

  sampleElevation(x, z) {
    const u = (x - this.bounds.minX) / this.bounds.width;
    const v = (z - this.bounds.minZ) / this.bounds.height;
    const coastU = coastUAtV(this.world.coastline.points, v);
    const coastX = this.bounds.minX + coastU * this.bounds.width;
    const land = smoothstep((x - coastX) / (this.bounds.width * 0.014) + 0.5);
    const coastInfluence = Math.exp(-Math.max(0, x - coastX) / (this.bounds.width * 0.105));
    const ridgeDistance = distanceToPolyline(x, z, this.world.mountainRange.ridge);
    const mountainInfluence = 1 - smoothstep(ridgeDistance / (this.bounds.width * 0.155));
    const cityInfluence = ellipseWeight(x, z, this.regionMap.city.footprint);
    const desertInfluence = ellipseWeight(x, z, this.regionMap.desert.footprint);
    const broad = fractalNoise(u * 3.4, v * 3.4, this.noiseSeeds.elevation, 4);
    const detail = fractalNoise(u * 18, v * 18, this.noiseSeeds.detail, 3);
    const lowland = 12 + broad * 72 + (detail - 0.5) * 18;
    const aridRelief = desertInfluence * (24 + broad * 55);
    const snowPeakInfluence = ellipseWeight(x, z, this.regionMap.snow.footprint);
    const mountainRelief = mountainInfluence * (1450 + broad * 260 + (detail - 0.5) * 80) + snowPeakInfluence * 320;
    const urbanPlain = cityInfluence * 22;
    const landElevation = Math.max(0, lowland + aridRelief + mountainRelief - urbanPlain - coastInfluence * 38);
    // Blend ocean depth into the landform through the coastline field so the shoreline is continuous.
    return (land * 2 - 1) * landElevation;
  }

  sample(x, z, out = {}) {
    if (!Number.isFinite(x) || !Number.isFinite(z)) throw new TypeError('World field coordinates must be finite.');
    const u = (x - this.bounds.minX) / this.bounds.width;
    const v = (z - this.bounds.minZ) / this.bounds.height;
    const coastU = coastUAtV(this.world.coastline.points, v);
    const coastX = this.bounds.minX + coastU * this.bounds.width;
    const signedCoastDistance = x - coastX;
    const landMask = smoothstep(signedCoastDistance / (this.bounds.width * 0.014) + 0.5);
    const coastDistance = Math.max(0, signedCoastDistance);
    const coastInfluence = Math.exp(-coastDistance / (this.bounds.width * 0.105));
    const ridgeDistance = distanceToPolyline(x, z, this.world.mountainRange.ridge);
    const mountainInfluence = 1 - smoothstep(ridgeDistance / (this.bounds.width * 0.155));
    const cityInfluence = ellipseWeight(x, z, this.regionMap.city.footprint);
    const desertInfluence = ellipseWeight(x, z, this.regionMap.desert.footprint);
    const forestFootprint = ellipseWeight(x, z, this.regionMap.forest.footprint);
    const snowFootprint = ellipseWeight(x, z, this.regionMap.snow.footprint);
    const coastFootprint = ellipseWeight(x, z, this.regionMap.coast.footprint);
    const elevation = this.sampleElevation(x, z);
    const climateNoise = fractalNoise(u * 5.5, v * 5.5, this.noiseSeeds.climate, 3) - 0.5;
    const temperatureC = 18 - 12 * v - elevation * 0.0065 + climateNoise * 2.4;
    let riverDistance = Infinity;
    for (const river of this.world.rivers) {
      riverDistance = Math.min(riverDistance, distanceToPolyline(x, z, river.points));
    }
    const riverInfluence = Number.isFinite(riverDistance)
      ? 1 - smoothstep(riverDistance / (this.bounds.width * 0.012))
      : 0;
    const moisture = clamp(
      0.16 + coastInfluence * 0.38 + mountainInfluence * 0.24 +
      forestFootprint * 0.16 + riverInfluence * 0.18 -
      desertInfluence * 0.48 + climateNoise * 0.08
    );
    const aridity = 1 - moisture;
    const snowSuitability = smoothstep((elevation - 980) / 620) *
      smoothstep((2.5 - temperatureC) / 6);
    const slopeStep = this.slopeSampleStep;
    const dx = (this.sampleElevation(x + slopeStep, z) - this.sampleElevation(x - slopeStep, z)) / (2 * slopeStep);
    const dz = (this.sampleElevation(x, z + slopeStep) - this.sampleElevation(x, z - slopeStep)) / (2 * slopeStep);
    const slope = Math.hypot(dx, dz);
    const terrainNoise = fractalNoise(u * 22, v * 22, this.noiseSeeds.geology, 3);
    const terrainRoughness = clamp(Math.abs(terrainNoise - 0.5) * 3 + mountainInfluence * 0.18);
    const windExposure = clamp(0.12 + mountainInfluence * 0.55 + coastInfluence * 0.24 + slope * 0.22);
    const waterDistance = Math.min(coastDistance, riverDistance);
    const slopePenalty = smoothstep((slope - 0.035) / 0.20);
    const roadSuitability = landMask * clamp(1 - slopePenalty * 0.82 - riverInfluence * 0.28);
    const vegetationSuitability = landMask * moisture * (1 - snowSuitability) * (1 - desertInfluence * 0.35);

    const weights = out.regionWeights instanceof Float32Array && out.regionWeights.length >= WORLD_REGION_IDS.length
      ? out.regionWeights
      : new Float32Array(WORLD_REGION_IDS.length);
    const w0 = coastFootprint * coastInfluence * landMask;
    const w1 = cityInfluence * landMask;
    const w2 = desertInfluence * (0.45 + aridity * 0.55) * landMask;
    const w3 = forestFootprint * mountainInfluence * (1 - snowSuitability) * landMask;
    const w4 = snowFootprint * mountainInfluence * snowSuitability * landMask;
    weights[0] = w0;
    weights[1] = w1;
    weights[2] = w2;
    weights[3] = w3;
    weights[4] = w4;
    let totalWeight = w0 + w1 + w2 + w3 + w4;
    let maxWeight = w0, dominantRegion = WORLD_REGION_IDS[0];
    if (w1 > maxWeight) { maxWeight = w1; dominantRegion = WORLD_REGION_IDS[1]; }
    if (w2 > maxWeight) { maxWeight = w2; dominantRegion = WORLD_REGION_IDS[2]; }
    if (w3 > maxWeight) { maxWeight = w3; dominantRegion = WORLD_REGION_IDS[3]; }
    if (w4 > maxWeight) { maxWeight = w4; dominantRegion = WORLD_REGION_IDS[4]; }
    let transitionWeight = Math.max(0, 1 - totalWeight);
    if (totalWeight > 1) {
      for (let i = 0; i < weights.length; i++) weights[i] /= totalWeight;
      maxWeight /= totalWeight;
      transitionWeight = 0;
    }
    if (maxWeight < transitionWeight) dominantRegion = 'transition';

    const geology = out.geologyWeights instanceof Float32Array && out.geologyWeights.length >= 5
      ? out.geologyWeights
      : new Float32Array(5);
    geology[0] = clamp(coastFootprint * 0.7 + desertInfluence * 0.45);
    geology[1] = clamp(cityInfluence * 0.65 + riverInfluence * 0.45);
    geology[2] = clamp(mountainInfluence * 0.78);
    geology[3] = clamp(snowSuitability * 0.88 + mountainInfluence * 0.12);
    geology[4] = clamp(cityInfluence);

    out.elevationMeters = elevation;
    out.landMask = landMask;
    out.coastDistanceMeters = coastDistance;
    out.riverDistanceMeters = riverDistance;
    out.waterDistanceMeters = waterDistance;
    out.temperatureC = temperatureC;
    out.moisture = moisture;
    out.aridity = aridity;
    out.snowSuitability = snowSuitability;
    out.slope = slope;
    out.terrainRoughness = terrainRoughness;
    out.windExposure = windExposure;
    out.roadSuitability = roadSuitability;
    out.vegetationSuitability = vegetationSuitability;
    out.mountainInfluence = mountainInfluence;
    out.regionWeights = weights;
    out.transitionWeight = transitionWeight;
    out.dominantRegion = dominantRegion;
    out.geologyWeights = geology;
    return out;
  }
}

const samplerCache = new WeakMap();

export function sampleWorldFields(world, x, z, out = {}) {
  let sampler = samplerCache.get(world);
  if (!sampler) {
    sampler = new WorldFieldSampler(world);
    samplerCache.set(world, sampler);
  }
  return sampler.sample(x, z, out);
}
