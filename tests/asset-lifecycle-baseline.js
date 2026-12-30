import assert from 'node:assert/strict';
import fs from 'node:fs';
import http from 'node:http';
import path from 'node:path';
import { chromium } from 'playwright';

const root = process.cwd();
const artifacts = path.join(root, 'artifacts');
fs.mkdirSync(artifacts, { recursive: true });
const serverRequests = [];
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
    if (error || !stat.isFile()) { serverRequests.push({ path: pathname, status: 404, bodyBytes: 0, representationBytes: 0 }); res.writeHead(404).end(); return; }
    const etag = '"' + stat.size.toString(16) + '-' + Math.trunc(stat.mtimeMs).toString(16) + '"';
    const headers = {
      ETag: etag,
      'Last-Modified': stat.mtime.toUTCString(),
      'Cache-Control': 'public, max-age=0, must-revalidate',
      'Content-Type': mime[path.extname(file).toLowerCase()] || 'application/octet-stream'
    };
    if (req.headers['if-none-match'] === etag) {
      serverRequests.push({ path: pathname, status: 304, bodyBytes: 0, representationBytes: stat.size });
      res.writeHead(304, headers).end();
      return;
    }
    serverRequests.push({ path: pathname, status: 200, bodyBytes: stat.size, representationBytes: stat.size });
    res.writeHead(200, headers);
    fs.createReadStream(file).pipe(res);
  });
});

let browser;
const report = { schemaVersion: 2, environment: { browser: 'Chromium', renderer: 'CI headless/SwiftShader' }, measurements: {}, modePreparation: {}, offline: {} };

