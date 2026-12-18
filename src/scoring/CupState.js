import { RULESET } from '../rules/ruleset.js';
import { createRng } from '../rng/mulberry32.js';
import { generateNames } from '../names/names.js';
import { EventBus } from '../events/EventBus.js';

const NPC_LIVERIES = Object.freeze([0x3f9eff, 0xffc247, 0xa579ff, 0x39d99a]);

export class CupState {
  constructor(seed, ruleset = RULESET) {
    this.seed = seed >>> 0;
    this.ruleset = ruleset;
    this.rng = createRng(this.seed ^ 0xC0FFEE);
    this.events = new EventBus();
    this.finished = false;
    this.finalResult = null;
    const names = generateNames(ruleset.racers - 1, this.rng);
    this.racers = [
      { id: 'player', name: 'YOU', isPlayer: true, livery: 0xff315f, style: 0 },
      ...names.map((name, index) => ({
        id: 'npc-' + (index + 1),
        name,
        isPlayer: false,
        livery: NPC_LIVERIES[index % NPC_LIVERIES.length],
        style: (index + 1) % 4,
        skillSeed: this.rng()
      }))
    ];
    this.heats = [];
    this.totals = Object.fromEntries(this.racers.map(racer => [racer.id, 0]));
    this.firstPlaces = Object.fromEntries(this.racers.map(racer => [racer.id, 0]));
    this.lastHeatPlace = Object.fromEntries(this.racers.map(racer => [racer.id, this.ruleset.racers]));
  }

  recordHeat(result) {
    if (this.finished) throw new Error('Cannot add a heat after the cup has finished');
    if (this.heats.length >= this.ruleset.heats) throw new Error('Cup already contains all configured heats');
    if (!result || !Array.isArray(result.order) || result.order.length !== this.ruleset.racers) {
      throw new Error('HeatResult must contain a complete ranking');
    }

    const expectedIds = new Set(this.racers.map(racer => racer.id));
    const seenIds = new Set();
    const seenPlaces = new Set();
    for (const entry of result.order) {
      if (!expectedIds.has(entry.id) || seenIds.has(entry.id)) {
        throw new Error('HeatResult contains an unknown or duplicate racer');
      }
      if (!Number.isInteger(entry.place) || entry.place < 1 || entry.place > this.ruleset.racers ||
          seenPlaces.has(entry.place)) {
        throw new Error('HeatResult places must be unique integers within the configured field');
      }
      seenIds.add(entry.id);
      seenPlaces.add(entry.place);
    }
    if (seenIds.size !== expectedIds.size || seenPlaces.size !== this.ruleset.racers) {
      throw new Error('HeatResult must rank every cup racer exactly once');
    }

    const heatIndex = this.heats.length;
    const points = {};
    for (const entry of result.order) {
      const value = this.ruleset.pointsByPlace[entry.place - 1] || 0;
      points[entry.id] = value;
      this.totals[entry.id] += value;
      if (entry.place === 1) this.firstPlaces[entry.id]++;
      this.lastHeatPlace[entry.id] = entry.place;
    }
    this.heats.push({ heat: heatIndex + 1, result, points });
    return this.getStandings();
  }

  compare(a, b) {
    for (const criterion of this.ruleset.cupTiebreak) {
      if (criterion === 'points' && this.totals[a.id] !== this.totals[b.id]) {
        return this.totals[b.id] - this.totals[a.id];
      }
      if (criterion === 'firstPlaces' && this.firstPlaces[a.id] !== this.firstPlaces[b.id]) {
        return this.firstPlaces[b.id] - this.firstPlaces[a.id];
      }
      if (criterion === 'lastHeatPlace' && this.lastHeatPlace[a.id] !== this.lastHeatPlace[b.id]) {
        return this.lastHeatPlace[a.id] - this.lastHeatPlace[b.id];
      }
    }
    return a.id.localeCompare(b.id);
  }

  getStandings() {
    return this.racers.map(racer => ({
      ...racer,
      heatPoints: this.heats.map(heat => heat.points[racer.id] || 0),
      total: this.totals[racer.id],
      firstPlaces: this.firstPlaces[racer.id],
      lastHeatPlace: this.lastHeatPlace[racer.id]
    })).sort((a, b) => this.compare(a, b));
  }

  getPlayerPlace() {
    return this.getStandings().findIndex(racer => racer.id === 'player') + 1;
  }

  finish() {
    if (this.finished) return this.finalResult;
    if (this.heats.length !== this.ruleset.heats) {
      throw new Error('Cannot finish cup before all configured heats are recorded');
    }
    const standings = this.getStandings();
    this.finalResult = {
      seed: this.seed,
      standings,
      playerPlace: standings.findIndex(racer => racer.id === 'player') + 1,
      heats: this.heats.slice()
    };
    this.finished = true;
    this.events.emit('cupEnd', this.finalResult);
    return this.finalResult;
  }
}
