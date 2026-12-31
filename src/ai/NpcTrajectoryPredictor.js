import { CONFIG, vehicleHalfWidth } from '../config.js';

const clamp = (value, min, max) => Math.max(min, Math.min(max, value));

/**
 * Create a deterministic lateral-position projector for one vehicle.
 * The closure advances only newly exposed forecast time, matching the
 * production planner's former inline implementation.
 */
export function createRacerLateralProjector(item) {
  if (!item?.physics || !Number.isFinite(item.lateral)) {
    throw new TypeError('lateral projector requires vehicle physics and a finite lateral position');
  }
  const physics = item.physics;
  const speedRatio = clamp(physics.speed / CONFIG.CAR.MAX_SPEED, 0, 1);
  const response = CONFIG.CAR.LATERAL_RESPONSE;
  const targetOffset = Number.isFinite(item.planningTargetOffset)
    ? item.planningTargetOffset
    : Number.isFinite(item.driver?.targetOffset) ? item.driver.targetOffset : null;
  const reactionGain = item.planningReactionGain ??
    item.aiProfile?.reactionGain ?? item.driver?.profile?.reactionGain ?? 0.22;
  let elapsed = 0;
  let lateral = item.lateral;
  let steer = physics.steer || 0;
  let lateralVelocity = physics.lateralVelocity || 0;
  let spin = physics.spin || 0;
  const lateralLimit = Number.isFinite(item.halfWidth)
    ? CONFIG.ROAD.BARRIER_CENTER - CONFIG.ROAD.BARRIER_THICKNESS / 2 - vehicleHalfWidth(item)
    : CONFIG.ROAD.BARRIER_LIMIT;

  return time => {
    if (!Number.isFinite(time) || time < 0) {
      throw new RangeError('lateral projection time must be a finite non-negative number');
    }
    while (elapsed < time - 1e-9) {
      const step = Math.min(0.08, time - elapsed);
      const steeringTarget = Number.isFinite(targetOffset)
        ? clamp((targetOffset - lateral) * reactionGain, -1, 1) : steer;
      steer += (steeringTarget - steer) * (1 - Math.exp(-8 * step));
      const targetVelocity = clamp(
        steer * CONFIG.CAR.STEERING *
          (1 - speedRatio * (1 - CONFIG.CAR.HIGH_SPEED_STEERING)),
        -CONFIG.CAR.MAX_LATERAL_SPEED, CONFIG.CAR.MAX_LATERAL_SPEED
      );
      lateralVelocity += (targetVelocity - lateralVelocity) *
        (1 - Math.exp(-response * step));
      spin *= Math.exp(-3.5 * step);
      lateral = clamp(lateral + (lateralVelocity + spin) * step,
        -lateralLimit, lateralLimit);
      elapsed += step;
    }
    return lateral;
  };
}
