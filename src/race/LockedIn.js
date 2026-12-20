const clamp = (value, min, max) => Math.max(min, Math.min(max, value));
const smoothstep = value => value * value * (3 - 2 * value);
export const LOCKED_IN_STATE = Object.freeze({
  IDLE: 'Idle',
  PENDING: 'Pending',
  ACTIVE: 'Active',
  DECAYING: 'Decaying',
  COOLDOWN: 'Cooldown'
});

export class LockedInController {
  constructor(config, npcCap = config.npcCaps.NORMAL) {
    this.config = { ...config };
    this.npcCap = npcCap;
    this.metrics = {
      activations: 0, totalDuration: 0, collisionExits: 0,
      totalBonusSeconds: 0, samples: 0, playerActivations: 0, npcActivations: 0,
      playerCollisionExits: 0, npcCollisionExits: 0,
      playerFinishBonus: 0, npcFinishBonus: 0,
      playerDuration: 0, npcDuration: 0,
      playerBonusSeconds: 0, npcBonusSeconds: 0,
      playerFinishPositionTotal: 0, npcFinishPositionTotal: 0,
      playerFinishCount: 0, npcFinishCount: 0
    };
  }

  recordSessionMetrics(racer, state) {
    const metrics = this.metrics;
    metrics.totalDuration += state.activeDuration;
    metrics.totalBonusSeconds += state.totalBonusSeconds;
    metrics.samples++;
    if (racer.isPlayer) {
      metrics.playerDuration += state.activeDuration;
      metrics.playerBonusSeconds += state.totalBonusSeconds;
    } else {
      metrics.npcDuration += state.activeDuration;
      metrics.npcBonusSeconds += state.totalBonusSeconds;
    }
  }

  beginGrid(racers, clock = 0) {
    // Narrow anti-stall exception: only the last two starters receive an
    // initial Pending period. Everyone else requires a recorded pass.
    this._clock = clock;
    this.setRacers(racers);
    for (let i = 0; i < racers.length; i++) {
      if (!racers[i].lockedIn) racers[i].lockedIn = this.createState();
    }
    if (!this.config.enabled || !this.config.seedGridPending) return;
    let last = null;
    let secondLast = null;
    for (let i = 0; i < racers.length; i++) {
      const racer = racers[i];
      if (!racer.alive) continue;
      if (!last || racer.distance < last.distance) {
        secondLast = last;
        last = racer;
      } else if (!secondLast || racer.distance < secondLast.distance) {
        secondLast = racer;
      }
    }
    const seedCount = Math.min(this.config.gridCatchupCount || 0, secondLast ? 2 : 1);
    for (let rank = 0; rank < seedCount; rank++) {
      const racer = rank === 0 ? last : secondLast;
      if (!racer) continue;
      let target = null;
      for (let i = 0; i < racers.length; i++) {
        const candidate = racers[i];
        if (!candidate.alive || candidate === racer || candidate.distance <= racer.distance) continue;
        if (!target || candidate.distance < target.distance) target = candidate;
      }
      if (!target) continue;
      const state = racer.lockedIn;
      state.mode = LOCKED_IN_STATE.PENDING;
      state.pendingBy = target.id;
      state.pendingRemaining = this.config.pendingSeconds;
      state.pendingStartedAt = clock;
      state.bonusPP = 0;
      state.stepRemaining = this.config.stepSeconds;
    }
  }

  createState() {
    return {
      mode: LOCKED_IN_STATE.IDLE, pendingBy: null, pendingRemaining: 0,
      cooldownRemaining: 0, qualifiedAfterCooldown: false,
      bonusPP: 0, stepRemaining: this.config.stepSeconds,
      activeDuration: 0, decayRemaining: 0, totalBonusSeconds: 0
    };
  }

  activate(racer, state, clock) {
    state.mode = LOCKED_IN_STATE.ACTIVE;
    state.pendingBy = null;
    state.pendingRemaining = 0;
    state.bonusPP = Math.min(this.capFor(racer), this.config.initialBonusPP);
    state.stepRemaining = this.config.stepSeconds;
    state.activeDuration = 0;
    this.metrics.activations++;
    if (racer.isPlayer) this.metrics.playerActivations++;
    else this.metrics.npcActivations++;
    racer.lockedInActivatedAt = clock;
    racer.lockedInActivationCount = (racer.lockedInActivationCount || 0) + 1;
    racer.lockedInActivationPlace = racer.place;
    racer.lockedInFinishBonus = 0;
    racer.lockedInWasActive = true;
    racer.lockedInActivationEvent = true;
  }

