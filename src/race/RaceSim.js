import { CONFIG, assertTimeConfig, DIFFICULTY, getTrafficVehicleSpec, vehicleHalfLength, vehicleHalfWidth } from '../config.js';
import { RULESET } from '../rules/ruleset.js';
import { createRng, seededRange, seededInt, shuffleSeeded } from '../rng/mulberry32.js';
import { EventBus } from '../events/EventBus.js';
import { TimeBank } from '../bonus/TimeBank.js';
import { Physics } from '../physics.js';
import { NpcDriver } from '../ai/NpcDriver.js';
import { RacePaceGovernor } from '../ai/YoYoGovernor.js';
import { RaceDirector } from './RaceDirector.js';
import { LockedInController } from './LockedIn.js';
import { NPC_RACER_VEHICLE_IDS } from '../vehicles/VehicleCatalog.js';

const clamp = (value, min, max) => Math.max(min, Math.min(max, value));

const intervalWithin = (start, end, limit) => {
  const delta = end - start;
  if (Math.abs(delta) < 1e-9) return Math.abs(start) < limit ? [0, 1] : null;
  const a = (-limit - start) / delta;
  const b = (limit - start) / delta;
  const low = Math.max(0, Math.min(a, b));
  const high = Math.min(1, Math.max(a, b));
  return low < high ? [low, high] : null;
};

