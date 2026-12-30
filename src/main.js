import { getMenuControls, moveMenuFocus, activateMenuControl, isTextEntryTarget, focusFirstControl, trapMenuTab } from './ui/Navigation.js';

// Electron's legacy file:// origin uses a separate localStorage namespace.
// The desktop host passes its existing key/value pairs on the first secure-origin
// launch. Restore only missing keys so current values are never overwritten.
function restoreLegacyStorageFromLaunchUrl() {
  if (location.protocol !== 'arcaderacer:') return;
  const encoded = new URLSearchParams(location.search).get('legacyStorage');
  if (!encoded) return;
  try {
    let base64 = encoded.replace(/-/g, '+').replace(/_/g, '/');
    base64 += '='.repeat((4 - base64.length % 4) % 4);
    const binary = atob(base64);
    const bytes = Uint8Array.from(binary, character => character.charCodeAt(0));
    const entries = JSON.parse(new TextDecoder().decode(bytes));
    if (Array.isArray(entries)) {
      for (const pair of entries) {
        if (!Array.isArray(pair) || typeof pair[0] !== 'string' || typeof pair[1] !== 'string') continue;
        if (localStorage.getItem(pair[0]) === null) localStorage.setItem(pair[0], pair[1]);
      }
    }
    history.replaceState(null, '', location.pathname);
  } catch (error) {
    console.warn('Legacy local saves could not be migrated:', error);
  }
}
restoreLegacyStorageFromLaunchUrl();

