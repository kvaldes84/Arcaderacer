const STORAGE_KEYS = Object.freeze({
  ELIMINATION_CUP: 'neon-run-personal-best-cup-v1',
  ENDLESS: 'neon-run-personal-best-endless-v1',
  BUMP_JUMP: 'neon-run-personal-best-bump-jump-v1'
});
const LEGACY_KEY = 'neon-run-best';

function getStorage() {
  try { return globalThis.localStorage; } catch { return null; }
}

function readScore(storage, key) {
  try {
    const value = Number(storage?.getItem(key));
    return Number.isSafeInteger(value) && value >= 0 ? value : 0;
  } catch { return 0; }
}

function writeScore(storage, key, score) {
  try { storage?.setItem(key, String(score)); } catch {}
}

export function getPersonalBest(mode, storage = getStorage()) {
  const key = STORAGE_KEYS[mode];
  if (!key) return 0;
  try {
    const saved = storage?.getItem(key);
    if (saved !== null && saved !== undefined) return readScore(storage, key);
  } catch { return 0; }

  // Older builds stored Endless and Bump & Jump records under one shared key.
  // Seed each mode's new independent record from that legacy value so an
  // existing player's displayed best is never silently discarded.
  const legacy = mode === 'ENDLESS' || mode === 'BUMP_JUMP'
    ? readScore(storage, LEGACY_KEY)
    : 0;
  if (legacy > 0) writeScore(storage, key, legacy);
  return legacy;
}

export function recordPersonalBest(mode, score, storage = getStorage()) {
  const key = STORAGE_KEYS[mode];
  const normalized = Number.isFinite(Number(score))
    ? Math.max(0, Math.floor(Number(score))) : 0;
  const previous = getPersonalBest(mode, storage);
  const best = Math.max(previous, normalized);
  if (key) writeScore(storage, key, best);
  return { previous, best, isNewBest: normalized > previous };
}
