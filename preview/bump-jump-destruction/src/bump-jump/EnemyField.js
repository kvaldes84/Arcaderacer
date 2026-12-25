import { CONFIG, getTrafficVehicleSpec } from '../config.js';
import { createTrafficVehicle, disposeTrafficVehicleInstance } from '../vehicles.js';
import { createVehicleModel, NPC_CAR_VEHICLE_IDS } from '../vehicles/VehicleCatalog.js';
import { Physics } from '../physics.js';
import { createRng, seededRange } from '../rng/mulberry32.js';
import { getBumpJumpDifficulty } from './DifficultyCurve.js';

const clamp = (value, min, max) => Math.max(min, Math.min(max, value));
const RANDOM_CAR_TYPES = Object.freeze([0, 1, 2, 3, 4, 5, 6]);
const ENEMY_TUNING = CONFIG.BUMP_JUMP.ENEMIES;

function samplePathCenter(points, z) {
  if (!Array.isArray(points) || points.length === 0) return null;
  if (z <= points[0].z) return points[0].centerX;
  const last = points[points.length - 1];
  if (z >= last.z) return last.centerX;
  let low = 0;
  let high = points.length - 1;
  while (low + 1 < high) {
    const middle = (low + high) >> 1;
    if (points[middle].z <= z) low = middle;
    else high = middle;
  }
  const a = points[low];
  const b = points[high];
  const t = (z - a.z) / Math.max(1e-8, b.z - a.z);
  return a.centerX + (b.centerX - a.centerX) * t;
}

export function getRoadHazardRouteTarget(car, roadPieces = []) {
  const speed = Math.max(0, car?.speed || 0);
  const lookAhead = Math.max(360, speed * 4.5);
  const projectedZ = (car?.z || 0) + speed * 0.45;
  let best = null;
  let bestStart = Infinity;

  for (const piece of roadPieces) {
    if (!piece || piece.suppressed || !piece.data ||
        piece.zoneEndZ < (car?.z || 0) - (car?.halfLength || 0) ||
        piece.warningZ > (car?.z || 0) + lookAhead) continue;

    const data = piece.data;
    let lane = null;
    if (piece.type === 'rockField') {
      lane = samplePathCenter(
        data.clearPathPoints,
        projectedZ - piece.warningZ
      );
    } else if (piece.type === 'narrowBridge') {
      lane = data.centerX;
    } else if (piece.type === 'washedOutRoad') {
      lane = data.sideBridgeCenterX;
    }
    if (!Number.isFinite(lane)) continue;

    const routeStart = piece.warningZ + data.hazardStartZ;
    if (routeStart < bestStart) {
      bestStart = routeStart;
      best = { lane, piece };
    }
  }
  return best;
}

export function getSemiRoadHazardStopZ(car, roadPieces = []) {
  const speed = Math.max(0, car?.speed || 0);
  const lookAhead = Math.max(500, speed * 8);
  let nearestStart = Infinity;
  let stopZ = null;

  for (const piece of roadPieces) {
    if (!piece || piece.suppressed || !piece.data ||
        piece.hazardEndZ < (car?.z || 0) - (car?.halfLength || 0) ||
        piece.warningZ > (car?.z || 0) + lookAhead) continue;
    if (piece.hazardStartZ < nearestStart) {
      nearestStart = piece.hazardStartZ;
      const safeStop = piece.hazardStartZ - (car?.halfLength || 0) - 3;
      stopZ = Math.max(car?.z || 0, safeStop);
    }
  }
  return stopZ;
}

export class BumpJumpEnemies {
  constructor(pool, scene) {
    this.pool = pool;
    this.scene = scene;
    this.active = [];
    this.rng = createRng(1);
    this.clock = 0;
    this.nextSpawnDistance = CONFIG.GAME.GAME_UNITS_PER_MILE;
    this.playerLaneHistory = [];
  }

