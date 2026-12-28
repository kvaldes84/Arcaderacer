import * as THREE from '../vendor/three.module.js';
import { CONFIG } from './config.js';

const HIDDEN_SCALE = 0.001;
const REGION_LENGTH = 620;
const ROAD_EDGE_CLEARANCE = 4.5;
const ROAD_EDGE = CONFIG.ROAD.BARRIER_CENTER + CONFIG.ROAD.BARRIER_THICKNESS / 2;

export const DESERT_COMPOSITION_PROFILES = Object.freeze([
  { id: 'open-mesa-country', geology: [.34,.24,.08,.22,.12,0], go: [105,190], vegetation: [.12,.12,.76], human: [.06,.12,.42,.40], gd: .72, vd: .74, hd: .10, scale: 1 },
  { id: 'canyon-passages', geology: [.08,.10,.08,.28,.06,.40], go: [48,96], vegetation: [.08,.16,.76], human: [.04,.10,.46,.40], gd: .92, vd: .54, hd: .04, scale: 1.16 },
  { id: 'rocky-plateaus', geology: [.16,.20,.28,.16,.20,0], go: [75,145], vegetation: [.10,.22,.68], human: [.04,.10,.42,.44], gd: .96, vd: .62, hd: .06, scale: 1.08 },
  { id: 'desert-settlement', geology: [.30,.16,.10,.14,.30,0], go: [90,155], vegetation: [.06,.12,.82], human: [.38,.26,.22,.14], gd: .54, vd: .48, hd: .78, scale: .88 },
  { id: 'dry-valley', geology: [.26,.16,.06,.18,.34,0], go: [110,200], vegetation: [.04,.10,.86], human: [.04,.08,.48,.40], gd: .58, vd: .42, hd: .03, scale: .92 }
].map(profile => Object.freeze(profile)));

const LAYERS = {
  geology: { stations: 150, offset: [88,172], variants: ['mesa','butte','spire','ridge','boulder','canyon-wall'], seed: 0x31a71, key: 'geology' },
  vegetation: { stations: 240, offset: [23,58], variants: ['cactus','yucca','scrub'], seed: 0x52b83, key: 'vegetation' },
  human: { stations: 100, offset: [38,94], variants: ['station','shed','pole','fence'], seed: 0x74c95, key: 'human' }
};

const hash = value => {
  let x = Math.imul(value | 0, 0x45d9f3b);
  x = Math.imul(x ^ (x >>> 16), 0x45d9f3b);
  return ((x ^ (x >>> 16)) >>> 0) / 4294967296;
};

function sample(distance) {
  const progress = Math.max(0, distance) / REGION_LENGTH;
  const index = Math.floor(progress);
  const a = DESERT_COMPOSITION_PROFILES[index % DESERT_COMPOSITION_PROFILES.length];
  const b = DESERT_COMPOSITION_PROFILES[(index + 1) % DESERT_COMPOSITION_PROFILES.length];
  const t = THREE.MathUtils.clamp((progress - index - .68) / .24, 0, 1);
  const blend = t * t * (3 - 2 * t);
  const mix = key => a[key].map((value, i) => THREE.MathUtils.lerp(value, b[key][i], blend));
  return {
    fromId: a.id, toId: b.id, blend,
    geology: mix('geology'), vegetation: mix('vegetation'), human: mix('human'),
    geologyDensity: THREE.MathUtils.lerp(a.gd, b.gd, blend),
    vegetationDensity: THREE.MathUtils.lerp(a.vd, b.vd, blend),
    humanDensity: THREE.MathUtils.lerp(a.hd, b.hd, blend),
    scale: THREE.MathUtils.lerp(a.scale, b.scale, blend),
    geologyOffset: [THREE.MathUtils.lerp(a.go[0], b.go[0], blend), THREE.MathUtils.lerp(a.go[1], b.go[1], blend)]
  };
}

