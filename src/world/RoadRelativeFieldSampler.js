import { CONFIG } from '../config.js';
import { ROAD_ENVIRONMENT_ORDER } from '../road/RoadPatternCatalog.js';
import { deriveWorldSeed } from './WorldSeed.js';
import { sampleFractalNoise2D } from './DeterministicNoise2D.js';

const clamp = (value, min = 0, max = 1) => Math.max(min, Math.min(max, value));
const smoothstep = value => {
  const t = clamp(value);
  return t * t * (3 - 2 * t);
};
const centered = value => (value - 0.5) * 2;

export const ROAD_RELATIVE_TERRAIN_PROFILES = Object.freeze({
  coast: Object.freeze({
    broadAmplitude: 13, mediumAmplitude: 6, detailAmplitude: 1.4,
    roughness: 0.24, moisture: 0.84, vegetation: 0.68,
    innerColor: 0xd7c19d, outerColor: 0x6b9872, waterColor: 0x3c7895,
    waterDrop: 38, inlandRise: 12, ridgeAmplitude: 0, duneAmplitude: 0
  }),
  desert: Object.freeze({
    broadAmplitude: 9, mediumAmplitude: 7, detailAmplitude: 1.8,
    roughness: 0.62, moisture: 0.12, vegetation: 0.08,
    innerColor: 0xc9a56d, outerColor: 0x8d6841, waterColor: 0x8d6841,
    waterDrop: 0, inlandRise: 0, ridgeAmplitude: 0, duneAmplitude: 13
  }),
  forest: Object.freeze({
    broadAmplitude: 17, mediumAmplitude: 10, detailAmplitude: 2.4,
    roughness: 0.54, moisture: 0.78, vegetation: 0.92,
    innerColor: 0x4c704d, outerColor: 0x75806b, waterColor: 0x75806b,
    waterDrop: 0, inlandRise: 0, ridgeAmplitude: 13, duneAmplitude: 0
  }),
  city: Object.freeze({
    broadAmplitude: 2.4, mediumAmplitude: 1.1, detailAmplitude: 0.35,
    roughness: 0.16, moisture: 0.32, vegetation: 0.06,
    innerColor: 0x777d83, outerColor: 0x5e666d, waterColor: 0x5e666d,
    waterDrop: 0, inlandRise: 0, ridgeAmplitude: 0, duneAmplitude: 0
  }),
  snow: Object.freeze({
    broadAmplitude: 28, mediumAmplitude: 17, detailAmplitude: 3.2,
    roughness: 0.72, moisture: 0.46, vegetation: 0.18,
    innerColor: 0xdce8f1, outerColor: 0x8197ad, waterColor: 0x8197ad,
    waterDrop: 0, inlandRise: 0, ridgeAmplitude: 22, duneAmplitude: 0
  })
});

const ENVIRONMENT_INDEX = new Map(ROAD_ENVIRONMENT_ORDER.map((id, index) => [id, index]));

export class RoadRelativeFieldSampler {
  constructor({
    seed = 1,
    roadEdge = CONFIG.ROAD.BARRIER_CENTER + CONFIG.ROAD.BARRIER_THICKNESS / 2 + 0.25,
    blendWidth = 56
  } = {}) {
    if (!Number.isFinite(seed) || !Number.isFinite(roadEdge) || roadEdge < 0 ||
        !Number.isFinite(blendWidth) || blendWidth <= 0) {
      throw new RangeError('Road-relative field sampler requires a finite seed, non-negative road edge and positive blend width.');
    }
    this.seed = seed >>> 0;
    this.roadEdge = roadEdge;
    this.blendWidth = blendWidth;
    this.noiseSeeds = Object.freeze({
      broad: deriveWorldSeed(this.seed, 'terrain.road-relative.broad'),
      detail: deriveWorldSeed(this.seed, 'terrain.road-relative.detail'),
      features: deriveWorldSeed(this.seed, 'terrain.road-relative.features')
    });
    this.scratchA = {};
    this.scratchB = {};
  }

