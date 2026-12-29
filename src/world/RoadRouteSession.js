import { RoadPatternEngine } from '../road/RoadPatternEngine.js';
import { ROAD_ENVIRONMENT_ORDER, ROAD_PATTERN_ENVIRONMENT_BLEND, ROAD_PATTERN_ENVIRONMENT_SPAN, ROAD_PATTERN_STEP } from '../road/RoadPatternCatalog.js';
import { ROAD_ENVIRONMENT_EXPERIENCES } from '../road/RoadExperienceCatalog.js';
import { buildRoadFrameTable } from './RoadFrameTable.js';
import { RoadRelativeFieldSampler } from './RoadRelativeFieldSampler.js';
import { getGeographicTransitionProfile } from './GeographicTransitionCatalog.js';
import { getGeographicRegion } from './GeographicRegionCatalog.js';
import { RoadCrossSectionProfile, createFlatRoadCrossSectionProfile } from './RoadCrossSectionProfile.js';

const ENVIRONMENT_INDEX = new Map(ROAD_ENVIRONMENT_ORDER.map((id, index) => [id, index]));
const DEFAULT_FRAME_SAMPLE_STEP = 4;
const DEFAULT_TANGENT_STEP = 2;
const DEFAULT_FRAME_OVERLAP = 64;
const clamp = (value, min = 0, max = 1) => Math.max(min, Math.min(max, value));
const smoothstep = value => { const t = clamp(value); return t * t * (3 - 2 * t); };
const WIND_EXPOSURE_WEIGHT = Object.freeze({ sheltered: 0.28, variable: 0.56, exposed: 0.82, 'highly-exposed': 1 });

function validateSchedule(schedule, repeat) {
  if (!Array.isArray(schedule) || schedule.length === 0) {
    throw new TypeError('Road route session requires a non-empty environmentSchedule.');
  }
  let expectedStart = 0;
  for (const entry of schedule) {
    if (!entry || !Number.isFinite(entry.startStation) || entry.startStation !== expectedStart ||
        !(Number.isFinite(entry.endStation) || entry.endStation === Infinity) ||
        entry.endStation <= entry.startStation || !ENVIRONMENT_INDEX.has(entry.environmentId)) {
      throw new RangeError('Road route environment schedule must be contiguous, ordered and use known environment IDs.');
    }
    if (entry.experienceProfileId != null && typeof entry.experienceProfileId !== 'string') {
      throw new TypeError('Road route experienceProfileId must be a string or null.');
    }
    expectedStart = entry.endStation;
  }
  if (schedule.length > 1) {
    const span = schedule[0].endStation - schedule[0].startStation;
    if (!Number.isFinite(span) || schedule.some(entry =>
      Math.abs((entry.endStation - entry.startStation) - span) > 1e-6)) {
      throw new RangeError('Multi-environment route schedules must use equal-length environment spans.');
    }
  }
  if (repeat && (!Number.isFinite(expectedStart) || expectedStart <= 0)) {
    throw new RangeError('A repeating environment schedule must have a finite positive cycle length.');
  }
  return expectedStart;
}

function vectorAngle(a, b, prefix) {
  const ax = a[prefix + 'X'], ay = a[prefix + 'Y'], az = a[prefix + 'Z'];
  const bx = b[prefix + 'X'], by = b[prefix + 'Y'], bz = b[prefix + 'Z'];
  const dot = Math.max(-1, Math.min(1, ax * bx + ay * by + az * bz));
  return Math.acos(dot);
}

function assertFrameOverlap(previousTable, nextTable, scratchA = {}, scratchB = {}) {
  const start = Math.max(previousTable.startStation, nextTable.startStation);
  const end = Math.min(previousTable.endStation, nextTable.endStation);
  if (end - start < 8) throw new RangeError('Rolling road frame windows require a meaningful overlap.');
  for (let i = 0; i <= 4; i++) {
    const station = start + (end - start) * i / 4;
    const a = previousTable.sample(station, scratchA);
    const b = nextTable.sample(station, scratchB);
    const positionError = Math.hypot(a.x - b.x, a.y - b.y, a.z - b.z);
    const tangentError = vectorAngle(a, b, 'tangent');
    const lateralError = vectorAngle(a, b, 'lateral');
    const upError = vectorAngle(a, b, 'up');
    const bankError = Math.atan2(Math.sin(a.bankRadians - b.bankRadians),
      Math.cos(a.bankRadians - b.bankRadians));
    const finiteFrame = [a.x, a.y, a.z, b.x, b.y, b.z, a.bankRadians, b.bankRadians,
      tangentError, lateralError, upError, bankError].every(Number.isFinite);
    if (!finiteFrame || positionError > 0.01 || tangentError > 0.001 ||
        lateralError > 0.001 || upError > 0.001 || Math.abs(bankError) > 0.001) {
      throw new RangeError('Rolling road frame window failed its centerline/frame overlap continuity check.');
    }
  }
}

