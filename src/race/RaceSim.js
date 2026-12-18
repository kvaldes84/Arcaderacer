import { CONFIG, assertTimeConfig, DIFFICULTY } from '../config.js';
import { RULESET } from '../rules/ruleset.js';
import { createRng, seededRange, seededInt, shuffleSeeded } from '../rng/mulberry32.js';
import { EventBus } from '../events/EventBus.js';
import { TimeBank } from '../bonus/TimeBank.js';
import { Physics } from '../physics.js';
import { NpcDriver } from '../ai/NpcDriver.js';
import { YoYoGovernor } from '../ai/YoYoGovernor.js';
import { RaceDirector } from './RaceDirector.js';

const clamp = (value, min, max) => Math.max(min, Math.min(max, value));

export class RaceSim {
  constructor({
    seed = 1,
    heat = 1,
    roster = null,
    difficulty = 'NORMAL',
    ruleset = RULESET,
    roadXAt = () => 0
  } = {}) {
    this.seed = seed >>> 0;
    this.heat = heat;
    this.rng = createRng(this.seed);
    this.ruleset = ruleset;
    this.difficulty = DIFFICULTY[difficulty] ? difficulty : 'NORMAL';
    this.difficultySettings = DIFFICULTY[this.difficulty];
    this.timeRules = assertTimeConfig(this.difficulty);
    this.unitsPerMile = CONFIG.TIME.UNITS_PER_MILE;
    this.roadXAt = roadXAt;
    this.events = new EventBus();
    this.bonusLog = [];
    this.clock = 0;
    this.started = false;
    this.finished = false;
    this.result = null;
    this.winnerId = null;
    this.nextMarker = 1;
    this.pickup = null;
    this.pickupSerial = 0;
    this.lastPickupInterval = 0;
    this.pairContactAt = new Map();
    this.governorTimer = 0;
    this.governorTargets = new Map();
    this.racers = this.createRacers(roster);
    this.traffic = this.createTraffic();
    const yoyo = {
      ...CONFIG.YOYO,
      behindBonus: this.difficultySettings.yoyoAmplitude,
      aheadPenalty: this.difficultySettings.yoyoAmplitude
    };
    this.governor = new YoYoGovernor(yoyo);
    this.director = new RaceDirector(this);
  }

  createRacers(roster) {
    const source = roster || [
      { id: 'player', name: 'YOU', isPlayer: true, livery: CONFIG.COLORS.PLAYER, style: 0 },
      ...Array.from({ length: this.ruleset.racers - 1 }, (_, index) => ({
        id: 'npc-' + (index + 1),
        name: 'RACER' + (index + 1),
        isPlayer: false,
        livery: CONFIG.COLORS.NPC[index % CONFIG.COLORS.NPC.length],
        style: index % 3
      }))
    ];
    const grid = shuffleSeeded(source, this.rng);
    return grid.map((entry, slot) => {
      const isPlayer = !!entry.isPlayer;
      const reactionDelay = seededRange(this.rng, 0.15, 0.35);
      const skillOffset = seededRange(this.rng, this.difficultySettings.skillMin, this.difficultySettings.skillMax);
      const risk = clamp(this.difficultySettings.npcRisk + seededRange(this.rng, -0.07, 0.07), 0.2, 0.6);
      const distance = -Math.floor(slot / 2) * 9 - (slot % 2 ? 3 : 0);
      const racer = {
        id: entry.id,
        name: entry.name,
        isPlayer,
        livery: entry.livery,
        style: entry.style || 0,
        aiProfile: isPlayer ? null : {
          reactionDelay,
          skillOffset,
          risk,
          reactionGain: 0.18 + (1 - risk) * 0.08,
          speedGain: 1.2
        },
        distance,
        lateral: slot % 2 ? 4.5 : -4.5,
        alive: true,
        physics: new Physics(),
        timeBank: new TimeBank(entry.id, this.bonusLog),
        pickupCount: 0,
        closeCallCount: 0,
        closeCallsThisInterval: 0,
        closeCallVehicles: new Set(),
        lastCloseCallAt: -Infinity,
        lastContactAt: -Infinity,
        lastTrafficContact: null,
        nextMarker: 1,
        place: null,
        eliminatedAt: null,
        eliminationCause: null,
        eliminationMarker: null,
        previousDistance: distance
      };
      if (!isPlayer) {
        racer.driver = new NpcDriver(racer.aiProfile, this.roadXAt, (slot % 4) * 0.025 + reactionDelay);
      }
      return racer;
    });
  }

