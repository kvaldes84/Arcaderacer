import { CONFIG } from '../config.js';

const clamp = (value, min, max) => Math.max(min, Math.min(max, value));

export class NpcPlanner {
  constructor({ roadXAt, config = CONFIG.NPC, risk = 0.4 } = {}) {
    this.roadXAt = roadXAt || (() => 0);
    this.config = config;
    this.risk = risk;
  }

  plan(state) {
    const half = CONFIG.ROAD.HALF_WIDTH - 1.35;
    const current = state.racer.lateral;
    const preferred = clamp(-Math.sign(state.curvature || 0) * 0.7, -1.2, 1.2);
    let bestAny = null;
    let bestSafe = null;
    for (let i = 0; i < this.config.candidateCount; i++) {
      const target = -half + (2 * half * i) / (this.config.candidateCount - 1);
      let cost = Math.abs(target - current) * this.config.lateralPenalty;
      cost += Math.abs(target - state.driver.targetOffset) * this.config.hysteresis;
      cost += Math.abs(target - preferred) * this.config.racingLinePenalty;
      let minTtc = Infinity;
      let collision = false;
      for (let step = 1; step <= this.config.lookaheadSteps; step++) {
        const time = (this.config.lookaheadSeconds * step) / this.config.lookaheadSteps;
        const reactionDelay = state.racer.aiProfile?.reactionDelay || 0;
        const activeTime = Math.max(0, time - reactionDelay);
        const blend = Math.min(1, activeTime / (this.config.lookaheadSeconds * 0.45));
        const lateral = current + (target - current) * blend;
        const ownDistance = state.racer.distance + state.racer.physics.speed * time;
        if (Math.abs(lateral) > half) cost += this.config.offroadPenalty;
        const ownX = this.roadXAt(ownDistance) + lateral;
        for (const traffic of state.traffic) {
          const otherZ = traffic.z + traffic.speed * time;
          const longitudinal = otherZ - ownDistance;
          const otherX = this.roadXAt(otherZ) + traffic.lane;
          const side = Math.abs(otherX - ownX);
          if (Math.abs(longitudinal) < this.config.collisionWindow && side < CONFIG.TRAFFIC.COLLISION_LATERAL) {
            collision = true;
            cost += this.config.trafficCollisionPenalty * (1 - Math.abs(longitudinal) / this.config.collisionWindow);
          } else if (Math.abs(longitudinal) < this.config.proximityWindow && side < CONFIG.TRAFFIC.COLLISION_LATERAL + 2.2) {
            cost += (CONFIG.TRAFFIC.COLLISION_LATERAL + 2.2 - side) * this.risk * 5;
          }
          if (longitudinal > 0 && side < CONFIG.TRAFFIC.COLLISION_LATERAL + this.config.ttcLateralMargin) {
            const closing = state.racer.physics.speed - traffic.speed;
            if (closing > 0) minTtc = Math.min(minTtc, time + longitudinal / closing);
          }
        }
        for (const other of state.racers) {
          if (!other.alive || other.id === state.racer.id) continue;
          const otherZ = other.distance + other.physics.speed * time;
          const longitudinal = otherZ - ownDistance;
          const otherX = this.roadXAt(otherZ) + other.lateral;
          const side = Math.abs(otherX - ownX);
          if (Math.abs(longitudinal) < this.config.collisionWindow && side < CONFIG.TRAFFIC.COLLISION_LATERAL) {
            cost += this.config.racerSoftPenalty * (1 - Math.abs(longitudinal) / this.config.collisionWindow);
          } else if (Math.abs(longitudinal) < this.config.proximityWindow && side < CONFIG.TRAFFIC.COLLISION_LATERAL + 2) {
            cost += this.config.racerSoftPenalty * 0.15;
          }
        }
      }
      const safe = !collision && minTtc >= this.config.minTtc;
      const candidate = { targetOffset: target, cost, minTtc };
      if (!bestAny || candidate.cost < bestAny.cost) bestAny = candidate;
      if (safe && (!bestSafe || candidate.cost < bestSafe.cost)) bestSafe = candidate;
    }
    const chosen = bestSafe || bestAny;
    return {
      targetOffset: chosen ? chosen.targetOffset : current,
      brake: !bestSafe,
      minTtc: chosen?.minTtc ?? Infinity
    };
  }
}