function normalizeConfig(config) {
  if (!config || typeof config !== 'object' || Array.isArray(config)) {
    throw new TypeError('RoadRouteSession requires a configuration object.');
  }
  if (config.mode !== 'CUP' && config.mode !== 'ENDLESS') {
    throw new RangeError('Road route session mode must be CUP or ENDLESS.');
  }
  if (!Number.isFinite(config.seed)) throw new TypeError('Road route session seed must be finite.');
  const repeatEnvironmentSchedule = config.repeatEnvironmentSchedule === true;
  const cycleLength = validateSchedule(config.environmentSchedule, repeatEnvironmentSchedule);
  if (repeatEnvironmentSchedule) {
    const expectedJourney = ['city', 'coast', 'desert', 'forest', 'snow', 'forest'];
    const isJourneyRotation = config.environmentSchedule.length === expectedJourney.length &&
      expectedJourney.some((_, offset) => config.environmentSchedule.every((entry, index) =>
        entry.environmentId === expectedJourney[(index + offset) % expectedJourney.length]));
    if (!isJourneyRotation) {
      throw new RangeError('Repeating Endless schedules must be a cyclic rotation of City -> Coast -> Desert -> Forest uphill -> Snow -> Forest downhill.');
    }
  }
  if (config.mode === 'CUP' && repeatEnvironmentSchedule) {
    throw new RangeError('Cup route environment schedules cannot repeat.');
  }
  const positive = (value, fallback, name) => {
    const result = value ?? fallback;
    if (!Number.isFinite(result) || result <= 0) throw new RangeError(name + ' must be positive and finite.');
    return result;
  };
  const sampleStepMeters = positive(config.sampleStepMeters, DEFAULT_FRAME_SAMPLE_STEP, 'sampleStepMeters');
  const tangentStepMeters = positive(config.tangentStepMeters, DEFAULT_TANGENT_STEP, 'tangentStepMeters');
  const frameOverlapMeters = positive(config.frameOverlapMeters, DEFAULT_FRAME_OVERLAP, 'frameOverlapMeters');
  const chunkLengthMeters = positive(config.chunkLengthMeters, 120, 'chunkLengthMeters');
  const activeBehindMeters = positive(config.activeBehindMeters, 600, 'activeBehindMeters');
  const activeAheadMeters = positive(config.activeAheadMeters, 1800, 'activeAheadMeters');
  const maxRetainedSamples = config.maxRetainedSamples ?? 8192;
  const maxRetainedPatterns = config.maxRetainedPatterns ?? 256;
  if (!Number.isInteger(maxRetainedSamples) || maxRetainedSamples < 256 ||
      maxRetainedSamples * ROAD_PATTERN_STEP < activeBehindMeters + activeAheadMeters + frameOverlapMeters * 2 + tangentStepMeters * 2) {
    throw new RangeError('maxRetainedSamples must provide a bounded window larger than the active route and frame overlap.');
  }
  if (!Number.isInteger(maxRetainedPatterns) || maxRetainedPatterns < 8) {
    throw new RangeError('maxRetainedPatterns must be an integer of at least 8.');
  }
  const transitionDistance = config.transitionDistance ?? ROAD_PATTERN_ENVIRONMENT_BLEND;
  if (!Number.isFinite(transitionDistance) || transitionDistance < 0) {
    throw new RangeError('transitionDistance must be finite and non-negative.');
  }
  if (config.environmentSchedule.length > 1) {
    const minimumSpan = Math.min(...config.environmentSchedule.map(entry =>
      entry.endStation - entry.startStation));
    if (transitionDistance > minimumSpan / 2) {
      throw new RangeError('Environment transition distance cannot exceed half an environment span.');
    }
  }
  const crossSectionProfile = config.crossSectionProfile || createFlatRoadCrossSectionProfile();
  if (!(crossSectionProfile instanceof RoadCrossSectionProfile)) {
    throw new TypeError('crossSectionProfile must be a RoadCrossSectionProfile.');
  }
  const schedule = config.environmentSchedule.map(entry => Object.freeze({ ...entry }));
  return Object.freeze({
    mode: config.mode,
    seed: config.seed >>> 0,
    environmentSchedule: Object.freeze(schedule),
    repeatEnvironmentSchedule,
    cycleLength,
    sampleStepMeters,
    tangentStepMeters,
    frameOverlapMeters,
    chunkLengthMeters,
    activeBehindMeters,
    activeAheadMeters,
    maxRetainedSamples,
    maxRetainedPatterns,
    transitionDistance,
    terrainFieldOptions: Object.freeze({ ...(config.terrainFieldOptions || {}) }),
    crossSectionProfile
  });
}

