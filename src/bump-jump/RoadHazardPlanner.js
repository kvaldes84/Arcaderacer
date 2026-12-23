/**
 * Bump & Jump obstacle-road planning primitives.
 *
 * This module is deliberately independent of Track and the shared game loop.
 * It contains only deterministic planning math; rendering and collision
 * integration are added in later, separately gated stages.
 */

const finitePositive = (value, label) => {
  if (!Number.isFinite(value) || value <= 0) {
    throw new RangeError(`${label} must be a finite positive number`);
  }
  return value;
};

export function deriveRoadRuntimeMetrics({
  maxSpeed,
  airTime,
  minJumpSpeed,
  roadWidth,
  carWidth,
  accelerationDistance,
  laneChangeDistance
}) {
  const vMax = finitePositive(maxSpeed, 'maxSpeed');
  const jumpTime = finitePositive(airTime, 'airTime');
  const width = finitePositive(roadWidth, 'roadWidth');
  const vehicleWidth = finitePositive(carWidth, 'carWidth');
  const jMin = Number.isFinite(minJumpSpeed) && minJumpSpeed > 0
    ? minJumpSpeed
    : vMax * 0.69;
  finitePositive(jMin, 'minJumpSpeed');
  const accel = finitePositive(accelerationDistance, 'accelerationDistance');
  const laneChange = finitePositive(laneChangeDistance, 'laneChangeDistance');

  return Object.freeze({
    vMax,
    u: vMax,
    airTime: jumpTime,
    jMin,
    roadWidth: width,
    carWidth: vehicleWidth,
    accelerationDistance: accel,
    laneChangeDistance: laneChange,
    airDistanceAtMaxSpeed: vMax * jumpTime,
    airDistanceAtMinJumpSpeed: jMin * jumpTime,
    rockMinLength: Math.max(2.90 * vMax, 1.05 * vMax * jumpTime),
    rockMaxLength: 5.80 * vMax,
    narrowBridgeMinLength: 2.90 * vMax,
    narrowBridgeMaxLength: 7.20 * vMax,
    narrowBridgeWidth: width * 0.50,
    sideBridgeWidth: Math.max(width * 0.33, vehicleWidth * 1.5),
    takeoffBandDepth: vMax * 0.07,
    rockWarningLead: 3.00 * vMax,
    maxClearLineShiftDistance: Math.max(vMax, 1.5 * laneChange),
    narrowBridgeWarningLead: 2 * vMax,
    washedOutRoadWarningLead: vMax,
    washedOutRoadRunout: 0.5 * vMax,
    takeoffBandDepth: 0.07 * vMax,
    rollingWindow: 145 * vMax,
    jumpCountWindow: 60 * vMax,
    requiredJumpEventWindow: 45 * vMax,
    jumpWarningLead: gap => Math.max(
      vMax * jumpTime - gap + 2.5 * vMax,
      accel
    ),
    jumpRunout: gap => vMax * jumpTime - gap + vMax
  });
}

const ROAD_HAZARD_COOLDOWNS = Object.freeze({
  rockField: 20,
  narrowBridge: 25,
  washedOutRoad: 30,
  washedOutBridge: 60,
  linkedBridgeJumps: 180
});

const ROAD_HAZARD_TIER_DATA = Object.freeze([
  Object.freeze({
    minStage: 1,
    maxStage: 3,
    minSpacingMultiplier: 20,
    maxSpacingMultiplier: 40,
    maxRollingShare: 0.25,
    weights: Object.freeze({
      rockField: 40,
      narrowBridge: 35,
      washedOutRoad: 25,
      washedOutBridge: 0,
      linkedBridgeJumps: 0
    })
  }),
  Object.freeze({
    minStage: 4,
    maxStage: 6,
    minSpacingMultiplier: 14,
    maxSpacingMultiplier: 30,
    maxRollingShare: 0.30,
    weights: Object.freeze({
      rockField: 30,
      narrowBridge: 25,
      washedOutRoad: 30,
      washedOutBridge: 15,
      linkedBridgeJumps: 0
    })
  }),
  Object.freeze({
    minStage: 7,
    maxStage: 10,
    minSpacingMultiplier: 10,
    maxSpacingMultiplier: 24,
    maxRollingShare: 0.35,
    weights: Object.freeze({
      rockField: 25,
      narrowBridge: 20,
      washedOutRoad: 30,
      washedOutBridge: 20,
      linkedBridgeJumps: 5
    })
  })
]);

export function getRoadHazardTier(stage) {
  if (!Number.isFinite(stage)) return null;
  const difficulty = Math.max(1, Math.min(10, Math.floor(stage)));
  const tier = ROAD_HAZARD_TIER_DATA.find(item =>
    difficulty >= item.minStage && difficulty <= item.maxStage
  );
  if (!tier) return null;
  return Object.freeze({
    minSpacingMultiplier: tier.minSpacingMultiplier,
    maxSpacingMultiplier: tier.maxSpacingMultiplier,
    maxRollingShare: tier.maxRollingShare,
    rollingWindowMultiplier: 145,
    weights: tier.weights,
    cooldownMultipliers: ROAD_HAZARD_COOLDOWNS
  });
}

