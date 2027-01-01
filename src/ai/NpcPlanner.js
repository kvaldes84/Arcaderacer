import { CONFIG, vehicleHalfLength, vehicleHalfWidth } from '../config.js';

const intervalWithin = (start, end, limit) => {
  const delta = end - start;
  if (Math.abs(delta) < 1e-9) return Math.abs(start) < limit ? [0, 1] : null;
  const a = (-limit - start) / delta;
  const b = (limit - start) / delta;
  const low = Math.max(0, Math.min(a, b));
  const high = Math.min(1, Math.max(a, b));
  return low < high ? [low, high] : null;
};

const firstBandEntry = (start, end, limit) => {
  if (Math.abs(start) < limit) return 0;
  const delta = end - start;
  if (Math.abs(delta) < 1e-9) return null;
  const a = (-limit - start) / delta;
  const b = (limit - start) / delta;
  const low = Math.max(0, Math.min(a, b));
  const high = Math.min(1, Math.max(a, b));
  return low < high ? low : null;
};

const clamp = (value, min, max) => Math.max(min, Math.min(max, value));

const NPC_PREDICTION_STEP_SECONDS = 1 / 60;

// Mirror the NPC driver's steering command and the production Physics lateral
// response. The planner must evaluate the path the vehicle can actually follow,
// not an idealized linear slide toward its target offset.
export function predictNpcLateralPath(racer, targetOffset, horizonSeconds, reactionGain) {
  const stepSeconds = NPC_PREDICTION_STEP_SECONDS;
  const steps = Math.ceil(horizonSeconds / stepSeconds);
  const samples = new Float64Array(steps + 1);
  let lateral = racer.lateral;
  samples[0] = lateral;
  let steer = racer.physics.steer || 0;
  let lateralVelocity = racer.physics.lateralVelocity || 0;
  let impactLateralVelocity = racer.physics.impactLateralVelocity || 0;
  let spin = racer.physics.spin || 0;
  const speedRatio = clamp(racer.physics.speed / CONFIG.CAR.MAX_SPEED, 0, 1);
  const gain = Number.isFinite(reactionGain) ? reactionGain : 0.22;

  for (let index = 1; index <= steps; index++) {
    const dt = stepSeconds;
    const steeringTarget = clamp((targetOffset - lateral) * gain, -1, 1);
    steer += (steeringTarget - steer) * (1 - Math.exp(-8 * dt));
    const requestedLateralSpeed = steer * CONFIG.CAR.STEERING *
      (1 - speedRatio * (1 - CONFIG.CAR.HIGH_SPEED_STEERING));
    const targetLateralSpeed = clamp(
      requestedLateralSpeed,
      -CONFIG.CAR.MAX_LATERAL_SPEED,
      CONFIG.CAR.MAX_LATERAL_SPEED
    );
    lateralVelocity += (targetLateralSpeed - lateralVelocity) *
      (1 - Math.exp(-CONFIG.CAR.LATERAL_RESPONSE * dt));
    impactLateralVelocity += (0 - impactLateralVelocity) *
      (1 - Math.exp(-CONFIG.CAR.LATERAL_RESPONSE * dt));
    lateral += (lateralVelocity + impactLateralVelocity + spin) * dt;
    spin += (0 - spin) * (1 - Math.exp(-3.5 * dt));
    samples[index] = lateral;
  }

  return { samples, stepSeconds, horizonSeconds };
}

const sampleNpcLateralPath = (path, time) => {
  if (path.sampleAt) return path.sampleAt(time);
  const position = clamp(time / path.stepSeconds, 0, path.samples.length - 1);
  const lower = Math.floor(position);
  const upper = Math.min(path.samples.length - 1, lower + 1);
  const fraction = position - lower;
  return path.samples[lower] + (path.samples[upper] - path.samples[lower]) * fraction;
};

const createLinearLateralPath = (current, target, horizonSeconds, reactionDelay) => ({
  sampleAt: time => current + (target - current) *
    clamp((time - reactionDelay) / (horizonSeconds * 0.45), 0, 1)
});

