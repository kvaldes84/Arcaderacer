import assert from 'node:assert/strict';
import { CONFIG } from '../src/config.js';
import { runNpcHeadlessScenario } from '../training/npc-headless/simulation.js';

const baselineLinePenalty = CONFIG.NPC.racingLinePenalty;
const overrides = { racingLinePenalty: baselineLinePenalty * 1.1, minTtc: CONFIG.NPC.minTtc * 0.9, passLookahead: CONFIG.NPC.passLookahead * 1.1 };
const first = runNpcHeadlessScenario({
  seed: 9090, seconds: 2, difficulty: 'NORMAL', environmentIndex: 3,
  scenarioFamily: 'traffic-lane-change', plannerOverrides: overrides
});
const replay = runNpcHeadlessScenario({
  seed: 9090, seconds: 2, difficulty: 'NORMAL', environmentIndex: 3,
  scenarioFamily: 'traffic-lane-change', plannerOverrides: overrides
});
assert.deepEqual(first.determinismSnapshot, replay.determinismSnapshot,
  'planner override runs must remain deterministic');
assert.equal(CONFIG.NPC.racingLinePenalty, baselineLinePenalty,
  'research overrides must not mutate the production NPC config');
assert.throws(() => runNpcHeadlessScenario({
  seed: 9090, seconds: 1, plannerOverrides: { panicBrake: 0.1 }
}), /invalid research planner override/);
console.log('NPC planner parameter sweep isolation checks passed.');
