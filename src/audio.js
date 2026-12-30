import { AUDIO_ASSETS, RACE_MUSIC_FILES } from './assets/AssetManifest.js';

const nowMs = () => globalThis.performance?.now?.() ?? Date.now();
const abortError = () => {
  const error = new Error('Audio asset preparation was cancelled');
  error.name = 'AbortError';
  return error;
};

export class AudioEngine {
  constructor() {
    this.context = null;
    this.master = null;
    this.osc = null;
    this.gain = null;
    this.filter = null;
    this.muted = false;
    this.musicActive = false;
    this.musicBuffers = new Map();
    this.musicLoadControllers = new Map();
    this.decodedMusicBytes = new Map();
    this.musicRequestToken = 0;
    this.pendingMusic = null;
    this.musicActivationPromise = null;
    this.musicActivationRequest = null;
    this.musicActivationKey = null;
    this.currentTrack = null;
    this.audioUnlocked = false;
    this.preparedRaceTrack = null;
    this.racePreparationToken = 0;
    this.lastRacePreparation = null;
    this.menuPrefetchTimer = null;
    this.menuPrefetchController = null;
    this.menuPrefetchPromise = null;
    this.prefetchedMenuArrayBuffer = null;
    this.masterVolume = 0.24;
    this.paused = false;
    this.musicFadeSeconds = 0.75;
    this.preparedRaceTrack = null;
  }

  ensureContext() {
    if (this.context) return true;
    const AudioContextClass = typeof window !== 'undefined'
      ? window.AudioContext || window.webkitAudioContext
      : null;
    if (!AudioContextClass) return false;

    this.context = new AudioContextClass();
    this.master = this.context.createGain();
    this.master.gain.value = this.muted ? 0 : this.masterVolume * (this.paused ? 0.5 : 1);
    this.master.connect(this.context.destination);
    this.osc = this.context.createOscillator();
    this.osc.type = 'sawtooth';
    this.gain = this.context.createGain();
    this.gain.gain.value = 0.001;
    this.filter = this.context.createBiquadFilter();
    this.filter.type = 'lowpass';
    this.filter.frequency.value = 650;
    this.osc.connect(this.filter);
    this.filter.connect(this.gain);
    this.gain.connect(this.master);
    this.osc.start();
    return true;
  }

  async start() {
    if (!this.ensureContext()) return false;
    if (this.context.state === 'suspended') await this.context.resume();
    this.audioUnlocked = this.context.state === 'running';

    // Audio readiness must not hold up gameplay initialization. Buffer fetch and
    // decoding continue asynchronously after the user gesture has unlocked audio.
    if (this.audioUnlocked) {
      void this.activatePendingMusic().catch(error =>
        console.warn('Pending music activation failed:', error));
    }
    return this.audioUnlocked;
  }

  engine(speed, lockedInBonusPP = 0) {
    if (!this.context) return;
    const now = this.context.currentTime;
    const intensity = Math.max(0, Math.min(1, lockedInBonusPP / 8));
    this.osc.frequency.setTargetAtTime(55 + speed * 2.2 + intensity * 10, now, 0.08);
    this.gain.gain.setTargetAtTime((0.012 + speed / 76 * 0.045) * (1 + intensity * 0.12), now, 0.1);
    if (this.filter) this.filter.frequency.setTargetAtTime(650 + intensity * 260, now, 0.12);
  }

  // Menu music is kept separate from the complete eligible race playlist.
  // The playlist is explicit so unrelated audio assets are never selected.
  startMusic() {
    return this.startRaceMusic();
  }

  startMenuMusic() {
    const asset = AUDIO_ASSETS.menuMusic;
    if (this.currentTrack?.key === 'menu' ||
        this.pendingMusic?.key === 'menu' ||
        this.musicActivationKey === 'menu') return true;
    return this.requestMusic('menu', asset.url);
  }

