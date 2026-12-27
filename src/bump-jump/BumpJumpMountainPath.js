const CYCLE_LENGTH = 6000;
const SAMPLE_STEP = 10;
const SAMPLE_COUNT = CYCLE_LENGTH / SAMPLE_STEP;
const ASCENT_LENGTH = 1500;
const ASCENT_STEPS = ASCENT_LENGTH / SAMPLE_STEP;
const clamp = (value, min, max) => Math.max(min, Math.min(max, value));
const smoothstep = value => {
  const t = clamp(value, 0, 1);
  return t * t * (3 - 2 * t);
};

function mixSeed(seed, cycleIndex) {
  let value = (seed ^ Math.imul(cycleIndex + 1, 0x9e3779b1)) >>> 0;
  value = Math.imul(value ^ (value >>> 16), 0x85ebca6b);
  value = Math.imul(value ^ (value >>> 13), 0xc2b2ae35);
  return (value ^ (value >>> 16)) >>> 0 || 0x6d2b79f5;
}

function createRandom(seed) {
  let state = seed >>> 0;
  return () => {
    state = (state + 0x6d2b79f5) >>> 0;
    let value = state;
    value = Math.imul(value ^ (value >>> 15), value | 1);
    value ^= value + Math.imul(value ^ (value >>> 7), value | 61);
    return ((value ^ (value >>> 14)) >>> 0) / 4294967296;
  };
}

function createAscentGrade(random) {
  const baseGrade = 0.052 + random() * 0.026;
  const rampSteps = 18;
  const grade = new Float64Array(ASCENT_STEPS + 1);
  const tierRoll = random();
  let peakGrade = null;
  if (tierRoll < 0.015) peakGrade = 0.135 + random() * 0.003;
  else if (tierRoll < 0.08) peakGrade = 0.11 + random() * 0.01;
  else if (tierRoll < 0.30) peakGrade = 0.09 + random() * 0.01;

  const pulseStart = 55 + Math.floor(random() * 36);
  const pulseRamp = 5 + Math.floor(random() * 3);
  const pulseHold = 4 + Math.floor(random() * 5);
  const pulseEnd = pulseStart + pulseRamp * 2 + pulseHold;

  for (let i = 0; i <= ASCENT_STEPS; i++) {
    let value = baseGrade;
    if (i < rampSteps) value *= smoothstep(i / rampSteps);
    else if (i > ASCENT_STEPS - rampSteps) {
      value *= 1 - smoothstep((i - (ASCENT_STEPS - rampSteps)) / rampSteps);
    }
    if (peakGrade !== null && i >= pulseStart && i <= pulseEnd) {
      const rise = smoothstep((i - pulseStart) / pulseRamp);
      const fall = smoothstep((i - (pulseStart + pulseRamp + pulseHold)) / pulseRamp);
      value += (peakGrade - baseGrade) * rise * (1 - fall);
    }
    grade[i] = value;
  }

  for (let i = rampSteps; i < ASCENT_STEPS - rampSteps; i++) {
    const envelope = Math.sin(Math.PI * i / ASCENT_STEPS);
    grade[i] += Math.sin(i * 0.17) * 0.0012 * envelope;
    if (peakGrade !== null) grade[i] = Math.min(peakGrade, grade[i]);
  }
  grade[0] = 0;
  grade[ASCENT_STEPS] = 0;
  return grade;
}

