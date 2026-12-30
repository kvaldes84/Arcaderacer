import * as THREE from '../vendor/three.module.js';
import { CONFIG, RULESET, DIFFICULTY } from './config.js';
import { Track, roadX, roadY, sampleRoadFrame, sampleRoadSurfaceFrame, sampleRoadSurfacePoint, setRoadFrameTable, getRoadCrossSectionProfile, clearBumpJumpMountainPath } from './track.js';
import { createRoadFrameTransformScratch, setObjectOnRoadFrame } from './world/RoadFrameTransform.js';
import { animateCar } from './vehicles.js';
import {
  createVehicleModel, createOpponentVehicleModel,
  getSelectedVehicleId, setSelectedVehicleId, getSelectedPaintIndex, setSelectedPaintIndex
} from './vehicles/VehicleCatalog.js';
import { Traffic } from './traffic.js';
import { Physics } from './physics.js';
import { ChaseCamera } from './camera.js';
import { Effects } from './effects.js';
import { AudioEngine } from './audio.js';
import { RaceSim } from './race/RaceSim.js';
import { CupState } from './scoring/CupState.js';
import { recordPersonalBest } from './scoring/PersonalRecords.js';
import { chooseCupEnvironments } from './scoring/CupEnvironmentRotation.js';
import { activateRoadRouteSession, clearRoadPatternPath } from './road/RoadPatternPath.js';
import { ROAD_ENVIRONMENT_ORDER } from './road/RoadPatternCatalog.js';
import { RoadRouteSession } from './world/RoadRouteSession.js';
import { consumeModeIntro, FirstMileTutorial } from './ui/GameplayGuidance.js';

export class Game {
  constructor(renderer, hud, input, { deferEnvironmentInitialization = false } = {}) {
    this.r = renderer;
    this.hud = hud;
    this.input = input;
    this.scene = renderer.scene;
    this.camera = renderer.camera;
    this.track = new Track(this.scene, { deferEnvironmentInitialization });
    this.routeSession = null;
    this.roadFrameScratch = {};
    this.roadPointScratch = {};
    this.roadTransformScratch = createRoadFrameTransformScratch();
    // Bump & Jump is prepared on demand when the player selects that mode.
    // Its dedicated systems and model pools are not needed by Cup or Endless.
    this.bumpJumpSystemsPromise = null;
    this.bumpJumpSystemsReady = false;
    this.bumpJumpRoad = null;
    this.bumpJumpEnemies = null;
    this.bumpJumpDestruction = null;
    this.bumpJumpCollisions = null;
    this.bumpJumpJump = null;
    this.bumpJumpCamera = null;
    this.bumpJumpInteractions = null;
    this.bumpJumpDebris = null;
    this.bumpJumpHazards = null;
    this.bumpJumpDriverBubble = null;
    this.bumpJumpScreenPoint = null;
    this.bumpJumpTutorial = null;
    this.getBumpJumpDifficulty = null;
    this.bumpJumpDifficultyElement = document.getElementById('bump-jump-difficulty');
    this.bumpJumpTutorialElement = document.getElementById('bump-jump-tutorial');
    this.bumpJumpRearWarningElement = document.getElementById('bump-jump-rear-warning');
    this.bumpJumpDestructionLastTime = null;
    this.bumpJumpCrashCamera = null;
    this.bumpJumpPreviousHeight = 0;
    this.bumpJumpLastPhase = 'ground';
    this.modePreparationGeneration = 0;
    this.onPreparationProgress = null;
    this.onPreparationComplete = null;
    this.lastModePreparation = null;
    this.playerVehicleId = getSelectedVehicleId();
    this.playerPaintIndex = getSelectedPaintIndex(this.playerVehicleId);
    this.playerVehicleModels = new Map();
    this.player = createVehicleModel(this.playerVehicleId, { paintIndex: this.playerPaintIndex });
    this.playerVehicleModels.set(this.playerVehicleKey(this.playerVehicleId, this.playerPaintIndex), this.player);
    this.scene.add(this.player);
    this.traffic = new Traffic(this.scene);
    this.traffic.setPlayerBounds(this.player.userData.vehicleBounds);
    // Bump & Jump owns a separate opponent pool so its spawned rivals never
    // enter the ordinary traffic list used by Cup and Endless modes.
    this.physics = new Physics();
    this.chase = new ChaseCamera(this.camera);
    this.effects = new Effects(this.scene);
    this.audio = new AudioEngine();
    this.audio.startMenuMusic();
    this.onRunEnd = null;
    this.onResultsReplay = null;
    this.onResultsMainMenu = null;
    this.onResultsHighScores = null;

    this.mode = 'start';
    this.activeMode = CONFIG.MODE;
    this.difficulty = 'NORMAL';
    this.selectedEnvironmentIndex = 0;
    this.cupEnvironmentIndices = null;
    this.cupEnvironmentPrepared = false;
    try {
      const savedEnvironment = Number(localStorage.getItem('neon-run-location'));
      if (Number.isInteger(savedEnvironment) && savedEnvironment >= 0 &&
          savedEnvironment < CONFIG.ENVIRONMENTS.length) {
        this.selectedEnvironmentIndex = savedEnvironment;
      }
    } catch {}
    this.lockedInEnabled = CONFIG.LOCKED_IN.enabled;
    this.reducedMotion = false;
    try {
      // Version 2 makes catch-up opt-out rather than opt-in. The old setting
      // stored "false" for both a missing preference and an intentional opt-out,
      // so migrate existing installs once to the new default.
      const preferenceVersion = localStorage.getItem('neon-run-locked-in-pref-version');
      if (preferenceVersion !== '2') {
        this.lockedInEnabled = CONFIG.LOCKED_IN.enabled;
        localStorage.setItem('neon-run-locked-in', String(this.lockedInEnabled));
        localStorage.setItem('neon-run-locked-in-pref-version', '2');
      } else {
        const savedLockedIn = localStorage.getItem('neon-run-locked-in');
        this.lockedInEnabled = savedLockedIn === 'false' ? false : CONFIG.LOCKED_IN.enabled;
      }
      this.reducedMotion = localStorage.getItem('neon-run-reduced-motion') === 'true';
    } catch {}
    this.distance = 0;
    this.score = 0;
    this.time = CONFIG.GAME.START_TIME;
    this.nextMarker = 1;
    this.lastControls = {};
    this.cup = null;
    this.raceSim = null;
    this.npcModels = new Map();
    this.heatNumber = 1;
    this.playerOut = false;
    this.heatRecorded = false;
    this.lastHeatResult = null;
    this.headlessRunning = false;
    this.lossReady = false;
    this.countdownRemaining = CONFIG.GAME.COUNTDOWN_SECONDS;
    this.rankCandidate = 1;
    this.rankCandidateSince = 0;
    this.displayRank = 1;
    this.pickupView = this.createPickupView();
    this.devOverlay = document.getElementById('dev-overlay');
    this.devEnabled = false;
    if (this.devOverlay) {
      this.devOverlay.addEventListener('click', event => {
        const button = event.target.closest('[data-locked-in-action]');
        if (!button || !this.raceSim?.lockedInEnabled) return;
        const racerId = button.dataset.racerId;
        if (button.dataset.lockedInAction === 'force') this.raceSim.lockedIn.force(racerId);
        if (button.dataset.lockedInAction === 'reset') this.raceSim.lockedIn.reset(racerId);
        this.updateDevOverlay();
      });
    }
    this.hudState = {
      time: this.time, score: 0, speed: 0, distance: 0,
      nextMarker: 1, markerInterval: 1, unitsPerMile: CONFIG.GAME.GAME_UNITS_PER_MILE
    };

    try {
      this.devEnabled = new URLSearchParams(location.search).get('dev') === '1';
    } catch {
      this.devEnabled = false;
    }
    if (this.devOverlay) this.devOverlay.classList.toggle('hidden', !this.devEnabled);
    window.addEventListener('keydown', event => {
      if (event.code === 'Backquote' && !event.repeat) {
        this.devEnabled = !this.devEnabled;
        if (this.devOverlay) this.devOverlay.classList.toggle('hidden', !this.devEnabled);
      }
    });

    this.track.setNextMarker(1);
    this.track.update(0);
    this.updateHud();
    this.installTitleAudioUnlock();
  }

  installTitleAudioUnlock() {
    const unlock = () => {
      if (this.mode !== 'start') return;
      this.audio.start().catch(error => console.warn('Title audio could not be unlocked:', error));
    };
    // Capture the first title-screen gesture before the mode button's click handler
    // can begin a race and fade out the still-pending menu track.
    window.addEventListener('pointerdown', unlock, { capture: true, once: true });
    window.addEventListener('keydown', unlock, { capture: true, once: true });
  }

  createPickupView() {
    const group = new THREE.Group();
    const glow = new THREE.MeshStandardMaterial({
      color: 0x7fffe8, emissive: 0x19d7bf, emissiveIntensity: 2.4,
      metalness: 0.18, roughness: 0.22
    });
    const faceMaterial = new THREE.MeshBasicMaterial({ color: 0xf6fff9 });
    const darkMaterial = new THREE.MeshBasicMaterial({ color: 0x153b45 });
    const ring = new THREE.Mesh(new THREE.TorusGeometry(0.9, 0.14, 8, 24), glow);
    const face = new THREE.Mesh(new THREE.CircleGeometry(0.72, 24), faceMaterial);
    face.position.z = 0.035;
    const handVertical = new THREE.Mesh(new THREE.BoxGeometry(0.08, 0.42, 0.06), darkMaterial);
    handVertical.position.set(0, 0.12, 0.07);
    const handHorizontal = new THREE.Mesh(new THREE.BoxGeometry(0.32, 0.07, 0.06), darkMaterial);
    handHorizontal.position.set(0.12, -0.02, 0.07);
    group.add(ring, face, handVertical, handHorizontal);
    group.visible = false;
    this.scene.add(group);
    return group;
  }

