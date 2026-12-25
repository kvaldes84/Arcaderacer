import assert from 'node:assert/strict';
import fs from 'node:fs';
import http from 'node:http';
import path from 'node:path';
import { chromium } from 'playwright';

const root = process.cwd();
const mimeTypes = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.webmanifest': 'application/manifest+json',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.webp': 'image/webp',
  '.mp3': 'audio/mpeg',
  '.wav': 'audio/wav',
  '.woff': 'font/woff',
  '.woff2': 'font/woff2'
};

const server = http.createServer((request, response) => {
  let pathname;
  try {
    pathname = decodeURIComponent(new URL(request.url, 'http://127.0.0.1').pathname);
  } catch {
    response.writeHead(400).end('Bad request');
    return;
  }
  if (pathname === '/') pathname = '/index.html';
  const filename = path.resolve(root, '.' + pathname);
  if (!filename.startsWith(root + path.sep) && filename !== path.join(root, 'index.html')) {
    response.writeHead(403).end('Forbidden');
    return;
  }
  fs.stat(filename, (statError, stats) => {
    if (statError || !stats.isFile()) {
      response.writeHead(404).end('Not found');
      return;
    }
    response.writeHead(200, {
      'Content-Type': mimeTypes[path.extname(filename).toLowerCase()] || 'application/octet-stream',
      'Cache-Control': 'no-store'
    });
    fs.createReadStream(filename).pipe(response);
  });
});

let browser;
try {
  await new Promise((resolve, reject) => {
    server.once('error', reject);
    server.listen(0, '127.0.0.1', resolve);
  });
  const address = server.address();
  browser = await chromium.launch({
    headless: true,
    args: [
      '--enable-webgl',
      '--enable-unsafe-swiftshader',
      '--use-gl=angle',
      '--use-angle=swiftshader',
      '--disable-dev-shm-usage'
    ]
  });
  const context = await browser.newContext({ serviceWorkers: 'block' });
  const page = await context.newPage();
  const pageErrors = [];
  page.on('pageerror', error => pageErrors.push(error.message));

  await page.goto('http://127.0.0.1:' + address.port + '/', { waitUntil: 'domcontentloaded' });
  await page.waitForFunction(() => {
    const loading = document.getElementById('loading');
    return loading && getComputedStyle(loading).display === 'none';
  }, null, { timeout: 20000 });
  await page.waitForSelector('#start-button:visible', { timeout: 10000 });
  assert.ok(await page.locator('#game canvas').count() > 0,
    'the real browser should initialize the game renderer and canvas');

  await page.locator('#start-button').click();
  await page.waitForSelector('#cup-route-preview:not(.hidden)', { timeout: 10000 });
  await page.waitForSelector('#cup-countdown:not(.hidden)', { timeout: 20000 });

  const state = await page.evaluate(async () => {
    const [{ getActiveRoadPatternPath }, track] = await Promise.all([
      import('/src/road/RoadPatternPath.js'),
      import('/src/track.js')
    ]);
    const active = getActiveRoadPatternPath();
    return {
      seed: active?.seed,
      sequence: active?.getSequence() || [],
      x: track.roadX(800),
      y: track.roadY(800)
    };
  });
  assert.ok(Number.isInteger(state.seed), 'Cup should activate a seeded road-pattern session');
  assert.equal(state.sequence[0]?.id, 'straight', 'Cup should begin with the designed opening pattern');
  assert.ok(Number.isFinite(state.x) && Number.isFinite(state.y),
    'the shared road-coordinate API should return finite coordinates in the running browser');
  // Reload to test the separate Endless entry path from the real title screen.
  await page.reload({ waitUntil: 'domcontentloaded' });
  await page.waitForFunction(() => {
    const loading = document.getElementById('loading');
    return loading && getComputedStyle(loading).display === 'none';
  }, null, { timeout: 20000 });
  await page.locator('#endless-button').click();
  await page.waitForFunction(async () => {
    const { getActiveRoadPatternPath } = await import('/src/road/RoadPatternPath.js');
    return !!getActiveRoadPatternPath();
  }, null, { timeout: 10000 });
  const endlessState = await page.evaluate(async () => {
    const [{ getActiveRoadPatternPath }, track, catalog] = await Promise.all([
      import('/src/road/RoadPatternPath.js'),
      import('/src/track.js'),
      import('/src/road/RoadPatternCatalog.js')
    ]);
    const active = getActiveRoadPatternPath();
    const span = catalog.ROAD_PATTERN_ENVIRONMENT_SPAN;
    return {
      seed: active?.seed,
      sequence: active?.getSequence() || [],
      first: active?.getEnvironmentAt(0),
      boundary: active?.getEnvironmentAt(span),
      wrapped: active?.getEnvironmentAt(span * 5),
      x: track.roadX(800),
      y: track.roadY(800)
    };
  });
  assert.ok(Number.isInteger(endlessState.seed), 'Endless should activate its own seeded road-pattern session');
  assert.equal(endlessState.first, 0, 'Endless should begin in Coast');
  assert.equal(endlessState.boundary, 1, 'Endless should rotate to Desert after three miles');
  assert.equal(endlessState.wrapped, 0, 'Endless should preserve the five-environment rotation');
  assert.ok(endlessState.sequence.length > 0, 'Endless should generate its road from the pattern catalog');
  assert.ok(Number.isFinite(endlessState.x) && Number.isFinite(endlessState.y),
    'Endless road coordinates should remain finite in the running browser');
  // Exercise Bump & Jump's real title-screen route as well. This verifies the
  // dedicated mode initializes in Chromium without changing Cup or Endless.
  await page.reload({ waitUntil: 'domcontentloaded' });
  await page.waitForFunction(() => {
    const loading = document.getElementById('loading');
    return loading && getComputedStyle(loading).display === 'none';
  }, null, { timeout: 20000 });
  await page.locator('#bump-jump-button').click();
  await page.waitForSelector('#location-screen:not(.hidden)', { timeout: 10000 });
  await page.locator('#location-start').click();
  await page.waitForFunction(() => {
    const location = document.getElementById('location-screen');
    const difficulty = document.getElementById('bump-jump-difficulty');
    return location?.classList.contains('hidden') && difficulty?.dataset.stage === '1';
  }, null, { timeout: 15000 });
  await page.waitForTimeout(750);

  assert.deepEqual(pageErrors, [],
    'Cup, Endless and Bump & Jump should not report uncaught runtime errors');

  console.log('Browser smoke passed: renderer initialized and Cup, Endless and Bump & Jump launched without uncaught runtime errors.');
} finally {
  if (browser) await browser.close();
  await new Promise(resolve => server.close(resolve));
}
