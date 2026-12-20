import { CONFIG } from '../config.js';

const clamp = (value, min, max) => Math.max(min, Math.min(max, value));

export class RacePaceGovernor {
  constructor(config = CONFIG.RACE_PACING, maxSpeed = CONFIG.CAR.MAX_SPEED) {
    this.config = config;
    this.maxSpeed = maxSpeed;
    this.referenceAverage = maxSpeed * 0.8;
    this.referenceId = null;
    this.lastUpdate = 0;
    this.filtered = new Map();
    this.racerBuffer = [];
  }

  updateReference(racers, dt, elapsed) {
    const ordered = this.racerBuffer;
    ordered.length = 0;
    let player = null;
    for (const racer of racers) {
      if (!racer.alive) continue;
      ordered.push(racer);
      if (racer.isPlayer) player = racer;
    }
    if (!ordered.length) return;
    if (!player) {
      for (let i = 1; i < ordered.length; i++) {
        const value = ordered[i];
        let j = i - 1;
        while (j >= 0 && ordered[j].distance > value.distance) {
          ordered[j + 1] = ordered[j];
          j--;
        }
        ordered[j + 1] = value;
      }
    }
    const reference = player || ordered[Math.floor(ordered.length / 2)];
    this.referenceId = reference.id;
    const alpha = 1 - Math.exp(-Math.max(0, dt) / this.config.referenceTau);
    this.referenceAverage += (reference.physics.speed - this.referenceAverage) * alpha;
    this.lastUpdate = elapsed;
  }

  gapTerm(npc, reference) {
    const speed = Math.max(1, this.referenceAverage);
    const gapSeconds = (reference.distance - npc.distance) / speed;
    if (gapSeconds >= 0.25) {
      return clamp((gapSeconds - 0.25) / (2.5 - 0.25), 0, 1) * this.config.behindBonus;
    }
    const ahead = -gapSeconds;
    return -clamp((ahead - 1) / (3.5 - 1), 0, 1) * this.config.aheadPenalty;
  }

  targetFor(npc, reference) {
    const minimum = this.maxSpeed * this.config.floorFrac;
    const maximum = Math.min(this.maxSpeed, this.maxSpeed * this.config.capFrac);
    const raw = clamp(
      this.referenceAverage * (1 + npc.aiProfile.skillOffset + this.gapTerm(npc, reference)),
      minimum,
      maximum
    );
    const previous = this.filtered.get(npc.id) ?? clamp(npc.physics.speed, minimum, maximum);
    const alpha = 1 - Math.exp(-(1 / this.config.updateHz) / this.config.filterTau);
    const filtered = previous + (raw - previous) * alpha;
    this.filtered.set(npc.id, filtered);
    return filtered;
  }

  forget(id) {
    this.filtered.delete(id);
  }
}

// Backward-compatible export for older imports; race pacing replaces the former yo-yo boost.
export { RacePaceGovernor as YoYoGovernor };