  startRaceMusic() {
    const prepared = this.preparedRaceTrack;
    if (!prepared || prepared.status !== 'ready' || !prepared.buffer) return false;
    this.preparedRaceTrack = null;
    if (this.lastRacePreparation) {
      this.lastRacePreparation.playbackRequestedAt = nowMs();
    }
    return this.requestMusic('race-' + prepared.index, prepared.url, prepared.buffer);
  }

  preloadRaceMusic(options = {}) {
    return this.prepareRaceMusic(options);
  }

  async prepareRaceMusic({ onProgress } = {}) {
    if (this.preparedRaceTrack?.status === 'ready') {
      return {
        status: 'ready',
        index: this.preparedRaceTrack.index,
        filename: this.preparedRaceTrack.filename,
        decodedPcmBytes: this.preparedRaceTrack.decodedPcmBytes
      };
    }
    if (this.preparedRaceTrack?.promise) return this.preparedRaceTrack.promise;
    if (!this.ensureContext()) {
      this.lastRacePreparation = { status: 'failed', reason: 'audio-unavailable' };
      onProgress?.({ stage: 'audio-failed', reason: 'audio-unavailable' });
      return this.lastRacePreparation;
    }

    this.cancelRaceMusicPreparation();
    this.cancelMenuPrefetch();
    this.cancelPendingMenuMusic();
    const token = ++this.racePreparationToken;
    const firstIndex = Math.floor(Math.random() * RACE_MUSIC_FILES.length);
    const retryOffset = 1 + Math.floor(Math.random() * (RACE_MUSIC_FILES.length - 1));
    const candidates = [
      firstIndex,
      (firstIndex + retryOffset) % RACE_MUSIC_FILES.length
    ];
    let lastError = null;

    for (let attempt = 0; attempt < candidates.length; attempt++) {
      const index = candidates[attempt];
      const asset = AUDIO_ASSETS.raceMusic[index];
      const controller = new AbortController();
      const record = {
        index,
        filename: asset.filename,
        url: asset.url,
        status: 'loading',
        controller,
        buffer: null,
        decodedPcmBytes: 0,
        promise: null
      };
      this.preparedRaceTrack = record;
      onProgress?.({
        stage: 'audio-download',
        filename: asset.filename,
        attempt: attempt + 1,
        attempts: candidates.length
      });

      const pending = this.loadMusicBuffer(asset.url, {
        controller,
        onProgress: progress => onProgress?.({
          ...progress,
          filename: asset.filename,
          attempt: attempt + 1,
          attempts: candidates.length
        })
      });
      record.promise = pending;

      try {
        const buffer = await pending;
        if (token !== this.racePreparationToken || this.preparedRaceTrack !== record) {
          return { status: 'cancelled' };
        }
        const decodedPcmBytes = (buffer?.length || 0) * (buffer?.numberOfChannels || 0) * 4;
        record.buffer = buffer;
        record.decodedPcmBytes = decodedPcmBytes;
        record.status = 'ready';
        record.readyAt = nowMs();
        this.lastRacePreparation = {
          status: 'ready',
          index,
          filename: asset.filename,
          readyAt: record.readyAt,
          playbackRequestedAt: null,
          decodedPcmBytes
        };
        onProgress?.({
          stage: 'audio-ready',
          filename: asset.filename,
          decodedPcmBytes
        });
        return this.lastRacePreparation;
      } catch (error) {
        lastError = error;
        if (token !== this.racePreparationToken || error?.name === 'AbortError') {
          return { status: 'cancelled' };
        }
        this.cancelMusicLoad(asset.url);
        onProgress?.({
          stage: 'audio-retry',
          filename: asset.filename,
          attempt: attempt + 1,
          error: error?.message || 'Audio could not be prepared'
        });
      }
    }

    if (token === this.racePreparationToken) this.preparedRaceTrack = null;
    this.lastRacePreparation = {
      status: 'failed',
      reason: lastError?.message || 'race-audio-unavailable'
    };
    onProgress?.({ stage: 'audio-failed', error: this.lastRacePreparation.reason });
    return this.lastRacePreparation;
  }

