import * as THREE from '../../vendor/three.module.js';
import { CONFIG } from '../config.js';
import { roadXBase, roadYBase } from '../track.js';
import {
  createSeededRandom,
  deriveRoadRuntimeMetrics,
  getRoadHazardTier
} from './RoadHazardPlanner.js';
import { createRockFieldPiece, sampleClearPathCenter } from './RoadPieces.js';

const alignUp = (value, interval) => Math.ceil(value / interval - 1e-10) * interval;

// TEMPORARY LIVE-TEST OVERRIDE. Remove after visual/gameplay verification to
// restore the production Stage 5 trigger. The short field sits late in mile 2;
// its hazard finishes before mile 3, with the remaining straight runout beyond it.
const TEMPORARY_ROCK_FIELD_TEST_MILE = 2;
const TEMPORARY_ROCK_FIELD_TEST_PROGRESS = 0.68;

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

function entityIntersectsRock(entity, data, warningZ) {
  if (!Number.isFinite(entity?.z)) return false;
  const lane = Number.isFinite(entity.lane) ? entity.lane :
    Number.isFinite(entity.lateral) ? entity.lateral : 0;
  const halfWidth = Number.isFinite(entity.halfWidth) ? entity.halfWidth :
    Number.isFinite(entity.vehicleWidth) ? entity.vehicleWidth / 2 : 1.4;
  const halfLength = Number.isFinite(entity.halfLength) ? entity.halfLength :
    Number.isFinite(entity.vehicleLength) ? entity.vehicleLength / 2 : 2;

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
  const lane = Number.isFinite(entity.lane) ? entity.lane :
    Number.isFinite(entity.lateral) ? entity.lateral : 0;
  const halfWidth = Number.isFinite(entity.halfWidth) ? entity.halfWidth :
    Number.isFinite(entity.vehicleWidth) ? entity.vehicleWidth / 2 : 1.0;
  const halfLength = Number.isFinite(entity.halfLength) ? entity.halfLength :
    Number.isFinite(entity.vehicleLength) ? entity.vehicleLength / 2 : 2;
  const localZ = entity.z - warningZ;
  if (localZ + halfLength < data.hazardStartZ ||
      localZ - halfLength > data.hazardEndZ) return false;
  const sampleZ = Math.max(data.hazardStartZ, Math.min(data.hazardEndZ, localZ));
  const clearCenter = sampleClearPathCenter(data.clearPathPoints, sampleZ);
  return Math.abs(lane - clearCenter) <= data.clearWidth / 2 + halfWidth;
}

