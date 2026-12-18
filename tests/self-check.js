import assert from 'node:assert/strict';
import { RaceSim } from '../src/race/RaceSim.js';
import { CupState } from '../src/scoring/CupState.js';
import { RULESET } from '../src/rules/ruleset.js';
import { assertTimeConfig } from '../src/config.js';
import { readFileSync } from 'node:fs';

function checkEliminationSchedule() {
  const sim = new RaceSim({ seed: 0x12345678 });
  for (let marker = 1; marker <= 5; marker++) {
    const alive = sim.aliveRacers();
    for (let index = 0; index < alive.length; index++) {
      const racer = alive[index];
      racer.distance = marker * sim.unitsPerMile + index * 0.01;
      sim.director.recordCrossing(racer, marker);
    }
    assert.equal(sim.aliveRacers().length, RULESET.aliveAfterMarker[marker - 1],
      'alive count after marker ' + marker);
    if (marker === 1) assert.equal(sim.director.eliminationOrder.length, 0,
      'marker 1 eliminates nobody');
  }
  assert.equal(sim.finished, true, 'heat must end at marker 5');
  assert.equal(sim.result.order.length, RULESET.racers);
  assert.equal(sim.result.order[0].place, 1);
  assert.equal(sim.result.order[0].cause, 'WIN');
  assert.deepEqual(sim.result.order.map(entry => entry.place), [1, 2, 3, 4, 5]);
}

function checkTimerExpiryRanking() {
  const sim = new RaceSim({ seed: 99 });
  sim.start();
  const expiring = sim.racers.find(racer => !racer.isPlayer);
  expiring.timeBank.seconds = 0.001;
  sim.step(1 / 60, {});
  assert.equal(expiring.alive, false, 'expired racer must be eliminated immediately');
  assert.equal(expiring.eliminationCause, 'TIME');
  assert.equal(expiring.place, RULESET.racers, 'first expiry takes lowest open rank');
}

function checkPointsAndTiebreak() {
  const cup = new CupState(1234);
  const ids = cup.racers.map(racer => racer.id);
  const heatOnePlaces = { player: 2, 'npc-1': 1, 'npc-2': 3, 'npc-3': 4, 'npc-4': 5 };
  const heatTwoPlaces = { player: 1, 'npc-1': 2, 'npc-2': 3, 'npc-3': 4, 'npc-4': 5 };
  const resultFor = (heat, places) => ({
    heat,
    order: ids.map(id => ({
      id, name: id === 'player' ? 'YOU' : id.toUpperCase(),
      place: places[id], cause: places[id] === 1 ? 'WIN' : 'MARKER'
    }))
  });
  cup.recordHeat(resultFor(1, heatOnePlaces));
  cup.recordHeat(resultFor(2, heatTwoPlaces));
  assert.equal(cup.totals.player, 9);
  assert.equal(cup.totals['npc-1'], 9);
  assert.equal(cup.firstPlaces.player, 1);
  assert.equal(cup.firstPlaces['npc-1'], 1);
  assert.equal(cup.getStandings()[0].id, 'player',
    'lastHeatPlace breaks tied points and first places');
}

function checkMinimumDeficit() {
  assert.ok(assertTimeConfig('EASY').MARKER_DEFICIT_D >= 5);
  assert.ok(assertTimeConfig('NORMAL').MARKER_DEFICIT_D >= 5);
  assert.ok(assertTimeConfig('HARD').MARKER_DEFICIT_D >= 5);
}

function checkSameSeedDeterminism() {
  function run(seed) {
    const sim = new RaceSim({ seed });
    sim.start();
    for (let step = 0; step < 420; step++) {
      const phase = step % 180;
      sim.step(1 / 60, {
        left: phase >= 35 && phase < 70,
        right: phase >= 110 && phase < 145,
        brake: phase >= 160 && phase < 168
      });
    }
    return JSON.stringify(sim.determinismSnapshot());
  }
  assert.equal(run(0xBADC0DE), run(0xBADC0DE),
    'same seed and controls must produce same state');
}

async function checkHeadlessFastForward() {
  const sim = new RaceSim({ seed: 0xFEEDBEEF });
  sim.start();
  for (const racer of sim.racers) {
    if (!racer.isPlayer) racer.timeBank.seconds = 0.001;
  }
  sim.step(1 / 60, {});
  const survivor = sim.aliveRacers()[0];
  assert.ok(survivor?.isPlayer, 'player survives the forced NPC timer expiries');
  assert.equal(sim.finished, false, 'one racer continues toward marker five');
  survivor.timeBank.seconds = 1000;
  const startedAt = performance.now();
  const result = await sim.fastForward({ maxMsPerSlice: 6 });
  const elapsedMs = performance.now() - startedAt;
  assert.equal(sim.finished, true, 'headless simulation must finish');
  assert.equal(result.winnerId, 'player', 'the sole survivor wins at marker five');
  assert.deepEqual(result.order.map(entry => entry.place), [1, 2, 3, 4, 5]);
  console.log('Headless solo fast-forward:', elapsedMs.toFixed(1), 'ms.');
}

async function checkFullFieldHeadlessHeat() {
  const sim = new RaceSim({ seed: 0xC0FFEE77 });
  const startedAt = performance.now();
  const result = await sim.fastForward({ maxMsPerSlice: 6 });
  const elapsedMs = performance.now() - startedAt;
  assert.equal(sim.finished, true, 'full field headless heat must terminate');
  assert.equal(result.order.length, RULESET.racers, 'full field heat must rank all racers');
  assert.deepEqual(result.order.map(entry => entry.place), [1, 2, 3, 4, 5]);
  console.log('Full-field headless heat:', elapsedMs.toFixed(1), 'ms.');
}

function checkHeadlessBoundary() {
  const pureFiles = [
    'src/race/RaceSim.js',
    'src/race/RaceDirector.js',
    'src/ai/NpcDriver.js',
    'src/ai/NpcPlanner.js',
    'src/ai/YoYoGovernor.js'
  ];
  for (const path of pureFiles) {
    const source = readFileSync(path, 'utf8');
    assert.doesNotMatch(source, /from\s+['"][^'"]*three/i, path + ' must not import Three.js');
    assert.doesNotMatch(source, /Math\.random\s*\(/, path + ' must not use Math.random');
  }
}

checkEliminationSchedule();
checkTimerExpiryRanking();
checkPointsAndTiebreak();
checkMinimumDeficit();
checkSameSeedDeterminism();
checkHeadlessBoundary();
await checkHeadlessFastForward();
await checkFullFieldHeadlessHeat();
console.log('Self-check passed: elimination, timer rank, points/tiebreak, D floor, determinism, headless boundary.');
