import { RaceSim } from '../src/race/RaceSim.js';
import { createRng } from '../src/rng/mulberry32.js';
import { CONFIG } from '../src/config.js';

const DT = CONFIG.GAME.FIXED_STEP;
const MAX_STEPS = 24000;
const WITHIN_GAP = 500;
const BONUS_WINDOW = CONFIG.LOCKED_IN.maxGap;
const PLAYER_CONTROL_CORRIDOR = 4.5;

function roster(includePlayer) {
  const entries = Array.from({ length: includePlayer ? 4 : 5 }, (_, index) => ({
    id: 'npc-' + (index + 1),
    name: 'AI-' + (index + 1),
    isPlayer: false,
    skillSeed: (index + 1) / 8,
    livery: 0x3f9eff,
    style: index % 3
  }));
  if (includePlayer) entries.push({ id: 'player', name: 'YOU', isPlayer: true, livery: 0xff315f, style: 0 });
  return entries;
}

function choosePlayerControls(sim, profile, step, rng) {
  const player = sim.getPlayer();
  if (profile === 'novice') {
    // Beginner inputs: mild lane drift, delayed corrections, and occasional cautious braking.
    const phase = step % 900;
    let steer = Math.sin(step / 170) * 0.12;
    if (phase >= 300 && phase < 315) steer += 0.24;
    if (phase >= 650 && phase < 665) steer -= 0.22;
    return {
      steer: Math.max(-0.55, Math.min(0.55, steer)),
      brake: phase >= 430 && phase < 440 ? 0.18 : 0
    };
  }

  const expert = profile === 'expert';
  const horizon = expert ? 180 : 90;
  const laneChoices = expert ? [-5, -2.5, 0, 2.5, 5] : [-5, 0, 5];
  let bestLane = laneChoices[1];
  let bestScore = Infinity;
  for (const lane of laneChoices) {
    let score = Math.abs(lane - player.lateral) * (expert ? 0.1 : 0.18);
    for (const traffic of sim.traffic) {
      const gap = traffic.z - player.distance;
      if (gap < -8 || gap > horizon) continue;
      const side = Math.abs(traffic.lane - lane);
      if (side < (expert ? 5.2 : 4.4)) {
        score += (expert ? 180 : 22) / Math.max(6, gap + 12);
        if (expert && side < 2.8 && gap < 45) score += 350;
      }
    }
    for (const rival of sim.racers) {
      if (!rival.alive || rival.isPlayer) continue;
      const gap = rival.distance - player.distance;
      const side = Math.abs(rival.lateral - lane);
      if (gap > -40 && gap < horizon && side < (expert ? 5.2 : 3.8)) {
        score += (expert ? 220 : 15) / Math.max(8, gap + 30);
        if (expert && side < 2.8 && Math.abs(gap) < 12) score += 350;
        if (expert && gap > 10 && gap <= CONFIG.LOCKED_IN.maxGap &&
            side <= PLAYER_CONTROL_CORRIDOR) score -= 2;
        if (Math.abs(gap) < 12) score += expert ? 110 : 12;
      }
    }
    score += (expert ? 0.002 : 0.004) * Math.abs(lane);
    if (score < bestScore) { bestScore = score; bestLane = lane; }
  }
  const steer = Math.max(-1, Math.min(1, (bestLane - player.lateral) * (expert ? 0.22 : 0.16)));
  let nearestThreat = Infinity;
  for (const traffic of sim.traffic) {
    const gap = traffic.z - player.distance;
    if (gap >= 0 && gap < 18 && Math.abs(traffic.lane - player.lateral) < 4.2) {
      nearestThreat = Math.min(nearestThreat, gap);
    }
  }
  for (const rival of sim.racers) {
    if (!rival.alive || rival.isPlayer) continue;
    const gap = rival.distance - player.distance;
    if (gap >= 0 && gap < 18 && Math.abs(rival.lateral - player.lateral) < 4.2) {
      nearestThreat = Math.min(nearestThreat, gap);
    }
  }
  if (expert) {
    // Clean expert: hold a stable line and brake early for a blocked lane.
    // Rivals may pass, which exercises Locked In without relying on risky weaving.
    return { steer: 0, brake: nearestThreat < 18 ? 0.65 : nearestThreat < 26 ? 0.3 : 0 };
  }
  return { steer, brake: nearestThreat < 8 ? 0.25 : 0 };
}

