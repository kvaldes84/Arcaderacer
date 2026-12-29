import { createRng } from '../rng/mulberry32.js';
import { ROAD_EXPERIENCE_CONTROLLED_PATTERNS, ROAD_EXPERIENCE_PROFILES, sampleRoadExperienceWeights } from './RoadExperienceCatalog.js';
import {
  ROAD_ENVIRONMENT_ORDER,
  ROAD_ENVIRONMENT_PROFILES,
  ROAD_PATTERN_CATALOG,
  ROAD_PATTERN_ENVIRONMENT_BLEND,
  ROAD_PATTERN_ENVIRONMENT_SPAN,
  ROAD_PATTERN_MAX_ELEVATION,
  ROAD_PATTERN_MAX_GRADE,
  ROAD_PATTERN_MAX_HEADING,
  ROAD_PATTERN_STEP
} from './RoadPatternCatalog.js';

const clamp = (value, min, max) => Math.max(min, Math.min(max, value));
const lerp = (a, b, t) => a + (b - a) * t;
const smoothstep = value => {
  const t = clamp(value, 0, 1);
  return t * t * (3 - 2 * t);
};

function profileValue(points, value) {
  const t = clamp(value, 0, 1);
  for (let i = 1; i < points.length; i++) {
    const right = points[i];
    if (t > right[0]) continue;
    const left = points[i - 1];
    const span = Math.max(1e-9, right[0] - left[0]);
    return lerp(left[1], right[1], smoothstep((t - left[0]) / span));
  }
  return points[points.length - 1][1];
}

function profileDisplacementRange(points, length, scale) {
  const samples = Math.max(1, Math.ceil(length / ROAD_PATTERN_STEP));
  const step = length / samples;
  let offset = 0;
  let minimum = 0;
  let maximum = 0;
  for (let i = 0; i < samples; i++) {
    offset += profileValue(points, (i + 0.5) / samples) * scale * step;
    minimum = Math.min(minimum, offset);
    maximum = Math.max(maximum, offset);
  }
  return { minimum, maximum };
}

function environmentIndex(index) {
  return ((Math.trunc(index) % ROAD_ENVIRONMENT_ORDER.length) + ROAD_ENVIRONMENT_ORDER.length) %
    ROAD_ENVIRONMENT_ORDER.length;
}

export class RoadPatternEngine {
  constructor({
    seed = 1,
    environmentIndex: fixedEnvironmentIndex = 0,
    environmentAt = null,
    environmentSpan = ROAD_PATTERN_ENVIRONMENT_SPAN,
    transitionDistance = ROAD_PATTERN_ENVIRONMENT_BLEND,
    experienceProfiles = {},
    experienceProfileAt = null,
    routeIntentAt = null,
    maxRetainedSamples = 8192,
    maxRetainedPatterns = 256
  } = {}) {
    if (!Number.isFinite(seed)) throw new TypeError('Road pattern seed must be finite.');
    if (environmentAt !== null && typeof environmentAt !== 'function') {
      throw new TypeError('environmentAt must be a function when supplied.');
    }
    if (experienceProfileAt !== null && typeof experienceProfileAt !== 'function') {
      throw new TypeError('experienceProfileAt must be a function when supplied.');
    }
    if (routeIntentAt !== null && typeof routeIntentAt !== 'function') {
      throw new TypeError('routeIntentAt must be a function when supplied.');
    }
    this.seed = seed >>> 0;
    this.random = createRng(this.seed);
    this.fixedEnvironmentIndex = environmentIndex(fixedEnvironmentIndex);
    this.environmentAt = environmentAt;
    this.routeIntentAt = routeIntentAt;
    this.environmentSpan = Math.max(1, environmentSpan);
    this.transitionDistance = Math.max(0, transitionDistance);
    if (!experienceProfiles || typeof experienceProfiles !== 'object' || Array.isArray(experienceProfiles)) {
      throw new TypeError('experienceProfiles must be an environment-to-profile map.');
    }
    this.experienceProfiles = { ...experienceProfiles };
    this.experienceProfileAt = experienceProfileAt;
    if (!Number.isInteger(maxRetainedSamples) || maxRetainedSamples < 256) {
      throw new RangeError('maxRetainedSamples must be an integer of at least 256.');
    }
    if (!Number.isInteger(maxRetainedPatterns) || maxRetainedPatterns < 8) {
      throw new RangeError('maxRetainedPatterns must be an integer of at least 8.');
    }
    this.capacity = maxRetainedSamples;
    this.maxRetainedPatterns = maxRetainedPatterns;
    this.baseIndex = 0;
    this.count = 1;
    this.x = new Float64Array(this.capacity);
    this.z = new Float64Array(this.capacity);
    this.y = new Float64Array(this.capacity);
    this.heading = new Float64Array(this.capacity);
    this.routeHeading = new Float64Array(this.capacity);
    this.grade = new Float64Array(this.capacity);
    this.curvature = new Float64Array(this.capacity);
    this.sequence = [];
    this.history = [];
    this.currentPattern = null;
    this.x[0] = 0;
    this.z[0] = 0;
    this.y[0] = 0;
    this.heading[0] = 0;
    this.routeHeading[0] = 0;
    this.grade[0] = 0;
    this.curvature[0] = 0;
  }

