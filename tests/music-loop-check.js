import assert from 'node:assert/strict';
import fs from 'node:fs';

const source = fs.readFileSync(new URL('../src/audio.js', import.meta.url), 'utf8');

assert.match(source, /this\.musicTempo = 160;/, 'music tempo must remain 160 BPM');
assert.match(source, /this\.musicLoopBars = 32;/, 'the active loop must contain 32 bars');
assert.match(source, /this\.legacyMusicLoopBars = 128;/, 'the prior composition must remain available');
assert.match(source, /this\.musicBarIndex = this\.musicUseLegacy \? 0 : -2;/,
  'the two-bar intro must precede loop bar 1');
assert.match(source, /if \(bar < 0\) \{\s*this\.scheduleMusicIntroBar\(startTime, bar \+ 2\);/,
  'intro bars must be scheduled before the loop');
assert.match(source, /this\.musicBarIndex\+\+;\s*if \(this\.musicBarIndex >= loopBars\) this\.musicBarIndex = 0;/,
  'the scheduler must wrap exactly at the configured whole-bar loop length');
assert.match(source, /for \(let beatIndex = 0; beatIndex < 4; beatIndex\+\+\) \{\s*this\.playMusicKick\(startTime \+ beatIndex \* beat\);\s*\}/,
  'every active loop bar must schedule four kick beats');
assert.match(source, /TURNAROUND: \[40, 36, 43, 47\]/,
  'the turnaround must return to the E-minor progression');
assert.match(source, /47: \[47, 51, 54, 57\].*B7 dominant turnaround/s,
  'the final progression chord must be B7');
assert.match(source, /if \(this\.musicUseLegacy\) \{\s*this\.scheduleLegacyMusicBar\(startTime, bar\);/,
  'the old 128-bar arrangement must remain selectable for rollback');
assert.match(source, /this\.musicUseLegacy = false;/,
  'the new composition must be the default');

console.log('Music loop structure checks passed.');
