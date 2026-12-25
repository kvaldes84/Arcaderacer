import { markerAliveTarget } from '../rules/ruleset.js';

export class RaceDirector {
  constructor(sim) {
    this.sim = sim;
    this.crossings = new Map();
    this.eliminationOrder = [];
    this.outAt = {};
    this.resolving = new Set();
  }

  recordCrossing(racer, marker) {
    let crossed = this.crossings.get(marker);
    if (!crossed) {
      crossed = new Map();
      this.crossings.set(marker, crossed);
    }
    const firstCrossing = crossed.size === 0;
    crossed.set(racer.id, { time: this.sim.clock, distance: racer.distance });
    this.sim.events.emit('markerPassed', {
      racerId: racer.id,
      name: racer.name,
      marker,
      timeBonus: this.sim.timeRules.MARKER_BASE_BONUS,
      timeRemaining: racer.timeBank.seconds
    });
    if (firstCrossing) {
      this.sim.spawnPickup(marker + 1, marker * this.sim.unitsPerMile);
    }
    this.tryResolve(marker);
  }

  tryResolve(marker) {
    if (this.sim.finished || this.resolving.has(marker)) return;
    this.resolving.add(marker);
    try {
      const alive = this.sim.racers.filter(racer => racer.alive);
      if (alive.length === 0) {
        this.finish();
        return;
      }
      const crossed = this.crossings.get(marker) || new Map();
      const trigger = this.sim.ruleset.eliminationTrigger;
      const leaderCrossed = alive.some(racer => crossed.has(racer.id) && racer.distance >= marker * this.sim.unitsPerMile);
      if (trigger === 'LEADER_CROSSES' && !leaderCrossed) return;
      if (trigger === 'LAST_TO_CROSS' && !alive.every(racer => crossed.has(racer.id))) return;

      const target = markerAliveTarget(marker, this.sim.ruleset);
      const removeCount = Math.max(0, alive.length - target);
      if (removeCount) {
        const ordered = alive.slice().sort((a, b) => {
          if (trigger === 'LAST_TO_CROSS') {
            const ta = crossed.get(a.id)?.time ?? Infinity;
            const tb = crossed.get(b.id)?.time ?? Infinity;
            return tb - ta || a.distance - b.distance;
          }
          return a.distance - b.distance;
        });
        for (let i = 0; i < removeCount && !this.sim.finished; i++) {
          this.eliminate(ordered[i], 'MARKER', marker);
        }
      }
      this.sim.events.emit('markerResolved', {
        marker,
        alive: this.sim.racers.filter(racer => racer.alive).length
      });
      const remaining = this.sim.racers.filter(racer => racer.alive).length;
      const finalMarker = this.sim.ruleset.aliveAfterMarker.length;
      if (remaining === 0 || (marker >= finalMarker && remaining <= 1)) this.finish();
    } finally {
      this.resolving.delete(marker);
    }
  }

  eliminate(racer, cause, marker = null) {
    if (!racer || !racer.alive || this.sim.finished) return;
    racer.alive = false;
    racer.eliminatedAt = this.sim.clock;
    racer.eliminationCause = cause;
    racer.eliminationMarker = marker;

    const occupied = new Set(this.eliminationOrder.map(entry => entry.place));
    const open = [];
    for (let place = this.sim.ruleset.racers; place >= 2; place--) {
      if (!occupied.has(place)) open.push(place);
    }
    if (!open.length) open.push(1);
    racer.place = open[0];

    const entry = {
      id: racer.id,
      name: racer.name,
      isPlayer: racer.isPlayer,
      place: racer.place,
      cause,
      marker,
      distance: racer.distance
    };
    this.eliminationOrder.push(entry);
    this.outAt[racer.id] = { cause, marker, place: racer.place };
    this.sim.events.emit('elimination', entry);

    const aliveCount = this.sim.racers.filter(item => item.alive).length;
    if (aliveCount === 0) {
      this.finish();
      return;
    }
    if (this.resolving.size === 0) {
      for (const crossedMarker of this.crossings.keys()) this.tryResolve(crossedMarker);
    }
  }

  finish() {
    if (this.sim.finished) return;
    const alive = this.sim.racers.filter(racer => racer.alive).sort((a, b) => b.distance - a.distance);
    if (alive.length) {
      const winner = alive[0];
      // The heat is finished, but the champion remains the sole living racer in the result state.
      winner.place = 1;
      winner.eliminationCause = 'WIN';
      this.sim.winnerId = winner.id;
      const occupied = new Set(this.eliminationOrder.map(entry => entry.place));
      for (const remaining of alive.slice(1)) {
        const open = [];
        for (let place = this.sim.ruleset.racers; place >= 2; place--) {
          if (!occupied.has(place)) open.push(place);
        }
        remaining.alive = false;
        remaining.place = open[0] || 1;
        remaining.eliminationCause = 'MARKER';
        occupied.add(remaining.place);
        this.eliminationOrder.push({
          id: remaining.id,
          name: remaining.name,
          isPlayer: remaining.isPlayer,
          place: remaining.place,
          cause: 'MARKER',
          marker: this.sim.nextMarker - 1,
          distance: remaining.distance
        });
      }
    }

    this.sim.lockedIn?.finalize(this.sim.racers);
    this.sim.finished = true;
    const order = this.sim.racers.map(racer => ({
      id: racer.id,
      name: racer.name,
      isPlayer: racer.isPlayer,
      place: racer.place || 1,
      cause: racer.eliminationCause || 'TIME',
      marker: racer.eliminationMarker ?? null,
      pickups: racer.pickupCount,
      closeCalls: racer.closeCallCount,
      timeRemaining: racer.timeBank.seconds
    })).sort((a, b) => a.place - b.place);
    this.sim.result = {
      heat: this.sim.heat,
      order,
      outAt: { ...this.outAt },
      bonusLog: this.sim.bonusLog.slice(),
      lockedIn: this.sim.lockedIn?.snapshot() || null,
      lockedInRacers: this.sim.racers.map(racer => ({ id: racer.id, isPlayer: racer.isPlayer, place: racer.place, activations: racer.lockedInActivationCount || 0, activeDuration: racer.lockedIn?.activeDuration || 0, finalBonusPP: racer.lockedIn?.bonusPP || 0 })),
      stats: Object.fromEntries(this.sim.racers.map(racer => [racer.id, {
        pickups: racer.pickupCount,
        closeCalls: racer.closeCallCount
      }])),
      winnerId: this.sim.winnerId
    };
    this.sim.events.emit('lockedInTelemetry', this.sim.result.lockedIn);
    this.sim.events.emit('heatEnd', this.sim.result);
  }
}
