import * as THREE from '../vendor/three.module.js';
import {CONFIG} from './config.js';
import {createCar} from './vehicles.js';
import {roadX,roadY} from './track.js';
export class Traffic{
 constructor(scene){this.cars=[];for(let i=0;i<CONFIG.TRAFFIC.COUNT;i++){const model=createCar(CONFIG.COLORS.TRAFFIC[i%CONFIG.COLORS.TRAFFIC.length],i%3);scene.add(model);const car={model,z:0,lane:0,speed:0};this.cars.push(car);this.spawn(car,true);}}
 spawn(car,initial=false,distance=0){car.z=distance+CONFIG.TRAFFIC.SPAWN_MIN+Math.random()*(CONFIG.TRAFFIC.SPAWN_MAX-CONFIG.TRAFFIC.SPAWN_MIN);car.lane=CONFIG.TRAFFIC.LANES[Math.floor(Math.random()*CONFIG.TRAFFIC.LANES.length)];car.speed=CONFIG.TRAFFIC.MIN_SPEED+Math.random()*(CONFIG.TRAFFIC.MAX_SPEED-CONFIG.TRAFFIC.MIN_SPEED);car.model.visible=true;}
 update(dt,distance,lateral,onCollision){for(const c of this.cars){const prev=c.z-distance;c.z+=c.speed*dt;const diff=c.z-distance;if(diff<-18){this.spawn(c,false,distance);continue;}c.model.position.set(roadX(c.z)+c.lane,roadY(c.z)+.1,c.z);c.model.rotation.y=(roadX(c.z+2)-roadX(c.z-2))/4;const crossed=prev>0&&diff<=0,close=Math.abs(diff)<CONFIG.TRAFFIC.COLLISION_DISTANCE;const playerWorldX=roadX(distance)+lateral;const trafficWorldX=roadX(c.z)+c.lane;if((crossed||close)&&Math.abs(playerWorldX-trafficWorldX)<CONFIG.TRAFFIC.COLLISION_LATERAL){onCollision(c);c.z=distance-8;}}}
 reset(distance=0){for(const c of this.cars)this.spawn(c,true,distance);}
}