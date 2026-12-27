import * as THREE from '../../vendor/three.module.js';
import { CONFIG } from '../config.js';
import { roadXBase, roadY, setBumpJumpMountainPath, clearBumpJumpMountainPath, setBumpJumpRoadPathZones } from '../track.js';
import {
  createSeededRandom,
  deriveRoadRuntimeMetrics,
  getRoadHazardTier,
  uniformBetween
} from './RoadHazardPlanner.js';
import {
  createRockFieldPiece,
  createNarrowBridgePiece,
  createWashedOutRoadPiece,
  createWashedOutBridgePiece,
  createLinkedBridgeJumpsPiece,
  sampleClearPathCenter
} from './RoadPieces.js';

const alignUp = (value, interval) => Math.ceil(value / interval - 1e-10) * interval;
const JUMP_HAZARD_TYPES = new Set(['washedOutBridge', 'linkedBridgeJumps']);
const HAZARD_LOOKAHEAD_MULTIPLIER = 36;
function disposePiece(group) {
  if (!group) return;
  group.traverse(node => {
    node.geometry?.dispose?.();
    if (Array.isArray(node.material)) {
      for (const material of node.material) material.dispose?.();
    } else {
      node.material?.dispose?.();
    }
  });
  group.parent?.remove(group);
}

function getLaneChangeDistance() {
  const vMax = CONFIG.CAR.MAX_SPEED;
  const maxLateralSpeed = CONFIG.CAR.STEERING * CONFIG.CAR.HIGH_SPEED_STEERING;
  const response = CONFIG.CAR.LATERAL_RESPONSE;
  const laneWidth = Math.abs(CONFIG.TRAFFIC.LANES[1] - CONFIG.TRAFFIC.LANES[0]);
  const displacementAt = seconds =>
    maxLateralSpeed * (seconds - (1 - Math.exp(-response * seconds)) / response);

  let low = 0;
  let high = 3;
  for (let i = 0; i < 48; i++) {
    const middle = (low + high) / 2;
    if (displacementAt(middle) < laneWidth) low = middle;
    else high = middle;
  }
  return vMax * high;
}

export function getBumpJumpRoadRuntimeMetrics() {
  const maxSpeed = CONFIG.CAR.MAX_SPEED;
  const minJumpSpeed = CONFIG.BUMP_JUMP.JUMP.MIN_SPEED;
  const airTime = CONFIG.BUMP_JUMP.JUMP.DURATION_SECONDS;
  const acceleration = CONFIG.CAR.ACCELERATION;
  return deriveRoadRuntimeMetrics({
    maxSpeed,
    airTime,
    minJumpSpeed,
    roadWidth: CONFIG.ROAD.WIDTH,
    carWidth: CONFIG.TIME.CAR_WIDTH,
    accelerationDistance: minJumpSpeed * minJumpSpeed / (2 * acceleration),
    laneChangeDistance: getLaneChangeDistance()
  });
}

function intersectsMileMarker(start, end) {
  const interval = CONFIG.GAME.GAME_UNITS_PER_MILE;
  const first = Math.ceil(start / interval - 1e-10) * interval;
  return first >= start - 1e-7 && first <= end + 1e-7;
}

function difficultyStageAt(distance) {
  const miles = Math.max(0, distance) / CONFIG.GAME.GAME_UNITS_PER_MILE;
  return Math.min(10, 1 + Math.floor(miles));
}

function chooseWeightedHazard(random, weights, excluded = new Set()) {
  const candidates = Object.entries(weights)
    .filter(([type, weight]) => weight > 0 && !excluded.has(type));
  const total = candidates.reduce((sum, [, weight]) => sum + weight, 0);
  if (total <= 0) return null;
  let pick = random() * total;
  for (const [type, weight] of candidates) {
    pick -= weight;
    if (pick < 0) return type;
  }
  return candidates[candidates.length - 1][0];
}

