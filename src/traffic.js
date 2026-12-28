import * as THREE from '../vendor/three.module.js';
import { CONFIG, getTrafficVehicleSpec, vehicleHalfLength, vehicleHalfWidth } from './config.js';
import { createTrafficVehicle, animateCar } from './vehicles.js';
import { roadX, sampleRoadFrame, sampleRoadPoint } from './track.js';
import { Physics } from './physics.js';
import { NpcDriver } from './ai/NpcDriver.js';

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
      physics: null,
      halfLength: CONFIG.TRAFFIC.COLLISION_DISTANCE / 2,
      halfWidth: CONFIG.TIME.CAR_WIDTH / 2
    };
    this.contactAt = new Map();
    this.roadFrameScratch = {};
    this.roadPointScratch = {};

    for (let i = 0; i < CONFIG.TRAFFIC.COUNT; i++) {
      const vehicleSpec = getTrafficVehicleSpec(i);
      const model = createTrafficVehicle(i, CONFIG.COLORS.TRAFFIC[i % CONFIG.COLORS.TRAFFIC.length]);
      scene.add(model);
      const car = {
        id: 'traffic-' + i,
        isTrafficVehicle: true,
        vehicleType: vehicleSpec.id,
        vehicleLength: vehicleSpec.length,
        vehicleWidth: vehicleSpec.width,
        vehicleHeight: vehicleSpec.height,
        halfLength: vehicleSpec.length / 2,
        halfWidth: vehicleSpec.width / 2,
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

    // Traffic membership is fixed after construction. Build each driver's
    // read-only view once instead of allocating filtered arrays every tick.
    for (const car of this.cars) {
      car.simView = {
        traffic: this.cars.filter(other => other !== car),
        racers: [this.playerState],
        roadXAt: roadX
      };
      car.controls = car.driver.controls;
      car.controls.vehicleHalfWidth = car.halfWidth;
    }
  }

  setPlayerBounds(bounds) {
    this.playerState.halfWidth = Number.isFinite(bounds?.halfWidth)
      ? bounds.halfWidth : CONFIG.TIME.CAR_WIDTH / 2;
    this.playerState.halfLength = Number.isFinite(bounds?.halfLength)
      ? bounds.halfLength : CONFIG.TRAFFIC.COLLISION_DISTANCE / 2;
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
        const longitudinalRange = intervalWithin(
          previousGap, currentGap, vehicleHalfLength(a) + vehicleHalfLength(b)
        );
        if (!longitudinalRange) continue;
        const [low, high] = longitudinalRange;
        const priorSide = a.prevLane - b.prevLane;
        const currentSide = a.lane - b.lane;
        const sideDelta = currentSide - priorSide;
        const fraction = Math.abs(sideDelta) < 1e-9
          ? (low + high) * 0.5
          : clamp(-priorSide / sideDelta, low, high);
        const side = priorSide + sideDelta * fraction;
        if (Math.abs(side) >= vehicleHalfWidth(a) + vehicleHalfWidth(b)) continue;

        const key = a.id < b.id ? a.id + '|' + b.id : b.id + '|' + a.id;
        const lastContact = this.contactAt.get(key) ?? -Infinity;
        if ((this.clock || 0) - lastContact < CONFIG.NPC.racerContactCooldown) continue;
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

    for (const car of this.cars) {
      car.driver.update(car.simView, car, dt, car.cruiseSpeed, car.cruiseSpeed);
    }

    for (const car of this.cars) {
      car.physics.update(dt, car.controls);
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
      const longitudinalRange = intervalWithin(
        previousGap, currentGap, vehicleHalfLength(car) + vehicleHalfLength(this.playerState)
      );
      if (longitudinalRange) {
        const priorSide = car.prevLane - previousLateral;
        const currentSide = car.lane - lateral;
        const sideDelta = currentSide - priorSide;
        const [low, high] = longitudinalRange;
        const fraction = Math.abs(sideDelta) < 1e-9
          ? (low + high) * 0.5
          : clamp(-priorSide / sideDelta, low, high);
        const side = priorSide + sideDelta * fraction;
        if (Math.abs(side) < vehicleHalfWidth(car) + vehicleHalfWidth(this.playerState)) {
          const playerZ = previousDistance + (distance - previousDistance) * fraction;
          const trafficZ = car.prevZ + (car.z - car.prevZ) * fraction;
          const playerLane = previousLateral + (lateral - previousLateral) * fraction;
          const trafficLane = car.prevLane + (car.lane - car.prevLane) * fraction;
          const separation = Math.sign(playerLane - trafficLane) || 1;
          const key = 'player|' + car.id;
          const last = this.contactAt.get(key) ?? -Infinity;
          if (this.clock - last >= CONFIG.NPC.racerContactCooldown) {
            this.contactAt.set(key, this.clock);
            onCollision?.(car);
            car.physics.collide();
            playerPhysics?.addLateralNudge(separation * CONFIG.NPC.racerContactNudge);
            car.physics.addLateralNudge(-separation * CONFIG.NPC.racerContactNudge);
            car.speed = car.physics.speed;
            car.lane = car.physics.lateral;
            car.lateral = car.lane;
            car.lastContactAt = this.clock;
          }
        }
      }

      const frame = sampleRoadFrame(car.z, this.roadFrameScratch);
      const point = sampleRoadPoint(car.z, car.lane, car.model.userData.rootGroundOffset, this.roadPointScratch);
      car.model.position.set(point.x, point.y, point.z);
      car.model.rotation.set(
        -Math.atan(frame.grade),
        frame.heading + car.physics.steer * 0.07 + car.physics.spin * 0.08,
        frame.bankRadians,
        'YXZ'
      );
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
      const frame = sampleRoadFrame(record.z, this.roadFrameScratch);
      const point = sampleRoadPoint(record.z, record.lane, model.userData.rootGroundOffset, this.roadPointScratch);
      model.position.set(point.x, point.y, point.z);
      model.rotation.set(
        -Math.atan(frame.grade),
        frame.heading + (record.physics?.steer || 0) * 0.07 + (record.physics?.spin || 0) * 0.08,
        frame.bankRadians,
        'YXZ'
      );
      animateCar(model, record.speed, record.physics?.steer || 0, dt);
    }
  }

  reset(distance = 0) {
    this.clock = 0;
    this.contactAt.clear();
    for (const car of this.cars) this.spawn(car, true, distance);
  }
}
