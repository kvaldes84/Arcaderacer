import { getGeographicTransitionProfile, validateGeographicTransitionProfile } from './GeographicTransitionCatalog.js';
import { getGeographicRegion } from './GeographicRegionCatalog.js';

export const DEFAULT_WORLD_ENVIRONMENT_ORDER = Object.freeze(['coast', 'desert', 'forest', 'city', 'snow']);
export const DEFAULT_WORLD_ENVIRONMENT_SPAN = 3 * 1609.34;

const smoothstep = value => {
  const t = Math.max(0, Math.min(1, value));
  return t * t * (3 - 2 * t);
};

function hashSeed(seed, domain, index) {
  let value = (seed ^ 0x9e3779b9) >>> 0;
  for (let i = 0; i < domain.length; i++) {
    value = Math.imul(value ^ domain.charCodeAt(i), 0x45d9f3b) >>> 0;
    value ^= value >>> 16;
  }
  value = Math.imul(value ^ (index | 0), 0x45d9f3b) >>> 0;
  value ^= value >>> 16;
  value = Math.imul(value, 0x45d9f3b) >>> 0;
  return (value ^ (value >>> 16)) >>> 0;
}

export class WorldPlan {
  constructor({ seed = 1, environmentOrder = DEFAULT_WORLD_ENVIRONMENT_ORDER, environmentSpan = DEFAULT_WORLD_ENVIRONMENT_SPAN } = {}) {
    if (!Number.isFinite(seed)) throw new TypeError('WorldPlan seed must be finite.');
    if (!Array.isArray(environmentOrder) || environmentOrder.length < 2 ||
        new Set(environmentOrder).size !== environmentOrder.length ||
        environmentOrder.some(id => typeof id !== 'string' || !getGeographicRegion(id + '-core'))) {
      throw new TypeError('WorldPlan requires unique, registered environment IDs.');
    }
    if (!Number.isFinite(environmentSpan) || environmentSpan <= 0) throw new RangeError('WorldPlan environment span must be positive and finite.');
    this.seed = seed >>> 0;
    this.environmentOrder = Object.freeze([...environmentOrder]);
    this.environmentSpan = environmentSpan;
    this.transitionProfiles = Object.freeze(this.environmentOrder.map((from, index) => {
      const to = this.environmentOrder[(index + 1) % this.environmentOrder.length];
      const profile = getGeographicTransitionProfile(from, to);
      if (!profile) throw new RangeError('No geographic route is registered for ' + from + ' to ' + to + '.');
      validateGeographicTransitionProfile(profile);
      if (profile.lengthMeters >= environmentSpan) throw new RangeError('Transition ' + profile.id + ' must fit between environment boundaries.');
      return profile;
    }));
  }

  getTransitionAt(distance) {
    if (!Number.isFinite(distance)) throw new TypeError('WorldPlan distance must be finite.');
    const station = Math.max(0, distance);
    const boundaryIndex = Math.round(station / this.environmentSpan);
    if (boundaryIndex > 0) {
      const profile = this.transitionProfiles[(boundaryIndex - 1) % this.transitionProfiles.length];
      const boundaryDistance = boundaryIndex * this.environmentSpan;
      const startDistance = boundaryDistance - profile.lengthMeters / 2;
      const endDistance = boundaryDistance + profile.lengthMeters / 2;
      if (station >= startDistance && station <= endDistance) {
        const linearProgress = (station - startDistance) / profile.lengthMeters;
        const progress = smoothstep(linearProgress);
        return Object.freeze({
          active: true, boundaryIndex, boundaryDistance, startDistance, endDistance,
          linearProgress, progress, from: profile.from, to: profile.to,
          dominantEnvironment: progress < 0.5 ? profile.from : profile.to, profile
        });
      }
    }
    const index = Math.floor(station / this.environmentSpan) % this.environmentOrder.length;
    const environmentId = this.environmentOrder[index];
    return Object.freeze({
      active: false, boundaryIndex: null, boundaryDistance: null,
      startDistance: null, endDistance: null, linearProgress: 1, progress: 1,
      from: environmentId, to: environmentId, dominantEnvironment: environmentId, profile: null
    });
  }

  getRegionWeightsAt(distance) {
    const transition = this.getTransitionAt(distance);
    if (!transition.active) {
      return Object.freeze([Object.freeze({ id: transition.dominantEnvironment + '-core', weight: 1 })]);
    }
    const p = transition.linearProgress;
    const raw = [];
    let total = 0;
    for (const entry of transition.profile.regions) {
      let weight = 1;
      if (entry.start > 0) weight *= smoothstep((p - entry.start) / entry.blendIn);
      if (entry.end < 1) weight *= 1 - smoothstep((p - (entry.end - entry.blendOut)) / entry.blendOut);
      if (weight > 1e-6) {
        raw.push({ id: entry.id, weight });
        total += weight;
      }
    }
    if (total <= 1e-9) {
      const fallback = p < 0.5 ? transition.from : transition.to;
      return Object.freeze([Object.freeze({ id: fallback + '-core', weight: 1 })]);
    }
    return Object.freeze(raw.map(entry => Object.freeze({ id: entry.id, weight: entry.weight / total })));
  }

  getAccumulatedRouteIntent(distance, key) {
    if (!Number.isFinite(distance)) throw new TypeError('WorldPlan distance must be finite.');
    const station = Math.max(0, distance);
    const transition = this.getTransitionAt(station);
    const completedBoundaries = transition.active
      ? transition.boundaryIndex - 1
      : Math.floor(station / this.environmentSpan);
    const cycleCount = Math.floor(completedBoundaries / this.transitionProfiles.length);
    const remainder = completedBoundaries % this.transitionProfiles.length;
    let cycleTotal = 0;
    for (const profile of this.transitionProfiles) cycleTotal += profile.routeIntent[key] || 0;
    let total = cycleCount * cycleTotal;
    for (let i = 0; i < remainder; i++) total += this.transitionProfiles[i].routeIntent[key] || 0;
    if (transition.active) total += (transition.profile.routeIntent[key] || 0) * transition.progress;
    return total;
  }

  getRouteOffsetAt(distance) {
    return this.getAccumulatedRouteIntent(distance, 'lateralShiftMeters');
  }

  getElevationOffsetAt(distance) {
    return this.getAccumulatedRouteIntent(distance, 'elevationChangeMeters');
  }

  getDeterministicSeed(domain, index = 0) {
    if (typeof domain !== 'string' || !domain) throw new TypeError('WorldPlan seed domain must be a non-empty string.');
    if (!Number.isInteger(index)) throw new TypeError('WorldPlan seed index must be an integer.');
    return hashSeed(this.seed, domain, index);
  }
}