  async start(modeOverride = this.activeMode) {
    const mode = modeOverride === 'BUMP_JUMP' ? 'BUMP_JUMP' :
      modeOverride === 'ENDLESS' ? 'ENDLESS' : 'ELIMINATION_CUP';
    const ready = await this.prepareMode(mode);
    if (!ready) return false;
    this.audio.ui();
    this.activeMode = mode;
    if (this.activeMode === 'BUMP_JUMP') {
      this.startBumpJump();
      return;
    }
    if (this.activeMode === 'ENDLESS') {
      this.startEndless();
      return;
    }
    this.beginNewCup();
  }

  cancelModePreparation() {
    this.modePreparationGeneration++;
    this.audio.cancelRaceMusicPreparation();
    this.track.pauseBackgroundPreparation?.();
    this.onPreparationComplete?.({ status: 'cancelled' });
  }

  prepareBackgroundResources() {
    const environmentPreparation = this.track.prepareBackgroundEnvironments?.();
    this.audio.scheduleMenuPrefetch();
    return environmentPreparation || Promise.resolve();
  }

  modeEnvironmentIndices(mode) {
    if (mode === 'ELIMINATION_CUP') {
      if (!Array.isArray(this.cupEnvironmentIndices) ||
          this.cupEnvironmentIndices.length !== 3 ||
          new Set(this.cupEnvironmentIndices).size !== 3) {
        this.prepareCupEnvironments();
      }
      return [...this.cupEnvironmentIndices];
    }
    if (mode === 'ENDLESS') return CONFIG.ENVIRONMENTS.map((_, index) => index);
    return [this.selectedEnvironmentIndex];
  }

  async prepareMode(mode = this.activeMode) {
    const normalizedMode = mode === 'BUMP_JUMP' ? 'BUMP_JUMP' :
      mode === 'ENDLESS' ? 'ENDLESS' : 'ELIMINATION_CUP';
    const generation = ++this.modePreparationGeneration;
    this.track.pauseBackgroundPreparation?.();
    this.onPreparationProgress?.({ stage: 'start', mode: normalizedMode });
    await this.audio.start();

    const environmentIndices = this.modeEnvironmentIndices(normalizedMode);
    const preparation = [
      this.track.prepareEnvironments(environmentIndices, {
        onProgress: progress => this.onPreparationProgress?.({
          ...progress,
          stage: 'environment',
          mode: normalizedMode
        })
      }),
      this.audio.prepareRaceMusic({
        onProgress: progress => this.onPreparationProgress?.({
          ...progress,
          mode: normalizedMode
        })
      })
    ];
    if (normalizedMode === 'BUMP_JUMP') {
      preparation.push(this.prepareBumpJumpSystems({
        onProgress: progress => this.onPreparationProgress?.({
          ...progress,
          mode: normalizedMode
        })
      }));
    }

    try {
      const results = await Promise.all(preparation);
      if (generation !== this.modePreparationGeneration) {
        this.audio.cancelRaceMusicPreparation();
        this.onPreparationComplete?.({ status: 'cancelled', mode: normalizedMode });
        return false;
      }
      const audioResult = results[1];
      this.lastModePreparation = {
        status: 'ready',
        mode: normalizedMode,
        audioReady: audioResult?.status === 'ready',
        audio: audioResult
      };
      this.onPreparationProgress?.({
        stage: 'complete',
        mode: normalizedMode,
        audioReady: this.lastModePreparation.audioReady
      });
      this.onPreparationComplete?.(this.lastModePreparation);
      return true;
    } catch (error) {
      if (generation === this.modePreparationGeneration) {
        this.lastModePreparation = { status: 'failed', mode: normalizedMode, error };
        this.onPreparationProgress?.({
          stage: 'failed',
          mode: normalizedMode,
          error: error?.message || 'Required resources could not be prepared'
        });
        this.onPreparationComplete?.(this.lastModePreparation);
      }
      throw error;
    }
  }

  prepareBumpJumpSystems({ onProgress } = {}) {
    if (this.bumpJumpSystemsReady) return Promise.resolve(true);
    if (this.bumpJumpSystemsPromise) return this.bumpJumpSystemsPromise;
    onProgress?.({ stage: 'mode-assets', status: 'loading', label: 'Preparing Bump & Jump systems' });
    this.bumpJumpSystemsPromise = Promise.all([
      import('./bump-jump/EnemyField.js'),
      import('./bump-jump/BumpJumpDestructionController.js'),
      import('./bump-jump/CollisionSystem.js'),
      import('./bump-jump/JumpController.js'),
      import('./bump-jump/JumpCamera.js'),
      import('./bump-jump/JumpInteractions.js'),
      import('./bump-jump/SemiDebrisField.js'),
      import('./bump-jump/DifficultyCurve.js'),
      import('./bump-jump/DriverBubble.js'),
      import('./bump-jump/BumpJumpRoadSystem.js')
    ]).then(([
      enemies, destruction, collisions, jump, camera, interactions,
      debris, difficulty, driverBubble, road
    ]) => {
      this.bumpJumpEnemies = new enemies.BumpJumpEnemies([], this.scene);
      this.bumpJumpDestruction = new destruction.BumpJumpDestructionController(this.scene);
      this.bumpJumpCollisions = new collisions.BumpJumpCollisionSystem();
      this.bumpJumpJump = new jump.BumpJumpController();
      this.bumpJumpCamera = new camera.BumpJumpCamera(this.camera);
      this.bumpJumpInteractions = new interactions.BumpJumpInteractions();
      this.bumpJumpDebris = new debris.SemiDebrisField(this.scene);
      this.bumpJumpHazards = this.bumpJumpDebris.hazards;
      this.bumpJumpDriverBubble = new driverBubble.DriverBubbleController(document.getElementById('game'));
      this.bumpJumpRoad = new road.BumpJumpRoadSystem(this.scene);
      this.getBumpJumpDifficulty = difficulty.getBumpJumpDifficulty;
      this.bumpJumpScreenPoint = new THREE.Vector3();
      this.bumpJumpTutorial = new FirstMileTutorial();
      this.bumpJumpSystemsReady = true;
      onProgress?.({ stage: 'mode-assets', status: 'ready', label: 'Bump & Jump systems ready' });
      return true;
    }).catch(error => {
      this.bumpJumpSystemsPromise = null;
      throw error;
    });
    return this.bumpJumpSystemsPromise;
  }

  setMode(mode) {
    this.activeMode = mode === 'BUMP_JUMP' ? 'BUMP_JUMP' : mode === 'ENDLESS' ? 'ENDLESS' : 'ELIMINATION_CUP';
  }

  disposeRouteSession() {
    if (this.routeSession) this.routeSession.dispose();
    // Bump & Jump can install a legacy mountain elevation provider. It must
    // never survive into Cup/Endless, whose RoadFrameTable owns world geometry.
    clearBumpJumpMountainPath();
    this.routeSession = null;
    this.track?.setRouteSession(null);
    this.chase?.setRouteSession(null);
    clearRoadPatternPath();
    setRoadFrameTable(null);
  }

  createRouteSession(config) {
    this.disposeRouteSession();
    const session = new RoadRouteSession(config);
    try {
      session.ensureRange(0, config.activeAheadMeters || 3000);
      activateRoadRouteSession(session);
      setRoadFrameTable(session.frameTable);
      this.routeSession = session;
      this.track?.setRouteSession(session);
      this.chase?.setRouteSession(session);
      return session;
    } catch (error) {
      session.dispose();
      this.track?.setRouteSession(null);
      this.chase?.setRouteSession(null);
      clearRoadPatternPath();
      setRoadFrameTable(null);
      throw error;
    }
  }

  advanceRouteWindow(station) {
    if (!this.routeSession) return false;
    const advanced = this.routeSession.advanceWindow(Math.max(0, station));
    if (advanced) setRoadFrameTable(this.routeSession.frameTable, { preserveGeometry: true });
    return advanced;
  }

  setDifficulty(difficulty) {
    this.difficulty = DIFFICULTY[difficulty] ? difficulty : 'NORMAL';
  }

  prepareCupEnvironments(random = Math.random) {
    this.cupEnvironmentIndices = chooseCupEnvironments(CONFIG.ENVIRONMENTS.length, random);
    this.cupEnvironmentPrepared = true;
    return [...this.cupEnvironmentIndices];
  }

  setSelectedEnvironment(index) {
    this.disposeRouteSession();
    const next = Number.isInteger(index) && index >= 0 && index < CONFIG.ENVIRONMENTS.length
      ? index : 0;
    if (this.mode === 'start' && next === this.selectedEnvironmentIndex &&
        this.track.fixedEnvironmentIndex === next && !this.routeSession) {
      return next;
    }
    this.selectedEnvironmentIndex = next;
    try { localStorage.setItem('neon-run-location', String(next)); } catch {}
    // Also use the real 3D track as the location-screen preview.
    this.bumpJumpRoad?.clear();
    this.track.clearBumpJumpRoadZones();
    this.track.setFixedEnvironment(next);
    this.track.setNextMarker(1);
    this.track.reset(0);
    return next;
  }

