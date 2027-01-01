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

const stableConfigIdentity = config => {
  const canonical = value => {
    if (Array.isArray(value)) return value.map(canonical);
    if (value && typeof value === 'object') {
      return Object.fromEntries(Object.keys(value).sort().map(key => [key, canonical(value[key])]));
    }
    return value;
  };
  const source = JSON.stringify(canonical(config));
  let hash = 2166136261;
  for (let index = 0; index < source.length; index++) {
    hash ^= source.charCodeAt(index);
    hash = Math.imul(hash, 16777619);
  }
  return (hash >>> 0).toString(16).padStart(8, '0');
};

const relativeLateralAtTime = (
  segment, sampleTime, segmentStartTime, segmentDuration,
  current, target, reactionDelay, transitionDuration
) => {
  const fraction = segmentDuration > 0
    ? (sampleTime - segmentStartTime) / segmentDuration : 0;
  const obstacleLateral = segment.priorLateral +
    (segment.nextLateral - segment.priorLateral) * fraction;
  const blend = clamp((sampleTime - reactionDelay) / transitionDuration, 0, 1);
  return obstacleLateral - (current + (target - current) * blend);
};

export class NpcPlanner {
  constructor({ roadXAt, config = CONFIG.NPC, risk = 0.4, allowDefense = true, onCandidateDiagnostics = null } = {}) {
    // roadXAt remains accepted for caller compatibility. Planning is performed
    // entirely in route-local station/lateral coordinates; world X is not a
    // valid lateral axis once the generated road turns geographically.
    this.config = config;
    this.configIdentity = stableConfigIdentity(config);
    this.risk = risk;
    this.allowDefense = allowDefense;
    // Research-only observer. When absent, candidate diagnostics allocate no records
    // and the planner's decision path and return shape remain unchanged.
    this.onCandidateDiagnostics = typeof onCandidateDiagnostics === 'function'
      ? onCandidateDiagnostics : null;
  }

