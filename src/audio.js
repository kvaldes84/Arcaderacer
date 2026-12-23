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
    this.musicLoopBars = 64;
    this.musicLoopDuration = this.musicLoopBars * 4 * 60 / this.musicTempo;
  }

  async start() {
    if (this.context) {
      if (this.context.state === 'suspended') await this.context.resume();
      return;
    }
    const AudioContextClass = window.AudioContext || window.webkitAudioContext;
    if (!AudioContextClass) return;
    this.context = new AudioContextClass();
    this.master = this.context.createGain();
    this.master.gain.value = this.muted ? 0 : 0.24;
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
  }

  engine(speed, lockedInBonusPP = 0) {
    if (!this.context) return;
    const now = this.context.currentTime;
    const intensity = Math.max(0, Math.min(1, lockedInBonusPP / 8));
    this.osc.frequency.setTargetAtTime(55 + speed * 2.2 + intensity * 10, now, 0.08);
    this.gain.gain.setTargetAtTime((0.012 + speed / 76 * 0.045) * (1 + intensity * 0.12), now, 0.1);
    if (this.filter) this.filter.frequency.setTargetAtTime(650 + intensity * 260, now, 0.12);
  }

  // Original 64-bar retrowave arrangement at 160 BPM. Four distinct
  // 16-bar sections form a 96-second loop; melodic phrases and backing layers
  // evolve throughout instead of repeating a short four-bar pattern.
  startMusic() {
    if (!this.context || !this.master || this.musicActive) return;
    this.musicBus = this.context.createGain();
    this.musicBus.gain.setValueAtTime(0.0001, this.context.currentTime);
    this.musicBus.gain.setTargetAtTime(0.34, this.context.currentTime, 0.16);
    this.musicBus.connect(this.master);
    this.musicActive = true;
    this.musicNextLoopTime = this.context.currentTime + 0.12;
    this.scheduleMusicAhead();
  }

  scheduleMusicAhead() {
    if (!this.musicActive || !this.context) return;
    const horizon = this.context.currentTime + 1.6;
    while (this.musicNextLoopTime < horizon) {
      this.scheduleMusicLoop(this.musicNextLoopTime);
      this.musicNextLoopTime += this.musicLoopDuration;
    }
    this.musicTimer = setTimeout(() => this.scheduleMusicAhead(), 220);
  }

  scheduleMusicLoop(startTime) {
    const beat = 60 / this.musicTempo;
    const eighth = beat / 2;
    const progression = [
      [45, 48, 52], [41, 45, 48], [48, 52, 55], [43, 47, 50],
      [45, 48, 52], [41, 45, 48], [38, 41, 45], [40, 44, 47],
      [48, 52, 55], [43, 47, 50], [45, 48, 52], [41, 45, 48],
      [38, 41, 45], [41, 45, 48], [43, 47, 50], [40, 44, 47]
    ];
    const motifs = [
      [81, 84, 88, 91, 88, 84, 83, 84],
      [76, 79, 84, 88, 86, 84, 79, 76],
      [79, 84, 88, 91, 93, 91, 88, 84],
      [83, 86, 91, 95, 91, 88, 86, 83],
      [81, 84, 89, 93, 91, 89, 84, 81],
      [76, 81, 84, 88, 91, 88, 84, 81],
      [79, 83, 86, 91, 89, 86, 83, 79],
      [74, 79, 83, 86, 91, 86, 83, 79],
      [84, 88, 91, 96, 93, 91, 88, 84],
      [81, 86, 89, 93, 96, 93, 89, 86],
      [79, 84, 88, 93, 91, 88, 84, 79],
      [83, 86, 91, 98, 95, 91, 86, 83],
      [81, 84, 88, 93, 96, 93, 88, 84],
      [79, 83, 86, 91, 95, 91, 86, 83],
      [76, 81, 84, 89, 93, 89, 84, 81],
      [79, 84, 88, 91, 96, 93, 88, 84]
    ];
    for (let bar = 0; bar < this.musicLoopBars; bar++) {
      const barStart = startTime + bar * 4 * beat;
      const section = Math.floor(bar / 16);
      const chord = progression[bar % progression.length];
      const phraseIndex = Math.floor(bar / 4);
      const motif = motifs[phraseIndex % motifs.length];
      const transformed = phraseIndex >= 8;
      const phraseTranspose = section === 3 ? 2 : (section === 2 ? -2 : 0);

      // Warm sustained chord bed, with brighter upper voicing in the final section.
      const padVolume = section === 2 ? 0.026 : 0.019;
      for (let tone = 0; tone < 3; tone++) {
        this.playMusicNote(chord[tone] + 12, barStart, beat * 3.7, 'triangle', padVolume, 1250);
      }
      if (section === 3) {
        this.playMusicNote(chord[2] + 24, barStart, beat * 3.4, 'sawtooth', 0.012, 2600);
      }

      // Each four-bar phrase has its own contour; the second half flips and
      // lifts selected phrases so the long loop develops instead of cycling a riff.
      for (let step = 0; step < 8; step++) {
        const sourceStep = transformed && phraseIndex % 2 === 0 ? 7 - step : step;
        let note = motif[sourceStep] + phraseTranspose;
        if (transformed && phraseIndex % 3 === 1) note += 12;
        const at = barStart + step * eighth;
        const melodyVolume = section === 0 ? 0.034 : (section === 2 ? 0.041 : 0.052);
        if (section !== 2 || bar % 2 === 0 || step % 2 === 0) {
          this.playMusicNote(note, at, eighth * 0.82, 'sawtooth', melodyVolume, section === 3 ? 2900 : 2200);
        }
        if (section === 3 && step % 2 === 1) {
          this.playMusicNote(note - 12, at, eighth * 0.68, 'triangle', 0.018, 1200);
        }
      }

      // Driving eighth-note bass changes its movement between sections.
      for (let step = 0; step < 8; step++) {
        const at = barStart + step * eighth;
        const bassPattern = section === 2
          ? [0, 0, 7, 0, 0, 12, 7, 0]
          : (section === 3 ? [0, 12, 7, 12, 0, 12, 7, 10] : [0, 0, 7, 0, 0, 0, 10, 7]);
        const bass = chord[0] - 12 + bassPattern[step];
        this.playMusicNote(bass, at, eighth * 0.88, 'square', section === 2 ? 0.052 : 0.067, 620);
      }

      // Four-on-the-floor in the main and final sections; half-time intro
      // and a lighter breakdown keep the 96-second arrangement moving.
      for (let beatIndex = 0; beatIndex < 4; beatIndex++) {
        const at = barStart + beatIndex * beat;
        const kick = section === 0 ? beatIndex % 2 === 0 : section === 2 ? beatIndex === 0 || beatIndex === 2 : true;
        if (kick) this.playMusicKick(at);
        if ((section !== 0 && (beatIndex === 1 || beatIndex === 3)) || (section === 0 && beatIndex === 3)) {
          this.playMusicNoise(at, beat * 0.19, section === 2 ? 0.045 : 0.07, 1700);
        }
      }
      const hatVolume = section === 2 ? 0.008 : (section === 0 ? 0.012 : 0.019);
      for (let step = 0; step < 8; step++) {
        if (section !== 2 || step % 2 === 1) {
          this.playMusicNoise(barStart + step * eighth, beat * 0.075, hatVolume, 8200);
        }
      }
      // Short fills every eighth bar mark section movement without breaking the loop.
      if (bar % 8 === 7) {
        for (let hit = 0; hit < 4; hit++) {
          this.playMusicNoise(barStart + 3 * beat + hit * eighth / 2, 0.055, 0.028 + hit * 0.009, 2400 + hit * 900);
        }
      }
    }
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
    oscillator.frequency.setValueAtTime(118, when);
    oscillator.frequency.exponentialRampToValueAtTime(42, when + 0.16);
    envelope.gain.setValueAtTime(0.0001, when);
    envelope.gain.linearRampToValueAtTime(0.13, when + 0.006);
    envelope.gain.exponentialRampToValueAtTime(0.001, when + 0.19);
    oscillator.connect(envelope);
    envelope.connect(this.musicBus);
    this.trackMusicNode(oscillator);
    oscillator.start(when);
    oscillator.stop(when + 0.2);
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
    this.musicActive = false;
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

  setMuted(value) {
    this.muted = value;
    if (this.master && this.context) {
      this.master.gain.setTargetAtTime(value ? 0 : 0.24, this.context.currentTime, 0.04);
    }
  }
}