// These faceted formations have a broad, irregular footprint and a closed flat base.
// No rock archetype is supported by a single bottom vertex or a narrow cone tip.
function makeRockGeometry(kind) {
  const profiles = {
    spire: [[0,.88],[.10,1],[.36,.78],[.68,.42],[.92,.12],[1,.025]],
    ridge: [[0,.86],[.12,1],[.42,.84],[.72,.52],[.84,.16],[.86,.02]],
    boulder: [[0,.82],[.08,1],[.30,.94],[.62,.70],[.84,.32],[.90,.04]]
  };
  const rings = profiles[kind];
  const sides = 7;
  const positions = [];
  const indices = [];
  for (let ring = 0; ring < rings.length; ring++) {
    const [y, radius] = rings[ring];
    for (let side = 0; side < sides; side++) {
      const angle = side / sides * Math.PI * 2;
      const irregular = 1 + (hash(ring * 31 + side * 17 + (kind === 'boulder' ? 7 : 19)) - .5) * .16;
      positions.push(Math.cos(angle) * radius * irregular, y, Math.sin(angle) * radius * irregular);
    }
  }
  for (let ring = 0; ring < rings.length - 1; ring++) {
    for (let side = 0; side < sides; side++) {
      const a = ring * sides + side;
      const b = ring * sides + (side + 1) % sides;
      const c = (ring + 1) * sides + side;
      const d = (ring + 1) * sides + (side + 1) % sides;
      indices.push(a, c, b, b, c, d);
    }
  }
  const center = positions.length / 3;
  positions.push(0, 0, 0);
  for (let side = 0; side < sides; side++) indices.push(center, side, (side + 1) % sides);
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geometry.setIndex(indices);
  geometry.computeVertexNormals();
  geometry.computeBoundingBox();
  geometry.computeBoundingSphere();
  geometry.userData.baseSupportRadius = .78;
  return geometry;
}