  getEnvironmentAt(distance) {
    if (!this.environmentAt) return this.fixedEnvironmentIndex;
    return environmentIndex(this.environmentAt(Math.max(0, distance)));
  }

  getExperienceMultipliers(index, localDistance, cycleIndex = 0, wrap = false, segmentIndex = null) {
    const environment = ROAD_ENVIRONMENT_ORDER[environmentIndex(index)];
    const profileId = this.experienceProfileAt
      ? this.experienceProfileAt(environmentIndex(index), segmentIndex)
      : this.experienceProfiles[environment];
    const profile = profileId ? ROAD_EXPERIENCE_PROFILES[profileId] : null;
    if (!profile) return Object.fromEntries(ROAD_EXPERIENCE_CONTROLLED_PATTERNS.map(id => [id, 0]));
    return sampleRoadExperienceWeights(profile, localDistance, cycleIndex, wrap);
  }

  getWeightsAt(distance) {
    let baseWeights;
    let experienceMultipliers = null;

    if (!this.environmentAt) {
      const index = this.fixedEnvironmentIndex;
      baseWeights = ROAD_ENVIRONMENT_PROFILES[ROAD_ENVIRONMENT_ORDER[index]];
      const profileId = this.experienceProfiles[ROAD_ENVIRONMENT_ORDER[index]];
      const profile = profileId ? ROAD_EXPERIENCE_PROFILES[profileId] : null;
      if (profile) {
        const cycleIndex = Math.floor(Math.max(0, distance) / profile.cycleDistance);
        const localDistance = Math.max(0, distance) - cycleIndex * profile.cycleDistance;
        experienceMultipliers = sampleRoadExperienceWeights(profile, localDistance, cycleIndex, true);
      } else {
        experienceMultipliers = this.getExperienceMultipliers(index, Math.max(0, distance), 0, false);
      }
    } else if (this.transitionDistance <= 0) {
      const index = this.getEnvironmentAt(distance);
      baseWeights = ROAD_ENVIRONMENT_PROFILES[ROAD_ENVIRONMENT_ORDER[index]];
      const localDistance = Math.max(0, distance) -
        Math.floor(Math.max(0, distance) / this.environmentSpan) * this.environmentSpan;
      experienceMultipliers = this.getExperienceMultipliers(index, localDistance, 0, false,
        Math.floor(Math.max(0, distance) / this.environmentSpan));
    } else {
      const boundaryIndex = Math.round(distance / this.environmentSpan);
      const delta = distance - boundaryIndex * this.environmentSpan;
      if (boundaryIndex > 0 && Math.abs(delta) <= this.transitionDistance) {
        const previousIndex = environmentIndex(boundaryIndex - 1);
        const nextIndex = environmentIndex(boundaryIndex);
        const previous = ROAD_ENVIRONMENT_PROFILES[ROAD_ENVIRONMENT_ORDER[previousIndex]];
        const next = ROAD_ENVIRONMENT_PROFILES[ROAD_ENVIRONMENT_ORDER[nextIndex]];
        const blend = smoothstep((delta + this.transitionDistance) / (2 * this.transitionDistance));
        baseWeights = {};
        for (const id of Object.keys(ROAD_PATTERN_CATALOG)) {
          baseWeights[id] = lerp(previous[id] || 0, next[id] || 0, blend);
        }
        const previousMultipliers = this.getExperienceMultipliers(
          previousIndex, distance - (boundaryIndex - 1) * this.environmentSpan, 0, false,
          boundaryIndex - 1
        );
        const nextMultipliers = this.getExperienceMultipliers(
          nextIndex, distance - boundaryIndex * this.environmentSpan, 0, false,
          boundaryIndex
        );
        experienceMultipliers = {};
        for (const id of Object.keys(ROAD_PATTERN_CATALOG)) {
          experienceMultipliers[id] = lerp(
            previousMultipliers?.[id] ?? 1,
            nextMultipliers?.[id] ?? 1,
            blend
          );
        }
      } else {
        const index = this.getEnvironmentAt(distance);
        baseWeights = ROAD_ENVIRONMENT_PROFILES[ROAD_ENVIRONMENT_ORDER[index]];
        const localDistance = Math.max(0, distance) -
          Math.floor(Math.max(0, distance) / this.environmentSpan) * this.environmentSpan;
        experienceMultipliers = this.getExperienceMultipliers(index, localDistance, 0, false,
          Math.floor(Math.max(0, distance) / this.environmentSpan));
      }
    }

    if (!experienceMultipliers) return baseWeights;
    const result = {};
    for (const id of Object.keys(ROAD_PATTERN_CATALOG)) {
      result[id] = (baseWeights[id] || 0) * (experienceMultipliers[id] ?? 1);
    }
    return result;
  }