function runRace(seed, enabled, profile = null, fullSpeedNpcBaseline = false) {
  let delayedRival = null;
  let gridLeader = null;
  const difficulty = profile === 'novice' ? 'EASY' : profile === 'expert' ? 'HARD' : 'NORMAL';
  const sim = new RaceSim({
    seed,
    roster: roster(!!profile),
    difficulty,
    lockedInEnabled: enabled,
    fullSpeedNpcBaseline
  });
  const npcs = sim.racers.filter(racer => !racer.isPlayer).sort((a, b) => b.distance - a.distance);
  // The novice recovery scenario starts second: one opponent ahead and three behind.
  // This tests recovery after a pass without changing the game's normal player-last grid.
  if (profile === 'novice') {
    // Isolate the scripted recovery case from traffic/pickup contacts without
    // breaking RaceSim's invariant that its traffic pool contains a pickup obstacle.
    sim.spawnPickup = () => {};
    // Isolate exactly one scripted impact; vehicle-contact behavior is covered by separate race tests.
    sim.resolveRacerContacts = () => {};
    for (const traffic of sim.traffic) {
      traffic.z = 1e6;
      traffic.prevZ = traffic.z;
      traffic.lane = 1e4;
    }
    const player = sim.getPlayer();
    gridLeader = npcs[0];
    const grid = [npcs[2], npcs[1], gridLeader, player, npcs[3]];
    const positions = [200, 100, 0, -3, -12];
    for (let i = 0; i < grid.length; i++) {
      grid[i].distance = positions[i];
      grid[i].previousDistance = positions[i];
    }
    // Use the same starting speeds and delayed rival in every novice
    // configuration so the collision comparison is paired and fair.
    player.physics.speed = 40;
    player.physics.lateral = 0;
    player.physics.lateralVelocity = 0;
    player.physics.steer = 0;
    player.physics.spin = 0;
    player.physics.barrierCooldown = 100;
    player.lateral = 0;
    for (let i = 0; i < npcs.length; i++) {
      const laneOffset = player.lateral + (i % 2 === 0 ? 2.5 : 5.5);
      npcs[i].physics.lateral = laneOffset;
      npcs[i].physics.lateralVelocity = 0;
      npcs[i].physics.steer = 0;
      npcs[i].physics.spin = 0;
      npcs[i].physics.barrierCooldown = 100;
      npcs[i].lateral = laneOffset;
      npcs[i].driver.targetOffset = laneOffset;
      npcs[i].driver.planTimer = 100;
    }
    npcs[0].physics.speed = CONFIG.CAR.MAX_SPEED;
    npcs[1].physics.speed = CONFIG.CAR.MAX_SPEED;
    delayedRival = npcs[3];
    delayedRival.physics.speed = CONFIG.CAR.MAX_SPEED;
    sim.governorTargets.set(delayedRival.id, CONFIG.CAR.MAX_SPEED);
  }
  const starting = sim.racers.slice().sort((a, b) => b.distance - a.distance);
  const startPosition = new Map(starting.map((racer, index) => [racer.id, index + 1]));
  const rng = createRng((seed ^ 0x5A17E) >>> 0);
  let steps = 0;
  let gapSum = 0;
  let maxGap = 0;
  let adjacentGapSum = 0;
  let adjacentGapSamples = 0;
  let maxAdjacentGap = 0;
  let leadSteps = 0;
  let withinSteps = 0;
  let within300Steps = 0;
  let withinBonusWindowSteps = 0;
  let playerGapSum = 0;
  let playerMaxGap = 0;
  let playerMeasurementSteps = 0;
  let collisionInjected = false;
  let collisionRecovered = false;
  let activationCountAtCollision = null;
  let recoveryPassObserved = false;
  let recoveryCooldownEntered = false;
  let recoveryCooldownStartClock = null;
  let recoveryCooldownCompleted = false;

  sim.start();
  while (!sim.finished && steps < MAX_STEPS) {
    if (profile === 'novice' && !collisionInjected && gridLeader?.alive) {
      // Hold the field leader ahead while the trailing rival passes the player and
      // the resulting three-second Pending timer completes.
      gridLeader.physics.speed = CONFIG.CAR.MAX_SPEED;
      sim.governorTargets.set(gridLeader.id, CONFIG.CAR.MAX_SPEED);
    }
    if (profile === 'novice' && delayedRival?.alive) {
      delayedRival.physics.speed = CONFIG.CAR.MAX_SPEED;
      sim.governorTargets.set(delayedRival.id, CONFIG.CAR.MAX_SPEED);
    }
    const controls = profile ? choosePlayerControls(sim, profile, steps, rng) : {};
    if (profile === 'novice' && !collisionInjected) {
      // Keep the player behind the held grid leader until Pending expires, so
      // the scripted impact occurs after a real Locked In activation.
      controls.steer = 0;
      controls.brake = 0;
      controls.throttle = sim.clock < CONFIG.LOCKED_IN.pendingSeconds ? 0 : 1;
    }
    if (profile === 'novice' && collisionInjected) {
      // Isolate the one-impact recovery trial from later novice steering mistakes.
      controls.steer = 0;
      controls.brake = 0;
      controls.throttle = 1;
    }
    sim.step(DT, controls);
    if (profile === 'novice' && !collisionInjected) {
      const player = sim.getPlayer();
      const hasPasserAhead = sim.racers.some(racer => racer.alive && racer !== player && racer.distance > player.distance);
      const playerReadyForImpact = !enabled ||
        (player.lockedIn?.mode === 'Active' && (player.lockedInActivationCount || 0) > 0);
      if (sim.clock >= 3 && hasPasserAhead && playerReadyForImpact) {
        // One controlled impact after Locked In has genuinely activated; clear prior
        // contact cooldown so the scripted impact applies the intended speed loss.
        activationCountAtCollision = player.lockedInActivationCount || 0;
        player.physics.cooldown = 0;
        player.physics.speed = CONFIG.CAR.MAX_SPEED;
        player.lockedInCollision = true;
        player.physics.collide();
        if (!delayedRival?.alive) {
          delayedRival = sim.racers.find(racer => racer.alive && racer !== player) || null;
        }
        if (delayedRival) {
          // Keep the recovery test to one impact and one physical pass. The rival
          // passes in an adjacent lane while the player is still speed-limited.
          player.physics.lateral = 0;
          player.physics.lateralVelocity = 0;
          player.physics.steer = 0;
          player.physics.spin = 0;
          player.lateral = 0;
          player.physics.barrierCooldown = 100;
          delayedRival.distance = player.distance - 1.2;
          delayedRival.previousDistance = delayedRival.distance;
          delayedRival.physics.cooldown = 0;
          delayedRival.lockedInCollision = false;
          delayedRival.physics.speed = CONFIG.CAR.MAX_SPEED;
          delayedRival.physics.lateral = 5.5;
          delayedRival.physics.lateralVelocity = 0;
          delayedRival.physics.spin = 0;
          delayedRival.lateral = 5.5;
          delayedRival.previousLateral = 5.5;
          delayedRival.physics.barrierCooldown = 100;
          delayedRival.driver.targetOffset = 5.5;
          delayedRival.driver.planTimer = 100;
          delayedRival.driver.brake = false;
          sim.governorTargets.set(delayedRival.id, CONFIG.CAR.MAX_SPEED);
          // Keep the remaining field at plausible, recoverable gaps instead of
          // teleporting every rival 100+ metres ahead of the player.
          let aheadOffset = 20;
          let directAheadAssigned = false;
          for (const rival of sim.racers) {
            if (!rival.alive || rival === player || rival === delayedRival) continue;
            rival.distance = player.distance + aheadOffset;
            rival.previousDistance = rival.distance;
            rival.physics.barrierCooldown = 100;
            if (!directAheadAssigned) {
              // Keep one target inside the direct-ahead gap corridor but just
              // outside the physical-contact envelope, so recovery can be measured
              // without creating a second scripted collision.
              const targetLateral = player.lateral + 2.5;
              rival.lateral = targetLateral;
              rival.previousLateral = targetLateral;
              rival.physics.lateral = targetLateral;
              rival.physics.lateralVelocity = 0;
              rival.driver.targetOffset = targetLateral;
              rival.driver.planTimer = 100;
              directAheadAssigned = true;
            }
            aheadOffset += 25;
          }
        }
        collisionInjected = true;
        // The test is specifically for recovery from one impact; suppress later
        // incidental vehicle contacts so they cannot mask the six-second re-entry.
        sim.resolveRacerContacts = () => {};
      }
    }
    if (collisionInjected && enabled) {
      const recoveryState = sim.getPlayer().lockedIn;
      if (recoveryState?.mode === 'Cooldown') {
        recoveryCooldownEntered = true;
        if (recoveryCooldownStartClock === null) {
          recoveryCooldownStartClock = recoveryState.cooldownStartedAt ?? sim.clock;
        }
        if (recoveryState.qualifiedAfterCooldown) recoveryPassObserved = true;
      } else if (recoveryCooldownEntered && recoveryCooldownStartClock !== null &&
          sim.clock - recoveryCooldownStartClock >= CONFIG.LOCKED_IN.collisionCooldownSeconds - DT) {
        recoveryCooldownCompleted = true;
      }
    }
    if (collisionInjected && recoveryPassObserved && recoveryCooldownCompleted &&
        (sim.getPlayer().lockedInActivationCount || 0) > activationCountAtCollision) collisionRecovered = true;
    let leader = -Infinity;
    let last = Infinity;
    for (const racer of sim.racers) {
      if (!racer.alive) continue;
      leader = Math.max(leader, racer.distance);
      last = Math.min(last, racer.distance);
    }
    const fieldGap = Number.isFinite(leader - last) ? leader - last : 0;
    gapSum += fieldGap;
    maxGap = Math.max(maxGap, fieldGap);
    for (const racer of sim.racers) {
      if (!racer.alive) continue;
      let nearestAheadGap = Infinity;
      for (const other of sim.racers) {
        if (other.alive && other.distance > racer.distance &&
            Math.abs((other.lateral ?? 0) - (racer.lateral ?? 0)) <= PLAYER_CONTROL_CORRIDOR) {
          nearestAheadGap = Math.min(nearestAheadGap,
            Math.max(0, other.distance - racer.distance - CONFIG.LOCKED_IN.bumperClearance));
        }
      }
      if (Number.isFinite(nearestAheadGap)) {
        adjacentGapSum += nearestAheadGap;
        adjacentGapSamples++;
        maxAdjacentGap = Math.max(maxAdjacentGap, nearestAheadGap);
      }
    }
    if (profile) {
      const player = sim.getPlayer();
      // Measure contention only while the player is still racing; do not count
      // the headless remainder after player elimination as a growing race gap.
      if (player.alive) {
        const playerGap = Math.max(0, leader - player.distance);
        playerGapSum += playerGap;
        playerMaxGap = Math.max(playerMaxGap, playerGap);
        if (playerGap <= 0.001) leadSteps++;
        if (playerGap <= WITHIN_GAP) withinSteps++;
        if (playerGap <= 300) within300Steps++;
        if (playerGap <= BONUS_WINDOW) withinBonusWindowSteps++;
        playerMeasurementSteps++;
      }
    }
    steps++;
  }
  if (!sim.finished) sim.director.finish();
  const winner = sim.result.order[0];
  return {
    seed, enabled, profile, steps,
    order: sim.result.order,
    winnerId: winner.id,
    winnerStartPosition: startPosition.get(winner.id),
    avgFieldGap: gapSum / Math.max(1, steps),
    maxFieldGap: maxGap,
    averageAdjacentGap: adjacentGapSum / Math.max(1, adjacentGapSamples),
    maximumAdjacentGap: maxAdjacentGap,
    playerPlace: profile ? sim.result.order.find(entry => entry.id === 'player').place : null,
    playerAvgGap: profile ? playerGapSum / Math.max(1, playerMeasurementSteps) : null,
    playerMaxGap: profile ? playerMaxGap : null,
    leadShare: profile ? leadSteps / Math.max(1, playerMeasurementSteps) : null,
    withinGapShare: profile ? withinSteps / Math.max(1, playerMeasurementSteps) : null,
    within300GapShare: profile ? within300Steps / Math.max(1, playerMeasurementSteps) : null,
    withinMaxGapOfLeaderShare: profile ? withinBonusWindowSteps / Math.max(1, playerMeasurementSteps) : null,
    collisionInjected: profile === 'novice' && enabled ? collisionInjected : null,
    collisionRecovered: profile === 'novice' && enabled ? collisionRecovered : null,
    recoveryPassObserved: profile === 'novice' && enabled ? recoveryPassObserved : null,
    recoveryCooldownCompleted: profile === 'novice' && enabled ? recoveryCooldownCompleted : null,
    lockedIn: sim.result.lockedIn
  };
}