function buildCycle(seed, cycleIndex) {
  const random = createRandom(mixSeed(seed, cycleIndex));
  const approachSteps = 50 + Math.floor(random() * 21);
  const ridgeSteps = 65 + Math.floor(random() * 31);
  const descentStart = approachSteps + ASCENT_STEPS + ridgeSteps;
  const valleyStart = descentStart + ASCENT_STEPS;
  const valleySteps = SAMPLE_COUNT - valleyStart;
  const ascent = createAscentGrade(random);
  const grades = new Float64Array(SAMPLE_COUNT + 1);

  for (let i = 0; i <= ASCENT_STEPS; i++) {
    grades[approachSteps + i] = ascent[i];
    grades[descentStart + i] = -ascent[i];
  }

  const ridgeAmplitude = 0.009 + random() * 0.004;
  for (let i = 0; i <= ridgeSteps; i++) {
    const t = i / ridgeSteps;
    grades[approachSteps + ASCENT_STEPS + i] =
      ridgeAmplitude * Math.sin(2 * Math.PI * t) +
      0.0025 * Math.sin(4 * Math.PI * t);
  }

  const elevation = new Float64Array(SAMPLE_COUNT + 1);
  for (let i = 1; i <= SAMPLE_COUNT; i++) {
    elevation[i] = elevation[i - 1] +
      (grades[i - 1] + grades[i]) * 0.5 * SAMPLE_STEP;
  }

  const residual = elevation[SAMPLE_COUNT];
  if (Math.abs(residual) > 1e-6) {
    for (let i = valleyStart; i <= SAMPLE_COUNT; i++) {
      const t = (i - valleyStart) / Math.max(1, valleySteps);
      elevation[i] -= residual * smoothstep(t);
      grades[i] -= residual / (valleySteps * SAMPLE_STEP) * 6 * t * (1 - t);
    }
  }
  elevation[SAMPLE_COUNT] = 0;
  grades[SAMPLE_COUNT] = 0;
  return { elevation, grade: grades };
}

function sampleHermite(values, grades, localDistance) {
  const position = clamp(localDistance / SAMPLE_STEP, 0, SAMPLE_COUNT);
  const index = Math.min(SAMPLE_COUNT - 1, Math.floor(position));
  const t = position - index;
  const t2 = t * t;
  const t3 = t2 * t;
  const y0 = values[index];
  const y1 = values[index + 1];
  const m0 = grades[index];
  const m1 = grades[index + 1];
  return (2 * t3 - 3 * t2 + 1) * y0 +
    (t3 - 2 * t2 + t) * SAMPLE_STEP * m0 +
    (-2 * t3 + 3 * t2) * y1 +
    (t3 - t2) * SAMPLE_STEP * m1;
}

function sampleHermiteGrade(values, grades, localDistance) {
  const position = clamp(localDistance / SAMPLE_STEP, 0, SAMPLE_COUNT);
  const index = Math.min(SAMPLE_COUNT - 1, Math.floor(position));
  const t = position - index;
  const t2 = t * t;
  const y0 = values[index];
  const y1 = values[index + 1];
  const m0 = grades[index];
  const m1 = grades[index + 1];
  return ((6 * t2 - 6 * t) / SAMPLE_STEP) * y0 +
    (3 * t2 - 4 * t + 1) * m0 +
    ((-6 * t2 + 6 * t) / SAMPLE_STEP) * y1 +
    (3 * t2 - 2 * t) * m1;
}

/** Deterministic, distance-sampled elevation provider for Bump & Jump Forest. */
export class BumpJumpMountainPath {
  constructor(seed = 1) {
    if (!Number.isFinite(seed)) throw new TypeError('Mountain-road seed must be finite.');
    this.seed = (seed >>> 0) || 1;
    this.cache = new Map();
    // A small FIFO cache covers the active road window and look-ahead without
    // mutating Map order on every road-coordinate sample.
    this.maxCachedCycles = 4;
  }

  getCycle(index) {
    const cycleIndex = Math.max(0, Math.trunc(index));
    const cached = this.cache.get(cycleIndex);
    if (cached) return cached;
    const profile = buildCycle(this.seed, cycleIndex);
    this.cache.set(cycleIndex, profile);
    while (this.cache.size > this.maxCachedCycles) {
      this.cache.delete(this.cache.keys().next().value);
    }
    return profile;
  }

  sampleElevation(distance) {
    if (!Number.isFinite(distance) || distance <= 0) return 0;
    const cycleIndex = Math.floor(distance / CYCLE_LENGTH);
    const localDistance = distance - cycleIndex * CYCLE_LENGTH;
    const profile = this.getCycle(cycleIndex);
    return sampleHermite(profile.elevation, profile.grade, localDistance);
  }

  sampleGrade(distance) {
    if (!Number.isFinite(distance) || distance < 0) return 0;
    const cycleIndex = Math.floor(distance / CYCLE_LENGTH);
    const localDistance = distance - cycleIndex * CYCLE_LENGTH;
    const profile = this.getCycle(cycleIndex);
    return sampleHermiteGrade(profile.elevation, profile.grade, localDistance);
  }
}

export const BUMP_JUMP_MOUNTAIN_CYCLE_LENGTH = CYCLE_LENGTH;
