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
  const context = await browser.newContext({ serviceWorkers: 'block', hasTouch: true });
  const page = await context.newPage();
  // SwiftShader is a software renderer in CI. Use the game's LOW preset so the
  // fixed-step countdown is not artificially slowed by expensive headless draws.
  await page.addInitScript(() => {
    localStorage.setItem('neon-run-quality', 'LOW');
  });
  const pageErrors = [];
  const consoleErrors = [];
  const snowShaderErrors = [];
  page.on('pageerror', error => pageErrors.push(error.message));
  page.on('console', message => {
    if (message.type() === 'error') consoleErrors.push(message.text());
    if (/THREE\.WebGLProgram: Shader Error|GLSL.*error|shader.*compile/i.test(message.text())) {
      snowShaderErrors.push(message.text());
    }
  });

  await page.goto('http://127.0.0.1:' + address.port + '/?qa=1', { waitUntil: 'domcontentloaded' });
  await page.waitForFunction(() => {
    const loading = document.getElementById('loading');
    return loading && getComputedStyle(loading).display === 'none';
  }, null, { timeout: 20000 });
  await page.waitForSelector('#start-button:visible', { timeout: 10000 });
  assert.ok(await page.locator('#game canvas').count() > 0,
    'the real browser should initialize the game renderer and canvas');

  // Exercise the real touch event path independently of Playwright's mouse clicks.
  // This catches iOS-style controls that respond to click automation but not touchend.
  const touchPage = await context.newPage();
  const touchPageErrors = [];
  const touchConsoleErrors = [];
  touchPage.on('pageerror', error => touchPageErrors.push(error.message));
  touchPage.on('console', message => {
    if (message.type() === 'error') touchConsoleErrors.push(message.text());
  });
  await touchPage.goto('http://127.0.0.1:' + address.port + '/?qa=1&touch-smoke=1', { waitUntil: 'domcontentloaded' });
  await touchPage.waitForFunction(() => {
    const loading = document.getElementById('loading');
    return loading && getComputedStyle(loading).display === 'none';
  }, null, { timeout: 20000 });
  // Keep the touch-test tab foregrounded so browser visibility throttling cannot
  // freeze the game's fixed-step countdown between synthetic touch events.
  await touchPage.bringToFront();
  const tapControl = async selector => {
    const bounds = await touchPage.locator(selector).boundingBox();
    assert.ok(bounds, 'touch target should be visible: ' + selector);
    await touchPage.touchscreen.tap(bounds.x + bounds.width / 2, bounds.y + bounds.height / 2);
  };
  await tapControl('#endless-button');
  await touchPage.waitForFunction(() =>
    document.getElementById('start')?.classList.contains('hidden') &&
    document.getElementById('paused')?.classList.contains('hidden'),
    null, { timeout: 10000 });
  // The mode-intro card briefly overlays a newly started Endless run. Wait
  // until it clears so Escape is tested against the live running state.
  await touchPage.waitForFunction(() => {
    const intro = document.getElementById('mode-intro');
    return intro && (intro.classList.contains('show') || intro.classList.contains('hidden'));
  }, null, { timeout: 10000 });
  await touchPage.waitForFunction(() =>
    document.getElementById('mode-intro')?.classList.contains('hidden'),
    null, { timeout: 10000 });
  await touchPage.keyboard.press('Escape');
  await touchPage.waitForSelector('#paused:not(.hidden)', { timeout: 5000 });
  await tapControl('#quit-to-main-menu');
  await touchPage.waitForSelector('#start:not(.hidden)', { timeout: 5000 });
  await tapControl('#start-button');
  await touchPage.waitForSelector('#cup-route-preview:not(.hidden)', { timeout: 10000 });
  await touchPage.bringToFront();
  await tapControl('#cup-route-start');
  await touchPage.waitForSelector('#cup-countdown:not(.hidden)', { timeout: 15000 });
  await touchPage.bringToFront();
  // Escape pauses an active race, not the pre-race countdown. Let the
  // countdown complete before checking the shared pause behavior.
  try {
    await touchPage.waitForFunction(() =>
      document.getElementById('cup-countdown')?.classList.contains('hidden'),
      null, { timeout: 30000 });
  } catch (error) {
    const countdownState = await touchPage.evaluate(() => ({
      visibilityState: document.visibilityState,
      countdownClasses: document.getElementById('cup-countdown')?.className ?? null,
      countdownValue: document.getElementById('countdown-value')?.textContent ?? null,
      modeIntroClasses: document.getElementById('mode-intro')?.className ?? null,
      startClasses: document.getElementById('start')?.className ?? null
    })).catch(() => null);
    throw new Error('Cup countdown did not complete. State: ' + JSON.stringify(countdownState) +
      '. Browser errors: ' +
      JSON.stringify({ pageErrors: touchPageErrors, consoleErrors: touchConsoleErrors }), { cause: error });
  }
  await touchPage.keyboard.press('Escape');
  await touchPage.waitForSelector('#paused:not(.hidden)', { timeout: 5000 });
  await tapControl('#quit-to-main-menu');
  await touchPage.waitForSelector('#start:not(.hidden)', { timeout: 5000 });
  await tapControl('#bump-jump-button');
  await touchPage.waitForSelector('#location-screen:not(.hidden)', { timeout: 5000 });
  await tapControl('#location-start');
  await touchPage.waitForSelector('#bump-jump-tutorial:not(.hidden)', { timeout: 15000 });
  await touchPage.close();

  // Keyboard-only navigation and activation must work without a prior pointer tap.
  assert.equal(await page.evaluate(() => document.activeElement?.id), 'start-button',
    'the title screen should establish a useful initial focus target');
  await page.keyboard.press('ArrowDown');
  assert.equal(await page.evaluate(() => document.activeElement?.id), 'endless-button',
    'ArrowDown should move focus through title actions');
  await page.keyboard.press('ArrowUp');
  assert.equal(await page.evaluate(() => document.activeElement?.id), 'start-button',
    'ArrowUp should move focus back through title actions');
  await page.keyboard.press('ArrowDown');
  await page.keyboard.press('Enter');
  try {
    await page.waitForFunction(() =>
      document.getElementById('start')?.classList.contains('hidden') &&
      document.getElementById('paused')?.classList.contains('hidden'),
      null, { timeout: 10000 });
  } catch (error) {
    await page.screenshot({ path: 'artifacts/browser-smoke-start-failure.png', fullPage: true }).catch(() => {});
    throw new Error(error.message + '\\nBrowser page errors: ' +
      (pageErrors.join(' | ') || '(none)') + '\\nBrowser console errors: ' +
      (consoleErrors.join(' | ') || '(none)'));
  }
  const endlessIntroState = await page.waitForFunction(() => {
    const intro = document.getElementById('mode-intro');
    return intro?.classList.contains('show') ? 'shown'
      : intro?.classList.contains('hidden') ? 'hidden' : null;
  }, null, { timeout: 10000 }).then(handle => handle.jsonValue());
  if (endlessIntroState === 'shown') {
    assert.match(await page.locator('#mode-intro').textContent(), /MILE MARKERS ON THE ROAD FOR EXTRA TIME/,
      'first-time Endless entry should explain its time-extension loop without blocking play');
    await page.waitForFunction(() => document.getElementById('mode-intro')?.classList.contains('hidden'),
      null, { timeout: 7000 });
  }

  // Exercise the actual Track + EnvironmentScenery integration at every
  // deterministic Endless transition boundary without simulating opponents.
  const transitionSmoke = await page.evaluate(async () => {
    const THREE = await import('/vendor/three.module.js');
    const { Track, getRoadCrossSectionProfile, setRoadFrameTable } = await import('/src/track.js');
    const { RoadRouteSession } = await import('/src/world/RoadRouteSession.js');
    const { activateRoadRouteSession, getActiveRoadPatternPath } = await import('/src/road/RoadPatternPath.js');
    const { ROAD_ENVIRONMENT_ORDER } = await import('/src/road/RoadPatternCatalog.js');
    const { getGeographicTransitionProfile } = await import('/src/world/GeographicTransitionCatalog.js');
    const span = 3 * 1609.34;
    const originalSession = getActiveRoadPatternPath();
    if (!originalSession?.frameTable) throw new Error('The live Endless route session should be active before transition smoke testing');
    const session = new RoadRouteSession({
      mode: 'ENDLESS',
      seed: 0x51A7E,
      environmentSchedule: [
        { environmentId: 'city' },
        { environmentId: 'coast' },
        { environmentId: 'desert' },
        { environmentId: 'forest', experienceProfileId: 'forest-uphill' },
        { environmentId: 'snow' },
        { environmentId: 'forest', experienceProfileId: 'forest-downhill' }
      ].map((entry, index) => ({
        startStation: index * span,
        endStation: (index + 1) * span,
        ...entry
      })),
      repeatEnvironmentSchedule: true,
      transitionDistance: 1207,
      activeBehindMeters: 600,
      activeAheadMeters: 4650,
      frameOverlapMeters: 64,
      maxRetainedSamples: 8192,
      crossSectionProfile: getRoadCrossSectionProfile()
    });
    session.ensureRange(0, 4650);
    const scene = new THREE.Scene();
    const track = new Track(scene);
    const transitions = [];
    try {
      activateRoadRouteSession(session);
      setRoadFrameTable(session.frameTable);
      track.setRouteSession(session);
      const startApronSurface = track.startApronGroup?.children.find(
        child => child.name === 'route-start-road-apron-surface'
      );
      if (!track.startApronGroup ||
          !startApronSurface?.geometry?.attributes?.position?.count ||
          track.startApronGroup.userData.startStation !== -180 ||
          track.startApronGroup.userData.endStation !== 0) {
        throw new Error('Cup/Endless route session must provide a continuous start apron behind the starting grid');
      }
      track.setFixedEnvironment(null);
      for (let boundaryIndex = 1; boundaryIndex <= 6; boundaryIndex++) {
        const boundary = boundaryIndex * span;
        const journeyCycle = [
          { environmentId: 'city' },
          { environmentId: 'coast' },
          { environmentId: 'desert' },
          { environmentId: 'forest', experienceProfileId: 'forest-uphill' },
          { environmentId: 'snow' },
          { environmentId: 'forest', experienceProfileId: 'forest-downhill' }
        ];
        const fromSegmentIndex = (boundaryIndex - 1) % journeyCycle.length;
        const toSegmentIndex = boundaryIndex % journeyCycle.length;
        const fromEnvironmentIndex = ROAD_ENVIRONMENT_ORDER.indexOf(
          journeyCycle[fromSegmentIndex].environmentId
        );
        const toEnvironmentIndex = ROAD_ENVIRONMENT_ORDER.indexOf(
          journeyCycle[toSegmentIndex].environmentId
        );
        const profile = getGeographicTransitionProfile(
          journeyCycle[fromSegmentIndex].environmentId,
          journeyCycle[toSegmentIndex].environmentId
        );
        if (!profile) throw new Error('Missing geographic journey profile for ' + fromSegmentIndex + ' -> ' + toSegmentIndex);
        const halfLength = Math.min(profile.lengthMeters / 2, session.config.transitionDistance);
        const start = boundary - halfLength;
        session.advanceWindow(start);
        setRoadFrameTable(session.frameTable, { preserveGeometry: true });
        track.reset(start);
        track.environmentScenery.landmarkSystem.update(start);
        const streamedLandmarks = [...track.environmentScenery.landmarkSystem.instances.values()]
          .filter(item => item.group.userData.transitionId === profile.id);
        if (streamedLandmarks.length !== profile.landmarks.length) {
          throw new Error('Geographic journey did not stream all authored landmarks for ' + profile.id);
        }
        const anchoredLandmark = streamedLandmarks.find(item =>
          Math.abs(item.group.userData.routeStation - boundary) < halfLength * 0.1
        ) || streamedLandmarks[1];
        if (!anchoredLandmark) throw new Error('Geographic journey did not create a stable mid-route landmark for ' + profile.id);
        const anchoredPosition = anchoredLandmark.group.position.clone();
        session.advanceWindow(boundary);
        setRoadFrameTable(session.frameTable, { preserveGeometry: true });
        track.update(boundary);
        const middle = track.environmentScenery.transitionState;
        const region = session.getGeographicRegionAt(boundary, {});
        if (!middle || middle.fromIndex !== fromEnvironmentIndex || middle.toIndex !== toEnvironmentIndex ||
            Math.abs(middle.progress - 0.5) > 1e-6 || region.transitionId !== profile.id) {
          throw new Error('Geographic journey midpoint failed for ' + fromIndex + ' -> ' + toIndex);
        }
        if (!track.environmentScenery.landmarkSystem.instances.has(anchoredLandmark.key) ||
            anchoredLandmark.group.position.distanceTo(anchoredPosition) > 1e-6) {
          throw new Error('Geographic landmark lifecycle failed at midpoint for ' + profile.id +
            '; retained=' + track.environmentScenery.landmarkSystem.instances.has(anchoredLandmark.key) +
            '; station=' + anchoredLandmark.station + '; player=' + boundary +
            '; displacement=' + anchoredLandmark.group.position.distanceTo(anchoredPosition));
        }
        const completion = boundary + session.config.transitionDistance + 0.01;
        session.advanceWindow(completion);
        setRoadFrameTable(session.frameTable, { preserveGeometry: true });
        track.update(completion);
        const completedRegion = session.getGeographicRegionAt(completion, {});
        if (track.environmentScenery.transitionState !== null ||
            completedRegion.transitionId !== null ||
            !track.environmentScenery.horizonProfiles[toEnvironmentIndex].visible ||
            track.environmentScenery.horizonProfiles[fromEnvironmentIndex].visible ||
            track.environmentScenery.landmarkSystem.instances.has(anchoredLandmark.key)) {
          throw new Error('Geographic journey completion or landmark cleanup failed for ' + profile.id +
            '; transition=' + String(track.environmentScenery.transitionState !== null) +
            '; region=' + String(completedRegion.transitionId) +
            '; destinationHorizon=' + String(track.environmentScenery.horizonProfiles[toEnvironmentIndex].visible) +
            '; originHorizon=' + String(track.environmentScenery.horizonProfiles[fromEnvironmentIndex].visible) +
            '; landmarkRetained=' + String(track.environmentScenery.landmarkSystem.instances.has(anchoredLandmark.key)));
        }
        transitions.push(fromSegmentIndex + '->' + toSegmentIndex);
      }
    } finally {
      track.setRouteSession(null);
      track.environmentScenery.dispose();
      session.dispose();
      activateRoadRouteSession(originalSession);
      setRoadFrameTable(originalSession.frameTable);
    }
    return transitions;
  });
  assert.deepEqual(transitionSmoke, ['0->1', '1->2', '2->3', '3->4', '4->5', '5->0'],
    'all six Endless environment handoffs should complete in the real browser');

  await page.keyboard.press('Escape');
  await page.waitForSelector('#paused:not(.hidden)', { timeout: 5000 });
  assert.equal(await page.evaluate(() => document.activeElement?.id), 'resume',
    'pausing with Escape should focus Resume');
  await page.keyboard.press('Escape');
  await page.waitForFunction(() =>
    document.getElementById('paused')?.classList.contains('hidden'),
    null, { timeout: 5000 });
  await page.keyboard.press('Escape');
  await page.waitForSelector('#paused:not(.hidden)', { timeout: 5000 });
  await page.keyboard.press('ArrowDown');
  await page.keyboard.press('Enter');
  await page.waitForSelector('#settings:not(.hidden)', { timeout: 5000 });
  assert.equal(await page.evaluate(() => document.activeElement?.id), 'graphics-quality',
    'opening settings should focus the first useful setting');
  const qualityBefore = await page.locator('#graphics-quality').evaluate(el => ({
    index: el.selectedIndex, count: el.options.length, value: el.value
  }));
  await page.keyboard.press(qualityBefore.index === qualityBefore.count - 1 ? 'ArrowUp' : 'ArrowDown');
  assert.notEqual(await page.locator('#graphics-quality').inputValue(), qualityBefore.value,
    'ArrowUp/ArrowDown should change the focused select option using native keyboard behavior');
  assert.equal(await page.evaluate(() => document.activeElement?.id), 'graphics-quality',
    'changing a select option should not move menu focus away from the select');
  await page.keyboard.press('Tab');
  assert.equal(await page.evaluate(() => document.activeElement?.id), 'locked-in-toggle',
    'Tab should move from the select to the next settings control');
  const lockedInBefore = await page.locator('#locked-in-toggle').isChecked();
  await page.keyboard.press('Space');
  assert.equal(await page.locator('#locked-in-toggle').isChecked(), !lockedInBefore,
    'Space should toggle a focused setting checkbox');
  await page.keyboard.press('ArrowDown');
  assert.equal(await page.evaluate(() => document.activeElement?.id), 'reduced-motion-toggle',
    'keyboard navigation should reach the next checkbox');
  await page.keyboard.press('Escape');
  await page.waitForSelector('#paused:not(.hidden)', { timeout: 5000 });
  assert.equal(await page.evaluate(() => document.activeElement?.id), 'pause-settings',
    'closing settings should restore focus to its opening action');
  await page.keyboard.press('Escape');
  await page.waitForFunction(() =>
    document.getElementById('paused')?.classList.contains('hidden'),
    null, { timeout: 5000 });
  await page.keyboard.press('Escape');
  await page.waitForSelector('#paused:not(.hidden)', { timeout: 5000 });
  await page.keyboard.press('ArrowDown');
  await page.keyboard.press('ArrowDown');
  await page.keyboard.press('Enter');
  await page.waitForSelector('#start:not(.hidden)', { timeout: 5000 });
  assert.equal(await page.evaluate(() => document.activeElement?.id), 'start-button',
    'Quit to Main Menu should return focus to the title action');

  // The title stays uncluttered; the shared vehicle appears on preparation screens.
  await page.locator('#vehicle-selection-button').click();
  await page.waitForSelector('#vehicle-showcase:not(.hidden)', { timeout: 5000 });
  await page.locator('#showcase-next').click();
  await page.locator('#showcase-select').click();
  assert.equal(await page.locator('#showcase-vehicle-name').textContent(), 'IROC',
    'the Garage should display the newly selected shared vehicle');
  await page.locator('#vehicle-showcase-back').click();
  await page.waitForFunction(() =>
    document.getElementById('vehicle-showcase')?.classList.contains('hidden'),
    null, { timeout: 5000 });
  assert.equal(await page.evaluate(() => document.activeElement?.id), 'vehicle-selection-button',
    'closing the Garage should restore focus to its opening action');

  // Exercise all three shared result variants, their actions, and keyboard exit.
  await page.evaluate(async () => {
    const { ScreenManager } = await import('/src/ui/ScreenManager.js');
    const screens = new ScreenManager();
    window.__resultActions = [];
    screens.showEndlessOver(1200, 1.25, { best: 1200, isNewBest: false }, {
      onReplay: () => window.__resultActions.push('endless-replay'),
      onMainMenu: () => window.__resultActions.push('main-menu'),
      onHighScores: () => window.__resultActions.push('high-scores')
    });
    window.__resultScreens = screens;
  });
  await page.waitForSelector('#results-screen:not(.hidden)', { timeout: 5000 });
  assert.equal(await page.evaluate(() => document.activeElement?.id), 'results-primary',
    'opening shared results should focus the primary replay action');
  assert.equal(await page.locator('#results-primary').textContent(), 'DRIVE AGAIN');
  assert.equal(await page.locator('#results-secondary').textContent(), 'MAIN MENU');
  await page.locator('#results-primary').click();
  assert.deepEqual(await page.evaluate(() => window.__resultActions), ['endless-replay'],
    'Endless replay action should invoke the configured handler');

  await page.evaluate(() => window.__resultScreens.showBumpJumpOver(
    900, 0.9, { best: 900, isNewBest: true }, 'SEMI', {
      onReplay: () => window.__resultActions.push('bump-replay'),
      onMainMenu: () => window.__resultActions.push('main-menu'),
      onHighScores: () => window.__resultActions.push('high-scores')
    }
  ));
  assert.equal(await page.locator('#results-title').textContent(), 'SEMI IMPACT',
    'Bump & Jump results should preserve the crash cause');
  assert.match(await page.locator('#results-personal-best').textContent(), /NEW PERSONAL BEST/);
  await page.locator('#results-primary').click();
  await page.locator('#results-secondary').click();
  assert.deepEqual(await page.evaluate(() => window.__resultActions), ['endless-replay', 'bump-replay', 'main-menu'],
    'Bump & Jump should expose working replay and Main Menu actions');

  await page.evaluate(() => window.__resultScreens.showRanking({
    heat: 1,
    order: [
      { id: 'player', name: 'YOU', place: 2, cause: 'OUT', marker: 3 },
      { id: 'rival-1', name: 'RIVAL', place: 1, cause: 'WIN' }
    ]
  }, [
    { id: 'player', heatPoints: [4], total: 4 },
    { id: 'rival-1', heatPoints: [5], total: 5 }
  ], () => window.__resultActions.push('cup-next-heat'), () => window.__resultActions.push('cup-menu')));
  await page.waitForSelector('#cup-screen:not(.hidden)', { timeout: 5000 });
  assert.equal(await page.locator('#cup-screen-menu').isVisible(), true,
    'Cup heat results should expose a direct Main Menu action');
  assert.equal(await page.locator('#cup-screen-content th').count(), 5,
    'Cup heat results should combine finish order, heat points and cumulative points');
  await page.setViewportSize({ width: 390, height: 844 });
  const nextHeatBox = await page.locator('#cup-screen-next').boundingBox();
  assert.ok(nextHeatBox && nextHeatBox.x >= 0 && nextHeatBox.y >= 0 &&
    nextHeatBox.x + nextHeatBox.width <= 390 && nextHeatBox.y + nextHeatBox.height <= 844,
    'the Cup Next Heat button remains inside the mobile viewport');
  await page.locator('#cup-screen-next').click();
  assert.equal((await page.evaluate(() => window.__resultActions)).at(-1), 'cup-next-heat',
    'the real Cup Next Heat button should invoke its configured progression callback on mobile');
  await page.setViewportSize({ width: 1280, height: 720 });
  await page.locator('#cup-screen-menu').click();
  assert.equal((await page.evaluate(() => window.__resultActions)).at(-1), 'cup-menu');

  await page.evaluate(() => window.__resultScreens.showFinalResult({
    playerPlace: 1,
    standings: [
      { id: 'player', name: 'PLAYER', total: 15 },
      { id: 'rival-1', name: 'RIVAL 1', total: 12 },
      { id: 'rival-2', name: 'RIVAL 2', total: 9 },
      { id: 'rival-3', name: 'RIVAL 3', total: 6 },
      { id: 'rival-4', name: 'RIVAL 4', total: 3 }
    ],
    heats: [1, 2, 3].map((heat, index) => ({
      heat,
      result: { order: [{ id: 'player', place: index === 1 ? 2 : 1 }] },
      points: { player: index === 1 ? 4 : 5 }
    }))
  }, { best: 15, isNewBest: true }, {
    onReplay: () => window.__resultActions.push('cup-replay'),
    onMainMenu: () => window.__resultActions.push('main-menu'),
    onHighScores: () => window.__resultActions.push('high-scores')
  }));
  assert.equal(await page.locator('#results-title').textContent(), '1ST PLACE');
  assert.equal(await page.locator('#results-content .results-table-section').count(), 2,
    'Cup final results should include heat outcomes and final standings');
  assert.equal(await page.locator('#results-high-scores').textContent(), 'HIGH SCORES');
  await page.locator('#results-primary').click();
  assert.equal((await page.evaluate(() => window.__resultActions)).at(-1), 'cup-replay',
    'Cup championship results should expose a replay action');
  await page.locator('#results-secondary').click();
  assert.equal((await page.evaluate(() => window.__resultActions)).at(-1), 'main-menu',
    'Cup championship results should expose a Main Menu action');
  await page.keyboard.press('Escape');
  await page.waitForSelector('#start:not(.hidden)', { timeout: 5000 });

  // Verify initials entry, cancellation, leaderboard outcomes and return-to-results.
  await page.evaluate(async () => {
    const { HighScoresController } = await import('/src/high-scores/HighScoresController.js');
    const service = {
      configured: true,
      failSubmission: false,
      qualified: true,
      valid: true,
      queue: [],
      isValidRun() { return this.valid; },
      qualifies() { return this.qualified; },
      queueSubmission(entry) { this.queue.push(entry); },
      readQueue() { return this.queue; },
      async retryQueued() {
        if (this.failSubmission) return { accepted: 0, entries: [] };
        const entries = this.queue.splice(0);
        return { accepted: entries.length, entries };
      },
      getCache() { return null; },
      getBoards() { return { ELIMINATION_CUP: [], ENDLESS: [], BUMP_JUMP: [] }; },
      async fetchBoards() {
        return { configured: true, available: true, cached: false, boards: this.getBoards() };
      }
    };
    const controller = new HighScoresController(service);
    controller.onRunStatusChange = status => {
      window.__leaderboardStatus = status;
      window.__resultScreens.setLeaderboardStatus(status);
    };
    window.__scoreController = controller;
    window.__scoreService = service;
    window.__resultScreens.showEndlessOver(1200, 1.25, { best: 1200, isNewBest: false }, {
      onReplay: () => {},
      onMainMenu: () => {},
      onHighScores: () => controller.open()
    });
    controller.offerRun({ mode: 'ENDLESS', score: 1200, distanceMeters: 2000 });
  });
  await page.waitForSelector('#high-score-initials:not(.hidden)', { timeout: 5000 });
  assert.equal(await page.evaluate(() => window.__leaderboardStatus?.state), 'entry',
    'a qualifying score should clearly open initials entry');
  await page.locator('#high-score-initials-cancel').click();
  assert.equal(await page.evaluate(() => window.__leaderboardStatus?.state), 'cancelled',
    'cancelling initials should be communicated on the result screen');
  await page.waitForSelector('#results-screen:not(.hidden)', { timeout: 5000 });

  await page.locator('#results-high-scores').click();
  await page.waitForSelector('#high-scores:not(.hidden)', { timeout: 5000 });
  await page.evaluate(() => window.__scoreController.close());
  await page.waitForSelector('#results-screen:not(.hidden)', { timeout: 5000 });
  assert.equal(await page.evaluate(() => document.activeElement?.id), 'results-high-scores',
    'closing High Scores should return to the exact result screen and restore focus');

  await page.evaluate(() => {
    window.__scoreService.failSubmission = true;
    window.__scoreController.offerRun({ mode: 'ENDLESS', score: 1201, distanceMeters: 2000 });
  });
  await page.waitForSelector('#high-score-initials:not(.hidden)', { timeout: 5000 });
  for (let i = 0; i < 3; i++) await page.locator('#high-score-initials-confirm').click();
  await page.waitForFunction(() => window.__leaderboardStatus?.state === 'queued', null, { timeout: 5000 });
  assert.match(await page.locator('#results-leaderboard-status').textContent(), /WILL RETRY/,
    'network failure should leave a persistent queued status without blocking results');

  await page.evaluate(() => {
    window.__scoreService.failSubmission = false;
    window.__scoreController.offerRun({ mode: 'ENDLESS', score: 1202, distanceMeters: 2000 });
  });
  await page.waitForSelector('#high-score-initials:not(.hidden)', { timeout: 5000 });
  for (let i = 0; i < 3; i++) await page.locator('#high-score-initials-confirm').click();
  await page.waitForFunction(() => window.__leaderboardStatus?.state === 'accepted', null, { timeout: 5000 });
  assert.match(await page.locator('#results-leaderboard-status').textContent(), /GLOBAL SCORE SAVED/,
    'successful submission should be reflected persistently on the result screen');

  await page.evaluate(() => {
    window.__scoreService.qualified = false;
    window.__scoreController.offerRun({ mode: 'ENDLESS', score: 100, distanceMeters: 2000 });
  });
  assert.equal(await page.evaluate(() => window.__leaderboardStatus?.state), 'not-qualified',
    'a score outside the top ten should have an explicit result status');
  await page.waitForSelector('#results-screen:not(.hidden)', { timeout: 5000 });
  await page.keyboard.press('Escape');
  await page.waitForSelector('#start:not(.hidden)', { timeout: 5000 });

  // Cup route preview is deliberate: it must not launch after a timed wait.
  await page.locator('#start-button').click();
  await page.waitForSelector('#cup-route-preview:not(.hidden)', { timeout: 10000 });
  assert.equal(await page.locator('#cup-route-cards .cup-route-card').count(), 3,
    'Cup preparation should show all three heat environments');
  assert.equal(await page.locator('#location-vehicle-name').textContent(), 'IROC',
    'Cup preparation should show the shared selected vehicle');
  assert.equal(await page.locator('#difficulty').inputValue(), 'NORMAL',
    'Cup preparation should expose the shared difficulty selector');
  await page.waitForTimeout(3200);
  assert.equal(await page.locator('#cup-route-preview').isVisible(), true,
    'Cup must remain on the route preview until the player chooses Start or Back');
  await page.locator('#cup-route-back').click();
  await page.waitForSelector('#start:not(.hidden)', { timeout: 5000 });

  await page.locator('#start-button').click();
  await page.waitForSelector('#cup-route-preview:not(.hidden)', { timeout: 10000 });
  // Keep this assertion deterministic even if an earlier Cup entry in the same
  // browser session already consumed the one-time championship introduction.
  await page.evaluate(() => localStorage.removeItem('neon-run-mode-intro-elimination_cup-v1'));
  const cupModeStartAt = performance.now();
  await page.locator('#cup-route-start').click();
  try {
    await page.waitForSelector('#cup-countdown:not(.hidden)', { timeout: 20000 });
  } catch (error) {
    throw new Error(error.message + '\nBrowser page errors: ' +
      (pageErrors.join(' | ') || '(none)') + '\nBrowser console errors: ' +
      (consoleErrors.join(' | ') || '(none)'));
  }
  console.log('Cup mode initialization to countdown: ' +
    (performance.now() - cupModeStartAt).toFixed(1) + ' ms at ' +
    await page.evaluate(() => window.innerWidth + 'x' + window.innerHeight) + '.');
  assert.match(await page.locator('#cup-countdown-tip').textContent(), /PLACE HIGH IN EACH HEAT/,
    'first-time Cup countdown should explain the championship objective');
  try {
    await page.waitForFunction(() =>
      document.getElementById('cup-countdown')?.classList.contains('hidden') &&
      document.getElementById('start')?.classList.contains('hidden'),
      null, { timeout: 30000 });
  } catch (error) {
    const state = await page.evaluate(() => ({
      countdownClasses: document.getElementById('cup-countdown')?.className ?? null,
      countdownValue: document.getElementById('countdown-value')?.textContent ?? null,
      startClasses: document.getElementById('start')?.className ?? null,
      pausedClasses: document.getElementById('paused')?.className ?? null,
      visibilityState: document.visibilityState,
      activeElement: document.activeElement?.id ?? null
    })).catch(() => null);
    throw new Error(error.message + '\\nCountdown state: ' + JSON.stringify(state) +
      '\\nBrowser page errors: ' + (pageErrors.join(' | ') || '(none)') +
      '\\nBrowser console errors: ' + (consoleErrors.join(' | ') || '(none)'));
  }
  await page.waitForFunction(() => {
    const audio = window.__arcaderacerTest.getAudioState();
    return audio.contextState === 'running' && audio.musicActive;
  }, null, { timeout: 15000 });
  const cupAudio = await page.evaluate(() => ({
    music: window.__arcaderacerTest.getAudioState(),
    effect: window.__arcaderacerTest.triggerSoundEffect()
  }));
  assert.equal(cupAudio.music.contextState, 'running',
    'Cup should keep Web Audio running after the countdown');
  assert.equal(cupAudio.music.musicActive, true,
    'Cup should start its race soundtrack when the countdown ends');
  assert.equal(cupAudio.effect.masterAvailable, true,
    'Cup sound effects should have an active audio output');
  await page.waitForTimeout(1200);
  await page.screenshot({ path: 'artifacts/cup-road-terrain-preview.png' });

  // Exercise the actual Game -> CupState -> ScreenManager -> beginHeat path.
  // The hook supplies a valid completed heat result; it does not simulate play.
  const heatOne = await page.evaluate(() => window.__arcaderacerTest.getCupState());
  assert.equal(heatOne.heat, 1);
  await page.evaluate(() => window.__arcaderacerTest.completeCupHeat());
  await page.waitForSelector('#cup-screen:not(.hidden)', { timeout: 5000 });
  await page.locator('#cup-screen-next').click();
  await page.waitForSelector('#cup-countdown:not(.hidden)', { timeout: 10000 });
  const heatTwo = await page.evaluate(() => window.__arcaderacerTest.getCupState());
  assert.equal(heatTwo.heat, 2,
    'Next Heat must create the second real Cup heat rather than only changing the results screen');
  assert.equal(heatTwo.mode, 'countdown',
    'Next Heat must enter the next heat countdown');
  assert.notEqual(heatTwo.environmentId, heatOne.environmentId,
    'each Cup heat must activate its own distinct selected environment');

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
  await page.locator('#vehicle-selection-button').click();
  await page.waitForSelector('#vehicle-showcase:not(.hidden)', { timeout: 5000 });
  assert.equal(await page.locator('#showcase-vehicle-name').textContent(), 'IROC',
    'the shared vehicle selection should persist after reloading');
  await page.locator('#vehicle-showcase-back').click();
  await page.locator('#endless-button').click();
  await page.waitForFunction(async () => {
    const { getActiveRoadPatternPath } = await import('/src/road/RoadPatternPath.js');
    return !!getActiveRoadPatternPath();
  }, null, { timeout: 10000 });
  assert.equal(await page.locator('#mode-intro').isVisible(), false,
    'returning Endless players should not see the first-run introduction');
  await page.waitForFunction(() =>
    document.getElementById('start')?.classList.contains('hidden') &&
    document.getElementById('paused')?.classList.contains('hidden'),
    null, { timeout: 10000 });
  await page.waitForTimeout(1200);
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
      first: active?.getEnvironmentIdAt(0),
      boundary: active?.getEnvironmentIdAt(span),
      wrapped: active?.getEnvironmentIdAt(span * 6),
      schedule: active?.config?.environmentSchedule?.map(entry => ({
        environmentId: entry.environmentId,
        experienceProfileId: entry.experienceProfileId ?? null
      })) ?? [],
      x: track.roadX(800),
      y: track.roadY(800)
    };
  });
  assert.ok(Number.isInteger(endlessState.seed), 'Endless should activate its own seeded road-pattern session');
  const endlessCycle = [
    ['city', null], ['coast', null], ['desert', null],
    ['forest', 'forest-uphill'], ['snow', null], ['forest', 'forest-downhill']
  ];
  const scheduleIsRotation = endlessCycle.some((_, offset) =>
    endlessState.schedule.length === endlessCycle.length &&
    endlessState.schedule.every((entry, index) => {
      const expected = endlessCycle[(index + offset) % endlessCycle.length];
      return entry.environmentId === expected[0] &&
        entry.experienceProfileId === expected[1];
    })
  );
  assert.ok(scheduleIsRotation,
    'Endless must use a seeded rotation of the six approved environment experience segments');
  assert.equal(endlessState.boundary, endlessState.schedule[1].environmentId,
    'Endless should advance to the next scheduled experience after three miles');
  assert.equal(endlessState.wrapped, endlessState.first,
    'Endless should return to its seeded starting environment after completing the six-segment cycle');
  assert.ok(endlessState.sequence.length > 0, 'Endless should generate its road from the pattern catalog');
  assert.ok(Number.isFinite(endlessState.x) && Number.isFinite(endlessState.y),
    'Endless road coordinates should remain finite in the running browser');
  await page.screenshot({ path: 'artifacts/endless-road-terrain-preview.png' });
  const routeSchedule = await page.evaluate(() => window.__arcaderacerTest.getRouteSchedule());
  await page.evaluate(() => window.__arcaderacerTest.beginRouteAudit());
  const orderedEntries = [...routeSchedule].sort((a, b) => a.startStation - b.startStation);
  assert.equal(orderedEntries.length, 6,
    'the Endless route must expose all six scheduled experience segments');
  const verifiedEnvironments = new Set();
  for (const entry of orderedEntries) {
    const station = entry.startStation + (entry.endStation - entry.startStation) / 2;
    const environmentProbe = await page.evaluate(value =>
      window.__arcaderacerTest.probeEnvironmentAt(value), station);
    assert.equal(environmentProbe.environmentId, entry.environmentId);
    assert.ok(environmentProbe.affinity > 0.99,
      entry.environmentId + ' core should own its full geographic composition affinity');
    assert.equal(environmentProbe.horizonVisible, true,
      entry.environmentId + ' must display its authored horizon and sky scene');
    assert.ok(environmentProbe.horizonChildCount > 0,
      entry.environmentId + ' horizon scene must contain its authored sky and background objects');
    const expectedTheme = { coast: 0, desert: 1, forest: 2, city: 3, snow: 4 }[entry.environmentId];
    assert.equal(environmentProbe.themeIndex, expectedTheme,
      entry.environmentId + ' must use its own sky and ground theme');
    assert.equal(environmentProbe.terrainVisible, true,
      entry.environmentId + ' must render the shared road-relative land surface');
    assert.equal(environmentProbe.compositionVisible, true,
      entry.environmentId + ' must activate its dedicated ground and roadside composition');
    if (entry.environmentId === 'coast') {
      assert.ok(environmentProbe.coastWaterClearance >= 0.02,
        'the fixed Coast water surface must remain below the road edge throughout its active visible span: ' +
          environmentProbe.coastWaterClearance);
      const visibilityHorizon = environmentProbe.coastOceanVisibilityHorizon;
      assert.ok(environmentProbe.coastOceanWidth >= visibilityHorizon * 2,
        'the Coast ocean must extend at least twice the configured visibility horizon laterally: ' +
          environmentProbe.coastOceanWidth);
      assert.ok(environmentProbe.coastOceanAheadMeters >= visibilityHorizon * 2,
        'the Coast ocean must extend at least two configured visibility horizons ahead of the player: ' +
          environmentProbe.coastOceanAheadMeters);
    }
    verifiedEnvironments.add(entry.environmentId);

    if (entry.environmentId === 'city') {
      const beforeCoastTurn = await page.evaluate(value =>
        window.__arcaderacerTest.probeRouteGeometry(value), entry.endStation - 1000);
      const afterCoastTurn = await page.evaluate(value =>
        window.__arcaderacerTest.probeRouteGeometry(value), entry.endStation + 800);
      const headingDelta = Math.atan2(
        Math.sin(afterCoastTurn.heading - beforeCoastTurn.heading),
        Math.cos(afterCoastTurn.heading - beforeCoastTurn.heading)
      );
      assert.ok(Math.abs(headingDelta) > 1.0,
        'the actual Endless road must turn toward the Coast road instead of continuing straight');
      const horizonHeadingDelta = Math.atan2(
        Math.sin(afterCoastTurn.horizonHeading - beforeCoastTurn.horizonHeading),
        Math.cos(afterCoastTurn.horizonHeading - beforeCoastTurn.horizonHeading)
      );
      const horizonTurnRatio = Math.abs(horizonHeadingDelta / headingDelta);
      assert.ok(horizonTurnRatio > 0.15 && horizonTurnRatio < 0.45,
        'distant horizon follows a meaningful fraction of the geographic turn without inheriting full road rotation; ' +
          JSON.stringify({ headingDelta, horizonHeadingDelta, horizonTurnRatio }));
      assert.ok(afterCoastTurn.horizonAlignment > 0 && afterCoastTurn.horizonAlignment <= 1.000001,
        'distant horizon forward remains oriented toward the route through the turn; ' +
          JSON.stringify({ afterHeading: afterCoastTurn.heading,
            horizonHeading: afterCoastTurn.horizonHeading, horizonAlignment: afterCoastTurn.horizonAlignment }));
      assert.ok(afterCoastTurn.coastAnchorAlignment > 0.99,
        'the Coast ocean must be anchored parallel to the road it transitions into');
      const roadSeams = await page.evaluate(value =>
        window.__arcaderacerTest.probeRoadSeams(value), entry.endStation + 800);
      assert.equal(roadSeams.stationGaps.length, 0,
        'all road tiles remain contiguous through the City-to-Coast turn');
      assert.ok(roadSeams.maxSeamGap < 0.05,
        'adjacent road tile edges meet without visible gaps through the turn');
      assert.equal(roadSeams.hiddenRoadTiles.length, 0,
        'no road tile is hidden during an Endless geographic transition');
    }
  }
  assert.deepEqual([...verifiedEnvironments].sort(),
    ['city', 'coast', 'desert', 'forest', 'snow'],
    'the full Endless route must activate all five visual environments');
  // Exercise Bump & Jump at a desktop resolution with the Forest selected.
  // This makes the heaviest gameplay mode the integration check for the denser canopy.
  await page.setViewportSize({ width: 1920, height: 1080 });
  await page.reload({ waitUntil: 'domcontentloaded' });
  await page.waitForFunction(() => {
    const loading = document.getElementById('loading');
    return loading && getComputedStyle(loading).display === 'none';
  }, null, { timeout: 20000 });
  const desktopBumpPreparationStartedAt = performance.now();
  await page.locator('#bump-jump-button').click();
  await page.waitForSelector('#location-screen:not(.hidden)', { timeout: 10000 });
  await page.locator('#location-forest').click();
  await page.waitForFunction(() => {
    const start = document.getElementById('location-start');
    return start && !start.disabled && start.textContent === 'START BUMP & JUMP';
  }, null, { timeout: 15000 });
  console.log('Bump & Jump preparation before Start: ' +
    (performance.now() - desktopBumpPreparationStartedAt).toFixed(1) + ' ms at 1920x1080.');
  assert.equal(await page.locator('#location-vehicle-name').textContent(), 'IROC',
    'Bump & Jump preparation should use the same selected vehicle');
  assert.equal(await page.locator('#difficulty').inputValue(), 'NORMAL',
    'Bump & Jump preparation should expose the shared difficulty selector');
  await page.locator('#location-start').click();
  await page.waitForFunction(() => {
    const location = document.getElementById('location-screen');
    const difficulty = document.getElementById('bump-jump-difficulty');
    return location?.classList.contains('hidden') && difficulty?.dataset.stage === '1';
  }, null, { timeout: 15000 });
  await page.waitForSelector('#bump-jump-tutorial:not(.hidden)', { timeout: 5000 });
  assert.equal(await page.locator('#bump-jump-tutorial-tag').textContent(), 'BUMP',
    'first-time Bump & Jump should begin with one focused bump instruction');

  const forestMountainState = await page.evaluate(async () => {
    const track = await import('/src/track.js');
    const path = track.getBumpJumpMountainPath();
    let maximumGrade = 0;
    if (path) {
      for (let z = 0; z <= 6000; z += 10) {
        maximumGrade = Math.max(maximumGrade, Math.abs(path.sampleGrade(z)));
      }
    }
    return {
      active: !!path,
      elevationDelta: track.roadY(1500) - track.roadYBase(1500),
      maximumGrade
    };
  });
  assert.equal(forestMountainState.active, true,
    'the actual Bump & Jump Forest session should activate its dedicated mountain profile');
  assert.ok(forestMountainState.elevationDelta > 5,
    'the live Forest road should visibly rise above its legacy rolling baseline');
  assert.ok(forestMountainState.maximumGrade >= 0.05 &&
    forestMountainState.maximumGrade <= 0.15,
  'the live Forest mountain profile should remain within its designed 5–15% grade range');
  await page.screenshot({ path: 'artifacts/bump-jump-forest-preview.png' });
  const desktopForestState = await page.evaluate(() => {
    const canvas = document.querySelector('#game canvas');
    const rect = canvas.getBoundingClientRect();
    return {
      width: window.innerWidth,
      height: window.innerHeight,
      canvasWidth: rect.width,
      canvasHeight: rect.height
    };
  });
  assert.equal(desktopForestState.width, 1920,
    'Bump & Jump Forest integration should run at a desktop-width viewport');
  assert.equal(desktopForestState.height, 1080,
    'Bump & Jump Forest integration should run at a full-HD viewport');
  assert.equal(desktopForestState.canvasWidth, 1920,
    'the game canvas should fill the full desktop viewport width');
  assert.equal(desktopForestState.canvasHeight, 1080,
    'the game canvas should fill the full desktop viewport height');
  assert.equal(await page.locator('#fps-indicator').count(), 0,
    'production Forest gameplay must not display the temporary FPS overlay');

  await page.setViewportSize({ width: 390, height: 844 });
  await page.reload({ waitUntil: 'domcontentloaded' });
  await page.waitForFunction(() => {
    const loading = document.getElementById('loading');
    return loading && getComputedStyle(loading).display === 'none';
  }, null, { timeout: 20000 });
  const mobileLayout = await page.evaluate(() => ({
    modes: document.querySelectorAll('.mode-tile').length,
    viewportWidth: window.innerWidth,
    documentWidth: document.documentElement.scrollWidth,
    titleScrollHeight: document.querySelector('#start .title-layout')?.scrollHeight || 0,
    titleClientHeight: document.querySelector('#start .title-layout')?.clientHeight || 0,
    visibleModeTiles: [...document.querySelectorAll('.mode-tile')].filter(el => {
      const r = el.getBoundingClientRect();
      return r.width > 0 && r.height > 0 && r.top >= 0 && r.bottom <= window.innerHeight;
    }).length
  }));
  assert.equal(mobileLayout.modes, 3, 'mobile title should retain all three mode choices');
  assert.ok(mobileLayout.documentWidth <= mobileLayout.viewportWidth,
    'mobile title should not create horizontal page overflow');
  assert.equal(mobileLayout.visibleModeTiles, 3,
    'all three mode choices should be visible together on a phone');
  assert.ok(mobileLayout.titleScrollHeight <= mobileLayout.titleClientHeight + 2,
    'mobile title content should fit without requiring menu scrolling');

  // Touch-first mobile pass through preparation, location selection, and Cup route review.
  const mobileBumpPreparationStartedAt = performance.now();
  await page.locator('#bump-jump-button').tap();
  await page.waitForSelector('#location-screen:not(.hidden)', { timeout: 10000 });
  const mobileLocation = await page.evaluate(() => ({
    viewport: window.innerWidth,
    document: document.documentElement.scrollWidth,
  }));
  assert.ok(mobileLocation.document <= mobileLocation.viewport,
    'mobile location preparation should not create horizontal page overflow');
  await page.locator('#location-snow').tap();
  assert.equal(await page.locator('#location-snow').getAttribute('aria-pressed'), 'true',
    'touch selection should update the selected environment state');
  await page.waitForFunction(() => {
    const start = document.getElementById('location-start');
    return start && !start.disabled && start.textContent === 'START BUMP & JUMP';
  }, null, { timeout: 15000 });
  console.log('Bump & Jump preparation before Start: ' +
    (performance.now() - mobileBumpPreparationStartedAt).toFixed(1) + ' ms at ' +
    await page.evaluate(() => window.innerWidth + 'x' + window.innerHeight) + '.');
  const bumpJumpModeStartAt = performance.now();
  await page.locator('#location-start').tap();
  await page.waitForSelector('#bump-jump-tutorial:not(.hidden)', { timeout: 10000 });
  console.log('Bump & Jump mode initialization to tutorial: ' +
    (performance.now() - bumpJumpModeStartAt).toFixed(1) + ' ms at ' +
    await page.evaluate(() => window.innerWidth + 'x' + window.innerHeight) + '.');
  await page.waitForFunction(() => {
    const audio = window.__arcaderacerTest.getAudioState();
    return audio.contextState === 'running' && audio.musicActive;
  }, null, { timeout: 15000 });
  const bumpJumpAudio = await page.evaluate(() => ({
    music: window.__arcaderacerTest.getAudioState(),
    effect: window.__arcaderacerTest.triggerSoundEffect()
  }));
  assert.equal(bumpJumpAudio.music.contextState, 'running',
    'Bump & Jump should keep Web Audio running after the mode starts');
  assert.equal(bumpJumpAudio.music.musicActive, true,
    'Bump & Jump should start its race soundtrack');
  assert.equal(bumpJumpAudio.effect.masterAvailable, true,
    'Bump & Jump sound effects should have an active audio output');
  const snowMountainState = await page.evaluate(async () => {
    const track = await import('/src/track.js');
    return {
      active: !!track.getBumpJumpMountainPath(),
      elevationDelta: track.roadY(1500) - track.roadYBase(1500)
    };
  });
  assert.equal(snowMountainState.active, false,
    'Bump & Jump Snow must not activate the Forest mountain provider');
  assert.ok(Math.abs(snowMountainState.elevationDelta) < 1e-8,
    'non-Forest Bump & Jump must retain its legacy elevation path');
  await page.waitForTimeout(300);
  assert.deepEqual(snowShaderErrors, [],
    'Snow airborne-flake and ground-drift shaders should compile in the real WebGL renderer');

  // Repeat the Forest mountain-road launch at a phone viewport.
  await page.reload({ waitUntil: 'domcontentloaded' });
  await page.waitForFunction(() => {
    const loading = document.getElementById('loading');
    return loading && getComputedStyle(loading).display === 'none';
  }, null, { timeout: 20000 });
  await page.locator('#bump-jump-button').tap();
  await page.waitForSelector('#location-screen:not(.hidden)', { timeout: 10000 });
  await page.locator('#location-forest').tap();
  await page.locator('#location-start').tap();
  await page.waitForSelector('#bump-jump-tutorial:not(.hidden)', { timeout: 10000 });
  const mobileForestMountain = await page.evaluate(async () => {
    const track = await import('/src/track.js');
    const path = track.getBumpJumpMountainPath();
    const canvas = document.querySelector('#game canvas');
    const rect = canvas.getBoundingClientRect();
    let maximumGrade = 0;
    if (path) {
      for (let z = 0; z <= 6000; z += 10) {
        maximumGrade = Math.max(maximumGrade, Math.abs(path.sampleGrade(z)));
      }
    }
    return {
      active: !!path,
      elevationDelta: track.roadY(1500) - track.roadYBase(1500),
      maximumGrade,
      canvasWidth: rect.width,
      canvasHeight: rect.height,
      viewportWidth: window.innerWidth,
      documentWidth: document.documentElement.scrollWidth
    };
  });
  assert.equal(mobileForestMountain.active, true,
    'Bump & Jump Forest should activate mountain elevation on a phone viewport');
  assert.ok(mobileForestMountain.elevationDelta > 5,
    'the mobile Forest road should use the mountain elevation profile');
  assert.ok(mobileForestMountain.maximumGrade >= 0.05 &&
    mobileForestMountain.maximumGrade <= 0.15,
  'mobile Forest grade sampling should remain within the design envelope');
  assert.equal(mobileForestMountain.canvasWidth, 390,
    'the mobile game canvas should fill the phone viewport width');
  assert.equal(mobileForestMountain.canvasHeight, 844,
    'the mobile game canvas should fill the phone viewport height');
  assert.ok(mobileForestMountain.documentWidth <= mobileForestMountain.viewportWidth,
    'mobile Forest Bump & Jump should not create horizontal page overflow');

  await page.reload({ waitUntil: 'domcontentloaded' });
  await page.waitForFunction(() => {
    const loading = document.getElementById('loading');
    return loading && getComputedStyle(loading).display === 'none';
  }, null, { timeout: 20000 });
  await page.locator('#start-button').tap();
  await page.waitForSelector('#cup-route-preview:not(.hidden)', { timeout: 10000 });
  const mobileCupRoute = await page.evaluate(() => {
    const cards = [...document.querySelectorAll('.cup-route-card')];
    return {
      viewport: window.innerWidth,
      document: document.documentElement.scrollWidth,
      cards: cards.length,
      actions: [...document.querySelectorAll('.cup-route-actions button')].map(button => ({
        width: button.getBoundingClientRect().width,
        height: button.getBoundingClientRect().height
      }))
    };
  });
  assert.ok(mobileCupRoute.document <= mobileCupRoute.viewport,
    'mobile Cup route review should not create horizontal page overflow');
  assert.equal(mobileCupRoute.cards, 3, 'mobile Cup route should show all three heat cards');
  assert.ok(mobileCupRoute.actions.every(button => button.width >= 44 && button.height >= 44),
    'mobile Cup route actions should retain touch-sized targets');
  await page.locator('#cup-route-back').tap();
  await page.waitForSelector('#start:not(.hidden)', { timeout: 5000 });

  // Verify the dense championship result remains horizontally contained and vertically reachable.
  await page.evaluate(async () => {
    const { ScreenManager } = await import('/src/ui/ScreenManager.js');
    const screens = new ScreenManager();
    const standings = [
      { id: 'player', name: 'YOU', total: 15 },
      ...Array.from({ length: 4 }, (_, i) => ({ id: 'r' + i, name: 'RIVAL ' + (i + 1), total: 12 - i * 3 }))
    ];
    const heats = [1, 2, 3].map(heat => ({
      heat,
      result: { order: standings.map((entry, i) => ({ id: entry.id, place: i + 1 })) },
      points: { player: 5 }
    }));
    screens.showFinalResult({ playerPlace: 1, standings, heats }, { best: 15, isNewBest: true });
  });
  const mobileResults = await page.evaluate(() => {
    const panel = document.querySelector('#results-screen .results-panel');
    return {
      viewport: window.innerWidth,
      document: document.documentElement.scrollWidth,
      panelWidth: panel.clientWidth,
      panelScrollWidth: panel.scrollWidth,
    };
  });
  assert.ok(mobileResults.document <= mobileResults.viewport,
    'mobile results should not create horizontal page overflow');
  assert.ok(mobileResults.panelScrollWidth <= mobileResults.panelWidth + 1,
    'Cup championship tables should fit the mobile results panel horizontally');
  await page.locator('#results-high-scores').scrollIntoViewIfNeeded();
  assert.equal(await page.locator('#results-high-scores').isVisible(), true,
    'mobile players should be able to reach the final results actions');

  const modeSwitch = await page.evaluate(() => Promise.race([
    window.__arcaderacerTest.runBumpJumpModeSwitchCheck(),
    new Promise((_, reject) => setTimeout(
      () => reject(new Error('Bump & Jump mode-switch QA exceeded its 60-second limit.')),
      60000
    ))
  ]));
  assert.equal(modeSwitch.environmentStates.length, 5,
    'Bump & Jump must initialize all five selectable environment compositions');
  for (const state of modeSwitch.environmentStates) {
    assert.equal(state.groupVisible, true,
      'Bump & Jump environment ' + state.environmentIndex + ' must display its scenery group');
    assert.ok(state.activeInstances > 0 || state.coastSurfaces > 0,
      'Bump & Jump environment ' + state.environmentIndex + ' must populate visible environment objects');
  }
  assert.equal(modeSwitch.cityState.environmentIndex, 3,
    'Bump & Jump City selection should activate the City scenery set');
  assert.equal(modeSwitch.cityState.groupVisible, true);
  assert.ok(modeSwitch.cityState.buildingInstances > 0 &&
    modeSwitch.cityState.buildingFamiliesVisible,
    'Bump & Jump City must populate and display its building instances: ' +
    JSON.stringify(modeSwitch.cityState));
  assert.ok(modeSwitch.resourceMemory, 'Mode switching should report renderer resource counts.');
  assert.ok(modeSwitch.resourceMemory.repeatGrowth.geometries <= 2,
    'A warmed Bump & Jump repeat should not keep allocating geometries: ' +
    JSON.stringify(modeSwitch.resourceMemory));
  assert.ok(modeSwitch.resourceMemory.repeatGrowth.textures <= 2,
    'A warmed Bump & Jump repeat should not keep allocating textures: ' +
    JSON.stringify(modeSwitch.resourceMemory));
  console.log('Renderer resource memory after mode sweep/repeat:', JSON.stringify(modeSwitch.resourceMemory));
  assert.equal(modeSwitch.endlessState.activeMode, 'ENDLESS');
  assert.equal(modeSwitch.endlessState.mode, 'running');
  assert.equal(modeSwitch.endlessState.routeSessionActive, true);
  assert.equal(modeSwitch.endlessState.frameTableActive, true,
    'Endless must start normally after exiting Bump & Jump');
  assert.equal(modeSwitch.cupState.activeMode, 'ELIMINATION_CUP');
  assert.equal(modeSwitch.cupState.mode, 'countdown');
  assert.equal(modeSwitch.cupState.heat, 1);
  assert.equal(modeSwitch.cupState.routeSessionActive, true);
  assert.equal(modeSwitch.cupState.frameTableActive, true,
    'Cup must start normally after exiting Bump & Jump and Endless');

  assert.deepEqual(pageErrors, [],
    'Cup, Endless and Bump & Jump should not report uncaught runtime errors');

  console.log('Browser smoke passed: renderer, full Cup progression, Coast turn, all six Endless environments, Bump & Jump City and cross-mode exits.');
} finally {
  if (browser) await browser.close();
  await new Promise(resolve => server.close(resolve));
}