  passed(racer, other, state) {
    if (state.mode === LOCKED_IN_STATE.COOLDOWN) {
      state.pendingBy = other.id;
      state.qualifiedAfterCooldown = true;
      return;
    }
    if (state.mode === LOCKED_IN_STATE.ACTIVE) return;
    if (state.mode === LOCKED_IN_STATE.PENDING) {
      // A different rival passing during Pending becomes the re-pass target
      // and restarts the clean three-second interval.
      if (state.pendingBy !== other.id) {
        state.pendingBy = other.id;
        state.pendingRemaining = this.config.pendingSeconds;
        state.pendingStartedAt = this._clock;
      }
      return;
    }
    if (state.mode === LOCKED_IN_STATE.DECAYING) {
      // Losing first place starts the standard three-second re-entry immediately;
      // the previous leader does not have to finish decaying before Pending begins.
      this.recordSessionMetrics(racer, state);
      state.mode = LOCKED_IN_STATE.PENDING;
      state.pendingBy = other.id;
      state.pendingRemaining = this.config.pendingSeconds;
      state.pendingStartedAt = this._clock;
      state.bonusPP = 0;
      state.stepRemaining = this.config.stepSeconds;
      state.activeDuration = 0;
      state.totalBonusSeconds = 0;
      state.decayRemaining = 0;
      return;
    }
    state.mode = LOCKED_IN_STATE.PENDING;
    state.pendingBy = other.id;
    state.pendingRemaining = this.config.pendingSeconds;
    state.pendingStartedAt = this._clock;
    state.bonusPP = 0;
    state.stepRemaining = this.config.stepSeconds;
    state.activeDuration = 0;
  }

  repassed(racer, other, state) {
    if (state.pendingBy !== other.id) return;
    if (state.mode === LOCKED_IN_STATE.COOLDOWN) {
      state.qualifiedAfterCooldown = false;
      state.pendingBy = null;
      return;
    }
    if (state.mode === LOCKED_IN_STATE.DECAYING) {
      state.pendingBy = null;
      return;
    }
    if (state.mode === LOCKED_IN_STATE.PENDING) {
      state.mode = LOCKED_IN_STATE.IDLE;
      state.pendingBy = null;
      state.pendingRemaining = 0;
    }
  }

  collision(racer, state, clock) {
    if (state.mode === LOCKED_IN_STATE.COOLDOWN) {
      // A further impact restarts the six-second penalty from the latest collision.
      state.cooldownRemaining = this.config.collisionCooldownSeconds;
      state.cooldownStartedAt = clock;
      state.qualifiedAfterCooldown = false;
      state.pendingBy = null;
      state.bonusPP = 0;
      state.lastCollisionAt = clock;
      return;
    }
    const wasActive = state.mode === LOCKED_IN_STATE.ACTIVE || state.mode === LOCKED_IN_STATE.DECAYING;
    if (state.mode === LOCKED_IN_STATE.ACTIVE || state.mode === LOCKED_IN_STATE.DECAYING) {
      this.recordSessionMetrics(racer, state);
      this.metrics.collisionExits++;
      if (racer.isPlayer) this.metrics.playerCollisionExits++;
      else this.metrics.npcCollisionExits++;
    }
    state.mode = LOCKED_IN_STATE.COOLDOWN;
    state.pendingBy = null;
    state.pendingRemaining = 0;
    state.cooldownRemaining = this.config.collisionCooldownSeconds;
    state.cooldownStartedAt = clock;
    state.breakEvent = wasActive;
    state.qualifiedAfterCooldown = false;
    state.bonusPP = 0;
    state.stepRemaining = this.config.stepSeconds;
    state.activeDuration = 0;
    state.decayRemaining = 0;
    state.lastCollisionAt = clock;
  }

