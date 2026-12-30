import assert from 'node:assert/strict';
import { statSync, readFileSync } from 'node:fs';
import { AudioEngine, RACE_MUSIC_FILES } from '../src/audio.js';

const assets = [
  ['Menu background.mp3', 1000000],
  ...RACE_MUSIC_FILES.map(name => [name, 1000000])
];
for (const [name, minimumBytes] of assets) {
  const file = new URL('../assets/audio/' + encodeURIComponent(name), import.meta.url);
  assert.ok(statSync(file).size > minimumBytes, name + ' should exist and contain audio data');
}

const gameSource = readFileSync(new URL('../src/game.js', import.meta.url), 'utf8');
const countdownStart = gameSource.slice(gameSource.indexOf("if (this.mode === 'countdown')"), gameSource.indexOf("if (this.mode === 'running')"));
const cupHeat = gameSource.slice(gameSource.indexOf('  beginHeat('), gameSource.indexOf('  update(dt)'));
const pauseBlock = gameSource.slice(gameSource.indexOf('  pause()'), gameSource.indexOf('  end()'));
const resumeBlock = gameSource.slice(gameSource.indexOf('  resume()'), gameSource.indexOf('  end()'));
assert.ok(countdownStart.includes('this.audio.startRaceMusic()'), 'Cup race music should start only when the countdown reaches GO');
assert.ok(cupHeat.includes('this.audio.fadeOutMusic()'), 'Cup menu music should fade out as the next heat countdown begins');
assert.ok(gameSource.slice(gameSource.indexOf('  async prepareMode('), gameSource.indexOf('  prepareBumpJumpSystems(')).includes('this.audio.preloadRaceMusic()'), 'The selected race track should download and decode during mode preparation before gameplay');
assert.ok(gameSource.slice(gameSource.indexOf('  async afterHeatResult('), gameSource.indexOf('  finalCupResult(') > 0 ? gameSource.indexOf('  finalCupResult(') : gameSource.length).includes('await this.audio.preloadRaceMusic()'), 'The next Cup heat track should be prepared while the player reviews the previous heat');
assert.ok(!cupHeat.includes('this.audio.preloadRaceMusic()'), 'Cup countdown must not start race-track downloads or decoding');
assert.ok(gameSource.slice(gameSource.indexOf('  startEndless()'), gameSource.indexOf('  resetEndless()')).includes('this.audio.startRaceMusic()'), 'Endless music should start when the run begins');
assert.ok(gameSource.slice(gameSource.indexOf('  startBumpJump()'), gameSource.indexOf('  resetBumpJump()')).includes('this.audio.startRaceMusic()'), 'Bump & Jump music should start when the run begins');
assert.ok(gameSource.includes('this.audio.startMenuMusic();'), 'Menu music should be restored for menu and Cup result states');
const returnToTitle = gameSource.slice(gameSource.indexOf('  returnToTitle()'), gameSource.indexOf('  startBumpJump()'));
assert.ok(returnToTitle.includes('this.audio.setPaused(false)'), 'Quitting from pause should restore normal volume before returning to the title');
assert.ok(pauseBlock.includes('this.audio.setPaused(true)'), 'Pausing should attenuate all audio without stopping music');
assert.ok(!pauseBlock.includes('stopMusic'), 'Pausing must not stop music');
assert.ok(resumeBlock.includes('this.audio.setPaused(false)'), 'Resuming should restore the prior audio level');
assert.ok(!resumeBlock.includes('startMusic'), 'Resuming must not restart the current song');

