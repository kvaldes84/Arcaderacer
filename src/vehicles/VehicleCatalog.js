import { CONFIG } from '../config.js';
import { applyDefaultVehicleBounds } from './VehicleBounds.js';
import { createCar, createIROC } from '../vehicles.js';
import { createFerrariF40 } from './FerrariF40.js';
import { createMustangGT50 } from './MustangGT50.js';
import { createBroncoII } from './BroncoIIEddieBauer.js';
export const VEHICLE_SELECTION_STORAGE_KEY = 'arcaderacer-selected-player-vehicle';
export const VEHICLE_PAINT_STORAGE_KEY = 'arcaderacer-selected-player-paints';
const paint = (id,name,body,secondary=null) => Object.freeze({id,name,body,secondary:secondary??body});
export const VEHICLE_CATALOG = Object.freeze([
 Object.freeze({id:'default',name:'MAIN',paints:Object.freeze([
  paint('neon-crimson','NEON CRIMSON',0xf02d55),paint('electric-blue','ELECTRIC BLUE',0x176fe8,0xc5d5e4),
  paint('arctic-white','ARCTIC WHITE',0xe9edf0,0x24ddeb),paint('voltage-purple','VOLTAGE PURPLE',0x7139c8,0xc7f23a)
 ]),create:p=>createCar(p.body,0)}),
 Object.freeze({id:'iroc',name:'IROC',paints:Object.freeze([
  paint('iroc-redline','IROC REDLINE',0xd92332),paint('polar-white','POLAR WHITE',0xe8e8e2,0xc91e32),
  paint('midnight-black','MIDNIGHT BLACK',0x171a20,0xc6a15b),paint('atlantic-blue','ATLANTIC BLUE',0x174c91,0xbfc8d0)
 ]),create:p=>createIROC(p.body)}),
 Object.freeze({id:'f40',name:'F40',paints:Object.freeze([
  paint('rosso-corsa','ROSSO CORSA',0xd71920),paint('giallo-modena','GIALLO MODENA',0xf4cf16),
  paint('nero-competizione','NERO COMPETIZIONE',0x17191d),paint('argento-corse','ARGENTO CORSE',0xb9c1c8)
 ]),create:p=>createFerrariF40(p.body)}),
 Object.freeze({id:'mustang',name:'GT',paints:Object.freeze([
  paint('oxford-white','OXFORD WHITE',0xe8e7df,0x193d75),paint('bright-red','BRIGHT RED',0xc92532,0x292d32),
  paint('shadow-black','SHADOW BLACK',0x17191d,0xaeb8c0),paint('teal-metallic','TEAL METALLIC',0x167d83,0x292e34)
 ]),create:p=>createMustangGT50(p.body,p.secondary)}),
 Object.freeze({id:'bronco2',name:'BRONCO II',paints:Object.freeze([
  paint('eddie-bauer-burgundy','EDDIE BAUER BURGUNDY',0x74323a,0xc8b99d),paint('evergreen','EVERGREEN',0x244d3b,0xc9b99a),
  paint('deep-navy','DEEP NAVY',0x233c59,0xb9b5a7),paint('silver-gray','SILVER GRAY',0x777d82)
 ]),create:p=>createBroncoII({body:p.body,secondary:p.secondary})})
]);
const VEHICLE_IDS=new Set(VEHICLE_CATALOG.map(v=>v.id));
export const NPC_RACER_VEHICLE_IDS=Object.freeze(['default','iroc','f40','mustang','bronco2']);
export const NPC_CAR_VEHICLE_IDS=Object.freeze(['iroc','f40','mustang']);
export function normalizeVehicleId(id){return VEHICLE_IDS.has(id)?id:'default';}
function readPaintSelections(){try{const v=JSON.parse(globalThis.localStorage?.getItem(VEHICLE_PAINT_STORAGE_KEY)||'{}');return v&&typeof v==='object'&&!Array.isArray(v)?v:{};}catch{return {};}}
export function getSelectedPaintIndex(id){const v=VEHICLE_CATALOG.find(x=>x.id===normalizeVehicleId(id));const n=readPaintSelections()[v.id];return Number.isInteger(n)&&n>=0&&n<v.paints.length?n:0;}
export function setSelectedPaintIndex(id,index){const v=VEHICLE_CATALOG.find(x=>x.id===normalizeVehicleId(id));const n=((Math.trunc(Number(index)||0)%v.paints.length)+v.paints.length)%v.paints.length;const saved=readPaintSelections();saved[v.id]=n;try{globalThis.localStorage?.setItem(VEHICLE_PAINT_STORAGE_KEY,JSON.stringify(saved));}catch{}return n;}
export function getSelectedVehicleId(){try{return normalizeVehicleId(globalThis.localStorage?.getItem(VEHICLE_SELECTION_STORAGE_KEY));}catch{return 'default';}}
export function setSelectedVehicleId(id){const n=normalizeVehicleId(id);try{globalThis.localStorage?.setItem(VEHICLE_SELECTION_STORAGE_KEY,n);}catch{}return n;}
export function createVehicleModel(id,options={}){const n=normalizeVehicleId(id),v=VEHICLE_CATALOG.find(x=>x.id===n);const p=Number.isInteger(options.paintIndex)?Math.max(0,Math.min(v.paints.length-1,options.paintIndex)):getSelectedPaintIndex(n);const model=v.create(v.paints[p]);return n==='default'?applyDefaultVehicleBounds(model,CONFIG):model;}
export function createOpponentVehicleModel(id,color,style=0){const n=normalizeVehicleId(id);return n==='default'?applyDefaultVehicleBounds(createCar(color??CONFIG.COLORS.PLAYER,style),CONFIG):createVehicleModel(n,{paintIndex:0});}