  reset({
    distance = 0, speed = 0, lateral = 0,
    lateralVelocity = 0, steer = 0, seed = 1
  } = {}) {
    this.rng = createRng(seed >>> 0);
    this.clock = 0;
    const openingDifficulty = getBumpJumpDifficulty(distance);
    this.nextSpawnDistance = distance + CONFIG.GAME.GAME_UNITS_PER_MILE *
      openingDifficulty.spawnIntervalMiles;
    this.playerLaneHistory = [{
      time: 0, lane: lateral, lateralVelocity, steer, speed, distance
    }];
    this.active = [];
    for (const car of this.pool) {
      car.bumpJumpActive = false;
      car.bumpJumpDestroyed = false;
      car.bumpJumpDestructionCause = null;
      car.bumpJumpDestructionCaptured = false;
      car.bumpJumpDestructionTransferred = false;
      car.model.visible = false;
      car.speed = 0;
      car.physics.reset();
      disposeTrafficVehicleInstance(car.model);
      this.scene.remove?.(car.model);
    }
    this.pool.length = 0;

    // Ordinary cars begin just behind the player and at the player's current
    // speed. Box trucks and semis retain their forward spawn positions.
    this.spawnMileBatch(distance, Math.floor(distance / CONFIG.GAME.GAME_UNITS_PER_MILE),
      speed, openingDifficulty);
    return this.active;
  }

  createPooledCar(typeIndex) {
    const index = typeIndex % 8;
    const spec = getTrafficVehicleSpec(index);
    let vehicleModelId = null;
    if (index < 6 && this.rng() < 0.34) {
      vehicleModelId = index === 3 || index === 4
        ? 'bronco2'
        : NPC_CAR_VEHICLE_IDS[Math.floor(this.rng() * NPC_CAR_VEHICLE_IDS.length)];
    }
    const model = vehicleModelId
      ? createVehicleModel(vehicleModelId)
      : createTrafficVehicle(index, CONFIG.COLORS.TRAFFIC[this.pool.length % CONFIG.COLORS.TRAFFIC.length]);
    const modelBounds = vehicleModelId ? model.userData.vehicleBounds : null;
    const vehicleLength = modelBounds ? modelBounds.length : spec.length;
    const vehicleWidth = modelBounds ? modelBounds.width : spec.width;
    const vehicleHeight = modelBounds ? modelBounds.bumpHeight : spec.height;
    model.userData.jumpBlurForeground = true;
    this.scene.add(model);
    const car = {
      id: 'bump-enemy-' + this.pool.length,
      isTrafficVehicle: true,
      vehicleType: spec.id,
      vehicleModelId: vehicleModelId || spec.id,
      vehicleLength,
      vehicleWidth,
      vehicleHeight,
      halfLength: modelBounds?.halfLength ?? spec.length / 2,
      halfWidth: modelBounds?.halfWidth ?? spec.width / 2,
      model, z: 0, prevZ: 0, distance: 0,
      lane: 0, prevLane: 0, lateral: 0,
      speed: 0, cruiseSpeed: 0,
      physics: new Physics()
    };
    this.pool.push(car);
    return car;
  }

