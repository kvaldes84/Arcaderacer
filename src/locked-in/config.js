// Locked In tuning defaults. Stage 1 scaffolding only; gameplay integration begins in Stage 3.
export const LOCKED_IN_CONFIG = Object.freeze({
  pendingSeconds: 3,
  collisionCooldownSeconds: 6,
  stepSeconds: 5,
  bonusStepPP: 1,
  playerBonusCapPP: 8,
  npcBonusCapPP: Object.freeze({ EASY: 6, NORMAL: 5, HARD: 4 }),
  catchUpWindowSeconds: 6,
  gapFullBonusAtSeconds: 3,
  gapZeroBonusAtSeconds: 0.5,
  leaderDecayPPPerSecond: 1,
  raceStartGraceSeconds: 5
});

export const LOCKED_IN_OPTIONAL_FEATURES = Object.freeze({
  slipstream: false,
  nearMissBoostChips: false,
  npcPersonalities: false,
  hiddenDynamicDifficulty: false
});