export class RaceSim {
  constructor({
    seed = 1,
    heat = 1,
    roster = null,
    difficulty = 'NORMAL',
    lockedInEnabled = CONFIG.LOCKED_IN.enabled,
    fullSpeedNpcBaseline = lockedInEnabled,
    ruleset = RULESET,
    roadXAt = () => 0,
    playerVehicleId = 'default',
    playerVehicleBounds = null,
    vehicleBoundsByRacerId = {}
  } = {}) {
    this.seed = seed >>> 0;
    this.heat = heat;
    this.rng = createRng(this.seed);
    this.ruleset = ruleset;
    this.difficulty = DIFFICULTY[difficulty] ? difficulty : 'NORMAL';
    this.difficultySettings = DIFFICULTY[this.difficulty];
    this.lockedInEnabled = !!lockedInEnabled;
    this.fullSpeedNpcBaseline = !!fullSpeedNpcBaseline;
    this.timeRules = assertTimeConfig(this.difficulty);
    this.unitsPerMile = CONFIG.TIME.UNITS_PER_MILE;
    this.roadXAt = roadXAt;
    this.playerVehicleId = playerVehicleId;
    this.playerVehicleBounds = playerVehicleBounds;
    this.vehicleBoundsByRacerId = vehicleBoundsByRacerId || {};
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
    this.pickupCandidates = [];
    this.pairContactAt = new Map();
    this.trafficPairContactAt = new Map();
    this.governorTimer = 0;
    this.governorTargets = new Map();
    this.racers = this.createRacers(roster);
    this.traffic = this.createTraffic();
    // Reusable pre-movement snapshots keep every racing NPC planning against
    // the same fixed-step state instead of observing update-order-dependent data.
    this.racerPlanningSnapshot = this.racers.map(racer => ({
      id: racer.id,
      alive: racer.alive,
      isPlayer: racer.isPlayer,
      distance: racer.distance,
      lateral: racer.lateral,
      halfWidth: vehicleHalfWidth(racer),
      halfLength: vehicleHalfLength(racer),
      planningPassTargetId: racer.driver?.passTargetId ?? null,
      planningPassOffset: Number.isFinite(racer.driver?.passOffset) ? racer.driver.passOffset : null,
      planningTargetOffset: racer.driver?.targetOffset ?? racer.lateral,
      planningReactionGain: racer.driver?.profile?.reactionGain ?? racer.aiProfile?.reactionGain ?? 0.22,
      aiProfile: racer.aiProfile,
      physics: {
        speed: racer.physics.speed,
        steer: racer.physics.steer,
        lateralVelocity: racer.physics.lateralVelocity,
        spin: racer.physics.spin
      }
    }));
    this.npcPlanningView = {
      traffic: this.traffic,
      racers: this.racerPlanningSnapshot,
      roadXAt: this.roadXAt
    };
    const pacingConfig = {
      ...CONFIG.RACE_PACING,
      behindBonus: this.difficultySettings.pacingCatchup,
      aheadPenalty: this.difficultySettings.pacingAheadPenalty
    };
    this.governor = new RacePaceGovernor(pacingConfig);
    this.lockedIn = new LockedInController({ ...CONFIG.LOCKED_IN, enabled: this.lockedInEnabled }, CONFIG.LOCKED_IN.npcCaps[this.difficulty]);
    this.lockedIn.setRacers(this.racers);
    this.playerLockedInControls = { left: false, right: false, brake: false, throttle: undefined, steer: undefined, maxSpeed: CONFIG.CAR.MAX_SPEED };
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
    // Start the player at the back of the grid, with all NPC opponents ahead.
    // NPC order remains seeded and is randomized independently of the player's position.
    const playerEntry = source.find(entry => entry.isPlayer);
    const npcEntries = source.filter(entry => !entry.isPlayer);
    const grid = playerEntry
      ? [...shuffleSeeded(npcEntries, this.rng), playerEntry]
      : shuffleSeeded(source, this.rng);
    return grid.map((entry, slot) => {
      const isPlayer = !!entry.isPlayer;
      // CupState gives each NPC a persistent seed, so personality is stable across all three heats.
      const profileRng = !isPlayer && Number.isFinite(entry.skillSeed)
        ? createRng(Math.floor(entry.skillSeed * 0x100000000) >>> 0)
        : this.rng;
      const reactionDelay = seededRange(profileRng, 0.15, 0.35);
      const skillOffset = seededRange(profileRng, this.difficultySettings.skillMin, this.difficultySettings.skillMax);
      const risk = clamp(this.difficultySettings.npcRisk + seededRange(profileRng, -0.07, 0.07), 0.2, 0.6);
      const personalities = ['cautious', 'balanced', 'aggressive', 'defensive', 'technical', 'opportunistic'];
      const personality = personalities[seededInt(profileRng, 0, personalities.length - 1)];
      const distance = -Math.floor(slot / 2) * 9 - (slot % 2 ? 3 : 0);
      const vehicleModelId = isPlayer ? this.playerVehicleId : (entry.vehicleModelId || NPC_RACER_VEHICLE_IDS[seededInt(profileRng, 0, NPC_RACER_VEHICLE_IDS.length - 1)]);
      const vehicleBounds = isPlayer ? this.playerVehicleBounds : this.vehicleBoundsByRacerId[entry.id];
      const racer = {
        id: entry.id,
        name: entry.name,
        isPlayer,
        livery: entry.livery,
        style: entry.style || 0,
        vehicleModelId,
        halfWidth: vehicleBounds?.halfWidth,
        halfLength: vehicleBounds?.halfLength,
        barrierHalfWidth: vehicleBounds?.barrierHalfWidth,
        bumpHalfWidth: vehicleBounds?.bumpHalfWidth,
        bumpHalfLength: vehicleBounds?.bumpHalfLength,
        vehicleHeight: vehicleBounds?.bumpHeight,
        aiProfile: isPlayer ? null : {
          reactionDelay,
          skillOffset,
          risk,
          personality,
          reactionGain: 0.18 + (1 - risk) * 0.08,
          speedGain: 1.8
        },
        distance,
        lateral: isPlayer ? 0 : (slot % 2 ? 4.5 : -4.5),
        alive: true,
        physics: new Physics(),
        timeBank: new TimeBank(entry.id, this.bonusLog),
        pickupCount: 0,
        closeCallCount: 0,
        closeCallsThisInterval: 0,
        closeCallVehicles: new Set(),
        contactedVehicles: new Set(),
        lastCloseCallAt: -Infinity,
        lastContactAt: -Infinity,
        lastTrafficContact: null,
        nextMarker: 1,
        place: null,
        eliminatedAt: null,
        eliminationCause: null,
        eliminationMarker: null,
        previousDistance: distance,
        previousLateral: isPlayer ? 0 : (slot % 2 ? 4.5 : -4.5),
        lockedIn: null,
        lockedInCollision: false
      };
      // Physics owns lateral movement; initialize it from the grid slot so the rendered
      // racer and collision/planning state begin at the same lateral coordinate.
      racer.physics.lateral = racer.lateral;
      if (!isPlayer) {
        racer.driver = new NpcDriver(racer.aiProfile, this.roadXAt, (slot % 4) * 0.025 + reactionDelay, racer.lateral);
      }
      return racer;
    });
  }