const hasNpcPhysicsPredictionQueryFlag = () => {
  const search = globalThis.location?.search;
  return typeof search === 'string' &&
    /(?:^|[?&])npcPhysicsPrediction=1(?:&|$)/.test(search);
};

const relativeLateralAtTime = (
  segment, sampleTime, segmentStartTime, segmentDuration, ownPath
) => {
  const fraction = segmentDuration > 0
    ? (sampleTime - segmentStartTime) / segmentDuration : 0;
  const obstacleLateral = segment.priorLateral +
    (segment.nextLateral - segment.priorLateral) * fraction;
  return obstacleLateral - sampleNpcLateralPath(ownPath, sampleTime);
};

export class NpcPlanner {
  constructor({
    roadXAt, config = CONFIG.NPC, risk = 0.4, allowDefense = true,
    physicsConsistentPrediction = false
  } = {}) {
    // roadXAt remains accepted for caller compatibility. Planning is performed
    // entirely in route-local station/lateral coordinates; world X is not a
    // valid lateral axis once the generated road turns geographically.
    this.config = config;
    this.risk = risk;
    this.allowDefense = allowDefense;
    this.physicsConsistentPrediction = !!physicsConsistentPrediction ||
      hasNpcPhysicsPredictionQueryFlag();
  }

  plan(state) {
    const trafficVehicle = state.racer.isTrafficVehicle === true;
    const usePhysicsConsistentPrediction = !trafficVehicle && this.physicsConsistentPrediction;
    const ownHalfWidth = vehicleHalfWidth(state.racer);
    const ownHalfLength = vehicleHalfLength(state.racer);
    // Every vehicle uses its measured half-width when calculating usable road space.
    const half = CONFIG.ROAD.HALF_WIDTH - ownHalfWidth - 0.25;
    const current = state.racer.lateral;
    // Civilian traffic should follow its current lane, not hunt for the NPC
    // racing line as road curvature changes. During an active pass, preserve
    // the already selected passing corridor until the target is cleared.
    const trafficHoldOffset = trafficVehicle
      ? (state.driver.passTargetId && Number.isFinite(state.driver.passOffset)
        ? state.driver.passOffset : state.driver.targetOffset)
      : null;
    const preferred = trafficVehicle
      ? clamp(Number.isFinite(trafficHoldOffset) ? trafficHoldOffset : current, -half, half)
      : clamp(-Math.sign(state.curvature || 0) * 0.7, -1.2, 1.2);
    const linePreferencePenalty = trafficVehicle
      ? (this.config.trafficLaneHoldPenalty ?? 24)
      : this.config.racingLinePenalty;
    const ttcLateralMargin = state.racer.isTrafficVehicle ? 0 : this.config.ttcLateralMargin;
    // Civilian traffic reacts only to other civilian traffic. Players and
    // racing NPCs are deliberately excluded from every planning calculation.
    const planningRacers = trafficVehicle ? [] : state.racers;
    const obstacles = [
      ...state.traffic.map(item => ({
        id: item.id, distance: item.z, speed: item.speed, lateral: item.lane,
        halfLength: vehicleHalfLength(item), halfWidth: vehicleHalfWidth(item)
      })),
      ...planningRacers.filter(item => item.alive && item.id !== state.racer.id)
        .map(item => ({
          id: item.id, distance: item.distance, speed: item.physics.speed, lateral: item.lateral,
          halfLength: vehicleHalfLength(item), halfWidth: vehicleHalfWidth(item)
        }))
    ];
    const personality = state.racer.aiProfile?.personality || 'balanced';
    const behavior = this.config.personalities?.[personality] ??
      this.config.personalities?.balanced ?? {};
    const passLookahead = this.config.passLookahead * (behavior.passLookaheadScale ?? 1);
    const passSpeedDelta = this.config.passSpeedDelta * (behavior.passSpeedDeltaScale ?? 1);
    const passTriggerRange = this.config.passTriggerRange * (behavior.passTriggerRangeScale ?? 1);
    const passClearance = this.config.passClearance * (behavior.passClearanceScale ?? 1);
    const effectiveMinTtc = this.config.minTtc * (behavior.minTtcScale ?? 1);
    const aliveRacers = planningRacers.filter(item => item.alive);
    const positionRank = 1 + aliveRacers.filter(item => item.distance > state.racer.distance).length;
    const positionDefenseScale = positionRank <= 2 ? 1.1 :
      positionRank >= aliveRacers.length - 1 ? 0.9 : 1;
    const defenseStrength = (behavior.defenseStrength ??
      ({ cautious: 0.35, balanced: 0.65, aggressive: 0.9, defensive: 1.25 })[personality] ?? 0.65) *
      positionDefenseScale;
    const challenger = this.allowDefense
      ? planningRacers.filter(item => item.alive && item.id !== state.racer.id &&
        state.racer.distance > item.distance &&
        state.racer.distance - item.distance < this.config.defenseLookback &&
        item.physics.speed - state.racer.physics.speed > this.config.defenseClosingSpeed)
        .sort((a, b) => (state.racer.distance - a.distance) -
          (state.racer.distance - b.distance) ||
          Number(!!b.isPlayer) - Number(!!a.isPlayer))[0] ?? null
      : null;
    const defending = !!challenger;
    // Competitive pressure should affect tactics, not make the opponent mirror
    // the player's lateral position. Defend by holding the NPC's own road-relative
    // line; the player remains a predicted obstacle in the safety evaluation.
    const defenseTarget = defending ? preferred : null;
    const committedCandidate = state.driver.passTargetId
      ? obstacles.find(item => item.id === state.driver.passTargetId)
      : null;
    const committed = committedCandidate &&
      (committedCandidate.distance < state.racer.distance ||
        state.racer.physics.speed - committedCandidate.speed > passSpeedDelta * 0.5)
      ? committedCandidate : null;
    // Road traffic changes lanes only when an obstacle materially blocks its
    // current path. A close-but-safe pass remains acceptable and preserves the
    // game's close-call reward; racing NPCs retain their wider pass trigger.
    const passTarget = committed || obstacles
      .filter(item => item.distance > state.racer.distance &&
        item.distance - state.racer.distance < passLookahead &&
        state.racer.physics.speed - item.speed > passSpeedDelta &&
        Math.abs(item.lateral - current) < (trafficVehicle
          ? Math.max(1.4, ownHalfWidth + item.halfWidth - 0.1)
          : passTriggerRange))
      .sort((a, b) => a.distance - b.distance)[0] || null;
    // Project obstacle positions once per prediction step, not once per candidate.
    // This keeps the denser search affordable when the full field is active.
    const projectedTraffic = [];
    const projectedRacers = [];
    const reactionDelay = state.racer.aiProfile?.reactionDelay || 0;
    const otherRacers = planningRacers.filter(item => item.alive && item.id !== state.racer.id);
    const createRacerLateralProjector = item => {
      const physics = item.physics;
      const speedRatio = clamp(physics.speed / CONFIG.CAR.MAX_SPEED, 0, 1);
      const response = CONFIG.CAR.LATERAL_RESPONSE;
      // The experiment uses the production Physics timestep for opponent
      // forecasts. Legacy opponents and civilian traffic retain the old cadence.
      const forecastStepSeconds = usePhysicsConsistentPrediction
        ? NPC_PREDICTION_STEP_SECONDS : 0.08;
      const targetOffset = Number.isFinite(item.planningTargetOffset)
        ? item.planningTargetOffset
        : Number.isFinite(item.driver?.targetOffset) ? item.driver.targetOffset : null;
      const reactionGain = item.planningReactionGain ??
        item.aiProfile?.reactionGain ?? item.driver?.profile?.reactionGain ?? 0.22;
      let elapsed = 0;
      let lateral = item.lateral;
      let steer = physics.steer || 0;
      let lateralVelocity = physics.lateralVelocity || 0;
      let spin = physics.spin || 0;
      const lateralLimit = Number.isFinite(item.halfWidth)
        ? CONFIG.ROAD.BARRIER_CENTER - CONFIG.ROAD.BARRIER_THICKNESS / 2 - vehicleHalfWidth(item)
        : CONFIG.ROAD.BARRIER_LIMIT;

      // Advance only the newly exposed forecast interval. This avoids
      // re-integrating each vehicle from time zero for every horizon sample.
      return time => {
        while (elapsed < time - 1e-9) {
          const step = Math.min(forecastStepSeconds, time - elapsed);
          const steeringTarget = Number.isFinite(targetOffset)
            ? clamp((targetOffset - lateral) * reactionGain, -1, 1) : steer;
          steer += (steeringTarget - steer) * (1 - Math.exp(-8 * step));
          const targetVelocity = clamp(
            steer * CONFIG.CAR.STEERING *
              (1 - speedRatio * (1 - CONFIG.CAR.HIGH_SPEED_STEERING)),
            -CONFIG.CAR.MAX_LATERAL_SPEED, CONFIG.CAR.MAX_LATERAL_SPEED
          );
          lateralVelocity += (targetVelocity - lateralVelocity) *
            (1 - Math.exp(-response * step));
          spin *= Math.exp(-3.5 * step);
          lateral = clamp(lateral + (lateralVelocity + spin) * step,
            -lateralLimit, lateralLimit);
          elapsed += step;
        }
        return lateral;
      };
    };
    const trafficProjectors = state.traffic.map(item => {
      const projectionState = {
        ...item,
        lateral: Number.isFinite(item.lateral) ? item.lateral : item.lane,
        planningTargetOffset: Number.isFinite(item.planningTargetOffset)
          ? item.planningTargetOffset : item.driver?.targetOffset,
        planningReactionGain: item.planningReactionGain ??
          item.aiProfile?.reactionGain ?? item.driver?.profile?.reactionGain
      };
      return { item, predict: item.physics ? createRacerLateralProjector(projectionState) : null };
    });
    const racerProjectors = otherRacers.map(item => ({
      item, predict: createRacerLateralProjector(item)
    }));
    const projectFrame = time => {
      const ownDistance = state.racer.distance + state.racer.physics.speed * time;
      const trafficFrame = trafficProjectors.map(({ item, predict }) => {
        const otherZ = item.z + item.speed * time;
        const lateral = predict ? predict(time) : item.lane;
        return {
          longitudinal: otherZ - ownDistance,
          lateral,
          speed: item.speed,
          halfLength: vehicleHalfLength(item),
          halfWidth: vehicleHalfWidth(item)
        };
      });
      const racerFrame = racerProjectors.map(({ item, predict }) => {
        const otherZ = item.distance + item.physics.speed * time;
        const lateral = predict(time);
        return {
          longitudinal: otherZ - ownDistance,
          lateral,
          speed: item.physics.speed,
          halfLength: vehicleHalfLength(item),
          halfWidth: vehicleHalfWidth(item)
        };
      });
      return { time, traffic: trafficFrame, racers: racerFrame };
    };
    const initialFrame = projectFrame(0);
    // The experiment samples the full opponent horizon at 30 Hz so accelerated
    // lateral motion is not flattened into misleading long interpolation spans.
    const forecastSteps = usePhysicsConsistentPrediction
      ? Math.max(this.config.lookaheadSteps, Math.ceil(this.config.lookaheadSeconds * 30))
      : this.config.lookaheadSteps;
    for (let step = 1; step <= forecastSteps; step++) {
      const time = (this.config.lookaheadSeconds * step) / forecastSteps;
      projectedTraffic.push(projectFrame(time));
    }
    const sweptFrames = [initialFrame, ...projectedTraffic];
    const sweptSegmentsByFrame = projectedTraffic.map((frame, frameIndex) => {
      const previousFrame = sweptFrames[frameIndex];
      const segments = [];
      const collect = (priorItems, nextItems, racerObstacles = false) => {
        for (let index = 0; index < nextItems.length; index++) {
          const prior = priorItems[index];
          const next = nextItems[index];
          if (!prior || !next) continue;
          const collisionDistance = racerObstacles
            ? Math.max(this.config.collisionWindow, ownHalfLength + prior.halfLength)
            : ownHalfLength + prior.halfLength;
          const collisionLateral = ownHalfWidth + prior.halfWidth;
          const longitudinalRange = intervalWithin(
            prior.longitudinal, next.longitudinal, collisionDistance
          );
          if (!longitudinalRange) continue;
          const delta = next.longitudinal - prior.longitudinal;
          const crossing = prior.longitudinal > 0 && delta < -1e-9
            ? prior.longitudinal / -delta : null;
          segments.push({
            priorLateral: prior.lateral,
            nextLateral: next.lateral,
            priorLongitudinal: prior.longitudinal,
            nextLongitudinal: next.longitudinal,
            longitudinalRange,
            collisionDistance,
            collisionLateral,
            crossing: crossing !== null && crossing >= 0 && crossing <= 1 ? crossing : null
          });
        }
      };
      collect(previousFrame.traffic, frame.traffic);
      collect(previousFrame.racers, frame.racers, true);
      return segments;
    });
    let bestAny = null;
    let bestSafe = null;
    // Preserve the broad search, then add centers of usable corridors derived
    // from predicted vehicle envelopes. This catches openings between fixed samples.
    const candidateOffsets = new Set();
    const addCandidate = value => {
      if (!Number.isFinite(value)) return;
      const bounded = clamp(value, -half, half);
      candidateOffsets.add(Math.round(bounded * 100) / 100);
    };
    if (trafficVehicle && !passTarget) {
      addCandidate(current);
    } else {
      addCandidate(current);
      addCandidate(preferred);
      addCandidate(state.driver.targetOffset);
      if (defending && Number.isFinite(defenseTarget)) addCandidate(defenseTarget);
      for (let i = 0; i < this.config.candidateCount; i++) {
        addCandidate(-half + (2 * half * i) / (this.config.candidateCount - 1));
      }
      // Consider gaps that appear later in the forecast too. Every selected
      // trajectory is still checked against all frames before it can be used.
      const corridorMargin = this.config.corridorMargin ?? 0.25;
      for (const frame of sweptFrames) {
        const occupied = [];
        for (const obstacle of [...frame.traffic, ...frame.racers]) {
          const relevantRange = obstacle.halfLength + ownHalfLength + this.config.proximityWindow;
          if (obstacle.longitudinal < -relevantRange ||
              obstacle.longitudinal > passLookahead) continue;
          const clearance = ownHalfWidth + obstacle.halfWidth + corridorMargin;
          occupied.push([
            clamp(obstacle.lateral - clearance, -half, half),
            clamp(obstacle.lateral + clearance, -half, half)
          ]);
        }
        occupied.sort((a, b) => a[0] - b[0]);
        let cursor = -half;
        for (const interval of occupied) {
          if (interval[0] - cursor > 0.2) addCandidate((cursor + interval[0]) * 0.5);
          cursor = Math.max(cursor, interval[1]);
        }
        if (half - cursor > 0.2) addCandidate((cursor + half) * 0.5);
      }
    }
    const otherPassCommitments = [];
    const otherDrivers = [...otherRacers, ...state.traffic.filter(item => item.driver)];
    for (const rival of otherDrivers) {
      const hasPassSnapshot = Object.prototype.hasOwnProperty.call(rival, 'planningPassTargetId');
      const rivalPassTargetId = hasPassSnapshot
        ? rival.planningPassTargetId : rival.driver?.passTargetId;
      const rivalPassOffset = hasPassSnapshot
        ? rival.planningPassOffset : rival.driver?.passOffset;
      const rivalDistance = Number.isFinite(rival.distance) ? rival.distance : rival.z;
      if (!rivalPassTargetId || !Number.isFinite(rivalPassOffset) ||
          !Number.isFinite(rivalDistance)) continue;
      const longitudinalGap = rivalDistance - state.racer.distance;
      if (Math.abs(longitudinalGap) > passLookahead) continue;
      otherPassCommitments.push({ longitudinalGap, passOffset: rivalPassOffset });
    }

    const candidateTargets = [...candidateOffsets];
    for (const target of candidateTargets) {
      const lateralPath = usePhysicsConsistentPrediction
        ? predictNpcLateralPath(
          state.racer,
          target,
          this.config.lookaheadSeconds,
          state.racer.aiProfile?.reactionGain ?? state.driver.profile?.reactionGain ?? 0.22
        )
        : createLinearLateralPath(current, target, this.config.lookaheadSeconds, reactionDelay);
      let cost = Math.abs(target - current) *
        this.config.lateralPenalty * (behavior.lateralChangeScale ?? 1);
      cost += Math.abs(target - state.driver.targetOffset) *
        this.config.hysteresis * (behavior.lateralChangeScale ?? 1);
      cost += Math.abs(target - preferred) *
        linePreferencePenalty * (behavior.linePreferenceScale ?? 1);
      if (defending && Number.isFinite(defenseTarget)) {
        cost += Math.abs(target - defenseTarget) * this.config.defensePenalty * defenseStrength;
      }
      if (committed && Number.isFinite(state.driver.passOffset)) {
        cost += Math.abs(target - state.driver.passOffset) * this.config.passCommitPenalty;
      }
      // Nearby committed passing corridors are shared as a precomputed snapshot.
      // This avoids both update-order bias and repeated per-candidate object allocation.
      for (const commitment of otherPassCommitments) {
        const lateralGap = Math.abs(target - commitment.passOffset);
        if (lateralGap < passClearance) {
          const proximity = 1 - lateralGap / passClearance;
          const distanceWeight = 1 - Math.abs(commitment.longitudinalGap) / passLookahead;
          cost += this.config.passCoordinationPenalty * proximity * distanceWeight;
        }
      }
      if (passTarget && passTarget.distance > state.racer.distance &&
          passTarget.distance - state.racer.distance < passLookahead) {
        const requiredPassClearance = Math.max(
          passClearance, ownHalfWidth + passTarget.halfWidth + 0.35
        );
        const passClear = Math.abs(target - passTarget.lateral) >= requiredPassClearance;
        if (!passClear) {
          cost += this.config.trafficCollisionPenalty * 0.35;
        } else {
          cost -= (this.config.passOpportunityReward ?? 0) * (behavior.passBias ?? 1);
        }
      }
      let minTtc = Infinity;
      let collisionTime = Infinity;
      let collision = false;
      let previous = initialFrame;
      let frameIndex = 0;
      for (const frame of projectedTraffic) {
        const { time } = frame;
        const lateral = sampleNpcLateralPath(lateralPath, time);
        const ownDistance = state.racer.distance + state.racer.physics.speed * time;
        if (Math.abs(lateral) > half) cost += this.config.offroadPenalty;
        for (const obstacle of frame.traffic) {
          const { longitudinal } = obstacle;
          const side = Math.abs(obstacle.lateral - lateral);
          const collisionDistance = ownHalfLength + obstacle.halfLength;
          const collisionLateral = ownHalfWidth + obstacle.halfWidth;
          if (Math.abs(longitudinal) < collisionDistance && side < collisionLateral) {
            collision = true;
            collisionTime = Math.min(collisionTime, time);
            cost += this.config.trafficCollisionPenalty *
              (1 - Math.abs(longitudinal) / Math.max(0.1, collisionDistance));
          } else if (Math.abs(longitudinal) < collisionDistance + this.config.proximityWindow &&
              side < collisionLateral + 2.2) {
            cost += (collisionLateral + 2.2 - side) * this.risk * 5;
          }
          const closing = longitudinal >= 0
            ? state.racer.physics.speed - obstacle.speed
            : obstacle.speed - state.racer.physics.speed;
          const surfaceGap = Math.abs(longitudinal) - collisionDistance;
          if (surfaceGap > 0 && closing > 0 &&
              side < collisionLateral + ttcLateralMargin) {
            minTtc = Math.min(minTtc, time + surfaceGap / closing);
          }
        }
        for (const obstacle of frame.racers) {
          const { longitudinal } = obstacle;
          const side = Math.abs(obstacle.lateral - lateral);
          const collisionLateral = ownHalfWidth + obstacle.halfWidth;
          const collisionDistance = Math.max(
            this.config.collisionWindow, ownHalfLength + obstacle.halfLength
          );
          if (Math.abs(longitudinal) < collisionDistance &&
              side < collisionLateral) {
            collision = true;
            collisionTime = Math.min(collisionTime, time);
            cost += this.config.trafficCollisionPenalty *
              (1 - Math.abs(longitudinal) / collisionDistance);
          } else if (Math.abs(longitudinal) < this.config.proximityWindow &&
              side < collisionLateral + 2 &&
              (!state.racer.isTrafficVehicle ||
                side > collisionLateral + CONFIG.TIME.CLOSE_CALL_CLEARANCE)) {
            cost += this.config.racerSoftPenalty * 0.15;
          }
          const closing = longitudinal >= 0
            ? state.racer.physics.speed - obstacle.speed
            : obstacle.speed - state.racer.physics.speed;
          const surfaceGap = Math.abs(longitudinal) - collisionDistance;
          if (surfaceGap > 0 && closing > 0 &&
              side < collisionLateral + ttcLateralMargin) {
            minTtc = Math.min(minTtc, time + surfaceGap / closing);
          }
        }
        if (previous) {
          const segments = sweptSegmentsByFrame[frameIndex];
          const segmentDuration = time - previous.time;
          for (const segment of segments) {
            const longLow = segment.longitudinalRange[0];
            const longHigh = segment.longitudinalRange[1];
            const collisionStartTime = previous.time + segmentDuration * longLow;
            const collisionEndTime = previous.time + segmentDuration * longHigh;
            let previousSampleTime = collisionStartTime;
            let previousSide = relativeLateralAtTime(
              segment, previousSampleTime, previous.time, segmentDuration, lateralPath
            );
            let lateralCollisionTime = Math.abs(previousSide) < segment.collisionLateral
              ? previousSampleTime : Infinity;

            if (!usePhysicsConsistentPrediction) {
              // Preserve the established linear path and swept checks unless
              // the racing-opponent experiment is explicitly enabled.
              const transitionEnd = reactionDelay + this.config.lookaheadSeconds * 0.45;
              if (reactionDelay > previousSampleTime && reactionDelay < collisionEndTime) {
                const nextSide = relativeLateralAtTime(
                  segment, reactionDelay, previous.time, segmentDuration, lateralPath
                );
                const sideEntry = firstBandEntry(previousSide, nextSide, segment.collisionLateral);
                if (sideEntry !== null) {
                  lateralCollisionTime = Math.min(lateralCollisionTime,
                    previousSampleTime + (reactionDelay - previousSampleTime) * sideEntry);
                }
                previousSampleTime = reactionDelay;
                previousSide = nextSide;
              }
              if (transitionEnd > previousSampleTime && transitionEnd < collisionEndTime) {
                const nextSide = relativeLateralAtTime(
                  segment, transitionEnd, previous.time, segmentDuration, lateralPath
                );
                const sideEntry = firstBandEntry(previousSide, nextSide, segment.collisionLateral);
                if (sideEntry !== null) {
                  lateralCollisionTime = Math.min(lateralCollisionTime,
                    previousSampleTime + (transitionEnd - previousSampleTime) * sideEntry);
                }
                previousSampleTime = transitionEnd;
                previousSide = nextSide;
              }
              const endSide = relativeLateralAtTime(
                segment, collisionEndTime, previous.time, segmentDuration, lateralPath
              );
              const sideEntry = firstBandEntry(previousSide, endSide, segment.collisionLateral);
              if (sideEntry !== null) {
                lateralCollisionTime = Math.min(lateralCollisionTime,
                  previousSampleTime + (collisionEndTime - previousSampleTime) * sideEntry);
              }
            } else {
              // Subdivide experimental racing-NPC swept checks so a fast maneuver
              // cannot cross an obstacle envelope between forecast frames.
              while (previousSampleTime < collisionEndTime - 1e-9) {
                const nextSampleTime = Math.min(collisionEndTime, previousSampleTime + 1 / 30);
                const nextSide = relativeLateralAtTime(
                  segment, nextSampleTime, previous.time, segmentDuration, lateralPath
                );
                const sideEntry = firstBandEntry(previousSide, nextSide, segment.collisionLateral);
                if (sideEntry !== null) {
                  lateralCollisionTime = Math.min(lateralCollisionTime,
                    previousSampleTime + (nextSampleTime - previousSampleTime) * sideEntry);
                }
                previousSampleTime = nextSampleTime;
                previousSide = nextSide;
              }
            }

            if (Number.isFinite(lateralCollisionTime)) {
              collision = true;
              collisionTime = Math.min(collisionTime, lateralCollisionTime);
              const longAtLow = segment.priorLongitudinal +
                (segment.nextLongitudinal - segment.priorLongitudinal) * longLow;
              const longAtHigh = segment.priorLongitudinal +
                (segment.nextLongitudinal - segment.priorLongitudinal) * longHigh;
              const closestLongitudinal = longAtLow * longAtHigh <= 0
                ? 0 : Math.min(Math.abs(longAtLow), Math.abs(longAtHigh));
              cost += this.config.trafficCollisionPenalty *
                (1 - Math.min(1, closestLongitudinal / Math.max(0.1, segment.collisionDistance)));
            }

            if (segment.crossing !== null) {
              const crossingTime = previous.time + segmentDuration * segment.crossing;
              const sideAtCrossing = relativeLateralAtTime(
                segment, crossingTime, previous.time, segmentDuration, lateralPath
              );
              if (Math.abs(sideAtCrossing) < segment.collisionLateral + ttcLateralMargin) {
                minTtc = Math.min(minTtc, crossingTime);
              }
            }
          }
        }
        previous = frame;
        frameIndex++;
      }
      const safe = !collision && minTtc >= effectiveMinTtc;
      const candidate = { targetOffset: target, cost, minTtc, collision, collisionTime };
      if (!bestAny || candidate.cost < bestAny.cost) bestAny = candidate;
      if (safe && (!bestSafe || candidate.cost < bestSafe.cost)) bestSafe = candidate;
    }
    // Prefer the least-risk evaluated corridor when none meets the full safety
    // threshold. Brake proportionally to the predicted conflict horizon rather
    // than applying the same panic response to every marginal TTC shortfall.
    const chosen = bestSafe || (bestAny && !bestAny.collision ? bestAny : {
      targetOffset: current,
      minTtc: bestAny?.minTtc ?? Infinity,
      collision: !!bestAny?.collision,
      collisionTime: bestAny?.collisionTime ?? Infinity
    });
    const riskTime = Math.min(chosen.minTtc, chosen.collisionTime);
    const panicBrake = this.config.panicBrake ?? CONFIG.NPC.panicBrake;
    const minimumRiskBrake = this.config.minimumRiskBrake ?? 0.08;
    const brakeTtcFloor = this.config.brakeTtcFloor ?? 0.15;
    const brakeLookahead = this.config.brakeLookaheadSeconds ?? this.config.minTtc;
    const urgency = Number.isFinite(riskTime)
      ? clamp((brakeLookahead - riskTime) /
        Math.max(0.01, brakeLookahead - brakeTtcFloor), 0, 1)
      : 0;
    const brakeAmount = bestSafe ? 0 :
      minimumRiskBrake + (panicBrake - minimumRiskBrake) * urgency;
    const requiredPassClearance = passTarget
      ? Math.max(passClearance, ownHalfWidth + passTarget.halfWidth + 0.35)
      : Infinity;
    const passCorridorClear = !!bestSafe && !!passTarget &&
      Math.abs(chosen.targetOffset - passTarget.lateral) >= requiredPassClearance;
    const committedPass = passCorridorClear ? passTarget : null;
    return {
      targetOffset: chosen.targetOffset,
      usableHalfWidth: half,
      brake: brakeAmount > 0.001,
      brakeAmount,
      minTtc: chosen.minTtc,
      collisionTime: chosen.collisionTime,
      passTargetId: committedPass?.id ?? null,
      defending,
      defenseTargetId: challenger?.id ?? null,
      positionRank,
      maneuver: committedPass ? 'pass' : defending ? 'defend' : bestSafe ? 'follow' : 'yield',
      passOffset: committedPass ? chosen.targetOffset : null
    };
  }
}