function transitionSpacingMultiplier(previousType, nextType) {
  if (!previousType) return 0;
  if (previousType === 'linkedBridgeJumps') return 20;
  const nextIsJump = JUMP_HAZARD_TYPES.has(nextType);
  if (previousType === 'rockField' || previousType === 'narrowBridge') {
    return nextIsJump ? 12 : 8;
  }
  if (previousType === 'washedOutRoad' || previousType === 'washedOutBridge') {
    return nextIsJump ? 14 : 10;
  }
  return 0;
}

function getEntityHalfWidth(entity, fallback = 1.2) {
  if (Number.isFinite(entity?.halfWidth)) return entity.halfWidth;
  if (Number.isFinite(entity?.vehicleWidth)) return entity.vehicleWidth / 2;
  return fallback;
}

function getEntityHalfLength(entity, fallback = 2) {
  if (Number.isFinite(entity?.halfLength)) return entity.halfLength;
  if (Number.isFinite(entity?.vehicleLength)) return entity.vehicleLength / 2;
  return fallback;
}

function getEntityLane(entity) {
  return Number.isFinite(entity?.lane) ? entity.lane :
    Number.isFinite(entity?.lateral) ? entity.lateral : 0;
}

function overlapsLongitudinalRange(entity, warningZ, range) {
  if (!Number.isFinite(entity?.z)) return false;
  const start = warningZ + range.start;
  const end = warningZ + range.end;
  const halfLength = getEntityHalfLength(entity);
  return entity.z + halfLength >= start && entity.z - halfLength <= end;
}

function entityFitsDeck(entity, centerX, deckWidth, tolerance = 0) {
  return Math.abs(getEntityLane(entity) - centerX) +
    getEntityHalfWidth(entity) <= deckWidth / 2 + tolerance;
}

function entityIntersectsRock(entity, data, warningZ) {
  if (!Number.isFinite(entity?.z)) return false;
  const lane = getEntityLane(entity);
  const halfWidth = getEntityHalfWidth(entity);
  const halfLength = getEntityHalfLength(entity);

  for (const rock of data.obstacles) {
    const rockZ = warningZ + rock.z;
    if (entity.z + halfLength < rockZ - rock.radius ||
        entity.z - halfLength > rockZ + rock.radius) continue;
    if (Math.abs(lane - rock.x) <= halfWidth + rock.radius) return true;
  }
  return false;
}

function entityBlocksClearPath(entity, data, warningZ) {
  if (!Number.isFinite(entity?.z)) return false;
  const localZ = entity.z - warningZ;
  const halfLength = getEntityHalfLength(entity);
  if (localZ + halfLength < data.hazardStartZ ||
      localZ - halfLength > data.hazardEndZ) return false;
  const sampleZ = Math.max(data.hazardStartZ, Math.min(data.hazardEndZ, localZ));
  const clearCenter = sampleClearPathCenter(data.clearPathPoints, sampleZ);
  return Math.abs(getEntityLane(entity) - clearCenter) <=
    data.clearWidth / 2 + getEntityHalfWidth(entity);
}

function entityConflictsWithPiece(entity, piece, includeClearPathBlockage = false) {
  const data = piece.data;
  const warningZ = piece.warningZ;
  if (!Number.isFinite(entity?.z)) return false;

  if (piece.type === 'rockField') {
    return entityIntersectsRock(entity, data, warningZ) ||
      (includeClearPathBlockage &&
        entityBlocksClearPath(entity, data, warningZ));
  }

  if (piece.type === 'narrowBridge') {
    const range = { start: data.bridgeStartZ, end: data.bridgeEndZ };
    if (!overlapsLongitudinalRange(entity, warningZ, range)) return false;
    // Debris on the narrow deck blocks its only route. Vehicles are safe when
    // their footprint can stay on the deck within the arcade edge tolerance.
    if (includeClearPathBlockage) return true;
    return !entityFitsDeck(entity, data.centerX, data.bridgeWidth, 0.7);
  }

  if (piece.type === 'washedOutRoad') {
    const gap = { start: data.gapStartZ, end: data.gapEndZ };
    if (!overlapsLongitudinalRange(entity, warningZ, gap)) return false;
    const onSideBridge = entityFitsDeck(
      entity, data.sideBridgeCenterX, data.sideBridgeWidth
    );
    return includeClearPathBlockage ? onSideBridge : !onSideBridge;
  }

  // A required-jump gap is not a ground route. NPCs are destroyed if they
  // enter it; debris can still invalidate the scheduled piece before approach.
  return (data.gaps || []).some(gap =>
    overlapsLongitudinalRange(entity, warningZ, {
      start: gap.startZ,
      end: gap.endZ
    })
  );
}