  getSample(arrayName, sampleIndex) {
    if (!Number.isInteger(sampleIndex) || sampleIndex < this.baseIndex || sampleIndex >= this.count) {
      throw new RangeError('Requested road sample is outside the retained generator window.');
    }
    return this[arrayName][sampleIndex % this.capacity];
  }

  getRetainedRange() {
    return { startStation: this.baseIndex * ROAD_PATTERN_STEP, endStation: (this.count - 1) * ROAD_PATTERN_STEP,
      sampleCount: this.count - this.baseIndex, capacity: this.capacity,
      patternCount: this.sequence.length, patternCapacity: this.maxRetainedPatterns };
  }

  chooseDirection(definition, distance) {
    if (!definition.directional) return 0;
    const headingBias = clamp(
      this.getSample('heading', this.count - 1) / ROAD_PATTERN_MAX_HEADING, -1, 1
    );
    const positiveChance = clamp(0.5 - headingBias * 0.32, 0.16, 0.84);
    return this.random() < positiveChance ? 1 : -1;
  }

  chooseNextPattern(startIndex) {
    const startDistance = startIndex * ROAD_PATTERN_STEP;
    const weights = this.getWeightsAt(startDistance + 200);
    const recent = this.history.slice(-2);
    const candidates = [];

    for (const definition of Object.values(ROAD_PATTERN_CATALOG)) {
      let weight = weights[definition.id] || 0;
      if (weight <= 0) continue;
      if (recent.some(entry => entry.id === definition.id)) continue;
      if (recent.length === 2 && recent[0].family === definition.family &&
          recent[1].family === definition.family) continue;

      const [minimum, maximum] = definition.length;
      const minimumSteps = Math.ceil(minimum / ROAD_PATTERN_STEP);
      const maximumSteps = Math.floor(maximum / ROAD_PATTERN_STEP);
      const steps = minimumSteps + Math.floor(this.random() * (maximumSteps - minimumSteps + 1));
      const length = steps * ROAD_PATTERN_STEP;
      const direction = this.chooseDirection(definition, startDistance);
      const headingRange = profileDisplacementRange(
        definition.curve, length, definition.maxCurvature * direction
      );
      if (definition.maxGrade > ROAD_PATTERN_MAX_GRADE) continue;
      if (definition.maxGrade >= 0.09 && definition.maxCurvature > 0.00004) continue;
      if (definition.maxGrade >= 0.13 &&
          (definition.maxCurvature > 0.00002 || length > 128)) continue;
      const elevationRange = profileDisplacementRange(
        definition.grade, length, definition.maxGrade
      );
      const currentHeading = this.getSample('heading', this.count - 1);
      const currentElevation = this.getSample('y', this.count - 1);

      if (currentHeading + headingRange.maximum > ROAD_PATTERN_MAX_HEADING ||
          currentHeading + headingRange.minimum < -ROAD_PATTERN_MAX_HEADING) weight = 0;
      if (currentElevation + elevationRange.maximum > ROAD_PATTERN_MAX_ELEVATION ||
          currentElevation + elevationRange.minimum < -ROAD_PATTERN_MAX_ELEVATION) weight = 0;
      if (definition.directional && direction * currentHeading > 0.07) {
        weight *= 0.58;
      }
      candidates.push({ definition, weight, steps, direction });
    }

    const total = candidates.reduce((sum, candidate) => sum + candidate.weight, 0);
    if (total <= 0) {
      return this.makePattern(ROAD_PATTERN_CATALOG.straight, startIndex, 100, 0,
        this.getEnvironmentAt(startDistance));
    }
    let pick = this.random() * total;
    let selected = candidates[candidates.length - 1];
    for (const candidate of candidates) {
      pick -= candidate.weight;
      if (pick < 0) {
        selected = candidate;
        break;
      }
    }
    return this.makePattern(selected.definition, startIndex, selected.steps,
      selected.direction, this.getEnvironmentAt(startDistance));
  }

