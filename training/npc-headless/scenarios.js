import { CONFIG } from '../../src/config.js';
import { NpcPlanner } from '../../src/ai/NpcPlanner.js';

const makeRacer = (id, distance, lateral, { speed = 50, personality = 'balanced', isPlayer = false } = {}) => ({
  id, alive: true, isPlayer, isTrafficVehicle: false, distance, lateral,
  halfWidth: 1.075, halfLength: 2.1,
  aiProfile: isPlayer ? null : { reactionDelay: 0, personality, reactionGain: 0.22 },
  physics: { speed, steer: 0, lateralVelocity: 0, spin: 0 }
});

const makeTraffic = (id, lane, { z = 110, speed = 50, targetOffset, reactionGain = 0.3, steer = 0, lateralVelocity = 0 } = {}) => ({
  id, isTrafficVehicle: true, z, distance: z, speed, lane, lateral: lane,
  halfWidth: 1.39, halfLength: 2.94,
  planningTargetOffset: targetOffset,
  planningReactionGain: reactionGain,
  aiProfile: { reactionGain },
  driver: Number.isFinite(targetOffset) ? { targetOffset, profile: { reactionGain } } : null,
  physics: { speed, steer, lateralVelocity, spin: 0 }
});

const planner = () => new NpcPlanner({ risk: 0.4 });
const plan = (racer, traffic = [], racers = [racer], curvature = 0) =>
  planner().plan({ racer, driver: { targetOffset: racer.lateral, passTargetId: null, passOffset: null }, traffic, racers, curvature });

/**
 * Controlled decision-level fixtures. They exercise the production NpcPlanner
 * with explicit, deterministic snapshots; they do not pretend to replace a
 * full RaceSim integration or real-player test.
 */
export const NPC_SCENARIOS = [
  {
    id: 'abrupt-traffic-lane-change',
    description: 'A nearby traffic vehicle commits to crossing the opponent lane.',
    run() {
      const npc = makeRacer('npc', 100, 0);
      const traffic = makeTraffic('lane-changer', 5, { z: 110, targetOffset: 0, lateralVelocity: -1.1, steer: -0.4 });
      const result = plan(npc, [traffic]);
      return { targetOffset: result.targetOffset, brake: result.brake, collisionTime: result.collisionTime };
    },
    verify(result) {
      return result.targetOffset < -2 && result.brake === false && result.collisionTime === Infinity;
    }
  },
  {
    id: 'side-by-side-closing-traffic',
    description: 'An opponent is boxed beside a rival as adjacent traffic closes; the safe response is to hold line and brake.',
    run() {
      const npc = makeRacer('npc', 100, 0);
      const rival = makeRacer('rival', 100, -4.5, { speed: 49 });
      const traffic = makeTraffic('adjacent-lane-changer', 2.8, { z: 100, speed: 50, targetOffset: 0, lateralVelocity: -1.1, steer: -0.4 });
      const result = plan(npc, [traffic], [npc, rival]);
      return { targetOffset: result.targetOffset, brake: result.brake, collisionTime: result.collisionTime };
    },
    verify(result) {
      return Math.abs(result.targetOffset) < 0.01 && result.brake === true && Number.isFinite(result.collisionTime);
    }
  },
  {
    id: 'player-lateral-feint',
    description: 'A faster player feints left and right behind a defensive opponent.',
    run() {
      const evaluate = lateral => {
        const npc = makeRacer('defender', 140, 0, { personality: 'defensive' });
        const player = makeRacer('player', 100, lateral, { speed: 53, isPlayer: true });
        const result = plan(npc, [], [npc, player]);
        return { targetOffset: result.targetOffset, defending: result.defending };
      };
      return { left: evaluate(-6.5), right: evaluate(6.5) };
    },
    verify(result) {
      return result.left.defending && result.right.defending &&
        Math.abs(result.left.targetOffset - result.right.targetOffset) < 1e-9;
    }
  },
  {
    id: 'passing-corridor-open-close',
    description: 'A narrow usable corridor is found, while a fully blocked road forces a yield.',
    run() {
      const npc = makeRacer('npc', 100, 0);
      const open = [-7.2, 0, 7.2].map((lane, index) => makeTraffic('open-' + index, lane, { z: 155, speed: 20 }));
      const blocked = [-7.5, -4.5, -1.5, 1.5, 4.5, 7.5]
        .map((lane, index) => makeTraffic('blocked-' + index, lane, { z: 155, speed: 20 }));
      const openResult = plan(npc, open);
      const blockedResult = plan(npc, blocked);
      return {
        open: { targetOffset: openResult.targetOffset, brake: openResult.brake, passTargetId: openResult.passTargetId },
        blocked: { targetOffset: blockedResult.targetOffset, brake: blockedResult.brake, passTargetId: blockedResult.passTargetId }
      };
    },
    verify(result) {
      return result.open.brake === false && !!result.open.passTargetId &&
        result.blocked.brake === true && result.blocked.passTargetId === null;
    }
  },
  {
    id: 'curvature-and-speed-differential',
    description: 'Road-line choices remain bounded on opposite bends, and passing intent respects the configured speed threshold.',
    run() {
      const makeCurved = curvature => {
        const npc = makeRacer('npc', 100, 0);
        const result = plan(npc, [], [npc], curvature);
        return { targetOffset: result.targetOffset, brake: result.brake };
      };
      const evaluateTrafficSpeed = speed => {
        const npc = makeRacer('npc', 100, 0, { speed: 50 });
        const traffic = makeTraffic('slow-vehicle', 0, { z: 155, speed });
        return plan(npc, [traffic]).passTargetId;
      };
      return {
        leftBend: makeCurved(-0.08),
        rightBend: makeCurved(0.08),
        slowTrafficPass: evaluateTrafficSpeed(20),
        nearSpeedTrafficPass: evaluateTrafficSpeed(49.8)
      };
    },
    verify(result) {
      const limit = CONFIG.ROAD.HALF_WIDTH - 1.075 - 0.25;
      return Number.isFinite(result.leftBend.targetOffset) && Number.isFinite(result.rightBend.targetOffset) &&
        Math.abs(result.leftBend.targetOffset) <= limit && Math.abs(result.rightBend.targetOffset) <= limit &&
        result.leftBend.brake === false && result.rightBend.brake === false &&
        result.slowTrafficPass === 'slow-vehicle' && result.nearSpeedTrafficPass === null;
    }
  }
];

export function runNpcScenarioFixtures() {
  return NPC_SCENARIOS.map(scenario => {
    const result = scenario.run();
    return { id: scenario.id, description: scenario.description, passed: scenario.verify(result), result };
  });
}