  cancelRaceMusicPreparation() {
    const prepared = this.preparedRaceTrack;
    this.preparedRaceTrack = null;
    ++this.racePreparationToken;
    if (prepared?.url) this.cancelMusicLoad(prepared.url);
    if (prepared) prepared.buffer = null;
  }

  scheduleMenuPrefetch(delayMs = 2200) {
    if (this.menuPrefetchTimer || this.menuPrefetchPromise || this.prefetchedMenuArrayBuffer) return;
    const connection = globalThis.navigator?.connection;
    if (connection?.saveData || ['slow-2g', '2g'].includes(connection?.effectiveType)) return;
    this.menuPrefetchTimer = setTimeout(() => {
      this.menuPrefetchTimer = null;
      void this.prefetchMenuMusic();
    }, Math.max(0, delayMs));
  }

  async prefetchMenuMusic() {
    if (this.prefetchedMenuArrayBuffer) return { status: 'ready', cached: true };
    if (this.menuPrefetchPromise) return this.menuPrefetchPromise;
    const controller = new AbortController();
    this.menuPrefetchController = controller;
    let pending;
    pending = (async () => {
      const response = await fetch(AUDIO_ASSETS.menuMusic.url, { signal: controller.signal });
      if (!response.ok) throw new Error('Menu music asset could not be fetched');
      const bytes = await response.arrayBuffer();
      if (controller.signal.aborted) throw abortError();
      this.prefetchedMenuArrayBuffer = bytes;
      return { status: 'ready', bytes: bytes.byteLength };
    })().catch(error => {
      if (error?.name === 'AbortError') return { status: 'cancelled' };
      console.warn('Menu music prefetch failed:', error);
      return { status: 'failed', error: error?.message || 'menu-music-unavailable' };
    }).finally(() => {
      if (this.menuPrefetchController === controller) this.menuPrefetchController = null;
      if (this.menuPrefetchPromise === pending) this.menuPrefetchPromise = null;
    });
    this.menuPrefetchPromise = pending;
    return pending;
  }

  cancelMenuPrefetch() {
    if (this.menuPrefetchTimer) clearTimeout(this.menuPrefetchTimer);
    this.menuPrefetchTimer = null;
    this.menuPrefetchController?.abort();
    this.menuPrefetchController = null;
    this.prefetchedMenuArrayBuffer = null;
  }

  cancelPendingMenuMusic() {
    if (this.currentTrack?.key === 'menu') return false;
    const pendingMenu = this.pendingMusic?.key === 'menu';
    const activatingMenu = this.musicActivationRequest?.key === 'menu';
    if (!pendingMenu && !activatingMenu) return false;
    ++this.musicRequestToken;
    if (pendingMenu) this.pendingMusic = null;
    this.cancelMusicLoad(AUDIO_ASSETS.menuMusic.url);
    return true;
  }

  requestMusic(key, url, buffer = null) {
    if (this.currentTrack?.key === key && !this.pendingMusic) return true;
    if (this.pendingMusic?.key === key || this.musicActivationKey === key) return true;
    const token = ++this.musicRequestToken;
    this.pendingMusic = { key, url, token, buffer };
    // The menu soundtrack is queued at startup but is not downloaded or decoded
    // until a real user gesture unlocks audio. This keeps it off the boot path.
    if (key === 'menu' && !this.audioUnlocked) return true;
    this.start().catch(error => console.warn('Audio could not be started:', error));
    return true;
  }

  cancelMusicLoad(url) {
    const cacheKey = url?.href || String(url);
    this.musicLoadControllers.get(cacheKey)?.abort();
    this.musicLoadControllers.delete(cacheKey);
    this.musicBuffers.delete(cacheKey);
    this.decodedMusicBytes.delete(cacheKey);
  }