const audioSource = readFileSync(new URL('../src/audio.js', import.meta.url), 'utf8');
assert.ok(audioSource.includes("from './assets/AssetManifest.js'") && audioSource.includes('AUDIO_ASSETS, RACE_MUSIC_FILES'), 'AudioEngine should use the central local audio manifest');
assert.ok(audioSource.includes('AUDIO_ASSETS.menuMusic.url'), 'Menu playback should use the manifest entry');
assert.equal(RACE_MUSIC_FILES.length, 8, 'All eight eligible race MP3 assets should be in the playlist');
assert.ok(!RACE_MUSIC_FILES.includes('Menu background.mp3'), 'Menu music must be excluded from race selection');
assert.ok(audioSource.includes('source.loop = true'), 'Background music should loop continuously');
const preloadBlock = audioSource.slice(audioSource.indexOf('  async prepareRaceMusic('), audioSource.indexOf('  cancelRaceMusicPreparation('));
assert.ok(preloadBlock.includes('await pending') && preloadBlock.includes('this.loadMusicBuffer(asset.url'), 'Race music must be downloaded and decoded during preparation');
const startRaceBlock = audioSource.slice(audioSource.indexOf('  startRaceMusic()'), audioSource.indexOf('  preloadRaceMusic('));
assert.ok(startRaceBlock.includes("prepared.status !== 'ready'") && !startRaceBlock.includes('Math.random'), 'Race playback must consume a prepared track and never select or download one at race start');
assert.ok(audioSource.includes('scheduleMenuPrefetch') && audioSource.includes('cancelMenuPrefetch'), 'Menu audio prefetch should run in the background and be cancellable when race preparation begins');
assert.ok(audioSource.includes('void this.activatePendingMusic()') && audioSource.includes('musicActivationPromise'), 'Audio startup should not block gameplay on pending music decode');
assert.ok(audioSource.includes('setPaused(value)'), 'AudioEngine should expose non-interrupting pause attenuation');
assert.ok(audioSource.includes('this.paused ? 0.5 : 1'), 'Pause should reduce the complete master mix by exactly 50%');

class FakeParam {
  constructor(value=1) { this.value=value; this.events=[]; }
  setValueAtTime(value,time) { this.value=value; this.events.push(['set',value,time]); }
  setTargetAtTime(value,time,constant) { this.value=value; this.events.push(['target',value,time,constant]); }
  linearRampToValueAtTime(value,time) { this.value=value; this.events.push(['ramp',value,time]); }
  cancelScheduledValues(time) { this.events.push(['cancel',time]); }
}
class FakeGain {
  constructor() { this.gain=new FakeParam(0.34); }
  connect() {}
  disconnect() {}
}
class FakeSource {
  constructor() { this.listeners={}; }
  addEventListener(name,fn) { this.listeners[name]=fn; }
  connect() {}
  disconnect() {}
  start(when) { this.startedAt=when; }
  stop(when) { this.stoppedAt=when; }
}
const sources=[];
const fakeContext={
  currentTime:12, state:'running', sampleRate:44100,
  createGain:()=>new FakeGain(),
  createBufferSource:()=>{const source=new FakeSource();sources.push(source);return source;},
  decodeAudioData:async()=>({duration:90})
};
const originalFetch=globalThis.fetch;
globalThis.fetch=async()=>({ok:true,arrayBuffer:async()=>new ArrayBuffer(8)});
const engine=new AudioEngine();
engine.context=fakeContext;
engine.master=new FakeGain();
engine.startMenuMusic();
assert.equal(engine.musicBuffers.size, 0, 'Menu music must not download during initial application startup');
await engine.start();
await new Promise(resolve=>setImmediate(resolve));
assert.equal(engine.currentTrack?.key,'menu','Title menu should start the menu track after audio unlock');
assert.equal(sources[0]?.loop,true,'Menu track should loop');
assert.ok(sources[0]?.startedAt>=12,'Menu track should be scheduled immediately');

let raceFetchCount = 0;
globalThis.fetch=async()=>{raceFetchCount++;return {ok:true,arrayBuffer:async()=>new ArrayBuffer(8)};};
await engine.preloadRaceMusic();
assert.equal(raceFetchCount,1,'Mode preparation should fetch only its selected race track, not the full playlist');
const firstPreparedRaceIndex = engine.preparedRaceTrack?.index;
const sharedPreparation = await engine.preloadRaceMusic();
assert.equal(sharedPreparation.status, 'ready', 'Repeated preparation requests should report the already prepared track as ready');
assert.equal(engine.preparedRaceTrack?.index, firstPreparedRaceIndex, 'Repeated preparation must retain the same selected race track');
assert.equal(raceFetchCount,1,'Repeated preparation requests must not duplicate the selected track download');
const preparedRaceIndex = engine.preparedRaceTrack?.index;
engine.startRaceMusic();
await new Promise(resolve=>setImmediate(resolve));
assert.equal(engine.currentTrack?.key,'race-' + preparedRaceIndex,'Race start should use the track selected and decoded during preparation');
assert.ok(engine.lastRacePreparation?.readyAt <= engine.lastRacePreparation?.playbackRequestedAt, 'Race audio must be decoded before playback is requested');
assert.ok(sources[0].stoppedAt>sources[0].startedAt,'Previous track should fade out before it is stopped');
assert.equal(sources.at(-1)?.loop,true,'Race track should loop');
assert.equal(raceFetchCount,1,'Starting race playback must reuse the decoded buffer without another network request');

