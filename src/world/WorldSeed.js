import { createRng } from '../rng/mulberry32.js';

export const WORLD_SEED_HASH_VERSION = 1;

export function hashWorldString(value, seed = 0x811c9dc5) {
  if (typeof value !== 'string') throw new TypeError('World seed hash input must be a string.');
  let hash = seed >>> 0;
  for (let i = 0; i < value.length; i++) {
    hash ^= value.charCodeAt(i);
    hash = Math.imul(hash, 0x01000193) >>> 0;
  }
  return hash >>> 0;
}

export function normalizeWorldSeed(seed) {
  if (typeof seed === 'number' && Number.isFinite(seed)) return Math.trunc(seed) >>> 0;
  if (typeof seed === 'string' && seed.trim()) return hashWorldString(seed.trim());
  throw new TypeError('World seed must be a finite number or non-empty string.');
}

function encodeSeedPart(value) {
  if (typeof value === 'string') return 'string:' + value.length + ':' + value;
  if (typeof value === 'number' && Number.isFinite(value)) return 'number:' + String(value);
  if (typeof value === 'boolean') return 'boolean:' + (value ? '1' : '0');
  if (value === null) return 'null:';
  throw new TypeError('Seed namespaces accept only strings, finite numbers, booleans or null.');
}

export function deriveWorldSeed(rootSeed, namespace, ...parts) {
  if (typeof namespace !== 'string' || !namespace.trim()) {
    throw new TypeError('World seed namespace must be a non-empty string.');
  }
  let hash = normalizeWorldSeed(rootSeed) ^ 0x9e3779b9;
  for (const part of [namespace, ...parts]) {
    hash = hashWorldString(encodeSeedPart(part), hash ^ 0x85ebca6b);
    hash = Math.imul(hash ^ (hash >>> 16), 0xc2b2ae35) >>> 0;
  }
  return hash >>> 0;
}

export function createWorldRng(rootSeed, namespace, ...parts) {
  return createRng(deriveWorldSeed(rootSeed, namespace, ...parts));
}