function hasDebrisConflict(piece, debris) {
  for (const object of [
    ...(debris?.warnings || []),
    ...(debris?.hazards || [])
  ]) {
    if (!object || object.bumpJumpActive === false ||
        object.bumpJumpDestroyed || object.bumpJumpCleared) continue;
    if (entityConflictsWithPiece(object, piece, true)) return true;
  }
  return false;
}

function destroyEnemyAtRoadHazard(enemy, piece) {
  if (!enemy?.bumpJumpActive || enemy.bumpJumpDestroyed ||
      enemy.vehicleType === 'semi') return false;
  if (!entityConflictsWithPiece(enemy, piece, false)) return false;
  enemy.bumpJumpDestructionCause = 'road-piece-hazard';
  enemy.bumpJumpDestroyed = true;
  enemy.bumpJumpActive = false;
  enemy.bumpJumpRoadHazardDestroyed = true;
  if (enemy.model) enemy.model.visible = false;
  return true;
}

function getMarkerRanges(data) {
  if (Array.isArray(data.markerRanges)) return data.markerRanges;
  if (Number.isFinite(data.hazardStartZ) &&
      Number.isFinite(data.hazardEndZ)) {
    return [{ start: data.hazardStartZ, end: data.hazardEndZ }];
  }
  return [];
}

export class BumpJumpRoadSystem {
  constructor(scene) {
    this.scene = scene;
    this.resetState();
  }

  resetState() {
    this.metrics = null;
    this.random = null;
    this.seed = 1;
    this.environmentIndex = 0;
    this.theme = 'default';
    this.pieces = [];
    this.pathZones = [];
    this.history = [];
    this.previewComplete = false;
    this.pathZonesDirty = false;
    this.stageFourEntry = 0;
    this.nextWarningZ = Infinity;
    this.lastPlanned = null;
    this.lastOccurrenceByType = new Map();
  }

  reset(seed = 1, environmentIndex = 0) {
    this.clear();
    this.resetState();
    this.seed = (Number(seed) >>> 0) || 1;
    this.environmentIndex = Number.isInteger(environmentIndex) ? environmentIndex : 0;
    this.theme = this.environmentIndex === 3 ? 'city' : 'default';
    setBumpJumpMountainPath(this.seed, this.environmentIndex === 2);
    this.random = createSeededRandom(this.seed);
    this.metrics = getBumpJumpRoadRuntimeMetrics();

    const stageFour = CONFIG.BUMP_JUMP.LEVELS.find(
      level => level.id === 'stage-4'
    );
    if (!stageFour) return this.pathZones;

    // Begin scheduling at the Stage 4 difficulty-progress boundary.
    // Hazard variety and spacing now follow the live difficulty tier normally.
    this.stageFourEntry = this.metrics.vMax *
      CONFIG.BUMP_JUMP.DIFFICULTY_MAX_SECONDS * stageFour.startProgress;
    const tier = getRoadHazardTier(difficultyStageAt(this.stageFourEntry));
    if (!tier) return this.pathZones;

    const initialSpacing = uniformBetween(
      this.random,
      tier.minSpacingMultiplier * this.metrics.u,
      tier.maxSpacingMultiplier * this.metrics.u
    );
    this.nextWarningZ = alignUp(
      this.stageFourEntry + initialSpacing,
      CONFIG.ROAD.SEGMENT_LENGTH
    );
    this.planAhead(0);
    return this.pathZones;
  }