  sample(station, lateral, environment, out = {}) {
    if (!Number.isFinite(station) || !Number.isFinite(lateral)) {
      throw new TypeError('Road-relative terrain coordinates must be finite.');
    }
    const environmentIndex = typeof environment === 'string'
      ? ENVIRONMENT_INDEX.get(environment) : environment;
    if (!Number.isInteger(environmentIndex) || environmentIndex < 0 ||
        environmentIndex >= ROAD_ENVIRONMENT_ORDER.length) {
      throw new RangeError('Road-relative terrain requires a known environment ID or index.');
    }
    const environmentId = ROAD_ENVIRONMENT_ORDER[environmentIndex];
    const profile = ROAD_RELATIVE_TERRAIN_PROFILES[environmentId];
    const s = Math.max(0, station);
    const d = lateral;
    const distanceFromRoad = Math.max(0, Math.abs(d) - this.roadEdge);
    const terrainMask = smoothstep(distanceFromRoad / this.blendWidth);
    const broad = sampleFractalNoise2D(s * 0.00019, d * 0.0028, this.noiseSeeds.broad, 4);
    const medium = sampleFractalNoise2D(s * 0.00072, d * 0.0105, this.noiseSeeds.broad ^ 0x6d2b79f5, 3);
    const detail = sampleFractalNoise2D(s * 0.0031, d * 0.034, this.noiseSeeds.detail, 2);
    const feature = sampleFractalNoise2D(s * 0.00053, d * 0.016, this.noiseSeeds.features, 3);
    let height = centered(broad) * profile.broadAmplitude +
      centered(medium) * profile.mediumAmplitude +
      centered(detail) * profile.detailAmplitude;

    if (environmentId === 'coast') {
      const shoreDrop = d < 0 ? -profile.waterDrop : profile.inlandRise;
      height += shoreDrop * (d < 0 ? 1 : 0.45 + broad * 0.55);
    } else if (environmentId === 'desert') {
      const dunePhase = s * 0.00105 + d * 0.018 + centered(feature) * 0.8;
      height += Math.sin(dunePhase) * profile.duneAmplitude;
      height += Math.sin(dunePhase * 0.43 + centered(medium)) * profile.duneAmplitude * 0.22;
    } else if (environmentId === 'forest') {
      const ridgePhase = s * 0.00068 + d * 0.0065 + centered(feature) * 1.7;
      height += Math.sin(ridgePhase) * profile.ridgeAmplitude;
    } else if (environmentId === 'snow') {
      const ridgePhase = s * 0.00039 + d * 0.0072 + centered(feature) * 2.4;
      height += Math.sin(ridgePhase) * profile.ridgeAmplitude;
    }

    const heightOffset = height * terrainMask;
    const roughness = clamp(profile.roughness + Math.abs(centered(detail)) * 0.18 +
      Math.abs(centered(medium)) * 0.10);
    const moisture = clamp(profile.moisture + centered(feature) * 0.07);
    const vegetationSuitability = clamp(profile.vegetation * (0.72 + moisture * 0.28) -
      Math.max(0, roughness - 0.65) * 0.25);

    out.station = s;
    out.lateral = d;
    out.environmentIndex = environmentIndex;
    out.environmentId = environmentId;
    out.fromEnvironmentIndex = environmentIndex;
    out.toEnvironmentIndex = environmentIndex;
    out.blend = 0;
    out.heightOffset = heightOffset;
    out.roughness = roughness;
    out.moisture = moisture;
    out.vegetationSuitability = vegetationSuitability;
    out.terrainMask = terrainMask;
    out.broadNoise = broad;
    out.detailNoise = detail;
    return out;
  }

  sampleBlend(station, lateral, fromEnvironment, toEnvironment, blend, out = {}) {
    if (!Number.isFinite(blend)) throw new TypeError('Terrain environment blend must be finite.');
    const t = clamp(blend);
    const fromIndex = typeof fromEnvironment === 'string'
      ? ENVIRONMENT_INDEX.get(fromEnvironment) : fromEnvironment;
    const toIndex = typeof toEnvironment === 'string'
      ? ENVIRONMENT_INDEX.get(toEnvironment) : toEnvironment;
    if (fromIndex === toIndex || t <= 0) {
      const sample = this.sample(station, lateral, fromIndex, out);
      sample.fromEnvironmentIndex = fromIndex;
      sample.toEnvironmentIndex = toIndex;
      sample.blend = t;
      return sample;
    }
    if (t >= 1) {
      const sample = this.sample(station, lateral, toIndex, out);
      sample.fromEnvironmentIndex = fromIndex;
      sample.toEnvironmentIndex = toIndex;
      sample.blend = t;
      return sample;
    }
    const a = this.sample(station, lateral, fromIndex, this.scratchA);
    const b = this.sample(station, lateral, toIndex, this.scratchB);
    out.station = a.station;
    out.lateral = a.lateral;
    out.environmentIndex = t < 0.5 ? fromIndex : toIndex;
    out.environmentId = t < 0.5 ? a.environmentId : b.environmentId;
    out.fromEnvironmentIndex = fromIndex;
    out.toEnvironmentIndex = toIndex;
    out.blend = t;
    out.heightOffset = a.heightOffset + (b.heightOffset - a.heightOffset) * t;
    out.roughness = a.roughness + (b.roughness - a.roughness) * t;
    out.moisture = a.moisture + (b.moisture - a.moisture) * t;
    out.vegetationSuitability = a.vegetationSuitability +
      (b.vegetationSuitability - a.vegetationSuitability) * t;
    out.terrainMask = a.terrainMask + (b.terrainMask - a.terrainMask) * t;
    out.broadNoise = a.broadNoise + (b.broadNoise - a.broadNoise) * t;
    out.detailNoise = a.detailNoise + (b.detailNoise - a.detailNoise) * t;
    return out;
  }
}
