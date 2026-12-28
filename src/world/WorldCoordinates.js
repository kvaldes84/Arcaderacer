export const WORLD_COORDINATE_SYSTEM = Object.freeze({
  handedness: 'right',
  upAxis: 'y',
  eastAxis: 'x',
  northAxis: 'z',
  positiveNorth: true,
  units: 'meters'
});

export function validateWorldBounds(bounds) {
  if (!bounds || !['minX', 'maxX', 'minZ', 'maxZ'].every(key => Number.isFinite(bounds[key]))) {
    throw new TypeError('World bounds require finite minX, maxX, minZ and maxZ values.');
  }
  if (bounds.maxX <= bounds.minX || bounds.maxZ <= bounds.minZ) {
    throw new RangeError('World bounds must have positive width and height.');
  }
  return Object.freeze({
    minX: bounds.minX,
    maxX: bounds.maxX,
    minZ: bounds.minZ,
    maxZ: bounds.maxZ,
    width: bounds.maxX - bounds.minX,
    height: bounds.maxZ - bounds.minZ
  });
}

export function worldPointFromNormalized(u, v, bounds, out = {}) {
  if (!Number.isFinite(u) || !Number.isFinite(v)) throw new TypeError('Normalized world coordinates must be finite.');
  const b = validateWorldBounds(bounds);
  out.x = b.minX + u * b.width;
  out.z = b.minZ + v * b.height;
  return out;
}

export function normalizedWorldPoint(x, z, bounds, out = {}) {
  if (!Number.isFinite(x) || !Number.isFinite(z)) throw new TypeError('World coordinates must be finite.');
  const b = validateWorldBounds(bounds);
  out.u = (x - b.minX) / b.width;
  out.v = (z - b.minZ) / b.height;
  return out;
}

// Render-tile dimensions are intentionally not fixed here. Callers must supply
// a cell size chosen by the world-indexing/profiling stage.
export function getMacroCellAddress(x, z, bounds, cellSizeMeters) {
  if (!Number.isFinite(x) || !Number.isFinite(z)) throw new TypeError('Macro-cell sample coordinates must be finite.');
  if (!Number.isFinite(cellSizeMeters) || cellSizeMeters <= 0) {
    throw new RangeError('Macro-cell size must be positive and finite.');
  }
  const b = validateWorldBounds(bounds);
  const column = x === b.maxX
    ? Math.ceil(b.width / cellSizeMeters) - 1
    : Math.floor((x - b.minX) / cellSizeMeters);
  const row = z === b.maxZ
    ? Math.ceil(b.height / cellSizeMeters) - 1
    : Math.floor((z - b.minZ) / cellSizeMeters);
  return Object.freeze({ column, row });
}

export function getMacroCellKey(address) {
  if (!address || !Number.isInteger(address.column) || !Number.isInteger(address.row)) {
    throw new TypeError('Macro-cell address requires integer column and row values.');
  }
  return address.column + ':' + address.row;
}

export function getMacroCellBounds(address, bounds, cellSizeMeters) {
  if (!address || !Number.isInteger(address.column) || !Number.isInteger(address.row)) {
    throw new TypeError('Macro-cell address requires integer column and row values.');
  }
  if (!Number.isFinite(cellSizeMeters) || cellSizeMeters <= 0) {
    throw new RangeError('Macro-cell size must be positive and finite.');
  }
  const b = validateWorldBounds(bounds);
  const rawMinX = b.minX + address.column * cellSizeMeters;
  const rawMaxX = rawMinX + cellSizeMeters;
  const rawMinZ = b.minZ + address.row * cellSizeMeters;
  const rawMaxZ = rawMinZ + cellSizeMeters;
  const minX = Math.max(b.minX, rawMinX);
  const maxX = Math.min(b.maxX, rawMaxX);
  const minZ = Math.max(b.minZ, rawMinZ);
  const maxZ = Math.min(b.maxZ, rawMaxZ);
  if (maxX <= minX || maxZ <= minZ) return null;
  return Object.freeze({ minX, maxX, minZ, maxZ, width: maxX - minX, height: maxZ - minZ });
}