  createPiece(type) {
    const options = {
      metrics: this.metrics,
      random: this.random,
      roadWidth: CONFIG.ROAD.WIDTH,
      carWidth: CONFIG.TIME.CAR_WIDTH,
      laneWidth: Math.abs(CONFIG.TRAFFIC.LANES[1] - CONFIG.TRAFFIC.LANES[0]),
      theme: this.theme
    };
    if (type === 'rockField') return createRockFieldPiece(options);
    if (type === 'narrowBridge') return createNarrowBridgePiece(options);
    if (type === 'washedOutRoad') return createWashedOutRoadPiece(options);
    if (type === 'washedOutBridge') return createWashedOutBridgePiece(options);
    if (type === 'linkedBridgeJumps') return createLinkedBridgeJumpsPiece(options);
    return null;
  }

  canSchedule(type, data, warningZ, tier) {
    const markerRanges = getMarkerRanges(data);
    if (markerRanges.some(range =>
      intersectsMileMarker(warningZ + range.start, warningZ + range.end)
    )) return false;

    const windowStart = warningZ - this.metrics.rollingWindow;
    const recent = this.history.filter(item => item.warningZ >= windowStart);
    const existingHazardLength = recent.reduce((sum, item) =>
      sum + item.hazardLength, 0
    );
    if (existingHazardLength + data.hazardLength >
        this.metrics.rollingWindow * tier.maxRollingShare) return false;

    const jumpWindowStart = warningZ - this.metrics.jumpCountWindow;
    const recentJumps = this.history.filter(item =>
      item.warningZ >= jumpWindowStart
    ).reduce((sum, item) => sum + item.jumpCount, 0);
    if (recentJumps + (data.jumpCount || 0) > 2) return false;

    const eventWindowStart = warningZ - this.metrics.requiredJumpEventWindow;
    const recentRequiredEvents = this.history.filter(item =>
      item.warningZ >= eventWindowStart
    ).reduce((sum, item) => sum + item.requiredJumpEvents, 0);
    if (recentRequiredEvents + (data.requiredJumpEvents || 0) > 1) return false;

    const previous = this.history[this.history.length - 1];
    if (data.jumpCount > 0 && previous?.jumpCount > 0 &&
        previous.type === type && type !== 'linkedBridgeJumps') {
      return false;
    }
    return true;
  }

  getCandidateWarningZ(type, tier) {
    let warningZ = this.nextWarningZ;
    if (this.lastPlanned) {
      const transition = transitionSpacingMultiplier(
        this.lastPlanned.type, type
      ) * this.metrics.u;
      warningZ = Math.max(
        warningZ,
        this.lastPlanned.zoneEndZ + transition
      );
    }
    const lastSameType = this.lastOccurrenceByType.get(type);
    if (Number.isFinite(lastSameType)) {
      const cooldown = tier.cooldownMultipliers[type] * this.metrics.u;
      warningZ = Math.max(warningZ, lastSameType + cooldown);
    }
    return alignUp(warningZ, CONFIG.ROAD.SEGMENT_LENGTH);
  }

  addPiece(type, warningZ, group) {
    const data = group.userData.roadPiece;
    const zoneEndZ = warningZ + data.zoneEndZ;
    const centerX = roadXBase(warningZ);
    const centerY = roadY(warningZ);
    group.position.set(
      centerX,
      centerY + CONFIG.ROAD.SURFACE_HALF_THICKNESS,
      warningZ
    );
    group.frustumCulled = false;
    this.scene.add(group);

    const zone = {
      warningZ,
      zoneEndZ,
      centerX,
      centerY,
      transitionLength: 5 * this.metrics.u,
      replaceRoadSurface: false,
      replaceSurfaceRanges: data.replaceSurfaceRanges || [],
      openRoadRanges: data.openRoadRanges || [],
      openEdgeRanges: data.openEdgeRanges || []
    };
    const piece = {
      type,
      warningZ,
      zoneEndZ,
      hazardStartZ: warningZ + data.hazardStartZ,
      hazardEndZ: warningZ + data.hazardEndZ,
      group,
      data,
      zone,
      suppressed: false,
      committed: false
    };
    this.pieces.push(piece);
    this.pathZones.push(zone);
    this.history.push({
      type,
      warningZ,
      zoneEndZ,
      hazardLength: data.hazardLength,
      jumpCount: data.jumpCount || 0,
      requiredJumpEvents: data.requiredJumpEvents || 0
    });
    this.lastPlanned = piece;
    this.lastOccurrenceByType.set(type, warningZ);
    this.previewComplete = true;
    this.pathZonesDirty = true;
    return piece;
  }

