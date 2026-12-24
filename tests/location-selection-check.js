import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { Track } from '../src/track.js';

const html = readFileSync('index.html', 'utf8');
const css = readFileSync('src/style.css', 'utf8');
const main = readFileSync('src/main.js', 'utf8');
const game = readFileSync('src/game.js', 'utf8');
const track = readFileSync('src/track.js', 'utf8');
const config = readFileSync('src/config.js', 'utf8');
const serviceWorker = readFileSync('service-worker.js', 'utf8');

assert.match(html, /id="location-screen"[^>]*role="dialog"/,
  'location selection is a dedicated accessible screen');
for (const id of ['coast', 'desert', 'forest', 'city', 'snow']) {
  assert.match(html, new RegExp('id="location-' + id + '"'),
    id + ' is selectable from the location screen');
  assert.match(css, new RegExp('location-card-art\\.' + id),
    id + ' has a distinct illustrated preview');
}
assert.match(html, /id="location-start"/, 'location screen has an explicit start action');
assert.match(html, /id="location-back"/, 'location screen can return to the title menu');
assert.match(main, /openLocationSelection\(CONFIG\.MODE\)/,
  'Start Cup opens the location screen instead of launching immediately');
assert.match(main, /openLocationSelection\('BUMP_JUMP'\)/,
  'Bump & Jump opens the location screen instead of launching immediately');
assert.match(main, /game\.setSelectedEnvironment\(selectedLocationIndex\)/,
  'the chosen environment is passed into the game before launch');
assert.match(main, /setAttribute\('aria-pressed'/,
  'selected destination is exposed to assistive technology');
assert.match(game, /localStorage\.getItem\('neon-run-location'\)/,
  'the last selected destination is restored on the same device');
assert.match(game, /localStorage\.setItem\('neon-run-location'/,
  'the selected destination is saved on the same device');
assert.match(game, /this\.track\.setFixedEnvironment\(this\.selectedEnvironmentIndex\)/,
  'Cup and Bump & Jump apply the selected fixed environment');
assert.match(game, /this\.track\.setFixedEnvironment\(null\)/,
  'Endless explicitly clears the fixed environment override');
const trackControl = Object.create(Track.prototype);
trackControl.fixedEnvironmentIndex = null;
trackControl.setFixedEnvironment(4);
assert.equal(trackControl.fixedEnvironmentIndex, 4, 'fixed environment accepts the Snow registry index');
trackControl.setFixedEnvironment(null);
assert.equal(trackControl.fixedEnvironmentIndex, null, 'fixed environment can be cleared for Endless');
assert.throws(() => trackControl.setFixedEnvironment(5), RangeError,
  'fixed environment rejects indices outside the five registered environments');
assert.match(track, /this\.fixedEnvironmentIndex \?\?/,
  'track reset and updates honor a fixed environment when supplied');
assert.match(track, /Math\.floor\(mile \/ 3\) % CONFIG\.ENVIRONMENTS\.length/,
  'the original distance-based environment rotation remains the fallback');
assert.match(config, /name: 'COAST'[\s\S]*name: 'DESERT'[\s\S]*name: 'FOREST'[\s\S]*name: 'CITY'[\s\S]*name: 'SNOW'/,
  'the five selectable destinations match the existing environment registry');
assert.match(css, /@media\(max-width:720px\)/,
  'location cards reflow for mobile viewports');
assert.match(css, /@media\(orientation:landscape\) and \(max-height:520px\)/,
  'location selection has a compact landscape layout');
assert.match(serviceWorker, /neon-run-shell-v42/,
  'the service worker cache is versioned for the updated UI');

console.log('Location selection checks passed: five destinations, mode routing, fixed-run environment, Endless rotation fallback, mobile layout and cache refresh.');