  async readAudioResponse(response, signal, onProgress) {
    const total = Number(response.headers?.get?.('content-length')) || 0;
    if (!response.body?.getReader) {
      const bytes = await response.arrayBuffer();
      onProgress?.({
        stage: 'audio-download',
        loaded: bytes.byteLength,
        total: total || bytes.byteLength,
        ratio: 1
      });
      return bytes;
    }

    const reader = response.body.getReader();
    const chunks = [];
    let loaded = 0;
    try {
      while (true) {
        if (signal?.aborted) throw abortError();
        const { done, value } = await reader.read();
        if (done) break;
        chunks.push(value);
        loaded += value.byteLength;
        onProgress?.({
          stage: 'audio-download',
          loaded,
          total,
          ratio: total ? loaded / total : null
        });
      }
    } catch (error) {
      try { await reader.cancel(); } catch {}
      throw error;
    }

    const bytes = new Uint8Array(loaded);
    let offset = 0;
    for (const chunk of chunks) {
      bytes.set(chunk, offset);
      offset += chunk.byteLength;
    }
    return bytes.buffer;
  }

  async loadMusicBuffer(url, { controller, onProgress } = {}) {
    const cacheKey = url.href || String(url);
    if (!this.musicBuffers.has(cacheKey)) {
      const requestController = controller || new AbortController();
      this.musicLoadControllers.set(cacheKey, requestController);
      let pending;
      pending = (async () => {
        let encodedBytes = null;
        if (cacheKey === AUDIO_ASSETS.menuMusic.url.href && this.menuPrefetchPromise) {
          await this.menuPrefetchPromise;
        }
        if (cacheKey === AUDIO_ASSETS.menuMusic.url.href && this.prefetchedMenuArrayBuffer) {
          encodedBytes = this.prefetchedMenuArrayBuffer;
          this.prefetchedMenuArrayBuffer = null;
        } else {
          const response = await fetch(url, { signal: requestController.signal });
          if (!response.ok) throw new Error('Music asset could not be fetched: ' + cacheKey);
          encodedBytes = await this.readAudioResponse(response, requestController.signal, onProgress);
        }
        if (requestController.signal.aborted) throw abortError();
        onProgress?.({ stage: 'audio-decode', loaded: encodedBytes.byteLength });
        const buffer = await this.context.decodeAudioData(encodedBytes);
        if (requestController.signal.aborted) throw abortError();
        this.decodedMusicBytes.set(
          cacheKey,
          (buffer?.length || 0) * (buffer?.numberOfChannels || 0) * 4
        );
        onProgress?.({
          stage: 'audio-decoded',
          decodedPcmBytes: this.decodedMusicBytes.get(cacheKey)
        });
        return buffer;
      })().catch(error => {
        if (this.musicBuffers.get(cacheKey) === pending) this.musicBuffers.delete(cacheKey);
        this.decodedMusicBytes.delete(cacheKey);
        throw error;
      }).finally(() => {
        if (this.musicLoadControllers.get(cacheKey) === requestController) {
          this.musicLoadControllers.delete(cacheKey);
        }
      });
      this.musicBuffers.set(cacheKey, pending);
    }
    return this.musicBuffers.get(cacheKey);
  }

  async activatePendingMusic() {
    const pending = this.pendingMusic;
    if (!pending || !this.context) return;
    this.pendingMusic = null;

    // New requests may decode while an older track is still loading. Request
    // tokens prevent stale completions from taking over the active soundtrack.
    const activation = this.activatePendingMusicRequest(pending);
    this.musicActivationPromise = activation;
    this.musicActivationRequest = pending;
    this.musicActivationKey = pending.key;
    try {
      await activation;
    } finally {
      if (this.musicActivationPromise === activation) {
        this.musicActivationPromise = null;
        this.musicActivationRequest = null;
        this.musicActivationKey = null;
      }
    }
  }

