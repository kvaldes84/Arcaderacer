import { CONFIG } from '../config.js';
import { applyDefaultVehicleBounds } from './VehicleBounds.js';
import { createCar, createIROC } from '../vehicles.js';
import { createFerrariF40 } from './FerrariF40.js';
import { createMustangGT50 } from './MustangGT50.js';
import { createBroncoII } from './BroncoIIEddieBauer.js';

export const VEHICLE_SELECTION_STORAGE_KEY = 'arcaderacer-selected-player-vehicle';

export const VEHICLE_CATALOG = Object.freeze([
  Object.freeze({ id: 'default', name: 'DEFAULT VEHICLE', create: () => createCar(CONFIG.COLORS.PLAYER, 0) }),
  Object.freeze({ id: 'iroc', name: 'IROC', create: () => createIROC() }),
  Object.freeze({ id: 'f40', name: '1988 FERRARI F40', create: () => createFerrariF40() }),
  Object.freeze({ id: 'mustang', name: '1989 MUSTANG GT 5.0', create: () => createMustangGT50() }),
  Object.freeze({ id: 'bronco2', name: '1989 BRONCO II EDDIE BAUER 4×4', create: () => createBroncoII() })
]);

const VEHICLE_IDS = new Set(VEHICLE_CATALOG.map(vehicle => vehicle.id));

// Cup rivals and Bump & Jump pursuers may use the four new player models.
// Civilian traffic deliberately continues to use only its existing traffic fleet.
export const NPC_RACER_VEHICLE_IDS = Object.freeze([
  'default', 'iroc', 'f40', 'mustang', 'bronco2'
]);
export const NPC_CAR_VEHICLE_IDS = Object.freeze(['iroc', 'f40', 'mustang']);

export function normalizeVehicleId(id) {
  return VEHICLE_IDS.has(id) ? id : 'default';
}

export function getSelectedVehicleId() {
  try {
    return normalizeVehicleId(globalThis.localStorage?.getItem(VEHICLE_SELECTION_STORAGE_KEY));
  } catch {
    return 'default';
  }
}

export function setSelectedVehicleId(id) {
  const normalized = normalizeVehicleId(id);
  try {
    globalThis.localStorage?.setItem(VEHICLE_SELECTION_STORAGE_KEY, normalized);
  } catch {}
  return normalized;
}

export function createVehicleModel(id, options = {}) {
  const normalized = normalizeVehicleId(id);
  if (normalized === 'default') {
    return applyDefaultVehicleBounds(createCar(options.color ?? CONFIG.COLORS.PLAYER, options.style ?? 0), CONFIG);
  }
  return VEHICLE_CATALOG.find(vehicle => vehicle.id === normalized).create();
}

export function createOpponentVehicleModel(id, color, style = 0) {
  const normalized = normalizeVehicleId(id);
  return normalized === 'default'
    ? applyDefaultVehicleBounds(createCar(color ?? CONFIG.COLORS.PLAYER, style), CONFIG)
    : createVehicleModel(normalized);
}
