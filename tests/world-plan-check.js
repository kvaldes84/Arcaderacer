import assert from 'node:assert/strict';
import { DEFAULT_WORLD_ENVIRONMENT_ORDER, DEFAULT_WORLD_ENVIRONMENT_SPAN, WorldPlan } from '../src/world/WorldPlan.js';
import { GEOGRAPHIC_TRANSITION_CATALOG, getGeographicTransitionProfile, listGeographicTransitionProfiles } from '../src/world/GeographicTransitionCatalog.js';

assert.equal(listGeographicTransitionProfiles().length, 5);
assert.equal(DEFAULT_WORLD_ENVIRONMENT_SPAN, 3 * 1609.34);
assert.deepEqual(DEFAULT_WORLD_ENVIRONMENT_ORDER, ['coast', 'desert', 'forest', 'city', 'snow']);
assert.ok(getGeographicTransitionProfile('snow', 'coast'));
assert.equal(getGeographicTransitionProfile('coast', 'snow'), null);
const plan = new WorldPlan({ seed: 12345 });
const samePlan = new WorldPlan({ seed: 12345 });
const boundary = DEFAULT_WORLD_ENVIRONMENT_SPAN;
const profile = GEOGRAPHIC_TRANSITION_CATALOG['coast-to-desert'];
const start = boundary - profile.lengthMeters / 2;
const end = boundary + profile.lengthMeters / 2;
assert.equal(plan.getTransitionAt(start).active, true);
assert.equal(plan.getTransitionAt(start).progress, 0);
assert.ok(Math.abs(plan.getTransitionAt(boundary).progress - 0.5) < 1e-12);
assert.equal(plan.getTransitionAt(boundary).from, 'coast');
assert.equal(plan.getTransitionAt(boundary).to, 'desert');
assert.equal(plan.getTransitionAt(end).progress, 1);
assert.equal(plan.getTransitionAt(end + 0.01).active, false);
assert.equal(plan.getTransitionAt(0).dominantEnvironment, 'coast');
assert.equal(plan.getTransitionAt(-100).dominantEnvironment, 'coast');
assert.equal(plan.getRouteOffsetAt(0), 0);
assert.equal(plan.getRouteOffsetAt(start), 0);
assert.ok(Math.abs(plan.getRouteOffsetAt(boundary) - 90) < 1e-9);
assert.ok(Math.abs(plan.getRouteOffsetAt(end) - 180) < 1e-9);
assert.ok(Math.abs(plan.getRouteOffsetAt(DEFAULT_WORLD_ENVIRONMENT_SPAN * 5 + 2414) - 0) < 1e-9);
assert.ok(Math.abs(plan.getElevationOffsetAt(boundary) - 15) < 1e-9);
for (const item of listGeographicTransitionProfiles()) {
  assert.ok(item.lengthMeters < DEFAULT_WORLD_ENVIRONMENT_SPAN);
  assert.equal(item.regions[0].start, 0);
  assert.equal(item.regions[item.regions.length - 1].end, 1);
  for (let i = 1; i < item.regions.length; i++) assert.ok(item.regions[i].start <= item.regions[i - 1].end);
}
for (let step = 0; step <= 100; step++) {
  const weights = plan.getRegionWeightsAt(start + (end - start) * step / 100);
  const total = weights.reduce((sum, entry) => sum + entry.weight, 0);
  assert.ok(weights.length > 0);
  assert.ok(weights.every(entry => entry.weight >= 0 && entry.weight <= 1));
  assert.ok(Math.abs(total - 1) < 1e-9, 'region weights normalize at sample ' + step);
}
assert.equal(plan.getDeterministicSeed('landmarks', 7), samePlan.getDeterministicSeed('landmarks', 7));
assert.notEqual(plan.getDeterministicSeed('landmarks', 7), plan.getDeterministicSeed('scenery', 7));
assert.notEqual(plan.getDeterministicSeed('landmarks', 7), plan.getDeterministicSeed('landmarks', 8));
assert.throws(() => new WorldPlan({ environmentOrder: ['coast', 'snow'] }), /No geographic route/);
assert.throws(() => plan.getTransitionAt(Infinity), /finite/);
console.log('World plan checks passed.');
