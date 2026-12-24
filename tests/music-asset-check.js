import assert from 'node:assert/strict';
import { statSync, readFileSync } from 'node:fs';
import { AudioEngine } from '../src/audio.js';

const intro = new URL('../assets/audio/arcaderacer-race-theme-intro.ogg', import.meta.url);
const loop = new URL('../assets/audio/arcaderacer-race-theme-loop.ogg', import.meta.url);
assert.ok(statSync(intro).size > 10000, 'Soundtrack intro OGG should be present and non-empty');
assert.ok(statSync(loop).size > 100000, 'Soundtrack loop OGG should be present and non-empty');

const gameSource = readFileSync(new URL('../src/game.js', import.meta.url), 'utf8');
const countdownStart = gameSource.slice(gameSource.indexOf("if (this.mode === 'countdown')"), gameSource.indexOf("if (this.mode === 'running')"));
const endlessStart = gameSource.slice(gameSource.indexOf('  startEndless()'), gameSource.indexOf('  resetEndless()'));
const pauseBlock = gameSource.slice(gameSource.indexOf('  pause()'), gameSource.indexOf('  end()'));
const resumeBlock = gameSource.slice(gameSource.indexOf('  resume()'), gameSource.indexOf('  end()'));
assert.ok(countdownStart.includes('this.audio.startMusic()'), 'Elimination Cup should start the soundtrack when the race begins');
assert.ok(endlessStart.includes('this.audio.startMusic()'), 'Endless should start the soundtrack when the run begins');
assert.ok(gameSource.slice(gameSource.indexOf('  startBumpJump()'), gameSource.indexOf('  resetBumpJump()')).includes('this.audio.startMusic()'), 'Bump & Jump should continue to start the soundtrack');
assert.ok(pauseBlock.includes('this.audio.stopMusic()'), 'Pausing any mode should stop the soundtrack');
assert.ok(resumeBlock.includes('this.audio.startMusic()'), 'Resuming any mode should restart the soundtrack');

const audioSource = readFileSync(new URL('../src/audio.js', import.meta.url), 'utf8');
assert.ok(audioSource.includes('loadRaceMusicBuffers()'), 'AudioEngine should load the rendered music buffers');
assert.ok(audioSource.includes('loopSource.loop = true'), 'Rendered loop should repeat using AudioBufferSourceNode looping');
assert.ok(!audioSource.slice(audioSource.indexOf('loadRaceMusicBuffers()'), audioSource.indexOf('async loadRaceMusicBuffers()')).includes('startLegacyMusic()'), 'The replaced legacy Bump & Jump song must never start as a fallback');

class FakeGain {
  constructor() {
    this.gain = {
      setValueAtTime() {},
      setTargetAtTime() {},
      cancelScheduledValues() {}
    };
  }
  connect() {}
  disconnect() {}
}

class FakeSource {
  addEventListener() {}
  connect() {}
  disconnect() {}
  start(when) { this.startedAt = when; }
  stop(when) { this.stoppedAt = when; }
}

const sources = [];
let decodeIndex = 0;
const fakeContext = {
  currentTime: 12,
  createGain: () => new FakeGain(),
  createBufferSource: () => {
    const source = new FakeSource();
    sources.push(source);
    return source;
  },
  decodeAudioData: async () => ({ duration: decodeIndex++ === 0 ? 3.076923 : 49.230769 })
};
const originalFetch = globalThis.fetch;
globalThis.fetch = async () => ({
  ok: true,
  arrayBuffer: async () => new ArrayBuffer(8)
});

const engine = new AudioEngine();
engine.context = fakeContext;
engine.master = new FakeGain();
engine.startMusic();
await new Promise(resolve => setImmediate(resolve));
assert.equal(sources.length, 2, 'AudioEngine should create separate intro and loop sources');
assert.ok(Math.abs(sources[0].startedAt - 12.04) < 1e-9, 'Intro should start after the short bus lead-in');
assert.ok(Math.abs(sources[1].startedAt - (12.04 + 3.076923)) < 1e-9, 'Loop should begin exactly after the intro');
assert.equal(sources[1].loop, true, 'Loop source should repeat continuously');
assert.equal(sources[1].loopStart, 0, 'Loop should begin at the start of the rendered loop asset');
assert.equal(sources[1].loopEnd, 49.230769, 'Loop should use the complete rendered loop asset');
engine.stopMusic();
assert.ok(sources.every(source => source.stoppedAt !== undefined), 'Stopping music should stop both sources');

const fallbackEngine = new AudioEngine();
fallbackEngine.context = fakeContext;
fallbackEngine.master = new FakeGain();
fallbackEngine.loadRaceMusicBuffers = async () => { throw new Error('simulated unsupported audio format'); };
let legacyFallbackStarted = false;
fallbackEngine.stopMusic = function() {
  this.musicActive = false;
  this.musicPlaybackToken = (this.musicPlaybackToken || 0) + 1;
};
fallbackEngine.startLegacyMusic = function() {
  legacyFallbackStarted = true;
  this.musicActive = true;
};
const originalWarn = console.warn;
console.warn = () => {};
fallbackEngine.startMusic();
await new Promise(resolve => setImmediate(resolve));
console.warn = originalWarn;
globalThis.fetch = originalFetch;
assert.ok(!legacyFallbackStarted && !fallbackEngine.musicActive, 'The replaced legacy song must not resume if rendered soundtrack assets fail to load');

console.log('Race soundtrack checks passed: asset files, intro-to-loop timing, repeat, stop and fallback.');