async function installAudioProbe(page) {
  await page.addInitScript(() => {
    localStorage.setItem('neon-run-quality', 'LOW');
    window.__assetLifecycle = { decode: [], loadingMessages: [] };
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
    document.addEventListener('DOMContentLoaded', () => {
      const loading = document.getElementById('loading');
      if (!loading) return;
      const record = () => {
        if (getComputedStyle(loading).display !== 'none') {
          window.__assetLifecycle.loadingMessages.push(loading.textContent.trim());
        }
      };
      new MutationObserver(record).observe(loading, { attributes: true, childList: true, subtree: true, characterData: true });
      record();
    }, { once: true });
  });
}
try {
  await new Promise((resolve, reject) => { server.once('error', reject); server.listen(0, '127.0.0.1', resolve); });
  const baseUrl = 'http://127.0.0.1:' + server.address().port;
  browser = await chromium.launch({ headless: true, args: ['--enable-webgl', '--enable-unsafe-swiftshader', '--use-gl=angle', '--use-angle=swiftshader', '--disable-dev-shm-usage'] });
  const context = await browser.newContext({ serviceWorkers: 'allow' });
  const page = await context.newPage();
  const pageErrors = [];
  page.on('pageerror', error => pageErrors.push(error.message));
  await installAudioProbe(page);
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
  const repeatVisitRequestStart = serverRequests.length;
  await page.reload({ waitUntil: 'domcontentloaded' });
  await page.waitForSelector('#start-button:visible', { timeout: 30000 });
  report.offline.repeatVisitMenuReadyMs = await page.evaluate(() => performance.now());
  const repeatVisitRequests = serverRequests.slice(repeatVisitRequestStart);
  const revalidatedScripts = repeatVisitRequests.filter(item => item.status === 304 && /\\.m?js$/i.test(item.path) && !item.path.endsWith('/service-worker.js'));
  const revalidatedNavigation = repeatVisitRequests.some(item => item.status === 304 && item.path === '/index.html');
  report.offline.httpCacheRevalidation = {
    requestCount: repeatVisitRequests.length,
    revalidatedScriptCount: revalidatedScripts.length,
    revalidatedNavigation,
    responseBodyBytes: repeatVisitRequests.reduce((sum, item) => sum + item.bodyBytes, 0),
    validatedRepresentationBytes: repeatVisitRequests.filter(item => item.status === 304).reduce((sum, item) => sum + item.representationBytes, 0)
  };
  assert.ok(revalidatedScripts.length > 0, 'Repeat visit should revalidate JavaScript through HTTP validators instead of downloading full module bodies.');
  assert.ok(revalidatedNavigation, 'Repeat navigation should revalidate the HTML document through its HTTP validator.');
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

  const measureModeAudio = async mode => {
    const modeContext = await browser.newContext({ serviceWorkers: 'allow' });
    const modePage = await modeContext.newPage();
    const modeErrors = [];
    modePage.on('pageerror', error => modeErrors.push(error.message));
    await installAudioProbe(modePage);
    await modePage.goto(baseUrl + '/?qa=1&asset-baseline=1&mode=' + mode.toLowerCase(), { waitUntil: 'domcontentloaded' });
    await modePage.waitForFunction(() => {
      const loading = document.getElementById('loading');
      return loading && getComputedStyle(loading).display === 'none';
    }, null, { timeout: 30000 });
    await modePage.waitForSelector('#start-button:visible', { timeout: 15000 });
    let startRequestedAt;
    if (mode === 'BUMP_JUMP') {
      await modePage.locator('#bump-jump-button').click();
      await modePage.waitForSelector('#location-screen:not(.hidden)', { timeout: 10000 });
      startRequestedAt = await modePage.evaluate(() => performance.now());
      await modePage.locator('#location-start').click();
    } else {
      startRequestedAt = await modePage.evaluate(() => performance.now());
      await modePage.locator('#endless-button').click();
    }
    await modePage.waitForFunction(() => {
      const audio = window.__arcaderacerTest?.getAudioState?.();
      return audio?.musicActive && audio.currentTrackKey?.startsWith('race-');
    }, null, { timeout: 30000 });
    const result = await modePage.evaluate(() => {
      const resources = performance.getEntriesByType('resource').map(item => ({
        name: new URL(item.name).pathname, encodedBodySize: item.encodedBodySize || 0
      }));
      const audioRequests = resources.filter(item => item.name.toLowerCase().endsWith('.mp3'));
      const raceRequests = audioRequests.filter(item => !item.name.toLowerCase().includes('menu'));
      const decodes = window.__assetLifecycle?.decode || [];
      const raceDecodes = decodes.filter(item => item.readyAt &&
        raceRequests.some(request => request.encodedBodySize === item.encodedBytes));
      return {
        raceStartedAt: performance.now(),
        audioState: window.__arcaderacerTest?.getAudioState?.() ?? null,
        raceRequests, raceDecodes, decodes,
        loadingMessages: window.__assetLifecycle?.loadingMessages || [],
        bumpJumpModuleRequests: resources.filter(item =>
          item.name.startsWith('/src/bump-jump/') && !item.name.endsWith('/BumpJumpMountainPath.js')).map(item => item.name)
      };
    });
    assert.ok(result.raceRequests.length > 0, mode + ' should request one selected race music asset.');
    assert.ok(result.raceDecodes.some(item => item.readyAt <= result.raceStartedAt),
      mode + ' race audio must finish decoding before playback becomes active.');
    assert.equal(modeErrors.length, 0, mode + ' must start without uncaught browser errors: ' + modeErrors.join('; '));
    if (mode === 'BUMP_JUMP') {
      assert.ok(result.bumpJumpModuleRequests.length > 0, 'Bump & Jump modules should load when Bump & Jump starts.');
      assert.ok(result.loadingMessages.some(message => message.includes('PREPARING BUMP & JUMP')),
        'Bump & Jump preparation should show a visible loading status.');
    } else {
      assert.deepEqual(result.bumpJumpModuleRequests, [], 'Endless should not request Bump & Jump-only modules.');
      assert.ok(result.loadingMessages.some(message => message.includes('PREPARING RACE AUDIO')),
        'Endless audio preparation should show a visible loading status.');
    }
    await modeContext.close();
    return {
      preparationMs: result.raceStartedAt - startRequestedAt,
      raceTrackEncodedBytes: result.raceRequests[0].encodedBodySize,
      raceTrackDecodeMs: result.raceDecodes[0].readyAt - result.raceDecodes[0].startedAt,
      raceAudioDecodedBeforePlayback: true,
      bumpJumpModuleRequestCount: result.bumpJumpModuleRequests.length,
      loadingMessages: result.loadingMessages
    };
  };

  report.modePreparation.endless = await measureModeAudio('ENDLESS');
  report.modePreparation.bumpJump = await measureModeAudio('BUMP_JUMP');

  fs.writeFileSync(path.join(artifacts, 'asset-lifecycle-baseline.json'), JSON.stringify(report, null, 2));
  console.log('Asset lifecycle baseline report:\n' + JSON.stringify(report, null, 2));
} finally {
  await browser?.close();
  await new Promise(resolve => server.close(resolve));
}
