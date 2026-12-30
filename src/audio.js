export const RACE_MUSIC_FILES = Object.freeze([
  '80s Inspiration.mp3',
  '80s Vice.mp3',
  'Cyber Jump.mp3',
  'Lady of the 80s.mp3',
  'Night Synth.mp3',
  'Outrun.mp3',
  'Race music 2.mp3',
  'Race music.mp3'
]);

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
    this.musicRequestToken = 0;
    this.pendingMusic = null;
    this.musicActivationPromise = null;
    this.currentTrack = null;
    this.masterVolume = 0.24;
    this.paused = false;
    this.musicFadeSeconds = 0.75;
    this.preparedRaceTrack = null;
  }

  async start() {
    if (!this.context) {
      const AudioContextClass = window.AudioContext || window.webkitAudioContext;
      if (!AudioContextClass) return;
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
    }
    if (this.context.state === 'suspended') await this.context.resume();

    // Audio readiness must not hold up gameplay initialization. Buffer fetch and
    // decoding continue asynchronously after the user gesture has unlocked audio.
    void this.activatePendingMusic().catch(error =>
      console.warn('Pending music activation failed:', error));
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
    this.cancelPreparedRaceMusic();
    return this.requestMusic('menu', new URL('../assets/audio/Menu background.mp3', import.meta.url));
  }

  startRaceMusic() {
    const prepared = this.preparedRaceTrack;
    this.preparedRaceTrack = null;
    if (prepared?.failed || (prepared && !prepared.ready)) {
      // A failed preparation must not silently trigger a fresh network request
      // after gameplay has started. The race continues without music instead.
      return false;
    }
    const index = prepared?.index ?? Math.floor(Math.random() * RACE_MUSIC_FILES.length);
    const name = RACE_MUSIC_FILES[index];
    return this.requestMusic('race-' + index,
      new URL('../assets/audio/' + name, import.meta.url));
  }

  preloadRaceMusic() {
    // Select and decode only the one track this heat will use. Repeated callers
    // share the same preparation rather than selecting or downloading twice.
    if (this.preparedRaceTrack?.failed) this.preparedRaceTrack = null;
    if (this.preparedRaceTrack) return this.preparedRaceTrack.promise;
    const index = Math.floor(Math.random() * RACE_MUSIC_FILES.length);
    const name = RACE_MUSIC_FILES[index];
    const url = new URL('../assets/audio/' + name, import.meta.url);
    const prepared = { index, url, ready: false, failed: false, promise: null };
    this.preparedRaceTrack = prepared;
    const cacheKey = url.href;
    prepared.promise = this.loadMusicBuffer(url).then(buffer => {
      if (this.preparedRaceTrack !== prepared) {
        if (this.currentTrack?.key !== 'race-' + index) this.musicBuffers.delete(cacheKey);
        return null;
      }
      prepared.ready = true;
      prepared.buffer = buffer;
      return buffer;
    }).catch(error => {
      prepared.failed = true;
      console.warn('Selected race music preload failed for ' + name + ':', error);
      return null;
    });
    return prepared.promise;
  }

  cancelPreparedRaceMusic() {
    const prepared = this.preparedRaceTrack;
    if (!prepared) return;
    this.preparedRaceTrack = null;
    this.racePreparationToken++;
    if (prepared.ready && this.currentTrack?.key !== 'race-' + prepared.index) {
      this.musicBuffers.delete(prepared.url.href);
    }
  }

  requestMusic(key, url) {
    if (this.currentTrack?.key === key && !this.pendingMusic) return;
    const token = ++this.musicRequestToken;
    this.pendingMusic = { key, url, token };
    this.start().catch(error => console.warn('Audio could not be started:', error));
  }

  async loadMusicBuffer(url) {
    const cacheKey = url.href || String(url);
    if (!this.musicBuffers.has(cacheKey)) {
      const pending = (async () => {
        const response = await fetch(url);
        if (!response.ok) throw new Error('Music asset could not be fetched: ' + cacheKey);
        return this.context.decodeAudioData(await response.arrayBuffer());
      })().catch(error => {
        this.musicBuffers.delete(cacheKey);
        throw error;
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
    try {
      await activation;
    } finally {
      if (this.musicActivationPromise === activation) this.musicActivationPromise = null;
    }
  }

  async activatePendingMusicRequest(pending) {
    try {
      const buffer = await this.loadMusicBuffer(pending.url);
      if (pending.token !== this.musicRequestToken || !this.context) return;
      if (this.context.state !== 'running') {
        this.pendingMusic = pending;
        return;
      }
      // Retain only the active decoded track. During a transition, the old
      // source itself keeps its buffer alive until its fade completes.
      const activeCacheKey = pending.url.href || String(pending.url);
      const preparedKey = this.preparedRaceTrack?.url?.href;
      for (const cacheKey of this.musicBuffers.keys()) {
        if (cacheKey !== activeCacheKey && cacheKey !== preparedKey) this.musicBuffers.delete(cacheKey);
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
      const track = { key: pending.key, source, bus, cacheKey: activeCacheKey };
      this.currentTrack = track;
      this.musicActive = true;
      source.addEventListener('ended', () => {
        try { source.disconnect(); } catch {}
        try { bus.disconnect(); } catch {}
        if (this.currentTrack === track) {
          this.currentTrack = null;
          this.musicActive = false;
        }
        if (this.currentTrack?.cacheKey !== track.cacheKey &&
            this.preparedRaceTrack?.url?.href !== track.cacheKey) {
          this.musicBuffers.delete(track.cacheKey);
        }
      }, { once: true });
      source.start(startAt);
    } catch (error) {
      console.warn('Background music could not be loaded:', error);
      if (pending.token === this.musicRequestToken) this.musicActive = false;
    }
  }

  fadeOutMusic(duration = this.musicFadeSeconds) {
    ++this.musicRequestToken;
    this.pendingMusic = null;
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
