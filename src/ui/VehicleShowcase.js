import * as THREE from '../../vendor/three.module.js';
import { CONFIG } from '../config.js';
import { VEHICLE_CATALOG, createVehicleModel, getSelectedVehicleId, getSelectedPaintIndex } from '../vehicles/VehicleCatalog.js';
const ROTATION_SECONDS=10,TAU=Math.PI*2;
function basic(color,opacity=1){return new THREE.MeshBasicMaterial({color,transparent:opacity<1,opacity,depthWrite:opacity===1});}
export class VehicleShowcase{
 constructor(renderer,onSelect=null){
  this.renderer=renderer;this.onSelect=onSelect;this.active=false;this.dragging=false;this.pointerId=null;this.lastPointerX=0;
  this.scene=new THREE.Scene();this.scene.background=new THREE.Color(0x26395d);this.scene.fog=new THREE.Fog(0x26395d,26,66);
  this.camera=new THREE.PerspectiveCamera(40,1,.1,100);this.scene.add(new THREE.HemisphereLight(0xc8eaff,0x29314e,2.25));
  const key=new THREE.DirectionalLight(0xffe8cf,2.7);key.position.set(-7,12,9);this.scene.add(key);
  const rim=new THREE.DirectionalLight(0x65e9ef,1.25);rim.position.set(7,5,-8);this.scene.add(rim);
  this.buildBackdrop();this.buildTurntable();
  this.vehicles=VEHICLE_CATALOG.map(v=>({id:v.id,name:v.name,paints:v.paints,paintIndex:getSelectedPaintIndex(v.id),models:new Map(),create:i=>createVehicleModel(v.id,{paintIndex:i})}));
  this.vehicles.forEach((e,i)=>{e.car=this.createVehicleVariant(e,e.paintIndex);e.car.visible=i===0;});
  this.activeIndex=Math.max(0,this.vehicles.findIndex(v=>v.id===getSelectedVehicleId()));
  this.vehicles.forEach((e,i)=>{e.car.visible=i===this.activeIndex;});this.car=this.currentEntry().car;
  this.surface=document.getElementById('showcase-rotate-surface');this.vehicleIndexElement=document.getElementById('showcase-vehicle-index');
  this.vehicleNameElement=document.getElementById('showcase-vehicle-name');this.paintNameElement=document.getElementById('showcase-paint-name');
  this.paintSwatchElement=document.getElementById('showcase-paint-swatch');this.previousButton=document.getElementById('showcase-previous');
  this.nextButton=document.getElementById('showcase-next');this.paintPreviousButton=document.getElementById('showcase-paint-previous');
  this.paintNextButton=document.getElementById('showcase-paint-next');this.selectButtonElement=document.getElementById('showcase-select');
  this.previousButton?.addEventListener('click',()=>this.setVehicle(this.activeIndex-1));
  this.nextButton?.addEventListener('click',()=>this.setVehicle(this.activeIndex+1));
  this.paintPreviousButton?.addEventListener('click',()=>this.setPaint(this.currentEntry().paintIndex-1));
  this.paintNextButton?.addEventListener('click',()=>this.setPaint(this.currentEntry().paintIndex+1));
  this.updateVehicleLabel();this.bindPointerControls();this.bindKeyboardControls();this.resize(innerWidth,innerHeight);
 }
 currentEntry(){return this.vehicles[this.activeIndex];}
 createVehicleVariant(e,index){
  if(!e.models.has(index)){const model=e.create(index);model.position.y=.09+CONFIG.CAR.ROOT_GROUND_OFFSET;model.rotation.y=-.34;model.scale.setScalar(1.12);model.visible=false;e.models.set(index,model);this.scene.add(model);}
  return e.models.get(index);
 }
 buildBackdrop(){
  const floor=new THREE.Mesh(new THREE.PlaneGeometry(180,180),new THREE.MeshStandardMaterial({color:0x202b49,roughness:.92,metalness:.04}));
  floor.rotation.x=-Math.PI/2;floor.position.y=-.06;this.scene.add(floor);
  const sun=new THREE.Mesh(new THREE.CircleGeometry(4.1,48),basic(0xff648d,.92));sun.position.set(0,6.4,-24);this.scene.add(sun);
  const colors=[0x344b70,0x293d61,0x3b496d,0x233651],peaks=[[-13,1,-18,8,5.8],[-4,.1,-20,7,4.2],[6,.7,-19,9,5.1],[16,0,-22,8,4.7]];
  peaks.forEach(([x,y,z,r,h],i)=>{const m=new THREE.Mesh(new THREE.ConeGeometry(r,h,5),basic(colors[i]));m.position.set(x,y+h*.5-.1,z);m.rotation.y=i*.37;this.scene.add(m);});
  const grid=basic(0x55cbd5,.26);for(let x=-28;x<=28;x+=4){const l=new THREE.Mesh(new THREE.BoxGeometry(.035,.012,76),grid);l.position.set(x,-.045,-18);this.scene.add(l);}
  for(let z=-48;z<=14;z+=4){const l=new THREE.Mesh(new THREE.BoxGeometry(56,.012,.035),grid);l.position.set(0,-.045,z);this.scene.add(l);}
 }
 buildTurntable(){
  const base=new THREE.Mesh(new THREE.CylinderGeometry(4,4.25,.30,56),new THREE.MeshStandardMaterial({color:0x18243e,roughness:.34,metalness:.42}));
  base.position.y=.09;this.scene.add(base);
  const top=new THREE.Mesh(new THREE.CylinderGeometry(3.83,3.83,.025,56),new THREE.MeshStandardMaterial({color:0x34425e,roughness:.5,metalness:.22}));
  top.position.y=CONFIG.ROAD.SURFACE_HALF_THICKNESS+.102;this.scene.add(top);
  const cyan=new THREE.Mesh(new THREE.TorusGeometry(3.83,.045,8,72),basic(0x4ff2e7));cyan.rotation.x=Math.PI/2;cyan.position.y=CONFIG.ROAD.SURFACE_HALF_THICKNESS+.12;this.scene.add(cyan);
  const pink=new THREE.Mesh(new THREE.TorusGeometry(3.38,.025,6,72),basic(0xff5a91,.9));pink.rotation.x=Math.PI/2;pink.position.y=CONFIG.ROAD.SURFACE_HALF_THICKNESS+.125;this.scene.add(pink);
 }
 updateVehicleLabel(){
  const e=this.currentEntry(),p=e.paints[e.paintIndex],selected=e.id===getSelectedVehicleId()&&e.paintIndex===getSelectedPaintIndex(e.id);
  if(this.vehicleIndexElement)this.vehicleIndexElement.textContent=String(this.activeIndex+1).padStart(2,'0');
  if(this.vehicleNameElement)this.vehicleNameElement.textContent=e.name;
  if(this.paintNameElement)this.paintNameElement.textContent=p.name;
  if(this.paintSwatchElement)this.paintSwatchElement.style.backgroundColor='#'+p.body.toString(16).padStart(6,'0');
  if(this.selectButtonElement){this.selectButtonElement.textContent=selected?'CURRENTLY SELECTED':'SELECT VEHICLE + COLOR';this.selectButtonElement.disabled=selected;this.selectButtonElement.setAttribute('aria-pressed',String(selected));}
 }
 setVehicle(index){
  const next=((Math.trunc(index)%this.vehicles.length)+this.vehicles.length)%this.vehicles.length;if(next===this.activeIndex)return;
  this.car.visible=false;this.activeIndex=next;const e=this.currentEntry();this.car=this.createVehicleVariant(e,e.paintIndex);this.car.visible=true;
  this.dragging=false;this.pointerId=null;this.updateVehicleLabel();
 }
 setPaint(index){
  const e=this.currentEntry(),next=((Math.trunc(index)%e.paints.length)+e.paints.length)%e.paints.length;if(next===e.paintIndex)return;
  this.car.visible=false;e.paintIndex=next;this.car=this.createVehicleVariant(e,next);this.car.visible=true;this.updateVehicleLabel();
 }
 selectCurrentVehicle(){
  const e=this.currentEntry();if(!e)return false;
  if(e.id===getSelectedVehicleId()&&e.paintIndex===getSelectedPaintIndex(e.id))return true;
  if(typeof this.onSelect!=='function')return false;
  const result=this.onSelect(e.id,e.paintIndex);if(result===false)return false;this.updateVehicleLabel();return true;
 }
 bindKeyboardControls(){
  window.addEventListener('keydown',event=>{
   if(!this.active||event.altKey||event.ctrlKey||event.metaKey)return;
   if(event.key==='ArrowLeft'){event.preventDefault();this.setVehicle(this.activeIndex-1);}
   else if(event.key==='ArrowRight'){event.preventDefault();this.setVehicle(this.activeIndex+1);}
   else if(event.key==='ArrowUp'){event.preventDefault();this.setPaint(this.currentEntry().paintIndex-1);}
   else if(event.key==='ArrowDown'){event.preventDefault();this.setPaint(this.currentEntry().paintIndex+1);}
  });
 }
 bindPointerControls(){
  if(!this.surface)return;
  this.surface.addEventListener('pointerdown',event=>{if(event.button!==undefined&&event.button!==0)return;if(event.target.closest('button'))return;this.dragging=true;this.pointerId=event.pointerId;this.lastPointerX=event.clientX;this.surface.setPointerCapture(event.pointerId);event.preventDefault();});
  this.surface.addEventListener('pointermove',event=>{if(!this.dragging||event.pointerId!==this.pointerId)return;const d=event.clientX-this.lastPointerX;this.lastPointerX=event.clientX;this.car.rotation.y+=d*.012;event.preventDefault();});
  const release=event=>{if(!this.dragging||(event.pointerId!==undefined&&event.pointerId!==this.pointerId))return;this.dragging=false;this.pointerId=null;};
  this.surface.addEventListener('pointerup',release);this.surface.addEventListener('pointercancel',release);this.surface.addEventListener('lostpointercapture',release);
 }
 show(){this.active=true;this.dragging=false;this.pointerId=null;const i=this.vehicles.findIndex(v=>v.id===getSelectedVehicleId());if(i>=0)this.setVehicle(i);this.updateVehicleLabel();}
 hide(){this.active=false;this.dragging=false;this.pointerId=null;}
 update(dt){if(!this.active||this.dragging)return;const safe=THREE.MathUtils.clamp(Number.isFinite(dt)?dt:0,0,.05);this.car.rotation.y+=TAU*safe/ROTATION_SECONDS;}
 resize(width,height){
  const aspect=Math.max(.35,width/Math.max(1,height));this.camera.aspect=aspect;this.camera.fov=aspect<.78?37:40;
  const distance=aspect<.78?13.8:aspect<1.25?11.4:9.6,angle=aspect<.78?.28:.38;
  this.camera.position.set(distance*angle,1.9+distance*.105,distance*.92);this.camera.lookAt(0,.92,0);this.camera.updateProjectionMatrix();
 }
}
