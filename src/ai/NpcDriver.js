import { CONFIG, vehicleHalfLength, vehicleHalfWidth } from '../config.js';
import { NpcPlanner } from './NpcPlanner.js';

const clamp = (value, min, max) => Math.max(min, Math.min(max, value));

const hasUrgentLateralThreat = (sim, racer) => {
  const traffic = sim.traffic || [];
  const racers = racer.isTrafficVehicle ? [] : (sim.racers || []);
  const ownHalfWidth = vehicleHalfWidth(racer);
  const ownHalfLength = vehicleHalfLength(racer);
  const longitudinalWindow = CONFIG.NPC.urgentReplanLongitudinal ?? 14;
  const lateralMargin = CONFIG.NPC.urgentReplanLateralMargin ?? 2.4;
  const threatensCurrentPath = other => {
    if (!other || other.id === racer.id || other.alive === false || other.active === false) return false;
    const otherDistance = Number.isFinite(other.distance) ? other.distance : other.z;
    const otherLateral = Number.isFinite(other.lateral) ? other.lateral : other.lane;
    if (!Number.isFinite(otherDistance) || !Number.isFinite(otherLateral)) return false;
    const longitudinalGap = Math.abs(otherDistance - racer.distance);
    if (longitudinalGap > ownHalfLength + vehicleHalfLength(other) + longitudinalWindow) return false;
    const targetOffset = Number.isFinite(other.planningTargetOffset)
      ? other.planningTargetOffset
      : Number.isFinite(other.driver?.targetOffset) ? other.driver.targetOffset : null;
    const lateralVelocity = other.physics?.lateralVelocity || 0;
    const hasCommittedLaneChange = Number.isFinite(targetOffset) &&
      Math.abs(targetOffset - otherLateral) > 0.65;
    const hasLateralMomentum = Math.abs(lateralVelocity) > 0.8;
    if (!hasCommittedLaneChange && !hasLateralMomentum) return false;
    const predictedLateral = Number.isFinite(targetOffset)
      ? targetOffset : otherLateral + lateralVelocity * 0.5;
    const currentGap = Math.abs(otherLateral - racer.lateral);
    const futureGap = Math.abs(predictedLateral - racer.lateral);
    return Math.min(currentGap, futureGap) <
      ownHalfWidth + vehicleHalfWidth(other) + lateralMargin;
  };
  for (const other of traffic) if (threatensCurrentPath(other)) return true;
  if (!racer.isTrafficVehicle) {
    for (const other of racers) if (threatensCurrentPath(other)) return true;
  }
  return false;
};

export class NpcDriver {
  constructor(profile, roadXAt, phase = 0, initialOffset = 0) {
    this.profile = profile;
    this.planner = new NpcPlanner({
      roadXAt,
      risk: profile.risk,
      allowDefense: profile.defensive !== false
    });
    // Hold the assigned grid lane until this driver's staggered first plan is ready.
    this.targetOffset = initialOffset;
    this.planTimer = phase;
    this.urgentReplanTimer = 0;
    this.brake = false;
    this.brakeAmount = 0;
    this.passTargetId = null;
    this.passOffset = null;
    this.lastTargetSpeed = CONFIG.CAR.MAX_SPEED * 0.8;
    this.controls = { steer: 0, throttle: 1, brake: 0, maxSpeed: CONFIG.CAR.MAX_SPEED };
  }

  update(sim, racer, dt, governorTarget, speedLimit = CONFIG.CAR.MAX_SPEED) {
    this.planTimer -= dt;
    this.urgentReplanTimer = Math.max(0, this.urgentReplanTimer - dt);
    if (this.planTimer > 0 && this.urgentReplanTimer <= 0 &&
        hasUrgentLateralThreat(sim, racer)) {
      this.planTimer = 0;
      this.urgentReplanTimer = CONFIG.NPC.urgentReplanInterval ?? 0.06;
    }
    if (this.planTimer <= 0) {
      const curvature = sim.roadXAt(racer.distance + 18) - 2 * sim.roadXAt(racer.distance) + sim.roadXAt(racer.distance - 18);
      const plan = this.planner.plan({
        racer,
        driver: this,
        traffic: sim.traffic,
        racers: sim.racers,
        curvature
      });
      this.targetOffset = plan.targetOffset;
      this.brake = plan.brake;
      this.brakeAmount = plan.brakeAmount ??
        (plan.brake ? CONFIG.NPC.panicBrake : 0);
      this.passTargetId = plan.passTargetId;
      this.passOffset = plan.passOffset;
      if (this.passTargetId) {
        const target = [...sim.traffic, ...sim.racers].find(item => item.id === this.passTargetId);
        const targetDistance = target ? (target.z ?? target.distance) : Infinity;
        if (!target || targetDistance < racer.distance - CONFIG.NPC.passCommitGap) {
          this.passTargetId = null;
          this.passOffset = null;
        }
      }
      this.planTimer += 1 / CONFIG.NPC.replanHz;
      if (this.planTimer <= 0) this.planTimer = 1 / CONFIG.NPC.replanHz;
    }

    const steer = clamp((this.targetOffset - racer.lateral) * this.profile.reactionGain, -1, 1);
    const speedError = governorTarget - racer.physics.speed;
    const desiredAcceleration = clamp(speedError * this.profile.speedGain, -CONFIG.CAR.BRAKING * 0.45, CONFIG.CAR.ACCELERATION);
    let throttle = 1;
    let brake = 0;
    if (desiredAcceleration >= 0) {
      throttle = clamp((desiredAcceleration + CONFIG.CAR.DRAG) / (CONFIG.CAR.ACCELERATION + CONFIG.CAR.DRAG), 0, 1);
    } else {
      throttle = 0;
      brake = clamp((-desiredAcceleration - CONFIG.CAR.DRAG) / CONFIG.CAR.BRAKING, 0, 0.45);
    }
    if (this.brake) {
      // A braking plan must override throttle; brake + full throttle still accelerates.
      throttle = 0;
      brake = Math.max(brake, this.brakeAmount || CONFIG.NPC.panicBrake);
    }
    this.controls.steer = steer;
    this.controls.throttle = throttle;
    this.controls.brake = brake;
    this.controls.maxSpeed = Math.max(0, speedLimit);
    return this.controls;
  }
}
