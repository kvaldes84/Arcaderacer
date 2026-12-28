const clamp01 = value => Math.max(0, Math.min(1, value));
const smoothstep = value => { const t=clamp01(value); return t*t*(3-2*t); };

export class GeographicField {
  constructor({
    shorelineX = 0, seed = 1, curveAmplitude = 10,
    recedeStartDistance = 0, recedeEndDistance = 0, coastRecedeMeters = 0
  } = {}) {
    if (![shorelineX, seed, curveAmplitude, recedeStartDistance, recedeEndDistance, coastRecedeMeters].every(Number.isFinite)) {
      throw new TypeError('GeographicField requires finite shoreline, seed, curve and recession values.');
    }
    if (recedeEndDistance > 0 && recedeEndDistance <= recedeStartDistance) {
      throw new RangeError('GeographicField recession end must follow its start.');
    }
    this.shorelineX = shorelineX;
    this.seed = seed >>> 0;
    this.curveAmplitude = Math.max(0, curveAmplitude);
    this.recedeStartDistance = recedeStartDistance;
    this.recedeEndDistance = recedeEndDistance;
    this.coastRecedeMeters = Math.max(0, coastRecedeMeters);
    this.curveAnchor = this.curveValue(this.recedeStartDistance);
    this.scratch = {};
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
    // Region bands span the full inland journey. The previous narrow bands
    // reached desert-core weighting before the route had crossed the foothills.
    const coast = Math.max(0, 1 - smoothstep((inland - 12) / 180));
    const inlandHill = smoothstep((inland - 20) / 120) *
      (1 - smoothstep((inland - 230) / 170));
    const dryFoothill = smoothstep((inland - 160) / 150) *
      (1 - smoothstep((inland - 470) / 170));
    const desert = smoothstep((inland - 350) / 220);
    const total = coast + inlandHill + dryFoothill + desert || 1;
    out.shorelineX = shoreline;
    out.inlandDistance = inland;
    out.coastWeight = coast / total;
    out.inlandHillWeight = inlandHill / total;
    out.dryFoothillWeight = dryFoothill / total;
    out.desertWeight = desert / total;
    return out;
  }

  getDesertWeight(worldX, worldZ) {
    return this.sample(worldX, worldZ, this.scratch).desertWeight;
  }

  getCoastWeight(worldX, worldZ) {
    return this.sample(worldX, worldZ, this.scratch).coastWeight;
  }
}