  createTraffic() {
    const lanes = CONFIG.TRAFFIC.LANES;
    return Array.from({ length: CONFIG.TRAFFIC.COUNT }, (_, index) => {
      const vehicleSpec = getTrafficVehicleSpec(index);
      const z = seededRange(this.rng, CONFIG.TRAFFIC.SPAWN_MIN, CONFIG.TRAFFIC.SPAWN_MAX);
      const lane = lanes[seededInt(this.rng, 0, lanes.length - 1)];
      const cruiseSpeed = seededRange(this.rng, CONFIG.TRAFFIC.MIN_SPEED, CONFIG.TRAFFIC.MAX_SPEED);
      const risk = clamp(this.difficultySettings.npcRisk + seededRange(this.rng, -0.07, 0.07), 0.2, 0.6);
      const profile = {
        reactionDelay: seededRange(this.rng, 0.15, 0.35),
        risk,
        personality: 'balanced',
        reactionGain: 0.18 + (1 - risk) * 0.08,
        speedGain: 1.8,
        defensive: false
      };
      const physics = new Physics();
      physics.speed = cruiseSpeed;
      physics.lateral = lane;
      const traffic = {
        id: 'traffic-' + index,
        isTrafficVehicle: true,
        vehicleType: vehicleSpec.id,
        vehicleLength: vehicleSpec.length,
        vehicleWidth: vehicleSpec.width,
        vehicleHeight: vehicleSpec.height,
        halfLength: vehicleSpec.length / 2,
        halfWidth: vehicleSpec.width / 2,
        z,
        prevZ: z,
        prevLane: lane,
        distance: z,
        lateral: lane,
        lane,
        speed: cruiseSpeed,
        cruiseSpeed,
        physics,
        aiProfile: profile,
        driver: null,
        active: true,
        lastContactAt: -Infinity
      };
      traffic.driver = new NpcDriver(
        profile, this.roadXAt, seededRange(this.rng, 0, 0.2), lane
      );
      return traffic;
    });
  }


  refreshNpcPlanningSnapshot() {
    for (let index = 0; index < this.racers.length; index++) {
      const racer = this.racers[index];
      const snapshot = this.racerPlanningSnapshot[index];
      snapshot.alive = racer.alive;
      snapshot.distance = racer.distance;
      snapshot.lateral = racer.lateral;
      snapshot.halfWidth = vehicleHalfWidth(racer);
      snapshot.halfLength = vehicleHalfLength(racer);
      snapshot.planningPassTargetId = racer.driver?.passTargetId ?? null;
      snapshot.planningPassOffset = Number.isFinite(racer.driver?.passOffset)
        ? racer.driver.passOffset : null;
      snapshot.planningTargetOffset = racer.driver?.targetOffset ?? racer.lateral;
      snapshot.planningReactionGain = racer.driver?.profile?.reactionGain ??
        racer.aiProfile?.reactionGain ?? 0.22;
      snapshot.physics.speed = racer.physics.speed;
      snapshot.physics.steer = racer.physics.steer;
      snapshot.physics.lateralVelocity = racer.physics.lateralVelocity;
      snapshot.physics.spin = racer.physics.spin;
    }
  }

  start() {
    if (this.started) return;
    for (const racer of this.racers) racer.timeBank.start(this.timeRules.START_TIME);
    if (this.lockedInEnabled) this.lockedIn.beginGrid(this.racers, this.clock);
    this.started = true;
  }

  aliveRacers() {
    return this.racers.filter(racer => racer.alive);
  }

  getPlayer() {
    return this.racers.find(racer => racer.isPlayer);
  }