export function createSeededRandom(seed) {
  let state = (Number(seed) >>> 0) || 0x6d2b79f5;
  return function random() {
    state = (state + 0x6d2b79f5) >>> 0;
    let value = state;
    value = Math.imul(value ^ (value >>> 15), value | 1);
    value ^= value + Math.imul(value ^ (value >>> 7), value | 61);
    return ((value ^ (value >>> 14) >>> 0) >>> 0) / 4294967296;
  };
}

export function uniformBetween(random, min, max) {
  if (typeof random !== 'function') throw new TypeError('random must be a function');
  if (!Number.isFinite(min) || !Number.isFinite(max) || max < min) {
    throw new RangeError('invalid uniform range');
  }
  return min + (max - min) * random();
}

export function getJumpGapLimits(metrics, speed, gapFractionMin, gapFractionMax) {
  const safeSpeed = finitePositive(speed, 'speed');
  const airDistance = safeSpeed * metrics.airTime;
  const minGap = airDistance * gapFractionMin;
  const maxGap = airDistance * gapFractionMax;
  const maxGapForOneSecondWindow = airDistance - metrics.jMin;
  return Object.freeze({
    minGap,
    maxGap: Math.min(maxGap, maxGapForOneSecondWindow),
    specifiedMaxGap: maxGap,
    maxGapForOneSecondWindow,
    launchWindowDistance: gap => airDistance - gap,
    launchWindowSeconds: gap => (airDistance - gap) / metrics.jMin,
    valid: gap => Number.isFinite(gap) &&
      gap >= minGap - 1e-8 &&
      gap <= maxGap + 1e-8 &&
      gap <= maxGapForOneSecondWindow + 1e-8
  });
}

export function validateRoadHazardZone(zone, metrics, options = {}) {
  const errors = [];
  if (!zone || typeof zone !== 'object') return ['zone must be an object'];
  const { warningZ, hazardStartZ, hazardEndZ, zoneEndZ } = zone;
  for (const [name, value] of Object.entries({ warningZ, hazardStartZ, hazardEndZ, zoneEndZ })) {
    if (!Number.isFinite(value)) errors.push(`${name} must be finite`);
  }
  if (errors.length) return errors;
  if (!(warningZ < hazardStartZ && hazardStartZ <= hazardEndZ && hazardEndZ <= zoneEndZ)) {
    errors.push('zone positions must be ordered warning → hazard → zone end');
  }
  if (options.markerPositions?.some(z => z >= warningZ && z <= zoneEndZ)) {
    errors.push('mile marker intersects hazard zone');
  }
  if (zone.type === 'rockField') {
    const clearWidth = zone.clearWidth;
    if (!Number.isFinite(clearWidth) || clearWidth < Math.max(metrics.roadWidth * 0.42, metrics.carWidth * 1.5)) {
      errors.push('rock field clear line is too narrow');
    }
    if (hazardEndZ - hazardStartZ < metrics.rockMinLength - 1e-8 ||
        hazardEndZ - hazardStartZ > metrics.rockMaxLength + 1e-8) {
      errors.push('rock field length is outside its legal range');
    }
    if (hazardStartZ - warningZ < metrics.rockWarningLead - 1e-8) {
      errors.push('rock field warning lead is too short');
    }
  }
  if (zone.type === 'narrowBridge') {
    if (Math.abs(zone.bridgeWidth - metrics.narrowBridgeWidth) > 1e-6) {
      errors.push('narrow bridge must be 50% of road width');
    }
    const length = hazardEndZ - hazardStartZ;
    if (length < metrics.narrowBridgeMinLength - 1e-8 ||
        length > metrics.narrowBridgeMaxLength + 1e-8) {
      errors.push('narrow bridge length is outside its legal range');
    }
  }
  if (zone.type === 'washedOutBridge' || zone.type === 'washedOutRoad') {
    const gap = zone.gapEndZ - zone.gapStartZ;
    const fraction = zone.type === 'washedOutBridge'
      ? [0.40, 0.60] : [0.30, 0.50];
    const limits = getJumpGapLimits(metrics, zone.jumpSpeed, ...fraction);
    if (!limits.valid(gap)) errors.push('gap is not legally clearable with a one-second launch window');
    if (zone.type === 'washedOutBridge') {
      if (warningZ > zone.gapStartZ - metrics.jumpWarningLead(gap) + 1e-8) {
        errors.push('jump warning lead is too short');
      }
      if (zoneEndZ < zone.gapEndZ + metrics.jumpRunout(gap) - 1e-8) {
        errors.push('jump runout is too short');
      }
    }
  }
  return errors;
}
