import { CONFIG } from '../config.js';

const clamp = (value, min, max) => Math.max(min, Math.min(max, value));

export class YoYoGovernor {
  constructor(config = CONFIG.YOYO, maxSpeed = CONFIG.CAR.MAX_SPEED) {
    this.config = config;
    this.maxSpeed = maxSpeed;
    this.referenceAverage = maxSpeed * 0.8;
    this.referenceId = null;
    this.lastUpdate = 0;
    this.filtered = new Map();
  }

  updateReference(racers, dt, elapsed) {
    const alive = racers.filter(racer => racer.alive);
    if (!alive.length) return;
    const player = alive.find(racer => racer.isPlayer);
    const ordered = alive.slice().sort((a, b) => a.distance - b.distance);
    const reference = player || ordered[Math.floor(ordered.length / 2)];
    this.referenceId = reference.id;
    const alpha = 1 - Math.exp(-Math.max(0, dt) / this.config.referenceTau);
    this.referenceAverage += (reference.physics.speed - this.referenceAverage) * alpha;
    this.lastUpdate = elapsed;
  }

  gapTerm(npc, reference) {
    const speed = Math.max(1, this.referenceAverage);
    const gapSeconds = (reference.distance - npc.distance) / speed;
    if (gapSeconds >= 0.5) {
      return clamp((gapSeconds - 0.5) / (4 - 0.5), 0, 1) * this.config.behindBonus;
    }
    const ahead = -gapSeconds;
    return -clamp((ahead - 2.5) / (6 - 2.5), 0, 1) * this.config.aheadPenalty;
  }

  targetFor(npc, reference) {
    const raw = clamp(
      this.referenceAverage * (1 + npc.aiProfile.skillOffset + this.gapTerm(npc, reference)),
      this.maxSpeed * this.config.floorFrac,
      this.maxSpeed * this.config.capFrac
    );
    const previous = this.filtered.get(npc.id) ?? npc.physics.speed;
    const alpha = 1 - Math.exp(-0.1 / this.config.filterTau);
    const filtered = previous + (raw - previous) * alpha;
    this.filtered.set(npc.id, filtered);
    return filtered;
  }

  forget(id) {
    this.filtered.delete(id);
  }
}
