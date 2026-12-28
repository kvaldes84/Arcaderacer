import assert from 'node:assert/strict';
import { GeographicField } from '../src/world/GeographicField.js';

const field = new GeographicField({ shorelineX: -20, seed: 42, curveAmplitude: 0 });
const coast = field.sample(-5, 100);
const inland = field.sample(210, 100);
assert.ok(coast.coastWeight > coast.desertWeight);
assert.ok(inland.desertWeight > inland.coastWeight);
for (const x of [-100, -20, 0, 40, 100, 180, 300]) {
  const sample = field.sample(x, 250);
  const total = sample.coastWeight + sample.inlandHillWeight +
    sample.dryFoothillWeight + sample.desertWeight;
  assert.ok(Math.abs(total - 1) < 1e-9);
  assert.ok(sample.inlandDistance === x - sample.shorelineX);
}
const same = new GeographicField({ shorelineX: -20, seed: 42, curveAmplitude: 0 });
assert.equal(field.getDesertWeight(210, 100), same.getDesertWeight(210, 100));
assert.throws(() => field.sample(NaN, 0), /finite world coordinates/);
console.log('Geographic field checks passed.');
