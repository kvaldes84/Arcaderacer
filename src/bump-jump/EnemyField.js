import { CONFIG, getTrafficVehicleSpec } from '../config.js';
import { createTrafficVehicle } from '../vehicles.js';
import { Physics } from '../physics.js';
import { createRng, seededRange } from '../rng/mulberry32.js';

const clamp = (value, min, max) => Math.max(min, Math.min(max, value));
const RANDOM_VEHICLE_TYPES = Object.freeze([0, 1, 2, 3, 4, 5, 6]);

export class BumpJumpEnemies {
  constructor(pool, scene) {
    this.pool = pool;
    this.scene = scene;
    this.active = [];
    this.rng = createRng(1);
    this.clock = 0;
    this.nextSpawnMile = 1;
    this.playerLaneHistory = [];
  }

  reset({ distance = 0, seed = 1 } = {}) {
    this.rng = createRng(seed >>> 0);
    this.clock = 0;
    this.nextSpawnMile = Math.floor(distance / CONFIG.GAME.GAME_UNITS_PER_MILE) + 1;
    this.playerLaneHistory = [{ time: 0, lane: 0 }];
    this.active = [];
    for (const car of this.pool) {
      car.bumpJumpActive = false;
      car.bumpJumpDestroyed = false;
      car.model.visible = false;
      car.speed = 0;
      car.physics.reset();
    }

    // The opening mile starts with two opponents; later mile batches are added
    // exactly when the player crosses each mile marker.
    this.spawnMileBatch(distance, Math.floor(distance / CONFIG.GAME.GAME_UNITS_PER_MILE));
    return this.active;
  }

  createPooledCar(typeIndex) {
    const index = typeIndex % 8;
    const spec = getTrafficVehicleSpec(index);
    const model = createTrafficVehicle(index, CONFIG.COLORS.TRAFFIC[this.pool.length % CONFIG.COLORS.TRAFFIC.length]);
    this.scene.add(model);
    const car = {
      id: 'bump-enemy-' + this.pool.length,
      isTrafficVehicle: true,
      vehicleType: spec.id,
      vehicleLength: spec.length,
      vehicleWidth: spec.width,
      vehicleHeight: spec.height,
      halfLength: spec.length / 2,
      halfWidth: spec.width / 2,
      model, z: 0, prevZ: 0, distance: 0,
      lane: 0, prevLane: 0, lateral: 0,
      speed: 0, cruiseSpeed: 0,
      physics: new Physics()
    };
    this.pool.push(car);
    return car;
  }

  activate(car, z, lane, spawnMile) {
    car.bumpJumpActive = true;
    car.bumpJumpDestroyed = false;
    car.prevZ = car.z = car.distance = z;
    car.prevLane = car.lane = car.lateral = lane;
    car.physics.reset();
    car.physics.lateral = lane;
    const isSemi = car.vehicleType === 'semi';
    const isTruck = car.vehicleType === 'box-truck';
    const initialSpeed = isSemi
      ? CONFIG.CAR.MAX_SPEED * CONFIG.BUMP_JUMP.ENEMIES.SEMI_SPEED_FRACTION
      : CONFIG.CAR.MAX_SPEED * 0.94;
    car.physics.speed = initialSpeed;
    car.speed = initialSpeed;
    car.cruiseSpeed = initialSpeed;
    car.bumpJumpAI = {
      isSemi,
      spawnMile,
      targetOffset: lane,
      planRemaining: seededRange(this.rng, 0.9, 1.25),
      reactionDelay: seededRange(this.rng, 0.65, 0.95),
      aggression: seededRange(this.rng, 0.82, 1.0),
      bias: seededRange(this.rng, -0.65, 0.65),
      targetSpeed: initialSpeed,
      steeringGain: isSemi ? 0 : (isTruck ? 0.17 : 0.32)
    };
    car.model.visible = true;
    if (!this.active.includes(car)) this.active.push(car);
  }

  spawnMileBatch(playerDistance, mileIndex) {
    const count = mileIndex === 0 ? CONFIG.BUMP_JUMP.ENEMIES.FIRST_MILE_COUNT :
      mileIndex === 1 ? CONFIG.BUMP_JUMP.ENEMIES.SECOND_MILE_COUNT :
      CONFIG.BUMP_JUMP.ENEMIES.LATER_MILE_COUNT;
    const semiIndex = mileIndex >= 2 ? count - 1 : -1;
    for (let i = 0; i < count; i++) {
      const isSemiSpawn = i === semiIndex;
      const typeIndex = isSemiSpawn ? 7 :
        RANDOM_VEHICLE_TYPES[Math.floor(this.rng() * RANDOM_VEHICLE_TYPES.length)];
      const car = this.createPooledCar(typeIndex);
      const lane = CONFIG.TRAFFIC.LANES[Math.floor(this.rng() * CONFIG.TRAFFIC.LANES.length)];
      const ahead = CONFIG.BUMP_JUMP.ENEMIES.SPAWN_AHEAD_MIN +
        i * CONFIG.BUMP_JUMP.ENEMIES.SPAWN_SPACING +
        seededRange(this.rng, 0, CONFIG.BUMP_JUMP.ENEMIES.SPAWN_JITTER);
      this.activate(car, playerDistance + ahead, lane, mileIndex);
    }
  }