  activate(car, z, lane, spawnMile, playerSpeed = 0, playerDistance = 0,
    difficulty = getBumpJumpDifficulty(playerDistance)) {
    car.bumpJumpActive = true;
    car.bumpJumpDestroyed = false;
    car.bumpJumpDestructionCause = null;
    car.bumpJumpDestructionCaptured = false;
    car.bumpJumpDestructionTransferred = false;
    car.bumpJumpBubbleBumpCounted = false;
    car.bumpJumpBubbleDestroyCounted = false;
    car.prevZ = car.z = car.distance = z;
    car.prevLane = car.lane = car.lateral = lane;
    car.physics.reset();
    car.physics.lateral = lane;
    const isSemi = car.vehicleType === 'semi';
    const isBoxTruck = car.vehicleType === 'box-truck';
    // Box trucks enter at full pace, then use the same gap-based pursuit
    // governor as ordinary cars. Only semis retain a fixed, slower speed role.
    const initialSpeed = isSemi
      ? CONFIG.CAR.MAX_SPEED * CONFIG.BUMP_JUMP.ENEMIES.SEMI_SPEED_FRACTION
      : isBoxTruck
        ? CONFIG.CAR.MAX_SPEED
        : clamp(playerSpeed, 0, CONFIG.CAR.MAX_SPEED);
    car.physics.speed = initialSpeed;
    car.speed = initialSpeed;
    car.cruiseSpeed = initialSpeed;
    car.bumpJumpAI = {
      isSemi,
      isBoxTruck,
      spawnMile,
      offscreenSeconds: 0,
      targetOffset: lane,
      planRemaining: seededRange(this.rng, ENEMY_TUNING.PLAN_DELAY_MIN, ENEMY_TUNING.PLAN_DELAY_MAX),
      paceRemaining: 0,
      reactionDelay: seededRange(this.rng, ENEMY_TUNING.REACTION_DELAY_MIN, ENEMY_TUNING.REACTION_DELAY_MAX) /
        difficulty.aggressionMultiplier,
      aggression: seededRange(this.rng, ENEMY_TUNING.AGGRESSION_MIN, ENEMY_TUNING.AGGRESSION_MAX) * difficulty.aggressionMultiplier,
      aggressionScale: difficulty.aggressionMultiplier,
      preferredPushDirection: this.rng() < 0.5 ? -1 : 1,
      attackSide: 0,
      attackCommitted: false,
      phase: 'PURSUE',
      attackCooldownRemaining: 0,
      sideCommitRemaining: 0,
      filteredTargetSpeed: initialSpeed,
      targetSpeed: initialSpeed,
      steeringGain: isSemi ? 0 : Math.min(ENEMY_TUNING.STEERING_GAIN_MAX,
        (isBoxTruck ? ENEMY_TUNING.BOX_TRUCK_STEERING_GAIN : ENEMY_TUNING.CAR_STEERING_GAIN) * difficulty.aggressionMultiplier)
    };
    car.model.visible = true;
    if (!this.active.includes(car)) this.active.push(car);
  }

  spawnMileBatch(playerDistance, mileIndex, playerSpeed = 0,
    difficulty = getBumpJumpDifficulty(playerDistance)) {
    const baseCount = mileIndex === 0 ? CONFIG.BUMP_JUMP.ENEMIES.FIRST_MILE_COUNT :
      mileIndex === 1 ? CONFIG.BUMP_JUMP.ENEMIES.SECOND_MILE_COUNT :
      CONFIG.BUMP_JUMP.ENEMIES.LATER_MILE_COUNT;
    const count = clamp(Math.max(ENEMY_TUNING.MIN_BATCH_COUNT, Math.ceil(baseCount * difficulty.enemyCountMultiplier)), ENEMY_TUNING.MIN_BATCH_COUNT, ENEMY_TUNING.MAX_BATCH_COUNT);
    // Exactly one semi is included in each mile's opponent batch.
    const semiCount = ENEMY_TUNING.SEMIS_PER_BATCH;
    const firstSemiIndex = count - semiCount;
    const lanes = CONFIG.TRAFFIC.LANES.slice();
    for (let i = lanes.length - 1; i > 0; i--) {
      const j = Math.floor(this.rng() * (i + 1));
      [lanes[i], lanes[j]] = [lanes[j], lanes[i]];
    }

    let trailingCarIndex = 0;
    for (let i = 0; i < count; i++) {
      const isSemiSpawn = i >= firstSemiIndex;
      const typeIndex = isSemiSpawn ? 7 :
        RANDOM_CAR_TYPES[Math.floor(this.rng() * RANDOM_CAR_TYPES.length)];
      const car = this.createPooledCar(typeIndex);
      const lane = lanes[i % lanes.length];
      let z;
      if (typeIndex < 6) {
        z = playerDistance - CONFIG.BUMP_JUMP.ENEMIES.SPAWN_BEHIND_MIN -
          trailingCarIndex * CONFIG.BUMP_JUMP.ENEMIES.SPAWN_BEHIND_SPACING;
        trailingCarIndex++;
      } else {
        const spawnAhead = typeIndex === 6
          ? CONFIG.BUMP_JUMP.ENEMIES.BOX_TRUCK_SPAWN_AHEAD_MIN
          : CONFIG.BUMP_JUMP.ENEMIES.SPAWN_AHEAD_MIN;
        const spacingIndex = typeIndex === 6 ? 0 : i;
        z = playerDistance + spawnAhead +
          spacingIndex * CONFIG.BUMP_JUMP.ENEMIES.SPAWN_SPACING +
          seededRange(this.rng, 0, CONFIG.BUMP_JUMP.ENEMIES.SPAWN_JITTER);
      }
      this.activate(car, z, lane, mileIndex, playerSpeed, playerDistance, difficulty);
    }
  }

