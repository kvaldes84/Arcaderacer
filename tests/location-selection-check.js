import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { Track } from '../src/track.js';
import { chooseCupEnvironments } from '../src/scoring/CupEnvironmentRotation.js';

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
assert.match(html, /id="location-start"/, 'Bump & Jump location screen has an explicit start action');
assert.match(html, /id="cup-route-preview"/, 'Cup has a dedicated three-heat environment reveal');
assert.match(html, /id="cup-route-cards"/, 'Cup reveal displays all three heat environment cards');
assert.match(html, /id="cup-route-note"/, 'Cup reveal explains that the player controls when the championship starts');
assert.match(html, /id="cup-route-start"/, 'Cup reveal has an explicit Start action');
assert.match(html, /id="cup-route-back"/, 'Cup reveal has an explicit Back action');
assert.match(html, /id="location-back"/, 'location screen can return to the title menu');
assert.match(main, /bindSettingsButton\('start-button', openCupRoutePreview\)/,
  'Start Cup opens the three-environment route reveal through the mobile-safe menu activation path');
assert.match(main, /openLocationSelection\('BUMP_JUMP'\)/,
  'Bump & Jump retains its player-selected location screen');
assert.match(main, /game\.prepareCupEnvironments\(\)/,
  'Cup previews the same randomized environments that will be raced');
assert.match(main, /Heat #/,
  'Cup reveal labels each environment with its heat number');
assert.doesNotMatch(main, /cupRouteTimer|cup-route-countdown-label/,
  'Cup route preview has no automatic countdown or timed launch');
assert.match(main, /mode === 'BUMP_JUMP'\) game\.setSelectedEnvironment\(selectedLocationIndex\)/,
  'only Bump & Jump uses the player-selected location');
assert.match(html, /id="location-vehicle-summary"/, 'Mode preparation shows the shared selected vehicle');
assert.match(html, /class="location-difficulty-control"/, 'Mode preparation contains a compact difficulty control');
assert.ok(html.indexOf('id="difficulty"') > html.indexOf('id="location-screen"') && html.indexOf('id="difficulty"') < html.indexOf('id="vehicle-showcase"'), 'Difficulty is selected during preparation rather than on the title');
assert.doesNotMatch(main, /location-mode-details|DIFFICULTY · /, 'Preparation does not duplicate difficulty as explanatory text');
assert.match(main, /setAttribute\('aria-pressed'/,
  'selected destination is exposed to assistive technology');
assert.match(game, /localStorage\.getItem\('neon-run-location'\)/,
  'the last selected destination is restored on the same device');
assert.match(game, /localStorage\.setItem\('neon-run-location'/,
  'the selected destination is saved on the same device');
assert.match(game, /this\.track\.setFixedEnvironment\(this\.selectedEnvironmentIndex\)/,
  'Bump & Jump applies the selected fixed environment');
assert.match(game, /this\.mode === 'start' && next === this\.selectedEnvironmentIndex &&/,
  'reopening the location screen with the same selected environment skips a redundant full track reset');
assert.match(game, /chooseCupEnvironments\(CONFIG\.ENVIRONMENTS\.length, random\)/,
  'Cup chooses three distinct registered environments without replacement');
assert.match(game, /this\.track\.setFixedEnvironment\(environmentIndex\)/,
  'each Cup heat fixes the track to its assigned environment');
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
assert.match(css, /\.location-preview-art::after\{[^}]*top:84%;bottom:-22%/,
  'large environment preview road begins at the base of its horizon artwork');
assert.match(css, /\.location-card-art::after\{[^}]*top:90%;bottom:-35%/,
  'small environment preview road begins at the base of its horizon artwork');
assert.match(css, /@media\(max-width:720px\)/,
  'location cards reflow for mobile viewports');
assert.match(css, /@media\(orientation:landscape\) and \(max-height:520px\)/,
  'location selection has a compact landscape layout');
assert.match(serviceWorker, /neon-run-shell-v55/,
  'the service worker cache is versioned for the updated UI');


const firstRoute = chooseCupEnvironments(5, () => 0);
const secondRoute = chooseCupEnvironments(5, () => 0.999999);
assert.equal(firstRoute.length, 3, 'Cup route contains exactly three environments');
assert.equal(new Set(firstRoute).size, 3, 'no environment repeats within a Cup');
assert.ok(firstRoute.every(index => index >= 0 && index < 5), 'Cup route uses only registered environments');
assert.equal(secondRoute.length, 3, 'a new Cup route still contains three environments');
assert.equal(new Set(secondRoute).size, 3, 'a new Cup route also contains no repeats');
assert.throws(() => chooseCupEnvironments(2), RangeError, 'Cup selection requires at least three environments');

console.log('Location selection checks passed: unique random Cup environments, player-controlled three-heat route reveal, Bump & Jump location choice, Endless rotation fallback, mobile layout and cache refresh.');