  async activatePendingMusicRequest(pending) {
    try {
      const buffer = pending.buffer || await this.loadMusicBuffer(pending.url, {
        controller: pending.controller
      });
      if (pending.token !== this.musicRequestToken || !this.context) return;
      if (this.context.state !== 'running') {
        this.pendingMusic = pending;
        return;
      }
      // Retain only the active decoded track. During a transition, the old
      // source itself keeps its buffer alive until its fade completes.
      const activeCacheKey = pending.url.href || String(pending.url);
      for (const cacheKey of [...this.musicBuffers.keys()]) {
        if (cacheKey !== activeCacheKey) this.cancelMusicLoad(cacheKey);
      }

      const now = this.context.currentTime;
      const previous = this.currentTrack;
      const transition = previous ? this.musicFadeSeconds : 0;
      const startAt = now + transition + 0.04;
      if (previous) {
        previous.bus.gain.cancelScheduledValues(now);
        previous.bus.gain.setValueAtTime(0.34, now);
        previous.bus.gain.linearRampToValueAtTime(0.0001, startAt);
        try { previous.source.stop(startAt + 0.03); } catch {}
      }

      const source = this.context.createBufferSource();
      const bus = this.context.createGain();
      source.buffer = buffer;
      source.loop = true;
      bus.gain.setValueAtTime(0.0001, startAt);
      bus.gain.linearRampToValueAtTime(0.34, startAt + this.musicFadeSeconds);
      source.connect(bus);
      bus.connect(this.master);
      const track = { key: pending.key, source, bus, url: pending.url, buffer };
      this.currentTrack = track;
      this.musicActive = true;
      source.addEventListener('ended', () => {
        try { source.disconnect(); } catch {}
        try { bus.disconnect(); } catch {}
        if (this.currentTrack === track) {
          this.currentTrack = null;
          this.musicActive = false;
        }
      }, { once: true });
      source.start(startAt);
    } catch (error) {
      if (error?.name !== 'AbortError') {
        console.warn('Background music could not be loaded:', error);
      }
      if (pending.token === this.musicRequestToken) this.musicActive = false;
    }
  }

  fadeOutMusic(duration = this.musicFadeSeconds) {
    ++this.musicRequestToken;
    const pending = this.pendingMusic;
    this.pendingMusic = null;
    if (pending?.url && pending.key !== this.currentTrack?.key) {
      this.cancelMusicLoad(pending.url);
    }
    const activating = this.musicActivationRequest;
    if (activating?.url && activating.key !== this.currentTrack?.key) {
      this.cancelMusicLoad(activating.url);
    }
    const track = this.currentTrack;
    this.currentTrack = null;
    this.musicActive = false;
    if (!track || !this.context) return;
    const now = this.context.currentTime;
    const fadeEnd = now + Math.max(0.05, duration);
    track.bus.gain.cancelScheduledValues(now);
    track.bus.gain.setValueAtTime(0.34, now);
    track.bus.gain.linearRampToValueAtTime(0.0001, fadeEnd);
    try { track.source.stop(fadeEnd + 0.04); } catch {}
  }

  getResourceStats() {
    return {
      decodedBufferCount: this.decodedMusicBytes.size,
      decodedPcmBytes: [...this.decodedMusicBytes.values()].reduce((sum, bytes) => sum + bytes, 0),
      preparedRaceTrack: this.preparedRaceTrack ? {
        filename: this.preparedRaceTrack.filename,
        status: this.preparedRaceTrack.status,
        decodedPcmBytes: this.preparedRaceTrack.decodedPcmBytes
      } : null,
      lastRacePreparation: this.lastRacePreparation ? { ...this.lastRacePreparation } : null,
      pendingMusicKey: this.pendingMusic?.key || this.musicActivationKey || null
    };
  }

  stopMusic() {
    this.fadeOutMusic();
  }

  lockedInStart() {
    this.tone(660, 0.11, 'triangle', 0.14);
    this.tone(990, 0.16, 'sine', 0.17);
    this.tone(1320, 0.2, 'triangle', 0.13);
  }

  lockedInBreak() {
    this.tone(190, 0.12, 'sawtooth', 0.2);
    this.tone(92, 0.2, 'triangle', 0.16);
  }