export class RoadRouteSession {
  constructor(config) {
    this.config = normalizeConfig(config);
    this.seed = this.config.seed;
    this.disposed = false;
    this.frameTable = null;
    this.terrainFieldSampler = new RoadRelativeFieldSampler({
      seed: this.config.seed,
      ...this.config.terrainFieldOptions
    });
    this.frameScratch = {};
    this.environmentBlendScratch = {};
    this.geographicRegionScratch = { environmentAffinity: {}, regionWeights: [] };
    this.cachedTerrainRegionStation = Number.NaN;
    this.positionScratch = { x: 0, y: 0, z: 0, bankRadians: 0 };
    const firstEnvironment = this.config.environmentSchedule[0].environmentId;
    const fixedEnvironmentIndex = ENVIRONMENT_INDEX.get(firstEnvironment);
    const environmentAt = this.config.environmentSchedule.length > 1
      ? station => {
          const local = ((Math.max(0, station) % this.config.cycleLength) + this.config.cycleLength) % this.config.cycleLength;
          const entry = this.config.environmentSchedule.find(item => local >= item.startStation && local < item.endStation) ||
            this.config.environmentSchedule[this.config.environmentSchedule.length - 1];
          return ENVIRONMENT_INDEX.get(entry.environmentId);
        }
      : null;
    const environmentSpan = this.config.environmentSchedule[0].endStation -
      this.config.environmentSchedule[0].startStation;
    this.fixedEnvironmentIndex = fixedEnvironmentIndex;
    this.environmentAt = environmentAt;
    this.experienceProfiles = this.config.environmentSchedule.reduce((profiles, entry) => {
      profiles[entry.environmentId] = entry.experienceProfileId ?? ROAD_ENVIRONMENT_EXPERIENCES[entry.environmentId];
      return profiles;
    }, { ...ROAD_ENVIRONMENT_EXPERIENCES });
    this.engine = new RoadPatternEngine({
      seed: this.config.seed,
      environmentIndex: fixedEnvironmentIndex,
      environmentAt,
      environmentSpan: Number.isFinite(environmentSpan) ? environmentSpan : ROAD_PATTERN_ENVIRONMENT_SPAN,
      transitionDistance: this.config.transitionDistance,
      experienceProfiles: this.experienceProfiles,
      experienceProfileAt: (environmentIndex, segmentIndex) => this.getExperienceProfileAtSegment(environmentIndex, segmentIndex),
      routeIntentAt: this.config.environmentSchedule.length > 1
        ? station => this.getRoadRouteIntentAt(station) : null,
      maxRetainedSamples: this.config.maxRetainedSamples,
      maxRetainedPatterns: this.config.maxRetainedPatterns
    });
  }


  getExperienceProfileAtSegment(environmentIndex, segmentIndex) {
    const schedule = this.config.environmentSchedule;
    if (!Number.isInteger(segmentIndex)) {
      return this.experienceProfiles[ROAD_ENVIRONMENT_ORDER[environmentIndex]];
    }
    const index = this.config.repeatEnvironmentSchedule
      ? ((segmentIndex % schedule.length) + schedule.length) % schedule.length
      : Math.max(0, Math.min(schedule.length - 1, segmentIndex));
    const entry = schedule[index];
    if (!entry || ENVIRONMENT_INDEX.get(entry.environmentId) !== environmentIndex) {
      return this.experienceProfiles[ROAD_ENVIRONMENT_ORDER[environmentIndex]];
    }
    return entry.experienceProfileId ?? ROAD_ENVIRONMENT_EXPERIENCES[entry.environmentId];
  }

  assertActive() {
    if (this.disposed) throw new Error('RoadRouteSession has been disposed.');
  }

  getEnvironmentIdAt(station) {
    this.assertActive();
    if (!Number.isFinite(station)) throw new TypeError('Environment lookup requires a finite station.');
    const normalizedStation = Math.max(0, station);
    const local = this.config.repeatEnvironmentSchedule
      ? normalizedStation % this.config.cycleLength : normalizedStation;
    const entry = this.config.environmentSchedule.find(item => local >= item.startStation && local < item.endStation) ||
      this.config.environmentSchedule[this.config.environmentSchedule.length - 1];
    return entry.environmentId;
  }

  getEnvironmentAt(station) {
    return ENVIRONMENT_INDEX.get(this.getEnvironmentIdAt(station));
  }

  getRouteHeadingTargetForProfile(profile) {
    if (!profile?.routeIntent?.roadDeparture) return null;
    const initialEnvironment = this.config.environmentSchedule[0].environmentId;
    if (profile.id === 'city-to-coast') {
      return initialEnvironment === 'coast' ? 0 : Math.PI / 2;
    }
    if (profile.id === 'coast-to-forest') {
      return initialEnvironment === 'coast' ? Math.PI / 2 : Math.PI;
    }
    return profile.routeIntent.roadDeparture.peakHeadingRadians;
  }