  makePattern(definition, startIndex, steps, direction, environment) {
    const pattern = {
      id: definition.id,
      family: definition.family,
      definition,
      startIndex,
      endIndex: startIndex + steps,
      length: steps * ROAD_PATTERN_STEP,
      direction,
      environment,
      gradeScale: definition.gradeRange
        ? lerp(definition.gradeRange[0], definition.gradeRange[1], this.random())
        : definition.maxGrade
    };
    this.sequence.push({
      id: pattern.id,
      family: pattern.family,
      start: startIndex * ROAD_PATTERN_STEP,
      length: pattern.length,
      direction,
      environment,
      gradeScale: pattern.gradeScale
    });
    if (this.sequence.length > this.maxRetainedPatterns) this.sequence.shift();
    this.history.push({ id: pattern.id, family: pattern.family });
    if (this.history.length > 3) this.history.shift();
    return pattern;
  }

  ensureGenerated(targetIndex) {
    if (targetIndex < this.baseIndex) {
      throw new RangeError('Requested road sample has already left the retained generator window.');
    }
    if (targetIndex < this.count) return;
    while (this.count <= targetIndex) {
      if (this.count - this.baseIndex >= this.capacity) this.baseIndex = this.count - this.capacity + 1;
      const previousIndex = this.count - 1;
      if (!this.currentPattern || previousIndex >= this.currentPattern.endIndex) {
        if (this.sequence.length === 0) {
          const steps = 88 + Math.floor(this.random() * 13);
          this.currentPattern = this.makePattern(ROAD_PATTERN_CATALOG.straight,
            previousIndex, steps, 0, this.getEnvironmentAt(previousIndex * ROAD_PATTERN_STEP));
        } else {
          this.currentPattern = this.chooseNextPattern(previousIndex);
        }
      }

      const pattern = this.currentPattern;
      const sampleIndex = this.count;
      const steps = pattern.endIndex - pattern.startIndex;
      const t = (sampleIndex - pattern.startIndex - 0.5) / steps;
      const definition = pattern.definition;
      const requestedCurvature = profileValue(definition.curve, t) *
        definition.maxCurvature * pattern.direction;
      const previousHeading = this.getSample('heading', previousIndex);
      const nextHeading = clamp(previousHeading + requestedCurvature * ROAD_PATTERN_STEP,
        -ROAD_PATTERN_MAX_HEADING, ROAD_PATTERN_MAX_HEADING);
      const station = sampleIndex * ROAD_PATTERN_STEP;
      const previousRouteHeading = this.getSample('routeHeading', previousIndex);
      const nextRouteIntent = this.routeIntentAt?.(station);
      const nextRouteHeading = Number.isFinite(nextRouteIntent?.targetHeading)
        ? nextRouteIntent.targetHeading : 0;
      const previousGlobalHeading = previousHeading + previousRouteHeading;
      const nextGlobalHeading = nextHeading + nextRouteHeading;
      const grade = profileValue(definition.grade, t) * pattern.gradeScale;

      const slot = sampleIndex % this.capacity;
      const averageGlobalHeading = (previousGlobalHeading + nextGlobalHeading) * 0.5;
      // Route station is true 3D centerline distance. Grade is dy per
      // horizontal metre, so normalize the horizontal/vertical step before
      // integrating to keep every generated interval equal to ROAD_PATTERN_STEP.
      const horizontalStep = ROAD_PATTERN_STEP / Math.hypot(1, grade);
      const verticalStep = grade * horizontalStep;
      this.x[slot] = this.getSample('x', previousIndex) +
        Math.sin(averageGlobalHeading) * horizontalStep;
      this.z[slot] = this.getSample('z', previousIndex) +
        Math.cos(averageGlobalHeading) * horizontalStep;
      this.y[slot] = this.getSample('y', previousIndex) + verticalStep;
      this.heading[slot] = nextHeading;
      this.routeHeading[slot] = nextRouteHeading;
      this.grade[slot] = grade;
      this.curvature[slot] = (nextGlobalHeading - previousGlobalHeading) / ROAD_PATTERN_STEP;
      this.count++;
    }
  }