  setLockedInEnabled(enabled) {
    this.lockedInEnabled = !!enabled;
    try { localStorage.setItem('neon-run-locked-in', String(this.lockedInEnabled)); } catch {}
  }

  setReducedMotion(enabled) {
    this.reducedMotion = !!enabled;
    document.documentElement.classList.toggle('reduced-motion', this.reducedMotion);
    try { localStorage.setItem('neon-run-reduced-motion', String(this.reducedMotion)); } catch {}
  }

  beginNewCup() {
    if (!this.cupEnvironmentPrepared || !Array.isArray(this.cupEnvironmentIndices) ||
        this.cupEnvironmentIndices.length !== 3 || new Set(this.cupEnvironmentIndices).size !== 3) {
      this.prepareCupEnvironments();
    }
    this.cupEnvironmentPrepared = false;
    const seed = (Date.now() ^ Math.floor(performance.now() * 1000)) >>> 0;
    this.bumpJumpRoad?.clear();
    this.track.clearBumpJumpRoadZones();
    this.cup = new CupState(seed, RULESET);
    this.ensureNpcModels();
    this.heatNumber = 1;
    this.beginHeat(1);
  }

  ensureNpcModels() {
    if (!this.cup) return;
    for (const racer of this.cup.racers) {
      if (racer.isPlayer) continue;
      let model = this.npcModels.get(racer.id);
      if (!model) {
        model = createOpponentVehicleModel(racer.vehicleModelId, racer.livery, racer.style);
        this.scene.add(model);
        this.npcModels.set(racer.id, model);
      }
      model.visible = false;
    }
  }

  bindRaceEvents(sim) {
    sim.events.on('lockedInStart', event => {
      if (this.headlessRunning || event.racerId !== 'player') return;
      this.hud.showPopup('LOCKED IN!!');
      this.audio.lockedInStart();
    });
    sim.events.on('lockedInBreak', event => {
      if (this.headlessRunning || event.racerId !== 'player') return;
      this.audio.lockedInBreak();
    });
    sim.events.on('markerPassed', event => {
      if (this.headlessRunning || event.racerId !== 'player') return;
      this.hud.showPopup('+' + event.timeBonus.toFixed(1) + ' SEC');
      this.audio.marker();
    });
    sim.events.on('pickup', event => {
      if (this.headlessRunning || event.racerId !== 'player') return;
      this.hud.showPopup('+20 SEC');
      this.audio.pickup();
    });
    sim.events.on('closeCall', event => {
      if (this.headlessRunning || event.racerId !== 'player') return;
      this.hud.showPopup('CLOSE CALL +2');
      this.audio.closeCall();
    });
    sim.events.on('trafficCollision', event => {
      if (this.headlessRunning || event.racerId !== 'player') return;
      this.audio.crash();
      const point = sampleRoadSurfacePoint(event.distance, event.lateral, 0.8, this.roadPointScratch);
      this.effects.emit(point.x, point.y, point.z, point);
    });
    sim.events.on('racerContact', event => {
      if (this.headlessRunning) return;
      const point = sampleRoadSurfacePoint(event.z, event.lateral, 0.8, this.roadPointScratch);
      this.effects.spark(point.x, point.y, point.z, point);
      if (event.racerA === 'player' || event.racerB === 'player') this.audio.racerThud();
    });
    sim.events.on('elimination', event => {
      if (this.headlessRunning) return;
      this.hud.showEliminationToast(event.id === 'player' ? 'ELIMINATED' : event.name + ' OUT');
      if (event.id === 'player') this.handlePlayerOut();
    });
    sim.events.on('heatEnd', result => {
      if (!this.headlessRunning) this.handleHeatEnd(result);
    });
  }

  beginHeat(heat) {
    this.heatNumber = heat;
    const environmentIndex = this.cupEnvironmentIndices?.[heat - 1];
    if (!Number.isInteger(environmentIndex)) {
      throw new Error(`Missing unique Cup environment for heat ${heat}.`);
    }
    this.track.setFixedEnvironment(environmentIndex);
    this.playerOut = false;
    this.heatRecorded = false;
    this.lastHeatResult = null;
    this.headlessRunning = false;
    this.lossReady = false;
    this.rankCandidate = 1;
    this.rankCandidateSince = 0;
    this.displayRank = 1;
    const seed = (this.cup.seed + Math.imul(heat, 0x9e3779b9)) >>> 0;
    this.createRouteSession({
      mode: 'CUP',
      seed,
      environmentSchedule: [{
        startStation: 0,
        endStation: Infinity,
        environmentId: ROAD_ENVIRONMENT_ORDER[environmentIndex]
      }],
      activeBehindMeters: 600,
      activeAheadMeters: 3600 + CONFIG.ROAD.FOG_FAR,
      frameOverlapMeters: 64,
      maxRetainedSamples: 8192,
      crossSectionProfile: getRoadCrossSectionProfile()
    });
    this.raceSim = new RaceSim({
      seed,
      heat,
      roster: this.cup.racers,
      difficulty: this.difficulty,
      lockedInEnabled: this.lockedInEnabled,
      ruleset: RULESET,
      roadXAt: roadX,
      playerVehicleId: this.playerVehicleId,
      playerVehicleBounds: this.player.userData.vehicleBounds,
      vehicleBoundsByRacerId: Object.fromEntries(
        [...this.npcModels].map(([id, model]) => [id, model.userData.vehicleBounds])
      )
    });
    this.bindRaceEvents(this.raceSim);
    this.physics = this.raceSim.getPlayer().physics;
    this.distance = this.raceSim.getPlayer().distance;
    this.score = 0;
    this.time = this.raceSim.timeRules.START_TIME;
    this.nextMarker = 1;
    this.track.setNextMarker(1);
    this.track.reset(Math.max(0, this.distance));
    this.traffic.sync(this.raceSim.traffic, 0);
    this.effects.reset();
    this.pickupView.visible = false;
    this.syncRacerModels(0);
    this.chase.update(1 / 60, this.distance, this.physics.lateral, 0, 0);
    this.audio.fadeOutMusic();
    this.countdownRemaining = CONFIG.GAME.COUNTDOWN_SECONDS;
    this.mode = 'countdown';
    const intro = heat === 1 ? consumeModeIntro('ELIMINATION_CUP') : '';
    this.hud.showCountdown(heat, '3', intro);
    this.updateCupHud();
  }

  update(dt) {
    if (this.activeMode === 'BUMP_JUMP' &&
        this.mode !== 'running' && this.bumpJumpCamera?.recovering) {
      this.updateBumpJumpCameraRecovery(dt);
      return;
    }
    if (this.mode === 'countdown') {
      this.countdownRemaining -= dt;
      const value = Math.max(1, Math.ceil(this.countdownRemaining));
      this.hud.updateCountdown(String(value));
      if (this.countdownRemaining <= 0) {
        this.raceSim.start();
        this.mode = 'running';
        this.hud.hideScreens();
        this.audio.startRaceMusic();
        this.audio.go();
      }
      return;
    }

    if (this.mode === 'running') {
      if (this.activeMode === 'BUMP_JUMP') this.updateBumpJump(dt);
      else if (this.activeMode === 'ENDLESS') this.updateEndless(dt);
      else this.updateCup(dt);
      return;
    }

  }

  updateCup(dt) {
    const controls = this.input.update();
    this.raceSim.step(dt, controls);
    if (this.mode !== 'running') return;

    const player = this.raceSim.getPlayer();
    this.physics = player.physics;
    this.distance = player.distance;
    this.advanceRouteWindow(this.distance);
    this.score = player.score || 0;
    this.time = player.timeBank.seconds;
    this.nextMarker = player.nextMarker;
    this.track.setNextMarker(player.nextMarker);
    this.traffic.sync(this.raceSim.traffic, dt);
    this.syncRacerModels(dt);
    this.updatePickupView(dt);
    if (player.alive && player.physics.result.offroad && Math.random() < 0.65) {
      const offroadPoint = sampleRoadSurfacePoint(this.distance - 2, this.physics.lateral, CONFIG.CAR.ROOT_GROUND_OFFSET + 0.5, this.roadPointScratch);
      this.effects.emit(offroadPoint.x, offroadPoint.y, offroadPoint.z, offroadPoint);
    }
    this.effects.update(dt);
    const lockedInMode = player.lockedIn?.mode;
    const currentHeatLockedIn = !!this.raceSim?.lockedInEnabled;
    const lockedInActive = currentHeatLockedIn && (lockedInMode === 'Active' || lockedInMode === 'Decaying');
    this.chase.update(dt, this.distance, player.lateral, player.physics.steer, player.physics.speed, lockedInActive);
    this.track.update(Math.max(0, this.distance), {
      speed: player.physics.speed, lateralVelocity: player.physics.lateralVelocity,
      steer: player.physics.steer, camera: this.camera, deltaSeconds: dt,
      qualityMode: this.r.qualityMode, renderScale: this.r.scale
    });
    this.audio.engine(player.physics.speed, currentHeatLockedIn ? (this.raceSim.lockedIn.bonusFor(player) || 0) : 0);
    this.updateCupHud(dt);
    this.updatePlacement();
    this.updateDevOverlay();
  }

