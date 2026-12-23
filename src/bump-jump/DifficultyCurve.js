import { CONFIG } from '../config.js';

export const BUMP_JUMP_DIFFICULTY_MAX_DISTANCE =
  CONFIG.CAR.MAX_SPEED * CONFIG.BUMP_JUMP.DIFFICULTY_MAX_SECONDS;
export const DIFFICULTY_MAX_DISTANCE = BUMP_JUMP_DIFFICULTY_MAX_DISTANCE;
export const BUMP_JUMP_DIFFICULTY_STAGE_COUNT = CONFIG.BUMP_JUMP.LEVELS.length;

export function getBumpJumpDifficulty(distance = 0) {
  const safeDistance = Math.max(0, Number.isFinite(distance) ? distance : 0);
  const maxDistance = BUMP_JUMP_DIFFICULTY_MAX_DISTANCE;
  const cappedDistance = Math.min(safeDistance, maxDistance);
  const progress = maxDistance > 0 ? cappedDistance / maxDistance : 0;
  const stageIndex = Math.min(
    CONFIG.BUMP_JUMP.LEVELS.length - 1,
    Math.floor(progress * CONFIG.BUMP_JUMP.LEVELS.length)
  );
  const level = CONFIG.BUMP_JUMP.LEVELS[stageIndex];
  const nextThreshold = level.endProgress * maxDistance;
  return {
    ...level,
    stage: stageIndex + 1,
    stageCount: CONFIG.BUMP_JUMP.LEVELS.length,
    distance: safeDistance,
    cappedDistance,
    maxDistance,
    nextThreshold,
    distanceToNext: Math.max(0, nextThreshold - safeDistance),
    capped: safeDistance >= maxDistance
  };
}
