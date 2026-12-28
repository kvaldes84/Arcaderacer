/**
 * Distance-driven environment transition timing shared by the Endless world.
 * Cup and Bump & Jump use a fixed environment and never enter this corridor.
 */
export const ENVIRONMENT_TRANSITION_SPAN = 3 * 1609.34;
export const ENVIRONMENT_TRANSITION_HALF_LENGTH = 640;
export const ENVIRONMENT_TRANSITION_LENGTH = ENVIRONMENT_TRANSITION_HALF_LENGTH * 2;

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
  if (nearestBoundary > 0 && Math.abs(offset) <= ENVIRONMENT_TRANSITION_HALF_LENGTH) {
    const fromIndex = wrapIndex(nearestBoundary - 1, environmentCount);
    const toIndex = wrapIndex(nearestBoundary, environmentCount);
    const progress = smoothstep(
      (offset + ENVIRONMENT_TRANSITION_HALF_LENGTH) / ENVIRONMENT_TRANSITION_LENGTH
    );
    return Object.freeze({
      active: true,
      fromIndex,
      toIndex,
      progress,
      environmentIndex: progress < 0.5 ? fromIndex : toIndex,
      boundaryDistance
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
