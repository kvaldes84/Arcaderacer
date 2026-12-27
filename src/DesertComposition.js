import * as THREE from '../vendor/three.module.js';
const H=.001,L=620;
export const DESERT_COMPOSITION_PROFILES=Object.freeze([
{id:'open-mesa-country',geology:[.34,.24,.08,.22,.12,0],go:[105,190],vegetation:[.12,.12,.76],human:[.06,.12,.42,.40],gd:.72,vd:.74,hd:.10,scale:1},
{id:'canyon-passages',geology:[.08,.10,.08,.28,.06,.40],go:[48,96],vegetation:[.08,.16,.76],human:[.04,.10,.46,.40],gd:.92,vd:.54,hd:.04,scale:1.16},
{id:'rocky-plateaus',geology:[.16,.20,.28,.16,.20,0],go:[75,145],vegetation:[.10,.22,.68],human:[.04,.10,.42,.44],gd:.96,vd:.62,hd:.06,scale:1.08},
{id:'desert-settlement',geology:[.30,.16,.10,.14,.30,0],go:[90,155],vegetation:[.06,.12,.82],human:[.38,.26,.22,.14],gd:.54,vd:.48,hd:.78,scale:.88},
{id:'dry-valley',geology:[.26,.16,.06,.18,.34,0],go:[110,200],vegetation:[.04,.10,.86],human:[.04,.08,.48,.40],gd:.58,vd:.42,hd:.03,scale:.92}]);
const D={geology:{stations:150,offset:[88,172],size:[26,54],variants:['mesa','butte','spire','ridge','boulder','canyon-wall'],seed:0x31a71,key:'geology'},vegetation:{stations:240,offset:[23,58],size:[.85,1.55],variants:['cactus','yucca','scrub'],seed:0x52b83,key:'vegetation'},human:{stations:100,offset:[38,94],size:[.82,1.22],variants:['station','shed','pole','fence'],seed:0x74c95,key:'human'}};
const hash=v=>{let x=Math.imul(v|0,0x45d9f3b);x=Math.imul(x^(x>>>16),0x45d9f3b);return((x^(x>>>16))>>>0)/4294967296;};
function sample(d){const p=Math.max(0,d)/L,z=Math.floor(p),a=DESERT_COMPOSITION_PROFILES[z%5],b=DESERT_COMPOSITION_PROFILES[(z+1)%5],t=THREE.MathUtils.clamp((p-z-.68)/.24,0,1),w=t*t*(3-2*t),mix=k=>a[k].map((v,i)=>THREE.MathUtils.lerp(v,b[k][i],w));return{fromId:a.id,toId:b.id,blend:w,geology:mix('geology'),vegetation:mix('vegetation'),human:mix('human'),geologyDensity:THREE.MathUtils.lerp(a.gd,b.gd,w),vegetationDensity:THREE.MathUtils.lerp(a.vd,b.vd,w),humanDensity:THREE.MathUtils.lerp(a.hd,b.hd,w),scale:THREE.MathUtils.lerp(a.scale,b.scale,w),geologyOffset:[THREE.MathUtils.lerp(a.go[0],b.go[0],w),THREE.MathUtils.lerp(a.go[1],b.go[1],w)]};}
function make(id){
 const parts=[];
 const add=(g,p=[0,0,0],r=[0,0,0],sc=[1,1,1],c=0xb87950)=>parts.push({g,p,r,sc,c});
 const box=(a,b,c)=>new THREE.BoxGeometry(a,b,c);
 const cyl=(a,b,h,n=6)=>new THREE.CylinderGeometry(a,b,h,n);
 const cone=(a,b,n=6)=>new THREE.ConeGeometry(a,b,n);
 const ico=()=>new THREE.IcosahedronGeometry(1,1);
 if(id==='mesa'){
  add(cyl(.70,1,1,5),[0,.5,0],[0,0,0],[1,1,.84],0xb8754d);
  add(cyl(.76,.76,.12,5),[0,.94,0],[0,0,0],[1,1,.84],0xd49a67);
  add(box(.94,.035,.08),[0,.66,.38],[0,0,0],[1,1,1],0x985b40);
  add(box(.94,.035,.08),[0,.40,.38],[0,0,0],[1,1,1],0x9e6246);
 }else if(id==='butte'){
  add(cyl(.22,.92,1,5),[0,.5,0],[0,0,0],[.74,1,.74],0x9e6046);
  add(cyl(.36,.36,.10,5),[0,.96,0],[0,0,0],[.74,1,.74],0xd08a5b);
  add(box(.40,.04,.04),[0,.70,.27],[0,0,0],[1,1,1],0x824b3c);
 }else if(id==='spire'){
  add(cone(.48,1,5),[0,.5,0],[0,0,0],[1,1.1,.92],0xa96548);
  add(cone(.25,.48,5),[.06,.76,.02],[0,0,.2],[1,1,1],0xc58258);
  add(ico(),[0,.10,0],[0,.2,0],[.54,.20,.48],0x86624f);
 }else if(id==='canyon-wall'){
  add(box(.42,1,1.35),[0,.5,0],[0,0,0],[1,1,1],0x89513f);
  add(cone(.34,.38,5),[-.10,.88,-.36],[0,0,.12],[1,1,1],0xa56b4d);
  add(cone(.30,.32,5),[.12,.84,.20],[0,0,-.18],[1,1,1],0xb77b55);
  add(box(.44,.06,.62),[0,.68,.02],[0,0,0],[1,1,1],0x754637);
 }else if(id==='ridge'){
  add(cone(.72,1,5),[0,.5,0],[0,0,Math.PI/2],[1.45,.55,.72],0x986148);
  add(cone(.48,.72,5),[.40,.35,.15],[0,0,Math.PI/2],[1.2,.48,.68],0xb97850);
 }else if(id==='boulder'){
  add(ico(),[0,.32,0],[.08,.2,.05],[.62,.34,.50],0x8b7766);
  add(ico(),[.30,.20,.12],[-.1,.3,.12],[.32,.22,.28],0xa18a72);
 }else if(id==='cactus'){
  add(cyl(.12,.15,.82,6),[0,.41,0],[0,0,0],[1,1,1],0x527c4d);
  add(cyl(.065,.085,.32,6),[.13,.48,0],[0,0,-Math.PI/2],[1,1,1],0x5d8954);
  add(cyl(.055,.075,.26,6),[.28,.60,0],[0,0,0],[1,1,1],0x5d8954);
  add(cyl(.065,.085,.28,6),[-.12,.49,0],[0,0,Math.PI/2],[1,1,1],0x477548);
  add(cyl(.055,.075,.23,6),[-.25,.60,0],[0,0,0],[1,1,1],0x477548);
 }else if(id==='yucca'){
  add(cyl(.07,.10,.32,5),[0,.16,0],[0,0,0],[1,1,1],0x8c7547);
  for(let i=0;i<9;i++){const a=i*Math.PI*2/9;add(cone(.065,.72,5),[Math.cos(a)*.14,.46,Math.sin(a)*.14],[Math.cos(a)*.62,0,-Math.sin(a)*.62],[1,1,1],i%2?0x78834e:0x9a985d);}
 }else if(id==='scrub'){
  add(ico(),[0,.19,0],[0,.2,0],[.40,.20,.34],0x92764e);
  add(ico(),[-.20,.22,.08],[0,0,0],[.24,.17,.22],0xa18a58);
  add(cyl(.02,.04,.30,4),[.08,.26,0],[0,0,-.45],[1,1,1],0x7e7049);
 }else if(id==='station'){
  add(box(1,.46,.72),[0,.23,0],[0,0,0],[1,1,1],0xc5a17e);
  add(box(1.08,.08,.78),[0,.50,0],[0,0,0],[1,1,1],0x9f5c43);
  add(box(.30,.25,.025),[0,.28,.37],[0,0,0],[1,1,1],0x6e9aa2);
  add(box(.13,.22,.12),[.52,.18,.25],[0,0,0],[1,1,1],0xd5c09b);
  add(box(.08,.08,.08),[.52,.34,.25],[0,0,0],[1,1,1],0xd9b65d);
 }else if(id==='shed'){
  add(box(.90,.42,.70),[0,.21,0],[0,0,0],[1,1,1],0x9b8065);
  add(cone(.68,.30,4),[0,.55,0],[0,Math.PI/4,0],[1,1,1],0x725744);
  add(box(.18,.26,.025),[0,.14,.36],[0,0,0],[1,1,1],0x493d35);
 }else if(id==='pole'){
  add(cyl(.035,.05,1,5),[0,.50,0],[0,0,0],[1,1,1],0x745a43);
  add(box(.62,.035,.05),[0,.86,0],[0,0,0],[1,1,1],0x6c5848);
  for(const x of [-.24,.24])add(cyl(.018,.018,.14,5),[x,.94,0],[0,0,0],[1,1,1],0x574f49);
 }else{
  for(const x of [-.5,0,.5])add(box(.045,.72,.045),[x,.36,0],[0,0,0],[1,1,1],0x826447);
  for(const y of [.28,.60])add(box(1,.055,.045),[0,y,0],[0,0,0],[1,1,1],0x9a7955);
 }
 const positions=[],colors=[],indices=[];let offset=0;
 for(const part of parts){const m=new THREE.Matrix4().compose(new THREE.Vector3(...part.p),new THREE.Quaternion().setFromEuler(new THREE.Euler(...part.r)),new THREE.Vector3(...part.sc));part.g.applyMatrix4(m);const a=part.g.getAttribute('position'),color=new THREE.Color(part.c);for(let i=0;i<a.count;i++){positions.push(a.getX(i),a.getY(i),a.getZ(i));colors.push(color.r,color.g,color.b);}if(part.g.index){for(const i of part.g.index.array)indices.push(i+offset);}else for(let i=0;i<a.count;i++)indices.push(i+offset);offset+=a.count;part.g.dispose();}
 const g=new THREE.BufferGeometry();g.setAttribute('position',new THREE.Float32BufferAttribute(positions,3));g.setAttribute('color',new THREE.Float32BufferAttribute(colors,3));g.setIndex(indices);g.computeVertexNormals();g.computeBoundingBox();g.translate(0,-g.boundingBox.min.y,0);g.computeBoundingBox();g.computeBoundingSphere();g.userData.baseAtZero=Math.abs(g.boundingBox.min.y)<1e-4;
 return{geometry:g,material:new THREE.MeshStandardMaterial({color:0xffffff,vertexColors:true,roughness:1,flatShading:true})};
}
export class DesertComposition{
constructor(scene,getRoadPoint,ringLength=3420){if(!scene||typeof getRoadPoint!=='function')throw new TypeError('DesertComposition requires scene and road resolver');this.scene=scene;this.getRoadPoint=getRoadPoint;this.ringLength=Math.max(1,ringLength);this.group=new THREE.Group();this.group.name='desert-regional-composition';this.group.visible=false;scene.add(this.group);this.dummy=new THREE.Object3D();this.layers={};this.distance=0;this.origin=0;for(const[name,d]of Object.entries(D)){const meshes=d.variants.map(id=>{const a=make(id),mesh=new THREE.InstancedMesh(a.geometry,a.material,d.stations*2);mesh.name='desert-'+id;mesh.frustumCulled=false;mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);this.group.add(mesh);return{...a,id,mesh};});this.layers[name]={...d,meshes,slots:Array.from({length:d.stations},(_,slot)=>({slot,z:0,generation:0})),next:0};}this.reset(0);}
getCompositionProfile(d){return sample(Math.max(0,d-this.origin));}
choose(w,r){let n=r*w.reduce((a,b)=>a+b,0);for(let i=0;i<w.length;i++){n-=w[i];if(n<=0)return i;}return w.length-1;}
place(l,s){const p=this.getCompositionProfile(s.z),road=this.getRoadPoint(s.z),prev=this.getRoadPoint(s.z-3),next=this.getRoadPoint(s.z+3),yaw=Math.atan2(next.x-prev.x,6),nx=Math.cos(yaw),nz=-Math.sin(yaw),seed=s.slot*977+s.generation*7919+l.seed,w=p[l.key],density=p[l.key+'Density'];for(let sideIndex=0;sideIndex<2;sideIndex++){const side=sideIndex?1:-1,k=seed+sideIndex*104729,cluster=.62+.52*(Math.sin((s.z+side*83)*.008+l.seed*.0001)+1)*.5,active=hash(k+11)<density*cluster,vi=this.choose(w,hash(k+23)),sizeRange=l.key==='vegetation'?(l.variants[vi]==='cactus'?[4,8]:l.variants[vi]==='yucca'?[2.5,4.5]:[1.4,2.8]):l.key==='human'?(l.variants[vi]==='station'?[8,12]:l.variants[vi]==='shed'?[6,9]:l.variants[vi]==='pole'?[9,13]:[3,5]):l.size,size=(sizeRange[0]+hash(k+37)*(sizeRange[1]-sizeRange[0]))*(l.key==='geology'?p.scale:1),offsetRange=l.key==='geology'?p.geologyOffset:l.offset,offset=offsetRange[0]+hash(k+53)*(offsetRange[1]-offsetRange[0]),pt=this.getRoadPoint(s.z,side*offset),x=Number.isFinite(pt.x)?pt.x:road.x+nx*side*offset,z=Number.isFinite(pt.z)?pt.z:s.z+nz*side*offset,y=(Number.isFinite(pt.y)?pt.y:road.y)+.025,index=s.slot*2+sideIndex;for(let j=0;j<l.meshes.length;j++){const e=l.meshes[j],visible=active&&j===vi;this.dummy.position.set(visible?x:0,visible?y:0,visible?z:0);this.dummy.rotation.set(0,hash(k+71)*Math.PI*2+yaw,0);if(!visible)this.dummy.scale.setScalar(H);else if(l.key==='geology'&&l.variants[vi]==='canyon-wall')this.dummy.scale.set(size*.42,size*1.15,size*1.8);else if(l.key==='geology')this.dummy.scale.set(size*(.68+hash(k+83)*.42),size*(.78+hash(k+89)*.46),size*(.72+hash(k+97)*.44));else if(l.key==='human')this.dummy.scale.set(size*1.25,size*(l.variants[vi]==='pole'?1.15:l.variants[vi]==='fence'?.35:.9),size*.9);else this.dummy.scale.setScalar(size);this.dummy.updateMatrix();e.mesh.setMatrixAt(index,this.dummy.matrix);}}}
updateLayer(l,d,force=false){let changed=false;if(force){for(const s of l.slots){s.z=d+60+s.slot*this.ringLength/l.stations;s.generation=Math.floor(d/this.ringLength);this.place(l,s);}l.next=0;changed=true;}else{let done=0;while(done<l.slots.length){const s=l.slots[l.next];if(s.z>=d-100)break;do{s.z+=this.ringLength;s.generation++;}while(s.z<d-100);this.place(l,s);l.next=(l.next+1)%l.slots.length;done++;changed=true;}}if(changed)for(const e of l.meshes)e.mesh.instanceMatrix.needsUpdate=true;}
reset(d=0){this.distance=d;this.origin=d;for(const l of Object.values(this.layers))this.updateLayer(l,d,true);}
update(d){const old=this.distance,reset=d<old||d-old>this.ringLength;if(d<old)this.origin=d;this.distance=d;for(const l of Object.values(this.layers))this.updateLayer(l,d,reset);}
refreshRoadAlignment(){for(const l of Object.values(this.layers)){for(const s of l.slots)this.place(l,s);for(const e of l.meshes)e.mesh.instanceMatrix.needsUpdate=true;}}
dispose(){this.scene.remove(this.group);for(const l of Object.values(this.layers))for(const e of l.meshes){this.group.remove(e.mesh);e.mesh.dispose();e.geometry.dispose();e.material.dispose();}}
}