  getLastRouteHeadingTarget(boundaryIndex) {
    const schedule = this.config.environmentSchedule;
    const repeat = this.config.repeatEnvironmentSchedule;
    const minimumBoundary = repeat
      ? Math.max(1, boundaryIndex - schedule.length)
      : 1;
    for (let index = boundaryIndex; index >= minimumBoundary; index--) {
      const fromEntry = schedule[(index - 1) % schedule.length];
      const toEntry = schedule[index % schedule.length];
      const profile = getGeographicTransitionProfile(fromEntry.environmentId, toEntry.environmentId);
      const target = this.getRouteHeadingTargetForProfile(profile);
      if (target !== null) return { targetHeading: target, transitionId: profile.id };
    }
    return null;
  }

  getRoadRouteIntentAt(station, out = {}) {
    this.assertActive();
    const blend = this.getEnvironmentBlendAt(station, {});
    const schedule = this.config.environmentSchedule;
    const span = schedule[0].endStation - schedule[0].startStation;
    const inTransition = Number.isFinite(blend.boundaryStation) && blend.transitionId;
    if (inTransition) {
      const profile = getGeographicTransitionProfile(
        ROAD_ENVIRONMENT_ORDER[blend.fromEnvironmentIndex],
        ROAD_ENVIRONMENT_ORDER[blend.toEnvironmentIndex]
      );
      const targetHeading = this.getRouteHeadingTargetForProfile(profile);
      if (targetHeading !== null) {
        const boundaryIndex = Math.max(1, Math.round(blend.boundaryStation / span));
        const previous = this.getLastRouteHeadingTarget(boundaryIndex - 1);
        const previousHeading = previous?.targetHeading ?? 0;
        const progress = clamp(blend.progress ?? blend.blend);
        const peakProgress = profile.routeIntent.roadDeparture.peakProgress;
        const t = clamp(progress / Math.max(1e-6, peakProgress));
        const weight = progress <= peakProgress ? t * t * (3 - 2 * t) : 1;
        out.targetHeading = previousHeading + (targetHeading - previousHeading) * weight;
        out.transitionId = profile.id;
        out.progress = progress;
        return out;
      }
      const boundaryIndex = Math.max(1, Math.round(blend.boundaryStation / span));
      const previous = this.getLastRouteHeadingTarget(boundaryIndex - 1);
      if (previous) {
        out.targetHeading = previous.targetHeading;
        out.transitionId = previous.transitionId;
        out.progress = 1;
        return out;
      }
      return null;
    }

    const lastBoundaryIndex = this.config.repeatEnvironmentSchedule
      ? Math.floor(Math.max(0, station) / span)
      : schedule.reduce((latest, entry, index) =>
        index > 0 && entry.startStation <= station ? index : latest, 0);
    const previous = this.getLastRouteHeadingTarget(lastBoundaryIndex);
    if (!previous) return null;
    out.targetHeading = previous.targetHeading;
    out.transitionId = previous.transitionId;
    out.progress = 1;
    return out;
  }

  getEnvironmentBlendAt(station, out = {}) {
    this.assertActive();
    if (!Number.isFinite(station)) throw new TypeError('Environment blend lookup requires a finite station.');
    const normalizedStation = Math.max(0, station);
    out.transitionId = null;
    out.transitionLength = 0;
    out.progress = 0;
    out.boundaryStation = null;
    const schedule = this.config.environmentSchedule;
    const transitionDistance = this.config.transitionDistance;
    if (schedule.length === 1) {
      const index = ENVIRONMENT_INDEX.get(schedule[0].environmentId);
      out.fromEnvironmentIndex = index;
      out.toEnvironmentIndex = index;
      out.blend = 0;
      return out;
    }

    if (this.config.repeatEnvironmentSchedule) {
      const span = schedule[0].endStation - schedule[0].startStation;
      const boundaryIndex = Math.round(normalizedStation / span);
      const boundary = boundaryIndex * span;
      const delta = normalizedStation - boundary;
      if (boundaryIndex > 0) {
        const fromEntry = schedule[(boundaryIndex - 1) % schedule.length];
        const toEntry = schedule[boundaryIndex % schedule.length];
        const profile = getGeographicTransitionProfile(fromEntry.environmentId, toEntry.environmentId);
        const halfLength = Math.min((profile?.lengthMeters ?? transitionDistance * 2) / 2, transitionDistance);
        if (halfLength > 0 && Math.abs(delta) <= halfLength + 1e-6) {
          const t = clamp((delta + halfLength) / (2 * halfLength));
          out.fromEnvironmentIndex = ENVIRONMENT_INDEX.get(fromEntry.environmentId);
          out.toEnvironmentIndex = ENVIRONMENT_INDEX.get(toEntry.environmentId);
          out.blend = t * t * (3 - 2 * t);
          out.transitionId = profile?.id ?? null;
          out.transitionLength = halfLength * 2;
          out.progress = t;
          out.boundaryStation = boundary;
          return out;
        }
      }
      const index = Math.floor(normalizedStation / span) % schedule.length;
      const environmentIndex = ENVIRONMENT_INDEX.get(schedule[index].environmentId);
      out.fromEnvironmentIndex = environmentIndex;
      out.toEnvironmentIndex = environmentIndex;
      out.blend = 0;
      return out;
    }

    for (let index = 1; index < schedule.length; index++) {
      const boundary = schedule[index].startStation;
      const delta = normalizedStation - boundary;
      const fromEntry = schedule[index - 1];
      const toEntry = schedule[index];
      const profile = getGeographicTransitionProfile(fromEntry.environmentId, toEntry.environmentId);
      const halfLength = Math.min((profile?.lengthMeters ?? transitionDistance * 2) / 2, transitionDistance);
      if (halfLength > 0 && Math.abs(delta) <= halfLength) {
        const t = clamp((delta + halfLength) / (2 * halfLength));
        out.fromEnvironmentIndex = ENVIRONMENT_INDEX.get(fromEntry.environmentId);
        out.toEnvironmentIndex = ENVIRONMENT_INDEX.get(toEntry.environmentId);
        out.blend = t * t * (3 - 2 * t);
        out.transitionId = profile?.id ?? null;
        out.transitionLength = halfLength * 2;
        out.progress = t;
        out.boundaryStation = boundary;
        return out;
      }
    }

    const entry = schedule.find(item =>
      normalizedStation >= item.startStation && normalizedStation < item.endStation) ||
      schedule[schedule.length - 1];
    const index = ENVIRONMENT_INDEX.get(entry.environmentId);
    out.fromEnvironmentIndex = index;
    out.toEnvironmentIndex = index;
    out.blend = 0;
    return out;
  }

