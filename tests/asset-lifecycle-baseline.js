import fs from 'node:fs';
import http from 'node:http';
import path from 'node:path';
import { chromium } from 'playwright';

const root = process.cwd();
const artifacts = path.join(root, 'artifacts');
fs.mkdirSync(artifacts, { recursive: true });

const mimeTypes = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json',
  '.webmanifest': 'application/manifest+json',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.mp3': 'audio/mpeg'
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
  fs.stat(filename, (error, stats) => {
    if (error || !stats.isFile()) {
      response.writeHead(404).end('Not found');
      return;
    }
    response.writeHead(200, {
      'Content-Type': mimeTypes[path.extname(filename).toLowerCase()] || 'application/octet-stream',
      'Content-Length': stats.size,
      // Baseline network measurements must represent cold transfers, not Node's or
      // Chromium's HTTP cache. Service-worker caching is tested separately below.
      'Cache-Control': 'no-store'
    });
    fs.createReadStream(filename).pipe(response);
  });
});

let browser;
const report = {
  generatedAt: new Date().toISOString(),
  commit: process.env.GITHUB_SHA || null,
  environment: 'GitHub Actions Chromium / SwiftShader',
  measurements: {},
  offline: {}
};

try {
  await new Promise((resolve, reject) => {
    server.once('error', reject);
    server.listen(0, '127.0.0.1', resolve);
  });
  const address = server.address();
  const baseUrl = 'http://127.0.0.1:' + address.port;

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

  // Cold-start / mode-entry measurements without a service worker.
  const context = await browser.newContext({ serviceWorkers: 'block' });
  const page = await context.newPage();
  await page.addInitScript(() => {
    localStorage.setItem('neon-run-quality', 'LOW');
    window.__assetLifecycleLongTasks = [];
    performance.setResourceTimingBufferSize?.(2000);
    try {
      new PerformanceObserver(list => {
        for (const entry of list.getEntries()) {
          window.__assetLifecycleLongTasks.push({
            startTime: entry.startTime,
            duration: entry.duration
          });
        }
      }).observe({ type: 'longtask', buffered: true });
    } catch {}
  });

  const navigationStart = Date.now();
  await page.goto(baseUrl + '/?qa=1', { waitUntil: 'domcontentloaded' });
  await page.waitForFunction(() => {
    const loading = document.getElementById('loading');
    return loading && getComputedStyle(loading).display === 'none';
  }, null, { timeout: 30000 });
  await page.waitForFunction(() => window.__arcaderacerReady === true && !!window.__arcaderacerTest?.getStartupState && !!window.__arcaderacerTest?.getCupState, null, { timeout: 30000 });
  await page.waitForSelector('#start-button:visible', { timeout: 15000 });

  const menuInteractiveWallClockMs = Date.now() - navigationStart;
  const menuSnapshot = await page.evaluate(() => {
    const origin = location.origin;
    const resources = performance.getEntriesByType('resource')
      .filter(entry => entry.name.startsWith(origin))
      .map(entry => ({
        name: entry.name.slice(origin.length).split('?')[0],
        startTime: entry.startTime,
        duration: entry.duration,
        encodedBodySize: entry.encodedBodySize || 0,
        transferSize: entry.transferSize || 0,
        initiatorType: entry.initiatorType
      }));
    return {
      menuInteractiveMs: performance.now(),
      resources,
      totalEncodedResourceBytes: resources.reduce((sum, entry) => sum + entry.encodedBodySize, 0),
      javascriptEncodedBytes: resources.filter(entry => entry.name.endsWith('.js')).reduce((sum, entry) => sum + entry.encodedBodySize, 0),
      stylesheetEncodedBytes: resources.filter(entry => entry.name.endsWith('.css')).reduce((sum, entry) => sum + entry.encodedBodySize, 0),
      jsHeapUsedBytes: performance.memory?.usedJSHeapSize ?? null,
      jsHeapTotalBytes: performance.memory?.totalJSHeapSize ?? null
    };
  });

  const startupState = await page.evaluate(() => window.__arcaderacerTest?.getStartupState?.() ?? null);

  const clickStartedAt = await page.evaluate(() => performance.now());
  await page.locator('#endless-button').click();
  await page.waitForFunction(() =>
    window.__arcaderacerTest?.getCupState?.().mode === 'running',
    null, { timeout: 20000 });
  const modeReady = await page.evaluate(() => performance.now());
  let audioReadyAt = null;
  try {
    await page.waitForFunction(() =>
      window.__arcaderacerTest?.getAudioState?.().currentTrackKey?.startsWith('race-'),
      null, { timeout: 15000 });
    audioReadyAt = await page.evaluate(() => performance.now());
  } catch {}
  await page.waitForTimeout(3000);
  const resourceState = await page.evaluate(async () =>
    await window.__arcaderacerTest?.getResourceState?.() ?? null);

  const runtimeSnapshot = await page.evaluate(({ clickStartedAt, modeReady, audioReadyAt }) => {
    const origin = location.origin;
    const resources = performance.getEntriesByType('resource')
      .filter(entry => entry.name.startsWith(origin))
      .map(entry => ({
        name: entry.name.slice(origin.length).split('?')[0],
        startTime: entry.startTime,
        duration: entry.duration,
        encodedBodySize: entry.encodedBodySize || 0,
        transferSize: entry.transferSize || 0,
        initiatorType: entry.initiatorType
      }));
    const longTasks = window.__assetLifecycleLongTasks || [];
    const runStart = modeReady;
    return {
      clickStartedAt,
      modeReadyAt: modeReady,
      modePreparationMs: modeReady - clickStartedAt,
      raceAudioReadyAt: audioReadyAt,
      raceAudioReadyMs: audioReadyAt === null ? null : audioReadyAt - clickStartedAt,
      raceAudioRequests: resources.filter(entry => {
        const pathname = decodeURIComponent(entry.name.slice(origin.length).split('?')[0]).toLowerCase();
        return pathname.endsWith('.mp3') && !pathname.endsWith('/menu background.mp3');
      }),
      sameOriginRequestsStartedDuringGameplay: resources.filter(entry => entry.startTime >= runStart),
      longTasks,
      longTasksDuringGameplay: longTasks.filter(entry => entry.startTime >= runStart),
      jsHeapUsedBytes: performance.memory?.usedJSHeapSize ?? null,
      jsHeapTotalBytes: performance.memory?.totalJSHeapSize ?? null,
      audioState: window.__arcaderacerTest?.getAudioState?.() ?? null
    };
  }, { clickStartedAt, modeReady, audioReadyAt });

  const audioFiles = fs.readdirSync(path.join(root, 'assets/audio'))
    .filter(name => name.toLowerCase().endsWith('.mp3'))
    .map(name => ({
      name,
      bytes: fs.statSync(path.join(root, 'assets/audio', name)).size
    }));
  report.measurements = {
    navigationToMenuWallClockMs: menuInteractiveWallClockMs,
    menu: { ...menuSnapshot, startupState },
    mode: { ...runtimeSnapshot, resourceState },
    audioInventory: {
      files: audioFiles,
      totalBytes: audioFiles.reduce((sum, item) => sum + item.bytes, 0)
    }
  };

  await context.close();

  // Exercise the real service worker and offline fallback after one complete
  // online session has populated its runtime cache.
  const offlineContext = await browser.newContext({ serviceWorkers: 'allow' });
  const offlinePage = await offlineContext.newPage();
  const pageErrors = [];
  offlinePage.on('pageerror', error => pageErrors.push(error.message));
  await offlinePage.addInitScript(() => {
    localStorage.setItem('neon-run-quality', 'LOW');
  });
  try {
    const serviceWorkerNavigationStart = Date.now();
    await offlinePage.goto(baseUrl + '/?qa=1', { waitUntil: 'domcontentloaded' });
    await offlinePage.waitForFunction(() => {
      const loading = document.getElementById('loading');
      return loading && getComputedStyle(loading).display === 'none';
    }, null, { timeout: 30000 });
    await offlinePage.waitForFunction(() => window.__arcaderacerReady === true && !!window.__arcaderacerTest?.getStartupState && !!window.__arcaderacerTest?.getCupState, null, { timeout: 30000 });
    await offlinePage.waitForSelector('#start-button:visible', { timeout: 15000 });
    report.offline.initialOnlineStartup = await offlinePage.evaluate(() => ({
      menuInteractiveMs: performance.now(),
      jsHeapUsedBytes: performance.memory?.usedJSHeapSize ?? null,
      resourceCount: performance.getEntriesByType('resource').length
    }));
    report.offline.initialOnlineStartup.wallClockMs = Date.now() - serviceWorkerNavigationStart;
    await offlinePage.locator('#endless-button').click();
    await offlinePage.waitForFunction(() =>
      window.__arcaderacerTest?.getCupState?.().mode === 'running',
      null, { timeout: 20000 });
    try {
      await offlinePage.waitForFunction(() =>
        window.__arcaderacerTest?.getAudioState?.().currentTrackKey?.startsWith('race-'),
        null, { timeout: 15000 });
    } catch {}
    await offlinePage.waitForTimeout(750);
    const cacheState = await offlinePage.evaluate(async () => {
      const names = await caches.keys();
      const entries = [];
      for (const name of names) {
        const cache = await caches.open(name);
        for (const request of await cache.keys()) {
          if (request.url.includes('/assets/audio/')) entries.push(request.url);
        }
      }
      return {
        controller: !!navigator.serviceWorker.controller,
        cacheNames: names,
        cachedAudio: entries
      };
    });
    report.offline.cacheStateBeforeDisconnect = cacheState;

    await offlinePage.reload({ waitUntil: 'domcontentloaded', timeout: 30000 });
    await offlinePage.waitForFunction(() => {
      const loading = document.getElementById('loading');
      return loading && getComputedStyle(loading).display === 'none';
    }, null, { timeout: 30000 });
    await offlinePage.waitForFunction(() => window.__arcaderacerReady === true && !!window.__arcaderacerTest?.getStartupState && !!window.__arcaderacerTest?.getCupState, null, { timeout: 30000 });
    report.offline.repeatVisit = await offlinePage.evaluate(() => {
      const origin = location.origin;
      const resources = performance.getEntriesByType('resource')
        .filter(entry => entry.name.startsWith(origin))
        .map(entry => ({
          name: entry.name.slice(origin.length).split('?')[0],
          encodedBodySize: entry.encodedBodySize || 0,
          transferSize: entry.transferSize || 0
        }));
      return {
        menuInteractiveMs: performance.now(),
        resourceCount: resources.length,
        totalEncodedBytes: resources.reduce((sum, entry) => sum + entry.encodedBodySize, 0),
        javascriptEncodedBytes: resources.filter(entry => entry.name.endsWith('.js'))
          .reduce((sum, entry) => sum + entry.encodedBodySize, 0),
        resources
      };
    });

    await offlineContext.setOffline(true);
    await offlinePage.reload({ waitUntil: 'domcontentloaded', timeout: 30000 });
    await offlinePage.waitForSelector('#start-button:visible', { timeout: 30000 });
    report.offline.startupPassed = true;
    await offlinePage.locator('#endless-button').click();
    await offlinePage.waitForFunction(() =>
      window.__arcaderacerTest?.getCupState?.().mode === 'running',
      null, { timeout: 20000 });
    report.offline.gameplayEntryPassed = true;
  } catch (error) {
    report.offline.error = error.message;
  }
  report.offline.pageErrors = pageErrors;
  await offlineContext.close();

  fs.writeFileSync(
    path.join(artifacts, 'asset-lifecycle-baseline.json'),
    JSON.stringify(report, null, 2)
  );
  console.log('Asset lifecycle baseline report:');
  console.log(JSON.stringify(report, null, 2));
} finally {
  await browser?.close();
  await new Promise(resolve => server.close(resolve));
}