  createTraffic() {
    const lanes = CONFIG.TRAFFIC.LANES;
    return Array.from({ length: CONFIG.TRAFFIC.COUNT }, (_, index) => ({
      id: 'traffic-' + index,
      z: seededRange(this.rng, CONFIG.TRAFFIC.SPAWN_MIN, CONFIG.TRAFFIC.SPAWN_MAX),
      prevZ: 0,
      lane: lanes[seededInt(this.rng, 0, lanes.length - 1)],
      speed: seededRange(this.rng, CONFIG.TRAFFIC.MIN_SPEED, CONFIG.TRAFFIC.MAX_SPEED),
      active: true
    }));
  }

  start() {
    if (this.started) return;
    for (const racer of this.racers) racer.timeBank.start(this.timeRules.START_TIME);
    this.started = true;
  }

  aliveRacers() {
    return this.racers.filter(racer => racer.alive);
  }

  getPlayer() {
    return this.racers.find(racer => racer.isPlayer);
  }

  spawnPickup(interval, startDistance) {
    if (interval % CONFIG.TIME.PICKUP_EVERY_NTH_INTERVAL !== 0 || interval === this.lastPickupInterval) return;
    const lanes = CONFIG.TRAFFIC.LANES;
    const laneIndex = seededInt(this.rng, 0, lanes.length - 1);
    const lane = lanes[laneIndex];
    const adjacentLane = lanes[laneIndex === lanes.length - 1 ? laneIndex - 1 : laneIndex + 1];
    const z = startDistance + this.unitsPerMile * CONFIG.TIME.PICKUP_OFFSET_FRAC;
    this.pickup = { id: 'pickup-' + (++this.pickupSerial), interval, z, lane, active: true, collectedBy: null };
    this.lastPickupInterval = interval;

    // Reserve an adjacent-lane traffic car at the pickup so its risk/reward route is always present.
    // Keep the pickup lane clear while reserving an adjacent-lane traffic car for risk/reward.
    const safeLanes = lanes.filter(candidate => candidate !== lane && candidate !== adjacentLane);
    for (let i = 1; i < this.traffic.length; i++) {
      const traffic = this.traffic[i];
      if (Math.abs(traffic.z - z) < 38 && (traffic.lane === lane || traffic.lane === adjacentLane)) {
        traffic.lane = safeLanes[seededInt(this.rng, 0, safeLanes.length - 1)];
      }
    }
    const obstacle = this.traffic[0];
    obstacle.z = z + 24;
    obstacle.prevZ = obstacle.z;
    obstacle.lane = adjacentLane;
    obstacle.speed = Math.max(CONFIG.TRAFFIC.MIN_SPEED, Math.min(CONFIG.TRAFFIC.MAX_SPEED, CONFIG.CAR.MAX_SPEED * 0.72));
    this.events.emit('pickupSpawn', { ...this.pickup });
  }

  updateTraffic(dt) {
    let minDistance = Infinity;
    for (const racer of this.racers) {
      if (racer.alive && racer.distance < minDistance) minDistance = racer.distance;
    }
    if (!Number.isFinite(minDistance)) minDistance = 0;
    for (const traffic of this.traffic) {
      traffic.prevZ = traffic.z;
      traffic.z += traffic.speed * dt;
      if (traffic.z < minDistance - 30) {
        traffic.z = minDistance + seededRange(this.rng, CONFIG.TRAFFIC.SPAWN_MIN, CONFIG.TRAFFIC.SPAWN_MAX);
        traffic.prevZ = traffic.z;
        traffic.lane = CONFIG.TRAFFIC.LANES[seededInt(this.rng, 0, CONFIG.TRAFFIC.LANES.length - 1)];
        traffic.speed = seededRange(this.rng, CONFIG.TRAFFIC.MIN_SPEED, CONFIG.TRAFFIC.MAX_SPEED);
      }
    }
  }

  trafficContact(racer, traffic, previousDistance) {
    const previousGap = traffic.prevZ - previousDistance;
    const currentGap = traffic.z - racer.distance;
    const crossed = previousGap >= 0 && currentGap <= 0;
    const near = Math.abs(currentGap) < CONFIG.TRAFFIC.COLLISION_DISTANCE;
    if (!crossed && !near) return false;
    const racerX = this.roadXAt(racer.distance) + racer.lateral;
    const trafficX = this.roadXAt(traffic.z) + traffic.lane;
    if (Math.abs(racerX - trafficX) >= CONFIG.TRAFFIC.COLLISION_LATERAL) return false;
    if (!racer.physics.collide()) return false;
    racer.lastContactAt = this.clock;
    racer.lastTrafficContact = traffic.id;
    this.events.emit('trafficCollision', {
      racerId: racer.id,
      trafficId: traffic.id,
      distance: racer.distance,
      lateral: racer.lateral
    });
    traffic.z = racer.distance - 8;
    traffic.prevZ = traffic.z;
    return true;
  }