function make(id) {
  const parts = [];
  const add = (geometry, position = [0,0,0], rotation = [0,0,0], scale = [1,1,1], color = 0xb87950) =>
    parts.push({ geometry, position, rotation, scale, color });
  const box = (w,h,d) => new THREE.BoxGeometry(w,h,d);
  const cylinder = (top,bottom,height,segments=6) => new THREE.CylinderGeometry(top,bottom,height,segments);
  const cone = (radius,height,segments=6) => new THREE.ConeGeometry(radius,height,segments);

  if (id === 'mesa') {
    add(cylinder(.70,1,1,6),[0,.5,0],[0,0,0],[1,1,.84],0xb8754d);
    add(cylinder(.76,.76,.12,6),[0,.94,0],[0,0,0],[1,1,.84],0xd49a67);
    add(box(.94,.035,.08),[0,.66,.38],[0,0,0],[1,1,1],0x985b40);
    add(box(.94,.035,.08),[0,.40,.38],[0,0,0],[1,1,1],0x9e6246);
  } else if (id === 'butte') {
    add(cylinder(.22,.92,1,6),[0,.5,0],[0,0,0],[.74,1,.74],0x9e6046);
    add(cylinder(.36,.36,.10,6),[0,.96,0],[0,0,0],[.74,1,.74],0xd08a5b);
    add(box(.40,.04,.04),[0,.70,.27],[0,0,0],[1,1,1],0x824b3c);
  } else if (id === 'spire') {
    add(makeRockGeometry('spire'),[0,0,0],[0,0,0],[1,1,1],0xa96548);
    add(makeRockGeometry('boulder'),[.06,.28,.02],[0,.2,0],[.38,.28,.38],0xc58258);
  } else if (id === 'canyon-wall') {
    add(box(.42,1,1.35),[0,.5,0],[0,0,0],[1,1,1],0x89513f);
    add(makeRockGeometry('spire'),[-.10,.52,-.36],[0,0,.08],[.36,.42,.42],0xa56b4d);
    add(makeRockGeometry('spire'),[.12,.50,.20],[0,0,-.10],[.32,.36,.38],0xb77b55);
    add(box(.44,.06,.62),[0,.68,.02],[0,0,0],[1,1,1],0x754637);
  } else if (id === 'ridge') {
    add(makeRockGeometry('ridge'),[0,0,0],[0,0,0],[1.25,.62,1.9],0x986148);
    add(makeRockGeometry('ridge'),[.36,.04,.12],[0,.1,0],[.82,.48,1.1],0xb97850);
  } else if (id === 'boulder') {
    add(makeRockGeometry('boulder'),[0,0,0],[0,.2,0],[1,.72,.88],0x8b7766);
    add(makeRockGeometry('boulder'),[.34,.04,.12],[0,.3,.08],[.48,.48,.42],0xa18a72);
  } else if (id === 'cactus') {
    add(cylinder(.12,.15,.82,6),[0,.41,0],[0,0,0],[1,1,1],0x527c4d);
    add(cylinder(.065,.085,.32,6),[.13,.48,0],[0,0,-Math.PI/2],[1,1,1],0x5d8954);
    add(cylinder(.055,.075,.26,6),[.28,.60,0],[0,0,0],[1,1,1],0x5d8954);
    add(cylinder(.065,.085,.28,6),[-.12,.49,0],[0,0,Math.PI/2],[1,1,1],0x477548);
    add(cylinder(.055,.075,.23,6),[-.25,.60,0],[0,0,0],[1,1,1],0x477548);
  } else if (id === 'yucca') {
    add(cylinder(.07,.10,.32,5),[0,.16,0],[0,0,0],[1,1,1],0x8c7547);
    for (let i=0;i<9;i++) {
      const angle=i*Math.PI*2/9;
      add(cone(.065,.72,5),[Math.cos(angle)*.14,.46,Math.sin(angle)*.14],[Math.cos(angle)*.62,0,-Math.sin(angle)*.62],[1,1,1],i%2?0x78834e:0x9a985d);
    }
  } else if (id === 'scrub') {
    add(makeRockGeometry('boulder'),[0,0,0],[0,.2,0],[.40,.20,.34],0x92764e);
    add(makeRockGeometry('boulder'),[-.20,.02,.08],[0,0,0],[.24,.17,.22],0xa18a58);
    add(cylinder(.02,.04,.30,4),[.08,.26,0],[0,0,-.45],[1,1,1],0x7e7049);
  } else if (id === 'station') {
    add(box(1,.46,.72),[0,.23,0],[0,0,0],[1,1,1],0xc5a17e);
    add(box(1.08,.08,.78),[0,.50,0],[0,0,0],[1,1,1],0x9f5c43);
    add(box(.30,.25,.025),[0,.28,.37],[0,0,0],[1,1,1],0x6e9aa2);
    add(box(.13,.22,.12),[.52,.18,.25],[0,0,0],[1,1,1],0xd5c09b);
    add(box(.08,.08,.08),[.52,.34,.25],[0,0,0],[1,1,1],0xd9b65d);
  } else if (id === 'shed') {
    add(box(.90,.42,.70),[0,.21,0],[0,0,0],[1,1,1],0x9b8065);
    add(cone(.68,.30,4),[0,.55,0],[0,Math.PI/4,0],[1,1,1],0x725744);
    add(box(.18,.26,.025),[0,.14,.36],[0,0,0],[1,1,1],0x493d35);
  } else if (id === 'pole') {
    add(cylinder(.035,.05,1,5),[0,.50,0],[0,0,0],[1,1,1],0x745a43);
    add(box(.62,.035,.05),[0,.86,0],[0,0,0],[1,1,1],0x6c5848);
    for (const x of [-.24,.24]) add(cylinder(.018,.018,.14,5),[x,.94,0],[0,0,0],[1,1,1],0x574f49);
  } else {
    for (const x of [-.5,0,.5]) add(box(.045,.72,.045),[x,.36,0],[0,0,0],[1,1,1],0x826447);
    for (const y of [.28,.60]) add(box(1,.055,.045),[0,y,0],[0,0,0],[1,1,1],0x9a7955);
  }

  const positions=[], colors=[], indices=[];
  let vertexOffset=0;
  for (const part of parts) {
    const matrix=new THREE.Matrix4().compose(
      new THREE.Vector3(...part.position),
      new THREE.Quaternion().setFromEuler(new THREE.Euler(...part.rotation)),
      new THREE.Vector3(...part.scale)
    );
    part.geometry.applyMatrix4(matrix);
    const attribute=part.geometry.getAttribute('position');
    const color=new THREE.Color(part.color);
    for(let i=0;i<attribute.count;i++) {
      positions.push(attribute.getX(i),attribute.getY(i),attribute.getZ(i));
      colors.push(color.r,color.g,color.b);
    }
    if(part.geometry.index) for(const index of part.geometry.index.array) indices.push(index+vertexOffset);
    else for(let i=0;i<attribute.count;i++) indices.push(i+vertexOffset);
    vertexOffset+=attribute.count;
    part.geometry.dispose();
  }
  const geometry=new THREE.BufferGeometry();
  geometry.setAttribute('position',new THREE.Float32BufferAttribute(positions,3));
  geometry.setAttribute('color',new THREE.Float32BufferAttribute(colors,3));
  geometry.setIndex(indices);
  geometry.computeVertexNormals();
  geometry.computeBoundingBox();
  geometry.translate(0,-geometry.boundingBox.min.y,0);
  geometry.computeBoundingBox();
  geometry.computeBoundingSphere();
  const boxBounds=geometry.boundingBox;
  const halfX=Math.max(Math.abs(boxBounds.min.x),Math.abs(boxBounds.max.x));
  const halfZ=Math.max(Math.abs(boxBounds.min.z),Math.abs(boxBounds.max.z));
  geometry.userData.baseAtZero=Math.abs(boxBounds.min.y)<1e-4;
  geometry.userData.horizontalHalfExtents=[halfX,halfZ];
  geometry.userData.horizontalRadius=Math.hypot(halfX,halfZ);
  geometry.userData.baseSupportRadius=Math.max(0,...parts.map(part=>part.geometry.userData.baseSupportRadius||0));
  return {
    geometry,
    material:new THREE.MeshStandardMaterial({color:0xffffff,vertexColors:true,roughness:1,flatShading:true})
  };
}

