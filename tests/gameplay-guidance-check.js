import assert from 'node:assert/strict';
import { consumeModeIntro, FirstMileTutorial } from '../src/ui/GameplayGuidance.js';

class MemoryStorage {
  values = new Map();
  getItem(key) { return this.values.has(key) ? this.values.get(key) : null; }
  setItem(key, value) { this.values.set(key, String(value)); }
}

const storage = new MemoryStorage();
assert.match(consumeModeIntro('ELIMINATION_CUP', storage), /PLACE HIGH IN EACH HEAT/);
assert.equal(consumeModeIntro('ELIMINATION_CUP', storage), '',
  'Cup introduction should appear only on the first run on this device');
assert.match(consumeModeIntro('ENDLESS', storage), /MILE MARKERS ON THE ROAD FOR EXTRA TIME/);
assert.equal(consumeModeIntro('ENDLESS', storage), '',
  'Endless introduction should not repeat after it has been seen');
assert.equal(consumeModeIntro('BUMP_JUMP', storage), '',
  'Bump & Jump uses its first-mile tutorial rather than a separate intro card');

const tutorial = new FirstMileTutorial(storage);
let step = tutorial.update({ dt: 0.1, distance: 0, mileUnits: 1000 });
assert.equal(step?.id, 'bump', 'The first tip should explain side-bumping rivals');
step = tutorial.update({ dt: 1.8, distance: 10, mileUnits: 1000, semiAhead: true });
assert.equal(step?.id, 'semi', 'The semi warning should follow when a semi is approaching');
step = tutorial.update({ dt: 1.0, distance: 20, mileUnits: 1000, debrisCue: true });
assert.equal(step?.id, 'jump', 'The jump tip should appear when a debris warning is present');
step = tutorial.update({ dt: 0.1, distance: 30, mileUnits: 1000, jumpLaunched: true });
assert.equal(step, null, 'Using jump during the tutorial should complete that instruction without repeating it');

const interrupted = new FirstMileTutorial(storage);
assert.equal(interrupted.update({ dt: 0.1, distance: 0, mileUnits: 1000 })?.id, 'bump',
  'An early run ending before mile one should allow the tutorial to be shown again');
assert.equal(interrupted.update({ dt: 0, distance: 1000, mileUnits: 1000 }), null);
const returning = new FirstMileTutorial(storage);
assert.equal(returning.update({ dt: 0.1, distance: 0, mileUnits: 1000 }), null,
  'Completing the first mile should suppress repeated tutorial prompts on later runs');

console.log('Gameplay guidance checks passed: one-time mode introductions and contextual first-mile tutorial progression.');
