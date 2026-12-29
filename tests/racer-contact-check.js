import assert from 'node:assert/strict';
import { RaceSim } from '../src/race/RaceSim.js';
import { NpcPlanner } from '../src/ai/NpcPlanner.js';
import { CONFIG } from '../src/config.js';

const sim = new RaceSim({
  seed: 0xC0111DE,
  roster: [
    { id: 'npc-a', name: 'AI A', isPlayer: false, skillSeed: 0.2, livery: 0x3f9eff, style: 0 },
    { id: 'npc-b', name: 'AI B', isPlayer: false, skillSeed: 0.4, livery: 0xff9f3f, style: 1 },
    { id: 'npc-c', name: 'AI C', isPlayer: false, skillSeed: 0.6, livery: 0x65d48a, style: 2 },
    { id: 'player', name: 'YOU', isPlayer: true, livery: 0xff315f, style: 0 }
  ]
});
const [npcA, npcB, npcC, player] = sim.racers;
for (const [index, racer] of sim.racers.entries()) {
  racer.distance = 100 + index * 100;
  racer.previousDistance = racer.distance;
  racer.lateral = 0;
  racer.previousLateral = 0;
  racer.physics.lateral = 0;
  racer.physics.cooldown = 0;
}
let contacts = 0;
sim.events.on('racerContact', () => contacts++);

npcB.distance = npcA.distance;
npcB.previousDistance = npcA.previousDistance;
npcB.lateral = npcA.lateral;
npcB.previousLateral = npcA.previousLateral;
const npcASpeed = npcA.physics.speed;
const npcBSpeed = npcB.physics.speed;
sim.resolveRacerContacts();
assert.equal(contacts, 0, 'overlapping NPC racers do not emit physical contact events');
assert.equal(npcA.physics.speed, npcASpeed, 'NPC A receives no collision speed penalty');
assert.equal(npcB.physics.speed, npcBSpeed, 'NPC B receives no collision speed penalty');
assert.equal(npcA.lockedInCollision, false, 'NPC A does not lose Locked In to NPC-only proximity');
assert.equal(npcB.lockedInCollision, false, 'NPC B does not lose Locked In to NPC-only proximity');

npcB.distance = npcA.distance + 100;
npcB.previousDistance = npcB.distance;
player.distance = npcA.distance;
player.previousDistance = npcA.previousDistance;
player.lateral = npcA.lateral;
player.previousLateral = npcA.previousLateral;
sim.resolveRacerContacts();
assert.equal(contacts, 1, 'player-to-opponent contact remains active');
assert.equal(player.lockedInCollision, true, 'player contact still marks the player collision state');

const roadHalf = CONFIG.ROAD.HALF_WIDTH - 1.35;
const planner = new NpcPlanner({
  roadXAt: () => 0,
  config: { ...CONFIG.NPC, candidateCount: 3, lookaheadSteps: 2, lookaheadSeconds: 0.5 },
  risk: 0.4
});
const makePlannerRacer = (id, lateral) => ({
  id, alive: true, isPlayer: false, isTrafficVehicle: false,
  distance: 500, lateral,
  aiProfile: { reactionDelay: 0 },
  physics: { speed: 50, steer: 0, lateralVelocity: 0, spin: 0 }
});
const planningNpc = makePlannerRacer('planner-npc', 0);
const blockers = [
  makePlannerRacer('block-left', -roadHalf),
  makePlannerRacer('block-center', 0),
  makePlannerRacer('block-right', roadHalf)
];
const blockedPlan = planner.plan({
  racer: planningNpc,
  driver: { targetOffset: 0, passTargetId: null, passOffset: null },
  traffic: [],
  racers: [planningNpc, ...blockers],
  curvature: 0
});
assert.equal(blockedPlan.targetOffset, 0,
  'an NPC holds its current lane when every candidate lane is physically occupied');
assert.equal(blockedPlan.brake, true,
  'an NPC brakes rather than entering an occupied lane when no safe maneuver exists');

// A route's world-X displacement is longitudinal geometry, not lane offset.
// The same traffic encounter must produce the same plan on straight and sharply
// turning routes when the simulation's station/lateral state is unchanged.
const curvedEncounterRacer = makePlannerRacer('curved-encounter-npc', 0);
curvedEncounterRacer.distance = 500;
curvedEncounterRacer.physics.speed = 50;
curvedEncounterRacer.aiProfile = { reactionDelay: 0 };
const curvedEncounter = {
  racer: curvedEncounterRacer,
  driver: { targetOffset: 0, passTargetId: null, passOffset: null },
  traffic: [{
    id: 'same-lane-obstacle',
    z: 510,
    speed: 20,
    lane: 0,
    halfLength: 5,
    halfWidth: 2
  }],
  racers: [curvedEncounterRacer],
  curvature: 0
};
const flatRoutePlan = new NpcPlanner({
  roadXAt: () => 0,
  config: { ...CONFIG.NPC, candidateCount: 3, lookaheadSteps: 2, lookaheadSeconds: 0.5 },
  risk: 0.4
}).plan(curvedEncounter);
const turningRoutePlan = new NpcPlanner({
  roadXAt: station => station * 0.5,
  config: { ...CONFIG.NPC, candidateCount: 3, lookaheadSteps: 2, lookaheadSeconds: 0.5 },
  risk: 0.4
}).plan(curvedEncounter);
assert.deepEqual(
  {
    targetOffset: turningRoutePlan.targetOffset,
    brake: turningRoutePlan.brake,
    passTargetId: turningRoutePlan.passTargetId,
    minTtc: turningRoutePlan.minTtc
  },
  {
    targetOffset: flatRoutePlan.targetOffset,
    brake: flatRoutePlan.brake,
    passTargetId: flatRoutePlan.passTargetId,
    minTtc: flatRoutePlan.minTtc
  },
  'NPC lane safety decisions remain invariant to world-X road displacement'
);

sim.dispose?.();
console.log('Racer contact checks passed: NPC-only contacts are ignored, unsafe lane changes are rejected, and player contact remains active.');
