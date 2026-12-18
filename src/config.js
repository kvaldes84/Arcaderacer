import { RULESET } from './rules/ruleset.js';

const UNITS_PER_MILE = 1609.34;
const MAX_SPEED = 76;
const T_REF = UNITS_PER_MILE / (MAX_SPEED * 0.8);
const DEFAULT_DEFICIT = 6;

export const DIFFICULTY = Object.freeze({
  // The change request also listed EASY = 4, but that conflicts with its mandatory D >= 5 floor.
  EASY: Object.freeze({ D: 5, closeCallGap: 0.40, yoyoAmplitude: 0.08, npcRisk: 0.25, skillMin: -0.02, skillMax: 0.02 }),
  NORMAL: Object.freeze({ D: 6, closeCallGap: 0.35, yoyoAmplitude: 0.10, npcRisk: 0.40, skillMin: -0.03, skillMax: 0.03 }),
  HARD: Object.freeze({ D: 8, closeCallGap: 0.30, yoyoAmplitude: 0.12, npcRisk: 0.58, skillMin: -0.03, skillMax: 0.03 })
});

export const CONFIG = Object.freeze({
  MODE: 'ELIMINATION_CUP', // Set to 'ENDLESS' to use the original endless survival mode.
  GAME: {
    START_TIME: 60,
    MARKER_INTERVAL: 1,
    MARKER_BONUS: 20,
    GAME_UNITS_PER_MILE: UNITS_PER_MILE,
    FIXED_STEP: 1 / 60,
    MAX_FRAME_DELTA: 0.1
  },
  TIME: {
    UNITS_PER_MILE,
    REFERENCE_SPEED_FRAC: 0.8,
    T_REF,
    START_TIME: T_REF + 8,
    MARKER_DEFICIT_D: DEFAULT_DEFICIT,
    MIN_MARKER_DEFICIT: 5,
    MARKER_BASE_BONUS: T_REF - DEFAULT_DEFICIT,
    PICKUP_SECONDS: 20,
    PICKUP_EVERY_NTH_INTERVAL: 3,
    PICKUP_OFFSET_FRAC: 0.6,
    CLOSE_CALL_SECONDS: 2,
    CLOSE_CALL_MAX_GAP_CAR_WIDTHS: 0.35,
    CLOSE_CALL_MIN_SPEED_FRAC: 0.6,
    CLOSE_CALL_MIN_SPEED_ADVANTAGE: 0.15,
    CLOSE_CALL_COOLDOWN: 1.0,
    CLOSE_CALL_CONTACT_LOCKOUT: 1.5,
    CLOSE_CALL_MAX_PER_INTERVAL: 5,
    CLOSE_CALL_WINDOW: 1.0,
    CAR_WIDTH: 2
  },
  SCORING: { POINTS_PER_MILE: 1000, SPEED_WEIGHT: 0.35 },
  DIFFICULTY,
  YOYO: {
    referenceTau: 15,
    filterTau: 0.5,
    floorFrac: 0.8,
    capFrac: 1.0,
    behindBonus: 0.10,
    aheadPenalty: 0.10,
    updateHz: 10
  },
  NPC: {
    replanHz: 8,
    candidateCount: 7,
    lookaheadSeconds: 2,
    lookaheadSteps: 8,
    collisionWindow: 5,
    proximityWindow: 13,
    minTtc: 0.8,
    lateralPenalty: 1.2,
    hysteresis: 0.15,
    racingLinePenalty: 0.22,
    offroadPenalty: 5000,
    trafficCollisionPenalty: 10000,
    racerSoftPenalty: 24
  },
  CAR: {
    ACCELERATION: 34,
    BRAKING: 65,
    DRAG: 8,
    MAX_SPEED,
    STEERING: 19,
    HIGH_SPEED_STEERING: 0.66,
    OFFROAD_DRAG: 35,
    COLLISION_SPEED_LOSS: 24,
    COLLISION_SPIN: 2.8,
    LATERAL_GRIP: 8
  },
  ROAD: {
    WIDTH: 22,
    HALF_WIDTH: 11,
    SEGMENT_LENGTH: 120,
    SEGMENT_COUNT: 18,
    CURVE_A: 35,
    CURVE_B: 28,
    HILL_A: 5,
    HILL_B: 3,
    FOG_NEAR: 120,
    FOG_FAR: 1050,
    SURFACE_HALF_THICKNESS: 0.15
  },
  TRAFFIC: {
    COUNT: 8,
    MIN_SPEED: 24,
    MAX_SPEED: 51,
    SPAWN_MIN: 100,
    SPAWN_MAX: 650,
    COLLISION_DISTANCE: 5,
    COLLISION_LATERAL: 2.8,
    LANES: [-7, -2.5, 2.5, 7]
  },
  CAMERA: {
    HEIGHT: 7.5,
    DISTANCE: 15,
    LOOK_AHEAD: 38,
    FOV: 65,
    MAX_FOV_PUSH: 7,
    SWAY: 0.35
  },
  RENDER: {
    MAX_DPR_MOBILE: 1.5,
    MAX_DPR_DESKTOP: 2,
    MIN_SCALE: 0.65,
    MAX_SCALE: 1,
    TARGET_FRAME_MS: 16.67,
    ADAPT_INTERVAL: 0.5
  },
  EFFECTS: { DUST_COUNT: 36, DUST_LIFETIME: 0.8 },
  ENVIRONMENTS: [
    { name: 'COAST', sky: '#ff9d87', horizon: '#ffd17c', ground: '#419d80', fog: '#f6a78f', road: '#41475f', trees: '#178c85', prop: 'coast' },
    { name: 'DESERT', sky: '#ff9161', horizon: '#f9c078', ground: '#c38b52', fog: '#e9b47d', road: '#514b48', trees: '#c18a45', prop: 'desert' },
    { name: 'FOREST', sky: '#6d9fc4', horizon: '#c0d8c0', ground: '#326b4d', fog: '#9bb9a6', road: '#343b48', trees: '#175c42', prop: 'forest' },
    { name: 'CITY', sky: '#7777bd', horizon: '#ed9eaa', ground: '#52556b', fog: '#9c91b4', road: '#353849', trees: '#5b9c9b', prop: 'city' },
    { name: 'SNOW', sky: '#7fa9d1', horizon: '#e6e9fa', ground: '#d5e4ef', fog: '#c4d6e8', road: '#555c6a', trees: '#477c87', prop: 'snow' }
  ],
  COLORS: {
    PLAYER: 0xff315f,
    NPC: [0x3f9eff, 0xffc247, 0xa579ff, 0x39d99a],
    TRAFFIC: [0x22d7d0, 0xffd447, 0x8866ff, 0xf3f2e9, 0xff8a36, 0x3f8cff]
  }
});

