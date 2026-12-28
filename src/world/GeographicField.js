const clamp01 = value => Math.max(0, Math.min(1, value));
const smoothstep = value => { const t=clamp01(value); return t*t*(3-2*t); };

export class GeographicField {
  constructor({ shorelineX = 0, seed = 1, curveAmplitude = 10 } = {}) {
    if (![shorelineX, seed, curveAmplitude].every(Number.isFinite)) {
      throw new TypeError('GeographicField requires finite shoreline, seed and curve values.');
    }
    this.shorelineX = shorelineX;
    this.seed = seed >>> 0;
    this.curveAmplitude = Math.max(0, curveAmplitude);
    this.scratch = {};
  }

  sample(worldX, worldZ, out = {}) {
    if (!Number.isFinite(worldX) || !Number.isFinite(worldZ)) {
      throw new TypeError('GeographicField samples require finite world coordinates.');
    }
    const phase = (worldZ + this.seed % 997) * 0.00032;
    const shoreline = this.shorelineX +
      Math.sin(phase) * this.curveAmplitude +
      Math.sin(phase * 0.43 + 1.7) * this.curveAmplitude * 0.35;
    const inland = worldX - shoreline;
    const raw = [
      Math.max(0, 1 - smoothstep((inland - 12) / 92)),
      smoothstep((inland - 18) / 72) * (1 - smoothstep((inland - 112) / 78)),
      smoothstep((inland - 88) / 82) * (1 - smoothstep((inland - 190) / 86)),
      smoothstep((inland - 158) / 105)
    ];
    const total = raw.reduce((sum, value) => sum + value, 0) || 1;
    out.shorelineX = shoreline;
    out.inlandDistance = inland;
    out.coastWeight = raw[0] / total;
    out.inlandHillWeight = raw[1] / total;
    out.dryFoothillWeight = raw[2] / total;
    out.desertWeight = raw[3] / total;
    return out;
  }

  getDesertWeight(worldX, worldZ) {
    return this.sample(worldX, worldZ, this.scratch).desertWeight;
  }

  getCoastWeight(worldX, worldZ) {
    return this.sample(worldX, worldZ, this.scratch).coastWeight;
  }
}