  tone(freq, duration, type = 'sine', volume = 0.25) {
    if (!this.context || !this.master) return;
    const now = this.context.currentTime;
    const oscillator = this.context.createOscillator();
    const gain = this.context.createGain();
    oscillator.type = type;
    oscillator.frequency.setValueAtTime(freq, now);
    gain.gain.setValueAtTime(volume, now);
    gain.gain.exponentialRampToValueAtTime(0.001, now + duration);
    oscillator.connect(gain);
    gain.connect(this.master);
    oscillator.start();
    oscillator.stop(now + duration);
  }

  marker() {
    this.tone(880, 0.15);
    setTimeout(() => this.tone(1320, 0.22), 90);
  }

  pickup() {
    this.tone(1046, 0.10, 'sine', 0.22);
    this.tone(1568, 0.20, 'triangle', 0.16);
  }

  closeCall() {
    this.tone(740, 0.08, 'triangle', 0.18);
    this.tone(980, 0.12, 'sine', 0.16);
  }

  racerThud() {
    this.tone(118, 0.10, 'triangle', 0.18);
  }

  jump() {
    this.tone(390, 0.10, 'triangle', 0.18);
    this.tone(780, 0.16, 'sine', 0.12);
  }

  landing() {
    this.tone(105, 0.16, 'sawtooth', 0.22);
    this.tone(210, 0.12, 'triangle', 0.13);
  }

  bump() {
    this.tone(145, 0.09, 'square', 0.17);
    this.tone(92, 0.12, 'triangle', 0.10);
  }

  railCrash() {
    this.tone(68, 0.30, 'sawtooth', 0.32);
    this.tone(42, 0.38, 'triangle', 0.24);
  }

  semiDrop() {
    this.tone(330, 0.10, 'square', 0.12);
    this.tone(495, 0.18, 'triangle', 0.10);
  }

  debrisImpact() {
    this.tone(82, 0.24, 'sawtooth', 0.28);
    this.tone(54, 0.30, 'triangle', 0.20);
  }

  boxTruckWreck() {
    this.tone(96, 0.24, 'sawtooth', 0.22);
    this.tone(61, 0.34, 'triangle', 0.19);
    this.tone(420, 0.08, 'square', 0.055);
  }

  semiWreck() {
    this.tone(54, 0.38, 'sawtooth', 0.25);
    this.tone(36, 0.46, 'triangle', 0.22);
    this.tone(260, 0.13, 'square', 0.065);
  }

  suvWreck() {
    this.tone(88, 0.22, 'sawtooth', 0.19);
    this.tone(142, 0.13, 'triangle', 0.12);
    this.tone(360, 0.07, 'square', 0.045);
  }

  pickupWreck() {
    this.tone(72, 0.28, 'sawtooth', 0.22);
    this.tone(118, 0.18, 'triangle', 0.14);
    this.tone(295, 0.09, 'square', 0.05);
  }

  countdown() {
    this.tone(520, 0.12, 'sine', 0.14);
  }

  go() {
    this.tone(880, 0.2, 'sine', 0.2);
    this.tone(1320, 0.22, 'triangle', 0.18);
  }

  crash() {
    this.tone(75, 0.22, 'sawtooth', 0.3);
    this.tone(48, 0.3, 'triangle', 0.22);
  }

  playerWreck() {
    this.tone(58, 0.42, 'sawtooth', 0.25);
    this.tone(92, 0.28, 'triangle', 0.17);
    this.tone(520, 0.08, 'square', 0.055);
    this.tone(260, 0.18, 'triangle', 0.09);
  }

  ui() {
    this.tone(620, 0.08, 'sine', 0.12);
  }

  updateMasterGain() {
    if (!this.master || !this.context) return;
    const level = this.muted ? 0 : this.masterVolume * (this.paused ? 0.5 : 1);
    this.master.gain.setTargetAtTime(level, this.context.currentTime, 0.04);
  }

  setPaused(value) {
    this.paused = !!value;
    this.updateMasterGain();
  }

  setMuted(value) {
    this.muted = !!value;
    this.updateMasterGain();
  }
}
