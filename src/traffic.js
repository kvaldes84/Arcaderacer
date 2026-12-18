import * as THREE from '../vendor/three.module.js';
import { CONFIG } from './config.js';
import { createCar, animateCar } from './vehicles.js';
import { roadX, roadY } from './track.js';

export class Traffic {
  constructor(scene) {
    this.cars = [];
    for (let i = 0; i < CONFIG.TRAFFIC.COUNT; i++) {
      const model = createCar(CONFIG.COLORS.TRAFFIC[i % CONFIG.COLORS.TRAFFIC.length], i % 3);
      scene.add(model);
      const car = { id: 'traffic-' + i, model, z: 0, lane: 0, speed: 0 };
      this.cars.push(car);
      this.spawn(car, true);
    }
  }

  spawn(car, initial = false, distance = 0) {
    car.z = distance + CONFIG.TRAFFIC.SPAWN_MIN + Math.random() * (CONFIG.TRAFFIC.SPAWN_MAX - CONFIG.TRAFFIC.SPAWN_MIN);
    car.lane = CONFIG.TRAFFIC.LANES[Math.floor(Math.random() * CONFIG.TRAFFIC.LANES.length)];
    car.speed = CONFIG.TRAFFIC.MIN_SPEED + Math.random() * (CONFIG.TRAFFIC.MAX_SPEED - CONFIG.TRAFFIC.MIN_SPEED);
    car.model.visible = true;
  }

  update(dt, distance, lateral, onCollision) {
    for (const car of this.cars) {
      const previousGap = car.z - distance;
      car.z += car.speed * dt;
      const currentGap = car.z - distance;
      if (currentGap < -18) {
        this.spawn(car, false, distance);
        continue;
      }
      car.model.position.set(roadX(car.z) + car.lane, roadY(car.z) + CONFIG.CAR.ROOT_GROUND_OFFSET, car.z);
      car.model.rotation.y = (roadX(car.z + 2) - roadX(car.z - 2)) / 4;
      car.model.rotation.x = -(roadY(car.z + 1) - roadY(car.z - 1)) / 2;
      const crossed = previousGap > 0 && currentGap <= 0;
      const near = Math.abs(currentGap) < CONFIG.TRAFFIC.COLLISION_DISTANCE;
      const playerX = roadX(distance) + lateral;
      const trafficX = roadX(car.z) + car.lane;
      if ((crossed || near) && Math.abs(playerX - trafficX) < CONFIG.TRAFFIC.COLLISION_LATERAL) {
        onCollision(car);
        car.z = distance - 8;
      }
      animateCar(car.model, car.speed, 0, dt);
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
      model.rotation.y = (roadX(record.z + 2) - roadX(record.z - 2)) / 4;
      model.rotation.x = -(roadY(record.z + 1) - roadY(record.z - 1)) / 2;
      animateCar(model, record.speed, 0, dt);
    }
  }

  reset(distance = 0) {
    for (const car of this.cars) this.spawn(car, true, distance);
  }
}
