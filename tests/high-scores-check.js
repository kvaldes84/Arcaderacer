import assert from 'node:assert/strict';
import { HighScoresService } from '../src/high-scores/HighScoresService.js';

class MemoryStorage {
  constructor() { this.values = new Map(); }
  getItem(key) { return this.values.get(key) ?? null; }
  setItem(key, value) { this.values.set(key, String(value)); }
}

const modes = ['ELIMINATION_CUP', 'ENDLESS', 'BUMP_JUMP'];
const storage = new MemoryStorage();
let now = 1000000;
let getCount = 0;
const initialBoards = Object.fromEntries(modes.map(mode => [mode, []]));
const service = new HighScoresService({
  apiBaseUrl: 'https://scores.example.test',
  storage,
  now: () => now,
  fetchImpl: async (url, options = {}) => {
    if (options.method === 'POST') {
      const body = JSON.parse(options.body);
      return new Response(JSON.stringify({
        accepted: true,
        entry: { id: 7, mode: body.mode, initials: body.initials, score: body.score, date: '2026-12-24T00:00:00.000Z' }
      }), { status: 201, headers: { 'Content-Type': 'application/json' } });
    }
    getCount++;
    return new Response(JSON.stringify({ boards: initialBoards }), {
      status: 200, headers: { 'Content-Type': 'application/json' }
    });
  }
});

assert.equal(service.configured, true);
const fetched = await service.fetchBoards();
assert.equal(fetched.available, true);
assert.equal(getCount, 1);
assert.deepEqual(Object.keys(service.getBoards()).sort(), modes.slice().sort());
await service.fetchBoards();
assert.equal(getCount, 1, 'fresh boards should not be fetched again');
now += 180001;
await service.fetchBoards();
assert.equal(getCount, 2, 'boards may refresh after the three-minute interval');

const fullBoard = Array.from({ length: 10 }, (_, index) => ({
  id: index + 1, mode: 'ENDLESS', initials: 'AAA',
  score: 109 - index, date: new Date(1000 + index).toISOString()
}));
storage.setItem('neon-run-global-high-scores-v1', JSON.stringify({
  fetchedAt: now,
  boards: { ...initialBoards, ENDLESS: fullBoard }
}));
assert.equal(service.qualifies('ENDLESS', 100), false, 'an equal score cannot displace an earlier tie');
assert.equal(service.qualifies('ENDLESS', 101), true, 'a score above the tenth entry qualifies');
assert.equal(service.qualifies('BUMP_JUMP', 10), true, 'boards are separated by mode');
assert.equal(service.isValidRun({ mode: 'BUMP_JUMP', score: 1499, distanceMeters: 2414 }), true,
  'Bump & Jump runs beyond one mile remain eligible');
assert.equal(service.isValidRun({ mode: 'ENDLESS', score: 1800, distanceMeters: 2414 }), true,
  'Endless runs beyond one mile remain eligible');
assert.equal(service.isValidRun({ mode: 'BUMP_JUMP', score: 1900, distanceMeters: 2414 }), false,
  'Bump & Jump scores above the distance-based ceiling are rejected');
assert.equal(service.isValidRun({ mode: 'ENDLESS', score: 1200, distanceMeters: 2414 }), false,
  'Endless scores below the distance-based floor are rejected');
assert.equal(service.qualifies('ELIMINATION_CUP', 16), false, 'Cup scores cannot exceed the 15-point ruleset');

let failedFetchCount = 0;
const throttledFetch = new HighScoresService({
  apiBaseUrl: 'https://throttled.example.test',
  storage: new MemoryStorage(),
  now: () => now,
  fetchImpl: async () => { failedFetchCount++; throw new Error('offline'); }
});
await throttledFetch.fetchBoards();
await throttledFetch.fetchBoards();
assert.equal(failedFetchCount, 1, 'failed GET attempts must also be throttled');
now += 180001;
await throttledFetch.fetchBoards();
assert.equal(failedFetchCount, 2, 'a failed GET may retry after the refresh interval');

let retryPostCount = 0;
const throttledQueue = new HighScoresService({
  apiBaseUrl: 'https://queue.example.test',
  storage: new MemoryStorage(),
  now: () => now,
  fetchImpl: async () => {
    retryPostCount++;
    return new Response('{}', { status: 503, headers: { 'Content-Type': 'application/json' } });
  }
});
throttledQueue.queueSubmission({ mode: 'BUMP_JUMP', initials: 'ABC', score: 100, distanceMeters: 161 });
await throttledQueue.retryQueued();
await throttledQueue.retryQueued();
assert.equal(retryPostCount, 1, 'queued submissions must not retry repeatedly on rapid screen opens');
now += 180001;
await throttledQueue.retryQueued();
assert.equal(retryPostCount, 2, 'queued submissions retry after the throttle interval');

const offline = new HighScoresService({
  apiBaseUrl: 'https://offline.example.test',
  storage: new MemoryStorage(),
  fetchImpl: async () => { throw new Error('offline'); }
});
const queued = await offline.submitScore({
  mode: 'BUMP_JUMP', initials: 'ABC', score: 100, distanceMeters: 160934
});
assert.equal(queued.status, 'queued');
assert.equal(offline.readQueue().length, 1, 'failed submissions must be retained locally');

const noBackend = new HighScoresService({ apiBaseUrl: '', storage: new MemoryStorage() });
assert.equal(noBackend.configured, false);
const unavailable = await noBackend.fetchBoards();
assert.equal(unavailable.configured, false);
assert.equal(unavailable.available, false);

const accepted = await service.submitScore({
  mode: 'ENDLESS', initials: 'XYZ', score: 500, distanceMeters: 160934
});
assert.equal(accepted.status, 'accepted');
assert.equal(service.getBoards().ENDLESS.some(entry => entry.id === 7), true);

console.log('High score client cache, qualification, mode separation, offline queue and submission checks passed.');