  targetSpeedFor(car, playerDistance, playerSpeed = CONFIG.CAR.MAX_SPEED) {
    const ai = car.bumpJumpAI;
    const maxSpeed = CONFIG.CAR.MAX_SPEED;
    if (ai.isSemi) return maxSpeed * CONFIG.BUMP_JUMP.ENEMIES.SEMI_SPEED_FRACTION;
    const playerMile = Math.floor(playerDistance / CONFIG.GAME.GAME_UNITS_PER_MILE);
    if (playerMile !== ai.spawnMile) {
      return maxSpeed * CONFIG.BUMP_JUMP.ENEMIES.BASE_SPEED_FRACTION;
    }

    // Use a deliberately visible speed envelope: opponents well ahead ease
    // down to 70% of player pace; trailing opponents close at up to 105%.
    // The response is continuous around zero gap and recalculated every frame.
    const gap = playerDistance - car.z;
    const gapRatio = clamp(
      gap / CONFIG.BUMP_JUMP.ENEMIES.PURSUIT_GAP_SCALE, -1, 1
    );
    const speedFraction = gapRatio < 0
      ? 1 + gapRatio * (1 - CONFIG.BUMP_JUMP.ENEMIES.PURSUIT_AHEAD_SPEED_FRACTION)
      : 1 + gapRatio * (CONFIG.BUMP_JUMP.ENEMIES.CATCHUP_SPEED_FRACTION - 1);
    return clamp(
      playerSpeed * speedFraction,
      maxSpeed * CONFIG.BUMP_JUMP.ENEMIES.PURSUIT_MIN_SPEED_FRACTION,
      maxSpeed * CONFIG.BUMP_JUMP.ENEMIES.CATCHUP_SPEED_FRACTION
    );
  }

  laneAt(time) {
    for (let i = this.playerLaneHistory.length - 1; i >= 0; i--) {
      if (this.playerLaneHistory[i].time <= time) return this.playerLaneHistory[i].lane;
    }
    return this.playerLaneHistory[0]?.lane || 0;
  }

  update(dt, player) {
    this.clock += dt;
    this.playerLaneHistory.push({ time: this.clock, lane: player.lateral });
    while (this.playerLaneHistory.length > 2 &&
      this.playerLaneHistory[1].time < this.clock - 2) this.playerLaneHistory.shift();

    const mile = Math.floor(player.distance / CONFIG.GAME.GAME_UNITS_PER_MILE);
    while (this.nextSpawnMile <= mile) {
      this.spawnMileBatch(player.distance, this.nextSpawnMile);
      this.nextSpawnMile++;
    }

    for (const car of this.active) {
      if (!car.bumpJumpActive || car.bumpJumpDestroyed) continue;
      car.prevZ = car.z;
      car.prevLane = car.lane;
      const ai = car.bumpJumpAI;
      ai.planRemaining -= dt;
      if (!ai.isSemi && ai.planRemaining <= 0) {
        const delayedLane = this.laneAt(this.clock - ai.reactionDelay);
        const roadLimit = CONFIG.ROAD.BARRIER_CENTER -
          CONFIG.ROAD.BARRIER_THICKNESS / 2 - car.halfWidth - 0.45;
        ai.targetOffset = clamp(delayedLane + ai.bias, -roadLimit, roadLimit);
        ai.bias = seededRange(this.rng, -0.65, 0.65);
        ai.planRemaining = seededRange(this.rng, 1.0, 1.45);
      }

      ai.targetSpeed = this.targetSpeedFor(car, player.distance, player.speed);
      const speedError = ai.targetSpeed - car.physics.speed;
      const desiredAcceleration = clamp(
        speedError * (1.8 + ai.aggression * 0.35),
        -CONFIG.CAR.BRAKING * 0.4,
        CONFIG.CAR.ACCELERATION
      );
      const throttle = desiredAcceleration >= 0
        ? clamp((desiredAcceleration + CONFIG.CAR.DRAG) /
          (CONFIG.CAR.ACCELERATION + CONFIG.CAR.DRAG), 0, 1) : 0;
      const brake = desiredAcceleration < 0
        ? clamp((-desiredAcceleration - CONFIG.CAR.DRAG) / CONFIG.CAR.BRAKING, 0, 0.4) : 0;
      const steer = ai.isSemi ? 0 : clamp(
        (ai.targetOffset - car.lane) * ai.steeringGain,
        -0.72, 0.72
      );
      const barrierImpactBefore = car.physics.barrierImpactSerial;
      car.physics.update(dt, {
        steer, throttle, brake,
        maxSpeed: CONFIG.CAR.MAX_SPEED,
        vehicleHalfWidth: car.halfWidth
      });
      if (car.physics.barrierImpactSerial !== barrierImpactBefore) {
        car.bumpJumpDestroyed = true;
        car.bumpJumpActive = false;
        car.model.visible = false;
        continue;
      }
      car.speed = car.physics.speed;
      car.lane = car.physics.lateral;
      car.lateral = car.lane;
      car.z += car.speed * dt;
      car.distance = car.z;
    }
  }

  getActive() {
    return this.active.filter(car => car.bumpJumpActive && !car.bumpJumpDestroyed);
  }
}
