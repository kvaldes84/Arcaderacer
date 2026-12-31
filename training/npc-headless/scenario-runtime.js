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
    const traffic = sim.traffic[0];
    if (!traffic) return;
    const startLane = lanes[1];
    const targetLane = lanes[2];
    traffic.z = player.distance + 40;
    traffic.prevZ = traffic.z;
    traffic.distance = traffic.z;
    traffic.lane = startLane;
    traffic.prevLane = startLane;
    traffic.lateral = startLane;
    traffic.physics.lateral = startLane;
    traffic.speed = Math.min(traffic.speed, 36);
    traffic.cruiseSpeed = traffic.speed;
    traffic.physics.speed = traffic.speed;
    traffic.driver.targetOffset = targetLane;
    traffic.driver.passTargetId = null;
    traffic.driver.passOffset = null;
    // Hold this deterministic lane-change command long enough for nearby
    // racing NPCs to observe the moving obstacle before civilian replanning.
    traffic.driver.planTimer = 0.8;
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
