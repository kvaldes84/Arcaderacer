const clamp = (value, min, max) => Math.max(min, Math.min(max, value));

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
      activations: 0,
      totalDuration: 0,
      collisionExits: 0,
      totalBonusSeconds: 0,
      samples: 0,
      playerActivations: 0,
      npcActivations: 0,
      playerCollisionExits: 0,
      npcCollisionExits: 0,
      playerDuration: 0,
      npcDuration: 0,
      playerBonusSeconds: 0,
      npcBonusSeconds: 0,
      playerFinishPositionTotal: 0,
      npcFinishPositionTotal: 0,
      playerFinishPositionChangeTotal: 0,
      npcFinishPositionChangeTotal: 0,
      playerFinishCount: 0,
      npcFinishCount: 0,
      playerFinishChangeCount: 0,
      npcFinishChangeCount: 0
    };
    this._clock = 0;
    this._racers = [];
    this._racerById = new Map();
    this._racerIndex = new Map();
  }

  createState() {
    return {
      mode: LOCKED_IN_STATE.IDLE,
      pendingBy: null,
      pendingRemaining: 0,
      pendingStartedAt: -Infinity,
      cooldownRemaining: 0,
      cooldownStartedAt: -Infinity,
      qualifiedAfterCooldown: false,
      collisionReentryReady: false,
      passCandidateId: null,
      passCandidateRemaining: 0,
      passCandidateStartedAt: -Infinity,
      bonusPP: 0,
      stepRemaining: this.config.stepSeconds,
      activeDuration: 0,
      decayRemaining: 0,
      totalBonusSeconds: 0,
      debugForced: false,
      breakEvent: false
    };
  }

  setRacers(racers) {
    this._racers = racers;
    this._racerById.clear();
    this._racerIndex.clear();
    for (let i = 0; i < racers.length; i++) {
      this._racerById.set(racers[i].id, racers[i]);
      this._racerIndex.set(racers[i].id, i);
      if (!racers[i].lockedIn) racers[i].lockedIn = this.createState();
    }
  }

  // Race position uses distance first. If two cars are tied, the car that was
  // already ahead on the previous fixed step keeps the lead. Roster order is
  // the final stable tie-break when both previous positions are also equal.
  isAhead(a, b, previous = false) {
    if (!a || !b || a === b) return false;
    const aDistance = previous ? a.previousDistance : a.distance;
    const bDistance = previous ? b.previousDistance : b.distance;
    if (aDistance > bDistance + 1e-9) return true;
    if (aDistance < bDistance - 1e-9) return false;
    if (!previous) {
      const aPrevious = Number.isFinite(a.previousDistance) ? a.previousDistance : aDistance;
      const bPrevious = Number.isFinite(b.previousDistance) ? b.previousDistance : bDistance;
      if (aPrevious > bPrevious + 1e-9) return true;
      if (aPrevious < bPrevious - 1e-9) return false;
    }
    return (this._racerIndex.get(a.id) ?? Infinity) < (this._racerIndex.get(b.id) ?? Infinity);
  }

  directlyAheadRacer(racer) {
    let nearest = null;
    for (let i = 0; i < this._racers.length; i++) {
      const other = this._racers[i];
      if (!other.alive || other === racer || !this.isAhead(other, racer)) continue;
      // Replace the current candidate when it is itself farther ahead.
      if (!nearest || this.isAhead(nearest, other)) nearest = other;
    }
    return nearest;
  }

  currentLeader() {
    let leader = null;
    for (let i = 0; i < this._racers.length; i++) {
      const racer = this._racers[i];
      if (racer.alive && (!leader || this.isAhead(racer, leader))) leader = racer;
    }
    return leader;
  }

  positionFor(racer) {
    let position = 1;
    for (let i = 0; i < this._racers.length; i++) {
      const other = this._racers[i];
      if (other.alive && other !== racer && this.isAhead(other, racer)) position++;
    }
    return position;
  }

  beginGrid(racers, clock = 0) {
    if (this._racers !== racers) this.setRacers(racers);
    this._clock = clock;
    if (!this.config.enabled || !this.config.seedGridPending) return;

    // Anti-stall exception: only the configured last starters get an opening
    // pass candidate. It still requires 0.5 seconds of stable lead, then runs
    // the normal Pending timer and the global five-second race-start grace.
    let last = null;
    let secondLast = null;
    for (let i = 0; i < racers.length; i++) {
      const racer = racers[i];
      if (!racer.alive) continue;
      if (!last || this.isAhead(last, racer)) {
        secondLast = last;
        last = racer;
      } else if (!secondLast || this.isAhead(secondLast, racer)) {
        secondLast = racer;
      }
    }
    const seedCount = Math.min(this.config.gridCatchupCount || 0, secondLast ? 2 : 1);
    for (let rank = 0; rank < seedCount; rank++) {
      const racer = rank === 0 ? last : secondLast;
      if (!racer) continue;
      const ahead = this.directlyAheadRacer(racer);
      if (!ahead) continue;
      const state = racer.lockedIn;
      state.passCandidateId = ahead.id;
      state.passCandidateRemaining = this.config.passConfirmationSeconds;
      state.passCandidateStartedAt = clock;
    }
  }

  clearPassCandidate(state) {
    state.passCandidateId = null;
    state.passCandidateRemaining = 0;
    state.passCandidateStartedAt = -Infinity;
  }

  startPending(state, racerId, clock) {
    state.mode = LOCKED_IN_STATE.PENDING;
    state.pendingBy = racerId;
    state.pendingRemaining = this.config.pendingSeconds;
    state.pendingStartedAt = clock;
    state.bonusPP = 0;
    state.stepRemaining = this.config.stepSeconds;
    state.activeDuration = 0;
    state.totalBonusSeconds = 0;
    state.decayRemaining = 0;
    state.collisionReentryReady = false;
  }

  passed(racer, other, state = racer.lockedIn) {
    if (!state || state.mode === LOCKED_IN_STATE.ACTIVE) return;
    if (state.mode === LOCKED_IN_STATE.PENDING) {
      // If a different rival becomes the car directly ahead during Pending,
      // track that new passer and restart the clean three-second interval.
      if (state.pendingBy !== other.id) {
        state.pendingBy = other.id;
        state.pendingRemaining = this.config.pendingSeconds;
        state.pendingStartedAt = this._clock;
      }
      return;
    }
    if (state.passCandidateId) {
      const current = this.findAliveRacer(state.passCandidateId);
      if (current && this.isAhead(current, racer) && !this.isAhead(current, other)) return;
    }
    state.passCandidateId = other.id;
    state.passCandidateRemaining = this.config.passConfirmationSeconds;
    state.passCandidateStartedAt = this._clock;
  }

  repassed(racer, other, state = racer.lockedIn) {
    if (!state) return;
    if (state.passCandidateId === other.id) this.clearPassCandidate(state);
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
      state.pendingStartedAt = -Infinity;
    }
  }

  activate(racer, state, clock) {
    state.mode = LOCKED_IN_STATE.ACTIVE;
    state.pendingBy = null;
    state.pendingRemaining = 0;
    state.pendingStartedAt = -Infinity;
    state.bonusPP = Math.min(this.capFor(racer), this.config.initialBonusPP);
    state.stepRemaining = this.config.stepSeconds;
    state.activeDuration = 0;
    state.totalBonusSeconds = 0;
    state.decayRemaining = 0;
    state.collisionReentryReady = false;
    state.qualifiedAfterCooldown = false;
    state.debugForced = false;
    this.metrics.activations++;
    if (racer.isPlayer) this.metrics.playerActivations++;
    else this.metrics.npcActivations++;
    racer.lockedInActivatedAt = clock;
    racer.lockedInActivationCount = (racer.lockedInActivationCount || 0) + 1;
    const activationPosition = this.positionFor(racer);
    racer.lockedInActivationPlace = activationPosition;
    racer.lockedInActivationPlaceTotal = (racer.lockedInActivationPlaceTotal || 0) + activationPosition;
    racer.lockedInActivationPlaceSamples = (racer.lockedInActivationPlaceSamples || 0) + 1;
    racer.lockedInWasActive = true;
    racer.lockedInActivationEvent = true;
  }

  collision(racer, state, clock) {
    if (state.mode === LOCKED_IN_STATE.ACTIVE || state.mode === LOCKED_IN_STATE.DECAYING) {
      this.recordSessionMetrics(racer, state);
      this.metrics.collisionExits++;
      if (racer.isPlayer) this.metrics.playerCollisionExits++;
      else this.metrics.npcCollisionExits++;
    }

    const wasActive = state.mode === LOCKED_IN_STATE.ACTIVE || state.mode === LOCKED_IN_STATE.DECAYING;
    state.mode = LOCKED_IN_STATE.COOLDOWN;
    state.pendingBy = null;
    state.pendingRemaining = 0;
    state.pendingStartedAt = -Infinity;
    state.cooldownRemaining = this.config.collisionCooldownSeconds;
    state.cooldownStartedAt = clock;
    state.qualifiedAfterCooldown = false;
    state.collisionReentryReady = false;
    state.bonusPP = 0;
    state.stepRemaining = this.config.stepSeconds;
    state.activeDuration = 0;
    state.decayRemaining = 0;
    state.totalBonusSeconds = 0;
    state.breakEvent = wasActive;
    this.clearPassCandidate(state);
  }

  gapSeconds(racer) {
    const ahead = this.directlyAheadRacer(racer);
    if (!ahead) return Infinity;
    const distance = Math.max(0, ahead.distance - racer.distance);
    const speed = racer.physics?.speed || 0;
    if (speed <= 0) return Infinity;
    return distance / speed;
  }

  gapFactor(gapSeconds) {
    if (!Number.isFinite(gapSeconds) || gapSeconds < 0 ||
        gapSeconds > this.config.catchUpWindowSeconds ||
        gapSeconds <= this.config.gapZeroBonusAtSeconds) return 0;
    return clamp(
      (gapSeconds - this.config.gapZeroBonusAtSeconds) /
      (this.config.gapFullBonusAtSeconds - this.config.gapZeroBonusAtSeconds),
      0, 1
    );
  }

  updatePassCandidates(racers, dt, clock) {
    for (let i = 0; i < racers.length; i++) {
      const racer = racers[i];
      if (!racer.alive) continue;
      const state = racer.lockedIn;
      if (!state.passCandidateId) continue;

      const candidate = this.findAliveRacer(state.passCandidateId);
      if (!candidate || !this.isAhead(candidate, racer)) {
        this.clearPassCandidate(state);
        continue;
      }
      if (state.passCandidateStartedAt !== clock) {
        state.passCandidateRemaining = Math.max(0, state.passCandidateRemaining - dt);
      }
      if (state.passCandidateRemaining > 1e-9) continue;

      const candidateId = state.passCandidateId;
      this.clearPassCandidate(state);
      if (state.mode === LOCKED_IN_STATE.COOLDOWN) {
        state.pendingBy = candidateId;
        state.qualifiedAfterCooldown = true;
      } else if (state.collisionReentryReady) {
        // The six-second collision penalty already replaced the ordinary Pending
        // delay. A confirmed pass after it expires re-enters immediately.
        this.activate(racer, state, clock);
      } else if (state.mode === LOCKED_IN_STATE.DECAYING) {
        this.recordSessionMetrics(racer, state);
        this.startPending(state, candidateId, clock);
      } else if (state.mode === LOCKED_IN_STATE.IDLE) {
        this.startPending(state, candidateId, clock);
      }
    }
  }

  update(racers, dt, clock) {
    if (this._racers !== racers) this.setRacers(racers);
    this._clock = clock;
    if (!this.config.enabled || dt <= 0) return;

    // Collision always wins over every other transition in the same fixed step.
    for (let i = 0; i < racers.length; i++) {
      const racer = racers[i];
      if (!racer.alive) continue;
      if (racer.lockedInCollision) this.collision(racer, racer.lockedIn, clock);
    }

    // Detect changes in race order, not lateral proximity. This preserves a
    // persistent leader when cars are exactly tied at the same track distance.
    for (let i = 0; i < racers.length; i++) {
      const a = racers[i];
      if (!a.alive || a.lockedInCollision) continue;
      for (let j = i + 1; j < racers.length; j++) {
        const b = racers[j];
        if (!b.alive || b.lockedInCollision) continue;
        const aWasAhead = this.isAhead(a, b, true);
        const aIsAhead = this.isAhead(a, b, false);
        if (aWasAhead && !aIsAhead) this.passed(a, b, a.lockedIn);
        else if (!aWasAhead && aIsAhead) this.repassed(a, b, a.lockedIn);
        if (!aWasAhead && aIsAhead) this.passed(b, a, b.lockedIn);
        else if (aWasAhead && !aIsAhead) this.repassed(b, a, b.lockedIn);
      }
    }

    this.updatePassCandidates(racers, dt, clock);
    const leader = this.currentLeader();

    for (let i = 0; i < racers.length; i++) {
      const racer = racers[i];
      if (!racer.alive) continue;
      const state = racer.lockedIn;
      if (state.mode === LOCKED_IN_STATE.COOLDOWN) {
        if (state.cooldownStartedAt !== clock) {
          state.cooldownRemaining = Math.max(0, state.cooldownRemaining - dt);
        }
        if (state.cooldownRemaining <= 1e-9) {
          const passedRacer = this.findAliveRacer(state.pendingBy);
          if (state.qualifiedAfterCooldown && passedRacer && this.isAhead(passedRacer, racer)) {
            this.activate(racer, state, clock);
          } else {
            state.mode = LOCKED_IN_STATE.IDLE;
            state.pendingBy = null;
            state.qualifiedAfterCooldown = false;
            state.collisionReentryReady = true;
          }
        }
        racer.lockedInCollision = false;
        continue;
      }

      if (state.mode === LOCKED_IN_STATE.PENDING) {
        const passedRacer = this.findAliveRacer(state.pendingBy);
        if (!passedRacer || !this.isAhead(passedRacer, racer)) {
          state.mode = LOCKED_IN_STATE.IDLE;
          state.pendingBy = null;
          state.pendingRemaining = 0;
          state.pendingStartedAt = -Infinity;
          continue;
        }
        if (state.pendingStartedAt !== clock) {
          state.pendingRemaining = Math.max(0, state.pendingRemaining - dt);
        }
        if (state.pendingRemaining <= 1e-9 && clock >= this.config.raceStartGraceSeconds) {
          this.activate(racer, state, clock);
        }
      } else if (state.mode === LOCKED_IN_STATE.ACTIVE) {
        // First place never receives the speed bonus. Start the configured decay
        // before evaluating gap scaling or stacking.
        if (racer === leader) {
          state.mode = LOCKED_IN_STATE.DECAYING;
          state.decayRemaining = 0;
        } else {
          state.activeDuration += dt;
          const gap = this.gapSeconds(racer);
          if (gap > this.config.catchUpWindowSeconds) {
            // Outside six seconds, discard stored charge to prevent sandbag farming.
            state.bonusPP = 0;
            state.stepRemaining = this.config.stepSeconds;
          } else {
            state.totalBonusSeconds += state.bonusPP * this.gapFactor(gap) * dt;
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
        const decayGap = this.gapSeconds(racer);
        state.totalBonusSeconds += state.bonusPP * this.gapFactor(decayGap) * dt;
        state.bonusPP = Math.max(0, state.bonusPP - this.config.decayPPPerSecond * dt);
        if (state.bonusPP <= 1e-9) {
          this.recordSessionMetrics(racer, state);
          state.mode = LOCKED_IN_STATE.IDLE;
          state.pendingBy = null;
          state.pendingRemaining = 0;
          state.bonusPP = 0;
          state.activeDuration = 0;
          state.totalBonusSeconds = 0;
          state.stepRemaining = this.config.stepSeconds;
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
    if (!this.config.enabled || this._clock < this.config.raceStartGraceSeconds ||
        !state || (state.mode !== LOCKED_IN_STATE.ACTIVE && state.mode !== LOCKED_IN_STATE.DECAYING)) return 0;
    return state.bonusPP * this.gapFactor(this.gapSeconds(racer));
  }

  findAliveRacer(id) {
    const racer = this._racerById.get(id);
    return racer && racer.alive ? racer : null;
  }

  force(racerId) {
    if (!this.config.enabled) return false;
    const racer = this.findAliveRacer(racerId);
    if (!racer) return false;
    const state = racer.lockedIn;
    state.mode = LOCKED_IN_STATE.ACTIVE;
    state.pendingBy = null;
    state.pendingRemaining = 0;
    state.collisionReentryReady = false;
    state.bonusPP = Math.min(this.capFor(racer), this.config.initialBonusPP);
    state.stepRemaining = this.config.stepSeconds;
    state.activeDuration = 0;
    state.totalBonusSeconds = 0;
    state.debugForced = true;
    racer.lockedInActivationEvent = true;
    return true;
  }

  reset(racerId) {
    const racer = this.findAliveRacer(racerId);
    if (!racer) return false;
    racer.lockedIn = this.createState();
    racer.lockedInCollision = false;
    racer.lockedInActivationEvent = false;
    return true;
  }

  setEnabled(enabled) {
    this.config.enabled = !!enabled;
    if (!enabled) {
      for (let i = 0; i < (this._racers || []).length; i++) {
        const racer = this._racers[i];
        racer.lockedIn = this.createState();
        racer.lockedInCollision = false;
        racer.lockedInActivationEvent = false;
      }
    }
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

  finalize(racers) {
    for (let i = 0; i < racers.length; i++) {
      const racer = racers[i];
      const state = racer.lockedIn;
      if (state && state.activeDuration > 0) this.recordSessionMetrics(racer, state);
      if (racer.isPlayer) {
        this.metrics.playerFinishPositionTotal += racer.place || racers.length;
        this.metrics.playerFinishCount++;
        if (racer.lockedInActivationPlaceSamples) {
          const activationPosition = racer.lockedInActivationPlaceTotal / racer.lockedInActivationPlaceSamples;
          this.metrics.playerFinishPositionChangeTotal += activationPosition - (racer.place || racers.length);
          this.metrics.playerFinishChangeCount++;
        }
      } else {
        this.metrics.npcFinishPositionTotal += racer.place || racers.length;
        this.metrics.npcFinishCount++;
        if (racer.lockedInActivationPlaceSamples) {
          const activationPosition = racer.lockedInActivationPlaceTotal / racer.lockedInActivationPlaceSamples;
          this.metrics.npcFinishPositionChangeTotal += activationPosition - (racer.place || racers.length);
          this.metrics.npcFinishChangeCount++;
        }
      }
    }
  }

  snapshot() {
    const averageDuration = this.metrics.activations
      ? this.metrics.totalDuration / this.metrics.activations : 0;
    const averageBonus = this.metrics.totalDuration
      ? this.metrics.totalBonusSeconds / this.metrics.totalDuration : 0;
    const group = isPlayer => {
      const activations = isPlayer ? this.metrics.playerActivations : this.metrics.npcActivations;
      const duration = isPlayer ? this.metrics.playerDuration : this.metrics.npcDuration;
      const bonusSeconds = isPlayer ? this.metrics.playerBonusSeconds : this.metrics.npcBonusSeconds;
      const collisionExits = isPlayer ? this.metrics.playerCollisionExits : this.metrics.npcCollisionExits;
      const finishTotal = isPlayer ? this.metrics.playerFinishPositionTotal : this.metrics.npcFinishPositionTotal;
      const finishCount = isPlayer ? this.metrics.playerFinishCount : this.metrics.npcFinishCount;
      const finishChangeTotal = isPlayer ? this.metrics.playerFinishPositionChangeTotal : this.metrics.npcFinishPositionChangeTotal;
      const finishChangeCount = isPlayer ? this.metrics.playerFinishChangeCount : this.metrics.npcFinishChangeCount;
      return {
        activationCount: activations,
        averageDuration: activations ? duration / activations : 0,
        collisionExitRate: activations ? collisionExits / activations : 0,
        averageBonusPP: duration ? bonusSeconds / duration : 0,
        averageFinishPosition: finishCount ? finishTotal / finishCount : null,
        averageFinishPositionChange: finishChangeCount ? finishChangeTotal / finishChangeCount : null
      };
    };
    return { ...this.metrics, averageDuration, averageBonus, player: group(true), npc: group(false) };
  }
}