  targetSpeedFor(car, playerDistance, playerSpeed = CONFIG.CAR.MAX_SPEED) {
    const ai = car.bumpJumpAI;
    const maxSpeed = CONFIG.CAR.MAX_SPEED;
    if (ai.isSemi) return maxSpeed * CONFIG.BUMP_JUMP.ENEMIES.SEMI_SPEED_FRACTION;
    const playerMile = Math.floor(playerDistance / CONFIG.GAME.GAME_UNITS_PER_MILE);
    if (playerMile !== ai.spawnMile) {
      return maxSpeed * CONFIG.BUMP_JUMP.ENEMIES.BASE_SPEED_FRACTION;
    }

    const gap = playerDistance - car.z; // Positive means this opponent is behind.
    if (gap >= 0) {
      const catchup = gap / CONFIG.BUMP_JUMP.ENEMIES.CATCHUP_GAP_SCALE * maxSpeed;
      return clamp(
        playerSpeed + catchup,
        0,
        maxSpeed * CONFIG.BUMP_JUMP.ENEMIES.CATCHUP_SPEED_FRACTION
      );
    }

    const aheadRatio = clamp(
      -gap / CONFIG.BUMP_JUMP.ENEMIES.AHEAD_SLOWDOWN_GAP_SCALE, 0, 1
    );
    const aheadFraction = CONFIG.BUMP_JUMP.ENEMIES.PURSUIT_AHEAD_CLOSE_FRACTION -
      aheadRatio * (CONFIG.BUMP_JUMP.ENEMIES.PURSUIT_AHEAD_CLOSE_FRACTION -
        CONFIG.BUMP_JUMP.ENEMIES.PURSUIT_AHEAD_SPEED_FRACTION);
    return clamp(
      playerSpeed * aheadFraction,
      maxSpeed * CONFIG.BUMP_JUMP.ENEMIES.PURSUIT_MIN_SPEED_FRACTION,
      maxSpeed
    );
  }

  playerSampleAt(time) {
    for (let i = this.playerLaneHistory.length - 1; i >= 0; i--) {
      if (this.playerLaneHistory[i].time <= time) return this.playerLaneHistory[i];
    }
    return this.playerLaneHistory[0] || {
      time: 0, lane: 0, lateralVelocity: 0, steer: 0, speed: 0, distance: 0
    };
  }

  predictPlayerLane(sample, seconds) {
    const speedRatio = clamp(sample.speed / CONFIG.CAR.MAX_SPEED, 0, 1);
    const targetVelocity = clamp(
      sample.steer * CONFIG.CAR.STEERING *
        (1 - speedRatio * (1 - CONFIG.CAR.HIGH_SPEED_STEERING)),
      -CONFIG.CAR.MAX_LATERAL_SPEED, CONFIG.CAR.MAX_LATERAL_SPEED
    );
    const response = CONFIG.CAR.LATERAL_RESPONSE;
    const decay = Math.exp(-response * seconds);
    const projected = sample.lane + targetVelocity * seconds +
      (sample.lateralVelocity - targetVelocity) * (1 - decay) / response;
    const limit = CONFIG.ROAD.BARRIER_CENTER - CONFIG.ROAD.BARRIER_THICKNESS / 2 -
      CONFIG.CAR.BODY_HALF_WIDTH - ENEMY_TUNING.ROAD_EDGE_BUFFER;
    return clamp(projected, -limit, limit);
  }