  getGeographicJourneysInRange(startStation, endStation, out = []) {
    this.assertActive();
    if (!Number.isFinite(startStation) || !Number.isFinite(endStation) ||
        startStation < 0 || endStation < startStation || !Array.isArray(out)) {
      throw new RangeError('Geographic journey range requires finite ordered non-negative stations and an output array.');
    }
    out.length = 0;
    const schedule = this.config.environmentSchedule;
    if (schedule.length < 2 || this.config.transitionDistance <= 0) return out;

    const repeating = this.config.repeatEnvironmentSchedule;
    const span = schedule[0].endStation - schedule[0].startStation;
    const firstBoundary = repeating
      ? Math.max(1, Math.floor((startStation - this.config.transitionDistance) / span))
      : 1;
    const lastBoundary = repeating
      ? Math.ceil((endStation + this.config.transitionDistance) / span)
      : schedule.length - 1;

    for (let boundaryIndex = firstBoundary; boundaryIndex <= lastBoundary; boundaryIndex++) {
      if (!repeating && boundaryIndex >= schedule.length) break;
      const fromEntry = repeating
        ? schedule[(boundaryIndex - 1) % schedule.length]
        : schedule[boundaryIndex - 1];
      const toEntry = repeating
        ? schedule[boundaryIndex % schedule.length]
        : schedule[boundaryIndex];
      const profile = getGeographicTransitionProfile(fromEntry.environmentId, toEntry.environmentId);
      if (!profile) continue;
      const halfLength = Math.min(profile.lengthMeters / 2, this.config.transitionDistance);
      if (halfLength <= 0) continue;
      const boundaryStation = repeating ? boundaryIndex * span : toEntry.startStation;
      const journeyStart = boundaryStation - halfLength;
      const journeyEnd = boundaryStation + halfLength;
      if (journeyEnd < startStation || journeyStart > endStation) continue;
      out.push({
        id: profile.id,
        profile,
        fromEnvironmentId: fromEntry.environmentId,
        toEnvironmentId: toEntry.environmentId,
        boundaryStation,
        startStation: journeyStart,
        endStation: journeyEnd,
        lengthMeters: halfLength * 2,
        landmarks: profile.landmarks
      });
    }
    return out;
  }