function summarizeLockedIn(results) {
  const output = {};
  for (const group of ['player', 'npc']) {
    let activations = 0;
    let durationTotal = 0;
    let collisionExits = 0;
    let bonusSeconds = 0;
    let finishPositionTotal = 0;
    let finishCount = 0;
    for (const race of results) {
      const metrics = race.lockedIn?.[group];
      if (!metrics) continue;
      activations += metrics.activationCount;
      durationTotal += metrics.averageDuration * metrics.activationCount;
      collisionExits += metrics.collisionExitRate * metrics.activationCount;
      bonusSeconds += metrics.averageBonusPP * metrics.averageDuration * metrics.activationCount;
      if (metrics.averageFinishPosition !== null) {
        finishPositionTotal += metrics.averageFinishPosition;
        finishCount++;
      }
    }
    output[group] = {
      activationCount: activations,
      averageDuration: activations ? durationTotal / activations : 0,
      collisionExitRate: activations ? collisionExits / activations : 0,
      averageBonusPP: durationTotal ? bonusSeconds / durationTotal : 0,
      averageFinishPosition: finishCount ? finishPositionTotal / finishCount : null
    };
  }
  return output;
}

function summarizeAi(results) {
  const winsByStart = [1, 2, 3, 4, 5].map(position => ({
    position,
    wins: results.filter(race => race.winnerStartPosition === position).length,
    winRate: results.filter(race => race.winnerStartPosition === position).length / results.length
  }));
  return {
    races: results.length,
    winsByStart,
    averageGap: results.reduce((sum, race) => sum + race.avgFieldGap, 0) / results.length,
    maximumGap: Math.max(...results.map(race => race.maxFieldGap)),
    averageAdjacentGap: results.reduce((sum, race) => sum + race.averageAdjacentGap, 0) / results.length,
    maximumAdjacentGap: Math.max(...results.map(race => race.maximumAdjacentGap)),
    winnerSpread: Math.max(...winsByStart.map(item => item.wins)) -
      Math.min(...winsByStart.map(item => item.wins)),
    lockedInTelemetry: summarizeLockedIn(results)
  };
}

