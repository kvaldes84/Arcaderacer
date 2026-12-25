import assert from 'node:assert/strict';
import { existsSync } from 'node:fs';
import path from 'node:path';
import { spawn, spawnSync } from 'node:child_process';

const stateDir = '.wrangler/high-scores-test';
const wrangler = path.resolve('node_modules/.bin', process.platform === 'win32' ? 'wrangler.cmd' : 'wrangler');
const shell = process.platform === 'win32';
if (!existsSync(wrangler)) {
  console.log('Wrangler is not installed in this lightweight job; the app-validation job runs the local D1 integration suite.');
  process.exit(0);
}
const migration = spawnSync(wrangler, [
  'd1', 'migrations', 'apply', 'arcaderacer-scores',
  '--local', '--persist-to', stateDir
], { encoding: 'utf8', stdio: 'pipe', shell });
if (migration.status !== 0) {
  throw new Error('Local D1 migration failed:\n' + (migration.stderr || migration.stdout));
}

const server = spawn(wrangler, [
  'dev', '--ip', '127.0.0.1', '--port', '8791',
  '--persist-to', stateDir, '--log-level', 'error'
], { stdio: ['ignore', 'pipe', 'pipe'], shell });
let logs = '';
server.stdout.on('data', chunk => { logs += chunk.toString(); });
server.stderr.on('data', chunk => { logs += chunk.toString(); });

const base = 'http://127.0.0.1:8791';
const origin = 'http://localhost:8000';
async function waitForServer() {
  for (let i = 0; i < 50; i++) {
    if (server.exitCode !== null) throw new Error('Wrangler dev exited:\n' + logs);
    try {
      const response = await fetch(base + '/scores', { headers: { Origin: origin } });
      if (response.ok) return;
    } catch {}
    await new Promise(resolve => setTimeout(resolve, 300));
  }
  throw new Error('Wrangler dev did not become ready:\n' + logs);
}
async function post(body, extra = {}) {
  return fetch(base + '/scores', {
    method: 'POST',
    // No client IP is supplied in this local integration test; keep the production rate limiter out of the endpoint-validation assertions.
    headers: { Origin: origin, 'Content-Type': 'application/json', 'cf-connecting-ip': '', ...extra },
    body: typeof body === 'string' ? body : JSON.stringify(body)
  });
}
try {
  await waitForServer();
  let response = await fetch(base + '/scores', { headers: { Origin: origin } });
  assert.equal(response.status, 200);
  assert.equal(response.headers.get('access-control-allow-origin'), origin);
  const desktopResponse = await fetch(base + '/scores', { headers: { Origin: 'arcaderacer://app' } });
  assert.equal(desktopResponse.status, 200, 'Electron app origin should be allowlisted');
  assert.equal(desktopResponse.headers.get('access-control-allow-origin'), 'arcaderacer://app');
  let payload = await response.json();
  assert.deepEqual(Object.keys(payload.boards).sort(), ['BUMP_JUMP', 'ELIMINATION_CUP', 'ENDLESS']);

  for (let score = 1; score <= 10; score++) {
    response = await post({ mode: 'ELIMINATION_CUP', initials: 'abc', score, distanceMeters: 0 });
    assert.equal(response.status, 201, 'qualifying Cup score ' + score + ' should insert');
    const body = await response.json();
    assert.equal(body.entry.initials, 'ABC');
    assert.match(body.entry.date, /^20\d\d-\d\d-\d\dT.*Z$/);
  }
  response = await post({ mode: 'ELIMINATION_CUP', initials: 'XYZ', score: 1, distanceMeters: 0 });
  assert.equal(response.status, 409, 'equal score at the cutoff loses to the earlier date');
  response = await post({ mode: 'ELIMINATION_CUP', initials: 'XYZ', score: 11, distanceMeters: 0 });
  assert.equal(response.status, 201, 'score above the cutoff should qualify');

  response = await fetch(base + '/scores', { headers: { Origin: origin } });
  payload = await response.json();
  assert.equal(payload.boards.ELIMINATION_CUP.length, 10);
  assert.equal(payload.boards.ELIMINATION_CUP[0].score, 11);
  assert.equal(payload.boards.ELIMINATION_CUP[9].score, 2);
  assert.equal(payload.boards.BUMP_JUMP.length, 0, 'mode boards must remain separate');

  response = await post({ mode: 'BUMP_JUMP', initials: 'xyz', score: 100, distanceMeters: 161 });
  assert.equal(response.status, 201);
  response = await post({ mode: 'BUMP_JUMP', initials: 'xyz', score: 102, distanceMeters: 161 });
  assert.equal(response.status, 400, 'score above the distance-based plausibility ceiling must be rejected');
  response = await post({ mode: 'BUMP_JUMP', initials: 'BJM', score: 1499, distanceMeters: 2414 });
  assert.equal(response.status, 201, 'valid Bump & Jump scores beyond one mile must be accepted');
  response = await post({ mode: 'ENDLESS', initials: 'END', score: 1800, distanceMeters: 2414 });
  assert.equal(response.status, 201, 'valid Endless scores beyond one mile must be accepted');
  response = await post({ mode: 'UNKNOWN', initials: 'ABC', score: 1, distanceMeters: 0 });
  assert.equal(response.status, 400);
  response = await post({ mode: 'ENDLESS', initials: 'A1C', score: 1, distanceMeters: 1609 });
  assert.equal(response.status, 400);
  response = await post({ mode: 'ENDLESS', initials: 'ASS', score: 1, distanceMeters: 1609 });
  assert.equal(response.status, 400);
  response = await post({ mode: 'ENDLESS', initials: 'ABC', score: 1, distanceMeters: 1609, extra: 'not allowed' });
  assert.equal(response.status, 400);
  response = await post(JSON.stringify({ mode: 'ENDLESS', initials: 'ABC', score: 1, distanceMeters: 1609 }) + ' '.repeat(600));
  assert.equal(response.status, 413);
  response = await fetch(base + '/scores', { headers: { Origin: 'https://not-allowed.example' } });
  assert.equal(response.status, 403);

  console.log('High score Worker local D1 integration checks passed.');
} finally {
  server.kill('SIGTERM');
}
