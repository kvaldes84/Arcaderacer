import assert from 'node:assert/strict';
import { FITNESS_PROFILES, scoreMetrics, pairedSeedBootstrap } from '../training/npc-headless/controller-comparison-metrics.js';

const metrics = {
  distanceKm: 1, trafficCollisions: 0, barrierImpacts: 0, trafficVehicleContacts: 0,
  offroadSampleRate: 0, brakeSampleRate: 0, stoppedSampleRate: 0, nearEdgeSampleRate: 0, spinSampleRate: 0
};
assert.equal(scoreMetrics(metrics, 1, FITNESS_PROFILES.base), 120);
assert.ok(FITNESS_PROFILES.safetyHeavy.collisions > FITNESS_PROFILES.base.collisions);
assert.ok(FITNESS_PROFILES.progressWeighted.distance > FITNESS_PROFILES.base.distance);
const candidate = [
  { seed: 1, environmentIndex: 0, scenarioFamily: 'baseline', fitness: 12, metrics: { trafficCollisions: 1 } },
  { seed: 1, environmentIndex: 1, scenarioFamily: 'baseline', fitness: 14, metrics: { trafficCollisions: 2 } },
  { seed: 2, environmentIndex: 0, scenarioFamily: 'baseline', fitness: 16, metrics: { trafficCollisions: 1 } },
  { seed: 2, environmentIndex: 1, scenarioFamily: 'baseline', fitness: 18, metrics: { trafficCollisions: 2 } }
];
const baseline = candidate.map(run => ({ ...run, fitness: run.fitness - 2, metrics: { trafficCollisions: run.metrics.trafficCollisions - 1 } }));
const fitness = pairedSeedBootstrap(candidate, baseline, 'fitness', 5, 1000);
const collisions = pairedSeedBootstrap(candidate, baseline, 'trafficCollisions', 5, 1000);
assert.equal(fitness.mean, 2);
assert.equal(fitness.seedClusters, 2, 'bootstrap must resample independent seed clusters, not individual environment cases');
assert.equal(collisions.mean, 1);
assert.throws(() => pairedSeedBootstrap(candidate, baseline.slice(1), 'fitness'), /paired comparison case is missing/);
console.log('NPC common-controller comparison and fitness sensitivity checks passed.');
