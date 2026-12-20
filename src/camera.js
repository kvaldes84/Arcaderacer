import * as THREE from '../vendor/three.module.js';
import {CONFIG} from './config.js';
import {roadX,roadY} from './track.js';
export class ChaseCamera{
 constructor(camera){this.camera=camera;camera.position.set(0,8,-15);}
 update(dt,distance,lateral,steer,speed,lockedInActive=false){const c=CONFIG.CAMERA,ratio=speed/CONFIG.CAR.MAX_SPEED,swayScale=lockedInActive?0.55:1,x=roadX(distance)+lateral*.24-steer*c.SWAY*swayScale,y=roadY(distance)+c.HEIGHT+ratio*.5;this.camera.position.x=THREE.MathUtils.damp(this.camera.position.x,x,3.5,dt);this.camera.position.y=THREE.MathUtils.damp(this.camera.position.y,y,4,dt);this.camera.position.z=distance-c.DISTANCE;this.camera.fov=THREE.MathUtils.damp(this.camera.fov,c.FOV+ratio*c.MAX_FOV_PUSH,3,dt);this.camera.updateProjectionMatrix();this.camera.lookAt(roadX(distance)+lateral*.1,roadY(distance)+2,distance+c.LOOK_AHEAD);}
}