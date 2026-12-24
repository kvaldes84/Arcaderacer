import assert from 'node:assert/strict';
import { statSync, readFileSync } from 'node:fs';

const intro = new URL('../assets/audio/arcaderacer-race-theme-intro.ogg', import.meta.url);
const loop = new URL('../assets/audio/arcaderacer-race-theme-loop.ogg', import.meta.url);
const preview = new URL('../assets/audio/arcaderacer-race-theme-preview.ogg', import.meta.url);
assert.ok(statSync(intro).size > 10000, 'Soundtrack intro OGG should be present and non-empty');
assert.ok(statSync(loop).size > 100000, 'Soundtrack loop OGG should be present and non-empty');
assert.ok(statSync(preview).size > 100000, 'Full soundtrack preview OGG should be present and non-empty');

const audioSource = readFileSync(new URL('../src/audio.js', import.meta.url), 'utf8');
assert.ok(audioSource.includes('loadRaceMusicBuffers()'), 'AudioEngine should load the rendered music buffers');
assert.ok(audioSource.includes('loopSource.loop = true'), 'Rendered loop should repeat using AudioBufferSourceNode looping');
assert.ok(audioSource.includes('startLegacyMusic()'), 'Legacy procedural music should remain available as a fallback');

console.log('Race soundtrack asset checks passed: intro, loop, AudioEngine loading and fallback.');