function variantSize(layer, variant, seed, profileScale) {
  let range;
  if(layer.key==='geology') {
    const sizes={
      mesa:[28,44],butte:[18,30],spire:[12,22],ridge:[18,32],boulder:[2.5,6], 'canyon-wall':[28,42]
    };
    range=sizes[variant];
  } else if(layer.key==='vegetation') {
    range=variant==='cactus'?[4,8]:variant==='yucca'?[2.5,4.5]:[1.4,2.8];
  } else {
    range=variant==='station'?[8,12]:variant==='shed'?[6,9]:variant==='pole'?[9,13]:[3,5];
  }
  const value=range[0]+hash(seed+37)*(range[1]-range[0]);
  return value*(layer.key==='geology'?profileScale:1);
}

function transformScale(layer, variant, size, seed) {
  if(layer.key==='geology'&&variant==='canyon-wall') return [size*.42,size*1.15,size*1.8];
  if(layer.key==='geology') return [
    size*(.78+hash(seed+83)*.20),
    size*(.82+hash(seed+89)*.28),
    size*(.76+hash(seed+97)*.22)
  ];
  if(layer.key==='human') return [size*1.25,size*(variant==='pole'?1.15:variant==='fence'?.35:.9),size*.9];
  return [size,size,size];
}

function lateralFootprint(geometry, scale, rotationDelta) {
  const [halfX,halfZ]=geometry.userData.horizontalHalfExtents;
  return halfX*scale[0]*Math.abs(Math.cos(rotationDelta))+
    halfZ*scale[2]*Math.abs(Math.sin(rotationDelta));
}