  syncRacerModels(dt) {
    if (!this.raceSim) return;
    for (const racer of this.raceSim.racers) {
      const model = racer.isPlayer ? this.player : this.npcModels.get(racer.id);
      if (!model) continue;
      model.visible = racer.alive || racer.eliminationCause === 'WIN';
      const frame = sampleRoadSurfaceFrame(racer.distance, racer.lateral, this.roadFrameScratch);
      setObjectOnRoadFrame(
        model, frame, 0, CONFIG.CAR.ROOT_GROUND_OFFSET,
        racer.physics.steer * 0.07 + racer.physics.spin * 0.08, 0,
        this.roadTransformScratch
      );
      animateCar(model, racer.physics.speed, racer.physics.steer, dt);
    }
  }

  updatePickupView(dt) {
    const pickup = this.raceSim?.pickup;
    if (!pickup?.active) {
      this.pickupView.visible = false;
      return;
    }
    this.pickupView.visible = true;
    const pickupFrame = sampleRoadSurfaceFrame(pickup.z, pickup.lane, this.roadFrameScratch);
    // Face the clock toward the chase camera and spin it around its road-local forward axis.
    setObjectOnRoadFrame(
      this.pickupView, pickupFrame, 0, 1.65,
      Math.PI + Math.sin(this.raceSim.clock * 2) * 0.12,
      this.raceSim.clock * 0.8,
      this.roadTransformScratch
    );
  }

  updateCupHud(dt = 0) {
    if (!this.raceSim) return;
    const player = this.raceSim.getPlayer();
    const state = this.hudState;
    state.time = player.timeBank.seconds;
    state.score = player.score || 0;
    state.speed = player.physics.speed;
    state.distance = Math.max(0, player.distance);
    state.nextMarker = player.nextMarker;
    state.markerInterval = 1;
    state.unitsPerMile = CONFIG.GAME.GAME_UNITS_PER_MILE;
    state.lockedInMode = player.lockedIn?.mode || 'Idle';
    state.lockedInBonusPP = this.raceSim.lockedIn?.bonusFor(player) || 0;
    state.lockedInAppliedBonusPP = player.lockedIn ? this.raceSim.lockedIn.bonusFor(player) : 0;
    const currentHeatLockedIn = !!this.raceSim?.lockedInEnabled;
    state.lockedInEnabled = currentHeatLockedIn;
    this.hud.update(state);
    const active = currentHeatLockedIn && (state.lockedInMode === 'Active' || state.lockedInMode === 'Decaying');
    document.getElementById('game').classList.toggle('locked-in-active', active);
    const indicator = document.getElementById('locked-in-indicator');
    if (indicator) {
      indicator.classList.toggle('hidden', !active);
      const label = state.lockedInMode === 'Decaying' ? 'LOCKED IN · DECAYING +' : 'LOCKED IN +';
      indicator.textContent = label + state.lockedInBonusPP.toFixed(1) + '%';
    }
    const lockedInFx = document.getElementById('locked-in-fx');
    if (lockedInFx) {
      const intensity = Math.max(0, Math.min(1, state.lockedInBonusPP / CONFIG.LOCKED_IN.playerCapPP));
      lockedInFx.style.opacity = active ? String(intensity * 0.6) : '0';
    }
    if (active && state.lockedInBonusPP > 0) {
      this.wispTimer = (this.wispTimer || 0) - dt;
      if (this.wispTimer <= 0) {
        const intensity = Math.max(0, Math.min(1, state.lockedInBonusPP / CONFIG.LOCKED_IN.playerCapPP));
        const wispPoint = sampleRoadSurfacePoint(player.distance - 2, player.lateral,
          CONFIG.CAR.ROOT_GROUND_OFFSET + 0.55, this.roadPointScratch);
        this.effects.emitWisp(wispPoint.x, wispPoint.y, wispPoint.z, intensity, wispPoint);
        this.wispTimer = 0.12 - intensity * 0.07;
      }
    } else {
      this.wispTimer = 0;
    }
  }

  updatePlacement() {
    const sim = this.raceSim;
    const player = sim.getPlayer();
    let aliveCount = 0;
    let aheadCount = 0;
    for (const racer of sim.racers) {
      if (!racer.alive) continue;
      aliveCount++;
      if (racer.id !== 'player' && racer.distance > player.distance) aheadCount++;
    }
    if (!aliveCount || !player.alive) {
      this.hud.setPlacement(0, 0);
      return;
    }
    const candidate = aheadCount + 1;
    // Keep the rank valid when the denominator drops before the debounce settles.
    if (this.displayRank > aliveCount) this.displayRank = aliveCount;
    if (candidate !== this.rankCandidate) {
      this.rankCandidate = candidate;
      this.rankCandidateSince = sim.clock;
    } else if (candidate !== this.displayRank && sim.clock - this.rankCandidateSince >= 0.25) {
      this.displayRank = candidate;
    }
    const secondsToMarker = (player.nextMarker * CONFIG.TIME.UNITS_PER_MILE - player.distance) /
      Math.max(1, player.physics.speed);
    const danger = this.displayRank === aliveCount && secondsToMarker <= 8;
    this.hud.setPlacement(this.displayRank, aliveCount, danger);
  }

