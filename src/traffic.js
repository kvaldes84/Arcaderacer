import * as THREE from '../vendor/three.module.js';
import { CONFIG } from './config.js';
import { createCar, animateCar } from './vehicles.js';
import { roadX, roadY } from './track.js';
import { Physics } from './physics.js';
import { NpcDriver } from './ai/NpcDriver.js';

const clamp = (value, min, max) => Math.max(min, Math.min(max, value));

export class Traffic {
  constructor(scene) {
    this.cars = [];
    this.playerState = {
      id: 'player',
      name: 'PLAYER',
      isPlayer: true,
      alive: true,
      distance: 0,
      lateral: 0,
      physics: null
    };
    this.contactAt = new Map();

    for (let i = 0; i < CONFIG.TRAFFIC.COUNT; i++) {
      const model = createCar(CONFIG.COLORS.TRAFFIC[i % CONFIG.COLORS.TRAFFIC.length], i % 3);
      scene.add(model);
      const car = {
        id: 'traffic-' + i,
        model,
        z: 0,
        prevZ: 0,
        distance: 0,
        lane: 0,
        prevLane: 0,
        lateral: 0,
        speed: 0,
        cruiseSpeed: 0,
        physics: new Physics(),
        aiProfile: {
          reactionDelay: 0.15 + Math.random() * 0.2,
          risk: 0.3 + Math.random() * 0.15,
          personality: 'balanced',
          reactionGain: 0.22,
          speedGain: 1.8,
          defensive: false
        },
        driver: null,
        lastContactAt: -Infinity
      };
      car.driver = new NpcDriver(car.aiProfile, roadX, Math.random() * 0.2, 0);
      this.cars.push(car);
      this.spawn(car, true);
    }
  }

  spawn(car, initial = false, distance = 0) {
    car.z = distance + CONFIG.TRAFFIC.SPAWN_MIN +
      Math.random() * (CONFIG.TRAFFIC.SPAWN_MAX - CONFIG.TRAFFIC.SPAWN_MIN);
    car.prevZ = car.z;
    car.distance = car.z;
    car.lane = CONFIG.TRAFFIC.LANES[Math.floor(Math.random() * CONFIG.TRAFFIC.LANES.length)];
    car.prevLane = car.lane;
    car.lateral = car.lane;
    car.cruiseSpeed = CONFIG.TRAFFIC.MIN_SPEED +
      Math.random() * (CONFIG.TRAFFIC.MAX_SPEED - CONFIG.TRAFFIC.MIN_SPEED);
    car.speed = car.cruiseSpeed;
    car.physics.reset();
    car.physics.speed = car.speed;
    car.physics.lateral = car.lane;
    car.driver.targetOffset = car.lane;
    car.driver.planTimer = Math.random() * 0.2;
    car.driver.passTargetId = null;
    car.driver.passOffset = null;
    car.driver.brake = false;
    car.lastContactAt = -Infinity;
    car.model.visible = true;
  }

  resolveTrafficContacts() {
    for (let i = 0; i < this.cars.length; i++) {
      const a = this.cars[i];
      for (let j = i + 1; j < this.cars.length; j++) {
        const b = this.cars[j];
        const previousGap = a.prevZ - b.prevZ;
        const currentGap = a.z - b.z;
        const delta = currentGap - previousGap;
        const lowValue = Math.abs(delta) < 1e-9 ? (Math.abs(previousGap) < CONFIG.TRAFFIC.COLLISION_DISTANCE ? 0 : 1) :
          clamp((-CONFIG.TRAFFIC.COLLISION_DISTANCE - previousGap) / delta, 0, 1);
        const highValue = Math.abs(delta) < 1e-9 ? (Math.abs(previousGap) < CONFIG.TRAFFIC.COLLISION_DISTANCE ? 1 : 0) :
          clamp((CONFIG.TRAFFIC.COLLISION_DISTANCE - previousGap) / delta, 0, 1);
        if (lowValue > highValue) continue;
        const low = Math.min(lowValue, highValue);
        const high = Math.max(lowValue, highValue);
        const priorSide = roadX(a.prevZ) + a.prevLane - roadX(b.prevZ) - b.prevLane;
        const currentSide = roadX(a.z) + a.lane - roadX(b.z) - b.lane;
        const sideDelta = currentSide - priorSide;
        const fraction = Math.abs(sideDelta) < 1e-9
          ? (low + high) * 0.5
          : clamp(-priorSide / sideDelta, low, high);
        const side = priorSide + sideDelta * fraction;
        if (Math.abs(side) >= CONFIG.TRAFFIC.COLLISION_LATERAL) continue;

        const key = a.id < b.id ? a.id + '|' + b.id : b.id + '|' + a.id;
        if ((this.contactAt.get(key) ?? -Infinity) > 0) {
          // The timestamp is stored in elapsed simulation time below.
          if ((this.clock || 0) - this.contactAt.get(key) < CONFIG.NPC.racerContactCooldown) continue;
        }
        this.contactAt.set(key, this.clock || 0);
        a.physics.collide();
        b.physics.collide();
        const direction = Math.sign(side) || (a.id < b.id ? 1 : -1);
        a.physics.addLateralNudge(direction * CONFIG.NPC.racerContactNudge);
        b.physics.addLateralNudge(-direction * CONFIG.NPC.racerContactNudge);
        for (const car of [a, b]) {
          car.speed = car.physics.speed;
          car.lane = car.physics.lateral;
          car.lateral = car.lane;
          car.lastContactAt = this.clock || 0;
        }
      }
    }
  }