  nearestAheadGap(racer) {
    let nearestGap = Infinity;
    const lateralWindow = this.config.gapLateralWindow ?? 4;
    const bumperClearance = this.config.bumperClearance || 0;
    const racerLateral = racer.lateral ?? 0;
    for (const other of this._racers || []) {
      if (!other.alive || other === racer || other.distance <= racer.distance) continue;
      if (Math.abs((other.lateral ?? 0) - racerLateral) > lateralWindow) continue;
      const gap = Math.max(0, other.distance - racer.distance - bumperClearance);
      nearestGap = Math.min(nearestGap, gap);
    }
    return nearestGap;
  }

  gapFactor(gap) {
    if (!(gap > 0) || gap > this.config.maxGap) return 0;
    const normalized = clamp(
      (gap - this.config.taperStartGap) /
      Math.max(0.001, this.config.taperFullGap - this.config.taperStartGap),
      0, 1
    );
    return Math.pow(smoothstep(normalized), this.config.taperCurve ?? 1);
  }

  update(racers, dt, clock) {
    if (!this.config.enabled || dt <= 0) return;
    if (this._racers !== racers) this.setRacers(racers);
    this._clock = clock;
    for (let i = 0; i < racers.length; i++) {
      const racer = racers[i];
      if (!racer.alive) continue;
      const state = racer.lockedIn || (racer.lockedIn = this.createState());
      if (racer.lockedInCollision) this.collision(racer, state, clock);
    }

    // Detect order changes once per fixed step. Previous positions are retained by RaceSim.
    for (let i = 0; i < racers.length; i++) {
      const a = racers[i];
      if (!a.alive) continue;
      for (let j = i + 1; j < racers.length; j++) {
        const b = racers[j];
        if (!b.alive || a.lockedInCollision || b.lockedInCollision) continue;
        const before = a.previousDistance - b.previousDistance;
        const after = a.distance - b.distance;
        if (before > 0 && after <= 0) this.passed(a, b, a.lockedIn);
        else if (before < 0 && after >= 0) this.repassed(a, b, a.lockedIn);
        if (before < 0 && after >= 0) this.passed(b, a, b.lockedIn);
        else if (before > 0 && after <= 0) this.repassed(b, a, b.lockedIn);
      }
    }

    let leader = null;
    for (const racer of racers) {
      if (racer.alive && (!leader || racer.distance > leader.distance)) leader = racer;
    }

    for (const racer of racers) {
      if (!racer.alive) continue;
      const state = racer.lockedIn || (racer.lockedIn = this.createState());
      if (state.mode === LOCKED_IN_STATE.COOLDOWN) {
        if (state.cooldownStartedAt !== clock) state.cooldownRemaining = Math.max(0, state.cooldownRemaining - dt);
        if (state.cooldownRemaining <= 1e-9) {
          const passedRacer = this.findAliveRacer(state.pendingBy);
          if (state.qualifiedAfterCooldown && passedRacer && passedRacer.distance > racer.distance) {
            this.activate(racer, state, clock);
          } else {
            state.mode = LOCKED_IN_STATE.IDLE;
            state.pendingBy = null;
          }
          state.qualifiedAfterCooldown = false;
        }
        racer.lockedInCollision = false;
        continue;
      }

      const aheadGap = this.nearestAheadGap(racer);

      if (state.mode === LOCKED_IN_STATE.PENDING) {
        const passedRacer = this.findAliveRacer(state.pendingBy);
        if (!passedRacer || passedRacer.distance <= racer.distance) {
          state.mode = LOCKED_IN_STATE.IDLE;
          state.pendingBy = null;
          state.pendingRemaining = 0;
          continue;
        }
        if (state.pendingStartedAt !== clock) state.pendingRemaining = Math.max(0, state.pendingRemaining - dt);
        if (state.pendingRemaining <= 1e-9) {
          this.activate(racer, state, clock);
        }
      } else if (state.mode === LOCKED_IN_STATE.ACTIVE) {
        if (racer === leader) {
          state.mode = LOCKED_IN_STATE.DECAYING;
          state.decayRemaining = 0;
        } else {
          state.activeDuration += dt;
          if (aheadGap > this.config.maxGap) {
            // Clear stored charge outside the qualifying gap to prevent deliberate sandbagging.
            state.bonusPP = 0;
            state.stepRemaining = this.config.stepSeconds;
          } else {
            state.totalBonusSeconds += state.bonusPP * this.gapFactor(aheadGap) * dt;
            state.stepRemaining -= dt;
            while (state.stepRemaining <= 1e-9) {
              state.bonusPP = Math.min(this.capFor(racer), state.bonusPP + this.config.stepBonusPP);
              state.stepRemaining += this.config.stepSeconds;
            }
          }
        }
      } else if (state.mode === LOCKED_IN_STATE.DECAYING) {
        state.activeDuration += dt;
        state.decayRemaining += dt;
        state.bonusPP = Math.max(0, state.bonusPP - this.config.decayPPPerSecond * dt);
        state.totalBonusSeconds += state.bonusPP * this.gapFactor(aheadGap) * dt;
        if (state.bonusPP <= 1e-9) {
          this.recordSessionMetrics(racer, state);
          state.mode = state.pendingBy ? LOCKED_IN_STATE.PENDING : LOCKED_IN_STATE.IDLE;
          state.pendingRemaining = state.pendingBy ? this.config.pendingSeconds : 0;
          state.bonusPP = 0;
          state.activeDuration = 0;
          state.totalBonusSeconds = 0;
        }
      }
      racer.lockedInCollision = false;
    }
  }