  updateDevOverlay() {
    if (!this.devEnabled || !this.devOverlay || !this.raceSim) return;
    const sim = this.raceSim;
    const player = sim.getPlayer();
    const alive = sim.aliveRacers().slice().sort((a, b) => b.distance - a.distance);
    const rank = alive.findIndex(racer => racer.id === 'player') + 1;
    const totals = player.timeBank.totals;
    const rows = sim.racers.map(racer => {
      const state = racer.lockedIn || sim.lockedIn.createState();
      const hasOpponentAhead = !!sim.lockedIn.directlyAheadRacer(racer);
      const target = racer.isPlayer ? CONFIG.CAR.MAX_SPEED :
        (sim.governorTargets.get(racer.id) || CONFIG.CAR.MAX_SPEED);
      const stepTime = state.mode === 'Pending' ? state.pendingRemaining :
        state.mode === 'Cooldown' ? state.cooldownRemaining : state.stepRemaining;
      const safeName = String(racer.name).replace(/[&<>"]/g, ch => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;'}[ch]));
      return '<div class="locked-in-debug-row"><b>' + safeName +
        (racer.isPlayer ? ' · PLAYER' : ' · NPC') + '</b>' +
        '<span>' + state.mode + ' · +' + state.bonusPP.toFixed(1) +
        ' pp · applied +' + sim.lockedIn.bonusFor(racer).toFixed(2) +
        ' pp · behind rival ' + (hasOpponentAhead ? 'YES' : 'NO') +
        ' · next ' + stepTime.toFixed(2) + ' s</span>' +
        '<span class="locked-in-debug-actions"><button type="button" data-locked-in-action="force" data-racer-id="' +
        racer.id + '"' + (sim.lockedInEnabled ? '' : ' disabled') + '>Force</button>' +
        '<button type="button" data-locked-in-action="reset" data-racer-id="' +
        racer.id + '">Reset</button></span></div>';
    });
    const telemetry = sim.lockedIn.snapshot();
    this.devOverlay.innerHTML =
      '<div class="locked-in-debug-head"><strong>LOCKED IN · DEBUG</strong>' +
      '<span>Feature ' + (sim.lockedInEnabled ? 'ON' : 'OFF') +
      ' · next heat setting ' + (this.lockedInEnabled ? 'ON' : 'OFF') + '</span></div>' +
      '<div class="locked-in-debug-note">Force/Reset act on the live race. NPC-only fast-forward is not available in this simulator.</div>' +
      '<div class="locked-in-debug-rows">' + rows.join('') + '</div>' +
      '<div class="locked-in-debug-telemetry">Activations ' + telemetry.activations +
      ' · average duration ' + telemetry.averageDuration.toFixed(2) +
      ' s · collision exits ' + telemetry.collisionExits +
      ' · average effective bonus ' + telemetry.averageBonus.toFixed(2) + ' pp</div>' +
      '<div class="locked-in-debug-legacy">Race T_ref ' + sim.timeRules.T_REF.toFixed(2) +
      's · start ' + sim.timeRules.START_TIME.toFixed(2) + 's · D=' +
      sim.timeRules.MARKER_DEFICIT_D + 's · marker +' + sim.timeRules.MARKER_BASE_BONUS.toFixed(2) +
      's · rank ' + rank + '/' + alive.length + ' · time ' + player.timeBank.seconds.toFixed(2) +
      's · earned marker/pickup/close ' + totals.marker.toFixed(1) + '/' +
      totals.pickup.toFixed(1) + '/' + totals.closeCall.toFixed(1) + '</div>';
  }

  handlePlayerOut() {
    if (this.playerOut) return;
    this.audio.startMenuMusic();
    this.playerOut = true;
    this.input.clear();
    this.mode = 'loss';
    this.lossReady = false;
    this.headlessRunning = !this.raceSim.finished;
    this.hud.showCupEvent('Loss', 'The heat continues while the remaining racers finish.', {
      kicker: 'ELIMINATED',
      buttonText: 'CONTINUE',
      buttonEnabled: false,
      showButton: true,
      onContinue: () => this.showHeatRanking(),
      onMainMenu: () => this.onResultsMainMenu?.()
    });

    Promise.resolve().then(async () => {
      try {
        if (this.raceSim && !this.raceSim.finished) {
          await this.raceSim.fastForward({ maxMsPerSlice: 6 });
        }
      } catch (error) {
        console.error('Headless heat completion failed; finalizing the current standings safely.', error);
        if (this.raceSim && !this.raceSim.finished) this.raceSim.director.finish();
      }
      if (this.raceSim?.result && !this.heatRecorded) this.recordHeatResult(this.raceSim.result);
      this.headlessRunning = false;
      this.lossReady = true;
      this.mode = 'result';
      this.hud.enableCupEventButton('CONTINUE');
    });
  }

  recordHeatResult(result) {
    if (this.heatRecorded || !this.cup) return;
    if (this.devEnabled && result.lockedIn) console.info('Locked In telemetry', result.lockedIn);
    this.cup.recordHeat(result);
    this.heatRecorded = true;
    this.lastHeatResult = result;
  }

  handleHeatEnd(result) {
    this.recordHeatResult(result);
    if (this.playerOut) {
      this.lossReady = true;
      return;
    }
    if (result.winnerId === 'player') {
      this.showWin();
    } else {
      this.handlePlayerOut();
    }
  }

  showWin() {
    if (this.mode === 'result' && this.lossReady) return;
    this.audio.startMenuMusic();
    this.mode = 'result';
    this.lossReady = true;
    this.showHeatRanking();
  }

  showHeatRanking() {
    if (!this.lastHeatResult && this.raceSim?.result) this.recordHeatResult(this.raceSim.result);
    if (!this.lastHeatResult) return;
    this.mode = 'heat-ranking';
    this.hud.showHeatRanking(this.lastHeatResult, this.cup.getStandings(), () => this.afterHeatResult(), () => this.onResultsMainMenu?.());
  }

  async afterHeatResult() {
    if (this.cup.heats.length < RULESET.heats) {
      const resultMode = this.mode;
      const nextHeat = this.cup.heats.length + 1;
      this.onPreparationProgress?.({ stage: 'start', mode: 'ELIMINATION_CUP', nextHeat });
      const audioResult = await this.audio.prepareRaceMusic({
        onProgress: progress => this.onPreparationProgress?.({
          ...progress,
          mode: 'ELIMINATION_CUP',
          nextHeat
        })
      });
      if (this.mode !== resultMode || this.mode !== 'heat-ranking') {
        this.audio.cancelRaceMusicPreparation();
        this.onPreparationComplete?.({ status: 'cancelled', mode: 'ELIMINATION_CUP', nextHeat });
        return;
      }
      this.onPreparationProgress?.({
        stage: 'complete',
        mode: 'ELIMINATION_CUP',
        nextHeat,
        audioReady: audioResult?.status === 'ready'
      });
      this.onPreparationComplete?.({
        status: 'ready',
        mode: 'ELIMINATION_CUP',
        nextHeat,
        audioReady: audioResult?.status === 'ready'
      });
      this.beginHeat(nextHeat);
      return;
    }
    const finalResult = this.cup.finish();
    this.mode = 'final-result';
    const playerStanding = finalResult.standings.find(entry => entry.id === 'player');
    const record = recordPersonalBest('ELIMINATION_CUP', playerStanding?.total || 0);
    this.hud.showFinalResult(finalResult, record, {
      onReplay: () => this.onResultsReplay?.('ELIMINATION_CUP'),
      onMainMenu: () => this.onResultsMainMenu?.(),
      onHighScores: () => this.onResultsHighScores?.()
    });
    this.onRunEnd?.({ mode: 'ELIMINATION_CUP', score: playerStanding?.total || 0, distanceMeters: this.distance });
  }

  playerVehicleKey(id, paintIndex) { return id + ':' + paintIndex; }

  setPlayerVehicle(id, paintIndex = getSelectedPaintIndex(id)) {
    if (this.mode !== 'start') return false;
    const selectedId = setSelectedVehicleId(id);
    const selectedPaintIndex = setSelectedPaintIndex(selectedId, paintIndex);
    const key = this.playerVehicleKey(selectedId, selectedPaintIndex);
    if (key === this.playerVehicleKey(this.playerVehicleId, this.playerPaintIndex)) return true;
    let model = this.playerVehicleModels.get(key);
    if (!model) {
      model = createVehicleModel(selectedId, { paintIndex: selectedPaintIndex });
      this.playerVehicleModels.set(key, model);
      this.scene.add(model);
    }
    if (this.player) this.player.visible = false;
    model.position.set(0, 0, 0);
    model.rotation.set(0, 0, 0);
    model.scale.setScalar(1);
    model.visible = true;
    this.player = model;
    this.playerVehicleId = selectedId;
    this.playerPaintIndex = selectedPaintIndex;
    this.traffic.setPlayerBounds(this.player.userData.vehicleBounds);
    return true;
  }

  returnToTitle() {
    this.cancelModePreparation();
    this.disposeRouteSession();
    this.bumpJumpRoad.clear();
    this.track.clearBumpJumpRoadZones();
    this.bumpJumpDestruction?.reset();
    this.bumpJumpDestructionLastTime = null;
    this.bumpJumpCrashCamera = null;
    this.bumpJumpDriverBubble?.clear();
    this.audio.setPaused(false);
    this.audio.startMenuMusic();
    this.audio.scheduleMenuPrefetch();
    this.track.resumeBackgroundPreparation?.();
    this.input.clear();
    this.cup = null;
    this.raceSim = null;
    this.playerOut = false;
    this.headlessRunning = false;
    this.lossReady = false;
    this.pickupView.visible = false;
    this.player.visible = false;
    for (const car of this.bumpJumpEnemies?.pool || []) car.model.visible = false;
    for (const car of this.traffic.cars) car.model.visible = false;
    for (const model of this.npcModels.values()) model.visible = false;
    this.mode = 'start';
    this.track.setFixedEnvironment(null);
    this.activeMode = CONFIG.MODE;
    this.hud.setMode('DEFAULT');
    this.hud.showStart();
  }

  startBumpJump() {
    // Bump & Jump keeps its dedicated road and hazard systems; Forest may activate
    // its separate mountain elevation provider without using Cup/Endless patterns.
    this.disposeRouteSession();
    this.track.setFixedEnvironment(this.selectedEnvironmentIndex);
    this.activeMode = 'BUMP_JUMP';
    this.cup = null;
    this.raceSim = null;
    // The Bump & Jump mode has its own opponent field; hide civilian traffic
    // models retained by the shared Traffic manager while this mode is active.
    for (const car of this.traffic.cars) car.model.visible = false;
    for (const model of this.npcModels.values()) model.visible = false;
    this.pickupView.visible = false;
    this.physics = new Physics();
    this.resetBumpJump();
    this.mode = 'running';
    this.hud.hideScreens();
    this.hud.setMode('BUMP_JUMP');
    this.audio.startRaceMusic();
  }

  resetBumpJump() {
    this.bumpJumpDestruction.reset();
    this.bumpJumpDestructionLastTime = null;
    this.bumpJumpCrashCamera = null;
    this.bumpJumpDriverBubble.resetRun();
    this.physics.reset();
    this.bumpJumpJump.reset();
    this.bumpJumpCamera.reset();
    this.bumpJumpLastPhase = 'ground';
    this.bumpJumpTutorial.reset();
    this.bumpJumpInteractions.reset();
    this.bumpJumpDebris.reset();
    this.bumpJumpPreviousHeight = 0;
    this.distance = 0;
    this.score = 0;
    this.time = 0;
    this.nextMarker = 1;
    this.track.setNextMarker(1);
    const runSeed = (Date.now() ^ Math.floor(performance.now() * 1000)) >>> 0;
    this.bumpJumpRoad.reset(runSeed, this.selectedEnvironmentIndex);
    this.track.setBumpJumpRoadZones(this.bumpJumpRoad.getPathZones());
    this.bumpJumpRoad.pathZonesDirty = false;
    this.track.reset(0);
    this.bumpJumpEnemies.reset({
      distance: 0,
      speed: this.physics.speed,
      lateral: this.physics.lateral,
      lateralVelocity: this.physics.lateralVelocity,
      steer: this.physics.steer,
      seed: runSeed
    });
    this.effects.reset();
    this.bumpJumpCollisions.reset();
    this.player.position.set(roadX(0), roadY(0) + CONFIG.CAR.ROOT_GROUND_OFFSET, 0);
    this.player.visible = true;
    this.player.rotation.set(0, 0, 0);
    this.chase.update(1 / 60, 0, 0, 0, 0);
    this.hud.setPlacement(0, 0);
    this.updateBumpJumpHud();
  }

  updateBumpJump(dt) {
    const controls = this.input.update();
    const playerBounds = this.player.userData.vehicleBounds;
    const previousJumpPhase = this.bumpJumpLastPhase || 'ground';
    const jumpMotion = this.bumpJumpJump.update(dt, this.physics.speed, controls.jump);
    const jumpPresentation = CONFIG.BUMP_JUMP.PRESENTATION;
    const dustX = roadX(this.distance) + this.physics.lateral;
    const dustY = roadY(this.distance) + CONFIG.ROAD.SURFACE_HALF_THICKNESS + 0.04;
    if (jumpMotion.launched) {
      this.audio.jump();
      this.effects.emitJumpBurst(
        dustX, dustY, this.distance, jumpPresentation.TAKEOFF_DUST_PARTICLES, 1.15
      );
      for (let i = 0; i < 7; i++) this.effects.spark(dustX, dustY + 0.12, this.distance);
    }
    if (jumpMotion.phase === 'arrival' && previousJumpPhase !== 'arrival') {
      this.audio.landing();
      this.effects.emitJumpBurst(
        dustX, dustY, this.distance, jumpPresentation.LANDING_DUST_PARTICLES, 0.9
      );
      for (let i = 0; i < 9; i++) this.effects.spark(dustX, dustY + 0.08, this.distance);
    }
    this.bumpJumpLastPhase = jumpMotion.phase;
    const previousDistance = this.distance;
    const previousLateral = this.physics.lateral;
    const previousSpeed = this.physics.speed;
    const barrierImpactBefore = this.physics.barrierImpactSerial;
    const airSteer = typeof controls.steer === 'number' ? controls.steer : Number(controls.right) - Number(controls.left);
    const physicsControls = jumpMotion.inAir
      ? {
          ...controls,
          steer: airSteer * CONFIG.BUMP_JUMP.JUMP.AIR_STEERING_MULTIPLIER,
          throttle: 0,
          brake: 0
        }
      : controls;
    const result = this.physics.update(dt, {
      ...physicsControls,
      vehicleHalfWidth: playerBounds?.barrierHalfWidth ?? CONFIG.CAR.BODY_HALF_WIDTH,
      impactLateralResponse: CONFIG.BUMP_JUMP.COLLISIONS.IMPACT_LATERAL_RESPONSE
    });
    if (jumpMotion.preserveSpeed !== null) this.physics.speed = jumpMotion.preserveSpeed;
    this.distance += this.physics.speed * dt;
    if (this.physics.barrierImpactSerial !== barrierImpactBefore && !jumpMotion.inAir) {
      this.endBumpJump('RAIL');
      return;
    }
    // Make newly planned road pieces available to enemy route planning in
    // this same frame; the road update below still owns player hazard checks.
    this.bumpJumpRoad.planAhead(this.distance);
    this.bumpJumpEnemies.update(dt, {
      distance: this.distance, lateral: this.physics.lateral,
      lateralVelocity: this.physics.lateralVelocity, steer: this.physics.steer,
      speed: this.physics.speed,
      acceleration: dt > 0 ? (this.physics.speed - previousSpeed) / dt : 0
    }, this.bumpJumpHazards, this.bumpJumpRoad.getNpcHazards());
    this.recordBumpJumpDestroyedEnemies(performance.now());
    let enemies = this.bumpJumpEnemies.getActive();
    const bumpJumpDifficulty = this.getBumpJumpDifficulty(this.distance);
    const warningsBefore = this.bumpJumpDebris.warnings.length;
    this.bumpJumpDebris.update(dt, this.distance, enemies, bumpJumpDifficulty);
    if (this.bumpJumpDebris.warnings.length > warningsBefore) this.audio.semiDrop();
    const roadHazardResult = this.bumpJumpRoad.update({
      distance: this.distance,
      previousDistance,
      lateral: this.physics.lateral,
      previousLateral,
      jumpHeight: jumpMotion.height || 0,
      jumping: !!jumpMotion.inAir,
      playerHalfLength: playerBounds?.bumpHalfLength ?? CONFIG.TRAFFIC.COLLISION_DISTANCE / 2,
      playerHalfWidth: playerBounds?.bumpHalfWidth ?? CONFIG.CAR.BODY_HALF_WIDTH,
      enemies,
      debris: this.bumpJumpDebris
    });
    if (this.bumpJumpRoad.pathZonesDirty) {
      this.track.setBumpJumpRoadZones(this.bumpJumpRoad.getPathZones());
      this.bumpJumpRoad.pathZonesDirty = false;
    }
    if (roadHazardResult.collision) {
      this.endBumpJump(roadHazardResult.reason || 'ROAD HAZARD');
      return;
    }
    const playerState = {
      id: 'bump-player', isPlayer: true,
      z: this.distance, distance: this.distance, prevZ: previousDistance,
      lane: this.physics.lateral, prevLane: previousLateral,
      halfLength: playerBounds?.bumpHalfLength ?? CONFIG.TRAFFIC.COLLISION_DISTANCE / 2,
      halfWidth: playerBounds?.bumpHalfWidth ?? CONFIG.CAR.BODY_HALF_WIDTH,
      bottomHeight: jumpMotion.height || 0,
      vehicleHeight: playerBounds?.bumpHeight ?? CONFIG.BUMP_JUMP.COLLISIONS.PLAYER_HEIGHT,
      physics: this.physics
    };
    const jumpInteractions = this.bumpJumpInteractions.update({
      jumpMotion,
      previousHeight: this.bumpJumpPreviousHeight,
      player: playerState,
      enemies,
      hazards: this.bumpJumpHazards
    });
    this.recordBumpJumpDestroyedEnemies(performance.now());
    this.bumpJumpPreviousHeight = jumpMotion.height || 0;
    if (jumpInteractions.debrisCrash) {
      this.endBumpJump('DEBRIS');
      return;
    }
    enemies = this.bumpJumpEnemies.getActive();
    const semiFatal = this.bumpJumpCollisions.update(dt, playerState, enemies);
    const bubbleEventTime = performance.now();
    for (const npc of this.bumpJumpCollisions.playerBumpEvents) {
      this.bumpJumpDriverBubble.recordNpcBump(npc, bubbleEventTime);
    }
    this.bumpJumpCollisions.playerBumpEvents.length = 0;
    this.recordBumpJumpDestroyedEnemies(bubbleEventTime);
    if (!semiFatal && this.bumpJumpCollisions.impactedThisStep.has(playerState.id)) this.audio.bump();
    if (semiFatal) {
      this.endBumpJump('SEMI');
      return;
    }
    this.distance = playerState.z;
    this.bumpJumpDriverBubble.checkMileMarkers(
      this.distance, CONFIG.GAME.GAME_UNITS_PER_MILE, performance.now()
    );
    // Contact responses cannot bleed forward momentum during the committed hop.
    if (jumpMotion.preserveSpeed !== null) this.physics.speed = jumpMotion.preserveSpeed;
    if (jumpInteractions.speedLoss > 0) {
      this.physics.speed = Math.max(8, this.physics.speed - jumpInteractions.speedLoss);
    }
    for (const enemy of enemies) {
      enemy.model.position.set(roadX(enemy.z) + enemy.lane,
        roadY(enemy.z) + enemy.model.userData.rootGroundOffset, enemy.z);
      enemy.model.rotation.y = (roadX(enemy.z + 2) - roadX(enemy.z - 2)) / 4 +
        enemy.physics.steer * 0.07 + enemy.physics.spin * 0.08;
      enemy.model.rotation.x = -(roadY(enemy.z + 1) - roadY(enemy.z - 1)) / 2;
      animateCar(enemy.model, enemy.speed, enemy.physics.steer, dt);
    }
    const miles = this.distance / CONFIG.GAME.GAME_UNITS_PER_MILE;
    this.score = miles * CONFIG.BUMP_JUMP.POINTS_PER_MILE;
    if (result.offroad && Math.random() < 0.65)
      this.effects.emit(this.player.position.x, this.player.position.y + 0.5, this.distance - 2);
    this.effects.update(dt);
    this.player.position.set(roadX(this.distance) + this.physics.lateral,
      roadY(this.distance) + CONFIG.CAR.ROOT_GROUND_OFFSET + this.bumpJumpJump.height,
      this.distance);
    this.player.rotation.y = (roadX(this.distance + 2) - roadX(this.distance - 2)) / 4 +
      this.physics.steer * 0.07 + this.physics.spin * 0.08;
    this.player.rotation.x = -(roadY(this.distance + 1) - roadY(this.distance - 1)) / 2;
    animateCar(this.player, this.physics.speed, this.physics.steer, dt, jumpMotion.pose);
    const normalCameraPose = this.chase.update(
      dt, this.distance, this.physics.lateral, this.physics.steer,
      this.physics.speed, false, true
    );
    this.bumpJumpCamera.update(
      dt, jumpMotion, this.player, enemies, normalCameraPose, this.reducedMotion
    );
    const destructionFocus = this.reducedMotion
      ? null : this.bumpJumpDestruction.getCameraFocus();
    if (destructionFocus?.weight > 0) {
      const chaseOrientation = this.camera.quaternion.clone();
      this.camera.lookAt(destructionFocus.position);
      const wreckOrientation = this.camera.quaternion.clone();
      this.camera.quaternion.copy(chaseOrientation).slerp(
        wreckOrientation, destructionFocus.weight
      );
    }
    this.camera.updateMatrixWorld(true);
    this.track.update(this.distance, {
      speed: this.physics.speed, lateralVelocity: this.physics.lateralVelocity,
      steer: this.physics.steer, camera: this.camera, deltaSeconds: dt,
      qualityMode: this.r.qualityMode, renderScale: this.r.scale
    });
    this.updateBumpJumpRearWarning(enemies);
    this.updateBumpJumpTutorial(dt, enemies, jumpMotion);
    this.bumpJumpEnemies.updateOffscreenLifecycle(dt, this.distance, car => {
      const point = this.bumpJumpScreenPoint;
      point.set(
        car.model.position.x,
        car.model.position.y + Math.max(0.5, car.vehicleHeight * 0.45),
        car.model.position.z
      ).project(this.camera);
      return point.z >= -1 && point.z <= 1 &&
        point.x >= -1.08 && point.x <= 1.08 &&
        point.y >= -1.08 && point.y <= 1.08;
    });
    this.audio.engine(this.physics.speed);
    this.updateBumpJumpHud();
  }

  recordBumpJumpDestroyedEnemies(now) {
    for (const npc of this.bumpJumpEnemies.pool) {
      if (npc.bumpJumpDestroyed && !npc.bumpJumpDestructionCaptured) {
        const groundOffset = npc.model.userData.rootGroundOffset ??
          CONFIG.CAR.ROOT_GROUND_OFFSET;
        npc.model.position.set(
          roadX(npc.z) + npc.lane,
          roadY(npc.z) + groundOffset,
          npc.z
        );
        npc.model.rotation.y = (roadX(npc.z + 2) - roadX(npc.z - 2)) / 4 +
          (npc.physics?.steer || 0) * 0.07 + (npc.physics?.spin || 0) * 0.08;
        npc.model.rotation.x = -(roadY(npc.z + 1) - roadY(npc.z - 1)) / 2;
        const captured = this.bumpJumpDestruction.capture(
          npc, npc.bumpJumpDestructionCause || 'unknown'
        );
        if (captured && !this.headlessRunning) {
          if (npc.vehicleType === 'semi') this.audio.semiWreck();
          else if (npc.vehicleType === 'box-truck') this.audio.boxTruckWreck();
          else if (npc.vehicleType === 'suv') this.audio.suvWreck();
          else if (npc.vehicleType === 'pickup') this.audio.pickupWreck();
        }
      }
      if (npc.bumpJumpDestroyed) this.bumpJumpDriverBubble.recordNpcDestruction(npc, now);
    }
  }

  updateRealTime(now) {
    const current = Number.isFinite(now) ? now : performance.now();
    const previous = this.bumpJumpDestructionLastTime;
    this.bumpJumpDestructionLastTime = current;
    const dt = previous == null ? 0 : Math.min(0.05, Math.max(0, (current - previous) / 1000));
    this.bumpJumpDestruction?.update(this.mode === 'paused' ? 0 : dt);
    const crashCamera = this.bumpJumpCrashCamera;
    if (crashCamera && this.mode === 'over') {
      crashCamera.elapsed += dt;
      const progress = Math.min(1, crashCamera.elapsed / crashCamera.duration);
      const eased = 1 - Math.pow(1 - progress, 3);
      this.camera.position.lerpVectors(
        crashCamera.fromPosition, crashCamera.toPosition, eased
      );
      this.camera.quaternion.copy(crashCamera.fromQuaternion).slerp(
        crashCamera.toQuaternion, eased
      );
      this.camera.updateMatrixWorld(true);
      if (crashCamera.elapsed >= crashCamera.duration + crashCamera.hold) {
        this.bumpJumpCrashCamera = null;
      }
    }
    this.bumpJumpDriverBubble?.updateRealTime(now, this);
  }

  updateBumpJumpTutorial(dt, enemies, jumpMotion) {
    const element = this.bumpJumpTutorialElement;
    if (!element) return;
    const mileUnits = CONFIG.GAME.GAME_UNITS_PER_MILE;
    const semiAhead = enemies.some(car =>
      car.bumpJumpActive && !car.bumpJumpDestroyed && car.vehicleType === 'semi' &&
      car.z > this.distance && car.z - this.distance <= 260
    );
    const debrisCue = this.bumpJumpDebris.warnings.length > 0 ||
      this.bumpJumpDebris.hazards.some(hazard =>
        hazard.bumpJumpActive && !hazard.bumpJumpDestroyed && !hazard.bumpJumpCleared
      );
    const step = this.bumpJumpTutorial.update({
      dt,
      distance: this.distance,
      mileUnits,
      semiAhead,
      debrisCue,
      jumpLaunched: !!jumpMotion?.launched
    });
    if (!step) {
      element.classList.add('hidden');
      return;
    }
    const heading = element.querySelector('.tutorial-heading');
    const tag = element.querySelector('[data-tutorial-tag]');
    const copy = element.querySelector('[data-tutorial-copy]');
    if (heading) heading.textContent = 'FIRST MILE · TIP ' + step.index + '/' + step.total;
    if (tag) {
      tag.textContent = step.tag;
      tag.className = 'tutorial-' + step.id;
    }
    if (copy) copy.textContent = step.copy;
    element.classList.remove('hidden');
  }

  updateBumpJumpRearWarning(enemies) {
    const element = this.bumpJumpRearWarningElement;
    if (!element) return;
    let threat = null;
    for (const car of enemies) {
      if (!car.bumpJumpActive || car.bumpJumpDestroyed) continue;
      const gap = this.distance - car.z;
      if (gap <= 0 || gap > 105) continue;
      const point = this.bumpJumpScreenPoint;
      point.set(car.model.position.x, car.model.position.y + Math.max(0.5, car.vehicleHeight * 0.45), car.model.position.z).project(this.camera);
      const offscreen = point.z < -1 || point.z > 1 || point.x < -1.04 || point.x > 1.04 || point.y < -1.04 || point.y > 1.04;
      if (!offscreen) continue;
      if (!threat || gap < threat.gap) {
        const side = point.x < -1.04 ? 'LEFT' : point.x > 1.04 ? 'RIGHT' :
          car.lane < this.physics.lateral - 0.8 ? 'LEFT' : car.lane > this.physics.lateral + 0.8 ? 'RIGHT' : 'CENTER';
        threat = { gap, side };
      }
    }
    const active = !!threat;
    element.classList.toggle('hidden', !active);
    element.classList.toggle('danger', active && threat.gap < 34);
    if (active) element.textContent = 'REAR THREAT · ' + threat.side;
  }

  updateBumpJumpHud() {
    const difficulty = getBumpJumpDifficulty(this.distance);
    if (this.bumpJumpDifficultyElement) {
      this.bumpJumpDifficultyElement.textContent = difficulty.capped
        ? 'MAX DIFFICULTY · STAGE ' + difficulty.stage + '/' + difficulty.stageCount
        : 'STAGE ' + difficulty.stage + '/' + difficulty.stageCount + ' · NEXT IN ' +
          (difficulty.distanceToNext / CONFIG.GAME.GAME_UNITS_PER_MILE).toFixed(2) + ' MI';
      this.bumpJumpDifficultyElement.dataset.stage = String(difficulty.stage);
    }
    const jumpStatus = this.bumpJumpJump.airborne
      ? { state: 'airborne', label: 'AIRBORNE' }
      : this.bumpJumpJump.cooldownRemaining > 0
        ? {
            state: 'cooldown',
            label: 'COOLDOWN ' + this.bumpJumpJump.cooldownRemaining.toFixed(1) + 's'
          }
        : this.bumpJumpJump.canJump(this.physics.speed)
          ? { state: 'ready', label: 'JUMP READY' }
          : { state: 'locked', label: 'BUILD SPEED' };
    this.hud.updateBumpJump({
      score: this.score,
      speed: this.physics.speed,
      distance: this.distance,
      unitsPerMile: CONFIG.GAME.GAME_UNITS_PER_MILE,
      jumpStatus
    });
  }

  updateBumpJumpCameraRecovery(dt) {
    const normalPose = this.chase.update(
      dt, this.distance, this.physics.lateral, this.physics.steer,
      this.physics.speed, false, true
    );
    this.bumpJumpCamera.update(
      dt, { cameraPhase: 'none' }, this.player, [], normalPose, this.reducedMotion
    );
    this.camera.updateMatrixWorld(true);
  }

  createBumpJumpPlayerCrash() {
    if (this.headlessRunning || !this.player || !this.bumpJumpDestruction) return null;

    // Keep the reusable player model intact for restart and other game modes.
    // The crash owns a fresh instance with the exact selected model and paint.
    const wreckModel = createVehicleModel(this.playerVehicleId, {
      paintIndex: this.playerPaintIndex
    });
    wreckModel.position.set(
      roadX(this.distance) + (this.physics?.lateral || 0),
      roadY(this.distance) +
        (this.player.userData.rootGroundOffset ?? CONFIG.CAR.ROOT_GROUND_OFFSET) +
        (this.bumpJumpJump?.height || 0),
      this.distance
    );
    wreckModel.rotation.copy(this.player.rotation);
    wreckModel.scale.copy(this.player.scale);
    this.scene.add(wreckModel);

    const crashVehicle = {
      id: 'bump-player-crash',
      vehicleType: 'player',
      vehicleModelId: this.playerVehicleId,
      model: wreckModel,
      physics: this.physics,
      lane: this.physics?.lateral ?? 0,
      vehicleHeight: this.player.userData.vehicleBounds?.heightAboveRoad ?? 1.4
    };
    if (!this.bumpJumpDestruction.capture(crashVehicle, 'player-crash')) {
      this.scene.remove(wreckModel);
      return null;
    }

    this.player.visible = false;
    if (!this.reducedMotion) {
      const fromPosition = this.camera.position.clone();
      const fromQuaternion = this.camera.quaternion.clone();
      const targetPosition = wreckModel.position.clone();
      const vehicleYaw = wreckModel.rotation.y || 0;
      const toPosition = targetPosition.clone().add(
        new THREE.Vector3(0, 4.35, -8.4).applyAxisAngle(new THREE.Vector3(0, 1, 0), vehicleYaw)
      );
      this.camera.position.copy(toPosition);
      this.camera.lookAt(targetPosition.clone().add(
        new THREE.Vector3(0, 0.85, 1.0).applyAxisAngle(new THREE.Vector3(0, 1, 0), vehicleYaw)
      ));
      const toQuaternion = this.camera.quaternion.clone();
      this.camera.position.copy(fromPosition);
      this.camera.quaternion.copy(fromQuaternion);
      this.bumpJumpCrashCamera = {
        fromPosition, fromQuaternion, toPosition, toQuaternion,
        elapsed: 0, duration: 0.46, hold: 1.25
      };
    }
    return wreckModel;
  }

  endBumpJump(reason = 'CRASH') {
    if (this.mode !== 'running' || this.activeMode !== 'BUMP_JUMP') return;
    this.bumpJumpDriverBubble.clear();
    this.createBumpJumpPlayerCrash();
    this.audio.startMenuMusic();
    this.bumpJumpCamera.interrupt();
    this.mode = 'over';
    this.input.clear();
    if (reason === 'RAIL') this.audio.railCrash();
    else if (reason === 'DEBRIS' || reason === 'SEMI') this.audio.debrisImpact();
    else this.audio.crash();
    this.audio.playerWreck?.();
    this.hud.showPopup(reason === 'RAIL' ? 'RAIL CRASH' : reason === 'SEMI' ? 'SEMI IMPACT' : 'WRECKED');
    const miles = this.distance / CONFIG.GAME.GAME_UNITS_PER_MILE;
    const record = recordPersonalBest('BUMP_JUMP', Math.floor(this.score));
    this.hud.showBumpJumpOver(this.score, miles, record, reason, {
      onReplay: () => this.onResultsReplay?.('BUMP_JUMP'),
      onMainMenu: () => this.onResultsMainMenu?.(),
      onHighScores: () => this.onResultsHighScores?.()
    });
    this.onRunEnd?.({ mode: 'BUMP_JUMP', score: Math.floor(this.score), distanceMeters: this.distance });
  }

  startEndless() {
    // Endless starts at a seeded environment in the fixed six-segment cycle. The
    // journey then follows the same directed cycle without random mid-run swaps.
    const seed = (Date.now() ^ Math.floor(performance.now() * 1000)) >>> 0;
    const environmentSpan = 3 * CONFIG.GAME.GAME_UNITS_PER_MILE;
    const journeyCycle = [
      { environmentId: 'city' },
      { environmentId: 'coast' },
      { environmentId: 'desert' },
      { environmentId: 'forest', experienceProfileId: 'forest-uphill' },
      { environmentId: 'snow' },
      { environmentId: 'forest', experienceProfileId: 'forest-downhill' }
    ];
    const startEnvironmentIndex = seed % journeyCycle.length;
    const environmentSchedule = journeyCycle.map((_, offset) =>
      journeyCycle[(startEnvironmentIndex + offset) % journeyCycle.length]
    ).map((entry, index) => ({
      startStation: index * environmentSpan,
      endStation: (index + 1) * environmentSpan,
      ...entry
    }));
    this.createRouteSession({
      mode: 'ENDLESS',
      seed,
      environmentSchedule,
      repeatEnvironmentSchedule: true,
      transitionDistance: 1207,
      activeBehindMeters: 600,
      activeAheadMeters: 3600 + CONFIG.ROAD.FOG_FAR,
      frameOverlapMeters: 64,
      maxRetainedSamples: 8192,
      crossSectionProfile: getRoadCrossSectionProfile()
    });
    this.track.setFixedEnvironment(null);
    this.bumpJumpRoad.clear();
    this.track.clearBumpJumpRoadZones();
    this.activeMode = 'ENDLESS';
    this.cup = null;
    this.raceSim = null;
    for (const model of this.npcModels.values()) model.visible = false;
    this.pickupView.visible = false;
    this.physics = new Physics();
    this.resetEndless();
    this.mode = 'running';
    this.hud.hideScreens();
    const intro = consumeModeIntro('ENDLESS');
    if (intro) this.hud.showModeIntro(intro);
    this.audio.startRaceMusic();
  }

  resetEndless() {
    this.physics.reset();
    this.distance = 0;
    this.score = 0;
    this.time = CONFIG.GAME.START_TIME;
    this.nextMarker = 1;
    this.track.setNextMarker(1);
    this.track.reset(0);
    this.traffic.reset(0);
    this.effects.reset();
    const startFrame = sampleRoadSurfaceFrame(0, 0, this.roadFrameScratch);
    setObjectOnRoadFrame(this.player, startFrame, 0, CONFIG.CAR.ROOT_GROUND_OFFSET, 0, 0, this.roadTransformScratch);
    this.player.visible = true;
    this.chase.update(1 / 60, 0, 0, 0, 0);
    this.hud.setPlacement(0, 0);
    this.updateHud();
  }

  updateEndless(dt) {
    const controls = this.input.update();
    const previous = this.distance;
    const previousLateral = this.physics.lateral;
    const result = this.physics.update(dt, {
      ...controls,
      vehicleHalfWidth: this.player.userData.vehicleBounds?.barrierHalfWidth ?? CONFIG.CAR.BODY_HALF_WIDTH
    });
    this.distance += this.physics.speed * dt;
    this.advanceRouteWindow(this.distance);
    const miles = (this.distance - previous) / CONFIG.GAME.GAME_UNITS_PER_MILE;
    this.score += miles * CONFIG.SCORING.POINTS_PER_MILE * (1 + CONFIG.SCORING.SPEED_WEIGHT * result.ratio);
    this.time = Math.max(0, this.time - dt);
    const gateZ = this.nextMarker * CONFIG.GAME.MARKER_INTERVAL * CONFIG.GAME.GAME_UNITS_PER_MILE;
    if (previous < gateZ && this.distance >= gateZ) {
      if (Math.abs(this.physics.lateral) < CONFIG.ROAD.HALF_WIDTH - 1) {
        this.time += CONFIG.GAME.MARKER_BONUS;
        this.hud.showPopup('+' + CONFIG.GAME.MARKER_BONUS + ' SEC');
        this.audio.marker();
      } else {
        this.hud.showPopup('GATE MISSED');
      }
      this.nextMarker++;
      this.track.setNextMarker(this.nextMarker);
    }
    this.traffic.update(
      dt, this.distance, this.physics.lateral, () => this.collision(),
      this.physics, previous, previousLateral
    );
    if (result.offroad && Math.random() < 0.65) {
      const offroadPoint = sampleRoadSurfacePoint(this.distance - 2, this.physics.lateral,
        CONFIG.CAR.ROOT_GROUND_OFFSET + 0.5, this.roadPointScratch);
      this.effects.emit(offroadPoint.x, offroadPoint.y, offroadPoint.z, offroadPoint);
    }
    this.effects.update(dt);
    const playerFrame = sampleRoadSurfaceFrame(this.distance, this.physics.lateral, this.roadFrameScratch);
    setObjectOnRoadFrame(
      this.player, playerFrame, 0, CONFIG.CAR.ROOT_GROUND_OFFSET,
      this.physics.steer * 0.07 + this.physics.spin * 0.08, 0,
      this.roadTransformScratch
    );
    animateCar(this.player, this.physics.speed, this.physics.steer, dt);
    this.chase.update(dt, this.distance, this.physics.lateral, this.physics.steer, this.physics.speed);
    this.track.update(this.distance, {
      speed: this.physics.speed, lateralVelocity: this.physics.lateralVelocity,
      steer: this.physics.steer, camera: this.camera, deltaSeconds: dt,
      qualityMode: this.r.qualityMode, renderScale: this.r.scale
    });
    this.audio.engine(this.physics.speed);
    this.updateHud();
    if (this.time <= 0) this.end();
  }

  updateHud() {
    this.hud.update(this.hudState = {
      time: this.time,
      score: this.score,
      speed: this.physics.speed,
      distance: this.distance,
      nextMarker: this.nextMarker,
      markerInterval: CONFIG.GAME.MARKER_INTERVAL,
      unitsPerMile: CONFIG.GAME.GAME_UNITS_PER_MILE
    });
  }

  collision() {
    if (this.physics.collide()) this.audio.crash();
  }

  pause() {
    if (this.mode !== 'running') return;
    this.audio.setPaused(true);
    this.mode = 'paused';
    this.input.clear();
    this.hud.showPaused();
  }

  resume() {
    if (this.mode !== 'paused') return;
    this.mode = 'running';
    this.audio.setPaused(false);
    this.hud.hidePaused();
  }

  end() {
    if (this.mode !== 'running') return;
    this.audio.startMenuMusic();
    this.mode = 'over';
    this.input.clear();
    const miles = this.distance / CONFIG.GAME.GAME_UNITS_PER_MILE;
    const record = recordPersonalBest('ENDLESS', Math.floor(this.score));
    this.hud.showGameOver(this.score, miles, record, {
      onReplay: () => this.onResultsReplay?.('ENDLESS'),
      onMainMenu: () => this.onResultsMainMenu?.(),
      onHighScores: () => this.onResultsHighScores?.()
    });
    this.onRunEnd?.({ mode: 'ENDLESS', score: Math.floor(this.score), distanceMeters: this.distance });
  }

  shouldTick() {
    return this.mode === 'countdown' || this.mode === 'running';
  }

  shouldRender() {
    return !this.headlessRunning;
  }
}