  sampleArray(arrayName, distance) {
    if (!Number.isFinite(distance) || distance <= 0) return 0;
    const position = distance / ROAD_PATTERN_STEP;
    const index = Math.floor(position);
    this.ensureGenerated(index + 1);
    if (index < this.baseIndex) {
      throw new RangeError('Requested road sample has already left the retained generator window.');
    }
    return lerp(this.getSample(arrayName, index), this.getSample(arrayName, index + 1), position - index);
  }

  samplePosition(distance, out = {}) {
    const station = Math.max(0, Number.isFinite(distance) ? distance : 0);
    out.x = this.sampleX(station);
    out.y = this.sampleY(station);
    out.z = this.sampleZ(station);
    return out;
  }

  sampleX(distance) { return this.sampleArray('x', distance); }
  sampleZ(distance) { return this.sampleArray('z', distance); }
  sampleY(distance) { return this.sampleArray('y', distance); }
  sampleHeading(distance) {
    return this.sampleArray('heading', distance) + this.sampleArray('routeHeading', distance);
  }
  sampleGrade(distance) { return this.sampleArray('grade', distance); }
  sampleCurvature(distance) { return this.sampleArray('curvature', distance); }
  getPatternAt(distance, out = {}) {
    if (!Number.isFinite(distance) || distance < 0) throw new TypeError('Pattern lookup requires a non-negative finite station.');
    for (let i = this.sequence.length - 1; i >= 0; i--) {
      const entry = this.sequence[i];
      if (distance >= entry.start && distance < entry.start + entry.length) {
        Object.assign(out, entry, { progress: (distance - entry.start) / entry.length });
        return out;
      }
    }
    return null;
  }

  getSequence() { return this.sequence.map(entry => ({ ...entry })); }
  getGeneratedDistance() { return Math.max(0, (this.count - 1) * ROAD_PATTERN_STEP); }
}
