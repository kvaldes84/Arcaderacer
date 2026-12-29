import assert from 'node:assert/strict';
import { RaceSim } from '../src/race/RaceSim.js';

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

sim.dispose?.();
console.log('Racer contact checks passed: NPC-only contact is ignored while player contact remains active.');
