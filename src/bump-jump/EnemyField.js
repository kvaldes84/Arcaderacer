import { CONFIG } from '../config.js';
import { createRng, seededRange } from '../rng/mulberry32.js';

const clamp = (value, min, max) => Math.max(min, Math.min(max, value));

const INITIAL_SLOTS = Object.freeze([
  { poolIndex: 0, distanceOffset: -105 },
  { poolIndex: 2, distanceOffset: 145 },
  { poolIndex: 6, distanceOffset: -215 },
  { poolIndex: 7, distanceOffset: 285 }
]);

export class BumpJumpEnemies {
  constructor(pool) {
    this.pool = pool;
    this.active = [];
    this.rng = createRng(1);
    this.clock = 0;
  }

  reset({ distance = 0, seed = 1 } = {}) {
    this.rng = createRng(seed >>> 0);
    this.clock = 0;
    this.active = [];
    for (const car of this.pool) {
      car.bumpJumpActive = false;
      car.model.visible = false;
      car.speed = 0;
      car.physics.reset();
    }

    for (const slot of INITIAL_SLOTS.slice(0, CONFIG.BUMP_JUMP.ENEMIES.BASE_COUNT)) {
      const car = this.pool[slot.poolIndex];
      if (!car) continue;
      const lane = CONFIG.TRAFFIC.LANES[
        Math.floor(this.rng() * CONFIG.TRAFFIC.LANES.length)
      ];
      this.activate(car, distance + slot.distanceOffset, lane);
    }
    return this.active;
  }

  activate(car, z, lane) {
    car.bumpJumpActive = true;
    car.prevZ = z;
    car.z = z;
    car.distance = z;
    car.prevLane = lane;
    car.lane = lane;
    car.lateral = lane;
    car.speed = 0;
    car.cruiseSpeed = CONFIG.CAR.MAX_SPEED;
    car.physics.reset();
    car.physics.speed = 0;
    car.physics.lateral = lane;
    car.bumpJumpAI = {
      targetOffset: lane,
      planRemaining: seededRange(this.rng, 0.12, 0.32),
      reactionDelay: seededRange(this.rng, 0.22, 0.42),
      aggression: seededRange(this.rng, 0.82, 1.0),
      bias: seededRange(this.rng, -1.15, 1.15),
      targetSpeed: CONFIG.CAR.MAX_SPEED * 0.9
    };
    car.model.visible = true;
    if (!this.active.includes(car)) this.active.push(car);
  }

  respawn(car, playerDistance) {
    const spawnAhead = car.z < playerDistance;
    const min = spawnAhead ? CONFIG.BUMP_JUMP.ENEMIES.SPAWN_AHEAD_MIN : CONFIG.BUMP_JUMP.ENEMIES.SPAWN_BEHIND_MIN;
    const max = spawnAhead ? CONFIG.BUMP_JUMP.ENEMIES.SPAWN_AHEAD_MAX : CONFIG.BUMP_JUMP.ENEMIES.SPAWN_BEHIND_MAX;
    const direction = spawnAhead ? 1 : -1;
    let z = playerDistance + direction * seededRange(this.rng, min, max);
    let lane = CONFIG.TRAFFIC.LANES[
      Math.floor(this.rng() * CONFIG.TRAFFIC.LANES.length)
    ];

    for (let attempt = 0; attempt < 8; attempt++) {
      const clear = this.active.every(other => other === car ||
        Math.abs(other.z - z) > car.halfLength + other.halfLength + 42);
      if (clear) break;
      z = playerDistance + direction * seededRange(this.rng, min, max);
      lane = CONFIG.TRAFFIC.LANES[
        Math.floor(this.rng() * CONFIG.TRAFFIC.LANES.length)
      ];
    }
    this.activate(car, z, lane);
  }

  targetSpeedFor(car, playerDistance) {
    const gap = playerDistance - car.z;
    // Trailing enemies can close the gap, while leaders ease off. Neither can
    // exceed the player's configured maximum speed.
    const pace = clamp(0.92 + gap / 5000, 0.84, 1);
    return Math.min(
      CONFIG.CAR.MAX_SPEED,
      CONFIG.CAR.MAX_SPEED * CONFIG.BUMP_JUMP.ENEMIES.MAX_SPEED_FRACTION * pace
    );
  }

  update(dt, player) {
    this.clock += dt;
    const playerDistance = player.distance;
    for (const car of this.active) {
      if (car.z < playerDistance - CONFIG.BUMP_JUMP.ENEMIES.DESPAWN_BEHIND ||
          car.z > playerDistance + CONFIG.BUMP_JUMP.ENEMIES.DESPAWN_AHEAD) {
        this.respawn(car, playerDistance);
      }
    }

    for (const car of this.active) {
      car.prevZ = car.z;
      car.prevLane = car.lane;
      const ai = car.bumpJumpAI;
      ai.planRemaining -= dt;
      if (ai.planRemaining <= 0) {
        // Pursuit is intentionally delayed and imperfect: enemies commit to a
        // short prediction of the player's line, making a late feint useful.
        const projectedPlayerLane = player.lateral +
          (player.lateralVelocity || 0) * ai.reactionDelay;
        const roadLimit = CONFIG.ROAD.BARRIER_CENTER -
          CONFIG.ROAD.BARRIER_THICKNESS / 2 - car.halfWidth - 0.45;
        ai.targetOffset = clamp(
          projectedPlayerLane + ai.bias,
          -roadLimit,
          roadLimit
        );
        ai.bias = seededRange(this.rng, -1.15, 1.15);
        ai.planRemaining = seededRange(this.rng, 0.34, 0.62);
      }

      ai.targetSpeed = this.targetSpeedFor(car, playerDistance);
      const speedError = ai.targetSpeed - car.physics.speed;
      const desiredAcceleration = clamp(
        speedError * (1.65 + ai.aggression * 0.5),
        -CONFIG.CAR.BRAKING * 0.4,
        CONFIG.CAR.ACCELERATION
      );
      let throttle = 1;
      let brake = 0;
      if (desiredAcceleration >= 0) {
        throttle = clamp(
          (desiredAcceleration + CONFIG.CAR.DRAG) /
            (CONFIG.CAR.ACCELERATION + CONFIG.CAR.DRAG),
          0, 1
        );
      } else {
        throttle = 0;
        brake = clamp(
          (-desiredAcceleration - CONFIG.CAR.DRAG) / CONFIG.CAR.BRAKING,
          0, 0.4
        );
      }
      const steer = clamp(
        (ai.targetOffset - car.lane) * (0.32 + ai.aggression * 0.08),
        -1, 1
      );
      car.physics.update(dt, {
        steer, throttle, brake,
        maxSpeed: CONFIG.CAR.MAX_SPEED,
        vehicleHalfWidth: car.halfWidth
      });
      // Keep the hard top-speed invariant even if future physics tuning changes.
      car.physics.speed = Math.min(car.physics.speed, CONFIG.CAR.MAX_SPEED);
      car.speed = car.physics.speed;
      car.lane = car.physics.lateral;
      car.lateral = car.lane;
      car.z += car.speed * dt;
      car.distance = car.z;
    }
  }

  getActive() {
    return this.active;
  }
}