export { RULESET };

export function getTimeRules(difficulty = 'NORMAL') {
  const name = DIFFICULTY[difficulty] ? difficulty : 'NORMAL';
  const preset = DIFFICULTY[name];
  const deficit = name === 'NORMAL' ? CONFIG.TIME.MARKER_DEFICIT_D : preset.D;
  if (!Number.isFinite(deficit) || deficit < CONFIG.TIME.MIN_MARKER_DEFICIT) {
    throw new Error('MARKER_DEFICIT_D must be at least ' + CONFIG.TIME.MIN_MARKER_DEFICIT);
  }
  return Object.freeze({
    T_REF: CONFIG.TIME.UNITS_PER_MILE / (CONFIG.CAR.MAX_SPEED * CONFIG.TIME.REFERENCE_SPEED_FRAC),
    START_TIME: CONFIG.TIME.UNITS_PER_MILE / (CONFIG.CAR.MAX_SPEED * CONFIG.TIME.REFERENCE_SPEED_FRAC) + 8,
    MARKER_DEFICIT_D: deficit,
    MARKER_BASE_BONUS: CONFIG.TIME.UNITS_PER_MILE / (CONFIG.CAR.MAX_SPEED * CONFIG.TIME.REFERENCE_SPEED_FRAC) - deficit
  });
}

export function assertTimeConfig(difficulty = 'NORMAL') {
  const rules = getTimeRules(difficulty);
  if (rules.MARKER_DEFICIT_D < 5) throw new Error('D >= 5 is a required time-economy invariant');
  if (rules.MARKER_BASE_BONUS <= 0) throw new Error('Marker bonus must remain positive');
  return rules;
}