  chooseAttackLane(car, player, enemies, projectedPlayerLane, hazards = []) {
    const ai = car.bumpJumpAI;
    const pushDirection = Math.abs(projectedPlayerLane) > ENEMY_TUNING.PLAYER_LANE_DEADBAND
      ? Math.sign(projectedPlayerLane)
      : ai.preferredPushDirection;
    const desiredAttackSide = -pushDirection;
    if (ai.sideCommitRemaining <= 0 || !ai.attackSide) {
      ai.attackSide = desiredAttackSide;
      ai.sideCommitRemaining = CONFIG.BUMP_JUMP.ENEMIES.SIDE_COMMIT_SECONDS;
    }
    const attackSide = ai.attackSide;
    const roadLimit = CONFIG.ROAD.BARRIER_CENTER - CONFIG.ROAD.BARRIER_THICKNESS / 2 -
      car.halfWidth - ENEMY_TUNING.ROAD_EDGE_BUFFER;
    const attackLane = clamp(
      projectedPlayerLane + attackSide * ENEMY_TUNING.SIDE_ATTACK_OFFSET,
      -roadLimit, roadLimit
    );

    const offsets = ENEMY_TUNING.LANE_CANDIDATE_OFFSETS.map(offset => attackSide * offset);
    let best = attackLane;
    let bestCost = Infinity;
    const horizon = ENEMY_TUNING.PREDICTION_HORIZON_SECONDS;
    for (const offset of offsets) {
      const candidate = clamp(attackLane + offset, -roadLimit, roadLimit);
      let cost = Math.abs(candidate - attackLane) * CONFIG.BUMP_JUMP.ENEMIES.ATTACK_LINE_WEIGHT +
        Math.abs(candidate - car.lane) * CONFIG.BUMP_JUMP.ENEMIES.LANE_CHANGE_WEIGHT +
        Math.abs(candidate - ai.targetOffset) * CONFIG.BUMP_JUMP.ENEMIES.LANE_HYSTERESIS;
      const projectedCarZ = car.z + car.speed * horizon;
      for (const other of enemies) {
        if (other === car || !other.bumpJumpActive || other.bumpJumpDestroyed) continue;
        const otherZ = other.z + other.speed * horizon;
        const longitudinalGap = Math.abs(otherZ - projectedCarZ);
        const longitudinalClearance = car.halfLength + other.halfLength + ENEMY_TUNING.LONGITUDINAL_CLEARANCE_EXTRA;
        if (longitudinalGap >= longitudinalClearance) continue;
        const otherLane = other.lane + other.physics.lateralVelocity * horizon * ENEMY_TUNING.OTHER_LANE_PREDICTION_SCALE;
        const lateralGap = Math.abs(candidate - otherLane);
        const lateralClearance = car.halfWidth + other.halfWidth + ENEMY_TUNING.LATERAL_CLEARANCE_EXTRA;
        if (lateralGap < lateralClearance) {
          const proximity = 1 - lateralGap / lateralClearance;
          const longitudinal = 1 - longitudinalGap / longitudinalClearance;
          cost += ENEMY_TUNING.OBSTACLE_PENALTY * proximity * longitudinal;
        }
        if (other.bumpJumpAI?.attackCommitted &&
            Math.abs(candidate - other.bumpJumpAI.targetOffset) < lateralClearance + ENEMY_TUNING.ATTACK_COORDINATION_EXTRA) {
          cost += CONFIG.BUMP_JUMP.ENEMIES.ATTACK_COORDINATION_PENALTY;
        }
      }
      // Semis are fixed-speed road hazards. Avoid approaching their rear bumper
      // in the same lane, even when the semi is not part of an attack plan.
      for (const other of enemies) {
        if (other === car || !other.bumpJumpActive || other.bumpJumpDestroyed ||
            other.vehicleType !== 'semi') continue;
        const gap = other.z - projectedCarZ;
        const lookAhead = Math.max(ENEMY_TUNING.SEMI_LOOKAHEAD_MIN, car.speed * ENEMY_TUNING.SEMI_LOOKAHEAD_SECONDS);
        if (gap < -ENEMY_TUNING.PASSED_OBSTACLE_GAP || gap > lookAhead) continue;
        const otherLane = other.lane;
        const clearance = car.halfWidth + other.halfWidth + ENEMY_TUNING.LATERAL_CLEARANCE_EXTRA;
        const lateralGap = Math.abs(candidate - otherLane);
        if (lateralGap < clearance) {
          const proximity = 1 - lateralGap / clearance;
          const longitudinal = 1 - Math.max(0, gap) / lookAhead;
          cost += ENEMY_TUNING.OBSTACLE_PENALTY * ENEMY_TUNING.SEMI_OBSTACLE_PENALTY_MULTIPLIER *
            proximity * longitudinal;
        }
      }
      // Debris is lethal to every road vehicle, so route around its footprint.
      for (const hazard of hazards) {
        if (hazard.bumpJumpActive === false || hazard.bumpJumpDestroyed ||
            hazard.bumpJumpCleared) continue;
        const gap = hazard.z - projectedCarZ;
        const lookAhead = Math.max(ENEMY_TUNING.DEBRIS_LOOKAHEAD_MIN, car.speed * ENEMY_TUNING.DEBRIS_LOOKAHEAD_SECONDS);
        if (gap < -ENEMY_TUNING.PASSED_OBSTACLE_GAP || gap > lookAhead) continue;
        const clearance = car.halfWidth + hazard.halfWidth + ENEMY_TUNING.DEBRIS_LATERAL_CLEARANCE_EXTRA;
        const lateralGap = Math.abs(candidate - hazard.lane);
        if (lateralGap < clearance) {
          const proximity = 1 - lateralGap / clearance;
          const longitudinal = 1 - Math.max(0, gap) / lookAhead;
          cost += ENEMY_TUNING.OBSTACLE_PENALTY * ENEMY_TUNING.DEBRIS_OBSTACLE_PENALTY_MULTIPLIER *
            proximity * longitudinal;
        }
      }
      const railDistance = roadLimit - Math.abs(candidate);
      if (railDistance < ENEMY_TUNING.RAIL_AVOIDANCE_DISTANCE) cost += (ENEMY_TUNING.RAIL_AVOIDANCE_DISTANCE - railDistance) * ENEMY_TUNING.RAIL_AVOIDANCE_WEIGHT;
      if (cost < bestCost) {
        bestCost = cost;
        best = candidate;
      }
    }
    return best;
  }

