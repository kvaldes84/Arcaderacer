import { CONFIG } from '../config.js';

const STAGES = Object.freeze([
  Object.freeze({
    enemyCountMultiplier: 1.00,
    spawnIntervalMiles: 1.00,
    aggressionMultiplier: 1.00,
    semiRatio: 0.25,
    debrisDropsPerSemi: 1,
    debrisRepeatDistance: 0
  }),
  Object.freeze({
    enemyCountMultiplier: 1.10,
    spawnIntervalMiles: 0.90,
    aggressionMultiplier: 1.08,
    semiRatio: 0.30,
    debrisDropsPerSemi: 1,
    debrisRepeatDistance: 0
  }),
  Object.freeze({
    enemyCountMultiplier: 1.20,
    spawnIntervalMiles: 0.80,
    aggressionMultiplier: 1.16,
    semiRatio: 0.35,
    debrisDropsPerSemi: 2,
    debrisRepeatDistance: 210
  }),
  Object.freeze({
    enemyCountMultiplier: 1.30,
    spawnIntervalMiles: 0.70,
    aggressionMultiplier: 1.24,
    semiRatio: 0.40,
    debrisDropsPerSemi: 2,
    debrisRepeatDistance: 180
  }),
  Object.freeze({
    enemyCountMultiplier: 1.40,
    spawnIntervalMiles: 0.60,
    aggressionMultiplier: 1.32,
    semiRatio: 0.50,
    debrisDropsPerSemi: 3,
    debrisRepeatDistance: 150
  })
]);

export const DIFFICULTY_MAX_DISTANCE = CONFIG.CAR.MAX_SPEED * 180;
export const BUMP_JUMP_DIFFICULTY_MAX_DISTANCE = DIFFICULTY_MAX_DISTANCE;
export const BUMP_JUMP_DIFFICULTY_STAGE_COUNT = STAGES.length;

export function getBumpJumpDifficulty(distance = 0) {
  const safeDistance = Math.max(0, Number.isFinite(distance) ? distance : 0);
  const maxDistance = BUMP_JUMP_DIFFICULTY_MAX_DISTANCE;
  const cappedDistance = Math.min(safeDistance, maxDistance);
  const stage = Math.min(
    STAGES.length,
    Math.floor(cappedDistance / (maxDistance / STAGES.length)) + 1
  );
  const threshold = stage * maxDistance / STAGES.length;
  const nextThreshold = stage < STAGES.length ? threshold : maxDistance;
  return {
    ...STAGES[stage - 1],
    stage,
    stageCount: STAGES.length,
    distance: safeDistance,
    cappedDistance,
    maxDistance,
    nextThreshold,
    distanceToNext: Math.max(0, nextThreshold - safeDistance),
    capped: safeDistance >= maxDistance
  };
}
