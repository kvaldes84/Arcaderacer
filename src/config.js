import { RULESET } from './rules/ruleset.js';

const UNITS_PER_MILE = 1609.34;
const MAX_SPEED = 76;
const WHEEL_RADIUS = 0.39;
const WHEEL_CENTER_Y = 0.43;
const SURFACE_HALF_THICKNESS = 0.15;
const CAR_ROOT_GROUND_OFFSET = SURFACE_HALF_THICKNESS - (WHEEL_CENTER_Y - WHEEL_RADIUS);
const CAR_BODY_HALF_WIDTH = 1.07;
const ROAD_BARRIER_CENTER = 12.65;
const ROAD_BARRIER_THICKNESS = 0.18;
const ROAD_BARRIER_LIMIT = ROAD_BARRIER_CENTER - ROAD_BARRIER_THICKNESS / 2 - CAR_BODY_HALF_WIDTH;

// Dimensions are measured from the rendered traffic meshes in metres: length and width
// include the outer body/mirror envelope, and height is measured from the road surface.
export const TRAFFIC_FLEET = Object.freeze([
  Object.freeze({ id: 'sedan', kind: 'car', style: 0, length: 4.40, width: 2.30, height: 1.42, wheelRadius: 0.39, wheelCenterY: 0.43 }),
  Object.freeze({ id: 'coupe', kind: 'car', style: 2, length: 4.16, width: 2.30, height: 1.26, wheelRadius: 0.39, wheelCenterY: 0.43 }),
  Object.freeze({ id: 'sport-sedan', kind: 'car', style: 1, length: 4.56, width: 2.42, height: 1.56, wheelRadius: 0.39, wheelCenterY: 0.43 }),
  Object.freeze({ id: 'suv', kind: 'suv', length: 4.81, width: 2.66, height: 1.82, wheelRadius: 0.44, wheelCenterY: 0.49 }),
  Object.freeze({ id: 'pickup', kind: 'pickup', length: 5.87, width: 2.78, height: 1.92, wheelRadius: 0.44, wheelCenterY: 0.49 }),
  Object.freeze({ id: 'wagon', kind: 'car', style: 3, length: 4.24, width: 2.38, height: 1.73, wheelRadius: 0.39, wheelCenterY: 0.43 }),
  Object.freeze({ id: 'box-truck', kind: 'box-truck', length: 7.46, width: 2.74, height: 3.86, wheelRadius: 0.48, wheelCenterY: 0.53 }),
  Object.freeze({ id: 'semi', kind: 'semi', length: 21.99, width: 3.12, height: 3.92, wheelRadius: 0.50, wheelCenterY: 0.55 })
]);

export function getTrafficVehicleSpec(index) {
  const slot = ((Math.trunc(index) % TRAFFIC_FLEET.length) + TRAFFIC_FLEET.length) % TRAFFIC_FLEET.length;
  return TRAFFIC_FLEET[slot];
}

export const DIFFICULTY = Object.freeze({
  // EASY is 5, not 4, because the hard invariant below is D >= 5.
  EASY: Object.freeze({ D: 5, closeCallGap: 0.40, pacingCatchup: 0.18, pacingAheadPenalty: 0.08, npcRisk: 0.25, skillMin: -0.02, skillMax: 0.02 }),
  NORMAL: Object.freeze({ D: 6, closeCallGap: 0.35, pacingCatchup: 0.24, pacingAheadPenalty: 0.12, npcRisk: 0.40, skillMin: -0.03, skillMax: 0.03 }),
  HARD: Object.freeze({ D: 8, closeCallGap: 0.30, pacingCatchup: 0.30, pacingAheadPenalty: 0.15, npcRisk: 0.75, skillMin: -0.03, skillMax: 0.03 })
});