export class DesertComposition {
  constructor(scene,getRoadPoint,ringLength=3420) {
    if(!scene||typeof getRoadPoint!=='function') throw new TypeError('DesertComposition requires scene and road resolver');
    this.scene=scene;
    this.getRoadPoint=getRoadPoint;
    this.ringLength=Math.max(1,ringLength);
    this.group=new THREE.Group();
    this.group.name='desert-regional-composition';
    this.group.visible=false;
    scene.add(this.group);
    this.dummy=new THREE.Object3D();
    this.layers={};
    this.distance=0;
    this.origin=0;
    this.geographicField=null;
    this.geographicScratch={};
    for(const [name,definition] of Object.entries(LAYERS)) {
      const meshes=definition.variants.map(id=>{
        const entry=make(id);
        const mesh=new THREE.InstancedMesh(entry.geometry,entry.material,definition.stations*2);
        mesh.name='desert-'+id;
        mesh.frustumCulled=false;
        mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
        this.group.add(mesh);
        return {...entry,id,mesh};
      });
      this.layers[name]={
        ...definition,meshes,
        slots:Array.from({length:definition.stations},(_,slot)=>({slot,z:0,generation:0})),
        next:0
      };
    }
    this.reset(0);
  }

  getCompositionProfile(distance) { return sample(Math.max(0,distance-this.origin)); }

  setGeographicField(field) { this.geographicField = field || null; }

  choose(weights,value) {
    let pick=value*weights.reduce((sum,weight)=>sum+weight,0);
    for(let i=0;i<weights.length;i++) { pick-=weights[i]; if(pick<=0) return i; }
    return weights.length-1;
  }

  place(layer,slot) {
    const profile=this.getCompositionProfile(slot.z);
    const previous=this.getRoadPoint(slot.z-3);
    const next=this.getRoadPoint(slot.z+3);
    const roadYaw=Math.atan2(next.x-previous.x,next.z-previous.z);
    const seed=slot.slot*977+slot.generation*7919+layer.seed;
    const routePoint=this.getRoadPoint(slot.z);
    const routeGeography=this.geographicField
      ? this.geographicField.sample(routePoint.x,routePoint.z,this.geographicScratch) : null;
    let weights=profile[layer.key];
    const density=profile[layer.key+'Density'];
    let regionalWeight=1;
    if(routeGeography && layer.key==='geology') {
      const foothillWeights=[.03,.06,.04,.36,.47,.04];
      weights=foothillWeights.map((value,index)=>THREE.MathUtils.lerp(
        value,profile.geology[index],routeGeography.desertWeight
      ));
      regionalWeight=routeGeography.dryFoothillWeight*.88+routeGeography.desertWeight;
    } else if(routeGeography && layer.key==='vegetation') {
      const foothillWeights=[.02,.16,.82];
      weights=foothillWeights.map((value,index)=>THREE.MathUtils.lerp(
        value,profile.vegetation[index],routeGeography.desertWeight
      ));
      regionalWeight=routeGeography.inlandHillWeight*.34+
        routeGeography.dryFoothillWeight*.86+routeGeography.desertWeight;
    } else if(routeGeography && layer.key==='human') {
      regionalWeight=routeGeography.desertWeight;
    }

    for(let sideIndex=0;sideIndex<2;sideIndex++) {
      const side=sideIndex?1:-1;
      const randomSeed=seed+sideIndex*104729;
      const cluster=.62+.52*(Math.sin((slot.z+side*83)*.008+layer.seed*.0001)+1)*.5;
      const variantIndex=this.choose(weights,hash(randomSeed+23));
      const variant=layer.variants[variantIndex];
      const size=variantSize(layer,variant,randomSeed,profile.scale);
      const scale=transformScale(layer,variant,size,randomSeed);
      const yawJitter=layer.key==='geology'&&variant==='canyon-wall'
        ? (hash(randomSeed+71)-.5)*.08
        : (hash(randomSeed+71)-.5)*.42;
      const rotationDelta=yawJitter;
      const footprint=lateralFootprint(layer.meshes[variantIndex].geometry,scale,rotationDelta);
      const offsetRange=layer.key==='geology'?profile.geologyOffset:layer.offset;
      const requestedOffset=offsetRange[0]+hash(randomSeed+53)*(offsetRange[1]-offsetRange[0]);
      const safeOffset=Math.max(requestedOffset,ROAD_EDGE+ROAD_EDGE_CLEARANCE+footprint);
      const point=this.getRoadPoint(slot.z,side*safeOffset);
      const x=Number.isFinite(point.x)?point.x:0;
      const z=Number.isFinite(point.z)?point.z:slot.z;
      const y=(Number.isFinite(point.y)?point.y:0)+.025;
      const geography=this.geographicField
        ? this.geographicField.sample(x,z,this.geographicScratch) : null;
      let spatialWeight=regionalWeight;
      if(geography && layer.key==='geology') {
        spatialWeight=THREE.MathUtils.clamp(
          geography.dryFoothillWeight*.88+geography.desertWeight,0,1
        );
      } else if(geography && layer.key==='vegetation') {
        spatialWeight=THREE.MathUtils.clamp(
          geography.inlandHillWeight*.34+geography.dryFoothillWeight*.86+
          geography.desertWeight,0,1
        );
      } else if(geography && layer.key==='human') {
        spatialWeight=geography.desertWeight;
      }
      const active=hash(randomSeed+11)<density*cluster*spatialWeight;
      const index=slot.slot*2+sideIndex;

      for(let meshIndex=0;meshIndex<layer.meshes.length;meshIndex++) {
        const entry=layer.meshes[meshIndex];
        const visible=active&&meshIndex===variantIndex;
        this.dummy.position.set(visible?x:0,visible?y:0,visible?z:0);
        this.dummy.rotation.set(0,roadYaw+yawJitter,0);
        if(!visible) this.dummy.scale.setScalar(HIDDEN_SCALE);
        else this.dummy.scale.set(...scale);
        this.dummy.updateMatrix();
        entry.mesh.setMatrixAt(index,this.dummy.matrix);
      }
    }
  }

