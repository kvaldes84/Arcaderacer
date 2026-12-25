import { HIGH_SCORE_MODES } from './modes.js';
import {
  HIGH_SCORES_API_BASE_URL,
  HIGH_SCORES_REFRESH_INTERVAL_MS,
  HIGH_SCORES_REQUEST_TIMEOUT_MS
} from './config.js';

const BOARD_CACHE_KEY = 'neon-run-global-high-scores-v1';
const SUBMISSION_QUEUE_KEY = 'neon-run-high-score-queue-v1';
const LAST_FETCH_ATTEMPT_KEY = 'neon-run-high-score-last-fetch-v1';
const LAST_QUEUE_RETRY_KEY = 'neon-run-high-score-last-retry-v1';
const MAX_QUEUE_SIZE = 20;

function getStorage() {
  try { return globalThis.localStorage; } catch { return null; }
}
function safeRead(storage, key, fallback) {
  try {
    const value = storage?.getItem(key);
    return value ? JSON.parse(value) : fallback;
  } catch { return fallback; }
}
function safeWrite(storage, key, value) {
  try { storage?.setItem(key, JSON.stringify(value)); return true; } catch { return false; }
}
function emptyBoards() {
  return Object.fromEntries(HIGH_SCORE_MODES.map(mode => [mode.id, []]));
}
function validBoards(value) {
  if (!value || typeof value !== 'object' || !value.boards) return null;
  const boards = emptyBoards();
  for (const mode of HIGH_SCORE_MODES) {
    const entries = value.boards[mode.id];
    if (!Array.isArray(entries)) continue;
    boards[mode.id] = entries.slice(0, 10).filter(entry =>
      entry && Number.isInteger(entry.score) && entry.score >= 0 &&
      /^[A-Z]{3}$/.test(entry.initials) && typeof entry.date === 'string'
    );
  }
  return boards;
}
function compareEntries(a, b) {
  return b.score - a.score || String(a.date).localeCompare(String(b.date));
}

export class HighScoresService {
  constructor({
    apiBaseUrl = HIGH_SCORES_API_BASE_URL,
    fetchImpl = globalThis.fetch?.bind(globalThis),
    storage = getStorage(),
    now = () => Date.now()
  } = {}) {
    this.apiBaseUrl = String(apiBaseUrl || '').replace(/\/+$/, '');
    this.fetchImpl = fetchImpl;
    this.storage = storage;
    this.now = now;
    this.memoryQueue = [];
    this.lastFetchAttemptAt = Number(safeRead(this.storage, LAST_FETCH_ATTEMPT_KEY, 0)) || 0;
    this.lastQueueRetryAt = Number(safeRead(this.storage, LAST_QUEUE_RETRY_KEY, 0)) || 0;
  }

