import {
  createNpcObservation,
  NPC_EGO_FEATURES,
  NPC_MAX_OBSTACLES,
  NPC_OBSTACLE_FEATURES,
  NPC_OBSERVATION_SCHEMA_VERSION
} from '../npc-headless/observation.js';
import { CONFIG } from '../../src/config.js';

export const NPC_TRAFFIC_INTENT_DATASET_VERSION = 1;
export const NPC_TRAFFIC_INTENT_SCHEMA_VERSION = 1;
export const NPC_TRAFFIC_INTENT_HORIZONS = Object.freeze([0.5, 1.0, 1.5]);
export const NPC_TRAFFIC_INTENT_DIRECTION_THRESHOLD = 1.0;
export const NPC_TRAFFIC_INTENT_CLASSES = Object.freeze(['stay', 'left', 'right']);
export const NPC_TRAFFIC_INTENT_INPUT_FEATURES =
  NPC_EGO_FEATURES.length + NPC_MAX_OBSTACLES * NPC_OBSTACLE_FEATURES.length;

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
  return {
    schemaVersion: NPC_TRAFFIC_INTENT_SCHEMA_VERSION,
    baseObservationSchemaVersion: NPC_OBSERVATION_SCHEMA_VERSION,
    egoFeatures: base.egoFeatures,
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