  updateLayer(layer,distance,force=false) {
    let changed=false;
    if(force) {
      for(const slot of layer.slots) {
        slot.z=distance+60+slot.slot*this.ringLength/layer.stations;
        slot.generation=Math.floor(distance/this.ringLength);
        this.place(layer,slot);
      }
      layer.next=0;
      changed=true;
    } else {
      let processed=0;
      while(processed<layer.slots.length) {
        const slot=layer.slots[layer.next];
        if(slot.z>=distance-100) break;
        do { slot.z+=this.ringLength; slot.generation++; } while(slot.z<distance-100);
        this.place(layer,slot);
        layer.next=(layer.next+1)%layer.slots.length;
        processed++;
        changed=true;
      }
    }
    if(changed) for(const entry of layer.meshes) entry.mesh.instanceMatrix.needsUpdate=true;
  }

  reset(distance=0) {
    this.distance=distance;
    this.origin=distance;
    for(const layer of Object.values(this.layers)) this.updateLayer(layer,distance,true);
  }

  update(distance) {
    const previousDistance=this.distance;
    const reset=distance<previousDistance||distance-previousDistance>this.ringLength;
    if(distance<previousDistance) this.origin=distance;
    this.distance=distance;
    for(const layer of Object.values(this.layers)) this.updateLayer(layer,distance,reset);
  }

  refreshRoadAlignment() {
    for(const layer of Object.values(this.layers)) {
      for(const slot of layer.slots) this.place(layer,slot);
      for(const entry of layer.meshes) entry.mesh.instanceMatrix.needsUpdate=true;
    }
  }

  dispose() {
    this.scene.remove(this.group);
    for(const layer of Object.values(this.layers)) for(const entry of layer.meshes) {
      this.group.remove(entry.mesh);
      entry.mesh.dispose();
      entry.geometry.dispose();
      entry.material.dispose();
    }
  }
}