  planAttack(car, player, enemies, hazards = []) {
    const ai = car.bumpJumpAI;
    if (ai.isSemi) {
      ai.attackCommitted = false;
      ai.phase = 'CRUISE';
      return;
    }
    const sample = this.playerSampleAt(this.clock - ai.reactionDelay);
    const projectedPlayerLane = this.predictPlayerLane(sample, ENEMY_TUNING.PLAYER_PREDICTION_SECONDS);
    if (ai.attackCooldownRemaining > 0) {
      const roadLimit = CONFIG.ROAD.BARRIER_CENTER - CONFIG.ROAD.BARRIER_THICKNESS / 2 -
        car.halfWidth - ENEMY_TUNING.ROAD_EDGE_BUFFER;
      // Hold the current line during the brief post-impact interval. The
      // knockback must play out before the AI attempts another steering correction.
      ai.targetOffset = clamp(car.lane, -roadLimit, roadLimit);
      ai.attackCommitted = false;
      ai.phase = 'RECOVER';
      return;
    }

    ai.targetOffset = this.chooseAttackLane(car, player, enemies, projectedPlayerLane, hazards);
    const longitudinalGap = Math.abs(player.distance - car.z);
    const lateralGap = Math.abs(car.lane - projectedPlayerLane);
    const attackAlignment = car.halfWidth + CONFIG.CAR.BODY_HALF_WIDTH +
      ENEMY_TUNING.ATTACK_ALIGNMENT_AGGRESSION_SCALE * (ai.aggressionScale || 1);
    const attackRange = ENEMY_TUNING.SIDE_ATTACK_RANGE * (ai.aggressionScale || 1);
    ai.attackCommitted = longitudinalGap <= attackRange &&
      lateralGap <= attackAlignment &&
      Math.abs(ai.targetOffset - projectedPlayerLane) <= attackAlignment + ENEMY_TUNING.ATTACK_ALIGNMENT_EXTRA;
    ai.phase = ai.attackCommitted ? 'STRIKE' :
      longitudinalGap <= attackRange ? 'FLANK' : 'PURSUE';
  }

