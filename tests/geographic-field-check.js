import assert from 'node:assert/strict';
import { GeographicField } from '../src/world/GeographicField.js';
import { WorldPlan } from '../src/world/WorldPlan.js';

const plan = new WorldPlan({ seed: 42 });
const regions = plan.getTransitionAt(plan.environmentSpan).profile.regions;
const field = new GeographicField({
  shorelineX: -20, seed: 42, curveAmplitude: 0,
  recedeStartDistance: 100, recedeEndDistance: 1100, coastRecedeMeters: 500,
  regions
});
const coast = field.sample(-5, 100);
const inland = field.sample(900, 100);
assert.ok(coast.coastWeight > coast.desertWeight);
assert.ok(inland.desertWeight > inland.coastWeight);
const transitionCoast = field.sample(-8, 100);
const transitionHills = field.sample(90, 600);
const transitionDesert = field.sample(180, 1100);
assert.ok(transitionCoast.coastWeight > transitionCoast.inlandHillWeight);
assert.ok(transitionHills.dryFoothillWeight > transitionHills.coastWeight);
assert.ok(transitionDesert.desertWeight > transitionDesert.dryFoothillWeight);
for (const x of [-100, -20, 0, 40, 100, 180, 300]) {
  const sample = field.sample(x, 250);
  const total = sample.coastWeight + sample.inlandHillWeight +
    sample.dryFoothillWeight + sample.desertWeight;
  assert.ok(Math.abs(total - 1) < 1e-9);
  assert.ok(sample.inlandDistance === x - sample.shorelineX);
}
const same = new GeographicField({
  shorelineX: -20, seed: 42, curveAmplitude: 0,
  recedeStartDistance: 100, recedeEndDistance: 1100, coastRecedeMeters: 500,
  regions
});
assert.equal(field.getDesertWeight(210, 100), same.getDesertWeight(210, 100));
assert.equal(field.getShorelineX(100), -20);
assert.ok(field.getShorelineX(1100) < field.getShorelineX(100) - 499);
assert.equal(field.sample(-20, 100).shorelineX, field.getShorelineX(100));
assert.throws(() => field.sample(NaN, 0), /finite world coordinates/);
console.log('Geographic field checks passed.');