  checkCloseCall(racer, traffic, previousGap) {
    const currentGap = traffic.z - racer.distance;
    const passed = previousGap > 0 && currentGap <= 0;
    if (!passed) return;
    const racerX = this.roadXAt(racer.distance) + racer.lateral;
    const trafficX = this.roadXAt(traffic.z) + traffic.lane;
    const sideGap = Math.abs(racerX - trafficX) - CONFIG.TIME.CAR_WIDTH;
    const maxGap = CONFIG.TIME.CLOSE_CALL_MAX_GAP_CAR_WIDTHS *
      CONFIG.TIME.CAR_WIDTH * (this.difficultySettings.closeCallGap / 0.35);
    const eligible =
      sideGap > 0 &&
      sideGap < maxGap &&
      racer.physics.speed > CONFIG.CAR.MAX_SPEED * CONFIG.TIME.CLOSE_CALL_MIN_SPEED_FRAC &&
      racer.physics.speed > traffic.speed * (1 + CONFIG.TIME.CLOSE_CALL_MIN_SPEED_ADVANTAGE) &&
      Math.abs(racer.lateral) < CONFIG.ROAD.HALF_WIDTH - 1 &&
      this.clock - racer.lastContactAt >= CONFIG.TIME.CLOSE_CALL_CONTACT_LOCKOUT &&
      this.clock - racer.lastCloseCallAt >= CONFIG.TIME.CLOSE_CALL_COOLDOWN &&
      racer.closeCallsThisInterval < CONFIG.TIME.CLOSE_CALL_MAX_PER_INTERVAL &&
      !racer.closeCallVehicles.has(traffic.id);
    if (!eligible) return;
    racer.closeCallVehicles.add(traffic.id);
    racer.lastCloseCallAt = this.clock;
    racer.closeCallsThisInterval++;
    racer.closeCallCount++;
    racer.timeBank.addCloseCall(CONFIG.TIME.CLOSE_CALL_SECONDS, traffic.id);
    this.events.emit('closeCall', {
      racerId: racer.id,
      trafficId: traffic.id,
      seconds: CONFIG.TIME.CLOSE_CALL_SECONDS,
      total: racer.closeCallCount
    });
  }

  checkPickup(racer, previousDistance) {
    const pickup = this.pickup;
    if (!pickup?.active) return;
    const crossed = previousDistance <= pickup.z && racer.distance >= pickup.z;
    if (!crossed || Math.abs(racer.lateral - pickup.lane) > 1.35) return;
    pickup.active = false;
    pickup.collectedBy = racer.id;
    racer.pickupCount++;
    racer.timeBank.addPickup(CONFIG.TIME.PICKUP_SECONDS, pickup.id);
    this.events.emit('pickup', {
      racerId: racer.id,
      pickupId: pickup.id,
      seconds: CONFIG.TIME.PICKUP_SECONDS,
      total: racer.pickupCount,
      x: this.roadXAt(pickup.z) + pickup.lane,
      z: pickup.z
    });
  }

  checkPickupExpiry() {
    if (!this.pickup?.active) return;
    const approaching = this.racers.some(racer => racer.alive && racer.distance <= this.pickup.z);
    if (!approaching) this.pickup.active = false;
  }

  resolveRacerContacts() {
    for (let i = 0; i < this.racers.length; i++) {
      const a = this.racers[i];
      if (!a.alive) continue;
      for (let j = i + 1; j < this.racers.length; j++) {
        const b = this.racers[j];
        if (!b.alive) continue;
        if (Math.abs(a.distance - b.distance) >= CONFIG.TRAFFIC.COLLISION_DISTANCE) continue;
        const xA = this.roadXAt(a.distance) + a.lateral;
        const xB = this.roadXAt(b.distance) + b.lateral;
        if (Math.abs(xA - xB) >= CONFIG.TRAFFIC.COLLISION_LATERAL) continue;
        const key = a.id < b.id ? a.id + '|' + b.id : b.id + '|' + a.id;
        const last = this.pairContactAt.get(key) ?? -Infinity;
        if (this.clock - last < 0.3) continue;
        this.pairContactAt.set(key, this.clock);
        const direction = Math.sign(xA - xB) || (a.id < b.id ? 1 : -1);
        a.physics.addLateralNudge(direction * 2.5);
        b.physics.addLateralNudge(-direction * 2.5);
        a.lastContactAt = this.clock;
        b.lastContactAt = this.clock;
        this.events.emit('racerContact', {
          racerA: a.id, racerB: b.id, x: (xA + xB) * 0.5,
          z: (a.distance + b.distance) * 0.5, nudge: 2.5
        });
      }
    }
  }

