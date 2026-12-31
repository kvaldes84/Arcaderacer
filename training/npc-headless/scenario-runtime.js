import { CONFIG } from '../../src/config.js';

export const NPC_SCENARIO_FAMILIES = Object.freeze([
  'baseline', 'player-feint', 'traffic-lane-change', 'dense-traffic'
]);

export function configureNpcScenario(sim, scenarioFamily) {
  if (!NPC_SCENARIO_FAMILIES.includes(scenarioFamily)) {
    throw new RangeError('Unknown NPC scenario family: ' + scenarioFamily);
  }
  if (scenarioFamily === 'baseline' || scenarioFamily === 'player-feint') return;

  const player = sim.getPlayer();
  const lanes = CONFIG.TRAFFIC.LANES;
  if (scenarioFamily === 'traffic-lane-change') {
    const laneChanges = [
      { startLane: lanes[0], targetLane: lanes[1], speed: 32 },
      { startLane: lanes[1], targetLane: lanes[2], speed: 35 },
      { startLane: lanes[2], targetLane: lanes[1], speed: 38 },
      { startLane: lanes[3], targetLane: lanes[2], speed: 34 }
    ];
    laneChanges.forEach((change, index) => {
      const traffic = sim.traffic[index];
      if (!traffic) return;
      traffic.z = player.distance + 40 + index * 34;
      traffic.prevZ = traffic.z;
      traffic.distance = traffic.z;
      traffic.lane = change.startLane;
      traffic.prevLane = change.startLane;
      traffic.lateral = change.startLane;
      traffic.physics.lateral = change.startLane;
      traffic.speed = Math.min(traffic.speed, change.speed);
      traffic.cruiseSpeed = traffic.speed;
      traffic.physics.speed = traffic.speed;
      traffic.driver.targetOffset = change.targetLane;
      traffic.driver.passTargetId = null;
      traffic.driver.passOffset = null;
      traffic.driver.brake = false;
      traffic.driver.brakeAmount = 0;
      traffic.driver.urgentReplanTimer = 0;
      // Hold four deterministic lane changes long enough for all three
      // prediction horizons to observe actual lateral movement.
      traffic.driver.planTimer = 2.2;
    });
    return;
  }

  if (scenarioFamily === 'dense-traffic') {
    sim.traffic.forEach((traffic, index) => {
      const lane = lanes[index % lanes.length];
      const z = player.distance + 32 + index * 16;
      traffic.z = z;
      traffic.prevZ = z;
      traffic.distance = z;
      traffic.lane = lane;
      traffic.prevLane = lane;
      traffic.lateral = lane;
      traffic.physics.lateral = lane;
      traffic.physics.speed = traffic.speed;
      traffic.driver.targetOffset = lane;
      traffic.driver.passTargetId = null;
      traffic.driver.passOffset = null;
      traffic.driver.planTimer = 0;
    });
  }
}

export function npcScenarioPlayerControls(scenarioFamily, elapsedSeconds) {
  if (scenarioFamily !== 'player-feint') return {};
  const phase = elapsedSeconds % 8;
  const steer = phase < 2 ? -0.85
    : phase < 3 ? 0
      : phase < 5 ? 0.85 : 0;
  return { steer, throttle: 1 };
}