  planAhead(distance) {
    if (!this.metrics || !this.random || !Number.isFinite(this.stageFourEntry)) return;
    const lookAhead = HAZARD_LOOKAHEAD_MULTIPLIER * this.metrics.u;
    const targetZ = Math.max(
      this.stageFourEntry + lookAhead,
      distance + lookAhead
    );
    let guard = 0;

    while (this.nextWarningZ <= targetZ && guard++ < 32) {
      const stage = difficultyStageAt(this.nextWarningZ);
      const tier = getRoadHazardTier(stage);
      if (!tier) break;
      let warningZ = this.nextWarningZ;
      const excluded = new Set();
      let placed = false;

      for (let attempt = 0; attempt < 5; attempt++) {
        const type = chooseWeightedHazard(this.random, tier.weights, excluded);
        if (!type) break;
        warningZ = this.getCandidateWarningZ(type, tier);
        const group = this.createPiece(type);
        if (!group) {
          excluded.add(type);
          continue;
        }
        const data = group.userData.roadPiece;
        if (!this.canSchedule(type, data, warningZ, tier)) {
          disposePiece(group);
          excluded.add(type);
          continue;
        }

        const piece = this.addPiece(type, warningZ, group);
        const nextStage = difficultyStageAt(piece.zoneEndZ);
        const nextTier = getRoadHazardTier(nextStage) || tier;
        const spacing = uniformBetween(
          this.random,
          nextTier.minSpacingMultiplier * this.metrics.u,
          nextTier.maxSpacingMultiplier * this.metrics.u
        );
        this.nextWarningZ = alignUp(
          piece.zoneEndZ + spacing,
          CONFIG.ROAD.SEGMENT_LENGTH
        );
        placed = true;
        break;
      }

      if (!placed) {
        // An invalid layout after five attempts deliberately becomes open road.
        const skipTier = getRoadHazardTier(difficultyStageAt(warningZ)) || tier;
        this.nextWarningZ = alignUp(
          warningZ + skipTier.minSpacingMultiplier * this.metrics.u,
          CONFIG.ROAD.SEGMENT_LENGTH
        );
      }
    }

    const historyCutoff = this.nextWarningZ - this.metrics.rollingWindow;
    this.history = this.history.filter(item => item.warningZ >= historyCutoff);
  }

  removePassedPieces(distance) {
    let changed = false;
    for (let i = this.pieces.length - 1; i >= 0; i--) {
      const piece = this.pieces[i];
      if (piece.zoneEndZ + piece.zone.transitionLength >= distance - 500) continue;
      disposePiece(piece.group);
      this.pieces.splice(i, 1);
      const zoneIndex = this.pathZones.indexOf(piece.zone);
      if (zoneIndex >= 0) this.pathZones.splice(zoneIndex, 1);
      changed = true;
    }
    if (changed) this.pathZonesDirty = true;
  }

  suppressPiece(piece) {
    piece.suppressed = true;
    piece.data.warningGroup.visible = false;
    for (const decoration of piece.data.decorations || []) {
      decoration.visible = false;
    }
    // For a deck replacement or a road opening, restoring asphalt is safer
    // than leaving a missing section when active traffic/debris blocks it.
    piece.zone.replaceSurfaceRanges = [];
    piece.zone.openRoadRanges = [];
    piece.zone.openEdgeRanges = [];
    this.pathZonesDirty = true;
  }

