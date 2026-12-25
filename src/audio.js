export class AudioEngine {
  constructor() {
    this.context = null;
    this.master = null;
    this.osc = null;
    this.gain = null;
    this.filter = null;
    this.muted = false;
    this.musicBus = null;
    this.musicActive = false;
    this.musicTimer = null;
    this.musicNodes = new Set();
    this.musicNoiseBuffer = null;
    this.musicNextLoopTime = 0;
    this.musicTempo = 160;
    this.musicLoopBars = 128;
    this.musicLoopDuration = this.musicLoopBars * 4 * 60 / this.musicTempo;
    this.musicBarIndex = 0;
    this.musicNextBarTime = 0;
    this.musicBufferPromise = null;
    this.musicPlaybackToken = 0;
    this.musicBuffers = new Map();
    this.musicRequestToken = 0;
    this.pendingMusic = null;
    this.currentTrack = null;
    this.masterVolume = 0.24;
    this.paused = false;
    this.musicFadeSeconds = 0.75;
  }

  async start() {
    if (this.context) {
      if (this.context.state === 'suspended') await this.context.resume();
      this.activatePendingMusic();
      return;
    }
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
    const filter = this.context.createBiquadFilter();
    this.filter = filter;
    filter.type = 'lowpass';
    filter.frequency.value = 650;
    this.osc.connect(filter);
    filter.connect(this.gain);
    this.gain.connect(this.master);
    this.osc.start();
    this.activatePendingMusic();
  }

  engine(speed, lockedInBonusPP = 0) {
    if (!this.context) return;
    const now = this.context.currentTime;
    const intensity = Math.max(0, Math.min(1, lockedInBonusPP / 8));
    this.osc.frequency.setTargetAtTime(55 + speed * 2.2 + intensity * 10, now, 0.08);
    this.gain.gain.setTargetAtTime((0.012 + speed / 76 * 0.045) * (1 + intensity * 0.12), now, 0.1);
    if (this.filter) this.filter.frequency.setTargetAtTime(650 + intensity * 260, now, 0.12);
  }

  // Background music uses the three supplied MP3 assets. The menu and race
  // tracks share one playback path so transitions, pause volume and cleanup
  // remain consistent across every mode.
  startMusic() {
    return this.startRaceMusic();
  }

  startMenuMusic() {
    return this.requestMusic('menu', new URL('../assets/audio/Menu background.mp3', import.meta.url));
  }

  startRaceMusic() {
    const index = Math.floor(Math.random() * 2);
    const files = ['Race music.mp3', 'Race music 2.mp3'];
    return this.requestMusic('race-' + (index + 1),
      new URL('../assets/audio/' + files[index], import.meta.url));
  }

  preloadRaceMusic() {
    // Fetch both compressed files during the Cup countdown so the selected
    // song is ready at GO, without decoding and retaining both large MP3s.
    const files = ['Race music.mp3', 'Race music 2.mp3'];
    return Promise.all(files.map(async name => {
      try {
        const url = new URL('../assets/audio/' + name, import.meta.url);
        const response = await fetch(url);
        if (!response.ok) throw new Error('Music asset could not be fetched: ' + name);
        await response.arrayBuffer();
      } catch (error) {
        console.warn('Race music preload failed for ' + name + ':', error);
      }
    }));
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
      for (const cacheKey of this.musicBuffers.keys()) {
        if (cacheKey !== activeCacheKey) this.musicBuffers.delete(cacheKey);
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
      const track = { key: pending.key, source, bus };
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
    if (this.musicTimer !== null) clearTimeout(this.musicTimer);
    this.musicTimer = null;
    const now = this.context?.currentTime || 0;
    for (const node of this.musicNodes) {
      try { node.stop(now + this.musicFadeSeconds); } catch {}
    }
    this.musicNodes.clear();
    const bus = this.musicBus;
    this.musicBus = null;
    if (bus && this.context) {
      bus.gain.cancelScheduledValues(now);
      bus.gain.setValueAtTime(bus.gain.value, now);
      bus.gain.linearRampToValueAtTime(0.0001, now + this.musicFadeSeconds);
      setTimeout(() => { try { bus.disconnect(); } catch {} }, (this.musicFadeSeconds + 0.1) * 1000);
    }
  }

  async loadRaceMusicBuffers() {
    if (!this.musicBufferPromise) {
      this.musicBufferPromise = (async () => {
        const introUrl = new URL('../assets/audio/arcaderacer-race-theme-intro.ogg', import.meta.url);
        const loopUrl = new URL('../assets/audio/arcaderacer-race-theme-loop.ogg', import.meta.url);
        const [introResponse, loopResponse] = await Promise.all([fetch(introUrl), fetch(loopUrl)]);
        if (!introResponse.ok || !loopResponse.ok) {
          throw new Error('Race music files could not be fetched.');
        }
        const [introData, loopData] = await Promise.all([
          introResponse.arrayBuffer(),
          loopResponse.arrayBuffer()
        ]);
        const [intro, loop] = await Promise.all([
          this.context.decodeAudioData(introData),
          this.context.decodeAudioData(loopData)
        ]);
        return { intro, loop };
      })().catch(error => {
        this.musicBufferPromise = null;
        throw error;
      });
    }
    return this.musicBufferPromise;
  }

  // Retained fallback for rollback and for environments that cannot decode OGG.
  startLegacyMusic() {
    if (!this.context || !this.master || this.musicActive) return;
    this.musicBus = this.context.createGain();
    this.musicBus.gain.setValueAtTime(0.0001, this.context.currentTime);
    this.musicBus.gain.setTargetAtTime(0.34, this.context.currentTime, 0.16);
    this.musicBus.connect(this.master);
    this.musicActive = true;
    this.musicBarIndex = 0;
    this.musicNextBarTime = this.context.currentTime + 0.12;
    this.scheduleMusicAhead();
  }

  scheduleMusicAhead() {
    if (!this.musicActive || !this.context) return;
    const horizon = this.context.currentTime + 1.35;
    const barDuration = 4 * 60 / this.musicTempo;
    while (this.musicNextBarTime < horizon) {
      this.scheduleMusicBar(this.musicNextBarTime, this.musicBarIndex);
      this.musicNextBarTime += barDuration;
      this.musicBarIndex = (this.musicBarIndex + 1) % this.musicLoopBars;
    }
    this.musicTimer = setTimeout(() => this.scheduleMusicAhead(), 180);
  }

  scheduleMusicBar(startTime, bar) {
    const beat = 60 / this.musicTempo;
    const eighth = beat / 2;
    const sixteenth = beat / 4;
    const section = Math.floor(bar / 16);
    const sectionBar = bar % 16;
    const chordRoots = [41, 37, 39, 36]; // Fm, Db, Eb, C7 (F natural minor with dominant tension)
    const chordIndex = Math.floor(bar / 4) % 4;
    const root = chordRoots[chordIndex];
    const chordVoicings = [
      [53, 56, 60, 63], // Fm7
      [49, 53, 56, 60], // Dbmaj7
      [51, 55, 58, 61], // Eb7 colour
      [48, 52, 55, 58]  // C7, leading back to F minor
    ];
    const chord = chordVoicings[chordIndex];
    const isSeamBar = bar === this.musicLoopBars - 1;
    const isOpeningBar = bar === 0;

    // The first and last bars are intentionally identical: kick on all
    // quarters plus the same offbeat closed hat. This makes the 3:12
    // composition cycle without a silence, fill, or rhythmic reset.
    if (isSeamBar || isOpeningBar) {
      for (let b = 0; b < 4; b++) this.playMusicKick(startTime + b * beat);
      for (let e = 0; e < 4; e++) this.playMusicNoise(startTime + (e + 0.5) * beat, 0.045, 0.012, 7600);
      return;
    }

    // Kick: relentless four-to-the-floor engine, briefly removed in the
    // breakdown to create a genuine energy reset before the second build.
    const breakdownGap = section === 5 && sectionBar < 8;
    const kickEveryBeat = !breakdownGap;
    if (kickEveryBeat) {
      for (let b = 0; b < 4; b++) {
        if (section === 5 && sectionBar >= 8 && b === 3 && sectionBar % 2 === 0) continue;
        this.playMusicKick(startTime + b * beat);
      }
    }

    // Chord bed: four-bar harmonic rhythm; filtered/quiet in the intro and
    // breakdown, wider and brighter in the drops.
    const outro = section === 7 && sectionBar >= 12;
    const padSections = section === 0 || section === 1 || section === 2 ||
      section === 3 || section === 4 || section === 5 || section === 6 || section === 7;
    if (padSections && !outro && (section !== 0 || sectionBar >= 8) &&
        !(section === 5 && sectionBar < 4)) {
      const padLevel = section === 5 ? 0.018 : (section === 3 || section === 7 ? 0.026 : 0.014);
      for (let i = 0; i < chord.length; i++) {
        this.playMusicNote(chord[i] + (section >= 3 ? 12 : 0), startTime,
          beat * 3.72, 'triangle', padLevel, section === 7 ? 1550 : 1100);
      }
    }

    // Sub-bass: a round sine foundation on the offbeats, leaving the kick's
    // initial transient clear. Root/fifth movement follows the chord changes.
    const subPattern = [0, 7, 0, 12, 0, 7, 10, 7];
    if (section >= 1 && section !== 5 && section !== 0 && !outro) {
      for (let step = 0; step < 8; step++) {
        if (step % 2 === 0) continue;
        const midi = root - 12 + subPattern[step];
        this.playMusicNote(midi, startTime + step * eighth, eighth * 0.82,
          'sine', section === 7 ? 0.092 : 0.078, 155);
      }
    } else if (section === 5 && sectionBar >= 8) {
      for (let step = 1; step < 8; step += 2) {
        this.playMusicNote(root - 12, startTime + step * eighth, eighth * 0.7, 'sine', 0.045, 135);
      }
    }

    // Mid-bass sequence: clipped, saturated-sounding square/saw pulses.
    // It avoids the downbeat, so the kick retains its physical punch.
    const bassPatterns = [
      [0, 0, 7, 0, 0, 10, 7, 0],
      [0, 7, 0, 12, 0, 7, 10, 7],
      [0, 0, 7, 10, 0, 12, 7, 10],
      [0, 12, 7, 10, 0, 7, 12, 10]
    ];
    if (!outro && (section === 1 || section === 2 || section === 3 || section === 4 ||
        section === 6 || section === 7)) {
      const pattern = bassPatterns[section === 1 ? 0 : section === 2 ? 1 : section === 4 ? 2 : 3];
      for (let step = 0; step < 16; step++) {
        if (step % 4 === 0) continue;
        const eighthStep = Math.floor(step / 2);
        const note = root + pattern[eighthStep];
        const accent = step % 2 === 1 ? 1 : 0.72;
        const level = section === 7 ? 0.044 : (section === 3 ? 0.040 : 0.032);
        this.playMusicNote(note, startTime + step * sixteenth, sixteenth * 0.78,
          'sawtooth', level * accent, section === 2 || section === 6 ? 900 : 680);
      }
    }

    // Percussion: clap on 2/4, offbeat open hat, 8th-note closed hats,
    // and rides in the peak sections. Density increases by arrangement.
    if (section >= 1 && section !== 5 && !outro) {
      for (const b of [1, 3]) {
        this.playMusicNoise(startTime + b * beat, 0.085,
          section === 3 || section === 7 ? 0.082 : 0.058, 1850);
      }
    }
    const hatLevel = section === 0 || outro ? 0.009 : section === 5 ? 0.006 :
      (section === 3 || section === 7 ? 0.026 : 0.016);
    for (let step = 0; step < 8; step++) {
      if (section === 5 && sectionBar < 8) continue;
      if (section === 2 && step % 2 === 0 && sectionBar < 12) continue;
      this.playMusicNoise(startTime + step * eighth, 0.035, hatLevel, 7900);
    }
    if (!outro && (section === 3 || section === 4 || section === 7)) {
      for (let step = 1; step < 8; step += 2) {
        this.playMusicNoise(startTime + step * eighth, 0.095, 0.024, 10800);
      }
    }

    // Main hook: a four-bar phrase in F minor. Motifs are developed through
    // octave displacement, note omission and altered endings rather than
    // a single eight-note riff repeated for the entire track.
    const hooks = [
      [77, 80, 84, 87, 84, 80, 79, 80],
      [72, 77, 80, 84, 87, 84, 80, 77],
      [75, 80, 84, 87, 89, 87, 84, 80],
      [79, 82, 87, 91, 89, 87, 82, 79]
    ];
    const hook = hooks[Math.floor(bar / 4) % hooks.length];
    const melodyActive = section === 2 || section === 3 || section === 4 ||
      section === 6 || section === 7;
    if (melodyActive && !outro && (section !== 2 || sectionBar >= 8)) {
      for (let step = 0; step < 8; step++) {
        if (section === 4 && step === 0) continue;
        if (section === 6 && step % 2 === 0 && sectionBar < 12) continue;
        const variation = section === 4 && sectionBar >= 8 ? 12 :
          section === 7 && sectionBar >= 8 ? (step % 3 === 0 ? 12 : 0) : 0;
        const note = hook[step] + variation;
        this.playMusicNote(note, startTime + step * eighth, eighth * 0.66,
          'sawtooth', section === 7 ? 0.048 : 0.038, section === 2 ? 1450 : 2250);
      }
    }

    // Secondary arpeggio adds a different rhythmic identity in the second
    // drop; it is not simply a louder copy of the main hook.
    if (!outro && (section === 4 || section === 7)) {
      const arp = [chord[0] + 24, chord[2] + 24, chord[1] + 24, chord[3] + 24];
      for (let step = 0; step < 8; step++) {
        if ((step + sectionBar) % 2 === 0) {
          this.playMusicNote(arp[(step + sectionBar) % 4], startTime + step * eighth,
            eighth * 0.42, 'triangle', 0.019, 3100);
        }
      }
    }

    // Builds: 16th-note snare acceleration and rising filtered noise.
    if ((section === 2 && sectionBar >= 12) || (section === 6 && sectionBar >= 10)) {
      const rollSteps = sectionBar >= 14 ? 16 : 8;
      for (let i = 0; i < rollSteps; i++) {
        const interval = beat * 4 / rollSteps;
        this.playMusicNoise(startTime + i * interval, 0.045,
          0.018 + i / rollSteps * 0.052, 2100 + i * 250);
      }
    }
    if ((section === 2 && sectionBar >= 8) || (section === 6 && sectionBar >= 8)) {
      this.playMusicSweep(startTime, beat * 4, sectionBar / 16);
    }

    // Fills every eighth bar mark the song's phrasing. The final bar is
    // excluded so the loop seam remains musically identical to bar one.
    if (bar % 8 === 7 && !isSeamBar) {
      for (let hit = 0; hit < 4; hit++) {
        this.playMusicNoise(startTime + 3 * beat + hit * eighth / 2,
          0.052, 0.024 + hit * 0.012, 2200 + hit * 650);
      }
    }
  }

  playMusicSweep(when, duration, amount) {
    if (!this.musicBus || !this.context) return;
    if (!this.musicNoiseBuffer) {
      const length = Math.ceil(this.context.sampleRate * 0.25);
      this.musicNoiseBuffer = this.context.createBuffer(1, length, this.context.sampleRate);
      const data = this.musicNoiseBuffer.getChannelData(0);
      for (let i = 0; i < length; i++) data[i] = Math.random() * 2 - 1;
    }
    const source = this.context.createBufferSource();
    const filter = this.context.createBiquadFilter();
    const envelope = this.context.createGain();
    source.buffer = this.musicNoiseBuffer;
    source.loop = true;
    filter.type = 'bandpass';
    filter.frequency.setValueAtTime(650 + amount * 900, when);
    filter.frequency.exponentialRampToValueAtTime(5200 + amount * 2200, when + duration);
    filter.Q.value = 0.8;
    envelope.gain.setValueAtTime(0.0001, when);
    envelope.gain.linearRampToValueAtTime(0.018 + amount * 0.024, when + duration * 0.82);
    envelope.gain.exponentialRampToValueAtTime(0.001, when + duration);
    source.connect(filter);
    filter.connect(envelope);
    envelope.connect(this.musicBus);
    this.trackMusicNode(source);
    source.start(when);
    source.stop(when + duration + 0.01);
  }

  playMusicNote(midi, when, duration, type, volume, cutoff) {
    if (!this.musicBus || !this.context) return;
    const oscillator = this.context.createOscillator();
    const filter = this.context.createBiquadFilter();
    const envelope = this.context.createGain();
    oscillator.type = type;
    oscillator.frequency.setValueAtTime(440 * Math.pow(2, (midi - 69) / 12), when);
    filter.type = 'lowpass';
    filter.frequency.setValueAtTime(cutoff, when);
    filter.Q.value = 0.7;
    envelope.gain.setValueAtTime(0.0001, when);
    envelope.gain.linearRampToValueAtTime(volume, when + 0.012);
    envelope.gain.setValueAtTime(volume * 0.72, when + duration * 0.72);
    envelope.gain.exponentialRampToValueAtTime(0.001, when + duration);
    oscillator.connect(filter);
    filter.connect(envelope);
    envelope.connect(this.musicBus);
    this.trackMusicNode(oscillator);
    oscillator.start(when);
    oscillator.stop(when + duration + 0.01);
  }

  playMusicKick(when) {
    if (!this.musicBus || !this.context) return;
    const oscillator = this.context.createOscillator();
    const envelope = this.context.createGain();
    oscillator.type = 'sine';
    oscillator.frequency.setValueAtTime(152, when);
    oscillator.frequency.exponentialRampToValueAtTime(43, when + 0.145);
    envelope.gain.setValueAtTime(0.0001, when);
    envelope.gain.linearRampToValueAtTime(0.19, when + 0.004);
    envelope.gain.exponentialRampToValueAtTime(0.001, when + 0.17);
    oscillator.connect(envelope);
    envelope.connect(this.musicBus);
    this.trackMusicNode(oscillator);
    oscillator.start(when);
    oscillator.stop(when + 0.18);
  }

  playMusicNoise(when, duration, volume, cutoff) {
    if (!this.musicBus || !this.context) return;
    if (!this.musicNoiseBuffer) {
      const length = Math.ceil(this.context.sampleRate * 0.25);
      this.musicNoiseBuffer = this.context.createBuffer(1, length, this.context.sampleRate);
      const data = this.musicNoiseBuffer.getChannelData(0);
      for (let i = 0; i < length; i++) data[i] = Math.random() * 2 - 1;
    }
    const source = this.context.createBufferSource();
    const filter = this.context.createBiquadFilter();
    const envelope = this.context.createGain();
    source.buffer = this.musicNoiseBuffer;
    filter.type = 'highpass';
    filter.frequency.setValueAtTime(cutoff, when);
    envelope.gain.setValueAtTime(0.0001, when);
    envelope.gain.linearRampToValueAtTime(volume, when + 0.004);
    envelope.gain.exponentialRampToValueAtTime(0.001, when + duration);
    source.connect(filter);
    filter.connect(envelope);
    envelope.connect(this.musicBus);
    this.trackMusicNode(source);
    source.start(when);
    source.stop(when + duration + 0.01);
  }

  trackMusicNode(node) {
    this.musicNodes.add(node);
    node.addEventListener('ended', () => {
      this.musicNodes.delete(node);
      try { node.disconnect(); } catch {}
    }, { once: true });
  }

  stopMusic() {
    this.fadeOutMusic();
    this.musicActive = false;
    this.musicPlaybackToken = (this.musicPlaybackToken || 0) + 1;
    if (this.musicTimer !== null) clearTimeout(this.musicTimer);
    this.musicTimer = null;
    const now = this.context?.currentTime || 0;
    for (const node of this.musicNodes) {
      try { node.stop(now + 0.04); } catch {}
    }
    this.musicNodes.clear();
    const bus = this.musicBus;
    this.musicBus = null;
    if (bus && this.context) {
      bus.gain.cancelScheduledValues(now);
      bus.gain.setTargetAtTime(0.0001, now, 0.025);
      setTimeout(() => { try { bus.disconnect(); } catch {} }, 160);
    }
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