  getGeographicRegionAt(station, out = {}) {
    this.assertActive();
    const blend = this.getEnvironmentBlendAt(station, this.environmentBlendScratch);
    const fromId = ROAD_ENVIRONMENT_ORDER[blend.fromEnvironmentIndex];
    const toId = ROAD_ENVIRONMENT_ORDER[blend.toEnvironmentIndex];
    const regionWeights = out.regionWeights || (out.regionWeights = []);
    const affinity = out.environmentAffinity || (out.environmentAffinity = {});
    const compositionAffinity = out.compositionAffinity || (out.compositionAffinity = {});
    const resetAffinity = () => {
      for (const environmentId of ROAD_ENVIRONMENT_ORDER) affinity[environmentId] = 0;
    };
    const resetCompositionAffinity = () => {
      for (const environmentId of ROAD_ENVIRONMENT_ORDER) compositionAffinity[environmentId] = 0;
    };
    const writeSingleRegion = (region, environmentId, progress, transitionId = null) => {
      resetAffinity();
      resetCompositionAffinity();
      affinity[environmentId] = 1;
      compositionAffinity[environmentId] = 1;
      const entry = regionWeights[0] || (regionWeights[0] = { region: null, weight: 0 });
      entry.region = region;
      entry.weight = 1;
      regionWeights.length = 1;
      out.regionId = region?.id ?? environmentId + '-core';
      out.region = region;
      out.environmentAffinity = affinity;
      out.compositionAffinity = compositionAffinity;
      out.transitionId = transitionId;
      out.progress = progress;
      out.transitionLength = 0;
      out.boundaryStation = blend.boundaryStation ?? null;
      const elevation = Array.isArray(out.elevationMeters) && !Object.isFrozen(out.elevationMeters)
        ? out.elevationMeters : [0, 0];
      elevation[0] = region?.elevationMeters?.[0] ?? 0;
      elevation[1] = region?.elevationMeters?.[1] ?? 0;
      out.elevationMeters = elevation;
      out.windExposureClass = region?.windExposure ?? 'sheltered';
      out.windExposure = WIND_EXPOSURE_WEIGHT[out.windExposureClass] ?? 0.56;
      out.groundFamily = region?.groundFamily ?? 'default';
      out.vegetationFamily = region?.vegetationFamily ?? 'default';
      out.geologyFamily = region?.geologyFamily ?? 'default';
      out.fromEnvironmentIndex = blend.fromEnvironmentIndex;
      out.toEnvironmentIndex = blend.toEnvironmentIndex;
      out.blend = blend.blend;
      return out;
    };

    if (fromId === toId) {
      return writeSingleRegion(getGeographicRegion(fromId + '-core'), fromId, 1);
    }

    const profile = getGeographicTransitionProfile(fromId, toId);
    if (!profile) {
      const dominantId = blend.blend < 0.5 ? fromId : toId;
      return writeSingleRegion(getGeographicRegion(dominantId + '-core'), dominantId, blend.blend);
    }

    const progress = clamp(blend.blend);
    resetAffinity();
    let count = 0;
    let totalWeight = 0;
    let dominantRegion = null;
    let dominantWeight = -1;
    let elevationMin = 0;
    let elevationMax = 0;
    let windExposure = 0;

    for (const entry of profile.regions) {
      if (progress < entry.start || progress > entry.end) continue;
      const region = getGeographicRegion(entry.id);
      if (!region) continue;
      const enter = smoothstep(clamp((progress - entry.start) / entry.blendIn));
      const leave = smoothstep(clamp((entry.end - progress) / entry.blendOut));
      const weight = enter * leave;
      if (weight <= 1e-8) continue;
      const weightedRegion = regionWeights[count] ||
        (regionWeights[count] = { region: null, weight: 0 });
      weightedRegion.region = region;
      weightedRegion.weight = weight;
      count++;
      totalWeight += weight;
    }

    if (totalWeight <= 1e-8) {
      const fallback = progress < 0.5
        ? getGeographicRegion(profile.regions[0].id)
        : getGeographicRegion(profile.regions[profile.regions.length - 1].id);
      return writeSingleRegion(fallback, progress < 0.5 ? fromId : toId, progress, profile.id);
    }

    for (const environmentId of ROAD_ENVIRONMENT_ORDER) compositionAffinity[environmentId] = 0;
    for (let index = 0; index < count; index++) {
      const weightedRegion = regionWeights[index];
      const region = weightedRegion.region;
      const weight = weightedRegion.weight / totalWeight;
      weightedRegion.weight = weight;
      if (weight > dominantWeight) {
        dominantWeight = weight;
        dominantRegion = region;
      }
      for (const environmentId of ROAD_ENVIRONMENT_ORDER) {
        affinity[environmentId] += (region.environmentAffinity[environmentId] || 0) * weight;
      }
      elevationMin += region.elevationMeters[0] * weight;
      elevationMax += region.elevationMeters[1] * weight;
      windExposure += (WIND_EXPOSURE_WEIGHT[region.windExposure] ?? 0.56) * weight;
    }
    regionWeights.length = count;
    // Keep full ecological affinity for terrain/climate blending, but expose
    // a separate two-environment gate for dedicated scenery and horizon roots.
    // This prevents a future biome from appearing before its own journey while
    // retaining intermediate geology such as forest-edge mountain terrain.
    resetCompositionAffinity();
    const fromWeight = Math.max(0, affinity[fromId] || 0);
    const toWeight = Math.max(0, affinity[toId] || 0);
    const pairTotal = fromWeight + toWeight;
    if (pairTotal > 1e-8) {
      compositionAffinity[fromId] = fromWeight / pairTotal;
      compositionAffinity[toId] = toWeight / pairTotal;
    } else {
      compositionAffinity[fromId] = 1 - progress;
      compositionAffinity[toId] = progress;
    }
    out.regionId = dominantRegion?.id ?? profile.regions[0].id;
    out.region = dominantRegion;
    out.environmentAffinity = affinity;
    out.compositionAffinity = compositionAffinity;
    out.regionWeights = regionWeights;
    out.transitionId = profile.id;
    out.progress = progress;
    out.transitionLength = Math.min(profile.lengthMeters, this.config.transitionDistance * 2);
    out.boundaryStation = blend.boundaryStation;
    const elevation = Array.isArray(out.elevationMeters) && !Object.isFrozen(out.elevationMeters)
      ? out.elevationMeters : [0, 0];
    elevation[0] = elevationMin;
    elevation[1] = elevationMax;
    out.elevationMeters = elevation;
    out.windExposureClass = dominantRegion?.windExposure ?? 'variable';
    out.windExposure = windExposure;
    out.groundFamily = dominantRegion?.groundFamily ?? 'mixed';
    out.vegetationFamily = dominantRegion?.vegetationFamily ?? 'mixed';
    out.geologyFamily = dominantRegion?.geologyFamily ?? 'mixed';
    out.fromEnvironmentIndex = blend.fromEnvironmentIndex;
    out.toEnvironmentIndex = blend.toEnvironmentIndex;
    out.blend = blend.blend;
    return out;
  }

