import { CONFIG, vehicleHalfLength, vehicleHalfWidth } from '../../src/config.js';
import { RULESET } from '../../src/rules/ruleset.js';

export const NPC_OBSERVATION_SCHEMA_VERSION = 1;
export const NPC_PERSONALITIES = Object.freeze([
  'cautious', 'balanced', 'aggressive', 'defensive', 'technical', 'opportunistic'
]);

export const NPC_EGO_FEATURES = Object.freeze([
  'speedFraction',
  'lateralFraction',
  'lateralVelocityFraction',
  'steer',
  'targetOffsetFraction',
  'usableHalfWidthFraction',
  'halfWidthFraction',
  'halfLengthFraction',
  'curvatureFraction',
  'reactionDelayFraction',
  'hasPassCommitment',
  'passOffsetFraction',
  ...NPC_PERSONALITIES.map(name => 'personality_' + name)
]);

export const NPC_OBSTACLE_FEATURES = Object.freeze([
  'active',
  'isTraffic',
  'isRacer',
  'isPlayer',
  'relativeLongitudinalFraction',
  'relativeLateralFraction',
  'relativeSpeedFraction',
  'lateralVelocityFraction',
  'steer',
  'targetOffsetDeltaFraction',
  'halfWidthFraction',
  'halfLengthFraction',
  'hasPassCommitment',
  'passOffsetFraction'
]);

// Cup's configured maximum is eight traffic vehicles plus four other racers.
export const NPC_MAX_OBSTACLES = CONFIG.TRAFFIC.COUNT + RULESET.racers - 1;

const finite = (value, fallback = 0) => Number.isFinite(value) ? value : fallback;
const clamp = (value, min, max) => Math.max(min, Math.min(max, value));
const normalized = (value, scale) => scale > 0 ? finite(value) / scale : 0;

function actorRecord(actor, ego, isTraffic) {
  const distance = isTraffic
    ? finite(actor.z, finite(actor.distance))
    : finite(actor.distance);
  const lateral = finite(actor.lateral, finite(actor.lane));
  const speed = isTraffic
    ? finite(actor.speed, finite(actor.physics?.speed))
    : finite(actor.physics?.speed);
  const targetOffset = finite(actor.planningTargetOffset,
    finite(actor.driver?.targetOffset, lateral));
  const passTargetId = Object.prototype.hasOwnProperty.call(actor, 'planningPassTargetId')
    ? actor.planningPassTargetId : actor.driver?.passTargetId;
  const passOffset = finite(actor.planningPassOffset,
    finite(actor.driver?.passOffset));
  const halfWidth = vehicleHalfWidth(actor);
  const halfLength = vehicleHalfLength(actor);
  const relativeLongitudinal = distance - ego.racer.distance;
  const relativeLateral = lateral - ego.racer.lateral;
  const lateralVelocity = finite(actor.physics?.lateralVelocity);
  const steer = finite(actor.physics?.steer);
  const lookaheadDistance = CONFIG.NPC.lookaheadSeconds * CONFIG.CAR.MAX_SPEED;

  return {
    sortDistance: Math.abs(relativeLongitudinal),
    tieDistance: relativeLongitudinal,
    id: String(actor.id ?? ''),
    features: [
      1,
      isTraffic ? 1 : 0,
      isTraffic ? 0 : 1,
      actor.isPlayer === true ? 1 : 0,
      normalized(relativeLongitudinal, lookaheadDistance),
      normalized(relativeLateral, CONFIG.ROAD.HALF_WIDTH),
      normalized(speed - ego.racer.physics.speed, CONFIG.CAR.MAX_SPEED),
      normalized(lateralVelocity, CONFIG.CAR.MAX_LATERAL_SPEED),
      clamp(steer, -1, 1),
      normalized(targetOffset - lateral, CONFIG.ROAD.HALF_WIDTH),
      normalized(halfWidth, CONFIG.ROAD.HALF_WIDTH),
      normalized(halfLength, lookaheadDistance),
      passTargetId ? 1 : 0,
      passTargetId ? normalized(passOffset - ego.racer.lateral, CONFIG.ROAD.HALF_WIDTH) : 0
    ]
  };
}

/**
 * Create a fixed-shape, versioned observation for a racing NPC.
 * Inputs are snapshots only; no production simulation state is mutated.
 * The vector contains no entity IDs, names, colors, or other identity leakage.
 */