export const CONFIG = Object.freeze({
  MODE: 'ELIMINATION_CUP', // Change to ENDLESS to use the original survival mode.
  GAME: {
    START_TIME: 60, // Legacy ENDLESS starting timer in seconds.
    MARKER_INTERVAL: 1, // Legacy ENDLESS marker spacing in miles.
    MARKER_BONUS: 20, // Legacy ENDLESS bonus; Cup uses TIME.MARKER_BASE_BONUS.
    GAME_UNITS_PER_MILE: UNITS_PER_MILE,
    COUNTDOWN_SECONDS: 3,
    RESULT_SCREEN_SECONDS: 2,
    FIXED_STEP: 1 / 60,
    MAX_FRAME_DELTA: 0.1
  },
  TIME: {
    UNITS_PER_MILE,
    REFERENCE_SPEED_FRAC: 0.8, // T_ref uses 80% of the player's configured maximum speed.
    T_REF: UNITS_PER_MILE / (MAX_SPEED * 0.8),
    START_TIME: UNITS_PER_MILE / (MAX_SPEED * 0.8) + 8, // T_ref + 8 seconds.
    MARKER_DEFICIT_D: 6, // NORMAL deficit; difficulty presets override this value.
    MIN_MARKER_DEFICIT: 5, // Hard invariant: no preset may fall below five seconds.
    get MARKER_BASE_BONUS() { return this.T_REF - this.MARKER_DEFICIT_D; },
    PICKUP_SECONDS: 20, // Time awarded to the first racer that reaches the shared pickup.
    PICKUP_EVERY_NTH_INTERVAL: 3, // Spawn on intervals 3, 6, 9, ...
    PICKUP_OFFSET_FRAC: 0.6, // Pickup distance from the beginning of its interval.
    PICKUP_LATERAL_TOLERANCE: 1.35, // Half-width around the pickup lane used for collection.
    PICKUP_CLEAR_RADIUS: 100, // Keep the pickup lane clear of nearby traffic at spawn time.
    CLOSE_CALL_SECONDS: 2, // Time awarded per eligible near-miss pass.
    CLOSE_CALL_CLEARANCE: 0.3, // Maximum additional body-edge clearance for a rewarded near miss.
    CLOSE_CALL_COOLDOWN: 1.0, // Minimum seconds between awards to the same racer.
    CLOSE_CALL_CONTACT_LOCKOUT: 1.5, // No close-call award within this time after any contact.
    CLOSE_CALL_MAX_PER_INTERVAL: 5, // Anti-farming limit: at most five awards per interval.
    CLOSE_CALL_WINDOW: 1.0, // Passing event must occur within this swept-time window.
    CAR_WIDTH: 2.15 // Maximum modeled body width; used for edge-to-edge near-miss checks.
  },
  SCORING: { POINTS_PER_MILE: 1000, SPEED_WEIGHT: 0.35 },
  BUMP_JUMP: {
    POINTS_PER_MILE: 1000,
    DIFFICULTY_MAX_SECONDS: 180,
    LEVELS: Object.freeze([
      Object.freeze({ id: 'stage-1', startProgress: 0.00, endProgress: 0.20, enemyCountMultiplier: 1.00, spawnIntervalMiles: 1.00, aggressionMultiplier: 1.00, semiRatio: 0.25, debrisDropsPerSemi: 1, debrisRepeatDistance: 0 }),
      Object.freeze({ id: 'stage-2', startProgress: 0.20, endProgress: 0.40, enemyCountMultiplier: 1.00, spawnIntervalMiles: 1.00, aggressionMultiplier: 1.08, semiRatio: 0.25, debrisDropsPerSemi: 1, debrisRepeatDistance: 0 }),
      Object.freeze({ id: 'stage-3', startProgress: 0.40, endProgress: 0.60, enemyCountMultiplier: 1.00, spawnIntervalMiles: 1.00, aggressionMultiplier: 1.16, semiRatio: 0.25, debrisDropsPerSemi: 1, debrisRepeatDistance: 0 }),
      Object.freeze({ id: 'stage-4', startProgress: 0.60, endProgress: 0.80, enemyCountMultiplier: 1.00, spawnIntervalMiles: 1.00, aggressionMultiplier: 1.24, semiRatio: 0.25, debrisDropsPerSemi: 1, debrisRepeatDistance: 0 }),
      Object.freeze({ id: 'stage-5', startProgress: 0.80, endProgress: 1.00, enemyCountMultiplier: 1.00, spawnIntervalMiles: 1.00, aggressionMultiplier: 1.32, semiRatio: 0.25, debrisDropsPerSemi: 1, debrisRepeatDistance: 0 })
    ]),
    ENEMIES: {
      PLAN_INTERVAL_SECONDS: 0.10,
      PACE_INTERVAL_SECONDS: 0.10,
      PLAYER_PREDICTION_SECONDS: 0.42,
      SIDE_ATTACK_OFFSET: 1.65,
      SIDE_ATTACK_RANGE: 15,
      PLAN_DELAY_MIN: 0.02,
      PLAN_DELAY_MAX: 0.12,
      REACTION_DELAY_MIN: 0.18,
      REACTION_DELAY_MAX: 0.34,
      AGGRESSION_MIN: 0.82,
      AGGRESSION_MAX: 1.00,
      STEERING_GAIN_MAX: 0.40,
      BOX_TRUCK_STEERING_GAIN: 0.19,
      CAR_STEERING_GAIN: 0.28,
      MIN_BATCH_COUNT: 2,
      MAX_BATCH_COUNT: 4,
      SEMIS_PER_BATCH: 1,
      PLAYER_LANE_HISTORY_SECONDS: 2,
      ROAD_EDGE_BUFFER: 0.4,
      PLAYER_LANE_DEADBAND: 0.55,
      LANE_CANDIDATE_OFFSETS: Object.freeze([0, 0.9, -0.75, 1.8, -1.5, 2.8]),
      PREDICTION_HORIZON_SECONDS: 0.55,
      LONGITUDINAL_CLEARANCE_EXTRA: 5,
      OTHER_LANE_PREDICTION_SCALE: 0.45,
      LATERAL_CLEARANCE_EXTRA: 0.75,
      ATTACK_COORDINATION_EXTRA: 1.2,
      SEMI_LOOKAHEAD_MIN: 95,
      SEMI_LOOKAHEAD_SECONDS: 2.0,
      PASSED_OBSTACLE_GAP: 8,
      DEBRIS_LOOKAHEAD_MIN: 100,
      DEBRIS_LOOKAHEAD_SECONDS: 2.2,
      DEBRIS_LATERAL_CLEARANCE_EXTRA: 0.8,
      SEMI_OBSTACLE_PENALTY_MULTIPLIER: 2.0,
      DEBRIS_OBSTACLE_PENALTY_MULTIPLIER: 2.4,
      RAIL_AVOIDANCE_DISTANCE: 1.0,
      RAIL_AVOIDANCE_WEIGHT: 18,
      ATTACK_ALIGNMENT_AGGRESSION_SCALE: 0.6,
      ATTACK_ALIGNMENT_EXTRA: 0.25,
      ACCELERATION_GAIN: 1.8,
      AGGRESSION_ACCELERATION_GAIN: 0.35,
      MAX_BRAKE_FRACTION: 0.45,
      MAX_STEERING: 0.85,
      FIRST_MILE_COUNT: 2,
      SECOND_MILE_COUNT: 3,
      LATER_MILE_COUNT: 4,
      SPAWN_AHEAD_MIN: 180,
      BOX_TRUCK_SPAWN_AHEAD_MIN: 120,
      SPAWN_SPACING: 58,
      SPAWN_JITTER: 24,
      SPAWN_BEHIND_MIN: 6,
      SPAWN_BEHIND_SPACING: 4.2,
      BASE_SPEED_FRACTION: 0.94,
      PURSUIT_MIN_SPEED_FRACTION: 0.35,
      CATCHUP_SPEED_FRACTION: 1.05,
      OFFSCREEN_DESPAWN_SECONDS: 10,
      CATCHUP_GAP_SCALE: 200,
      AHEAD_SLOWDOWN_GAP_SCALE: 320,
      PURSUIT_AHEAD_SPEED_FRACTION: 0.70,
      PURSUIT_AHEAD_CLOSE_FRACTION: 0.90,
      SIDE_COMMIT_SECONDS: 1.15,
      ATTACK_LINE_WEIGHT: 8,
      LANE_CHANGE_WEIGHT: 0.3,
      LANE_HYSTERESIS: 0.55,
      OBSTACLE_PENALTY: 140,
      ATTACK_COORDINATION_PENALTY: 55,
      SEMI_REAR_BUMPER_HALF_WIDTH_FRACTION: 0.35,
      SEMI_SPEED_FRACTION: 0.70
    },
    DEBRIS: {
      WARNING_SECONDS: 1.5,
      TRIGGER_GAP: 220,
      TARGET_AHEAD: 125,
      CLEANUP_BEHIND: 35,
      HEIGHT: 0.62,
      HALF_LENGTH: 0.95,
      HALF_WIDTH: 0.95
    },
    JUMP: {
      MIN_SPEED: 25,
      RISE_SECONDS: 1.00,
      FALL_SECONDS: 1.00,
      DURATION_SECONDS: 2.00,
      MAX_HEIGHT: 30 * 0.3048,
      MAX_PITCH_DEGREES: 15,
      COOLDOWN_SECONDS: 1,
      AIR_STEERING_MULTIPLIER: 0.75
    },
    PRESENTATION: {
      TAKEOFF_DUST_PARTICLES: 18,
      LANDING_DUST_PARTICLES: 16,
      SHADOW_SCALE_GAIN: 0.70,
      SHADOW_OPACITY_LOSS: 0.72
    },
    JUMP_CAMERA: {
      LAUNCH_DISTANCE: 12 * 0.3048,
      APEX_DISTANCE: 28 * 0.3048,
      APEX_HEIGHT_ABOVE_ROOF: 8 * 0.3048,
      APEX_PITCH_DEGREES: 30,
      APEX_FRAME_POSITION: 0.35,
      TIP_DISTANCE: 22.5 * 0.3048,
      TIP_PITCH_DEGREES: 33,
      LANDING_DISTANCE: 10 * 0.3048,
      VISIBILITY_MIN_DISTANCE: 14 * 0.3048,
      LANDING_HEIGHT_ABOVE_ROAD: 2.6,
      LANDING_PITCH_DEGREES: 30,
      LAUNCH_UP_TILT_DEGREES: 7,
      RISE_FOV_INITIAL_OFFSET: 8,
      RISE_FOV_SETTLED_OFFSET: 3,
      HOLD_FOV_OFFSET: 4,
      TIP_FOV_OFFSET: 10,
      ORBIT_START_PROGRESS: 0.07,
      ORBIT_MAX_ANGLE_DEGREES: 35,
      ORBIT_MAX_RATE_DEGREES: 15,
      ORBIT_PUSH_IN: 3.5 * 0.3048,
      FALL_DIVE_START_PROGRESS: 0.30,
      FALL_FOV_RETURN_PROGRESS: 0.70,
      CLOSE_POSITION_MAX_HOLD_SECONDS: 0.15,
      RECOVERY_SECONDS: 0.30,
      VISIBILITY_MARGIN: 0.96,
      MAX_VISIBILITY_DISTANCE: 52 * 0.3048,
    },
    COLLISIONS: {
      PLAYER_HEIGHT: 1.65,
      COOLDOWN_SECONDS: 0.55, CONTACT_MARGIN: 0.20,
      FRONT_SPEED_LOSS: 24, REAR_SPEED_BOOST: 10,
      REAR_LATERAL_IMPULSE: 12,
      SIDE_IMPULSE: 26, OPPOSITE_REBOUND: 12,
      SIDE_SPIN_IMPULSE: 4, REBOUND_SPIN_IMPULSE: 2,
      REAR_SPIN_IMPULSE: 2.4,
      ATTACK_RECOVERY_SECONDS: 0.35,
      SIDE_BUMP_RECOVERY_SECONDS: 0.45,
      IMPACT_LATERAL_RESPONSE: 2.8,
      TRUCK_LATERAL_SCALE: 0.5, MAX_LATERAL_VELOCITY: 26
    }
  },
  HUD: { SPEED_DISPLAY_SCALE: 0.55 }, // Calibrate displayed mph to the game's rendered sense of speed.
  DIFFICULTY,
  LOCKED_IN: {
    enabled: true,
    collisionCooldownSeconds: 6,
    stepSeconds: 5,
    initialBonusPP: 1,
    stepBonusPP: 1,
    playerCapPP: 8,
    // Each difficulty has an independently tunable cap; the specified default is 5 pp.
    npcCaps: { EASY: 5, NORMAL: 5, HARD: 5 },
    decayPPPerSecond: 1
  },
  RACE_PACING: {
    referenceTau: 4, // Faster EMA so catch-up responds within a race, not after most of a heat.
    filterTau: 0.5, // Low-pass time constant for NPC target speed.
    floorFrac: 0.97, // Keep NPCs close to player pace from launch; shared top-speed ceiling remains unchanged.
    capFrac: 1.0, // Hard fairness ceiling: NPCs share the player's maximum speed.
    behindBonus: 0.24, // Trailing rivals may target the shared top speed, never exceed it.
    aheadPenalty: 0.12, // Leading rivals ease off slightly so the player can contest the lead.
    updateHz: 10 // Update race-pacing targets ten times per second.
  },
  NPC: {
    replanHz: 10,
    urgentReplanInterval: 0.06,
    urgentReplanLongitudinal: 14,
    urgentReplanLateralMargin: 2.4,
    candidateCount: 9,
    lookaheadSeconds: 2.8,
    lookaheadSteps: 8,
    collisionWindow: 5,
    proximityWindow: 13,
    minTtc: 0.8,
    ttcLateralMargin: 0.5,
    lateralPenalty: 1.2,
    hysteresis: 0.15,
    racingLinePenalty: 0.22,
    trafficLaneHoldPenalty: 24, // Keep traffic in its lane unless a real obstacle makes a safe lane change necessary.
    offroadPenalty: 5000,
    trafficCollisionPenalty: 10000,
    racerSoftPenalty: 24,
    panicBrake: 0.45, // Upper emergency-braking command for an imminent conflict.
    minimumRiskBrake: 0.08, // Mild speed correction when every corridor is marginal but conflict is not imminent.
    brakeLookaheadSeconds: 2.2, // Begin increasing braking before the minimum safe TTC is reached.
    brakeTtcFloor: 0.15, // TTC at or below this value reaches the emergency-braking ceiling.
    corridorMargin: 0.25, // Extra clearance used when deriving candidate corridor centers.
    passOpportunityReward: 8, // Rewards a safe, viable passing corridor without changing vehicle speed.
    personalities: {
      cautious: { passLookaheadScale: 0.85, passSpeedDeltaScale: 1.2, passClearanceScale: 1.15, minTtcScale: 1.15, lateralChangeScale: 1.2, linePreferenceScale: 1.1, passBias: 0.7, defenseStrength: 0.35 },
      balanced: { passLookaheadScale: 1.0, passSpeedDeltaScale: 1.0, passClearanceScale: 1.0, minTtcScale: 1.0, lateralChangeScale: 1.0, linePreferenceScale: 1.0, passBias: 1.0, defenseStrength: 0.65 },
      aggressive: { passLookaheadScale: 1.2, passSpeedDeltaScale: 0.9, passClearanceScale: 0.9, minTtcScale: 0.9, lateralChangeScale: 0.85, linePreferenceScale: 0.85, passBias: 1.25, defenseStrength: 0.9 },
      defensive: { passLookaheadScale: 0.9, passSpeedDeltaScale: 1.2, passClearanceScale: 1.2, minTtcScale: 1.15, lateralChangeScale: 1.2, linePreferenceScale: 1.1, passBias: 0.65, defenseStrength: 1.25 },
      technical: { passLookaheadScale: 1.0, passSpeedDeltaScale: 1.0, passClearanceScale: 1.05, minTtcScale: 1.05, lateralChangeScale: 1.35, linePreferenceScale: 1.35, passBias: 0.9, defenseStrength: 0.7 },
      opportunistic: { passLookaheadScale: 1.3, passSpeedDeltaScale: 0.85, passClearanceScale: 0.9, minTtcScale: 0.95, lateralChangeScale: 0.8, linePreferenceScale: 0.9, passBias: 1.4, defenseStrength: 0.6 }
    },
    racerContactCooldown: 0.3, // Per-pair soft-contact cooldown.
    racerContactNudge: 2.5, // Maximum lateral separation impulse in m/s.
    passLookahead: 58, // Detect slower traffic early enough to complete a pass.
    passSpeedDelta: 1.5, // Ignore vehicles that are not meaningfully slower.
    passTriggerRange: 3.2, // Only commit when slower traffic materially blocks the current path.
    passClearance: 3.5, // Minimum lateral center separation for the passing line.
    passCommitGap: 14, // Keep the passing commitment until the target is safely behind.
    passCommitPenalty: 18, // Discourage switching sides once a pass is committed.
    passCoordinationPenalty: 90, // Yield a nearby passing corridor already committed by another NPC.
    defenseLookback: 54, // Defend only against a player close enough to mount a credible challenge.
    defenseClosingSpeed: 1.5, // Ignore a player who is not gaining on the NPC.
    defenseOffset: 1.2, // Position just inside the player's current line, without attempting contact.
    defensePenalty: 2.4 // Strong enough to influence line choice, subordinate to collision safety.
  },
  CAR: {
    ACCELERATION: 34,
    BRAKING: 65,
    DRAG: 8,
    MAX_SPEED,
    STEERING: 19,
    HIGH_SPEED_STEERING: 0.5,
    OFFROAD_DRAG: 35,
    COLLISION_SPEED_LOSS: 24,
    COLLISION_SPIN: 2.8,
    BODY_HALF_WIDTH: CAR_BODY_HALF_WIDTH,
    BARRIER_IMPACT_SPEED_LOSS: 14,
    BARRIER_IMPACT_SPIN: 1.8,
    BARRIER_IMPACT_COOLDOWN: 0.65,
    LATERAL_RESPONSE: 10,
    MAX_LATERAL_SPEED: 13.5,
    WHEEL_RADIUS,
    WHEEL_CENTER_Y,
    ROOT_GROUND_OFFSET: CAR_ROOT_GROUND_OFFSET
  },
  ROAD: {
    WIDTH: 22,
    HALF_WIDTH: 11,
    BARRIER_CENTER: ROAD_BARRIER_CENTER,
    BARRIER_THICKNESS: ROAD_BARRIER_THICKNESS,
    BARRIER_LIMIT: ROAD_BARRIER_LIMIT,
    SEGMENT_LENGTH: 120,
    // One segment trails the player; 11 ahead provide 1,320 units, beyond the 1,050-unit fog limit.
    SEGMENT_COUNT: 12,
    CURVE_A: 35,
    CURVE_B: 28,
    HILL_A: 5,
    HILL_B: 3,
    FOG_NEAR: 120,
    FOG_FAR: 1050,
    SURFACE_HALF_THICKNESS,
    SURFACE_THICKNESS: SURFACE_HALF_THICKNESS * 2
  },
  SCENERY: {
    TREE_TRUNK_HEIGHT: 5,
    TREE_CROWN_HEIGHT: 12,
    ROCK_RADIUS: 2.5,
    BUILDING_HEIGHT: 8,
    SIGN_POLE_HEIGHT: 5,
    SIGN_WIDTH: 2.2,
    SIGN_HEIGHT: 1.3,
    SIGN_DEPTH: 0.3
  },
  TRAFFIC: {
    COUNT: 8,
    MIN_SPEED: 24,
    MAX_SPEED: 51,
    SPAWN_MIN: 350,
    SPAWN_MAX: 850,
    COLLISION_DISTANCE: 4.2, // Approximate combined half-length of the longest car bodies.
    COLLISION_LATERAL: 2.15, // Covers the widest body profiles without overlapping the near-miss band.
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

export function vehicleHalfWidth(vehicle) {
  return Number.isFinite(vehicle?.halfWidth) ? vehicle.halfWidth : CONFIG.TIME.CAR_WIDTH / 2;
}

export function vehicleHalfLength(vehicle) {
  return Number.isFinite(vehicle?.halfLength) ? vehicle.halfLength : CONFIG.TRAFFIC.COLLISION_DISTANCE / 2;
}

export { RULESET };

export function getTimeRules(difficulty = 'NORMAL') {
  const name = DIFFICULTY[difficulty] ? difficulty : 'NORMAL';
  const preset = DIFFICULTY[name];
  const deficit = name === 'NORMAL' ? CONFIG.TIME.MARKER_DEFICIT_D : preset.D;
  if (!Number.isFinite(deficit) || deficit < CONFIG.TIME.MIN_MARKER_DEFICIT) {
    throw new Error('MARKER_DEFICIT_D must be at least ' + CONFIG.TIME.MIN_MARKER_DEFICIT);
  }
  return Object.freeze({
    T_REF: CONFIG.TIME.T_REF,
    START_TIME: CONFIG.TIME.START_TIME,
    MARKER_DEFICIT_D: deficit,
    MARKER_BASE_BONUS: CONFIG.TIME.T_REF - deficit
  });
}

export function assertTimeConfig(difficulty = 'NORMAL') {
  const rules = getTimeRules(difficulty);
  if (rules.MARKER_DEFICIT_D < CONFIG.TIME.MIN_MARKER_DEFICIT) {
    throw new Error('D >= ' + CONFIG.TIME.MIN_MARKER_DEFICIT + ' is a required time-economy invariant');
  }
  if (rules.MARKER_BASE_BONUS <= 0) throw new Error('Marker bonus must remain positive');
  return rules;
}

// Fail during module initialization as well as when each heat constructs its RaceSim.
assertTimeConfig('NORMAL');


// Optional features remain independently disabled; they are not part of the required Locked In patch.
export const LOCKED_IN_OPTIONAL_FEATURES = Object.freeze({
  slipstream: false,
  nearMissBoostChips: false,
  npcPersonalities: false,
  hiddenDynamicDifficulty: false
});
