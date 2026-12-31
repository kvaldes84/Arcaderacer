import assert from 'node:assert/strict';
import { chooseComparableSafeCandidate, resolvePlannerResidualTarget } from '../training/npc-headless/neural-shadow.js';

assert.equal(resolvePlannerResidualTarget(1.25, 4, 0, 0.5), 1.25,
  'zero neural residual must preserve the exact planner target');
assert.equal(resolvePlannerResidualTarget(1.25, 4, 0.5, 0.5), 1.5,
  'neural residual must be scaled by the configured bounded offset delta');
assert.equal(resolvePlannerResidualTarget(1.25, 4, -2, 0.5), 0.75,
  'neural residual output must remain bounded by the configured offset delta');

const diagnostics = {
  selectedTargetOffset: 0,
  selectedCost: 10,
  selectedMinTtc: 3,
  safeCandidates: [
    { targetOffset: 0, cost: 10, minTtc: 3 },
    { targetOffset: 0.25, cost: 10.04, minTtc: 3 },
    { targetOffset: 0.4, cost: 10.02, minTtc: 2.9 },
    { targetOffset: 0.6, cost: 10.01, minTtc: 3 },
    { targetOffset: -0.25, cost: 10.08, minTtc: 3 }
  ]
};

const selected = chooseComparableSafeCandidate(diagnostics, 0.38, 0.05, 0, 0.5);
assert.equal(selected.targetOffset, 0.25,
  'selector should choose the closest candidate that remains within every strict tolerance');

assert.equal(chooseComparableSafeCandidate(diagnostics, 0.38, 0.01, 0, 0.5).targetOffset, 0,
  'selector should fall back to the baseline safe candidate when alternatives exceed cost tolerance');

assert.equal(chooseComparableSafeCandidate(diagnostics, 0.4, 0.05, 0, 0.2).targetOffset, 0,
  'selector should fall back to the baseline safe candidate when alternatives exceed offset tolerance');

assert.equal(chooseComparableSafeCandidate({
  ...diagnostics,
  safeCandidates: [{ targetOffset: 0.4, cost: 10.02, minTtc: 2.9 }]
}, 0.4, 0.05, 0, 0.5), null,
  'selector must reject a candidate that loses predicted minimum TTC');

assert.equal(chooseComparableSafeCandidate({
  ...diagnostics,
  safeCandidates: [{ targetOffset: 0.4, cost: 10.02, minTtc: 3 }]
}, 0.4, 0.05, 0, 0.5).targetOffset, 0.4,
  'selector may only return a member of the production planner safe-candidate list');

console.log('NPC neural safe-candidate filter checks passed.');
