const clamp = (value, min = 0, max = 1) => Math.max(min, Math.min(max, value));
const smoothstep = value => {
  const t = clamp(value);
  return t * t * (3 - 2 * t);
};
const lerp = (a, b, t) => a + (b - a) * t;

export function hashLattice2D(x, y, seed) {
  let value = seed ^ Math.imul(x | 0, 0x9e3779b1) ^ Math.imul(y | 0, 0x85ebca77);
  value = Math.imul(value ^ (value >>> 16), 0x7feb352d);
  value = Math.imul(value ^ (value >>> 15), 0x846ca68b);
  return ((value ^ (value >>> 16)) >>> 0) / 4294967295;
}

export function sampleValueNoise2D(x, y, seed) {
  if (![x, y, seed].every(Number.isFinite)) throw new TypeError('Noise coordinates and seed must be finite.');
  const x0 = Math.floor(x), y0 = Math.floor(y);
  const tx = smoothstep(x - x0), ty = smoothstep(y - y0);
  const a = hashLattice2D(x0, y0, seed);
  const b = hashLattice2D(x0 + 1, y0, seed);
  const c = hashLattice2D(x0, y0 + 1, seed);
  const d = hashLattice2D(x0 + 1, y0 + 1, seed);
  return lerp(lerp(a, b, tx), lerp(c, d, tx), ty);
}

export function sampleFractalNoise2D(x, y, seed, octaves = 4) {
  if (![x, y, seed].every(Number.isFinite) || !Number.isInteger(octaves) || octaves < 1 || octaves > 12) {
    throw new TypeError('Fractal noise requires finite coordinates/seed and 1–12 integer octaves.');
  }
  let amplitude = 0.55, frequency = 1, total = 0, weight = 0;
  for (let i = 0; i < octaves; i++) {
    total += sampleValueNoise2D(x * frequency, y * frequency, (seed + i * 0x1f123bb5) >>> 0) * amplitude;
    weight += amplitude;
    amplitude *= 0.5;
    frequency *= 2.03;
  }
  return weight > 0 ? total / weight : 0.5;
}
