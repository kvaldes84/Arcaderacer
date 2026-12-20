import { CONFIG } from '../config.js';

const clamp = (value, min, max) => Math.max(min, Math.min(max, value));

export class LockedInSystem {
  constructor({ enabled = false, difficulty = 'NORMAL', events = null } = {}) {
    this.enabled = !!enabled;
    this.difficulty = difficulty;
    this.events = events;
    this.telemetry = {
      player: this.createTelemetry(),
      npc: this.createTelemetry()
    };
    this.finishedRecorded = false;
  }

  createTelemetry() {
    return {
      activationCount: 0,
      durationTotal: 0,
      collisionExits: 0,
      bonusTotal: 0,
      bonusSamples: 0,
      finishPositionTotal: 0,
      finishCount: 0
    };
  }

  initialize(racer) {
    racer.lockedIn = {
      state: 'Idle',
      pendingRemaining: 0,
      cooldownRemaining: 0,
      cooldownPassSeen: false,
      targetId: null,
      activeElapsed: 0,
      modeDuration: 0,
      bonusPP: 0,
      collisionClock: -Infinity
    };
    return racer.lockedIn;
  }

  capFor(racer) {
    if (racer.isPlayer) return CONFIG.LOCKED_IN.playerCapPP;
    return CONFIG.LOCKED_IN.npcCapPP[this.difficulty] ?? CONFIG.LOCKED_IN.npcCapPP.NORMAL;
  }

  enterPending(racer, target, clock) {
    const state = racer.lockedIn;
    if (!state || !this.enabled) return;
    state.state = 'Pending';
    state.pendingRemaining = CONFIG.LOCKED_IN.pendingSeconds;
    state.cooldownRemaining = 0;
    state.cooldownPassSeen = false;
    state.targetId = target.id;
    state.activeElapsed = 0;
    state.modeDuration = 0;
    state.bonusPP = 0;
    this.events?.emit('lockedInPending', { racerId: racer.id, targetId: target.id, clock });
  }

  cancelPending(racer, reason = 'rep passed') {
    const state = racer.lockedIn;
    if (!state || state.state !== 'Pending') return;
    state.state = 'Idle';
    state.pendingRemaining = 0;
    state.targetId = null;
    this.events?.emit('lockedInCancelled', { racerId: racer.id, reason });
  }

  onPass(passer, passed, clock) {
    if (!this.enabled || !passer?.alive || !passed?.alive) return;
    const passerState = passer.lockedIn;
    const passedState = passed.lockedIn;
    if (!passerState || !passedState) return;

    // A pending vehicle cancels its qualification if it re-passes the vehicle
    // that originally passed it.
    if (passerState.state === 'Pending' && passerState.targetId === passed.id) {
      this.cancelPending(passer, 're-passed target');
    } else if (passerState.state === 'Cooldown' && passerState.targetId === passed.id) {
      passerState.cooldownPassSeen = false;
      passerState.targetId = null;
    }

    if (passedState.state === 'Cooldown') {
      // A same-step collision is conservatively excluded: it cannot also count
      // as the fresh pass required to re-enter after the collision penalty.
      if (passedState.collisionClock !== clock) {
        passedState.cooldownPassSeen = true;
        passedState.targetId = passer.id;
      }
      return;
    }
    if (passedState.state === 'Idle') {
      this.enterPending(passed, passer, clock);
    } else if (passedState.state === 'Decaying') {
      // Losing first place after the decay has begun uses the normal pending delay.
      this.enterPending(passed, passer, clock);
    }
  }

  onCollision(racer, clock) {
    if (!this.enabled || !racer?.lockedIn) return;
    const state = racer.lockedIn;
    if (!['Pending', 'Active', 'Decaying'].includes(state.state)) return;
    const wasActive = state.state === 'Active' || state.state === 'Decaying';
    state.state = 'Cooldown';
    state.pendingRemaining = 0;
    state.cooldownRemaining = CONFIG.LOCKED_IN.collisionCooldownSeconds;
    state.cooldownPassSeen = false;
    state.targetId = null;
    state.activeElapsed = 0;
    state.bonusPP = 0;
    state.collisionClock = clock;
    if (wasActive) {\n      const telemetry = this.telemetry[racer.isPlayer ? 'player' : 'npc'];\n      telemetry.collisionExits++;\n      telemetry.durationTotal += state.modeDuration;\n    }
    this.events?.emit('lockedInCollisionExit', { racerId: racer.id, clock });
  }

  nearestAhead(racer, racers) {
    let nearest = null;
    let nearestGap = Infinity;
    for (const other of racers) {
      if (!other.alive || other === racer) continue;
      const gap = other.distance - racer.distance;
      if (gap > 0 && gap < nearestGap) {
        nearest = other;
        nearestGap = gap;
      }
    }
    return nearest;
  }

  gapFactor(gap) {
    const config = CONFIG.LOCKED_IN;
    if (!(gap > config.taperDistance) || gap > config.maxGap) return 0;
    const linear = clamp(
      (gap - config.taperDistance) / (config.maxGap - config.taperDistance),
      0, 1
    );
    return Math.pow(linear, config.taperCurve);
  }

