import { CONFIG } from '../config.js';
import { NpcPlanner } from './NpcPlanner.js';

const clamp = (value, min, max) => Math.max(min, Math.min(max, value));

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
    this.brake = false;
    this.brakeAmount = 0;
    this.passTargetId = null;
    this.passOffset = null;
    this.lastTargetSpeed = CONFIG.CAR.MAX_SPEED * 0.8;
    this.controls = { steer: 0, throttle: 1, brake: 0, maxSpeed: CONFIG.CAR.MAX_SPEED };
  }

  update(sim, racer, dt, governorTarget, speedLimit = CONFIG.CAR.MAX_SPEED) {
    this.planTimer -= dt;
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
      // A panic-brake plan must override throttle; brake + full throttle still accelerates.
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