async function boot() {
  // Update the service worker before loading modules so a previous cache cannot
  // keep an older game build active after a GitHub Pages deployment.
  if ('serviceWorker' in navigator && location.protocol !== 'file:') {
    try {
      const registration = await navigator.serviceWorker.register('./service-worker.js', {
        updateViaCache: 'none'
      });
      await registration.update();
      const updatedWorker = registration.installing || registration.waiting;
      if (updatedWorker) {
        await new Promise(resolve => {
          if (updatedWorker.state === 'activated' || updatedWorker.state === 'redundant') {
            resolve();
            return;
          }
          updatedWorker.addEventListener('statechange', () => {
            if (updatedWorker.state === 'activated' || updatedWorker.state === 'redundant') resolve();
          });
        });
      }
      await navigator.serviceWorker.ready;
    } catch (error) {
      console.warn('Offline cache unavailable:', error);
    }
  }

  const [{ GameRenderer }, { Input }, { HUD }, { Game }, { CONFIG }, { VehicleShowcase }, { HighScoresController }, vehicleCatalog] = await Promise.all([
    import('./renderer.js'),
    import('./input.js'),
    import('./hud.js'),
    import('./game.js'),
    import('./config.js'),
    import('./ui/VehicleShowcase.js'),
    import('./high-scores/HighScoresController.js'),
    import('./vehicles/VehicleCatalog.js')
  ]);

  const container = document.getElementById('game');
  const renderer = new GameRenderer(container);
  const hud = new HUD();
  const input = new Input();
  const game = new Game(renderer, hud, input);
  // A deliberately gated integration hook lets Playwright exercise the real
  // Cup result -> Next Heat -> new route-session lifecycle without simulating
  // NPC gameplay or exposing test controls in normal play.
  if (new URLSearchParams(location.search).get('qa') === '1') {
    let qaRouteSession = null;
    let qaRouteStation = 0;
    const advanceRouteWindowTo = station => {
      const session = game.routeSession;
      if (!session || !Number.isFinite(station) || station < 0) {
        throw new Error('Route QA probe requires an active route and non-negative station.');
      }
      if (session !== qaRouteSession) {
        qaRouteSession = session;
        qaRouteStation = 0;
      }
      if (station < qaRouteStation) {
        throw new Error('Route QA probes must advance in ascending station order.');
      }
      const stepMeters = Math.max(100, Math.min(300, session.config.activeBehindMeters / 2));
      let guard = 0;
      while (qaRouteStation < station && guard++ < 1000) {
        const nextStation = Math.min(station, qaRouteStation + stepMeters);
        game.advanceRouteWindow(nextStation);
        // Advance the actual track lifecycle too, so scenery pools recycle
        // before a theme change realigns them to the next frame window.
        game.track.update(nextStation);
        qaRouteStation = nextStation;
      }
      game.advanceRouteWindow(station);
      const targetEnd = station + session.config.activeAheadMeters;
      if (session.frameTable.endStation < targetEnd) {
        throw new Error('Route QA probe could not advance the frame window to its target station.');
      }
    };
    window.__arcaderacerTest = {
      beginRouteAudit() {
        if (!game.routeSession) throw new Error('Route audit requires an active route session.');
        // Freeze the simulation clock while QA advances the real track and
        // scenery lifecycle in controlled, forward-only steps.
        game.mode = 'paused';
        qaRouteSession = game.routeSession;
        qaRouteStation = Math.max(0, game.track.distance || 0);
      },
      completeCupHeat() {
        if (game.activeMode !== 'ELIMINATION_CUP' || !game.cup) {
          throw new Error('Cup integration hook requires an active Cup.');
        }
        const result = {
          heat: game.heatNumber,
          winnerId: 'player',
          order: [...game.cup.racers]
            .sort((a, b) => Number(b.isPlayer) - Number(a.isPlayer))
            .map((racer, index) => ({
              id: racer.id, name: racer.name, place: index + 1,
              cause: index === 0 ? 'WIN' : 'OUT', marker: 1
            }))
        };
        game.recordHeatResult(result);
        game.showWin();
      },
      getAudioState() {
        return {
          contextState: game.audio.context?.state ?? null,
          musicActive: game.audio.musicActive,
          currentTrackKey: game.audio.currentTrack?.key ?? null,
          muted: game.audio.muted
        };
      },
      triggerSoundEffect() {
        game.audio.ui();
        return {
          contextState: game.audio.context?.state ?? null,
          masterAvailable: !!game.audio.master
        };
      },
      getCupState() {
        return {
          mode: game.mode,
          heat: game.heatNumber,
          environmentId: game.routeSession?.config?.environmentSchedule?.[0]?.environmentId ?? null
        };
      },
      getRouteSchedule() {
        return game.routeSession?.config?.environmentSchedule?.map(entry => ({
          startStation: entry.startStation,
          endStation: entry.endStation,
          environmentId: entry.environmentId,
          experienceProfileId: entry.experienceProfileId ?? null
        })) ?? [];
      },
      async runBumpJumpModeSwitchCheck() {
        const environmentStates = [];
        for (let environmentIndex = 0; environmentIndex < 5; environmentIndex++) {
          game.returnToTitle();
          game.setSelectedEnvironment(environmentIndex);
          await game.start('BUMP_JUMP');
          const scenery = game.track.environmentScenery;
          const environment = scenery.environments[environmentIndex];
          const countActiveInstances = group => {
            let active = 0;
            group.traverse(object => {
              if (!object.isInstancedMesh || !object.visible) return;
              const matrices = object.instanceMatrix.array;
              for (let index = 0; index < object.count; index++) {
                const offset = index * 16;
                // Pooled instances use a tiny scale and a far-below-world Y
                // sentinel when hidden. Counting translation magnitude alone
                // falsely reports those hidden slots as loaded scenery.
                const scaleX = Math.hypot(matrices[offset], matrices[offset + 1], matrices[offset + 2]);
                const scaleY = Math.hypot(matrices[offset + 4], matrices[offset + 5], matrices[offset + 6]);
                const scaleZ = Math.hypot(matrices[offset + 8], matrices[offset + 9], matrices[offset + 10]);
                if (matrices[offset + 13] > -5000 &&
                    Math.max(scaleX, scaleY, scaleZ) > 0.01) active++;
              }
            });
            return active;
          };
          const composition = [
            scenery.coastline.group,
            scenery.desertComposition.group,
            scenery.forestComposition.group,
            environment.group,
            scenery.snowComposition.group
          ][environmentIndex];
          environmentStates.push({
            environmentIndex,
            groupVisible: composition.visible,
            activeInstances: countActiveInstances(composition),
            coastSurfaces: environmentIndex === 0
              ? Number(scenery.coastline.beach.geometry.getAttribute('position').count > 0) +
                Number(scenery.coastline.ocean.geometry.getAttribute('position').count > 0) : 0,
            cityBuildingInstances: environmentIndex === 3
              ? environment.cityBlocks.familyMeshes.reduce((sum, family) => sum + family.mesh.count, 0) : 0,
            buildingFamiliesVisible: environmentIndex === 3
              ? environment.cityBlocks.familyMeshes.every(family => family.mesh.visible) : null
          });
        }
        const cityState = {
          ...environmentStates[3],
          buildingInstances: environmentStates[3].cityBuildingInstances
        };
        const readRendererMemory = () => {
          const memory = renderer.renderer?.info?.memory;
          if (!memory) throw new Error('Three.js renderer memory statistics are unavailable.');
          return {
            geometries: memory.geometries,
            textures: memory.textures
          };
        };
        const waitForRenderedFrames = async () => {
          await Promise.race([
            new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve))),
            new Promise(resolve => setTimeout(resolve, 250))
          ]);
        };
        await waitForRenderedFrames();
        const afterEnvironmentSweep = readRendererMemory();
        game.endBumpJump('CRASH');
        game.returnToTitle();
        await waitForRenderedFrames();
        game.setSelectedEnvironment(0);
        await game.start('BUMP_JUMP');
        await waitForRenderedFrames();
        const afterWarmRepeat = readRendererMemory();
        const repeatGrowth = {
          geometries: afterWarmRepeat.geometries - afterEnvironmentSweep.geometries,
          textures: afterWarmRepeat.textures - afterEnvironmentSweep.textures
        };
        game.endBumpJump('CRASH');
        game.returnToTitle();
        await game.start('ENDLESS');
        const endlessState = {
          activeMode: game.activeMode,
          mode: game.mode,
          routeSessionActive: !!game.routeSession,
          frameTableActive: !!game.routeSession?.frameTable
        };
        game.returnToTitle();
        await game.start('ELIMINATION_CUP');
        const cupState = {
          activeMode: game.activeMode,
          mode: game.mode,
          heat: game.heatNumber,
          routeSessionActive: !!game.routeSession,
          frameTableActive: !!game.routeSession?.frameTable
        };
        return { environmentStates, cityState, endlessState, cupState, resourceMemory: { afterEnvironmentSweep, afterWarmRepeat, repeatGrowth } };
      },
      probeEnvironmentAt(station) {
        if (!game.routeSession || !Number.isFinite(station)) {
          throw new Error('Environment probe requires an active route and finite station.');
        }
        advanceRouteWindowTo(station);
        game.track.update(station);
        const environmentId = game.routeSession.getEnvironmentIdAt(station);
        const index = { coast: 0, desert: 1, forest: 2, city: 3, snow: 4 }[environmentId];
        const scenery = game.track.environmentScenery;
        const region = game.routeSession.getGeographicRegionAt(station, {});
        let coastWaterClearance = null;
        let coastOceanWidth = null;
        let coastOceanAheadMeters = null;
        if (environmentId === 'coast') {
          const anchor = scenery.coastline.worldAnchor;
          const positions = scenery.coastline.ocean.geometry.getAttribute('position');
          let minOceanLateral = Infinity;
          let maxOceanLateral = -Infinity;
          let maxOceanStation = -Infinity;
          for (let vertex = 0; vertex < positions.count; vertex++) {
            const x = positions.getX(vertex), z = positions.getZ(vertex);
            const lateral = (x - anchor.x) * anchor.lateralX +
              (z - anchor.z) * anchor.lateralZ;
            const along = (x - anchor.x) * anchor.tangentX +
              (z - anchor.z) * anchor.tangentZ;
            minOceanLateral = Math.min(minOceanLateral, lateral);
            maxOceanLateral = Math.max(maxOceanLateral, lateral);
            maxOceanStation = Math.max(maxOceanStation, anchor.station + along);
          }
          coastOceanWidth = maxOceanLateral - minOceanLateral;
          coastOceanAheadMeters = maxOceanStation - station;
          const profile = game.routeSession.config.crossSectionProfile;
          const coastEntry = game.routeSession.config.environmentSchedule.find(
            entry => entry.environmentId === 'coast'
          );
          const cycleOffset = game.routeSession.config.repeatEnvironmentSchedule
            ? anchor.cycleIndex * game.routeSession.config.cycleLength : 0;
          const coastStart = Math.max(0, cycleOffset + coastEntry.startStation -
            game.routeSession.config.transitionDistance);
          const coastEnd = cycleOffset + coastEntry.endStation +
            game.routeSession.config.transitionDistance;
          let minWaterStation = Infinity;
          let maxWaterStation = -Infinity;
          let maxWaterY = -Infinity;
          for (let vertex = 0; vertex < positions.count; vertex++) {
            const x = positions.getX(vertex), y = positions.getY(vertex), z = positions.getZ(vertex);
            const along = (x - anchor.x) * anchor.tangentX + (z - anchor.z) * anchor.tangentZ;
            const waterStation = anchor.station + along;
            if (waterStation < coastStart || waterStation > coastEnd) continue;
            minWaterStation = Math.min(minWaterStation, waterStation);
            maxWaterStation = Math.max(maxWaterStation, waterStation);
            maxWaterY = Math.max(maxWaterY, y);
          }
          let minRoadBottomY = Infinity;
          const sampleStep = Math.max(4, game.routeSession.config.sampleStepMeters);
          // Only compare water against the road span that is both visible and
          // represented by the active frame table. The recycled ocean mesh can
          // extend well beyond the current route window in either direction.
          const visibleRoadStart = Math.max(
            0, minWaterStation, station - CONFIG.ROAD.FOG_FAR,
            game.routeSession.frameTable.startStation
          );
          const visibleRoadEnd = Math.min(
            maxWaterStation, station + CONFIG.ROAD.FOG_FAR,
            game.routeSession.frameTable.endStation
          );
          for (let sampleStation = visibleRoadStart;
            sampleStation <= visibleRoadEnd; sampleStation += sampleStep) {
            const edge = game.routeSession.sampleRoadSurface(
              sampleStation, -profile.roadWidth / 2, {}
            );
            const roadBottomY = edge.y - edge.upY * profile.surfaceThickness / 2;
            minRoadBottomY = Math.min(minRoadBottomY, roadBottomY);
          }
          coastWaterClearance = Number.isFinite(minRoadBottomY) && Number.isFinite(maxWaterY)
            ? minRoadBottomY - maxWaterY : Number.NEGATIVE_INFINITY;
        }
        return {
          environmentId,
          affinity: region.compositionAffinity?.[environmentId] ?? 0,
          coastWaterClearance,
          coastOceanWidth,
          coastOceanAheadMeters,
          coastOceanVisibilityHorizon: CONFIG.ROAD.FOG_FAR,
          horizonVisible: scenery.horizonProfiles[index]?.visible ?? false,
          horizonChildCount: scenery.horizonProfiles[index]?.children?.length ?? 0,
          themeIndex: game.track.theme,
          terrainVisible: game.track.segments.some(segment => segment.terrain?.visible),
          compositionVisible: environmentId === 'desert'
            ? scenery.desertComposition.group.visible
            : environmentId === 'forest'
              ? scenery.forestComposition.group.visible
              : environmentId === 'snow'
                ? scenery.snowComposition.group.visible
                : environmentId === 'city'
                  ? scenery.environments[3].cityBlocks.familyMeshes.some(family => family.mesh.visible)
                  : scenery.coastline.ocean.visible
        };
      },
      probeRoadSeams(station) {
        if (!game.routeSession || !Number.isFinite(station)) {
          throw new Error('Road seam probe requires an active route and finite station.');
        }
        advanceRouteWindowTo(station);
        game.track.update(station);
        const segments = [...game.track.segments].sort((a, b) => a.start - b.start);
        const gaps = [];
        const expectedSegmentLength = segments.length > 1
          ? segments[1].start - segments[0].start : 0;
        const worldVertex = (mesh, positions, index) => {
          mesh.updateWorldMatrix(true, false);
          const x = positions.getX(index), y = positions.getY(index), z = positions.getZ(index);
          const e = mesh.matrixWorld.elements;
          return {
            x: e[0] * x + e[4] * y + e[8] * z + e[12],
            y: e[1] * x + e[5] * y + e[9] * z + e[13],
            z: e[2] * x + e[6] * y + e[10] * z + e[14]
          };
        };
        for (let index = 0; index < segments.length - 1; index++) {
          const current = segments[index];
          const next = segments[index + 1];
          const gap = next.start - (current.start + expectedSegmentLength);
          if (Math.abs(gap) > 1e-5) {
            gaps.push({ start: current.start, nextStart: next.start, stationGap: gap });
            continue;
          }
          const currentPositions = current.roadMesh.geometry.attributes.position;
          const nextPositions = next.roadMesh.geometry.attributes.position;
          const lastRow = currentPositions.count - 4;
          for (const edge of [0, 1]) {
            const end = worldVertex(current.roadMesh, currentPositions, lastRow + edge);
            const begin = worldVertex(next.roadMesh, nextPositions, edge);
            const dx = end.x - begin.x, dy = end.y - begin.y, dz = end.z - begin.z;
            gaps.push({ start: current.start, edgeGap: Math.hypot(dx, dy, dz) });
          }
        }
        return {
          maxSeamGap: Math.max(0, ...gaps.map(entry => entry.edgeGap || 0)),
          stationGaps: gaps.filter(entry => entry.stationGap !== undefined),
          hiddenRoadTiles: segments.filter(segment => !segment.roadMesh.visible).map(segment => segment.start)
        };
      },
      probeRouteGeometry(station) {
        if (!game.routeSession || !Number.isFinite(station)) {
          throw new Error('Route geometry probe requires an active route and finite station.');
        }
        advanceRouteWindowTo(station);
        game.track.updateHorizonAnchor(station);
        game.track.environmentScenery.updateCoastline(station, true);
        const frame = game.routeSession.sampleFrame(station, {});
        const q = game.track.horizon.quaternion;
        const forward = {
          x: 2 * (q.x * q.z + q.w * q.y),
          y: 2 * (q.y * q.z - q.w * q.x),
          z: 1 - 2 * (q.x * q.x + q.y * q.y)
        };
        const anchor = game.track.environmentScenery.coastline.worldAnchor;
        const anchorPrevious = anchor
          ? game.routeSession.samplePosition(Math.max(0, anchor.station - 3), {}) : null;
        const anchorNext = anchor
          ? game.routeSession.samplePosition(anchor.station + 3, {}) : null;
        const anchorDx = anchorNext && anchorPrevious
          ? anchorNext.x - anchorPrevious.x : 0;
        const anchorDz = anchorNext && anchorPrevious
          ? anchorNext.z - anchorPrevious.z : 0;
        const anchorLength = Math.hypot(anchorDx, anchorDz);
        const anchorDot = anchor && anchorLength > 1e-6
          ? anchor.tangentX * anchorDx / anchorLength +
            anchor.tangentZ * anchorDz / anchorLength
          : null;
        return {
          heading: frame.heading,
          horizonHeading: Math.atan2(forward.x, forward.z),
          horizonAlignment: forward.x * frame.tangentX +
            forward.y * frame.tangentY + forward.z * frame.tangentZ,
          coastAnchorAlignment: anchorDot,
          coastAnchorStation: anchor?.station ?? null
        };
      }
    };
  }
  // Keep listening until the browser has unlocked audio. The first gesture can
  // occur on a non-title screen (or during a transition), so a one-shot listener
  // can otherwise be consumed before the menu soundtrack is allowed to start.
  const unlockTitleMusic = () => {
    if (game.mode !== 'start') return;
    game.audio.start()
      .then(() => {
        if (game.mode === 'start') game.audio.startMenuMusic();
      })
      .catch(error => console.warn('Title music could not be unlocked:', error));
  };
  window.addEventListener('pointerdown', unlockTitleMusic, { capture: true });
  window.addEventListener('keydown', unlockTitleMusic, { capture: true });
  const highScores = new HighScoresController();
  game.onRunEnd = run => highScores.offerRun(run);
  highScores.onRunStatusChange = status => hud.setLeaderboardStatus(status);
  // Load the three independent global boards before the first run can finish.
  void highScores.refresh();
  const $ = id => document.getElementById(id);
  const { VEHICLE_CATALOG, getSelectedVehicleId, getSelectedPaintIndex } = vehicleCatalog;
  function updateVehicleSummary() {
    const id = getSelectedVehicleId();
    const vehicle = VEHICLE_CATALOG.find(entry => entry.id === id) || VEHICLE_CATALOG[0];
    const paint = vehicle.paints[getSelectedPaintIndex(vehicle.id)] || vehicle.paints[0];
    $('location-vehicle-name').textContent = vehicle.name;
    $('location-vehicle-paint').textContent = paint.name;
  }
  const showcase = new VehicleShowcase(renderer, (id, paintIndex) => {
    const applied = game.setPlayerVehicle(id, paintIndex);
    if (applied !== false) updateVehicleSummary();
    return applied;
  });
  updateVehicleSummary();
  renderer.setShowcase(showcase);
  const qualitySelect = $('graphics-quality');
  const qualityDescription = $('quality-description');
  const qualityDescriptions = {
    AUTO: 'Automatically adjusts render resolution to maintain smooth performance.',
    HIGH: 'Uses full render resolution. Best image quality; may reduce frame rate on older phones.',
    LOW: 'Uses reduced render resolution to prioritize frame rate and battery efficiency.'
  };
  let savedQuality = 'AUTO';
  try {
    const storedQuality = localStorage.getItem('neon-run-quality');
    if (['AUTO', 'HIGH', 'LOW'].includes(storedQuality)) savedQuality = storedQuality;
  } catch {}
  renderer.setQuality(savedQuality);
  document.documentElement.classList.toggle('low-quality', savedQuality === 'LOW');
  qualitySelect.value = savedQuality;
  qualityDescription.textContent = qualityDescriptions[savedQuality];
  const lockedInToggle = $('locked-in-toggle');
  const reducedMotionToggle = $('reduced-motion-toggle');
  lockedInToggle.checked = game.lockedInEnabled;
  reducedMotionToggle.checked = game.reducedMotion;
  game.setReducedMotion(game.reducedMotion);
  lockedInToggle.addEventListener('change', () => game.setLockedInEnabled(lockedInToggle.checked));
  reducedMotionToggle.addEventListener('change', () => game.setReducedMotion(reducedMotionToggle.checked));
  $('loading').style.display = 'none';
  $('start-button').focus?.({ preventScroll: true });

  const controllerHint = $('controller-hint');
  const controllerStatus = $('controller-status');
  const pauseControllerName = $('pause-controller-name');
  const pauseNotice = $('pause-notice');

  function updateControllerStatus(info = input.getControllerInfo()) {
    if (!controllerHint || !controllerStatus) return;
    if (!info.supported) {
      controllerHint.classList.remove('hidden');
      controllerStatus.classList.remove('hidden');
      controllerStatus.textContent = 'GAMEPAD API UNAVAILABLE IN THIS BROWSER';
      return;
    }
    if (info.pollError) {
      controllerStatus.classList.remove('hidden');
      controllerStatus.textContent = 'GAMEPAD API ERROR · ' + info.pollError.name;
      return;
    }
    controllerHint.classList.toggle('hidden', info.connectedCount > 0);
    if (info.connectedCount > 0) {
      controllerStatus.classList.remove('hidden');
      if (info.needsSetup) {
        controllerStatus.textContent = 'CONTROLLER DETECTED · GUIDED SETUP REQUIRED';
      } else if (info.active) {
        controllerStatus.textContent = 'ACTIVE CONTROLLER · ' + (info.name || 'GAMEPAD');
      } else {
        controllerStatus.textContent = 'CONTROLLER DETECTED · PRESS ANY BUTTON';
      }
    } else {
      controllerStatus.classList.add('hidden');
      controllerStatus.textContent = '';
    }
    if (pauseControllerName) {
      pauseControllerName.textContent = info.active
        ? 'CONTROLLER · ' + (info.name || 'GAMEPAD')
        : '';
      pauseControllerName.classList.toggle('hidden', !info.active);
    }
  }

  input.onControllerStatusChange = updateControllerStatus;
  input.onInputMethodChange = method => {
    container.classList.toggle('controller-active', method === 'controller');
  };
  input.onControllerDisconnect = info => {
    container.classList.remove('controller-active');
    if (game.mode === 'running') {
      pauseNotice.textContent = 'Controller disconnected. Tap Resume or press a button on a connected controller to continue.';
      game.pause();
      $('resume').focus?.({ preventScroll: true });
    }
  };

  function resumeGame() {
    if (game.mode !== 'paused') return;
    game.resume();
    last = performance.now();
    accumulator = 0;
  }

  function quitToMainMenu() {
    if (game.mode !== 'paused') return;
    pauseNotice.textContent = '';
    game.returnToTitle();
    last = performance.now();
    accumulator = 0;
    $('start-button').focus?.({ preventScroll: true });
  }

  function activeScreen() {
    return [...document.querySelectorAll('.screen')].find(screen =>
      !screen.classList.contains('hidden')
    ) || null;
  }

  function visibleMenuItems(screen) {
    return getMenuControls(screen);
  }

  function navigateMenu(direction) {
    return moveMenuFocus(activeScreen(), direction, document.activeElement);
  }

  function confirmMenu() {
    if (!input.userGestureReady) return;
    const screen = activeScreen();
    const items = visibleMenuItems(screen);
    if (!items.length) return;
    let target = items.includes(document.activeElement) ? document.activeElement : null;
    if (!target) {
      target = items[0];
      target.focus?.({ preventScroll: true });
    }
    activateMenuControl(target);
  }

  function backMenu() {
    if (!input.userGestureReady) return;
    if (!$('controller-test').classList.contains('hidden')) {
      $('controller-test').classList.add('hidden');
      $('settings').classList.remove('hidden');
      $('controller-test-button').focus?.({ preventScroll: true });
      return;
    }
    if (!$('controller-help').classList.contains('hidden')) {
      $('controller-help').classList.add('hidden');
      $('settings').classList.remove('hidden');
      $('controller-help-button').focus?.({ preventScroll: true });
      return;
    }
    if (!$('location-screen').classList.contains('hidden')) {
      closeLocationSelection();
      return;
    }
    if (!$('settings').classList.contains('hidden')) {
      closeSettings();
      return;
    }
    if (highScores.isInitialsOpen) {
      highScores.cancelInitials();
      return;
    }
    if (highScores.isOpen) {
      highScores.close();
      return;
    }
    if (!$('vehicle-showcase').classList.contains('hidden')) {
      closeVehicleSelection();
      return;
    }
    if (!$('paused').classList.contains('hidden')) {
      resumeGame();
      return;
    }
    // Escape from a completed result is an intentional return to the title;
    // an active race is always paused above rather than discarded.
    if (!$('results-screen').classList.contains('hidden') ||
        !$('cup-screen').classList.contains('hidden')) {
      game.returnToTitle();
      $('start-button').focus?.({ preventScroll: true });
    }
  }

  function handleMenuKeydown(event) {
    if (!event.isTrusted || event.defaultPrevented) return;
    const screen = activeScreen();

    if (event.code === 'Escape' || event.code === 'Backspace') {
      if (event.code === 'Backspace' && isTextEntryTarget(event.target)) return;
      event.preventDefault();
      if (game.mode === 'running') {
        pauseNotice.textContent = '';
        game.pause();
        $('resume').focus?.({ preventScroll: true });
      } else if (screen) {
        backMenu();
      }
      return;
    }

    if (event.code === 'Tab' && screen?.getAttribute('role') === 'dialog' &&
        screen.getAttribute('aria-modal') === 'true') {
      trapMenuTab(screen, event);
      return;
    }

    // Preserve native select semantics: Up/Down changes the selected option.
    // Left/Right remains available for directional/gamepad menu adjustment.
    if (event.target?.tagName === 'SELECT' &&
        (event.code === 'ArrowUp' || event.code === 'ArrowDown')) return;

    if (!screen || isTextEntryTarget(event.target)) return;
    const directions = {
      ArrowUp: 'up', ArrowDown: 'down',
      ArrowLeft: 'left', ArrowRight: 'right'
    };
    const direction = directions[event.code];
    if (!direction) return;
    event.preventDefault();
    navigateMenu(direction);
  }
  window.addEventListener('keydown', handleMenuKeydown);

  // A newly displayed screen receives focus unless a transition already placed
  // focus on a meaningful control within it.
  const screenFocusObserver = new MutationObserver(records => {
    const opened = records.some(record =>
      record.target.classList.contains('screen') &&
      String(record.oldValue || '').includes('hidden') &&
      !record.target.classList.contains('hidden')
    );
    if (opened) focusFirstControl(activeScreen());
  });
  document.querySelectorAll('.screen').forEach(screen => {
    screenFocusObserver.observe(screen, {
      attributes: true, attributeFilter: ['class'], attributeOldValue: true
    });
  });

  input.onControllerAction = action => {
    if (action.type === 'pause') {
      if (game.mode === 'running') {
        pauseNotice.textContent = '';
        game.pause();
        $('resume').focus?.({ preventScroll: true });
      } else if (game.mode === 'paused' && activeScreen()?.id === 'paused') {
        resumeGame();
      }
      return;
    }
    if (highScores.handleControllerAction(action)) return;
    if (action.type === 'navigate') {
      if (game.mode !== 'running' && game.mode !== 'countdown') navigateMenu(action.direction);
      return;
    }
    if (action.type === 'confirm') {
      if (game.mode !== 'running' && game.mode !== 'countdown') confirmMenu();
      return;
    }
    if (action.type === 'back') backMenu();
  };

  updateControllerStatus();
  container.addEventListener('pointerdown', () => {
    input.markUserGesture();
    input.setInputMethod('touch');
  }, { capture: true });

  $('controller-help-button').addEventListener('click', () => {
    $('settings').classList.add('hidden');
    $('controller-help').classList.remove('hidden');
    $('controller-help-back').focus?.({ preventScroll: true });
  });
  $('controller-help-back').addEventListener('click', () => {
    $('controller-help').classList.add('hidden');
    $('settings').classList.remove('hidden');
    $('controller-help-button').focus?.({ preventScroll: true });
  });

  function renderControllerDiagnostics() {
    if ($('controller-test').classList.contains('hidden')) return;
    const diagnostics = input.getControllerDiagnostics();
    const lines = [];
    lines.push('SECURE CONTEXT: ' + (globalThis.isSecureContext ? 'YES' : 'NO'));
    lines.push('GAMEPAD API: ' + (diagnostics.supported ? 'AVAILABLE' : 'NOT AVAILABLE'));
    lines.push('getGamepads() poll: ' + (diagnostics.pollError
      ? diagnostics.pollError.name + ' — ' + diagnostics.pollError.message
      : 'OK'));
    lines.push('VISIBLE CONTROLLERS: ' + diagnostics.connectedCount);
    if (diagnostics.lastEvent) {
      lines.push('LAST EVENT: ' + diagnostics.lastEvent.type
        + ' · index ' + diagnostics.lastEvent.index
        + ' · ' + diagnostics.lastEvent.id);
    } else {
      lines.push('LAST EVENT: none');
    }
    if (!diagnostics.pads.length) {
      lines.push('');
      lines.push('No controller is currently exposed to this page.');
      lines.push('Keep this screen visible, then press a controller button or move a stick.');
    }
    for (const pad of diagnostics.pads) {
      lines.push('');
      lines.push('CONTROLLER ' + pad.index + ': ' + pad.id);
      lines.push('MAPPING: ' + (pad.mapping || '(non-standard / empty)'));
      lines.push('BUTTONS: ' + pad.buttons.length + '   AXES: ' + pad.axes.length);
      lines.push('RAW BUTTON VALUES: ' + pad.buttons.map((value, index) =>
        index + ':' + value.toFixed(2)).join('  '));
      lines.push('RAW AXES: ' + pad.axes.map((value, index) =>
        index + ':' + value.toFixed(3)).join('  '));
      if (pad.index === diagnostics.activeIndex) {
        lines.push('ACTIVE: YES');
        lines.push('PROCESSED GAS: ' + diagnostics.sample.throttle.toFixed(3));
        lines.push('PROCESSED BRAKE: ' + diagnostics.sample.brake.toFixed(3));
        lines.push('PROCESSED STEER: ' + diagnostics.sample.steering.toFixed(3));
        if (pad.mapping !== 'standard') {
          lines.push('NOTE: This controller is visible, but needs guided non-standard mapping before it can drive.');
        }
      } else {
        lines.push('ACTIVE: NO (another controller owns driving, or no input has selected this one)');
      }
    }
    $('controller-test-results').textContent = lines.join('\n');
  }

  $('controller-test-button').addEventListener('click', () => {
    $('settings').classList.add('hidden');
    $('controller-test').classList.remove('hidden');
    renderControllerDiagnostics();
    $('controller-test-back').focus?.({ preventScroll: true });
  });
  $('controller-test-back').addEventListener('click', () => {
    $('controller-test').classList.add('hidden');
    $('settings').classList.remove('hidden');
    $('controller-test-button').focus?.({ preventScroll: true });
  });

  let last = performance.now();
  let accumulator = 0;

  async function startGame(button, mode) {
    // The title screen requires one trusted screen interaction before any
    // controller button or keyboard activation can launch a run.
    if (!input.userGestureReady) return;
    button.disabled = true;
    const needsModePreparation = mode === 'ENDLESS' || mode === 'BUMP_JUMP';
    const loading = $('loading');
    const previousLoadingDisplay = loading.style.display;
    const previousLoadingText = loading.textContent;
    if (needsModePreparation) {
      loading.textContent = mode === 'BUMP_JUMP'
        ? 'PREPARING BUMP & JUMP...'
        : 'PREPARING RACE AUDIO...';
      loading.style.display = 'grid';
    }
    try {
      if (mode !== 'ENDLESS') game.setDifficulty($('difficulty').value);
      if (mode === 'BUMP_JUMP') game.setSelectedEnvironment(selectedLocationIndex);
      $('location-screen').classList.add('hidden');
      $('location-screen').classList.remove('cup-route-preview-active');
      await game.start(mode);
      last = performance.now();
      accumulator = 0;
    } catch (error) {
      console.error('Unable to start game:', error);
      let message = $('start-error');
      if (!message) {
        message = document.createElement('p');
        message.id = 'start-error';
        message.setAttribute('role', 'alert');
        message.style.color = '#ff9a9a';
        $('start').querySelector('div').append(message);
      }
      message.textContent = 'Unable to start. Check audio availability and try again.';
      $('location-screen').classList.add('hidden');
      $('location-screen').classList.remove('cup-route-preview-active');
      $('cup-route-preview').classList.add('hidden');
      $('start').classList.remove('hidden');
      if (mode !== 'ENDLESS') {
        const locationError = $('location-error');
        if (locationError) {
          locationError.textContent = message.textContent;
          locationError.classList.remove('hidden');
        }
      }
    } finally {
      if (needsModePreparation) {
        loading.style.display = previousLoadingDisplay;
        loading.textContent = previousLoadingText;
      }
      button.disabled = false;
    }
  }

  game.onResultsReplay = mode => startGame($('results-primary'), mode);
  game.onResultsMainMenu = () => {
    game.returnToTitle();
    last = performance.now();
    accumulator = 0;
    $('start-button').focus?.({ preventScroll: true });
  };
  game.onResultsHighScores = () => highScores.open();

  const locationDetails = [
    { id: 'coast', name: 'COAST', description: 'Sunlit shoreline roads, open water and rugged coastal edges.', landmark: 'THE PACIFIC COAST' },
    { id: 'desert', name: 'DESERT', description: 'Wide-open desert highways framed by red rock mesas and dry country.', landmark: 'RED ROCK COUNTRY' },
    { id: 'forest', name: 'FOREST', description: 'A winding evergreen route through dense pines, rocky shoulders and distant ridgelines.', landmark: 'EVERGREEN PASS' },
    { id: 'city', name: 'CITY', description: 'A fast urban boulevard beneath a layered skyline and glowing city lights.', landmark: 'NEON BOULEVARD' },
    { id: 'snow', name: 'SNOW', description: 'A crisp alpine highway surrounded by snow-covered peaks and winter forest.', landmark: 'ALPINE HIGHWAY' }
  ];
  let pendingLocationMode = 'BUMP_JUMP';
  let selectedLocationIndex = game.selectedEnvironmentIndex;
  let bumpJumpPreparationReady = false;
  // Cup route preview waits for an explicit Start or Back action.

  function updateLocationSelection(index) {
    const safeIndex = Number.isInteger(index) && index >= 0 && index < locationDetails.length ? index : 0;
    selectedLocationIndex = game.setSelectedEnvironment(safeIndex);
    const location = locationDetails[selectedLocationIndex];
    const preview = $('location-preview');
    preview.dataset.environment = location.id;
    $('location-name').textContent = location.name;
    $('location-description').textContent = location.description;
    $('location-landmark').textContent = location.landmark;
    $('location-index').innerHTML = String(selectedLocationIndex + 1).padStart(2, '0') + ' <span>/ 05</span>';
    $('location-stamp-number').textContent = String(selectedLocationIndex + 1).padStart(2, '0');
    for (let i = 0; i < locationDetails.length; i++) {
      const option = $('location-' + locationDetails[i].id);
      const selected = i === selectedLocationIndex;
      option.classList.toggle('is-selected', selected);
      option.setAttribute('aria-pressed', String(selected));
    }
    const isBumpJump = pendingLocationMode === 'BUMP_JUMP';
    $('location-screen').querySelector('.location-header small').textContent = 'NEON RUN · WORLD SELECT';
    $('location-heading').textContent = 'CHOOSE YOUR LOCATION';
    $('location-mode-label').textContent = isBumpJump
      ? 'BUMP & JUMP · ENDLESS SCORE ATTACK'
      : 'ELIMINATION CUP · THREE HEATS';
    $('location-run-rule').textContent = isBumpJump
      ? 'This location stays active for the entire run. One crash ends the run.'
      : 'The selected location stays active for all three heats.';
    const locationStart = $('location-start');
    locationStart.textContent = isBumpJump && !bumpJumpPreparationReady
      ? 'PREPARING BUMP & JUMP...'
      : isBumpJump ? 'START BUMP & JUMP' : 'START CUP';
    locationStart.disabled = isBumpJump && !bumpJumpPreparationReady;
    $('location-error').classList.add('hidden');
    $('location-error').textContent = '';
  }

  function openCupRoutePreview() {
    pendingLocationMode = 'ELIMINATION_CUP';
    // Unlock Web Audio during the player's click; the player starts the Cup when ready.
    game.audio.start().catch(error => console.warn('Audio could not be unlocked before the Cup:', error));
    const cupEnvironments = game.prepareCupEnvironments();
    $('start').classList.add('hidden');
    $('location-screen').classList.remove('hidden');
    $('location-screen').classList.add('cup-route-preview-active');
    $('location-index').classList.add('hidden');
    $('location-screen').querySelector('.location-header small').textContent = 'NEON RUN · CUP TOUR';
    $('location-heading').textContent = 'YOUR CUP ROUTE';
    $('location-mode-label').textContent = 'THREE HEATS · THREE DISTINCT LOCATIONS';
    updateVehicleSummary();

    const cards = $('cup-route-cards');
    cards.replaceChildren();
    cupEnvironments.forEach((environmentIndex, heatIndex) => {
      const location = locationDetails[environmentIndex];
      const card = document.createElement('article');
      card.className = 'cup-route-card';

      const heat = document.createElement('small');
      heat.className = 'cup-route-heat';
      heat.textContent = 'Heat #' + (heatIndex + 1);

      const art = document.createElement('span');
      art.className = 'location-card-art ' + location.id;
      art.setAttribute('aria-hidden', 'true');

      const name = document.createElement('strong');
      name.className = 'cup-route-name';
      name.textContent = location.name;

      const landmark = document.createElement('span');
      landmark.className = 'cup-route-landmark';
      landmark.textContent = location.landmark;

      card.append(heat, art, name, landmark);
      cards.append(card);
    });

    $('cup-route-preview').classList.remove('hidden');
    $('cup-route-note').textContent = 'Review all three heats. Start when you are ready.';
    $('cup-route-start').disabled = false;
    $('cup-route-start').focus?.({ preventScroll: true });
  }

  function openLocationSelection(mode) {
    pendingLocationMode = mode === 'BUMP_JUMP' ? 'BUMP_JUMP' : 'ELIMINATION_CUP';
    if (pendingLocationMode === 'BUMP_JUMP') {
      // Start mode-only downloads and audio decoding while the player chooses
      // a location. Keep Start disabled until that work is actually complete.
      bumpJumpPreparationReady = false;
      void game.prepareBumpJump().then(() => {
        bumpJumpPreparationReady = true;
        if (pendingLocationMode === 'BUMP_JUMP' &&
            !$('location-screen').classList.contains('hidden')) {
          updateLocationSelection(selectedLocationIndex);
        }
      }).catch(error => {
        console.warn('Bump & Jump preparation failed:', error);
        // Keep Start available so its normal start path can retry a failed import.
        bumpJumpPreparationReady = true;
        if (pendingLocationMode === 'BUMP_JUMP' &&
            !$('location-screen').classList.contains('hidden')) {
          updateLocationSelection(selectedLocationIndex);
        }
      });
    } else {
      bumpJumpPreparationReady = true;
    }
    $('location-screen').classList.remove('cup-route-preview-active');
    $('cup-route-preview').classList.add('hidden');
    $('location-index').classList.remove('hidden');
    $('start').classList.add('hidden');
    $('location-screen').classList.remove('hidden');
    updateLocationSelection(game.selectedEnvironmentIndex);
    $('location-' + locationDetails[selectedLocationIndex].id).focus?.({ preventScroll: true });
  }

  function closeLocationSelection() {
    $('location-screen').classList.add('hidden');
    $('location-screen').classList.remove('cup-route-preview-active');
    $('cup-route-preview').classList.add('hidden');
    $('location-index').classList.remove('hidden');
    $('start').classList.remove('hidden');
    const returnButton = pendingLocationMode === 'BUMP_JUMP' ? $('bump-jump-button') : $('start-button');
    returnButton.focus?.({ preventScroll: true });
  }

  let settingsReturnScreen = 'start';
  function openSettings(returnScreen) {
    settingsReturnScreen = returnScreen;
    $(returnScreen).classList.add('hidden');
    $('settings').classList.remove('hidden');
  }
  function closeSettings() {
    $('settings').classList.add('hidden');
    $(settingsReturnScreen).classList.remove('hidden');
    const returnControl = settingsReturnScreen === 'paused' ? $('pause-settings') : $('open-settings');
    returnControl.focus?.({ preventScroll: true });
  }
  // iOS Safari can fail to synthesize a click for controls inside a
  // full-screen touch-action:none game surface. Activate settings directly
  // on touchend, while retaining click for mouse, keyboard and assistive input.
  function bindSettingsButton(id, action) {
    const button = $(id);
    button.addEventListener('click', action);
    button.addEventListener('touchend', event => {
      event.preventDefault();
      action();
    }, { passive: false });
  }
  function openVehicleSelection() {
    $('start').classList.add('hidden');
    $('vehicle-showcase').classList.remove('hidden');
    $('game').classList.add('vehicle-showcase-active');
    showcase.show();
  }
  function closeVehicleSelection() {
    showcase.hide();
    $('game').classList.remove('vehicle-showcase-active');
    $('vehicle-showcase').classList.add('hidden');
    $('start').classList.remove('hidden');
    $('vehicle-selection-button').focus?.({ preventScroll: true });
  }
  bindSettingsButton('vehicle-selection-button', openVehicleSelection);
  for (let index = 0; index < locationDetails.length; index++) {
    bindSettingsButton('location-' + locationDetails[index].id, () => updateLocationSelection(index));
  }
  bindSettingsButton('location-back', closeLocationSelection);
  bindSettingsButton('cup-route-back', closeLocationSelection);
  bindSettingsButton('cup-route-start', () => startGame($('cup-route-start'), 'ELIMINATION_CUP'));
  bindSettingsButton('location-start', () => startGame($('location-start'), pendingLocationMode));
  bindSettingsButton('high-scores-button', () => highScores.open());
  bindSettingsButton('high-scores-back', () => highScores.close());
  bindSettingsButton('vehicle-showcase-back', closeVehicleSelection);
  bindSettingsButton('showcase-select', () => showcase.selectCurrentVehicle());
  bindSettingsButton('showcase-hint-dismiss', () => showcase.setHintVisible(false));
  bindSettingsButton('showcase-hint-open', () => showcase.setHintVisible(true));
  bindSettingsButton('open-settings', () => openSettings('start'));
  bindSettingsButton('pause-settings', () => openSettings('paused'));
  bindSettingsButton('quit-to-main-menu', quitToMainMenu);
  bindSettingsButton('settings-back', closeSettings);
  qualitySelect.addEventListener('change', () => {
    const quality = ['AUTO', 'HIGH', 'LOW'].includes(qualitySelect.value) ? qualitySelect.value : 'AUTO';
    renderer.setQuality(quality);
    document.documentElement.classList.toggle('low-quality', quality === 'LOW');
    qualityDescription.textContent = qualityDescriptions[quality];
    try { localStorage.setItem('neon-run-quality', quality); } catch {}
  });

  // Use the same iOS-safe touch activation path as the other full-screen menu controls.
  // preventDefault() in bindSettingsButton suppresses the follow-up synthetic click.
  bindSettingsButton('start-button', openCupRoutePreview);
  bindSettingsButton('endless-button', () => startGame($('endless-button'), 'ENDLESS'));
  bindSettingsButton('bump-jump-button', () => openLocationSelection('BUMP_JUMP'));
  $('pause').addEventListener('click', () => {
    if (game.mode === 'running') {
      pauseNotice.textContent = '';
      game.pause();
      $('resume').focus?.({ preventScroll: true });
    } else if (game.mode === 'paused') resumeGame();
  });
  $('resume').addEventListener('click', () => {
    pauseNotice.textContent = '';
    resumeGame();
  });
  $('mute').addEventListener('click', () => {
    game.audio.setMuted(!game.audio.muted);
    $('mute').setAttribute('aria-label', game.audio.muted ? 'Unmute audio' : 'Mute audio');
    game.audio.ui();
  });
  document.addEventListener('visibilitychange', () => {
    if (document.hidden) game.pause();
    last = performance.now();
    accumulator = 0;
  });
  window.addEventListener('blur', () => {
    input.clear();
    game.pause();
    last = performance.now();
    accumulator = 0;
  });

  function frame(now) {
    requestAnimationFrame(frame);
    const raw = Math.min((now - last) / 1000, CONFIG.GAME.MAX_FRAME_DELTA);
    last = now;
    input.updateFrame(raw, now);
    renderControllerDiagnostics();
    if (game.shouldTick()) {
      accumulator += raw;
      let steps = 0;
      while (accumulator >= CONFIG.GAME.FIXED_STEP && steps < 8) {
        game.update(CONFIG.GAME.FIXED_STEP);
        accumulator -= CONFIG.GAME.FIXED_STEP;
        steps++;
      }
    } else {
      accumulator = 0;
    }
    game.updateRealTime(now);
    if (showcase.active) showcase.update(raw);
    if (game.shouldRender()) {
      renderer.adapt(raw * 1000, raw);
      renderer.render();
    }
  }
  requestAnimationFrame(frame);
}

boot().catch(error => {
  console.error('Unable to initialize Neon Run:', error);
  const loading = document.getElementById('loading');
  if (loading) loading.textContent = 'UNABLE TO INITIALIZE GAME — RELOAD TO TRY AGAIN';
});
