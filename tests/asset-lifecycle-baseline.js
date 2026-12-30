import assert from 'node:assert/strict';
import fs from 'node:fs';
import http from 'node:http';
import path from 'node:path';
import { chromium } from 'playwright';

const root = process.cwd();
const artifacts = path.join(root, 'artifacts');
fs.mkdirSync(artifacts, { recursive: true });
const mime = {
  '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8', '.json': 'application/json; charset=utf-8',
  '.webmanifest': 'application/manifest+json', '.svg': 'image/svg+xml',
  '.png': 'image/png', '.jpg': 'image/jpeg', '.webp': 'image/webp',
  '.mp3': 'audio/mpeg', '.woff2': 'font/woff2'
};
const server = http.createServer((req, res) => {
  let pathname;
  try { pathname = decodeURIComponent(new URL(req.url, 'http://127.0.0.1').pathname); }
  catch { res.writeHead(400).end(); return; }
  if (pathname === '/') pathname = '/index.html';
  const file = path.resolve(root, '.' + pathname);
  if (!file.startsWith(root + path.sep) && file !== path.join(root, 'index.html')) {
    res.writeHead(403).end(); return;
  }
  fs.stat(file, (error, stat) => {
    if (error || !stat.isFile()) { res.writeHead(404).end(); return; }
    res.writeHead(200, { 'Content-Type': mime[path.extname(file).toLowerCase()] || 'application/octet-stream' });
    fs.createReadStream(file).pipe(res);
  });
});