  setLockedInEnabled(enabled) {
    this.lockedInEnabled = !!enabled;
    this.fullSpeedNpcBaseline = this.lockedInEnabled;
    this.lockedIn.setEnabled(this.lockedInEnabled);
    if (this.lockedInEnabled && this.started) this.lockedIn.beginGrid(this.racers, this.clock);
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
      if (Math.abs(traffic.z - z) < CONFIG.TIME.PICKUP_CLEAR_RADIUS &&
          (traffic.lane === lane || traffic.lane === adjacentLane)) {
        traffic.lane = safeLanes[seededInt(this.rng, 0, safeLanes.length - 1)];
        traffic.lateral = traffic.lane;
        traffic.physics.lateral = traffic.lane;
        traffic.driver.targetOffset = traffic.lane;
      }
    }
    const obstacle = this.traffic[0];
    if (!obstacle) {
      // A depleted traffic pool must not crash a heat when a pickup interval is reached.
      this.pickup = null;
      return;
    }
    obstacle.z = z + 24;
    obstacle.prevZ = obstacle.z;
    obstacle.distance = obstacle.z;
    obstacle.lane = adjacentLane;
    obstacle.prevLane = adjacentLane;
    obstacle.lateral = adjacentLane;
    obstacle.cruiseSpeed = Math.max(CONFIG.TRAFFIC.MIN_SPEED,
      Math.min(CONFIG.TRAFFIC.MAX_SPEED, CONFIG.CAR.MAX_SPEED * 0.72));
    obstacle.speed = obstacle.cruiseSpeed;
    obstacle.physics.speed = obstacle.speed;
    obstacle.physics.lateral = adjacentLane;
    obstacle.driver.targetOffset = adjacentLane;
    obstacle.driver.passTargetId = null;
    obstacle.driver.passOffset = null;
    obstacle.driver.planTimer = 0;
    this.events.emit('pickupSpawn', { ...this.pickup });
  }

  resetTrafficVehicle(traffic, distance) {
    const lane = CONFIG.TRAFFIC.LANES[seededInt(this.rng, 0, CONFIG.TRAFFIC.LANES.length - 1)];
    const cruiseSpeed = seededRange(this.rng, CONFIG.TRAFFIC.MIN_SPEED, CONFIG.TRAFFIC.MAX_SPEED);
    traffic.z = distance + seededRange(this.rng, CONFIG.TRAFFIC.SPAWN_MIN, CONFIG.TRAFFIC.SPAWN_MAX);
    traffic.prevZ = traffic.z;
    traffic.distance = traffic.z;
    traffic.lane = lane;
    traffic.prevLane = lane;
    traffic.lateral = lane;
    traffic.cruiseSpeed = cruiseSpeed;
    traffic.speed = cruiseSpeed;
    traffic.physics.reset();
    traffic.physics.speed = cruiseSpeed;
    traffic.physics.lateral = lane;
    traffic.driver.targetOffset = lane;
    traffic.driver.planTimer = seededRange(this.rng, 0, 0.2);
    traffic.driver.passTargetId = null;
    traffic.driver.passOffset = null;
    traffic.driver.brake = false;
    traffic.lastContactAt = -Infinity;
  }

  updateTraffic(dt) {
    let leadingDistance = -Infinity;
    for (const racer of this.racers) {
      if (racer.alive && racer.distance > leadingDistance) leadingDistance = racer.distance;
    }
    if (!Number.isFinite(leadingDistance)) leadingDistance = 0;
    const player = this.getPlayer();
    const viewDistance = player?.alive ? player.distance : leadingDistance;

    // Synchronize every traffic vehicle before planning. All drivers therefore
    // inspect the same pre-movement snapshot and cannot react to roster order.
    for (const traffic of this.traffic) {
      if (traffic.z < viewDistance - 30) {
        this.resetTrafficVehicle(traffic, viewDistance);
      }
      traffic.prevZ = traffic.z;
      traffic.prevLane = traffic.lane;
      traffic.distance = traffic.z;
      traffic.lateral = traffic.lane;
      // z/lane/speed remain the public simulation fields; Physics owns movement.
      traffic.physics.speed = traffic.speed;
      traffic.physics.lateral = traffic.lane;
      traffic.planningPassTargetId = traffic.driver?.passTargetId ?? null;
      traffic.planningPassOffset = Number.isFinite(traffic.driver?.passOffset)
        ? traffic.driver.passOffset : null;
      traffic.planningTargetOffset = traffic.driver?.targetOffset ?? traffic.lane;
      traffic.planningReactionGain = traffic.driver?.profile?.reactionGain ??
        traffic.aiProfile?.reactionGain ?? 0.22;
    }

    const controls = new Map();
    for (const traffic of this.traffic) {
      const trafficView = {
        traffic: this.traffic.filter(other => other !== traffic),
        racers: this.racers,
        roadXAt: this.roadXAt
      };
      controls.set(
        traffic.id,
        traffic.driver.update(trafficView, traffic, dt, traffic.cruiseSpeed, traffic.cruiseSpeed)
      );
    }

    // Publish the completed traffic plans as one snapshot for racing NPCs.
    for (const traffic of this.traffic) {
      traffic.planningPassTargetId = traffic.driver?.passTargetId ?? null;
      traffic.planningPassOffset = Number.isFinite(traffic.driver?.passOffset)
        ? traffic.driver.passOffset : null;
      traffic.planningTargetOffset = traffic.driver?.targetOffset ?? traffic.lane;
      traffic.planningReactionGain = traffic.driver?.profile?.reactionGain ??
        traffic.aiProfile?.reactionGain ?? 0.22;
    }

    for (const traffic of this.traffic) {
      const barrierImpactSerial = traffic.physics.barrierImpactSerial;
      traffic.physics.update(dt, {
        ...controls.get(traffic.id), vehicleHalfWidth: traffic.halfWidth
      });
      traffic.speed = traffic.physics.speed;
      traffic.lane = traffic.physics.lateral;
      traffic.lateral = traffic.lane;
      traffic.z += traffic.speed * dt;
      traffic.distance = traffic.z;
      // Traffic has its own fixed desired-speed ceiling. It may brake to follow
      // or avoid another vehicle, then recover to this original cruise speed.
      if (traffic.physics.barrierImpactSerial !== barrierImpactSerial) {
        traffic.lastContactAt = this.clock;
      }
    }
    this.resolveTrafficContacts();
  }

  resolveTrafficContacts() {
    for (let i = 0; i < this.traffic.length; i++) {
      const a = this.traffic[i];
      for (let j = i + 1; j < this.traffic.length; j++) {
        const b = this.traffic[j];
        const previousGap = a.prevZ - b.prevZ;
        const currentGap = a.z - b.z;
        const longitudinalRange = intervalWithin(
          previousGap, currentGap, vehicleHalfLength(a) + vehicleHalfLength(b)
        );
        if (!longitudinalRange) continue;

        // Lanes are road-relative coordinates; world X at different Z values
        // includes the curve itself and is not a true lateral clearance.
        const priorSide = a.prevLane - b.prevLane;
        const currentSide = a.lane - b.lane;
        const sideDelta = currentSide - priorSide;
        const [low, high] = longitudinalRange;
        const contactFraction = Math.abs(sideDelta) < 1e-9
          ? (low + high) * 0.5
          : clamp(-priorSide / sideDelta, low, high);
        const contactSide = priorSide + sideDelta * contactFraction;
        if (Math.abs(contactSide) >= vehicleHalfWidth(a) + vehicleHalfWidth(b)) continue;

        const key = a.id < b.id ? a.id + '|' + b.id : b.id + '|' + a.id;
        const lastContact = this.trafficPairContactAt.get(key) ?? -Infinity;
        if (this.clock - lastContact < CONFIG.NPC.racerContactCooldown) continue;
        this.trafficPairContactAt.set(key, this.clock);

        const impactA = a.physics.collide();
        const impactB = b.physics.collide();
        const direction = Math.sign(contactSide) || (a.id < b.id ? 1 : -1);
        a.physics.addLateralNudge(direction * CONFIG.NPC.racerContactNudge);
        b.physics.addLateralNudge(-direction * CONFIG.NPC.racerContactNudge);
        a.speed = a.physics.speed;
        b.speed = b.physics.speed;
        a.lane = a.physics.lateral;
        b.lane = b.physics.lateral;
        a.lateral = a.lane;
        b.lateral = b.lane;
        a.lastContactAt = this.clock;
        b.lastContactAt = this.clock;
        this.events.emit('trafficVehicleContact', {
          trafficA: a.id, trafficB: b.id,
          distance: (a.z + b.z) * 0.5,
          impactA, impactB
        });
      }
    }
  }

  trafficContact(racer, traffic, previousDistance, previousLateral = racer.lateral) {
    const previousGap = traffic.prevZ - previousDistance;
    const currentGap = traffic.z - racer.distance;
    const longitudinalRange = intervalWithin(
      previousGap, currentGap, vehicleHalfLength(racer) + vehicleHalfLength(traffic)
    );
    if (!longitudinalRange) return false;

    // Find lateral overlap only during the portion of this fixed step in which
    // the two real vehicle envelopes overlap longitudinally.
    const priorTrafficLane = traffic.prevLane ?? traffic.lane;
    // Compare road-relative lateral offsets so the bend does not masquerade as
    // extra lane separation between vehicles at different longitudinal points.
    const priorSide = priorTrafficLane - previousLateral;
    const currentSide = traffic.lane - racer.lateral;
    const sideDelta = currentSide - priorSide;
    const [low, high] = longitudinalRange;
    const contactFraction = Math.abs(sideDelta) < 1e-9
      ? (low + high) * 0.5
      : clamp(-priorSide / sideDelta, low, high);
    const contactSide = priorSide + sideDelta * contactFraction;
    if (Math.abs(contactSide) >= vehicleHalfWidth(racer) + vehicleHalfWidth(traffic)) return false;

    const racerZ = previousDistance + (racer.distance - previousDistance) * contactFraction;
    const racerSide = previousLateral + (racer.lateral - previousLateral) * contactFraction;
    const trafficSide = priorTrafficLane + (traffic.lane - priorTrafficLane) * contactFraction;

    const appliedRacerImpact = racer.physics.collide();
    const appliedTrafficImpact = traffic.physics?.collide() || false;
    const separation = Math.sign(racerSide - trafficSide) || (racer.id < traffic.id ? 1 : -1);
    racer.physics.addLateralNudge(separation * CONFIG.NPC.racerContactNudge);
    traffic.physics?.addLateralNudge(-separation * CONFIG.NPC.racerContactNudge);
    // Any physical touch resets close-call eligibility, even while impact
    // penalties are cooling down. Traffic has no Locked In state of its own.
    racer.lastContactAt = this.clock;
    traffic.lastContactAt = this.clock;
    if (appliedRacerImpact) racer.lockedInCollision = true;
    racer.lastTrafficContact = traffic.id;
    racer.contactedVehicles.add(traffic.id);
    if (traffic.physics) {
      traffic.speed = traffic.physics.speed;
      traffic.lane = traffic.physics.lateral;
      traffic.lateral = traffic.lane;
    }
    if (appliedRacerImpact) {
      this.events.emit('trafficCollision', {
        racerId: racer.id,
        trafficId: traffic.id,
        distance: racerZ,
        lateral: racerSide
      });
    }
    return true;
  }

  checkCloseCall(racer, traffic, previousGap, dt, previousDistance = racer.distance - racer.physics.speed * dt, previousLateral = racer.lateral) {
    const currentGap = traffic.z - racer.distance;
    const gapChange = currentGap - previousGap;
    // A near miss is a pass in either direction: traffic may overtake a stopped
    // player, or the player may overtake traffic.
    const crossingFraction = gapChange !== 0 ? clamp(-previousGap / gapChange, 0, 1) : Infinity;
    const passTime = crossingFraction * dt;
    const passedWithinWindow =
      previousGap * currentGap <= 0 &&
      previousGap !== currentGap &&
      crossingFraction >= 0 &&
      crossingFraction <= 1 &&
      passTime <= CONFIG.TIME.CLOSE_CALL_WINDOW;
    if (!passedWithinWindow) return false;

    const racerSide = previousLateral + (racer.lateral - previousLateral) * crossingFraction;
    const trafficSide = (traffic.prevLane ?? traffic.lane) +
      (traffic.lane - (traffic.prevLane ?? traffic.lane)) * crossingFraction;
    const sideGap = Math.abs(racerSide - trafficSide) -
      vehicleHalfWidth(racer) - vehicleHalfWidth(traffic);
    const eligible =
      sideGap > 0 &&
      sideGap <= CONFIG.TIME.CLOSE_CALL_CLEARANCE &&
      Math.abs(racer.lateral) < CONFIG.ROAD.HALF_WIDTH - 1 &&
      this.clock - racer.lastContactAt >= CONFIG.TIME.CLOSE_CALL_CONTACT_LOCKOUT &&
      this.clock - racer.lastCloseCallAt >= CONFIG.TIME.CLOSE_CALL_COOLDOWN &&
      racer.closeCallsThisInterval < CONFIG.TIME.CLOSE_CALL_MAX_PER_INTERVAL &&
      !racer.closeCallVehicles.has(traffic.id) &&
      !racer.contactedVehicles.has(traffic.id);
    if (!eligible) return false;

    // This is a true positive body-edge gap. Treat it as a near miss, not as a traffic impact.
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
    return true;
  }

  checkPickup(racer, previousDistance, previousLateral) {
    const pickup = this.pickup;
    if (!pickup?.active) return;
    const advance = racer.distance - previousDistance;
    if (advance <= 0 || previousDistance > pickup.z || racer.distance < pickup.z) return;
    const fraction = (pickup.z - previousDistance) / advance;
    const lateralAtPickup = previousLateral + (racer.lateral - previousLateral) * fraction;
    if (Math.abs(lateralAtPickup - pickup.lane) > CONFIG.TIME.PICKUP_LATERAL_TOLERANCE) return;
    // Resolve all touches after racer movement so the earliest crossing wins, independent of roster order.
    this.pickupCandidates.push({ racer, fraction });
  }

  resolvePickupCandidates() {
    const pickup = this.pickup;
    if (!pickup?.active || !this.pickupCandidates.length) return;
    let first = null;
    for (let i = 0; i < this.pickupCandidates.length; i++) {
      const candidate = this.pickupCandidates[i];
      if (candidate.racer.alive && (!first || candidate.fraction < first.fraction)) first = candidate;
    }
    if (!first) return;
    pickup.active = false;
    pickup.collectedBy = first.racer.id;
    first.racer.pickupCount++;
    first.racer.timeBank.addPickup(CONFIG.TIME.PICKUP_SECONDS, pickup.id);
    this.events.emit('pickup', {
      racerId: first.racer.id,
      pickupId: pickup.id,
      seconds: CONFIG.TIME.PICKUP_SECONDS,
      total: first.racer.pickupCount,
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
        // NPC pairs are governed by traffic/racing AI spacing, not physical contact.
        // Preserve the player's collision response against every living opponent.
        if (!a.isPlayer && !b.isPlayer) continue;

        // Resolve contact over the full fixed-step motion, not only at its endpoint.
        // This catches cars that cross between frames while avoiding contacts whose
        // longitudinal and lateral overlap happen at different times.
        const aPreviousDistance = Number.isFinite(a.previousDistance) ? a.previousDistance : a.distance;
        const bPreviousDistance = Number.isFinite(b.previousDistance) ? b.previousDistance : b.distance;
        const aPreviousLateral = Number.isFinite(a.previousLateral) ? a.previousLateral : a.lateral;
        const bPreviousLateral = Number.isFinite(b.previousLateral) ? b.previousLateral : b.lateral;
        const previousLongitudinal = aPreviousDistance - bPreviousDistance;
        const currentLongitudinal = a.distance - b.distance;
        const longitudinalRange = intervalWithin(
          previousLongitudinal, currentLongitudinal, vehicleHalfLength(a) + vehicleHalfLength(b)
        );
        if (!longitudinalRange) continue;

        const previousSide = this.roadXAt(aPreviousDistance) + aPreviousLateral -
          this.roadXAt(bPreviousDistance) - bPreviousLateral;
        const currentSide = this.roadXAt(a.distance) + a.lateral -
          this.roadXAt(b.distance) - b.lateral;
        const sideDelta = currentSide - previousSide;
        const [low, high] = longitudinalRange;
        let contactFraction;
        if (Math.abs(sideDelta) < 1e-9) {
          contactFraction = (low + high) * 0.5;
        } else {
          contactFraction = clamp(-previousSide / sideDelta, low, high);
        }
        const contactSide = previousSide + sideDelta * contactFraction;
        if (Math.abs(contactSide) >= vehicleHalfWidth(a) + vehicleHalfWidth(b)) continue;

        const key = a.id < b.id ? a.id + '|' + b.id : b.id + '|' + a.id;
        const last = this.pairContactAt.get(key) ?? -Infinity;
        if (this.clock - last < CONFIG.NPC.racerContactCooldown) continue;
        this.pairContactAt.set(key, this.clock);
        const direction = Math.sign(contactSide) || (a.id < b.id ? 1 : -1);
        // A clear rear-end contact penalizes the car doing the ramming, not the
        // leading car being hit. Side-by-side contact remains a shared incident.
        const longitudinalGap = previousLongitudinal +
          (currentLongitudinal - previousLongitudinal) * contactFraction;
        const rearRacer = Math.abs(longitudinalGap) > 0.5
          ? (longitudinalGap < 0 ? a : b)
          : null;
        const affected = rearRacer ? [rearRacer] : [a, b];
        const impactA = affected.includes(a) ? a.physics.collide() : false;
        const impactB = affected.includes(b) ? b.physics.collide() : false;
        // Both vehicles were involved in a collision, so both lose Locked In.
        // Rear-end speed loss and lateral impulse still apply only to the rammer.
        a.lockedInCollision = true;
        b.lockedInCollision = true;
        for (const racer of affected) {
          const side = racer === a ? direction : -direction;
          racer.physics.addLateralNudge(side * CONFIG.NPC.racerContactNudge);
          racer.lastContactAt = this.clock;
        }
        const aZ = aPreviousDistance + (a.distance - aPreviousDistance) * contactFraction;
        const bZ = bPreviousDistance + (b.distance - bPreviousDistance) * contactFraction;
        const aLateral = aPreviousLateral + (a.lateral - aPreviousLateral) * contactFraction;
        const bLateral = bPreviousLateral + (b.lateral - bPreviousLateral) * contactFraction;
        const aX = this.roadXAt(aZ) + aLateral;
        const bX = this.roadXAt(bZ) + bLateral;
        this.events.emit('racerContact', {
          racerA: a.id, racerB: b.id, x: (aX + bX) * 0.5,
          z: (aZ + bZ) * 0.5, lateral: (aLateral + bLateral) * 0.5,
          nudge: CONFIG.NPC.racerContactNudge,
          rearRacerId: rearRacer?.id ?? null,
          impactA, impactB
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
      this.governorTimer += 1 / CONFIG.RACE_PACING.updateHz;
      if (this.governorTimer <= 0) this.governorTimer = 1 / CONFIG.RACE_PACING.updateHz;
    }

    this.updateTraffic(dt);
    this.refreshNpcPlanningSnapshot();
    this.pickupCandidates.length = 0;
    for (const racer of this.racers) {
      if (this.finished) break;
      if (!racer.alive) continue;
      racer.previousDistance = racer.distance;
      const previousLateral = racer.lateral;
      racer.previousLateral = previousLateral;
      racer.timeBank.elapse(dt);
      if (racer.timeBank.seconds <= 0) {
        this.director.eliminate(racer, 'TIME', null);
        continue;
      }

      let controls = playerControls;
      if (!racer.isPlayer) {
        const legacyTarget = this.fullSpeedNpcBaseline
          ? CONFIG.CAR.MAX_SPEED
          : this.governorTargets.get(racer.id) ?? CONFIG.CAR.MAX_SPEED;
        const bonusPP = this.lockedInEnabled ? this.lockedIn.bonusFor(racer) : 0;
        // Locked In enables a true 100% NPC baseline, then adds the effective
        // bonus to both target and hard cap. Turning it off restores legacy pacing.
        const speedLimit = this.lockedInEnabled
          ? CONFIG.CAR.MAX_SPEED * (1 + bonusPP / 100)
          : Math.min(CONFIG.CAR.MAX_SPEED, legacyTarget);
        const target = this.lockedInEnabled
          ? Math.min(speedLimit, legacyTarget + CONFIG.CAR.MAX_SPEED * bonusPP / 100)
          : legacyTarget;
        controls = racer.driver.update(this.npcPlanningView, racer, dt, target, speedLimit);
      } else if (this.lockedInEnabled) {
        const playerControlsTarget = this.playerLockedInControls;
        playerControlsTarget.left = !!playerControls.left;
        playerControlsTarget.right = !!playerControls.right;
        playerControlsTarget.brake = playerControls.brake || false;
        playerControlsTarget.throttle = playerControls.throttle;
        playerControlsTarget.steer = playerControls.steer;
        playerControlsTarget.maxSpeed = CONFIG.CAR.MAX_SPEED * (1 + this.lockedIn.bonusFor(racer) / 100);
        controls = playerControlsTarget;
      }

      const barrierImpactSerial = racer.physics.barrierImpactSerial;
      racer.physics.update(dt, {
        ...controls,
        vehicleHalfWidth: racer.barrierHalfWidth ?? CONFIG.CAR.BODY_HALF_WIDTH
      });
      if (racer.physics.barrierImpactSerial !== barrierImpactSerial) racer.lockedInCollision = true;
      // Keep the simulation/render-facing lateral coordinate synchronized with physics.
      racer.lateral = racer.physics.lateral;
      const previousDistance = racer.distance;
      racer.distance += racer.physics.speed * dt;
      const scoreDelta = (racer.distance - previousDistance) / this.unitsPerMile;
      racer.score = (racer.score || 0) + scoreDelta * 1000;

      for (const traffic of this.traffic) {
        const previousGap = traffic.prevZ - previousDistance;
        // Resolve physical overlap first so contact can never be scored as a near miss.
        const contacted = this.trafficContact(racer, traffic, previousDistance, previousLateral);
        if (!contacted) {
          this.checkCloseCall(racer, traffic, previousGap, dt, previousDistance, previousLateral);
        }
      }
      this.checkPickup(racer, previousDistance, previousLateral);

      while (racer.alive && !this.finished && racer.distance >= racer.nextMarker * this.unitsPerMile) {
        const marker = racer.nextMarker;
        racer.nextMarker++;
        racer.timeBank.addMarker(this.timeRules.MARKER_BASE_BONUS, marker);
        racer.closeCallsThisInterval = 0;
        this.director.recordCrossing(racer, marker);
      }
    }

    this.resolvePickupCandidates();
    if (!this.finished) this.resolveRacerContacts();
    if (this.lockedInEnabled && !this.finished) {
      this.lockedIn.update(this.racers, dt, this.clock);
      for (const racer of this.racers) {
        const state = racer.lockedIn;
        if (!state) continue;
        if (racer.lockedInActivationEvent) {
          this.events.emit('lockedInStart', { racerId: racer.id, bonusPP: state.bonusPP });
          racer.lockedInActivationEvent = false;
        }
        if (state.breakEvent) {
          this.events.emit('lockedInBreak', { racerId: racer.id });
          state.breakEvent = false;
        }
      }
    }
    this.checkPickupExpiry();
    const player = this.getPlayer();
    if (player) this.nextMarker = player.nextMarker;
    else {
      const alive = this.aliveRacers();
      this.nextMarker = alive.length ? Math.min(...alive.map(racer => racer.nextMarker)) : this.nextMarker;
    }
    let anyAlive = false;
    for (const racer of this.racers) {
      if (racer.alive) {
        anyAlive = true;
        break;
      }
    }
    if (!anyAlive) this.director.finish();
    return this.result;
  }

  async fastForward({ maxMsPerSlice = 6, yieldControl = () => new Promise(resolve => setTimeout(resolve, 0)) } = {}) {
    if (!this.started) this.start();
    const now = () => (typeof performance !== 'undefined' ? performance.now() : Date.now());
    const stepSeconds = 1 / 30;
    const sliceBudget = Math.min(6, Math.max(1, maxMsPerSlice));
    while (!this.finished) {
      const sliceStart = now();
      while (!this.finished && now() - sliceStart < sliceBudget) {
        this.step(stepSeconds, {});
      }
      if (!this.finished) await yieldControl();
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
        pickups: racer.pickupCount,
        lockedIn: racer.lockedIn ? { mode: racer.lockedIn.mode, bonusPP: Number(racer.lockedIn.bonusPP.toFixed(5)), pendingRemaining: Number(racer.lockedIn.pendingRemaining.toFixed(5)), cooldownRemaining: Number(racer.lockedIn.cooldownRemaining.toFixed(5)), stepRemaining: Number(racer.lockedIn.stepRemaining.toFixed(5)) } : null
      })),
      traffic: this.traffic.map(car => ({
        id: car.id, vehicleType: car.vehicleType, z: Number(car.z.toFixed(5)), lane: car.lane, speed: Number(car.speed.toFixed(5))
      })),
      pickup: this.pickup ? { ...this.pickup } : null,
      result: this.result
    };
  }
}