  effectiveBonusPP(racer, racers) {
    if (!this.enabled || !racer?.lockedIn) return 0;
    const state = racer.lockedIn;
    if (state.state !== 'Active' && state.state !== 'Decaying') return 0;
    const ahead = this.nearestAhead(racer, racers);
    if (!ahead) return 0;
    return state.bonusPP * this.gapFactor(ahead.distance - racer.distance);
  }

  speedLimit(racer, racers) {
    if (!this.enabled) return CONFIG.CAR.MAX_SPEED;
    return CONFIG.CAR.MAX_SPEED * (1 + this.effectiveBonusPP(racer, racers) / 100);
  }

  update(racers, dt, clock) {
    if (!this.enabled) return;
    let leader = null;
    for (const racer of racers) {
      if (racer.alive && (!leader || racer.distance > leader.distance)) leader = racer;
    }

    for (const racer of racers) {
      if (!racer.alive) continue;
      const state = racer.lockedIn || this.initialize(racer);
      if (state.state === 'Cooldown') {
        state.cooldownRemaining = Math.max(0, state.cooldownRemaining - dt);
        if (state.cooldownRemaining <= 1e-9) {
          const target = state.targetId
            ? racers.find(item => item.id === state.targetId && item.alive)
            : null;
          if (state.cooldownPassSeen && target && target.distance > racer.distance && racer !== leader) {
            this.activate(racer, clock);
          } else {
            state.state = 'Idle';
            state.cooldownPassSeen = false;
            state.targetId = null;
          }
        }
        continue;
      }

      if (state.state === 'Pending') {
        const target = racers.find(item => item.id === state.targetId && item.alive);
        if (!target || target.distance <= racer.distance || racer === leader) {
          this.cancelPending(racer, 'target no longer ahead');
          continue;
        }
        state.pendingRemaining = Math.max(0, state.pendingRemaining - dt);
        if (state.pendingRemaining <= 1e-9) this.activate(racer, clock);
        continue;
      }

      if (state.state === 'Active') {
        if (racer === leader) {
          state.state = 'Decaying';
          this.events?.emit('lockedInDecaying', { racerId: racer.id, clock });
        } else {
          state.activeElapsed += dt;
          state.modeDuration += dt;
          state.bonusPP = Math.min(
            this.capFor(racer),
            CONFIG.LOCKED_IN.basePP +
              Math.floor((state.activeElapsed + 1e-9) / CONFIG.LOCKED_IN.stepSeconds) *
              CONFIG.LOCKED_IN.stepPP
          );
        }
      } else if (state.state === 'Decaying') {
        state.modeDuration += dt;
        state.bonusPP = Math.max(0, state.bonusPP - CONFIG.LOCKED_IN.decayPPPerSecond * dt);
        if (state.bonusPP <= 1e-9) this.finishMode(racer, 'decayed');
      }
      if (state.state === 'Active' || state.state === 'Decaying') {
        const telemetry = this.telemetry[racer.isPlayer ? 'player' : 'npc'];
        telemetry.bonusTotal += state.bonusPP;
        telemetry.bonusSamples++;
      }
    }
  }

  activate(racer, clock) {
    const state = racer.lockedIn;
    state.state = 'Active';
    state.pendingRemaining = 0;
    state.cooldownRemaining = 0;
    state.cooldownPassSeen = false;
    state.activeElapsed = 0;
    state.modeDuration = 0;
    state.bonusPP = Math.min(this.capFor(racer), CONFIG.LOCKED_IN.basePP);
    const telemetry = this.telemetry[racer.isPlayer ? 'player' : 'npc'];
    telemetry.activationCount++;
    this.events?.emit('lockedInStart', { racerId: racer.id, bonusPP: state.bonusPP, clock });
  }

  finishMode(racer, reason) {
    const state = racer.lockedIn;
    if (!state || (state.state !== 'Active' && state.state !== 'Decaying')) return;
    const telemetry = this.telemetry[racer.isPlayer ? 'player' : 'npc'];
    telemetry.durationTotal += state.modeDuration;
    state.state = 'Idle';
    state.pendingRemaining = 0;
    state.cooldownRemaining = 0;
    state.cooldownPassSeen = false;
    state.targetId = null;
    state.activeElapsed = 0;
    state.modeDuration = 0;
    state.bonusPP = 0;
    this.events?.emit('lockedInEnd', { racerId: racer.id, reason });
  }

  recordFinish(racers) {
    if (!this.enabled || this.finishedRecorded) return;
    this.finishedRecorded = true;
    for (const racer of racers) {
      const telemetry = this.telemetry[racer.isPlayer ? 'player' : 'npc'];
      telemetry.finishPositionTotal += racer.place || racers.length;
      telemetry.finishCount++;
      if (racer.lockedIn && (racer.lockedIn.state === 'Active' || racer.lockedIn.state === 'Decaying')) {
        this.finishMode(racer, 'race-finished');
      }
    }
  }

  telemetrySnapshot() {
    const result = {};
    for (const key of ['player', 'npc']) {
      const item = this.telemetry[key];
      result[key] = {
        activationCount: item.activationCount,
        averageDuration: item.activationCount ? item.durationTotal / item.activationCount : 0,
        collisionExitRate: item.activationCount ? item.collisionExits / item.activationCount : 0,
        averageBonusPP: item.bonusSamples ? item.bonusTotal / item.bonusSamples : 0,
        averageFinishPosition: item.finishCount ? item.finishPositionTotal / item.finishCount : null
      };
    }
    return result;
  }
}