  update(dt, player, hazards = [], roadHazards = []) {
    this.clock += dt;
    this.playerLaneHistory.push({
      time: this.clock,
      lane: player.lateral,
      lateralVelocity: player.lateralVelocity || 0,
      steer: player.steer || 0,
      speed: player.speed,
      distance: player.distance
    });
    while (this.playerLaneHistory.length > 2 &&
      this.playerLaneHistory[1].time < this.clock - ENEMY_TUNING.PLAYER_LANE_HISTORY_SECONDS) this.playerLaneHistory.shift();

    let difficulty = getBumpJumpDifficulty(player.distance);
    while (player.distance >= this.nextSpawnDistance) {
      const spawnMile = Math.floor(player.distance / CONFIG.GAME.GAME_UNITS_PER_MILE);
      this.spawnMileBatch(player.distance, spawnMile, player.speed, difficulty);
      this.nextSpawnDistance += CONFIG.GAME.GAME_UNITS_PER_MILE;
      difficulty = getBumpJumpDifficulty(player.distance);
    }

    const enemies = this.getActive();
    for (const car of enemies) {
      if (!car.bumpJumpActive || car.bumpJumpDestroyed) continue;
      car.prevZ = car.z;
      car.prevLane = car.lane;
      const ai = car.bumpJumpAI;
      ai.planRemaining -= dt * (ai.aggressionScale || 1);
      ai.paceRemaining -= dt;
      if (!ai.isSemi && ai.planRemaining <= 0) {
        this.planAttack(car, player, enemies, hazards);
        ai.planRemaining += ENEMY_TUNING.PLAN_INTERVAL_SECONDS;
        if (ai.planRemaining <= 0) ai.planRemaining = ENEMY_TUNING.PLAN_INTERVAL_SECONDS;
      }

      // Semis cannot take the narrow/variable routes, so they brake to a stop
      // before the next physical hazard. Pursuing cars and trucks follow each
      // hazard's authored clear route while retaining their attack behavior.
      ai.roadHazardStopZ = ai.isSemi
        ? getSemiRoadHazardStopZ(car, roadHazards)
        : null;
      const roadRoute = ai.isSemi
        ? null : getRoadHazardRouteTarget(car, roadHazards);
      ai.roadHazardRoute = roadRoute?.piece || null;
      if (roadRoute) ai.targetOffset = roadRoute.lane;

      if (ai.paceRemaining <= 0) {
        let rawTarget = this.targetSpeedFor(car, player.distance, player.speed);
        if (ai.isSemi && Number.isFinite(ai.roadHazardStopZ)) {
          const distanceToStop = Math.max(0, ai.roadHazardStopZ - car.z);
          const brakeAcceleration = Math.max(0.1,
            CONFIG.CAR.BRAKING * ENEMY_TUNING.MAX_BRAKE_FRACTION);
          const safeApproachSpeed = Math.sqrt(2 * brakeAcceleration * distanceToStop);
          rawTarget = Math.min(rawTarget, safeApproachSpeed);
        }
        const alpha = 1 - Math.exp(-ENEMY_TUNING.PACE_INTERVAL_SECONDS / CONFIG.RACE_PACING.filterTau);
        ai.filteredTargetSpeed += (rawTarget - ai.filteredTargetSpeed) * alpha;
        ai.paceRemaining += ENEMY_TUNING.PACE_INTERVAL_SECONDS;
        if (ai.paceRemaining <= 0) ai.paceRemaining = ENEMY_TUNING.PACE_INTERVAL_SECONDS;
      }

      ai.attackCooldownRemaining = Math.max(0, ai.attackCooldownRemaining - dt);
      ai.sideCommitRemaining = Math.max(0, ai.sideCommitRemaining - dt);
      const pursuitSpeedCap = ai.isSemi
        ? CONFIG.CAR.MAX_SPEED * CONFIG.BUMP_JUMP.ENEMIES.SEMI_SPEED_FRACTION
        : CONFIG.CAR.MAX_SPEED * CONFIG.BUMP_JUMP.ENEMIES.CATCHUP_SPEED_FRACTION;
      ai.targetSpeed = clamp(ai.filteredTargetSpeed, 0, pursuitSpeedCap);
      const speedError = ai.targetSpeed - car.physics.speed;
      let desiredAcceleration = clamp(
        speedError * (ENEMY_TUNING.ACCELERATION_GAIN + ai.aggression * ENEMY_TUNING.AGGRESSION_ACCELERATION_GAIN),
        -CONFIG.CAR.BRAKING * ENEMY_TUNING.MAX_BRAKE_FRACTION,
        CONFIG.CAR.ACCELERATION
      );
      // A trailing pursuer mirrors positive player acceleration as well as
      // following the filtered speed target; this prevents launch lag.
      if (player.distance > car.z && player.acceleration > 0) {
        desiredAcceleration = Math.max(desiredAcceleration, player.acceleration);
      }
      const throttle = desiredAcceleration >= 0
        ? clamp((desiredAcceleration + CONFIG.CAR.DRAG) /
          (CONFIG.CAR.ACCELERATION + CONFIG.CAR.DRAG), 0, 1) : 0;
      const brake = desiredAcceleration < 0
        ? clamp(
          (-desiredAcceleration - CONFIG.CAR.DRAG) / CONFIG.CAR.BRAKING,
          0, ENEMY_TUNING.MAX_BRAKE_FRACTION
        ) : 0;
      const steer = ai.isSemi ? 0 : clamp(
        (ai.targetOffset - car.lane) * ai.steeringGain,
        -ENEMY_TUNING.MAX_STEERING, ENEMY_TUNING.MAX_STEERING
      );
      const barrierImpactBefore = car.physics.barrierImpactSerial;
      car.physics.update(dt, {
        steer, throttle, brake,
        maxSpeed: pursuitSpeedCap,
        vehicleHalfWidth: car.halfWidth,
        impactLateralResponse: CONFIG.BUMP_JUMP.COLLISIONS.IMPACT_LATERAL_RESPONSE
      });
      if (car.physics.barrierImpactSerial !== barrierImpactBefore) {
        car.bumpJumpDestroyed = true;
        car.bumpJumpDestructionCause = 'barrier-impact';
        car.bumpJumpActive = false;
        car.model.visible = false;
        continue;
      }
      car.speed = car.physics.speed;
      car.lane = car.physics.lateral;
      car.lateral = car.lane;
      const nextZ = car.z + car.speed * dt;
      if (ai.isSemi && Number.isFinite(ai.roadHazardStopZ) &&
          nextZ >= ai.roadHazardStopZ) {
        car.z = ai.roadHazardStopZ;
        car.physics.speed = 0;
        car.speed = 0;
        ai.filteredTargetSpeed = 0;
        ai.targetSpeed = 0;
      } else {
        car.z = nextZ;
      }
      car.distance = car.z;
    }
  }