let browser;
const report = { schemaVersion: 1, environment: { browser: 'Chromium', renderer: 'CI headless/SwiftShader' }, measurements: {}, offline: {} };
try {
  await new Promise((resolve, reject) => { server.once('error', reject); server.listen(0, '127.0.0.1', resolve); });
  const baseUrl = 'http://127.0.0.1:' + server.address().port;
  browser = await chromium.launch({ headless: true, args: ['--enable-webgl', '--enable-unsafe-swiftshader', '--use-gl=angle', '--use-angle=swiftshader', '--disable-dev-shm-usage'] });
  const context = await browser.newContext({ serviceWorkers: 'allow' });
  const page = await context.newPage();
  const pageErrors = [];
  page.on('pageerror', error => pageErrors.push(error.message));
  await page.addInitScript(() => {
    localStorage.setItem('neon-run-quality', 'LOW');
    window.__assetLifecycle = { decode: [], audioRequests: [] };
    const install = () => {
      const proto = window.AudioContext?.prototype || window.webkitAudioContext?.prototype;
      if (!proto || proto.__assetLifecycleWrapped) return;
      const original = proto.decodeAudioData;
      proto.decodeAudioData = function(data, ...callbacks) {
        const startedAt = performance.now();
        const bytes = data?.byteLength ?? null;
        const result = original.call(this, data, ...callbacks);
        if (result?.then) return result.then(buffer => {
          window.__assetLifecycle.decode.push({ startedAt, readyAt: performance.now(), encodedBytes: bytes,
            durationSeconds: buffer.duration, channels: buffer.numberOfChannels, sampleRate: buffer.sampleRate });
          return buffer;
        }, error => { window.__assetLifecycle.decode.push({ startedAt, failedAt: performance.now(), encodedBytes: bytes, error: String(error) }); throw error; });
        return result;
      };
      proto.__assetLifecycleWrapped = true;
    };
    install();
  });
  const navigationStartedAt = Date.now();
  await page.goto(baseUrl + '/?qa=1&asset-baseline=1', { waitUntil: 'domcontentloaded' });
  await page.waitForFunction(() => {
    const loading = document.getElementById('loading');
    return loading && getComputedStyle(loading).display === 'none';
  }, null, { timeout: 30000 });
  await page.waitForSelector('#start-button:visible', { timeout: 15000 });
  const menuReadyAt = await page.evaluate(() => performance.now());
  const menuReadyWallClockMs = Date.now() - navigationStartedAt;
  const menuResources = await page.evaluate(() => performance.getEntriesByType('resource').map(item => ({
    name: new URL(item.name).pathname, startTime: item.startTime, duration: item.duration,
    transferSize: item.transferSize || 0, encodedBodySize: item.encodedBodySize || 0, initiatorType: item.initiatorType
  })));
  const menuAudioState = await page.evaluate(() => window.__arcaderacerTest?.getAudioState?.() ?? null);

  // Exercise the actual Cup preparation path. Audio decode completion is observed
  // at the Web Audio API boundary, not inferred from playback becoming active.
  await page.locator('#start-button').click();
  await page.waitForSelector('#cup-route-preview:not(.hidden)', { timeout: 15000 });
  await page.locator('#cup-route-start').click();
  await page.waitForSelector('#cup-countdown:not(.hidden)', { timeout: 20000 });
  const countdownVisibleAt = await page.evaluate(() => performance.now());
  await page.waitForFunction(() => document.getElementById('cup-countdown')?.classList.contains('hidden'), null, { timeout: 40000 });
  const raceStartedAt = await page.evaluate(() => performance.now());
  const runtime = await page.evaluate(() => {
    const resources = performance.getEntriesByType('resource').map(item => ({
      name: new URL(item.name).pathname, startTime: item.startTime, duration: item.duration,
      transferSize: item.transferSize || 0, encodedBodySize: item.encodedBodySize || 0, initiatorType: item.initiatorType
    }));
    const audioRequests = resources.filter(item => item.name.toLowerCase().endsWith('.mp3'));
    const audioDecode = window.__assetLifecycle?.decode || [];
    const raceAudio = audioDecode.filter(item => item.readyAt);
    return { resources, audioRequests, audioDecode, raceAudio,
      audioState: window.__arcaderacerTest?.getAudioState?.() ?? null,
      heapUsedBytes: performance.memory?.usedJSHeapSize ?? null,
      heapTotalBytes: performance.memory?.totalJSHeapSize ?? null };
  });
  report.measurements = {
    navigationToMenuWallClockMs: menuReadyWallClockMs,
    navigationToRaceStartWallClockMs: Date.now() - navigationStartedAt,
    menuInteractiveMs: menuReadyAt,
    menuAudioState,
    menuResources,
    cupCountdownVisibleAt: countdownVisibleAt,
    raceStartedAt,
    cupPreparationToRaceStartMs: raceStartedAt - countdownVisibleAt,
    ...runtime,
    audioDecodedBeforeRaceStart: runtime.audioDecode.some(item => item.readyAt <= raceStartedAt && item.readyAt >= countdownVisibleAt),
    bumpJumpModuleRequestsDuringCup: runtime.resources.filter(item => item.name.startsWith('/src/bump-jump/') && !item.name.endsWith('/BumpJumpMountainPath.js')).map(item => item.name),
    pageErrors
  };
  assert.equal(pageErrors.length, 0, 'Browser baseline must not complete with uncaught page errors: ' + pageErrors.join('; '));
  assert.ok(report.measurements.audioDecodedBeforeRaceStart, 'Selected race music must finish decoding before the race starts.');
  assert.deepEqual(report.measurements.bumpJumpModuleRequestsDuringCup, [], 'Cup startup must not download Bump & Jump-only modules.');

  // Verify repeat-visit and offline shell behavior as a hard acceptance check.
  await page.evaluate(() => navigator.serviceWorker.ready);
  await page.waitForFunction(() => !!navigator.serviceWorker.controller, null, { timeout: 15000 });
  await page.reload({ waitUntil: 'domcontentloaded' });
  await page.waitForSelector('#start-button:visible', { timeout: 30000 });
  report.offline.repeatVisitMenuReadyMs = await page.evaluate(() => performance.now());
  const cacheNames = await page.evaluate(() => caches.keys());
  report.offline.cacheNames = cacheNames;
  await context.setOffline(true);
  await page.reload({ waitUntil: 'domcontentloaded', timeout: 30000 });
  await page.waitForSelector('#start-button:visible', { timeout: 30000 });
  report.offline.startupPassed = true;
  await page.locator('#start-button').click();
  await page.waitForSelector('#cup-route-preview:not(.hidden)', { timeout: 15000 });
  report.offline.menuInteractionPassed = true;
  report.offline.pageErrors = pageErrors;
  assert.equal(pageErrors.length, 0, 'Offline startup and menu interaction must not produce uncaught page errors: ' + pageErrors.join('; '));
  await context.setOffline(false);
  await context.close();

  fs.writeFileSync(path.join(artifacts, 'asset-lifecycle-baseline.json'), JSON.stringify(report, null, 2));
  console.log('Asset lifecycle baseline report:\n' + JSON.stringify(report, null, 2));
} finally {
  await browser?.close();
  await new Promise(resolve => server.close(resolve));
}
