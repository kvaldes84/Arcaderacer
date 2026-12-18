import * as THREE from '../vendor/three.module.js';
import {CONFIG} from './config.js';
export class Effects{
 constructor(scene){const n=CONFIG.EFFECTS.DUST_COUNT;this.items=Array.from({length:n},()=>({life:0,x:0,y:0,z:0,vx:0,vz:0}));this.cursor=0;this.positions=new Float32Array(n*3);this.geometry=new THREE.BufferGeometry();this.geometry.setAttribute('position',new THREE.BufferAttribute(this.positions,3));this.points=new THREE.Points(this.geometry,new THREE.PointsMaterial({color:0xd5c4a0,size:2.2,transparent:true,opacity:.65,depthWrite:false}));scene.add(this.points);}
 emit(x,y,z){const p=this.items[this.cursor];this.cursor=(this.cursor+1)%this.items.length;p.life=CONFIG.EFFECTS.DUST_LIFETIME;p.x=x;p.y=y;p.z=z;p.vx=(Math.random()-.5)*8;p.vz=-2-Math.random()*6;}
 update(dt){for(let i=0;i<this.items.length;i++){const p=this.items[i];if(p.life>0){p.life-=dt;p.x+=p.vx*dt;p.y+=2*dt;p.z+=p.vz*dt;}const k=i*3;this.positions[k]=p.life>0?p.x:0;this.positions[k+1]=p.life>0?p.y:-10000;this.positions[k+2]=p.life>0?p.z:0;}this.geometry.attributes.position.needsUpdate=true;}
 reset(){for(const p of this.items)p.life=0;}
}