  update({
    distance,
    previousDistance = distance,
    lateral,
    previousLateral = lateral,
    jumpHeight = 0,
    jumping = false,
    playerHalfLength = CONFIG.TRAFFIC.COLLISION_DISTANCE / 2,
    playerHalfWidth = CONFIG.CAR.BODY_HALF_WIDTH,
    enemies = [],
    debris = null
  } = {}) {
    this.planAhead(distance);
    this.removePassedPieces(distance);
    for (const piece of this.pieces) {
      if (!piece.suppressed) {
        // Pursuing cars and trucks must navigate the designed route or be
        // destroyed on contact. An NPC can never replace a hazard with asphalt.
        for (const enemy of enemies || []) {
          destroyEnemyAtRoadHazard(enemy, piece);
        }
        // Debris may still invalidate a route; road vehicles no longer do.
        if (distance < piece.hazardStartZ + playerHalfLength &&
            hasDebrisConflict(piece, debris)) {
          this.suppressPiece(piece);
        }
      }
      if (piece.suppressed || distance < piece.hazardStartZ ||
          distance > piece.hazardEndZ + playerHalfLength) continue;

      const minZ = Math.min(previousDistance, distance) - playerHalfLength;
      const maxZ = Math.max(previousDistance, distance) + playerHalfLength;
      const minLateral = Math.min(previousLateral, lateral) - playerHalfWidth;
      const maxLateral = Math.max(previousLateral, lateral) + playerHalfWidth;
      const intersects = (range, warningZ = piece.warningZ) =>
        minZ <= warningZ + range.end && maxZ >= warningZ + range.start;

      if (piece.type === 'rockField') {
        for (const rock of piece.data.obstacles) {
          const rockZ = piece.warningZ + rock.z;
          if (rockZ + rock.radius < minZ || rockZ - rock.radius > maxZ) continue;
          if (rock.x + rock.radius < minLateral ||
              rock.x - rock.radius > maxLateral) continue;
          const rockTop = rock.radius * rock.heightScale * 2 + 0.04;
          if (jumpHeight < rockTop) {
            return { collision: true, reason: 'ROAD HAZARD', hazard: piece.type };
          }
        }
        continue;
      }

      if (piece.type === 'narrowBridge' &&
          intersects({
            start: piece.data.bridgeStartZ,
            end: piece.data.bridgeEndZ
          })) {
        const deckHalf = piece.data.bridgeWidth / 2 + 0.4;
        if (minLateral < piece.data.centerX - deckHalf ||
            maxLateral > piece.data.centerX + deckHalf) {
          return { collision: true, reason: 'ROAD HAZARD', hazard: piece.type };
        }
        continue;
      }

      const gaps = piece.data.gaps || [{
        startZ: piece.data.gapStartZ,
        endZ: piece.data.gapEndZ
      }];
      for (const gap of gaps) {
        if (!intersects({ start: gap.startZ, end: gap.endZ })) continue;
        if (piece.type === 'washedOutRoad') {
          const deckMin = piece.data.sideBridgeCenterX -
            piece.data.sideBridgeWidth / 2;
          const deckMax = piece.data.sideBridgeCenterX +
            piece.data.sideBridgeWidth / 2;
          if (minLateral >= deckMin && maxLateral <= deckMax) continue;
        }
        if (jumping && jumpHeight >= 0.75) continue;
        return { collision: true, reason: 'ROAD HAZARD', hazard: piece.type };
      }
    }

    return { collision: false, reason: null, hazard: null };
  }

  getPathZones() {
    return this.pathZones;
  }

  getNpcHazards() {
    return this.pieces.filter(piece => !piece.suppressed);
  }

  clear() {
    for (const piece of this.pieces || []) disposePiece(piece.group);
    clearBumpJumpMountainPath();
    setBumpJumpRoadPathZones([]);
    this.resetState();
  }
}
