/**
 * Distance-driven environment transition timing shared by the Endless world.
 * Cup and Bump & Jump use a fixed environment and never enter this corridor.
 */
export const ENVIRONMENT_TRANSITION_SPAN = 3 * 1609.34;
export const ENVIRONMENT_TRANSITION_HALF_LENGTH = 640;
export const ENVIRONMENT_TRANSITION_LENGTH = ENVIRONMENT_TRANSITION_HALF_LENGTH * 2;
import { ROAD_ENVIRONMENT_ORDER } from './road/RoadPatternCatalog.js';
import { getGeographicTransitionProfile } from './world/GeographicTransitionCatalog.js';

const smoothstep = value => {
  const t = Math.max(0, Math.min(1, value));
  return t * t * (3 - 2 * t);
};

const wrapIndex = (value, count) => ((value % count) + count) % count;

export function getEnvironmentTransition(distance, environmentCount, fixedEnvironmentIndex = null) {
  if (!Number.isFinite(distance) || !Number.isInteger(environmentCount) || environmentCount < 1) {
    throw new TypeError('Environment transition requires finite distance and a positive environment count.');
  }
  if (fixedEnvironmentIndex !== null) {
    if (!Number.isInteger(fixedEnvironmentIndex) || fixedEnvironmentIndex < 0 ||
        fixedEnvironmentIndex >= environmentCount) {
      throw new RangeError('Fixed environment index is outside the environment registry.');
    }
    return Object.freeze({
      active: false,
      fromIndex: fixedEnvironmentIndex,
      toIndex: fixedEnvironmentIndex,
      progress: 1,
      environmentIndex: fixedEnvironmentIndex
    });
  }

  const currentDistance = Math.max(0, distance);
  const nearestBoundary = Math.round(currentDistance / ENVIRONMENT_TRANSITION_SPAN);
  const boundaryDistance = nearestBoundary * ENVIRONMENT_TRANSITION_SPAN;
  const offset = currentDistance - boundaryDistance;
  const fromIndex = wrapIndex(nearestBoundary - 1, environmentCount);
  const toIndex = wrapIndex(nearestBoundary, environmentCount);
  const fromId = ROAD_ENVIRONMENT_ORDER[fromIndex];
  const toId = ROAD_ENVIRONMENT_ORDER[toIndex];
  const geographicProfile = nearestBoundary > 0
    ? getGeographicTransitionProfile(fromId, toId) : null;
  const transitionLength = geographicProfile?.lengthMeters ?? ENVIRONMENT_TRANSITION_LENGTH;
  const halfLength = transitionLength / 2;
  if (nearestBoundary > 0 && Math.abs(offset) <= halfLength + 1e-6) {
    const progress = smoothstep((offset + halfLength) / transitionLength);
    return Object.freeze({
      active: true,
      fromIndex,
      toIndex,
      progress,
      environmentIndex: progress < 0.5 ? fromIndex : toIndex,
      boundaryDistance,
      transitionId: geographicProfile?.id ?? null,
      transitionLength
    });
  }

  const environmentIndex = wrapIndex(
    Math.floor(currentDistance / ENVIRONMENT_TRANSITION_SPAN), environmentCount
  );
  return Object.freeze({
    active: false,
    fromIndex: environmentIndex,
    toIndex: environmentIndex,
    progress: 1,
    environmentIndex
  });
}
