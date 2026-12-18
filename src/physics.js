import * as THREE from '../vendor/three.module.js';
import {CONFIG} from './config.js';
export class Physics{
 constructor(){this.speed=0;this.lateral=0;this.steer=0;this.spin=0;this.cooldown=0;}
 reset(){this.speed=0;this.lateral=0;this.steer=0;this.spin=0;this.cooldown=0;}
 collide(){if(this.cooldown>0)return false;this.cooldown=.9;this.speed=Math.max(8,this.speed-CONFIG.CAR.COLLISION_SPEED_LOSS);this.spin=(this.lateral>=0?1:-1)*CONFIG.CAR.COLLISION_SPIN;this.lateral+=Math.sign(this.lateral||1)*1.4;return true;}
 update(dt,controls){const c=CONFIG.CAR;const target=Number(controls.right)-Number(controls.left);this.steer=THREE.MathUtils.damp(this.steer,target,8,dt);const ratio=this.speed/c.MAX_SPEED;if(controls.gas)this.speed+=c.ACCELERATION*dt;else this.speed-=c.DRAG*dt;if(controls.brake)this.speed-=c.BRAKING*dt;this.speed=THREE.MathUtils.clamp(this.speed,0,c.MAX_SPEED);if(Math.abs(this.lateral)>CONFIG.ROAD.HALF_WIDTH-.5)this.speed=Math.max(8,this.speed-c.OFFROAD_DRAG*dt);this.lateral+=this.steer*c.STEERING*(1-ratio*(1-c.HIGH_SPEED_STEERING))*dt+this.spin*dt;this.lateral=THREE.MathUtils.damp(this.lateral,this.lateral*.94,c.LATERAL_GRIP,dt);this.spin=THREE.MathUtils.damp(this.spin,0,3.5,dt);this.cooldown=Math.max(0,this.cooldown-dt);return {ratio,offroad:Math.abs(this.lateral)>CONFIG.ROAD.HALF_WIDTH-.5};}
}