  sampleTerrainField(station, lateral, out = {}) {
    this.assertActive();
    const normalizedStation = Math.max(0, station);
    if (normalizedStation !== this.cachedTerrainRegionStation) {
      this.getGeographicRegionAt(normalizedStation, this.geographicRegionScratch);
      this.cachedTerrainRegionStation = normalizedStation;
    }
    const field = this.terrainFieldSampler.sampleRegionBlend(
      normalizedStation, lateral, this.geographicRegionScratch, out
    );
    const flattenDistance = 180;
    let boundaryEnvelope = smoothstep(normalizedStation / flattenDistance);
    if (Number.isFinite(this.config.cycleLength) && !this.config.repeatEnvironmentSchedule) {
      boundaryEnvelope = Math.min(boundaryEnvelope,
        smoothstep((this.config.cycleLength - normalizedStation) / flattenDistance));
    }
    if (Number.isFinite(field.boundaryStation) && field.transitionLength > 0) {
      const halfTransition = field.transitionLength * 0.5;
      boundaryEnvelope = Math.min(boundaryEnvelope,
        smoothstep(Math.abs(normalizedStation - field.boundaryStation) / halfTransition));
    }
    field.heightOffset = boundaryEnvelope <= 1e-8 ? 0 : field.heightOffset * boundaryEnvelope;
    field.terrainBoundaryEnvelope = boundaryEnvelope;
    return field;
  }

  ensureRange(startStation, endStation) {
    this.assertActive();
    if (!Number.isFinite(startStation) || startStation < 0 ||
        !Number.isFinite(endStation) || endStation <= startStation) {
      throw new RangeError('Road route ensureRange requires finite ordered non-negative stations.');
    }
    this.engine.samplePosition(endStation + this.config.tangentStepMeters, this.positionScratch);
    const covered = this.frameTable &&
      this.frameTable.startStation <= startStation &&
      this.frameTable.endStation >= endStation;
    if (covered) return this.frameTable;
    const start = this.frameTable
      ? Math.max(0, Math.floor((startStation - this.config.frameOverlapMeters) / this.config.sampleStepMeters) * this.config.sampleStepMeters)
      : 0;
    const end = Math.ceil((endStation + this.config.frameOverlapMeters) / this.config.sampleStepMeters) * this.config.sampleStepMeters;
    let initialFrame = null;
    if (this.frameTable) {
      if (start < this.frameTable.startStation || start > this.frameTable.endStation) {
        throw new RangeError('Requested route range does not overlap the active frame window; advance the session in smaller steps.');
      }
      initialFrame = this.frameTable.sample(start, this.frameScratch);
    }
    const nextFrameTable = buildRoadFrameTable(
      (station, out) => this.engine.samplePosition(station, out),
      {
        startStation: start,
        endStation: end,
        sampleStep: this.config.sampleStepMeters,
        tangentStep: this.config.tangentStepMeters,
        allowTangentPadding: true,
        initialFrame
      }
    );
    if (this.frameTable) {
      assertFrameOverlap(this.frameTable, nextFrameTable, this.frameScratch, {});
    }
    this.frameTable = nextFrameTable;
    return this.frameTable;
  }

  samplePosition(station, out = {}) {
    this.assertActive();
    if (!Number.isFinite(station)) throw new TypeError('Road position sampling requires a finite station.');
    return this.engine.samplePosition(Math.max(0, station), out);
  }

  sampleX(station) {
    this.assertActive();
    return this.engine.sampleX(station);
  }