engine.setPaused(true);
assert.equal(engine.paused,true,'Pause state should be retained');
assert.equal(engine.master.gain.events.at(-1)[1],0.12,'Pause should set the master mix to 50%');
assert.equal(engine.currentTrack?.key.startsWith('race-'),true,'Pause should leave the current race song playing');
engine.setPaused(false);
assert.equal(engine.master.gain.events.at(-1)[1],0.24,'Resume should restore the normal master mix');

engine.fadeOutMusic();
assert.equal(engine.currentTrack,null,'Explicit fade should release the active track');
await engine.preloadRaceMusic();
const cancelledTrackUrl = engine.preparedRaceTrack.url.href;
engine.cancelRaceMusicPreparation();
assert.equal(engine.preparedRaceTrack,null,'Returning to the menu should cancel an unused prepared race track');
assert.equal(engine.musicBuffers.has(cancelledTrackUrl),false,'Cancelling a decoded, unused track should release its memory cache entry');

// Race playback without a prepared buffer must not trigger a late download.
let unpreparedFetchCount = 0;
globalThis.fetch = async () => { unpreparedFetchCount++; return { ok:true, arrayBuffer:async()=>new ArrayBuffer(8) }; };
const unpreparedEngine = new AudioEngine();
unpreparedEngine.context = { ...fakeContext };
unpreparedEngine.master = new FakeGain();
assert.equal(unpreparedEngine.startRaceMusic(), false, 'Race music should remain silent rather than start an unprepared download');
assert.equal(unpreparedFetchCount, 0, 'No race audio request may begin at playback time');

// A pending music decode must never hold up a mode-start request.
let releaseSlowFetch;
globalThis.fetch=()=>new Promise(resolve=>{releaseSlowFetch=()=>resolve({
  ok:true,arrayBuffer:async()=>new ArrayBuffer(8)
});});
const slowEngine=new AudioEngine();
slowEngine.context={...fakeContext};
slowEngine.master=new FakeGain();
slowEngine.musicRequestToken=1;
slowEngine.pendingMusic={
  key:'slow-menu',
  url:new URL('https://example.test/slow-menu.mp3'),
  token:1
};
await slowEngine.start();
assert.equal(typeof releaseSlowFetch,'function','Pending music activation should begin in the background');
assert.equal(slowEngine.currentTrack,null,'Audio start should return before slow music decoding finishes');
const pendingActivation=slowEngine.musicActivationPromise;
releaseSlowFetch();
await pendingActivation;
assert.equal(slowEngine.currentTrack?.key,'slow-menu','Background music should activate after the delayed decode completes');

// A newer race-track request must not wait for an older menu-track decode.
let releaseOldMenu, releaseNewRace;
globalThis.fetch=url=>new Promise(resolve=>{
  const finish=()=>resolve({ok:true,arrayBuffer:async()=>new ArrayBuffer(8)});
  if (String(url).includes('old-menu')) releaseOldMenu=finish;
  else releaseNewRace=finish;
});
const concurrentEngine=new AudioEngine();
concurrentEngine.context={...fakeContext};
concurrentEngine.master=new FakeGain();
concurrentEngine.musicRequestToken=1;
concurrentEngine.pendingMusic={
  key:'old-menu',
  url:new URL('https://example.test/old-menu.mp3'),
  token:1
};
await concurrentEngine.start();
const oldActivation=concurrentEngine.musicActivationPromise;
concurrentEngine.musicRequestToken=2;
concurrentEngine.pendingMusic={
  key:'race-2',
  url:new URL('https://example.test/race-2.mp3'),
  token:2
};
await concurrentEngine.start();
const raceActivation=concurrentEngine.musicActivationPromise;
assert.equal(typeof releaseOldMenu,'function');
assert.equal(typeof releaseNewRace,'function',
  'new race music should begin decoding while the old menu track is still loading');
releaseNewRace();
await raceActivation;
assert.equal(concurrentEngine.currentTrack?.key,'race-2',
  'the latest race track should become active without waiting for the menu track');
releaseOldMenu();
await oldActivation;
assert.equal(concurrentEngine.currentTrack?.key,'race-2',
  'a late menu decode must not replace the newer race soundtrack');

globalThis.fetch=originalFetch;
console.log('Music checks passed: MP3 assets, title/race selection, transitions, looping and pause attenuation.');
