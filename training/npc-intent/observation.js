import {
  createNpcObservation,
  NPC_EGO_FEATURES,
  NPC_MAX_OBSTACLES,
  NPC_OBSTACLE_FEATURES,
  NPC_OBSERVATION_SCHEMA_VERSION
} from '../npc-headless/observation.js';
import { CONFIG } from '../../src/config.js';

export const NPC_TRAFFIC_INTENT_DATASET_VERSION = 4;
export const NPC_TRAFFIC_INTENT_BASELINE_PREDICTOR_VERSION = 1;
export const NPC_TRAFFIC_INTENT_SCHEMA_VERSION = 3;
export const NPC_TRAFFIC_INTENT_EXTRA_EGO_FEATURES = Object.freeze([
  'driverPlanTimerFraction',
  'driverUrgentReplanTimerFraction',
  'driverReactionGainFraction',
  'driverRiskFraction'
]);
export const NPC_TRAFFIC_INTENT_EGO_FEATURES = Object.freeze([
  ...NPC_EGO_FEATURES,
  ...NPC_TRAFFIC_INTENT_EXTRA_EGO_FEATURES
]);
export const NPC_TRAFFIC_INTENT_HORIZONS = Object.freeze([0.5, 1.0, 1.5]);
export const NPC_TRAFFIC_INTENT_DIRECTION_THRESHOLD = 0.65;
export const NPC_TRAFFIC_INTENT_CLASSES = Object.freeze(['stay', 'left', 'right']);
export const NPC_TRAFFIC_INTENT_INPUT_FEATURES =
  NPC_TRAFFIC_INTENT_EGO_FEATURES.length + NPC_MAX_OBSTACLES * NPC_OBSTACLE_FEATURES.length;

const clamp = (value, min, max) => Math.max(min, Math.min(max, value));

const finite = (value, name) => {
  if (!Number.isFinite(value)) throw new TypeError(name + ' must be finite');
  return value;
};

export function createTrafficIntentObservation({ traffic, trafficPool, racers, curvature = 0 } = {}) {
  if (!traffic || traffic.active === false || !traffic.physics || !traffic.driver) {
    throw new TypeError('traffic intent observation requires an active traffic vehicle with physics and driver');
  }
  if (!Array.isArray(trafficPool) || !Array.isArray(racers)) {
    throw new TypeError('traffic intent observation requires traffic and racer collections');
  }
  finite(traffic.z, 'traffic.z');
  finite(traffic.lateral, 'traffic.lateral');
  finite(curvature, 'curvature');

  // Traffic vehicles share the production NPC physics/driver state contract.
  // Reusing the versioned observation builder keeps neighbor ordering and
  // geometry normalization identical to the production planner's inputs.
  const base = createNpcObservation({
    racer: {
      ...traffic,
      distance: traffic.z
    },
    driver: traffic.driver,
    traffic: trafficPool,
    racers,
    curvature
  });
  const driverProfile = traffic.driver.profile || traffic.aiProfile || {};
  const planPeriod = 1 / CONFIG.NPC.replanHz;
  const urgentInterval = CONFIG.NPC.urgentReplanInterval ?? 0.06;
  const extraFeatures = [
    clamp(finite(traffic.driver.planTimer, 'driver.planTimer') / planPeriod, -1, 1),
    clamp(finite(traffic.driver.urgentReplanTimer ?? 0, 'driver.urgentReplanTimer') / urgentInterval, 0, 1),
    clamp(finite(driverProfile.reactionGain ?? 0.22, 'driver.reactionGain') / 0.3, 0, 1),
    clamp(finite(driverProfile.risk ?? traffic.aiProfile?.risk ?? 0.4, 'driver.risk'), 0, 1)
  ];
  return {
    schemaVersion: NPC_TRAFFIC_INTENT_SCHEMA_VERSION,
    baseObservationSchemaVersion: NPC_OBSERVATION_SCHEMA_VERSION,
    egoFeatures: [...base.egoFeatures, ...extraFeatures],
    obstacleFeatures: base.obstacleFeatures
  };
}

export function flattenTrafficIntentObservation(observation) {
  if (!observation || observation.schemaVersion !== NPC_TRAFFIC_INTENT_SCHEMA_VERSION ||
      observation.baseObservationSchemaVersion !== NPC_OBSERVATION_SCHEMA_VERSION ||
      !Array.isArray(observation.egoFeatures) ||
      !Array.isArray(observation.obstacleFeatures)) {
    throw new TypeError('unsupported traffic intent observation schema');
  }
  const features = [...observation.egoFeatures, ...observation.obstacleFeatures.flat()];
  if (features.length !== NPC_TRAFFIC_INTENT_INPUT_FEATURES || features.some(value => !Number.isFinite(value))) {
    throw new RangeError('traffic intent observation has an invalid feature vector');
  }
  return features;
}

export function createTrafficIntentLabels(startLateral, futureLateralByHorizon) {
  finite(startLateral, 'startLateral');
  if (!futureLateralByHorizon || typeof futureLateralByHorizon !== 'object') {
    throw new TypeError('futureLateralByHorizon is required');
  }
  const horizons = {};
  for (const horizon of NPC_TRAFFIC_INTENT_HORIZONS) {
    const key = horizon.toFixed(1);
    const futureLateral = finite(futureLateralByHorizon[key], 'future lateral at ' + key + ' seconds');
    const delta = futureLateral - startLateral;
    horizons[key] = {
      deltaLateral: Number(delta.toFixed(6)),
      deltaLateralFraction: Number((delta / CONFIG.ROAD.HALF_WIDTH).toFixed(6))
    };
  }
  const primaryDelta = horizons['1.0'].deltaLateral;
  const direction = Math.abs(primaryDelta) < NPC_TRAFFIC_INTENT_DIRECTION_THRESHOLD
    ? 'stay'
    : primaryDelta < 0 ? 'left' : 'right';
  return {
    intent: direction,
    intentSchemaVersion: NPC_TRAFFIC_INTENT_SCHEMA_VERSION,
    horizons
  };
}