  sampleY(station) {
    this.assertActive();
    return this.engine.sampleY(station);
  }

  sampleGrade(station) {
    this.assertActive();
    return this.engine.sampleGrade(station);
  }

  sampleCurvature(station) {
    this.assertActive();
    return this.engine.sampleCurvature(station);
  }

  getSequence() {
    this.assertActive();
    return this.engine.getSequence();
  }

  getGeneratedDistance() {
    this.assertActive();
    return this.engine.getGeneratedDistance();
  }

  sampleFrame(station, out = {}) {
    this.assertActive();
    if (!Number.isFinite(station)) throw new TypeError('Road frame sampling requires a finite route station.');
    // Existing grid placement can query a few meters before the route origin.
    // Preserve the shared sampler's established clamp-to-origin behavior.
    const clampedStation = Math.max(0, station);
    if (!this.frameTable || clampedStation < this.frameTable.startStation ||
        clampedStation > this.frameTable.endStation) {
      throw new RangeError('Requested road frame is outside the active route window; call advanceWindow first.');
    }
    return this.frameTable.sample(clampedStation, out);
  }

  sampleRoadPoint(station, lateralOffset = 0, verticalOffset = 0, out = {}) {
    const frame = this.sampleFrame(station, out);
    if (!Number.isFinite(lateralOffset) || !Number.isFinite(verticalOffset)) {
      throw new TypeError('Road point offsets must be finite.');
    }
    frame.x += frame.lateralX * lateralOffset + frame.upX * verticalOffset;
    frame.y += frame.lateralY * lateralOffset + frame.upY * verticalOffset;
    frame.z += frame.lateralZ * lateralOffset + frame.upZ * verticalOffset;
    return frame;
  }

  sampleRoadSurface(station, lateralOffset = 0, out = {}) {
    const frame = this.sampleFrame(station, out);
    const profile = this.config.crossSectionProfile;
    const surfaceOffset = profile.sampleHeight(lateralOffset);
    const surfaceSlope = profile.sampleSlope(lateralOffset);
    const lateralX = frame.lateralX, lateralY = frame.lateralY, lateralZ = frame.lateralZ;
    const upX = frame.upX, upY = frame.upY, upZ = frame.upZ;
    frame.x += lateralX * lateralOffset + upX * surfaceOffset;
    frame.y += lateralY * lateralOffset + upY * surfaceOffset;
    frame.z += lateralZ * lateralOffset + upZ * surfaceOffset;
    let sx = lateralX + upX * surfaceSlope;
    let sy = lateralY + upY * surfaceSlope;
    let sz = lateralZ + upZ * surfaceSlope;
    const lateralLength = Math.hypot(sx, sy, sz) || 1;
    sx /= lateralLength; sy /= lateralLength; sz /= lateralLength;
    let ux = upX - lateralX * surfaceSlope;
    let uy = upY - lateralY * surfaceSlope;
    let uz = upZ - lateralZ * surfaceSlope;
    const upLength = Math.hypot(ux, uy, uz) || 1;
    ux /= upLength; uy /= upLength; uz /= upLength;
    frame.lateralX = frame.normalX = sx;
    frame.lateralY = frame.normalY = sy;
    frame.lateralZ = frame.normalZ = sz;
    frame.upX = ux; frame.upY = uy; frame.upZ = uz;
    frame.surfaceOffset = surfaceOffset;
    frame.surfaceSlope = surfaceSlope;
    return frame;
  }

  getPatternAt(station, out = {}) {
    this.assertActive();
    if (!Number.isFinite(station) || station < 0) throw new TypeError('Pattern lookup requires a non-negative finite station.');
    this.engine.sampleX(station);
    return this.engine.getPatternAt(station, out);
  }

  getFrameWindow() {
    this.assertActive();
    return this.frameTable
      ? { startStation: this.frameTable.startStation, endStation: this.frameTable.endStation,
          sampleCount: this.frameTable.sampleCount }
      : null;
  }

  advanceWindow(playerStation) {
    this.assertActive();
    if (!Number.isFinite(playerStation) || playerStation < 0) {
      throw new TypeError('Road route window advancement requires a non-negative finite player station.');
    }
    const targetStart = Math.max(0, playerStation - this.config.activeBehindMeters);
    const targetEnd = playerStation + this.config.activeAheadMeters;
    if (this.frameTable && this.frameTable.startStation <= targetStart &&
        this.frameTable.endStation >= targetEnd) return false;
    this.ensureRange(targetStart, targetEnd);
    return true;
  }

  getGeneratorWindow() {
    this.assertActive();
    return this.engine.getRetainedRange();
  }

  dispose() {
    if (this.disposed) return;
    this.disposed = true;
    this.frameTable = null;
    this.terrainFieldSampler = null;
    this.engine = null;
    this.frameScratch = null;
    this.environmentBlendScratch = null;
    this.positionScratch = null;
  }
}
