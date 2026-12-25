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
  await page.waitForFunction(async () => {
    const module = await import('/src/road/RoadPatternPath.js');
    const active = module.getActiveRoadPatternPath();
    return !!active && active.getSequence().length > 0;
  }, null, { timeout: 20000 });

  const state = await page.evaluate(async () => {
    const [{ getActiveRoadPatternPath }, track] = await Promise.all([
      import('/src/road/RoadPatternPath.js'),
      import('/src/track.js')
    ]);
    const active = getActiveRoadPatternPath();
    return {
      seed: active?.seed,
      seedType: typeof active?.seed,
      engineType: active?.constructor?.name,
      keys: active ? Object.keys(active) : [],
      sequence: active?.getSequence() || [],
      x: track.roadX(800),
      y: track.roadY(800),
      startError: document.getElementById('start-error')?.textContent || null,
      countdownVisible: !document.getElementById('cup-countdown')?.classList.contains('hidden'),
      startScreenHidden: document.getElementById('start')?.classList.contains('hidden'),
      locationScreenHidden: document.getElementById('location-screen')?.classList.contains('hidden')
    };
  });

  console.log('Browser road-pattern state', state);
  assert.ok(Number.isInteger(state.seed), 'Cup should activate a seeded road-pattern session');
  assert.equal(state.sequence[0]?.id, 'straight', 'Cup should begin with the designed opening pattern');
  assert.ok(Number.isFinite(state.x) && Number.isFinite(state.y),
    'the shared road-coordinate API should return finite coordinates in the running browser');
  assert.deepEqual(pageErrors, [], 'the browser should not report uncaught runtime errors');

  console.log('Browser smoke passed: renderer initialized, Cup launched, seeded road path activated, and road coordinates remained finite.');
} finally {
  if (browser) await browser.close();
  await new Promise(resolve => server.close(resolve));
}