  step(dt, playerControls = {}) {
    if (!this.started || this.finished) return this.result;
    this.clock += dt;
    this.governor.updateReference(this.racers, dt, this.clock);
    this.governorTimer -= dt;
    if (this.governorTimer <= 0) {
      const reference = this.governor.referenceId
        ? this.racers.find(item => item.id === this.governor.referenceId && item.alive)
        : null;
      if (reference) {
        for (const racer of this.racers) {
          if (racer.alive && !racer.isPlayer) this.governorTargets.set(racer.id, this.governor.targetFor(racer, reference));
        }
      }
      this.governorTimer += 1 / CONFIG.YOYO.updateHz;
      if (this.governorTimer <= 0) this.governorTimer = 1 / CONFIG.YOYO.updateHz;
    }

    this.updateTraffic(dt);
    for (const racer of this.racers) {
      if (this.finished) break;
      if (!racer.alive) continue;
      racer.previousDistance = racer.distance;
      racer.timeBank.elapse(dt);
      if (racer.timeBank.seconds <= 0) {
        this.director.eliminate(racer, 'TIME', null);
        continue;
      }

      let controls = playerControls;
      if (!racer.isPlayer) {
        const target = this.governorTargets.get(racer.id) ?? CONFIG.CAR.MAX_SPEED * 0.8;
        controls = racer.driver.update(this, racer, dt, target);
      }

      racer.physics.update(dt, controls);
      const previousDistance = racer.distance;
      racer.distance += racer.physics.speed * dt;
      const scoreDelta = (racer.distance - previousDistance) / this.unitsPerMile;
      racer.score = (racer.score || 0) + scoreDelta * 1000;

      for (const traffic of this.traffic) {
        const previousGap = traffic.prevZ - previousDistance;
        const hit = this.trafficContact(racer, traffic, previousDistance);
        if (!hit) this.checkCloseCall(racer, traffic, previousGap);
      }
      this.checkPickup(racer, previousDistance);

      while (racer.alive && !this.finished && racer.distance >= racer.nextMarker * this.unitsPerMile) {
        const marker = racer.nextMarker;
        racer.nextMarker++;
        racer.timeBank.addMarker(this.timeRules.MARKER_BASE_BONUS, marker);
        racer.closeCallsThisInterval = 0;
        this.director.recordCrossing(racer, marker);
      }
    }

    if (!this.finished) this.resolveRacerContacts();
    this.checkPickupExpiry();
    const player = this.getPlayer();
    if (player) this.nextMarker = player.nextMarker;
    else {
      const alive = this.aliveRacers();
      this.nextMarker = alive.length ? Math.min(...alive.map(racer => racer.nextMarker)) : this.nextMarker;
    }
    if (this.racers.every(racer => !racer.alive)) this.director.finish();
    return this.result;
  }

  async fastForward({ maxMsPerSlice = 6 } = {}) {
    if (!this.started) this.start();
    const now = () => (typeof performance !== 'undefined' ? performance.now() : Date.now());
    const stepSeconds = 1 / 30;
    while (!this.finished) {
      const sliceStart = now();
      while (!this.finished && now() - sliceStart < maxMsPerSlice) {
        this.step(stepSeconds, {});
      }
      if (!this.finished) await new Promise(resolve => setTimeout(resolve, 0));
    }
    return this.result;
  }

  determinismSnapshot() {
    return {
      racers: this.racers.map(racer => ({
        id: racer.id,
        distance: Number(racer.distance.toFixed(5)),
        lateral: Number(racer.lateral.toFixed(5)),
        time: Number(racer.timeBank.seconds.toFixed(5)),
        alive: racer.alive,
        place: racer.place,
        closeCalls: racer.closeCallCount,
        pickups: racer.pickupCount
      })),
      traffic: this.traffic.map(car => ({
        id: car.id, z: Number(car.z.toFixed(5)), lane: car.lane, speed: Number(car.speed.toFixed(5))
      })),
      pickup: this.pickup ? { ...this.pickup } : null,
      result: this.result
    };
  }
}
