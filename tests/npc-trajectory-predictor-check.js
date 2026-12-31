import assert from 'node:assert/strict';
import { CONFIG, vehicleHalfWidth } from '../src/config.js';
import { createRacerLateralProjector } from '../src/ai/NpcTrajectoryPredictor.js';

const clamp = (value, min, max) => Math.max(min, Math.min(max, value));

function referenceProjector(item) {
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

const actor = {
  id: 'traffic-test',
  lateral: -2.5,
  halfWidth: 1.25,
  vehicleWidth: 2.5,
  physics: { speed: 44, steer: 0.18, lateralVelocity: 0.42, spin: 0.08 },
  driver: { targetOffset: 2.5, profile: { reactionGain: 0.23 } },
  aiProfile: { reactionGain: 0.23 }
};
const original = JSON.stringify(actor);
const expected = referenceProjector(actor);
const actual = createRacerLateralProjector(actor);
for (const time of [0, 0.5, 1.0, 1.5, 2.8]) {
  assert.ok(Math.abs(actual(time) - expected(time)) < 1e-10,
    'extracted projector must preserve the former planner calculation at ' + time + ' seconds');
}
assert.equal(JSON.stringify(actor), original, 'projector must not mutate the source actor');
assert.throws(() => createRacerLateralProjector(actor)(-0.1), /non-negative/);

const fallbackActor = {
  lateral: 0,
  physics: { speed: 20, steer: -0.25, lateralVelocity: -0.1, spin: 0 },
  aiProfile: {}
};
const fallbackExpected = referenceProjector(fallbackActor);
const fallbackActual = createRacerLateralProjector(fallbackActor);
for (const time of [0.5, 1, 1.5]) {
  assert.ok(Math.abs(fallbackActual(time) - fallbackExpected(time)) < 1e-10);
}

console.log('NPC deterministic trajectory predictor parity checks passed.');
