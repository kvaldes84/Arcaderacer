import { HIGH_SCORE_MODES } from '../src/high-scores/modes.js';

const ALLOWED_ORIGINS = new Set([
  'https://kvaldes84.github.io',
  'arcaderacer://app',
  'http://localhost:8000',
  'http://127.0.0.1:8000'
]);
const MAX_BODY_BYTES = 512;
const MAX_BOARD_SIZE = 10;
const PROFANITY = new Set(['ASS', 'FUK', 'FUC', 'FCK', 'DCK', 'DIK', 'CUM', 'FAG', 'NIG', 'NGR', 'CNT', 'KYS', 'SHT']);
const MODE_BY_ID = new Map(HIGH_SCORE_MODES.map(mode => [mode.id, mode]));

function corsHeaders(origin) {
  const headers = new Headers({
    'Vary': 'Origin',
    'Access-Control-Allow-Methods': 'GET, POST, OPTIONS',
    'Access-Control-Allow-Headers': 'Content-Type',
    'Access-Control-Max-Age': '86400'
  });
  if (origin && ALLOWED_ORIGINS.has(origin)) headers.set('Access-Control-Allow-Origin', origin);
  return headers;
}
function json(data, status = 200, origin = '') {
  const headers = corsHeaders(origin);
  headers.set('Content-Type', 'application/json; charset=utf-8');
  headers.set('Cache-Control', 'no-store');
  return new Response(JSON.stringify(data), { status, headers });
}
function error(reason, status, origin) { return json({ accepted: false, reason }, status, origin); }

function validScore(mode, score, distanceMeters) {
  if (!Number.isSafeInteger(score) || score < 0 || score > mode.maxScore) return false;
  if (!Number.isSafeInteger(distanceMeters) || distanceMeters < 0) return false;
  if (mode.maxDistanceMeters !== null && distanceMeters > mode.maxDistanceMeters) return false;
  if (mode.maxPointsPerMile === null) return true;

  // Endless and Bump & Jump have no one-mile run limit. Validate their score
  // against the mode's scoring range instead of rejecting every longer run.
  const miles = distanceMeters / 1609.34;
  const minimum = Math.max(0, Math.floor(miles * mode.minPointsPerMile) - 1);
  const maximum = Math.floor(miles * mode.maxPointsPerMile) + 1;
  return score >= minimum && score <= maximum;
}

async function handleGet(env, origin) {
  if (!env.DB) return error('database_unavailable', 503, origin);
  const placeholders = HIGH_SCORE_MODES.map(() => '?').join(', ');
  const statement = env.DB.prepare(`
    SELECT id, mode, initials, date, score
    FROM (
      SELECT id, mode, initials, date, score,
        ROW_NUMBER() OVER (PARTITION BY mode ORDER BY score DESC, date ASC) AS board_rank
      FROM high_scores
      WHERE mode IN (${placeholders})
    )
    WHERE board_rank <= ?
    ORDER BY mode, board_rank
  `).bind(...HIGH_SCORE_MODES.map(mode => mode.id), MAX_BOARD_SIZE);
  const result = await statement.all();
  const boards = Object.fromEntries(HIGH_SCORE_MODES.map(mode => [mode.id, []]));
  for (const entry of result.results || []) boards[entry.mode]?.push(entry);
  return json({
    modes: HIGH_SCORE_MODES.map(({ id, label, scoreLabel }) => ({ id, label, scoreLabel })),
    boards
  }, 200, origin);
}

async function handlePost(request, env, origin) {
  if (!origin || !ALLOWED_ORIGINS.has(origin)) return error('origin_not_allowed', 403, origin);
  // The IP is a transient rate-limit key only; it is never stored in D1 or logged.
  if (env.SUBMISSION_LIMITER && request.headers.get('cf-connecting-ip')) {
    try {
      const limited = await env.SUBMISSION_LIMITER.limit({ key: request.headers.get('cf-connecting-ip') });
      if (!limited.success) return error('rate_limited', 429, origin);
    } catch {
      // Keep submissions available if the optional local/test limiter is unavailable.
    }
  }

  const declaredLength = Number(request.headers.get('content-length') || 0);
  if (declaredLength > MAX_BODY_BYTES) return error('request_too_large', 413, origin);
  const raw = await request.text();
  if (new TextEncoder().encode(raw).byteLength > MAX_BODY_BYTES) return error('request_too_large', 413, origin);
  let body;
  try { body = JSON.parse(raw); } catch { return error('invalid_json', 400, origin); }
  if (!body || typeof body !== 'object' || Array.isArray(body)) return error('invalid_payload', 400, origin);
  const allowedKeys = new Set(['mode', 'initials', 'score', 'distanceMeters']);
  if (Object.keys(body).some(key => !allowedKeys.has(key))) return error('unexpected_field', 400, origin);

  const mode = MODE_BY_ID.get(body.mode);
  if (!mode) return error('invalid_mode', 400, origin);
  const initials = typeof body.initials === 'string' ? body.initials.toUpperCase() : '';
  if (!/^[A-Z]{3}$/.test(initials)) return error('invalid_initials', 400, origin);
  if (PROFANITY.has(initials)) return error('blocked_initials', 400, origin);
  if (!validScore(mode, body.score, body.distanceMeters)) return error('implausible_score', 400, origin);
  if (!env.DB) return error('database_unavailable', 503, origin);

  const date = new Date().toISOString();
  const insert = env.DB.prepare(`
    INSERT INTO high_scores (mode, initials, date, score)
    SELECT ?, ?, ?, ?
    WHERE (SELECT COUNT(*) FROM high_scores WHERE mode = ?) < ?
    OR EXISTS (
      SELECT 1 FROM (
        SELECT score, date FROM high_scores
        WHERE mode = ?
        ORDER BY score DESC, date ASC
        LIMIT 1 OFFSET 9
      ) AS cutoff
      WHERE ? > cutoff.score OR (? = cutoff.score AND ? < cutoff.date)
    )
    RETURNING id, mode, initials, date, score
  `).bind(mode.id, initials, date, body.score, mode.id, MAX_BOARD_SIZE,
    mode.id, body.score, body.score, date);
  const prune = env.DB.prepare(`
    DELETE FROM high_scores
    WHERE id IN (
      SELECT id FROM high_scores
      WHERE mode = ?
      ORDER BY score DESC, date ASC
      LIMIT -1 OFFSET 10
    )
  `).bind(mode.id);
  const results = await env.DB.batch([insert, prune]);
  const entry = results?.[0]?.results?.[0];
  if (!entry) return error('not_qualified', 409, origin);
  return json({ accepted: true, entry }, 201, origin);
}

export default {
  async fetch(request, env) {
    const url = new URL(request.url);
    const origin = request.headers.get('origin') || '';
    if (origin && !ALLOWED_ORIGINS.has(origin)) return error('origin_not_allowed', 403, origin);
    if (request.method === 'OPTIONS') {
      if (!origin || !ALLOWED_ORIGINS.has(origin)) return error('origin_not_allowed', 403, origin);
      return new Response(null, { status: 204, headers: corsHeaders(origin) });
    }
    if (url.pathname !== '/scores') return error('not_found', 404, origin);
    try {
      if (request.method === 'GET') return await handleGet(env, origin);
      if (request.method === 'POST') return await handlePost(request, env, origin);
      return error('method_not_allowed', 405, origin);
    } catch { return error('database_unavailable', 503, origin); }
  }
};
