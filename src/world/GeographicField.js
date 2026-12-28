import { getGeographicRegion } from './GeographicRegionCatalog.js';

const clamp01 = value => Math.max(0, Math.min(1, value));
const smoothstep = value => { const t=clamp01(value); return t*t*(3-2*t); };

export class GeographicField {
  constructor({
    shorelineX = 0, seed = 1, curveAmplitude = 10,
    recedeStartDistance = 0, recedeEndDistance = 0, coastRecedeMeters = 0,
    regions = []
  } = {}) {
    if (![shorelineX, seed, curveAmplitude, recedeStartDistance, recedeEndDistance, coastRecedeMeters].every(Number.isFinite)) {
      throw new TypeError('GeographicField requires finite shoreline, seed, curve and recession values.');
    }
    if (!Array.isArray(regions) || !regions.length) {
      throw new TypeError('GeographicField requires the active transition region definitions.');
    }
    if (recedeEndDistance > 0 && recedeEndDistance <= recedeStartDistance) {
      throw new RangeError('GeographicField recession end must follow its start.');
    }
    const bands = regions.map(entry => {
      const definition = getGeographicRegion(entry.id);
      const band = definition?.spatialBand;
      if (!band || typeof band.key !== 'string' ||
          ![band.minInland, band.maxInland, band.fadeIn, band.fadeOut].every(Number.isFinite) ||
          band.maxInland <= band.minInland || band.fadeIn < 0 || band.fadeOut < 0) {
        throw new RangeError('Geographic region ' + entry.id + ' has no valid spatial influence band.');
      }
      return band;
    });
    if (new Set(bands.map(band => band.key)).size !== bands.length) {
      throw new RangeError('GeographicField region bands must have unique output keys.');
    }
    this.shorelineX = shorelineX;
    this.seed = seed >>> 0;
    this.curveAmplitude = Math.max(0, curveAmplitude);
    this.recedeStartDistance = recedeStartDistance;
    this.recedeEndDistance = recedeEndDistance;
    this.coastRecedeMeters = Math.max(0, coastRecedeMeters);
    this.spatialBands = Object.freeze(bands);
    this.curveAnchor = this.curveValue(this.recedeStartDistance);
    this.scratch = { regionWeights: {} };
  }

  curveValue(worldZ) {
    const phase = (worldZ + this.seed % 997) * 0.00032;
    return Math.sin(phase) * this.curveAmplitude +
      Math.sin(phase * 0.43 + 1.7) * this.curveAmplitude * 0.35;
  }

  getShorelineX(worldZ) {
    if (!Number.isFinite(worldZ)) throw new TypeError('Shoreline sampling requires a finite world Z coordinate.');
    const naturalCurve = this.curveValue(worldZ) - this.curveAnchor;
    const recession = this.recedeEndDistance > this.recedeStartDistance
      ? smoothstep((worldZ - this.recedeStartDistance) /
          (this.recedeEndDistance - this.recedeStartDistance))
      : 0;
    return this.shorelineX + naturalCurve - this.coastRecedeMeters * recession;
  }

  sample(worldX, worldZ, out = {}) {
    if (!Number.isFinite(worldX) || !Number.isFinite(worldZ)) {
      throw new TypeError('GeographicField samples require finite world coordinates.');
    }
    const shoreline = this.getShorelineX(worldZ);
    const inland = worldX - shoreline;
    const weights = out.regionWeights || (out.regionWeights = {});
    let total = 0;
    for (const band of this.spatialBands) {
      const entering = band.fadeIn > 0
        ? smoothstep((inland - band.minInland) / band.fadeIn)
        : (inland >= band.minInland ? 1 : 0);
      const leaving = band.fadeOut > 0
        ? 1 - smoothstep((inland - band.maxInland) / band.fadeOut)
        : (inland <= band.maxInland ? 1 : 0);
      const weight = Math.max(0, entering * leaving);
      weights[band.key] = weight;
      total += weight;
    }
    if (total <= 1e-9) throw new RangeError('GeographicField spatial bands do not cover inland distance ' + inland + '.');
    for (const band of this.spatialBands) weights[band.key] /= total;
    out.shorelineX = shoreline;
    out.inlandDistance = inland;
    out.coastWeight = weights.coast || 0;
    out.inlandHillWeight = weights.inlandHill || 0;
    out.dryFoothillWeight = weights.dryFoothill || 0;
    out.desertWeight = weights.desert || 0;
    return out;
  }

  getDesertWeight(worldX, worldZ) {
    return this.sample(worldX, worldZ, this.scratch).desertWeight;
  }

  getCoastWeight(worldX, worldZ) {
    return this.sample(worldX, worldZ, this.scratch).coastWeight;
  }
}