function summarizePlayer(results) {
  const npcFinishers = results.flatMap(race => race.order.filter(entry => !entry.isPlayer));
  const mean = values => values.length ? values.reduce((sum, value) => sum + value, 0) / values.length : 0;
  return {
    races: results.length,
    winRate: results.filter(race => race.playerPlace === 1).length / results.length,
    averageFinish: mean(results.map(race => race.playerPlace)),
    averageNpcFinish: mean(npcFinishers.map(entry => entry.place)),
    npcWinRate: results.filter(race => race.order[0] && !race.order[0].isPlayer).length / results.length,
    averageGap: mean(results.map(race => race.playerAvgGap)),
    maximumGap: Math.max(...results.map(race => race.playerMaxGap)),
    leadShare: mean(results.map(race => race.leadShare)),
    within500mShare: mean(results.map(race => race.withinGapShare)),
    within300mShare: mean(results.map(race => race.within300GapShare)),
    withinMaxGapOfLeaderShare: mean(results.map(race => race.withinMaxGapOfLeaderShare)),
    lockedInTelemetry: summarizeLockedIn(results),
    scriptedCollisionRate: results.some(race => race.collisionInjected !== null)
      ? results.filter(race => race.collisionInjected).length / results.length : null,
    collisionRecoveryRate: results.some(race => race.collisionRecovered !== null)
      ? results.filter(race => race.collisionRecovered).length / results.length : null,
    recoveryPassObservedRate: results.some(race => race.recoveryPassObserved !== null)
      ? results.filter(race => race.recoveryPassObserved).length / results.length : null,
    recoveryCooldownCompletedRate: results.some(race => race.recoveryCooldownCompleted !== null)
      ? results.filter(race => race.recoveryCooldownCompleted).length / results.length : null
  };
}

