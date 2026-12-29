import assert from 'node:assert/strict';
import { getGeographicTransitionProfile } from '../src/world/GeographicTransitionCatalog.js';
import {
  ENVIRONMENT_TRANSITION_HALF_LENGTH,
  ENVIRONMENT_TRANSITION_LENGTH,
  ENVIRONMENT_TRANSITION_SPAN,
  getEnvironmentTransition
} from '../src/EnvironmentTransitionController.js';

const count = 5;
const boundary = ENVIRONMENT_TRANSITION_SPAN;
const coastDesertLength = getGeographicTransitionProfile('coast', 'desert').lengthMeters;
const coastDesertHalf = coastDesertLength / 2;
const before = getEnvironmentTransition(boundary - coastDesertHalf, count);
const center = getEnvironmentTransition(boundary, count);
const after = getEnvironmentTransition(boundary + coastDesertHalf, count);
assert.equal(before.active, true);
assert.equal(before.fromIndex, 0);
assert.equal(before.toIndex, 1);
assert.equal(before.progress, 0);
assert.equal(center.progress, 0.5);
assert.equal(after.active, true);
assert.equal(after.progress, 1);
assert.equal(after.environmentIndex, 1);

const outsideBefore = getEnvironmentTransition(boundary - coastDesertHalf - 0.01, count);
const outsideAfter = getEnvironmentTransition(boundary + coastDesertHalf + 0.01, count);
assert.equal(outsideBefore.active, false);
assert.equal(outsideBefore.environmentIndex, 0);
assert.equal(outsideAfter.active, false);
assert.equal(outsideAfter.environmentIndex, 1);
assert.equal(ENVIRONMENT_TRANSITION_LENGTH, ENVIRONMENT_TRANSITION_HALF_LENGTH * 2);
assert.equal(center.transitionLength, coastDesertLength);
assert.equal(center.transitionId, 'coast-to-desert');

const wrapped = getEnvironmentTransition(ENVIRONMENT_TRANSITION_SPAN * count, count);
assert.equal(wrapped.fromIndex, 4);
assert.equal(wrapped.toIndex, 0);
assert.equal(wrapped.progress, 0.5);

const fixed = getEnvironmentTransition(boundary, count, 3);
assert.equal(fixed.active, false);
assert.equal(fixed.fromIndex, 3);
assert.equal(fixed.toIndex, 3);
assert.equal(fixed.environmentIndex, 3);

for (const invalid of [NaN, Infinity]) {
  assert.throws(() => getEnvironmentTransition(invalid, count), TypeError);
}
assert.throws(() => getEnvironmentTransition(0, 0), TypeError);
assert.throws(() => getEnvironmentTransition(0, count, 5), RangeError);
console.log('Environment transition controller checks passed.');
