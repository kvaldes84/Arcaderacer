import { LOCKED_IN_CONFIG } from './config.js';

const STORAGE_KEY = 'neon-run-locked-in-enabled';

export function readLockedInFlag() {
  try {
    const override = new URLSearchParams(location.search).get('lockedIn');
    if (override === '1') return true;
    if (override === '0') return false;
    return localStorage.getItem(STORAGE_KEY) === 'true';
  } catch {
    return false;
  }
}

export function writeLockedInFlag(enabled) {
  const value = !!enabled;
  try { localStorage.setItem(STORAGE_KEY, String(value)); } catch {}
  return value;
}

export class LockedInDebugTools {
  constructor() {
    this.enabled = readLockedInFlag();
    this.states = new Map();
    this.telemetry = {
      activationCount: 0,
      durationTotal: 0,
      collisionExits: 0,
      bonusTotal: 0,
      finishPositionImpact: { player: 0, npc: 0, samples: 0 }
    };
  }

  setEnabled(enabled) {
    this.enabled = writeLockedInFlag(enabled);
    return this.enabled;
  }

  stateFor(racer) {
    let state = this.states.get(racer.id);
    if (!state) {
      state = {
        state: 'Idle', bonus: 0, gapFactor: 0,
        timeToNextStep: LOCKED_IN_CONFIG.stepSeconds,
        debugForced: false
      };
      this.states.set(racer.id, state);
    }
    return state;
  }

  force(racerId) {
    const state = this.states.get(racerId) || {
      state: 'Idle', bonus: 0, gapFactor: 0,
      timeToNextStep: LOCKED_IN_CONFIG.stepSeconds, debugForced: false
    };
    state.state = 'Active';
    state.bonus = LOCKED_IN_CONFIG.bonusStepPP;
    state.gapFactor = 1;
    state.timeToNextStep = LOCKED_IN_CONFIG.stepSeconds;
    state.debugForced = true;
    this.states.set(racerId, state);
    return state;
  }

  reset(racerId) {
    const state = this.states.get(racerId);
    if (!state) return;
    state.state = 'Idle';
    state.bonus = 0;
    state.gapFactor = 0;
    state.timeToNextStep = LOCKED_IN_CONFIG.stepSeconds;
    state.debugForced = false;
  }

  recordActivation() { this.telemetry.activationCount++; }

  recordExit(reason, durationSeconds = 0) {
    if (reason === 'collision') this.telemetry.collisionExits++;
    this.telemetry.durationTotal += Math.max(0, durationSeconds);
  }

  recordBonus(value) { this.telemetry.bonusTotal += Math.max(0, value); }

  recordFinishImpact(isPlayer, positionDelta) {
    const key = isPlayer ? 'player' : 'npc';
    this.telemetry.finishPositionImpact[key] += Number(positionDelta) || 0;
    this.telemetry.finishPositionImpact.samples++;
  }

  snapshot(racerId) {
    return this.states.get(racerId) || null;
  }
}