  capFor(racer) {
    return racer.isPlayer ? this.config.playerCapPP : this.npcCap;
  }

  bonusFor(racer) {
    const state = racer.lockedIn;
    if (!this.config.enabled || !state ||
        (state.mode !== LOCKED_IN_STATE.ACTIVE && state.mode !== LOCKED_IN_STATE.DECAYING)) return 0;
    return state.bonusPP * this.gapFactor(this.nearestAheadGap(racer));
  }

  findAliveRacer(id) {
    const racer = this._racerById?.get(id);
    return racer && racer.alive ? racer : null;
  }

  setRacers(racers) {
    this._racers = racers;
    this._racerById = new Map(racers.map(racer => [racer.id, racer]));
  }

  setEnabled(enabled) {
    this.config.enabled = !!enabled;
    if (!enabled) {
      for (const racer of this._racers || []) {
        if (racer.lockedIn) racer.lockedIn = this.createState();
        racer.lockedInCollision = false;
      }
    }
  }

  finalize(racers) {
    for (const racer of racers) {
      const state = racer.lockedIn;
      if (state && state.activeDuration > 0) this.recordSessionMetrics(racer, state);
      if (racer.isPlayer) {
        this.metrics.playerFinishPositionTotal += racer.place || racers.length;
        this.metrics.playerFinishCount++;
      } else {
        this.metrics.npcFinishPositionTotal += racer.place || racers.length;
        this.metrics.npcFinishCount++;
      }
    }
  }

  snapshot() {
    const averageDuration = this.metrics.activations
      ? this.metrics.totalDuration / this.metrics.activations : 0;
    const averageBonus = this.metrics.totalDuration
      ? this.metrics.totalBonusSeconds / this.metrics.totalDuration : 0;
    const group = (isPlayer) => {
      const activations = isPlayer ? this.metrics.playerActivations : this.metrics.npcActivations;
      const duration = isPlayer ? this.metrics.playerDuration : this.metrics.npcDuration;
      const bonusSeconds = isPlayer ? this.metrics.playerBonusSeconds : this.metrics.npcBonusSeconds;
      const collisionExits = isPlayer ? this.metrics.playerCollisionExits : this.metrics.npcCollisionExits;
      const finishTotal = isPlayer ? this.metrics.playerFinishPositionTotal : this.metrics.npcFinishPositionTotal;
      const finishCount = isPlayer ? this.metrics.playerFinishCount : this.metrics.npcFinishCount;
      return {
        activationCount: activations,
        averageDuration: activations ? duration / activations : 0,
        collisionExitRate: activations ? collisionExits / activations : 0,
        averageBonusPP: duration ? bonusSeconds / duration : 0,
        averageFinishPosition: finishCount ? finishTotal / finishCount : null
      };
    };
    return { ...this.metrics, averageDuration, averageBonus, player: group(true), npc: group(false) };
  }
}