export function createNpcObservation(state) {
  const racer = state?.racer;
  const driver = state?.driver;
  if (!racer?.physics || !driver) throw new TypeError('NPC observation requires racer physics and driver state');
  if (!Number.isFinite(racer.distance) || !Number.isFinite(racer.lateral)) {
    throw new TypeError('NPC observation requires finite racer distance and lateral position');
  }

  const ownHalfWidth = vehicleHalfWidth(racer);
  const ownHalfLength = vehicleHalfLength(racer);
  const usableHalfWidth = Math.max(0.1, CONFIG.ROAD.HALF_WIDTH - ownHalfWidth - 0.25);
  const personality = NPC_PERSONALITIES.includes(racer.aiProfile?.personality)
    ? racer.aiProfile.personality : 'balanced';
  const hasPassCommitment = !!driver.passTargetId && Number.isFinite(driver.passOffset);
  const egoFeatures = [
    normalized(racer.physics.speed, CONFIG.CAR.MAX_SPEED),
    normalized(racer.lateral, CONFIG.ROAD.HALF_WIDTH),
    normalized(racer.physics.lateralVelocity, CONFIG.CAR.MAX_LATERAL_SPEED),
    clamp(finite(racer.physics.steer), -1, 1),
    normalized(finite(driver.targetOffset, racer.lateral), usableHalfWidth),
    normalized(usableHalfWidth, CONFIG.ROAD.HALF_WIDTH),
    normalized(ownHalfWidth, CONFIG.ROAD.HALF_WIDTH),
    normalized(ownHalfLength, CONFIG.NPC.lookaheadSeconds * CONFIG.CAR.MAX_SPEED),
    normalized(state.curvature, CONFIG.ROAD.CURVE_A),
    normalized(racer.aiProfile?.reactionDelay, CONFIG.NPC.lookaheadSeconds),
    hasPassCommitment ? 1 : 0,
    hasPassCommitment ? normalized(driver.passOffset, usableHalfWidth) : 0,
    ...NPC_PERSONALITIES.map(name => name === personality ? 1 : 0)
  ];

  const actors = [];
  for (const item of state.traffic || []) {
    if (item && item.active !== false && item.id !== racer.id) actors.push(actorRecord(item, { racer }, true));
  }
  for (const item of state.racers || []) {
    if (item && item.alive !== false && item.id !== racer.id) actors.push(actorRecord(item, { racer }, false));
  }
  actors.sort((a, b) => a.sortDistance - b.sortDistance ||
    a.tieDistance - b.tieDistance || a.id.localeCompare(b.id));
  if (actors.length > NPC_MAX_OBSTACLES) {
    throw new RangeError('NPC observation actor count exceeds configured capacity: ' + actors.length);
  }

  const obstacleFeatures = actors.map(actor => actor.features);
  while (obstacleFeatures.length < NPC_MAX_OBSTACLES) {
    obstacleFeatures.push(Array(NPC_OBSTACLE_FEATURES.length).fill(0));
  }

  return {
    schemaVersion: NPC_OBSERVATION_SCHEMA_VERSION,
    egoFeatures,
    obstacleFeatures
  };
}

/**
 * Expert labels are kept separate from observations to prevent target leakage.
 * The model predicts a tactical hint and preferred road-relative corridor center;
 * neither is a steering, throttle, or brake command.
 */
export function createNpcExpertAction(plan, usableHalfWidth) {
  const maneuvers = ['follow', 'pass', 'defend', 'yield'];
  if (!plan || !maneuvers.includes(plan.maneuver) ||
      !Number.isFinite(plan.targetOffset) ||
      !Number.isFinite(usableHalfWidth) || usableHalfWidth <= 0) {
    throw new TypeError('NPC expert action requires a valid planner result and usable road width');
  }
  const targetOffsetFraction = plan.targetOffset / usableHalfWidth;
  if (Math.abs(targetOffsetFraction) > 1.001) {
    throw new RangeError('NPC planner target lies outside the legal road-relative range');
  }
  return {
    actionSchemaVersion: 1,
    maneuver: plan.maneuver,
    preferredTargetOffsetFraction: clamp(targetOffsetFraction, -1, 1)
  };
}
