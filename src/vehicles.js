import * as THREE from '../vendor/three.module.js';
const cube=new THREE.BoxGeometry(1,1,1);
const mat=(c,r=.7,e=0)=>new THREE.MeshStandardMaterial({color:c,roughness:r,flatShading:true,emissive:e,emissiveIntensity:e?1.5:0});
function part(parent,g,m,x,y,z,sx,sy,sz){const o=new THREE.Mesh(g,m);o.position.set(x,y,z);o.scale.set(sx,sy,sz);parent.add(o);return o;}
export function createCar(color=0xff315f,style=0){
 const root=new THREE.Group(),body=new THREE.Group();root.add(body);
 const bodyGeo=new THREE.BufferGeometry(),v=[-1,.25,1.9,1,.25,1.9,-1,.25,-1.9,1,.25,-1.9,-.84,.9,1.35,.84,.9,1.35,-.92,.8,-1.7,.92,.8,-1.7];
 bodyGeo.setAttribute('position',new THREE.Float32BufferAttribute(v,3));bodyGeo.setIndex([0,1,5,0,5,4,2,6,7,2,7,3,0,4,6,0,6,2,1,3,7,1,7,5,4,5,7,4,7,6,0,2,3,0,3,1]);bodyGeo.computeVertexNormals();body.add(new THREE.Mesh(bodyGeo,mat(color,.35)));
 const dark=mat(0x17243a,.25),glass=mat(0x78d9e7,.16),black=mat(0x111722),chrome=mat(0xd8e3e8,.3),head=mat(0xfff0a0,.25,0xffd66b),tail=mat(0xff183c,.25,0xff0022);
 part(body,cube,dark,0,.29,1.91,1.85,.19,.16);part(body,cube,chrome,0,.62,1.38,1.5,.07,.5);
 const cabin=new THREE.BufferGeometry(),cv=[-.78,.84,.85,.78,.84,.85,-.62,1.55,.18,.62,1.55,.18,-.72,.84,-.95,.72,.84,-.95];cabin.setAttribute('position',new THREE.Float32BufferAttribute(cv,3));cabin.setIndex([0,1,3,0,3,2,2,3,5,2,5,4,0,2,4,1,5,3,0,4,5,0,5,1]);cabin.computeVertexNormals();body.add(new THREE.Mesh(cabin,dark));
 part(body,cube,glass,0,1.17,.72,1.12,.43,.06);part(body,cube,glass,0,1.16,-.77,1.05,.39,.055);
 for(const side of [-1,1])part(body,cube,glass,side*.68,1.15,-.27,.035,.39,.86);
 if(style!==2){part(body,cube,black,0,1.13,-1.64,1.75,.12,.22);part(body,cube,black,-.52,1.01,-1.55,.09,.27,.12);part(body,cube,black,.52,1.01,-1.55,.09,.27,.12);}
 const wheels=[];const wheelGeo=new THREE.CylinderGeometry(.39,.39,.3,9);wheelGeo.rotateZ(Math.PI/2);
 for(const x of [-.98,.98])for(const z of [-1.17,1.15]){const w=new THREE.Mesh(wheelGeo,black);w.position.set(x,.43,z);body.add(w);wheels.push(w);part(body,new THREE.CylinderGeometry(.15,.15,.315,8),chrome,x,.43,z,.5,1,1).rotation.z=Math.PI/2;}
 for(const x of [-.68,.68]){part(body,cube,head,x,.72,1.79,.35,.17,.09);part(body,cube,tail,x,.72,-1.83,.35,.18,.09);}
 part(body,cube,black,0,.3,-1.84,1.7,.2,.2);
 const shadow=new THREE.Mesh(new THREE.CircleGeometry(1.65,16),new THREE.MeshBasicMaterial({color:0x10121d,transparent:true,opacity:.27,depthWrite:false}));shadow.rotation.x=-Math.PI/2;shadow.position.y=.035;shadow.scale.set(1,1.5,1);root.add(shadow);
 root.userData={wheels,body};return root;
}
export function animateCar(car,speed,steer,dt){for(const w of car.userData.wheels)w.rotation.x-=speed*dt*.18;car.userData.body.rotation.z=THREE.MathUtils.damp(car.userData.body.rotation.z,-steer*.14,5,dt);car.userData.body.rotation.x=THREE.MathUtils.damp(car.userData.body.rotation.x,-speed/76*.035,4,dt);}