  get configured() {
    return /^https:\/\//i.test(this.apiBaseUrl) && typeof this.fetchImpl === 'function';
  }
  getCache() {
    const cached = safeRead(this.storage, BOARD_CACHE_KEY, null);
    const boards = validBoards(cached);
    return boards ? { boards, fetchedAt: Number(cached.fetchedAt) || 0 } : null;
  }
  getBoards() {
    return this.getCache()?.boards || emptyBoards();
  }
  isValidRun(run) {
    const mode = HIGH_SCORE_MODES.find(item => item.id === run?.mode);
    const score = run?.score;
    const distanceMeters = Math.floor(Number(run?.distanceMeters));
    if (!mode || !Number.isSafeInteger(score) || score < 0 || score > mode.maxScore ||
        !Number.isSafeInteger(distanceMeters) || distanceMeters < 0) return false;
    if (mode.maxDistanceMeters !== null && distanceMeters > mode.maxDistanceMeters) return false;
    if (mode.maxPointsPerMile === null) return true;

    const miles = distanceMeters / 1609.34;
    const minimum = Math.max(0, Math.floor(miles * mode.minPointsPerMile) - 1);
    const maximum = Math.floor(miles * mode.maxPointsPerMile) + 1;
    return score >= minimum && score <= maximum;
  }
  qualifies(modeId, score, distanceMeters) {
    const mode = HIGH_SCORE_MODES.find(item => item.id === modeId);
    if (!mode || !Number.isSafeInteger(score) || score < 0 || score > mode.maxScore) return false;
    if (distanceMeters !== undefined && !this.isValidRun({ mode: modeId, score, distanceMeters })) return false;
    const cache = this.getCache();
    if (!cache) return true;
    const board = cache.boards[modeId] || [];
    return board.length < 10 || score > board[board.length - 1].score;
  }
  async request(path, options = {}) {
    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(), HIGH_SCORES_REQUEST_TIMEOUT_MS);
    try {
      return await this.fetchImpl(this.apiBaseUrl + path, { ...options, signal: controller.signal });
    } finally { clearTimeout(timeout); }
  }
  async fetchBoards({ force = false } = {}) {
    const cached = this.getCache();
    if (!this.configured) {
      return { available: false, configured: false, cached: !!cached, boards: cached?.boards || emptyBoards() };
    }
    const now = this.now();
    if (!force && cached && now - cached.fetchedAt < HIGH_SCORES_REFRESH_INTERVAL_MS) {
      return { available: true, configured: true, cached: true, boards: cached.boards };
    }
    if (!force && this.lastFetchAttemptAt && now - this.lastFetchAttemptAt < HIGH_SCORES_REFRESH_INTERVAL_MS) {
      return { available: !!cached, configured: true, cached: !!cached, boards: cached?.boards || emptyBoards() };
    }
    this.lastFetchAttemptAt = now;
    safeWrite(this.storage, LAST_FETCH_ATTEMPT_KEY, now);
    try {
      const response = await this.request('/scores', { method: 'GET', headers: { Accept: 'application/json' } });
      if (!response.ok) throw new Error('Leaderboard request failed: ' + response.status);
      const payload = await response.json();
      const boards = validBoards(payload);
      if (!boards) throw new Error('Leaderboard response was invalid');
      safeWrite(this.storage, BOARD_CACHE_KEY, { fetchedAt: this.now(), boards });
      return { available: true, configured: true, cached: false, boards };
    } catch {
      return { available: false, configured: true, cached: !!cached, boards: cached?.boards || emptyBoards() };
    }
  }
  readQueue() {
    const queue = safeRead(this.storage, SUBMISSION_QUEUE_KEY, this.memoryQueue);
    return Array.isArray(queue) ? queue.filter(item =>
      item && HIGH_SCORE_MODES.some(mode => mode.id === item.mode) &&
      /^[A-Z]{3}$/.test(item.initials) && Number.isSafeInteger(item.score) &&
      Number.isFinite(item.distanceMeters)
    ).slice(0, MAX_QUEUE_SIZE) : [];
  }
  writeQueue(queue) {
    this.memoryQueue = queue.slice(0, MAX_QUEUE_SIZE);
    safeWrite(this.storage, SUBMISSION_QUEUE_KEY, this.memoryQueue);
  }
  queueSubmission(entry) {
    const queue = this.readQueue();
    if (queue.length >= MAX_QUEUE_SIZE) queue.shift();
    queue.push({ ...entry, queuedAt: this.now() });
    this.writeQueue(queue);
  }
  updateCachedBoard(entry) {
    const cache = this.getCache();
    if (!cache) return;
    const board = [...(cache.boards[entry.mode] || []), entry].sort(compareEntries).slice(0, 10);
    cache.boards[entry.mode] = board;
    safeWrite(this.storage, BOARD_CACHE_KEY, { fetchedAt: cache.fetchedAt, boards: cache.boards });
  }
  async send(entry) {
    if (!this.configured) return { status: 'unavailable' };
    try {
      const response = await this.request('/scores', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Accept: 'application/json' },
        body: JSON.stringify({
          mode: entry.mode,
          initials: entry.initials,
          score: entry.score,
          distanceMeters: Math.max(0, Math.floor(entry.distanceMeters || 0))
        })
      });
      const payload = await response.json().catch(() => ({}));
      if (response.ok && payload.accepted && payload.entry) {
        this.updateCachedBoard(payload.entry);
        return { status: 'accepted', entry: payload.entry };
      }
      if (response.status === 409 || payload.reason === 'not_qualified') return { status: 'not_qualified' };
      if (response.status >= 400 && response.status < 500 && response.status !== 429) {
        return { status: 'rejected', reason: payload.reason || 'invalid_submission' };
      }
      return { status: 'retry' };
    } catch { return { status: 'retry' }; }
  }
  async submitScore(entry) {
    const result = await this.send(entry);
    if (result.status === 'retry' || result.status === 'unavailable') {
      this.queueSubmission(entry);
      return { status: 'queued' };
    }
    return result;
  }
  async retryQueued({ force = false } = {}) {
    if (!this.configured) return { attempted: 0, accepted: 0, entries: [] };
    const queue = this.readQueue();
    if (!queue.length) return { attempted: 0, accepted: 0, entries: [] };
    const now = this.now();
    if (!force && this.lastQueueRetryAt && now - this.lastQueueRetryAt < HIGH_SCORES_REFRESH_INTERVAL_MS) {
      return { attempted: 0, accepted: 0, entries: [] };
    }
    this.lastQueueRetryAt = now;
    safeWrite(this.storage, LAST_QUEUE_RETRY_KEY, now);
    const remaining = [];
    let accepted = 0;
    const acceptedEntries = [];
    for (const entry of queue) {
      const result = await this.send(entry);
      if (result.status === 'accepted' || result.status === 'not_qualified' || result.status === 'rejected') {
        if (result.status === 'accepted') {
          accepted++;
          acceptedEntries.push(result.entry);
        }
      } else remaining.push(entry);
    }
    this.writeQueue(remaining);
    return { attempted: queue.length, accepted, entries: acceptedEntries };
  }
}