const aiLegacy97 = [];
const aiFullSpeed = [];
const aiLockedIn = [];
for (let seed = 0xA110; seed < 0xA110 + 100; seed++) {
  aiLegacy97.push(runRace(seed, false, null, false));
  aiFullSpeed.push(runRace(seed, false, null, true));
  aiLockedIn.push(runRace(seed, true, null, false));
}

const profiles = {};
for (const profile of ['novice', 'average', 'expert']) {
  const legacy = [];
  const fullSpeed = [];
  const enabled = [];
  for (let i = 0; i < 20; i++) {
    const seed = 0xC000 + i * 17;
    legacy.push(runRace(seed, false, profile, false));
    fullSpeed.push(runRace(seed, false, profile, true));
    enabled.push(runRace(seed, true, profile, false));
  }
  const before = summarizePlayer(legacy);
  const baseline100 = summarizePlayer(fullSpeed);
  const after = summarizePlayer(enabled);
  profiles[profile] = {
    legacy97: before,
    fullSpeed100: baseline100,
    lockedIn: after,
    baselineSpeedImpact: baseline100.winRate - before.winRate,
    lockedInImpact: after.winRate - baseline100.winRate,
    finishPositionImprovement: baseline100.averageFinish - after.averageFinish,
    npcFinishPositionShift: after.averageNpcFinish - baseline100.averageNpcFinish,
    winRateChange: after.winRate - baseline100.winRate
  };
}

