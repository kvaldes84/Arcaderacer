import { RaceSim } from '../../src/race/RaceSim.js';
import { RoadPatternEngine } from '../../src/road/RoadPatternEngine.js';
import { CONFIG, vehicleHalfWidth } from '../../src/config.js';
import { configureNpcScenario, npcScenarioPlayerControls, NPC_SCENARIO_FAMILIES } from './scenario-runtime.js';

const DEFAULT_SECONDS = 30;

/** Renderer-free evaluation adapter over production Cup simulation and physics. */
export function runNpcHeadlessScenario({ seed = 1, seconds = DEFAULT_SECONDS, difficulty = 'NORMAL', environmentIndex = 0, scenarioFamily = 'baseline', plannerOverrides = null } = {}) {
  if (!Number.isInteger(seed) || seed < 0) throw new TypeError('seed must be a non-negative integer');
  if (!Number.isFinite(seconds) || seconds <= 0 || seconds > 300) throw new RangeError('seconds must be > 0 and <= 300');
  if (!Number.isInteger(environmentIndex) || environmentIndex < 0 || environmentIndex > 4) throw new RangeError('environmentIndex must be 0..4');
  if (!NPC_SCENARIO_FAMILIES.includes(scenarioFamily)) throw new RangeError('unknown NPC scenario family: ' + scenarioFamily);
  const road = new RoadPatternEngine({ seed, environmentIndex });
  const sim = new RaceSim({ seed, difficulty, roadXAt: distance => road.sampleX(Math.max(0, distance)) });
  configureNpcScenario(sim, scenarioFamily);
  if (plannerOverrides !== null) {
    const allowedPlannerOverrides = new Set(['racingLinePenalty', 'minTtc', 'passLookahead']);
    for (const [key, value] of Object.entries(plannerOverrides)) {
      if (!allowedPlannerOverrides.has(key) || !Number.isFinite(value) || value <= 0) {
        throw new TypeError('invalid research planner override: ' + key);
      }
    }
    for (const racer of sim.racers) {
      if (!racer.isPlayer && racer.driver?.planner) {
        racer.driver.planner.config = { ...racer.driver.planner.config, ...plannerOverrides };
      }
    }
  }
  const m = { npcSamples: 0, activeNpcSamples: 0, brakeSamples: 0, offroadSamples: 0, stoppedSamples: 0, barrierImpacts: 0, trafficCollisions: 0, trafficVehicleContacts: 0, npcDistance: 0, npcDistanceById: new Map(), speedSum: 0, speedMin: Infinity, speedMax: -Infinity, nearEdgeSamples: 0, spinSamples: 0, spinAbsSum: 0, lateralVelocityAbsSum: 0, minEdgeClearance: Infinity };
  sim.events.on('trafficCollision', event => { const racer = sim.racers.find(item => item.id === event.racerId); if (racer && !racer.isPlayer) m.trafficCollisions++; });
  sim.events.on('trafficVehicleContact', () => { m.trafficVehicleContacts++; });
  const drivers = sim.racers.filter(racer => !racer.isPlayer);
  const barrierSerials = new Map(drivers.map(racer => [racer.id, racer.physics.barrierImpactSerial]));
  for (const racer of drivers) m.npcDistanceById.set(racer.id, 0);
  for (const racer of drivers) {
    const originalUpdate = racer.driver.update.bind(racer.driver);
    racer.driver.update = (...args) => {
      const controls = originalUpdate(...args);
      m.npcSamples++;
      const brake = typeof controls?.brake === 'number' ? controls.brake > 0.001 : !!controls?.brake;
      if (brake) m.brakeSamples++;
      return controls;
    };
  }
  sim.start();
  const dt = CONFIG.GAME.FIXED_STEP;
  let stepsExecuted = 0;
  for (let step = 0, count = Math.ceil(seconds / dt); step < count && !sim.finished; step++) {
    stepsExecuted++;
    sim.step(dt, npcScenarioPlayerControls(scenarioFamily, step * dt));
    for (const racer of drivers) {
      const previous = barrierSerials.get(racer.id) ?? 0;
      const current = racer.physics.barrierImpactSerial;
      if (current > previous) m.barrierImpacts += current - previous;
      barrierSerials.set(racer.id, current);
      if (!racer.alive) continue;
      const travelled = racer.physics.speed * dt;
      m.npcDistance += travelled;
      m.npcDistanceById.set(racer.id, (m.npcDistanceById.get(racer.id) ?? 0) + travelled);
      m.activeNpcSamples++;
      m.speedSum += racer.physics.speed;
      if (racer.physics.speed <= 1.5) m.stoppedSamples++;
      const edgeClearance = CONFIG.ROAD.HALF_WIDTH - Math.abs(racer.lateral) - vehicleHalfWidth(racer);
      m.minEdgeClearance = Math.min(m.minEdgeClearance, edgeClearance);
      if (edgeClearance < 1) m.nearEdgeSamples++;
      const spin = Math.abs(racer.physics.spin || 0);
      if (spin > 0.5) m.spinSamples++;
      m.spinAbsSum += spin;
      m.lateralVelocityAbsSum += Math.abs(racer.physics.lateralVelocity || 0);
      m.speedMin = Math.min(m.speedMin, racer.physics.speed);
      m.speedMax = Math.max(m.speedMax, racer.physics.speed);
      if (racer.physics.result.offroad) m.offroadSamples++;
    }
  }
  const totalNpcDistanceKm = m.npcDistance / 1000;
  const distanceKm = drivers.length ? [...m.npcDistanceById.values()].reduce((sum, value) => sum + value, 0) / drivers.length / 1000 : 0;
  const activeNpcCount = drivers.filter(racer => racer.alive).length;
  const activeNpcRatio = drivers.length ? activeNpcCount / drivers.length : 0;
  return {
    seed, difficulty, environmentIndex, scenarioFamily, requestedSeconds: seconds, simulatedSeconds: Number((stepsExecuted * dt).toFixed(4)),
    finishedEarly: sim.finished, activeNpcCount, totalNpcCount: drivers.length, activeNpcRatio: Number(activeNpcRatio.toFixed(6)),
    metrics: { npcSamples: m.npcSamples, activeNpcSamples: m.activeNpcSamples,
      brakeSampleRate: m.npcSamples ? Number((m.brakeSamples / m.npcSamples).toFixed(6)) : 0,
      offroadSampleRate: m.activeNpcSamples ? Number((m.offroadSamples / m.activeNpcSamples).toFixed(6)) : 0,
      stoppedSampleRate: m.activeNpcSamples ? Number((m.stoppedSamples / m.activeNpcSamples).toFixed(6)) : 0,
      nearEdgeSampleRate: m.activeNpcSamples ? Number((m.nearEdgeSamples / m.activeNpcSamples).toFixed(6)) : 0,
      spinSampleRate: m.activeNpcSamples ? Number((m.spinSamples / m.activeNpcSamples).toFixed(6)) : 0,
      meanAbsSpin: m.activeNpcSamples ? Number((m.spinAbsSum / m.activeNpcSamples).toFixed(6)) : 0,
      meanAbsLateralVelocity: m.activeNpcSamples ? Number((m.lateralVelocityAbsSum / m.activeNpcSamples).toFixed(6)) : 0,
      minEdgeClearance: Number.isFinite(m.minEdgeClearance) ? Number(m.minEdgeClearance.toFixed(4)) : 0,
      barrierImpacts: m.barrierImpacts, trafficCollisions: m.trafficCollisions, trafficVehicleContacts: m.trafficVehicleContacts,
      distanceKm: Number(distanceKm.toFixed(4)), totalNpcDistanceKm: Number(totalNpcDistanceKm.toFixed(4)), meanSpeed: m.activeNpcSamples ? Number((m.speedSum / m.activeNpcSamples).toFixed(4)) : 0,
      minSpeed: Number.isFinite(m.speedMin) ? Number(m.speedMin.toFixed(4)) : 0, maxSpeed: Number.isFinite(m.speedMax) ? Number(m.speedMax.toFixed(4)) : 0,
      trafficCollisionsPer1000NpcKm: totalNpcDistanceKm > 0 ? Number((m.trafficCollisions / totalNpcDistanceKm * 1000).toFixed(4)) : 0 },
    determinismSnapshot: sim.determinismSnapshot()
  };
}