  removeFromGameplay(car) {
    car.bumpJumpActive = false;
    car.bumpJumpRemoved = true;
    const destructionOwnsModel = car.bumpJumpDestructionTransferred === true;
    if (!destructionOwnsModel) car.model.visible = false;
    const activeIndex = this.active.indexOf(car);
    if (activeIndex >= 0) this.active.splice(activeIndex, 1);
    const poolIndex = this.pool.indexOf(car);
    if (poolIndex >= 0) this.pool.splice(poolIndex, 1);
    if (!destructionOwnsModel) {
      disposeTrafficVehicleInstance(car.model);
      this.scene.remove?.(car.model);
    }
  }

  updateOffscreenLifecycle(dt, playerDistance, isOnScreen = () => true) {
    const playerMile = Math.floor(playerDistance / CONFIG.GAME.GAME_UNITS_PER_MILE);
    const despawnAfter = CONFIG.BUMP_JUMP.ENEMIES.OFFSCREEN_DESPAWN_SECONDS;
    for (let i = this.active.length - 1; i >= 0; i--) {
      const car = this.active[i];
      if (!car.bumpJumpActive || car.bumpJumpDestroyed) {
        this.removeFromGameplay(car);
        continue;
      }

      const ai = car.bumpJumpAI;
      if (!ai || playerMile <= ai.spawnMile) {
        if (ai) ai.offscreenSeconds = 0;
        continue;
      }

      if (isOnScreen(car)) {
        ai.offscreenSeconds = 0;
        continue;
      }

      ai.offscreenSeconds += Math.max(0, dt);
      if (ai.offscreenSeconds + 1e-9 >= despawnAfter) {
        this.removeFromGameplay(car);
      }
    }
  }

  getActive() {
    return this.active.filter(car => car.bumpJumpActive && !car.bumpJumpDestroyed);
  }
}
