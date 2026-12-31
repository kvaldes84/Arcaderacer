import assert from 'node:assert/strict';
import { runNpcScenarioFixtures } from '../training/npc-headless/scenarios.js';

const first = runNpcScenarioFixtures();
const second = runNpcScenarioFixtures();
assert.deepEqual(second, first, 'controlled NPC scenarios must be deterministic');
for (const fixture of first) {
  assert.equal(fixture.passed, true, fixture.id + ': ' + fixture.description + ' | result=' + JSON.stringify(fixture.result));
}
console.log('NPC controlled scenario fixtures passed: ' + first.map(item => item.id).join(', ') + '.');
