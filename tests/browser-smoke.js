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
  const pageErrors = [];
  const snowShaderErrors = [];
  page.on('pageerror', error => pageErrors.push(error.message));
  page.on('console', message => {
    if (/THREE\.WebGLProgram: Shader Error|GLSL.*error|shader.*compile/i.test(message.text())) {
      snowShaderErrors.push(message.text());
    }
  });

  await page.goto('http://127.0.0.1:' + address.port + '/', { waitUntil: 'domcontentloaded' });
  await page.waitForFunction(() => {
    const loading = document.getElementById('loading');
    return loading && getComputedStyle(loading).display === 'none';
  }, null, { timeout: 20000 });
  await page.waitForSelector('#start-button:visible', { timeout: 10000 });
  assert.ok(await page.locator('#game canvas').count() > 0,
    'the real browser should initialize the game renderer and canvas');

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
  await page.waitForFunction(() =>
    document.getElementById('start')?.classList.contains('hidden') &&
    document.getElementById('paused')?.classList.contains('hidden'),
    null, { timeout: 10000 });
  await page.waitForSelector('#mode-intro.show', { timeout: 5000 });
  assert.match(await page.locator('#mode-intro').textContent(), /MILE MARKERS ON THE ROAD FOR EXTRA TIME/,
    'first-time Endless entry should explain its time-extension loop without blocking play');
  await page.waitForFunction(() => document.getElementById('mode-intro')?.classList.contains('hidden'), null, { timeout: 7000 });

  // Exercise the actual Track + EnvironmentScenery integration at every
  // deterministic Endless transition boundary without simulating opponents.
  const transitionSmoke = await page.evaluate(async () => {
    const THREE = await import('/vendor/three.module.js');
    const { Track } = await import('/src/track.js');
    const { getActiveRoadPatternPath } = await import('/src/road/RoadPatternPath.js');
    const span = 3 * 1609.34;
    if (!getActiveRoadPatternPath()) throw new Error('Endless road-pattern path should be active for transition smoke testing');
    const scene = new THREE.Scene();
    const track = new Track(scene);
    track.setFixedEnvironment(null);
    const transitions = [];
    for (let boundaryIndex = 1; boundaryIndex <= 5; boundaryIndex++) {
      const boundary = boundaryIndex * span;
      const fromIndex = (boundaryIndex - 1) % 5;
      const toIndex = boundaryIndex % 5;
      track.reset(boundary - 640);
      track.update(boundary);
      const middle = track.environmentScenery.transitionState;
      const outgoingVisible = track.environmentScenery.getTransitionRoots(fromIndex).every(root => root.visible);
      const incomingVisible = track.environmentScenery.getTransitionRoots(toIndex).every(root => root.visible);
      if (!middle || middle.fromIndex !== fromIndex || middle.toIndex !== toIndex ||
          Math.abs(middle.progress - 0.5) > 1e-6 || !outgoingVisible || !incomingVisible) {
        throw new Error('Environment transition midpoint failed for ' + fromIndex + ' -> ' + toIndex);
      }
      track.update(boundary + 640);
      if (track.environmentScenery.transitionState !== null ||
          track.environmentScenery.getTransitionRoots(fromIndex).some(root => root.visible) ||
          track.environmentScenery.getTransitionRoots(toIndex).some(root => !root.visible)) {
        throw new Error('Environment transition completion failed for ' + fromIndex + ' -> ' + toIndex);
      }
      transitions.push(fromIndex + '->' + toIndex);
    }
    track.environmentScenery.dispose();
    return transitions;
  });
  assert.deepEqual(transitionSmoke, ['0->1', '1->2', '2->3', '3->4', '4->0'],
    'all five Endless environment handoffs should complete in the real browser');

  // Exercise the actual Coast → Desert geographic field, anchored coastline,
  // world-space landmarks, and automatic lifecycle release in WebGL browser context.
  const geographicJourneySmoke = await page.evaluate(async () => {
    const [THREE, trackModule, worldModule, configModule, pathModule] = await Promise.all([
      import('/vendor/three.module.js'),
      import('/src/track.js'),
      import('/src/world/WorldPlan.js'),
      import('/src/config.js'),
      import('/src/road/RoadPatternPath.js')
    ]);
    const activePath = pathModule.getActiveRoadPatternPath();
    if (!activePath) throw new Error('Endless road path must be active before geographic journey smoke testing');
    const { Track, roadX } = trackModule;
    const { WorldPlan } = worldModule;
    const { CONFIG } = configModule;
    const environmentSpan = 3 * CONFIG.GAME.GAME_UNITS_PER_MILE;
    const plan = new WorldPlan({
      seed: activePath.seed,
      environmentOrder: CONFIG.ENVIRONMENTS.map(environment => environment.prop),
      environmentSpan
    });
    const profile = plan.getTransitionAt(environmentSpan).profile;
    const startDistance = environmentSpan - profile.lengthMeters / 2;
    const endDistance = environmentSpan + profile.lengthMeters / 2;
    const shorelineX = roadX(startDistance) -
      (CONFIG.ROAD.BARRIER_CENTER + CONFIG.ROAD.BARRIER_THICKNESS / 2 + 0.12);
    const scene = new THREE.Scene();
    const track = new Track(scene);
    track.setFixedEnvironment(null);
    track.setGeographicJourney({
      worldPlan: plan, shorelineX, startDistance, endDistance, seed: activePath.seed
    });
    track.reset(0);
    track.update(startDistance);
    const entry = {
      activeEnvironment: track.environmentScenery.activeIndex,
      fieldActive: !!track.geographicField,
      coastVisible: track.environmentScenery.coastline.group.visible,
      desertCompositionVisible: track.environmentScenery.desertComposition.group.visible,
      landmarkCount: track.environmentScenery.geographicLandmarks.landmarks.size,
      landmarkRootVisible: track.environmentScenery.geographicLandmarks.root.visible,
      coastHorizonVisible: track.environmentScenery.horizonProfiles[0].visible,
      desertHorizonVisible: track.environmentScenery.horizonProfiles[1].visible,
      shorelineEntryError: Math.abs(track.geographicField.getShorelineX(startDistance) - shorelineX),
      geographicTerrainVisible: track.geographicGround.visible,
      legacyGroundHidden: !track.ground.visible,
      terrainVertexCount: track.geographicGround.geometry.attributes.position.count,
      terrainHasSpatialColors: !!track.geographicGround.geometry.attributes.color,
      baseGroundVertexCount: track.ground.geometry.attributes.position.count
    };
    track.update(endDistance + 1201);
    const afterCoastRecession = {
      fieldReleased: track.geographicField === null,
      planRetained: track.worldPlan === plan,
      coastHidden: !track.environmentScenery.coastline.group.visible,
      desertStillActive: track.environmentScenery.desertComposition.group.visible,
      geographicTerrainHidden: !track.geographicGround.visible,
      legacyGroundRestored: track.ground.visible,
      landmarksStillVisible: track.environmentScenery.geographicLandmarks.root.visible
    };
    track.update(endDistance + 2501);
    const afterLandmarkPass = !track.environmentScenery.geographicLandmarks.root.visible;
    track.environmentScenery.dispose();
    return {
      entry, afterCoastRecession, afterLandmarkPass,
      routeOffsets: [
        plan.getRouteOffsetAt(startDistance),
        plan.getRouteOffsetAt((startDistance + endDistance) * 0.5),
        plan.getRouteOffsetAt(endDistance)
      ]
    };
  });
  assert.equal(geographicJourneySmoke.entry.activeEnvironment, 1,
    'the Coast → Desert corridor should enter the destination scenery profile');
  assert.equal(geographicJourneySmoke.entry.fieldActive, true,
    'the geographic field should be active during the first transition');
  assert.equal(geographicJourneySmoke.entry.coastVisible, true,
    'the anchored outgoing coastline should remain visible during the journey');
  assert.equal(geographicJourneySmoke.entry.desertCompositionVisible, true,
    'the destination composition should be introduced during the journey');
  assert.equal(geographicJourneySmoke.entry.landmarkCount, 3,
    'the transition should create its three catalog-driven world landmarks');
  assert.equal(geographicJourneySmoke.entry.landmarkRootVisible, true);
  assert.equal(geographicJourneySmoke.entry.coastHorizonVisible, true);
  assert.equal(geographicJourneySmoke.entry.desertHorizonVisible, true,
    'the destination horizon should emerge behind the receding coastal horizon');
  assert.ok(geographicJourneySmoke.entry.shorelineEntryError < 1e-6,
    'the coastline should align exactly with the shared shoreline field at journey entry');
  assert.equal(geographicJourneySmoke.entry.geographicTerrainVisible, true);
  assert.equal(geographicJourneySmoke.entry.legacyGroundHidden, true);
  assert.ok(geographicJourneySmoke.entry.terrainVertexCount > 8000 &&
    geographicJourneySmoke.entry.terrainHasSpatialColors &&
    geographicJourneySmoke.entry.baseGroundVertexCount < 300,
  'the geographic terrain should use a subdivided, spatially colored ground surface');
  assert.deepEqual(geographicJourneySmoke.routeOffsets.map(value => Math.round(value)),
    [0, 90, 180], 'the inland route sweep should be smooth and return to its designed end offset');
  assert.deepEqual(geographicJourneySmoke.afterCoastRecession, {
    fieldReleased: true, planRetained: true, coastHidden: true,
    desertStillActive: true, geographicTerrainHidden: true,
    legacyGroundRestored: true, landmarksStillVisible: true
  }, 'the coastline field should release only after receding while the destination and landmarks persist');
  assert.equal(geographicJourneySmoke.afterLandmarkPass, true,
    'world-space landmarks should retire after the player has passed them');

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
  ], () => {}, () => window.__resultActions.push('cup-menu')));
  await page.waitForSelector('#cup-screen:not(.hidden)', { timeout: 5000 });
  assert.equal(await page.locator('#cup-screen-menu').isVisible(), true,
    'Cup heat results should expose a direct Main Menu action');
  assert.equal(await page.locator('#cup-screen-content th').count(), 5,
    'Cup heat results should combine finish order, heat points and cumulative points');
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
  await page.locator('#cup-route-start').click();
  await page.waitForSelector('#cup-countdown:not(.hidden)', { timeout: 20000 });
  assert.match(await page.locator('#cup-countdown-tip').textContent(), /PLACE HIGH IN EACH HEAT/,
    'first-time Cup countdown should explain the championship objective');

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
  // Exercise Bump & Jump at a desktop resolution with the Forest selected.
  // This makes the heaviest gameplay mode the integration check for the denser canopy.
  await page.setViewportSize({ width: 1920, height: 1080 });
  await page.reload({ waitUntil: 'domcontentloaded' });
  await page.waitForFunction(() => {
    const loading = document.getElementById('loading');
    return loading && getComputedStyle(loading).display === 'none';
  }, null, { timeout: 20000 });
  await page.locator('#bump-jump-button').click();
  await page.waitForSelector('#location-screen:not(.hidden)', { timeout: 10000 });
  await page.locator('#location-forest').click();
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
  await page.locator('#location-start').tap();
  await page.waitForSelector('#bump-jump-tutorial:not(.hidden)', { timeout: 10000 });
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

  assert.deepEqual(pageErrors, [],
    'Cup, Endless and Bump & Jump should not report uncaught runtime errors');

  console.log('Browser smoke passed: renderer initialized and Cup, Endless and Bump & Jump launched without uncaught runtime errors.');
} finally {
  if (browser) await browser.close();
  await new Promise(resolve => server.close(resolve));
}
