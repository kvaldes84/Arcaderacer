import assert from 'node:assert/strict';
import { getPersonalBest, recordPersonalBest } from '../src/scoring/PersonalRecords.js';

class MemoryStorage {
  constructor(entries = {}) { this.values = new Map(Object.entries(entries)); }
  getItem(key) { return this.values.has(key) ? this.values.get(key) : null; }
  setItem(key, value) { this.values.set(key, String(value)); }
}

const storage = new MemoryStorage({ 'neon-run-best': '940' });
assert.equal(getPersonalBest('ENDLESS', storage), 940,
  'legacy best score should migrate into the Endless record');
assert.equal(getPersonalBest('BUMP_JUMP', storage), 940,
  'legacy shared best should be preserved when initializing Bump & Jump');
assert.equal(getPersonalBest('ELIMINATION_CUP', storage), 0,
  'Cup starts with its own points record');

const endless = recordPersonalBest('ENDLESS', 1000, storage);
assert.deepEqual(endless, { previous: 940, best: 1000, isNewBest: true });
assert.deepEqual(recordPersonalBest('ENDLESS', 900, storage),
  { previous: 1000, best: 1000, isNewBest: false });
assert.equal(getPersonalBest('BUMP_JUMP', storage), 940,
  'improving Endless must not alter the Bump & Jump record');
assert.deepEqual(recordPersonalBest('BUMP_JUMP', 1200, storage),
  { previous: 940, best: 1200, isNewBest: true });
assert.deepEqual(recordPersonalBest('ELIMINATION_CUP', 12, storage),
  { previous: 0, best: 12, isNewBest: true });
assert.equal(getPersonalBest('ELIMINATION_CUP', storage), 12);
assert.equal(getPersonalBest('UNKNOWN_MODE', storage), 0);

console.log('Personal records checks passed: legacy migration, independent mode records and new-best detection.');