function hasRoadConflict(piece, warningZ, enemies, debris) {
  const data = piece.userData.roadPiece;
  for (const enemy of enemies || []) {
    if (!enemy?.bumpJumpActive || enemy.bumpJumpDestroyed) continue;
    // Pursuers may share the player's distance while staying in the field's
    // clear corridor. Suppress only when their current footprint overlaps rock.
    if (entityIntersectsRock(enemy, data, warningZ)) return true;
  }
  for (const object of [
    ...(debris?.warnings || []),
    ...(debris?.hazards || [])
  ]) {
    if (!object || object.bumpJumpActive === false ||
        object.bumpJumpDestroyed || object.bumpJumpCleared) continue;
    // Existing debris is a conflict either when it overlaps a boulder or when
    // it occupies the only clear driving corridor.
    if (entityIntersectsRock(object, data, warningZ) ||
        entityBlocksClearPath(object, data, warningZ)) return true;
  }
  return false;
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
    this.pieces = [];
    this.pathZones = [];
    this.previewComplete = false;
  }

  reset(seed = 1) {
    this.clear();
    this.resetState();
    this.seed = (Number(seed) >>> 0) || 1;
    this.random = createSeededRandom(this.seed);
    this.metrics = getBumpJumpRoadRuntimeMetrics();

    // TEMPORARY TEST: retain Stage 5 rock dimensions and use the minimum valid
    // field length. Place it late in mile 2 so the mile-2 semi clears the hazard
    // before the player reaches it; mile 3 then falls in the open runout.
    const tier = getRoadHazardTier(5);
    if (!tier) return this.pathZones;
    const segmentLength = CONFIG.ROAD.SEGMENT_LENGTH;
    const warningZ = alignUp(
      (TEMPORARY_ROCK_FIELD_TEST_MILE + TEMPORARY_ROCK_FIELD_TEST_PROGRESS) *
        CONFIG.GAME.GAME_UNITS_PER_MILE,
      segmentLength
    );

    // Five redraws are permitted. A rejected layout falls back to open road.
    for (let attempt = 0; attempt < 5; attempt++) {
      const piece = createRockFieldPiece({
        metrics: this.metrics,
        random: this.random,
        length: this.metrics.rockMinLength,
        roadWidth: CONFIG.ROAD.WIDTH,
        carWidth: CONFIG.TIME.CAR_WIDTH,
        laneWidth: Math.abs(CONFIG.TRAFFIC.LANES[1] - CONFIG.TRAFFIC.LANES[0])
      });
      const data = piece.userData.roadPiece;
      const zoneEndZ = warningZ + data.zoneEndZ;
      const hazardStartZ = warningZ + data.hazardStartZ;
      const hazardEndZ = warningZ + data.hazardEndZ;
      if (intersectsMileMarker(hazardStartZ, hazardEndZ)) {
        disposePiece(piece);
        continue;
      }

      const centerX = roadXBase(warningZ);
      const centerY = roadYBase(warningZ);
      piece.position.set(
        centerX,
        centerY + CONFIG.ROAD.SURFACE_HALF_THICKNESS,
        warningZ
      );
      piece.frustumCulled = false;
      this.scene.add(piece);

      const zone = {
        warningZ,
        zoneEndZ,
        centerX,
        centerY,
        transitionLength: 5 * this.metrics.u,
        replaceRoadSurface: false,
        openEdgeRanges: []
      };
      this.pieces.push({
        type: 'rockField',
        warningZ,
        zoneEndZ,
        hazardStartZ: warningZ + data.hazardStartZ,
        hazardEndZ: warningZ + data.hazardEndZ,
        group: piece,
        data,
        suppressed: false,
        committed: false
      });
      this.pathZones.push(zone);
      this.previewComplete = true;
      break;
    }

    return this.pathZones;
  }

  update({
    distance,
    previousDistance = distance,
    lateral,
    previousLateral = lateral,
    jumpHeight = 0,
    enemies = [],
    debris = null
  } = {}) {
    const playerHalfLength = CONFIG.TRAFFIC.COLLISION_DISTANCE / 2;
    const playerHalfWidth = CONFIG.CAR.BODY_HALF_WIDTH;

    for (const piece of this.pieces) {
      if (!piece.suppressed && distance < piece.hazardStartZ + playerHalfLength) {
        if (hasRoadConflict(piece.group, piece.warningZ, enemies, debris)) {
          piece.suppressed = true;
          piece.data.warningGroup.visible = false;
          if (piece.data.obstacleMesh) piece.data.obstacleMesh.visible = false;
          piece.data.clearGuides.visible = false;
        }
      }
      if (piece.suppressed || distance < piece.hazardStartZ ||
          distance > piece.hazardEndZ + playerHalfLength) continue;

      const minZ = Math.min(previousDistance, distance) - playerHalfLength;
      const maxZ = Math.max(previousDistance, distance) + playerHalfLength;
      const minLateral = Math.min(previousLateral, lateral) - playerHalfWidth;
      const maxLateral = Math.max(previousLateral, lateral) + playerHalfWidth;
      for (const rock of piece.data.obstacles) {
        const rockZ = piece.warningZ + rock.z;
        if (rockZ + rock.radius < minZ || rockZ - rock.radius > maxZ) continue;
        if (rock.x + rock.radius < minLateral ||
            rock.x - rock.radius > maxLateral) continue;

        // The jump's existing vertical motion can clear the low-poly boulders.
        const rockTop = rock.radius * rock.heightScale * 2 + 0.04;
        if (jumpHeight < rockTop) {
          return { collision: true, reason: 'ROAD HAZARD', hazard: piece.type };
        }
      }
    }

    return { collision: false, reason: null, hazard: null };
  }

  getPathZones() {
    return this.pathZones;
  }

  clear() {
    for (const piece of this.pieces || []) disposePiece(piece.group);
    this.resetState();
  }
}
