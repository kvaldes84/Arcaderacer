import assert from 'node:assert/strict';
import { CONFIG } from '../src/config.js';
import {
  NPC_EGO_FEATURES,
  NPC_MAX_OBSTACLES,
  NPC_OBSERVATION_SCHEMA_VERSION,
  NPC_OBSTACLE_FEATURES,
  createNpcExpertAction,
  createNpcObservation
} from '../training/npc-headless/observation.js';

const makeRacer = (id, distance, lateral, { player = false, alive = true, speed = 48 } = {}) => ({
  id, isPlayer: player, alive, distance, lateral, halfWidth: 1.075, halfLength: 2.1,
  aiProfile: player ? null : { personality: 'defensive', reactionDelay: 0.2 },
  physics: { speed, steer: 0.1, lateralVelocity: 0.4, spin: 0 }
});
const ego = makeRacer('npc-1', 100, 0);
const driver = { targetOffset: 0.5, passTargetId: 'traffic-near', passOffset: 3.5 };
const traffic = [
  { id: 'traffic-far', isTrafficVehicle: true, active: true, z: 160, lane: 6, lateral: 6, speed: 25, halfWidth: 1.2, halfLength: 3, physics: { speed: 25, lateralVelocity: 0, steer: 0 }, driver: null },
  { id: 'traffic-near', isTrafficVehicle: true, active: true, z: 112, lane: 1.5, lateral: 1.5, speed: 24, halfWidth: 1.2, halfLength: 3, physics: { speed: 24, lateralVelocity: -0.5, steer: -0.2 }, driver: { targetOffset: 0.5, passTargetId: null } },
  { id: 'traffic-inactive', isTrafficVehicle: true, active: false, z: 101, lane: 0, lateral: 0, speed: 20, physics: { speed: 20 } }
];
const racers = [
  ego,
  makeRacer('player', 130, -2, { player: true }),
  makeRacer('npc-dead', 101, 0, { alive: false })
];
const state = { racer: ego, driver, traffic, racers, curvature: 4 };
const before = structuredClone(state);
const observation = createNpcObservation(state);

assert.equal(observation.schemaVersion, NPC_OBSERVATION_SCHEMA_VERSION);
assert.equal(observation.egoFeatures.length, NPC_EGO_FEATURES.length);
assert.equal(observation.obstacleFeatures.length, NPC_MAX_OBSTACLES);
assert.ok(observation.obstacleFeatures.every(row => row.length === NPC_OBSTACLE_FEATURES.length));
assert.ok(observation.egoFeatures.every(Number.isFinite));
assert.ok(observation.obstacleFeatures.flat().every(Number.isFinite));
assert.deepEqual(state, before, 'observation extraction must not mutate simulation snapshots');
assert.equal(observation.obstacleFeatures.filter(row => row[0] === 1).length, 3);
assert.equal(observation.obstacleFeatures[0][1], 1, 'nearest obstacle should be the closest traffic vehicle');
assert.equal(observation.obstacleFeatures[1][2], 1, 'second obstacle should be the player racer');
assert.equal(observation.obstacleFeatures[2][1], 1, 'third obstacle should be the farther traffic vehicle');
assert.equal(observation.egoFeatures[10], 1, 'active pass commitment must be represented');
assert.deepEqual(createNpcObservation(state), observation, 'observation extraction must be deterministic');
assert.ok(!JSON.stringify(observation).includes('npc-1') && !JSON.stringify(observation).includes('traffic-near'), 'entity identifiers must not leak into model inputs');
assert.throws(() => createNpcObservation({ racer: ego, driver, traffic: Array.from({ length: NPC_MAX_OBSTACLES + 1 }, (_, i) => ({ id: 'overflow-' + i, z: 110 + i, lateral: 0, speed: 20 })), racers: [] }), /exceeds configured capacity/);

const action = createNpcExpertAction({ maneuver: 'pass', targetOffset: 3.5 }, CONFIG.ROAD.HALF_WIDTH - ego.halfWidth - 0.25);
assert.deepEqual(action, { actionSchemaVersion: 2, maneuver: 'pass', preferredTargetOffsetFraction: 3.5 / (CONFIG.ROAD.HALF_WIDTH - ego.halfWidth - 0.25), targetWasClamped: false });
assert.throws(() => createNpcExpertAction({ maneuver: 'teleport', targetOffset: 0 }, 10), /valid planner result/);
assert.deepEqual(createNpcExpertAction({ maneuver: 'follow', targetOffset: 12 }, 10), { actionSchemaVersion: 2, maneuver: 'follow', preferredTargetOffsetFraction: 1, targetWasClamped: true });
assert.deepEqual(createNpcObservation({ racer: ego, driver, traffic: [], racers: [] }).obstacleFeatures.filter(row => row[0] === 1), [], 'empty-scene input must be supported');
console.log('NPC observation/action contract checks passed.');