  plan(state) {
    const trafficVehicle = state.racer.isTrafficVehicle === true;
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
          const step = Math.min(0.08, time - elapsed);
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
          id: item.id,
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
          id: item.id,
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
    for (let step = 1; step <= this.config.lookaheadSteps; step++) {
      const time = (this.config.lookaheadSeconds * step) / this.config.lookaheadSteps;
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
            racerObstacle: racerObstacles,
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
    const candidateDiagnostics = this.onCandidateDiagnostics ? [] : null;
    for (const target of candidateTargets) {
      const costComponents = candidateDiagnostics ? {
        positioning: 0, defense: 0, passCommitment: 0, passCoordination: 0,
        passOpportunity: 0, offroad: 0, trafficCollision: 0,
        trafficProximity: 0, racerCollision: 0, racerProximity: 0
      } : null;
      let cost = Math.abs(target - current) *
        this.config.lateralPenalty * (behavior.lateralChangeScale ?? 1);
      cost += Math.abs(target - state.driver.targetOffset) *
        this.config.hysteresis * (behavior.lateralChangeScale ?? 1);
      cost += Math.abs(target - preferred) *
        linePreferencePenalty * (behavior.linePreferenceScale ?? 1);
      if (costComponents) costComponents.positioning = cost;
      const defenseCostBefore = cost;
      if (defending && Number.isFinite(defenseTarget)) {
        cost += Math.abs(target - defenseTarget) * this.config.defensePenalty * defenseStrength;
      }
      if (costComponents) costComponents.defense = cost - defenseCostBefore;
      const passCommitmentCostBefore = cost;
      if (committed && Number.isFinite(state.driver.passOffset)) {
        cost += Math.abs(target - state.driver.passOffset) * this.config.passCommitPenalty;
      }
      if (costComponents) costComponents.passCommitment = cost - passCommitmentCostBefore;
      const passCoordinationCostBefore = cost;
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
      if (costComponents) costComponents.passCoordination = cost - passCoordinationCostBefore;
      const passOpportunityCostBefore = cost;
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
      if (costComponents) costComponents.passOpportunity = cost - passOpportunityCostBefore;
      let minTtc = Infinity;
      let collisionTime = Infinity;
      let collision = false;
      let previous = initialFrame;
      let frameIndex = 0;
      for (const frame of projectedTraffic) {
        const { time } = frame;
        const activeTime = Math.max(0, time - reactionDelay);
        const blend = Math.min(1, activeTime / (this.config.lookaheadSeconds * 0.45));
        const lateral = current + (target - current) * blend;
        const ownDistance = state.racer.distance + state.racer.physics.speed * time;
        if (Math.abs(lateral) > half) {
          cost += this.config.offroadPenalty;
          if (costComponents) costComponents.offroad += this.config.offroadPenalty;
        }
        for (const obstacle of frame.traffic) {
          const { longitudinal } = obstacle;
          const side = Math.abs(obstacle.lateral - lateral);
          const collisionDistance = ownHalfLength + obstacle.halfLength;
          const collisionLateral = ownHalfWidth + obstacle.halfWidth;
          if (Math.abs(longitudinal) < collisionDistance && side < collisionLateral) {
            collision = true;
            collisionTime = Math.min(collisionTime, time);
            const collisionCost = this.config.trafficCollisionPenalty *
              (1 - Math.abs(longitudinal) / Math.max(0.1, collisionDistance));
            cost += collisionCost;
            if (costComponents) costComponents.trafficCollision += collisionCost;
          } else if (Math.abs(longitudinal) < collisionDistance + this.config.proximityWindow &&
              side < collisionLateral + 2.2) {
            const proximityCost = (collisionLateral + 2.2 - side) * this.risk * 5;
            cost += proximityCost;
            if (costComponents) costComponents.trafficProximity += proximityCost;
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
            const collisionCost = this.config.trafficCollisionPenalty *
              (1 - Math.abs(longitudinal) / collisionDistance);
            cost += collisionCost;
            if (costComponents) costComponents.racerCollision += collisionCost;
          } else if (Math.abs(longitudinal) < this.config.proximityWindow &&
              side < collisionLateral + 2 &&
              (!state.racer.isTrafficVehicle ||
                side > collisionLateral + CONFIG.TIME.CLOSE_CALL_CLEARANCE)) {
            const proximityCost = this.config.racerSoftPenalty * 0.15;
            cost += proximityCost;
            if (costComponents) costComponents.racerProximity += proximityCost;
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
          const transitionDuration = this.config.lookaheadSeconds * 0.45;
          const transitionEnd = reactionDelay + transitionDuration;
          for (const segment of segments) {
            const longLow = segment.longitudinalRange[0];
            const longHigh = segment.longitudinalRange[1];
            const collisionStartTime = previous.time + segmentDuration * longLow;
            const collisionEndTime = previous.time + segmentDuration * longHigh;
            let previousSampleTime = collisionStartTime;
            let previousSide = relativeLateralAtTime(
              segment, previousSampleTime, previous.time, segmentDuration,
              current, target, reactionDelay, transitionDuration
            );
            let lateralCollisionTime = Math.abs(previousSide) < segment.collisionLateral
              ? previousSampleTime : Infinity;

            if (reactionDelay > previousSampleTime && reactionDelay < collisionEndTime) {
              const nextSide = relativeLateralAtTime(
                segment, reactionDelay, previous.time, segmentDuration,
                current, target, reactionDelay, transitionDuration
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
                segment, transitionEnd, previous.time, segmentDuration,
                current, target, reactionDelay, transitionDuration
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
              segment, collisionEndTime, previous.time, segmentDuration,
              current, target, reactionDelay, transitionDuration
            );
            const sideEntry = firstBandEntry(previousSide, endSide, segment.collisionLateral);
            if (sideEntry !== null) {
              lateralCollisionTime = Math.min(lateralCollisionTime,
                previousSampleTime + (collisionEndTime - previousSampleTime) * sideEntry);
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
              const sweptCollisionCost = this.config.trafficCollisionPenalty *
                (1 - Math.min(1, closestLongitudinal / Math.max(0.1, segment.collisionDistance)));
              cost += sweptCollisionCost;
              if (costComponents) {
                const component = segment.racerObstacle ? 'racerCollision' : 'trafficCollision';
                costComponents[component] += sweptCollisionCost;
              }
            }

            if (segment.crossing !== null) {
              const crossingTime = previous.time + segmentDuration * segment.crossing;
              const sideAtCrossing = relativeLateralAtTime(
                segment, crossingTime, previous.time, segmentDuration,
                current, target, reactionDelay, transitionDuration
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
      const candidate = { targetOffset: target, cost, minTtc, collision, collisionTime };
      const safe = !collision && minTtc >= effectiveMinTtc;
      if (candidateDiagnostics) candidateDiagnostics.push({
        targetOffset: target, cost, costComponents, minTtc, minimumTtcThreshold: effectiveMinTtc,
        collision, collisionTime, safe
      });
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
    const result = {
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
    if (candidateDiagnostics) {
      this.onCandidateDiagnostics({
        schemaVersion: 1,
        plannerVersion: 'npc-planner-candidate-diagnostics-v2',
        configIdentity: this.configIdentity,
        context: state.diagnosticContext ?? null,
        candidateCount: candidateDiagnostics.length,
        safeCandidateCount: candidateDiagnostics.filter(candidate => candidate.safe).length,
        selectedTargetOffset: chosen.targetOffset,
        bestSafeTargetOffset: bestSafe?.targetOffset ?? null,
        bestAnyTargetOffset: bestAny?.targetOffset ?? null,
        candidates: candidateDiagnostics,
        ego: {
          distance: state.racer.distance,
          speed: state.racer.physics.speed,
          lateral: state.racer.lateral,
          steer: state.racer.physics.steer || 0,
          lateralVelocity: state.racer.physics.lateralVelocity || 0,
          impactLateralVelocity: state.racer.physics.impactLateralVelocity || 0,
          spin: state.racer.physics.spin || 0,
          halfWidth: ownHalfWidth,
          halfLength: ownHalfLength,
          usableHalfWidth: half,
          barrierLimit: CONFIG.ROAD.BARRIER_CENTER - CONFIG.ROAD.BARRIER_THICKNESS / 2 - ownHalfWidth,
          reactionGain: state.racer.aiProfile?.reactionGain ?? state.driver?.profile?.reactionGain ?? 0.22,
          reactionDelay
        },
        forecastFrames: [initialFrame, ...projectedTraffic],
        plannerOutput: { ...result }
      });
    }
    return result;
  }
}