for (const profile of Object.values(profiles)) {
  const telemetry = profile.lockedIn.lockedInTelemetry.player;
  telemetry.collisionExitCount = Math.round(telemetry.activationCount * telemetry.collisionExitRate);
  telemetry.collisionExitRatePerRace = profile.lockedIn.races
    ? telemetry.collisionExitCount / profile.lockedIn.races
    : 0;
}
const report = {
  methodology: {
    aiOnlyRacesPerConfiguration: 100,
    aiConfigurations: ['legacy 97% pacing', '100% NPC baseline without Locked In', '100% NPC baseline with Locked In'],
    pairedSeeds: true,
    playerProfileRacesPerConfiguration: 20,
    profiles: ['novice', 'average', 'expert'],
    profileDifficulties: { novice: 'EASY', average: 'NORMAL', expert: 'HARD' },
    noviceRecoveryScenario: 'traffic-free second-to-last recovery trial with an initial trailing-rival pass, one scripted active-session collision, and one adjacent-lane post-cooldown re-pass',
    fixedStepSeconds: DT,
    contentionGapMeters: WITHIN_GAP,
    bonusWindowMeters: BONUS_WINDOW,
    maxStepsPerRace: MAX_STEPS
  },
  aiOnly: {
    legacy97Percent: summarizeAi(aiLegacy97),
    fullSpeed100Percent: summarizeAi(aiFullSpeed),
    lockedIn: summarizeAi(aiLockedIn)
  },
  playerProfiles: profiles
};
console.log('LOCKED_IN_SIMULATION_REPORT ' + JSON.stringify(report));
const expertWinRate = profiles.expert.lockedIn.winRate;
const averageContention = profiles.average.lockedIn.withinMaxGapOfLeaderShare;
const noviceRecoveryRate = profiles.novice.lockedIn.collisionRecoveryRate;
const aiLockedInSummary = report.aiOnly.lockedIn;
const lastGridWinRate = aiLockedInSummary.winsByStart.find(item => item.position === 5)?.winRate ?? 0;
const expertCollisionExitRatePerRace =
  profiles.expert.lockedIn.lockedInTelemetry.player.collisionExitRatePerRace;
if (expertCollisionExitRatePerRace > 0.2) {
  throw new Error('Locked In tuning failed: clean expert collision exits must affect no more than 20% of races.');
}
if (expertWinRate < 0.5) {
  throw new Error('Locked In tuning failed: clean expert must win a majority of races.');
}
if (averageContention < 0.9) {
  throw new Error('Locked In tuning failed: average player must stay within 500m of the lead for at least 90% of active race time.');
}
if (profiles.novice.lockedIn.averageGap > profiles.novice.fullSpeed100.averageGap * 1.1) {
  throw new Error('Locked In tuning failed: novice must recover to within 10% of the 100% baseline average gap after one scripted collision.');
}
if (profiles.novice.lockedIn.scriptedCollisionRate < 0.9 ||
    (profiles.novice.lockedIn.lockedInTelemetry.player.collisionExitRate < 0.45 || profiles.novice.lockedIn.lockedInTelemetry.player.collisionExitRate > 0.65) ||
    noviceRecoveryRate < 0.9 || profiles.novice.lockedIn.within300mShare < 0.9) {
  throw new Error('Locked In tuning failed: novice must re-enter and remain within 300m after one scripted collision in at least 90% of trials.');
}
if (aiLockedInSummary.averageGap > 100 || aiLockedInSummary.maximumGap > CONFIG.LOCKED_IN.maxGap || aiLockedInSummary.averageAdjacentGap > 100 || aiLockedInSummary.maximumAdjacentGap > 400 || aiLockedInSummary.winnerSpread > 45) {
  throw new Error('Locked In tuning failed: AI-only field spread exceeds the runaway-opponent guardrails.');
}
if (lastGridWinRate < 0.03) {
  throw new Error('Locked In tuning failed: last-place NPCs are not showing viable recovery.');
}

