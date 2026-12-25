import { CONFIG } from './config.js';

const clamp = (value, min, max) => Math.max(min, Math.min(max, value));
const damp = (current, target, lambda, dt) => current + (target - current) * (1 - Math.exp(-lambda * dt));

export class Physics {
  constructor() {
    this.speed = 0;
    this.lateral = 0;
    this.steer = 0;
    this.spin = 0;
    this.lateralVelocity = 0;
    this.impactLateralVelocity = 0;
    this.cooldown = 0;
    this.barrierCooldown = 0;
    this.barrierImpactSerial = 0;
    this.result = { ratio: 0, offroad: false };
  }

  reset() {
    this.speed = 0;
    this.lateral = 0;
    this.steer = 0;
    this.spin = 0;
    this.lateralVelocity = 0;
    this.impactLateralVelocity = 0;
    this.cooldown = 0;
    this.barrierCooldown = 0;
    this.barrierImpactSerial = 0;
  }

  collide() {
    if (this.cooldown > 0) return false;
    this.cooldown = 0.9;
    this.speed = Math.max(8, this.speed - CONFIG.CAR.COLLISION_SPEED_LOSS);
    this.spin = (this.lateral >= 0 ? 1 : -1) * CONFIG.CAR.COLLISION_SPIN;
    this.lateral += Math.sign(this.lateral || 1) * 1.4;
    return true;
  }

  addLateralNudge(metersPerSecond) {
    this.lateralVelocity = clamp(this.lateralVelocity + metersPerSecond, -2.5, 2.5);
  }

  update(dt, controls = {}) {
    const c = CONFIG.CAR;
    const target = typeof controls.steer === 'number'
      ? clamp(controls.steer, -1, 1)
      : Number(!!controls.right) - Number(!!controls.left);
    this.steer = damp(this.steer, target, 8, dt);

    const throttle = controls.throttle === undefined ? 1 : clamp(controls.throttle, 0, 1);
    const brake = typeof controls.brake === 'number'
      ? clamp(controls.brake, 0, 1)
      : (controls.brake ? 1 : 0);
    const acceleration = controls.throttle === undefined
      ? c.ACCELERATION
      : c.ACCELERATION * throttle - c.DRAG * (1 - throttle);
    this.speed += (acceleration - c.BRAKING * brake) * dt;
    const speedLimit = Number.isFinite(controls.maxSpeed)
      ? Math.max(0, controls.maxSpeed)
      : c.MAX_SPEED;
    this.speed = clamp(this.speed, 0, speedLimit);

    const ratio = clamp(this.speed / c.MAX_SPEED, 0, 1);
    const vehicleHalfWidth = Number.isFinite(controls.vehicleHalfWidth)
      ? Math.max(0.5, controls.vehicleHalfWidth) : null;
    const roadEdgeLimit = CONFIG.ROAD.HALF_WIDTH - (vehicleHalfWidth ?? 0.5);
    if (Math.abs(this.lateral) > roadEdgeLimit) {
      this.speed = Math.max(8, this.speed - c.OFFROAD_DRAG * dt);
    }
    // Steering commands lateral speed; grip controls how quickly the car builds or
    // sheds that speed. This adds predictable weight transfer without changing the
    // arcade steering envelope at normal racing speeds.
    const requestedLateralSpeed = this.steer * c.STEERING *
      (1 - ratio * (1 - c.HIGH_SPEED_STEERING));
    const targetLateralSpeed = clamp(requestedLateralSpeed,
      -c.MAX_LATERAL_SPEED, c.MAX_LATERAL_SPEED);
    this.lateralVelocity = damp(
      this.lateralVelocity, targetLateralSpeed, c.LATERAL_RESPONSE, dt
    );
    // Bump & Jump uses a separate, slower-decaying knockback component.
    // Normal steering stays responsive while collision momentum persists.
    const impactResponse = Number.isFinite(controls.impactLateralResponse)
      ? Math.max(0.01, controls.impactLateralResponse)
      : c.LATERAL_RESPONSE;
    this.impactLateralVelocity = damp(
      this.impactLateralVelocity, 0, impactResponse, dt
    );
    this.lateral += (
      this.lateralVelocity + this.impactLateralVelocity + this.spin
    ) * dt;
    this.spin = damp(this.spin, 0, 3.5, dt);
    this.cooldown = Math.max(0, this.cooldown - dt);
    this.barrierCooldown = Math.max(0, this.barrierCooldown - dt);

    const barrierLimit = vehicleHalfWidth === null
      ? CONFIG.ROAD.BARRIER_LIMIT
      : CONFIG.ROAD.BARRIER_CENTER - CONFIG.ROAD.BARRIER_THICKNESS / 2 - vehicleHalfWidth;
    if (Math.abs(this.lateral) > barrierLimit) {
      const side = Math.sign(this.lateral);
      const outwardSpeed = (
        this.lateralVelocity + this.impactLateralVelocity + this.spin
      ) * side;
      this.lateral = side * barrierLimit;
      if (outwardSpeed > 0) {
        // Every barrier rebound produces the existing visual spin response,
        // so it qualifies as a collision even while the speed-penalty timer is active.
        this.barrierImpactSerial++;
        if (this.barrierCooldown <= 0) {
          this.speed = Math.max(8, this.speed - c.BARRIER_IMPACT_SPEED_LOSS);
          this.barrierCooldown = c.BARRIER_IMPACT_COOLDOWN;
        }
        this.lateralVelocity = -side * Math.max(3, Math.abs(outwardSpeed) * 0.35);
        this.impactLateralVelocity = 0;
        this.spin = -side * c.BARRIER_IMPACT_SPIN;
      }
    }

    this.result.ratio = ratio;
    this.result.offroad = Math.abs(this.lateral) > roadEdgeLimit;
    return this.result;
  }
}