  update(dt, distance, lateral, onCollision, playerPhysics, previousDistance = distance, previousLateral = lateral) {
    this.clock = (this.clock || 0) + dt;
    this.playerState.distance = distance;
    this.playerState.lateral = lateral;
    this.playerState.physics = playerPhysics || {
      speed: 0, steer: 0, lateralVelocity: 0, spin: 0
    };

    // Build one shared snapshot before any vehicle moves to avoid update-order bias.
    for (const car of this.cars) {
      if (car.z < distance - 18) this.spawn(car, false, distance);
      car.prevZ = car.z;
      car.prevLane = car.lane;
      car.distance = car.z;
      car.lateral = car.lane;
      car.physics.speed = car.speed;
      car.physics.lateral = car.lane;
    }

    const controls = new Map();
    for (const car of this.cars) {
      const simView = {
        traffic: this.cars.filter(other => other !== car),
        racers: [this.playerState],
        roadXAt: roadX
      };
      controls.set(
        car.id,
        car.driver.update(simView, car, dt, car.cruiseSpeed, car.cruiseSpeed)
      );
    }

    for (const car of this.cars) {
      car.physics.update(dt, controls.get(car.id));
      car.speed = car.physics.speed;
      car.lane = car.physics.lateral;
      car.lateral = car.lane;
      car.z += car.speed * dt;
      car.distance = car.z;
    }

    this.resolveTrafficContacts();

    for (const car of this.cars) {
      const previousGap = car.prevZ - previousDistance;
      const currentGap = car.z - distance;
      const gapChange = currentGap - previousGap;
      const fraction = Math.abs(gapChange) < 1e-9 ? 0 : clamp(-previousGap / gapChange, 0, 1);
      const closestGap = previousGap + gapChange * fraction;
      if (Math.abs(closestGap) < CONFIG.TRAFFIC.COLLISION_DISTANCE) {
        const playerZ = previousDistance + (distance - previousDistance) * fraction;
        const trafficZ = car.prevZ + (car.z - car.prevZ) * fraction;
        const playerLane = previousLateral + (lateral - previousLateral) * fraction;
        const trafficLane = car.prevLane + (car.lane - car.prevLane) * fraction;
        const playerX = roadX(playerZ) + playerLane;
        const trafficX = roadX(trafficZ) + trafficLane;
        if (Math.abs(playerX - trafficX) < CONFIG.TRAFFIC.COLLISION_LATERAL) {
          const key = 'player|' + car.id;
          const lastContact = this.contactAt.get(key) ?? -Infinity;
          if (this.clock - lastContact >= CONFIG.NPC.racerContactCooldown) {
            this.contactAt.set(key, this.clock);
            onCollision?.(car);
            car.physics.collide();
            const direction = Math.sign(playerX - trafficX) || 1;
            playerPhysics?.addLateralNudge(direction * CONFIG.NPC.racerContactNudge);
            car.physics.addLateralNudge(-direction * CONFIG.NPC.racerContactNudge);
            car.speed = car.physics.speed;
            car.lane = car.physics.lateral;
            car.lateral = car.lane;
            car.lastContactAt = this.clock;
          }
        }
      }

      car.model.position.set(roadX(car.z) + car.lane, roadY(car.z) + CONFIG.CAR.ROOT_GROUND_OFFSET, car.z);
      car.model.rotation.y = (roadX(car.z + 2) - roadX(car.z - 2)) / 4 +
        car.physics.steer * 0.07 + car.physics.spin * 0.08;
      car.model.rotation.x = -(roadY(car.z + 1) - roadY(car.z - 1)) / 2;
      animateCar(car.model, car.speed, car.physics.steer, dt);
    }
  }

  sync(records, dt) {
    for (let i = 0; i < this.cars.length; i++) {
      const model = this.cars[i].model;
      const record = records[i];
      if (!record) {
        model.visible = false;
        continue;
      }
      model.visible = true;
      model.position.set(roadX(record.z) + record.lane, roadY(record.z) + CONFIG.CAR.ROOT_GROUND_OFFSET, record.z);
      model.rotation.y = (roadX(record.z + 2) - roadX(record.z - 2)) / 4 +
        (record.physics?.steer || 0) * 0.07 + (record.physics?.spin || 0) * 0.08;
      model.rotation.x = -(roadY(record.z + 1) - roadY(record.z - 1)) / 2;
      animateCar(model, record.speed, record.physics?.steer || 0, dt);
    }
  }

  reset(distance = 0) {
    this.clock = 0;
    this.contactAt.clear();
    for (const car of this.cars) this.spawn(car, true, distance);
  }
}
