import { WorldFieldSampler } from './WorldFieldSampler.js';
import { fitWorldRoadVerticalAlignment } from './WorldRoadVerticalAlignment.js';
import { calculateClothoidTangentSetback, fitCurvatureBoundedPolyline } from './WorldRouteGeometry.js';
import { getGeographicRegion } from './GeographicRegionCatalog.js';
import { createWorldRouteAvoidanceIndex } from './WorldRouteAvoidanceIndex.js';
import { measureWorldRouteSelfIntersections } from './WorldRouteQualityAudit.js';
import { deriveWorldSeed, normalizeWorldSeed } from './WorldSeed.js';
import { validateWorldRoutePlannerConfig } from './WorldRoutePlannerContracts.js';
import { WORLD_GEOLOGY_IDS, WORLD_REGION_IDS } from './WorldSchema.js';

const WORLD_ROUTE_SEARCH_DATA = new WeakMap();
const DIRECTIONS = Object.freeze([
  [-1, -1], [0, -1], [1, -1],
  [-1, 0],             [1, 0],
  [-1, 1],  [0, 1],   [1, 1]
]);
const OPPOSITE_DIRECTION_INDEX = Object.freeze([7, 6, 5, 4, 3, 2, 1, 0]);
const MAXIMUM_SHORTCUT_NODE_SPAN = 12;
const SIMPLIFICATION_NODE_SPANS = Object.freeze([1, 2, 3, 4, 6, 8, 12, 16, 20, 24, 32, 48]);
const MINIMUM_PORTAL_HEADING_DOT = Math.SQRT1_2; // Maximum 45-degree portal mismatch before blending.

export function calculateWorldRouteTurnPenalty(previousDirectionIndex, nextDirectionIndex, distanceMeters, weight) {
  if (!Number.isInteger(previousDirectionIndex) || previousDirectionIndex < 0 || previousDirectionIndex >= DIRECTIONS.length ||
      !Number.isInteger(nextDirectionIndex) || nextDirectionIndex < 0 || nextDirectionIndex >= DIRECTIONS.length) {
    throw new RangeError('Turn penalty direction indices must reference valid grid directions.');
  }
  if (!Number.isFinite(distanceMeters) || distanceMeters < 0 ||
      !Number.isFinite(weight) || weight < 0 || weight > 2) {
    throw new RangeError('Turn penalty distance and weight must be finite and non-negative, with weight no greater than two.');
  }
  const [previousDx, previousDz] = DIRECTIONS[previousDirectionIndex];
  const [nextDx, nextDz] = DIRECTIONS[nextDirectionIndex];
  const directionDot = Math.max(-1, Math.min(1,
    (previousDx * nextDx + previousDz * nextDz) /
    (Math.hypot(previousDx, previousDz) * Math.hypot(nextDx, nextDz))
  ));
  return distanceMeters * weight * (1 - directionDot);
}

export class WorldRoutePlanningError extends Error {
  constructor(code, message, details = {}) {
    super(message);
    this.name = 'WorldRoutePlanningError';
    this.code = code;
    this.details = Object.freeze({ ...details });
  }
}

class MinHeap {
  constructor(initialCapacity = 1024) {
    this.indices = new Int32Array(initialCapacity);
    this.priorities = new Float64Array(initialCapacity);
    this.count = 0;
  }
  get size() { return this.count; }
  grow() {
    const capacity = this.indices.length * 2;
    const indices = new Int32Array(capacity);
    const priorities = new Float64Array(capacity);
    indices.set(this.indices);
    priorities.set(this.priorities);
    this.indices = indices;
    this.priorities = priorities;
  }
  push(nodeIndex, priority) {
    if (this.count === this.indices.length) this.grow();
    let index = this.count++;
    while (index > 0) {
      const parent = (index - 1) >> 1;
      if (this.priorities[parent] <= priority) break;
      this.indices[index] = this.indices[parent];
      this.priorities[index] = this.priorities[parent];
      index = parent;
    }
    this.indices[index] = nodeIndex;
    this.priorities[index] = priority;
  }
  pop() {
    if (this.count === 0) return -1;
    const first = this.indices[0];
    const lastIndex = --this.count;
    if (lastIndex > 0) {
      const lastNode = this.indices[lastIndex];
      const lastPriority = this.priorities[lastIndex];
      let index = 0;
      while (true) {
        const left = index * 2 + 1;
        const right = left + 1;
        if (left >= lastIndex) break;
        let child = left;
        if (right < lastIndex && this.priorities[right] < this.priorities[left]) child = right;
        if (this.priorities[child] >= lastPriority) break;
        this.indices[index] = this.indices[child];
        this.priorities[index] = this.priorities[child];
        index = child;
      }
      this.indices[index] = lastNode;
      this.priorities[index] = lastPriority;
    }
    return first;
  }
}

function finitePoint(point, label) {
  if (!point || !Number.isFinite(point.x) || !Number.isFinite(point.z)) {
    throw new TypeError(label + ' must contain finite world x and z coordinates.');
  }
}

function regionIndex(regionId) {
  if (regionId === null || regionId === undefined) return -1;
  const index = WORLD_REGION_IDS.indexOf(regionId);
  if (index < 0) throw new RangeError('Unknown world core region: ' + regionId + '.');
  return index;
}

function createViaRegionProfile(regionId) {
  const macroIndex = WORLD_REGION_IDS.indexOf(regionId);
  if (macroIndex >= 0) {
    return Object.freeze({
      id: regionId,
      affinities: Object.freeze([{ index: macroIndex, weight: 1 }]),
      minimumElevationMeters: -Infinity,
      maximumElevationMeters: Infinity
    });
  }
  const geographicRegion = getGeographicRegion(regionId);
  if (!geographicRegion) throw new RangeError('Unknown geographic via region: ' + regionId + '.');
  const affinities = Object.entries(geographicRegion.environmentAffinity).map(([id, weight]) =>
    Object.freeze({ index: regionIndex(id), weight })
  );
  return Object.freeze({
    id: regionId,
    affinities: Object.freeze(affinities),
    minimumElevationMeters: geographicRegion.elevationMeters[0],
    maximumElevationMeters: geographicRegion.elevationMeters[1]
  });
}

function createViaContext(start, end, fromRegionId, toRegionId, intermediateRegions) {
  if (!intermediateRegions.length) return null;
  const profiles = [fromRegionId, ...intermediateRegions, toRegionId].map(createViaRegionProfile);
  const dx = end.x - start.x;
  const dz = end.z - start.z;
  const lengthSquared = dx * dx + dz * dz;
  if (lengthSquared < 1e-8) throw new RangeError('Via-constrained corridor portals must be distinct.');
  return Object.freeze({
    startX: start.x,
    startZ: start.z,
    deltaX: dx,
    deltaZ: dz,
    lengthSquared,
    profiles: Object.freeze(profiles)
  });
}

function viaRegionAffinityAtNode(data, nodeIndex, profile) {
  const offset = nodeIndex * WORLD_REGION_IDS.length;
  let affinity = 0;
  for (const item of profile.affinities) {
    affinity += data.regionWeights[offset + item.index] * item.weight;
  }
  const elevation = data.elevations[nodeIndex];
  const elevationDistance = elevation < profile.minimumElevationMeters
    ? profile.minimumElevationMeters - elevation
    : elevation > profile.maximumElevationMeters
      ? elevation - profile.maximumElevationMeters
      : 0;
  const elevationFit = Number.isFinite(elevationDistance)
    ? Math.max(0, 1 - elevationDistance / 800)
    : 1;
  return affinity * elevationFit;
}

function viaAffinityAtNode(data, nodeIndex, context) {
  if (!context) return 1;
  const column = nodeColumn(data, nodeIndex);
  const row = nodeRow(data, nodeIndex);
  const x = nodeX(data, column);
  const z = nodeZ(data, row);
  const progress = Math.max(0, Math.min(1,
    ((x - context.startX) * context.deltaX + (z - context.startZ) * context.deltaZ) /
    context.lengthSquared
  )) * (context.profiles.length - 1);
  const firstIndex = Math.min(context.profiles.length - 1, Math.floor(progress));
  const secondIndex = Math.min(context.profiles.length - 1, firstIndex + 1);
  const blend = progress - firstIndex;
  const firstAffinity = viaRegionAffinityAtNode(data, nodeIndex, context.profiles[firstIndex]);
  const secondAffinity = viaRegionAffinityAtNode(data, nodeIndex, context.profiles[secondIndex]);
  return firstAffinity + (secondAffinity - firstAffinity) * blend;
}

function measureViaIntentPathAffinity(data, indices, context) {
  if (!context) return null;
  let total = 0;
  let minimum = Infinity;
  for (const index of indices) {
    const affinity = viaAffinityAtNode(data, index, context);
    total += affinity;
    minimum = Math.min(minimum, affinity);
  }
  return Object.freeze({
    sampleCount: indices.length,
    averageAffinity: indices.length ? total / indices.length : 0,
    minimumAffinity: Number.isFinite(minimum) ? minimum : 0
  });
}

function viaRegionAffinityAtFields(fields, profile) {
  let affinity = 0;
  for (const item of profile.affinities) {
    affinity += fields.regionWeights[item.index] * item.weight;
  }
  const elevationDistance = fields.elevationMeters < profile.minimumElevationMeters
    ? profile.minimumElevationMeters - fields.elevationMeters
    : fields.elevationMeters > profile.maximumElevationMeters
      ? fields.elevationMeters - profile.maximumElevationMeters
      : 0;
  const elevationFit = Number.isFinite(elevationDistance)
    ? Math.max(0, 1 - elevationDistance / 800)
    : 1;
  return affinity * elevationFit;
}

function viaAffinityAtPoint(data, x, z, context) {
  if (!context) return 1;
  const fields = data.sampler.sample(x, z, data.sampleScratch);
  const progress = Math.max(0, Math.min(1,
    ((x - context.startX) * context.deltaX + (z - context.startZ) * context.deltaZ) /
    context.lengthSquared
  )) * (context.profiles.length - 1);
  const firstIndex = Math.min(context.profiles.length - 1, Math.floor(progress));
  const secondIndex = Math.min(context.profiles.length - 1, firstIndex + 1);
  const blend = progress - firstIndex;
  const firstAffinity = viaRegionAffinityAtFields(fields, context.profiles[firstIndex]);
  const secondAffinity = viaRegionAffinityAtFields(fields, context.profiles[secondIndex]);
  return firstAffinity + (secondAffinity - firstAffinity) * blend;
}

function measureViaIntentPolylineAffinity(data, points, context, sampleSpacingMeters) {
  if (!context) return null;
  let total = 0;
  let minimum = Infinity;
  let sampleCount = 0;
  const addSample = (x, z) => {
    const affinity = viaAffinityAtPoint(data, x, z, context);
    total += affinity;
    minimum = Math.min(minimum, affinity);
    sampleCount++;
  };
  for (let index = 1; index < points.length; index++) {
    const a = points[index - 1], b = points[index];
    const distance = Math.hypot(b.x - a.x, b.z - a.z);
    const steps = Math.max(1, Math.ceil(distance / sampleSpacingMeters));
    for (let step = 0; step < steps; step++) {
      const t = step / steps;
      addSample(a.x + (b.x - a.x) * t, a.z + (b.z - a.z) * t);
    }
  }
  const last = points[points.length - 1];
  addSample(last.x, last.z);
  return Object.freeze({
    sampleCount,
    averageAffinity: sampleCount ? total / sampleCount : 0,
    minimumAffinity: Number.isFinite(minimum) ? minimum : 0
  });
}

function viaIntentShortcutFeasible(data, indices, anchor, candidate, context, start, end) {
  if (!context) return true;
  let sourceTotal = 0;
  let sourceMinimum = Infinity;
  let sourceCount = 0;
  for (let index = anchor; index <= candidate; index++) {
    const affinity = viaAffinityAtNode(data, indices[index], context);
    sourceTotal += affinity;
    sourceMinimum = Math.min(sourceMinimum, affinity);
    sourceCount++;
  }

  const distance = Math.hypot(end.x - start.x, end.z - start.z);
  const sampleStep = Math.min(
    data.config.planningCellSizeMeters * 0.25,
    data.config.routeSampleSpacingMeters * 0.5
  );
  const steps = Math.max(1, Math.ceil(distance / sampleStep));
  let candidateTotal = 0;
  let candidateMinimum = Infinity;
  for (let step = 0; step <= steps; step++) {
    const t = step / steps;
    const affinity = viaAffinityAtPoint(
      data,
      start.x + (end.x - start.x) * t,
      start.z + (end.z - start.z) * t,
      context
    );
    candidateTotal += affinity;
    candidateMinimum = Math.min(candidateMinimum, affinity);
  }
  const candidateAverage = candidateTotal / (steps + 1);
  const sourceAverage = sourceCount ? sourceTotal / sourceCount : 0;
  return candidateAverage >= sourceAverage - 0.08 &&
    candidateMinimum >= sourceMinimum - 0.15;
}

function isNodeValid(data, index, coreIndex = -1) {
  if (index < 0 || index >= data.count || data.traversable[index] === 0) return false;
  return coreIndex < 0 ||
    data.regionWeights[index * WORLD_REGION_IDS.length + coreIndex] >= data.config.minimumRegionWeight;
}

function sampleFieldsValid(fields, config, coreIndex = -1) {
  if (fields.landMask < config.minimumLandMask ||
      fields.roadSuitability < config.minimumRoadSuitability ||
      fields.slope > config.maximumTerrainSlope ||
      fields.waterDistanceMeters < config.minimumWaterClearanceMeters) return false;
  return coreIndex < 0 || fields.regionWeights[coreIndex] >= config.minimumRegionWeight;
}

function describeSampleFieldsFailure(fields, config, coreIndex = -1) {
  const failures = [];
  if (fields.landMask < config.minimumLandMask) {
    failures.push({ field: 'landMask', value: fields.landMask, minimum: config.minimumLandMask });
  }
  if (fields.roadSuitability < config.minimumRoadSuitability) {
    failures.push({ field: 'roadSuitability', value: fields.roadSuitability, minimum: config.minimumRoadSuitability });
  }
  if (fields.slope > config.maximumTerrainSlope) {
    failures.push({ field: 'slope', value: fields.slope, maximum: config.maximumTerrainSlope });
  }
  if (fields.waterDistanceMeters < config.minimumWaterClearanceMeters) {
    failures.push({
      field: 'waterDistanceMeters',
      value: fields.waterDistanceMeters,
      minimum: config.minimumWaterClearanceMeters
    });
  }
  const regionWeight = coreIndex < 0 ? null : fields.regionWeights[coreIndex];
  if (coreIndex >= 0 && regionWeight < config.minimumRegionWeight) {
    failures.push({ field: 'regionWeight', value: regionWeight, minimum: config.minimumRegionWeight });
  }
  return Object.freeze({
    failures: Object.freeze(failures),
    values: Object.freeze({
      landMask: fields.landMask,
      roadSuitability: fields.roadSuitability,
      slope: fields.slope,
      waterDistanceMeters: fields.waterDistanceMeters,
      regionWeight
    })
  });
}

function createGrid(world, config) {
  const bounds = world.bounds;
  const columns = Math.ceil(bounds.width / config.planningCellSizeMeters) + 1;
  const rows = Math.ceil(bounds.height / config.planningCellSizeMeters) + 1;
  const count = columns * rows;
  const elevations = new Float32Array(count);
  const slopes = new Float32Array(count);
  const landMasks = new Float32Array(count);
  const roadSuitability = new Float32Array(count);
  const waterDistances = new Float32Array(count);
  const roughness = new Float32Array(count);
  const temperatures = new Float32Array(count);
  const moistures = new Float32Array(count);
  const aridities = new Float32Array(count);
  const snowSuitabilities = new Float32Array(count);
  const regionWeights = new Float32Array(count * WORLD_REGION_IDS.length);
  const traversable = new Uint8Array(count);
  const sampleOut = {
    regionWeights: new Float32Array(WORLD_REGION_IDS.length),
    geologyWeights: new Float32Array(WORLD_GEOLOGY_IDS.length)
  };
  const sampler = new WorldFieldSampler(world);
  const sampleScratch = {
    regionWeights: new Float32Array(WORLD_REGION_IDS.length),
    geologyWeights: new Float32Array(WORLD_GEOLOGY_IDS.length)
  };
  let validNodeCount = 0;

  for (let row = 0; row < rows; row++) {
    const z = bounds.minZ + Math.min(row * config.planningCellSizeMeters, bounds.height);
    for (let column = 0; column < columns; column++) {
      const x = bounds.minX + Math.min(column * config.planningCellSizeMeters, bounds.width);
      const index = row * columns + column;
      const fields = sampler.sample(x, z, sampleOut);
      elevations[index] = fields.elevationMeters;
      slopes[index] = fields.slope;
      landMasks[index] = fields.landMask;
      roadSuitability[index] = fields.roadSuitability;
      waterDistances[index] = fields.waterDistanceMeters;
      roughness[index] = fields.terrainRoughness;
      temperatures[index] = fields.temperatureC;
      moistures[index] = fields.moisture;
      aridities[index] = fields.aridity;
      snowSuitabilities[index] = fields.snowSuitability;
      const weightOffset = index * WORLD_REGION_IDS.length;
      for (let region = 0; region < WORLD_REGION_IDS.length; region++) {
        regionWeights[weightOffset + region] = fields.regionWeights[region];
      }
      if (fields.landMask >= config.minimumLandMask &&
          fields.roadSuitability >= config.minimumRoadSuitability &&
          fields.slope <= config.maximumTerrainSlope &&
          fields.waterDistanceMeters >= config.minimumWaterClearanceMeters) {
        traversable[index] = 1;
        validNodeCount++;
      }
    }
  }

  return {
    world,
    config,
    sampler,
    bounds,
    columns,
    rows,
    count,
    validNodeCount,
    elevations,
    slopes,
    landMasks,
    roadSuitability,
    waterDistances,
    roughness,
    temperatures,
    moistures,
    aridities,
    snowSuitabilities,
    regionWeights,
    traversable,
    sampleScratch,
    edgeStartScratch: { x: 0, z: 0 },
    edgeEndScratch: { x: 0, z: 0 },
    edgeValidityByCore: new Map(),
    // Connector avoidance indexes are short-lived; weak keys let each index and its edge cache be collected together.
    edgeValidityByAvoidance: new WeakMap()
  };
}

function nodeX(data, column) {
  return data.bounds.minX + Math.min(column * data.config.planningCellSizeMeters, data.bounds.width);
}
function nodeZ(data, row) {
  return data.bounds.minZ + Math.min(row * data.config.planningCellSizeMeters, data.bounds.height);
}
function nodeColumn(data, index) { return index % data.columns; }
function nodeRow(data, index) { return Math.floor(index / data.columns); }

function nearestValidNode(data, point, coreIndex) {
  const approximateColumn = Math.max(0, Math.min(data.columns - 1,
    Math.round((point.x - data.bounds.minX) / data.config.planningCellSizeMeters)));
  const approximateRow = Math.max(0, Math.min(data.rows - 1,
    Math.round((point.z - data.bounds.minZ) / data.config.planningCellSizeMeters)));
  let bestIndex = -1;
  let bestDistance = Infinity;
  const radius = 8;
  for (let ring = 0; ring <= radius; ring++) {
    for (let dz = -ring; dz <= ring; dz++) {
      for (let dx = -ring; dx <= ring; dx++) {
        if (Math.max(Math.abs(dx), Math.abs(dz)) !== ring) continue;
        const column = approximateColumn + dx;
        const row = approximateRow + dz;
        if (column < 0 || column >= data.columns || row < 0 || row >= data.rows) continue;
        const index = row * data.columns + column;
        if (!isNodeValid(data, index, coreIndex)) continue;
        const distance = Math.hypot(nodeX(data, column) - point.x, nodeZ(data, row) - point.z);
        if (distance < bestDistance) { bestDistance = distance; bestIndex = index; }
      }
    }
    if (bestIndex >= 0) break;
  }
  if (bestIndex < 0) {
    throw new WorldRoutePlanningError('NO_VALID_PORTAL_NODE',
      'No traversable planning-grid node was found near the requested corridor portal.',
      { x: point.x, z: point.z, regionId: coreIndex < 0 ? null : WORLD_REGION_IDS[coreIndex] });
  }
  return bestIndex;
}

function segmentCost(data, fromIndex, toIndex, distance, routeIntent, viaContext) {
  const grade = (data.elevations[toIndex] - data.elevations[fromIndex]) / Math.max(1e-6, distance);
  const slopeRatio = data.slopes[toIndex] / data.config.maximumTerrainSlope;
  const suitabilityPenalty = 1 - data.roadSuitability[toIndex];
  const roughnessPenalty = data.roughness[toIndex];
  const gradeRatio = Math.abs(grade) / data.config.maximumSustainedGrade;
  const gradeExcessRatio = Math.max(0, gradeRatio - 1);
  // Route search must account for the vertical alignment that can be built
  // over the horizontal corridor. Favor contour-following paths even below
  // the hard sustained-grade limit; otherwise a short 2D route can demand
  // impossible cut/fill once its road profile is engineered.
  const gradePenaltyExponent = Number.isFinite(routeIntent?.gradePenaltyExponent)
    ? Math.max(2, Math.min(6, routeIntent.gradePenaltyExponent))
    : 2;
  const longitudinalGradePenalty =
    Math.pow(gradeRatio, gradePenaltyExponent) * 5 +
    Math.pow(gradeExcessRatio, gradePenaltyExponent) * 10;
  let directionPenalty = 0;
  const elevationTrend = routeIntent?.elevationTrend || '';
  if (/ascent|rise/i.test(elevationTrend) && grade < -0.015) directionPenalty += Math.min(1.5, Math.abs(grade) * 2.5);
  if (/descent|fall/i.test(elevationTrend) && grade > 0.015) directionPenalty += Math.min(1.5, Math.abs(grade) * 2.5);

  // Climate progression is a soft route preference. Hard feasibility still
  // comes from the sampled terrain/grade/water/land constraints and the
  // completed route's measured field profile.
  const temperatureDelta = data.temperatures[toIndex] - data.temperatures[fromIndex];
  const moistureDelta = data.moistures[toIndex] - data.moistures[fromIndex];
  const aridityDelta = data.aridities[toIndex] - data.aridities[fromIndex];
  const snowDelta = data.snowSuitabilities[toIndex] - data.snowSuitabilities[fromIndex];
  const climateTrend = routeIntent?.climateTrend || '';
  if (/warmer/i.test(climateTrend) && temperatureDelta < 0) directionPenalty += Math.min(0.75, -temperatureDelta * 0.08);
  if (/(cooler|colder)/i.test(climateTrend) && temperatureDelta > 0) directionPenalty += Math.min(0.75, temperatureDelta * 0.08);
  if (/wetter/i.test(climateTrend) && moistureDelta < 0) directionPenalty += Math.min(0.5, -moistureDelta * 1.5);
  if (/drier/i.test(climateTrend) && aridityDelta < 0) directionPenalty += Math.min(0.5, -aridityDelta * 1.5);
  if (/snowier/i.test(climateTrend) && snowDelta < 0) directionPenalty += Math.min(0.5, -snowDelta * 1.5);

  const viaAffinity = viaAffinityAtNode(data, toIndex, viaContext);
  const viaPenalty = viaContext ? (1 - viaAffinity) * 1.5 : 0;
  return distance * (
    1 +
    slopeRatio * slopeRatio * 1.25 +
    roughnessPenalty * 0.35 +
    suitabilityPenalty * 0.8 +
    longitudinalGradePenalty +
    directionPenalty +
    viaPenalty
  );
}

function reconstructPath(parent, endState, startState, startNode) {
  const path = [];
  let currentState = endState;
  while (currentState >= 0 && currentState !== startState) {
    path.push(Math.floor(currentState / DIRECTIONS.length));
    currentState = parent[currentState];
  }
  path.push(startNode);
  path.reverse();
  return path;
}

/**
 * Erases cycles from a heading-expanded A* path by retaining only the latest
 * simple path through each physical grid node. Heading states may revisit the
 * same world position; the rendered road must not revisit that position.
 */
export function eraseRepeatedWorldRouteGridNodes(nodeIndices) {
  if (!Array.isArray(nodeIndices) ||
      nodeIndices.some(index => !Number.isInteger(index) || index < 0)) {
    throw new TypeError('Grid path loop erasure requires an array of non-negative integer node indices.');
  }
  const path = [];
  const positionByNode = new Map();
  for (const nodeIndex of nodeIndices) {
    const previousPosition = positionByNode.get(nodeIndex);
    if (previousPosition !== undefined) {
      for (let index = path.length - 1; index > previousPosition; index--) {
        positionByNode.delete(path[index]);
      }
      path.length = previousPosition + 1;
    } else {
      positionByNode.set(nodeIndex, path.length);
      path.push(nodeIndex);
    }
  }
  return path;
}

function normalizeHorizontalTangent(tangent, label) {
  if (tangent === null || tangent === undefined) return null;
  if (!tangent || !Number.isFinite(tangent.x) || !Number.isFinite(tangent.z)) {
    throw new TypeError(label + ' must contain finite horizontal components.');
  }
  const magnitude = Math.hypot(tangent.x, tangent.z);
  if (magnitude < 1e-8) throw new RangeError(label + ' must have non-zero horizontal length.');
  return Object.freeze({ x: tangent.x / magnitude, z: tangent.z / magnitude });
}

const PORTAL_HEADING_DOT_TOLERANCE = 1e-12;

// Keep the inclusive 45-degree portal limit inclusive despite floating-point
// rounding (e.g. 1/sqrt(2) is one ULP below Math.SQRT1_2).
export function isWorldRoutePortalHeadingCompatible(directionX, directionZ, tangent) {
  if (!Number.isFinite(directionX) || !Number.isFinite(directionZ)) {
    throw new TypeError('Portal direction must contain finite horizontal components.');
  }
  const directionLength = Math.hypot(directionX, directionZ);
  if (directionLength < 1e-8) throw new RangeError('Portal direction must have non-zero horizontal length.');
  const normalizedTangent = normalizeHorizontalTangent(tangent, 'Portal tangent');
  if (!normalizedTangent) throw new TypeError('Portal tangent is required.');
  const alignment = (
    directionX * normalizedTangent.x + directionZ * normalizedTangent.z
  ) / directionLength;
  return alignment >= MINIMUM_PORTAL_HEADING_DOT - PORTAL_HEADING_DOT_TOLERANCE;
}

function findGridPath(data, startPoint, endPoint, coreIndex, routeIntent, routeSeed, startTangent, endTangent, viaContext, avoidanceIndex, allowedNodeMask = null) {
  const start = nearestValidNode(data, startPoint, coreIndex);
  const goal = nearestValidNode(data, endPoint, coreIndex);
  // A node can be reached with materially different arrival headings. Keeping
  // one score per node discards that information and makes turn-aware costs
  // ineffective, so each node has one state per incoming grid direction.
  const stateCount = data.count * DIRECTIONS.length;
  const startState = stateCount; // Dedicated state with no incoming heading.
  const gScore = new Float64Array(stateCount + 1);
  gScore.fill(Infinity);
  const routeDistance = new Float64Array(stateCount + 1);
  const parent = new Int32Array(stateCount + 1);
  parent.fill(-1);
  const closed = new Uint8Array(stateCount + 1);
  const edgeValidityCache = avoidanceIndex ? data.edgeValidityByAvoidance : data.edgeValidityByCore;
  const edgeCacheKey = avoidanceIndex || coreIndex;
  let edgeValidity = edgeValidityCache.get(edgeCacheKey);
  if (!edgeValidity) {
    edgeValidity = new Uint8Array(stateCount);
    edgeValidityCache.set(edgeCacheKey, edgeValidity);
  }
  const heap = new MinHeap();
  const goalColumn = nodeColumn(data, goal);
  const goalRow = nodeRow(data, goal);
  const goalX = nodeX(data, goalColumn);
  const goalZ = nodeZ(data, goalRow);
  gScore[startState] = 0;
  heap.push(startState, Math.hypot(
    nodeX(data, nodeColumn(data, start)) - goalX,
    nodeZ(data, nodeRow(data, start)) - goalZ
  ));
  let expandedNodes = 0;
  let expandedGridNodes = 0;
  const expandedGridNodeFlags = new Uint8Array(data.count);
  const directionOffset = routeSeed % DIRECTIONS.length;
  const turnCostWeight = Number.isFinite(routeIntent?.turnCostWeight)
    ? routeIntent.turnCostWeight
    : data.config.turnCostWeight;
  // Cache the exact clothoid tangent setbacks for the eight grid headings.
  // A* can then reject a pair of bends when their transitions cannot fit on
  // the shared segment, instead of discovering the overlap after pathfinding.
  if (!data.curvatureTurnSetbackTable) {
    const sampleSpacingMeters = Math.min(
      25,
      data.config.routeSampleSpacingMeters,
      data.config.frameSampleSpacingMeters * 0.5
    );
    const table = Array.from({ length: DIRECTIONS.length }, () => new Float64Array(DIRECTIONS.length));
    for (let incoming = 0; incoming < DIRECTIONS.length; incoming++) {
      for (let outgoing = 0; outgoing < DIRECTIONS.length; outgoing++) {
        const [ax, az] = DIRECTIONS[incoming];
        const [bx, bz] = DIRECTIONS[outgoing];
        const turn = Math.atan2(ax * bz - az * bx, ax * bx + az * bz);
        table[incoming][outgoing] = calculateClothoidTangentSetback(
          turn,
          data.config.maximumHorizontalCurvaturePerMeter,
          sampleSpacingMeters
        );
      }
    }
    data.curvatureTurnSetbackTable = table;
  }
  const turnSetbackTable = data.curvatureTurnSetbackTable;
  let curvatureFeasibilityRejectedTransitions = 0;
  const firstExpansionDiagnostics = {
    candidateDirections: 0,
    outOfBounds: 0,
    closedStates: 0,
    invalidDestinationNodes: 0,
    blockedDiagonalCorners: 0,
    startHeadingMismatches: 0,
    blockedLineOfSightEdges: 0,
    acceptedEdges: 0
  };

  while (heap.size) {
    const currentState = heap.pop();
    if (closed[currentState]) continue;
    closed[currentState] = 1;
    expandedNodes++;
    const current = currentState === startState
      ? start
      : Math.floor(currentState / DIRECTIONS.length);
    if (expandedGridNodeFlags[current] === 0) {
      expandedGridNodeFlags[current] = 1;
      expandedGridNodes++;
    }
    if (expandedNodes > data.config.maximumSearchExpansions) {
      throw new WorldRoutePlanningError('SEARCH_BUDGET_EXCEEDED',
        'Geographic corridor search exceeded its configured heading-state expansion budget.',
        {
          expandedNodes,
          expandedHeadingStates: expandedNodes,
          expandedGridNodes,
          maximumSearchExpansions: data.config.maximumSearchExpansions,
          stateCount
        });
    }
    const incomingDirection = currentState === startState
      ? -1
      : currentState % DIRECTIONS.length;
    if (current === goal) {
      return {
        indices: reconstructPath(parent, currentState, startState, start),
        expandedNodes,
        expandedHeadingStates: expandedNodes,
        expandedGridNodes,
        curvatureFeasibilityRejectedTransitions,
        startNode: start,
        endNode: goal
      };
    }
    const currentColumn = nodeColumn(data, current);
    const currentRow = nodeRow(data, current);
    const currentX = nodeX(data, currentColumn);
    const currentZ = nodeZ(data, currentRow);
    for (let direction = 0; direction < DIRECTIONS.length; direction++) {
      const directionIndex = (direction + directionOffset) % DIRECTIONS.length;
      const [dx, dz] = DIRECTIONS[directionIndex];
      const column = currentColumn + dx;
      const row = currentRow + dz;
      const isFirstExpansion = currentState === startState;
      if (isFirstExpansion) firstExpansionDiagnostics.candidateDirections++;
      if (column < 0 || column >= data.columns || row < 0 || row >= data.rows) {
        if (isFirstExpansion) firstExpansionDiagnostics.outOfBounds++;
        continue;
      }
      const next = row * data.columns + column;
      const nextState = next * DIRECTIONS.length + directionIndex;
      if (closed[nextState]) {
        if (isFirstExpansion) firstExpansionDiagnostics.closedStates++;
        continue;
      }
      if (!isNodeValid(data, next, coreIndex) ||
          (allowedNodeMask && allowedNodeMask[next] === 0)) {
        if (isFirstExpansion) firstExpansionDiagnostics.invalidDestinationNodes++;
        continue;
      }
      if (dx !== 0 && dz !== 0) {
        const horizontal = currentRow * data.columns + column;
        const vertical = row * data.columns + currentColumn;
        if (!isNodeValid(data, horizontal, coreIndex) || !isNodeValid(data, vertical, coreIndex)) {
          if (isFirstExpansion) firstExpansionDiagnostics.blockedDiagonalCorners++;
          continue;
        }
      }
      const nextX = nodeX(data, column);
      const nextZ = nodeZ(data, row);
      const moveX = nextX - currentX;
      const moveZ = nextZ - currentZ;
      const moveLength = Math.hypot(moveX, moveZ);
      if (currentState === startState && startTangent &&
          !isWorldRoutePortalHeadingCompatible(moveX, moveZ, startTangent)) {
        firstExpansionDiagnostics.startHeadingMismatches++;
        continue;
      }
      if (next === goal && endTangent &&
          !isWorldRoutePortalHeadingCompatible(moveX, moveZ, endTangent)) {
        continue;
      }
      const edgeOffset = current * DIRECTIONS.length + directionIndex;
      const candidateProgress = {
        distanceFromStartMeters: routeDistance[currentState],
        distanceToGoalMeters: Math.hypot(goalX - nextX, goalZ - nextZ)
      };
      // Endpoint-join exemptions depend on route station, not just edge
      // coordinates. Avoid reusing a cached result while either endpoint
      // exemption can still apply to this candidate path position.
      const cacheableEdge = !avoidanceIndex ||
        avoidanceIndex.isProgressIndependent(candidateProgress);
      let edgeState = cacheableEdge ? edgeValidity[edgeOffset] : 0;
      if (edgeState === 0) {
        data.edgeStartScratch.x = currentX;
        data.edgeStartScratch.z = currentZ;
        data.edgeEndScratch.x = nextX;
        data.edgeEndScratch.z = nextZ;
        const edgeValid = lineOfSight(
          data,
          data.edgeStartScratch,
          data.edgeEndScratch,
          coreIndex,
          avoidanceIndex,
          candidateProgress
        );
        edgeState = edgeValid ? 1 : 2;
        if (cacheableEdge) edgeValidity[edgeOffset] = edgeState;
      }
      if (edgeState !== 1) {
        if (isFirstExpansion) firstExpansionDiagnostics.blockedLineOfSightEdges++;
        continue;
      }
      if (isFirstExpansion) firstExpansionDiagnostics.acceptedEdges++;
      const distance = moveLength;
      let currentTurnSetback = 0;
      if (incomingDirection >= 0) {
        currentTurnSetback = turnSetbackTable[incomingDirection][directionIndex];
        if (!Number.isFinite(currentTurnSetback)) {
          curvatureFeasibilityRejectedTransitions++;
          continue;
        }
        const previousState = parent[currentState];
        if (previousState >= 0) {
          const currentColumn = nodeColumn(data, current);
          const currentRow = nodeRow(data, current);
          const previousNode = previousState === startState
            ? start
            : Math.floor(previousState / DIRECTIONS.length);
          const previousColumn = nodeColumn(data, previousNode);
          const previousRow = nodeRow(data, previousNode);
          const incomingSegmentLength = Math.hypot(
            nodeX(data, currentColumn) - nodeX(data, previousColumn),
            nodeZ(data, currentRow) - nodeZ(data, previousRow)
          );
          const previousTurnSetback = previousState === startState
            ? 0
            : turnSetbackTable[previousState % DIRECTIONS.length][incomingDirection];
          if (!Number.isFinite(previousTurnSetback) ||
              previousTurnSetback + currentTurnSetback > incomingSegmentLength + 1e-6) {
            curvatureFeasibilityRejectedTransitions++;
            continue;
          }
        }
        // The goal has no outgoing corner of its own, so its final approach
        // segment only needs enough runout for the bend at the current node.
        if (next === goal && currentTurnSetback > moveLength + 1e-6) {
          curvatureFeasibilityRejectedTransitions++;
          continue;
        }
      }
      const turnPenalty = incomingDirection < 0
        ? 0
        : calculateWorldRouteTurnPenalty(incomingDirection, directionIndex, distance, turnCostWeight);
      const tentative = gScore[currentState] +
        segmentCost(data, current, next, distance, routeIntent, viaContext) +
        turnPenalty;
      if (tentative >= gScore[nextState]) continue;
      parent[nextState] = currentState;
      gScore[nextState] = tentative;
      routeDistance[nextState] = routeDistance[currentState] + distance;
      const heuristic = Math.hypot(goalX - nextX, goalZ - nextZ);
      heap.push(nextState, tentative + heuristic);
    }
  }
  throw new WorldRoutePlanningError('NO_FEASIBLE_CORRIDOR',
    'No traversable geographic corridor connects the requested portals.',
    {
      start: startPoint,
      end: endPoint,
      startNode: Object.freeze({
        x: nodeX(data, nodeColumn(data, start)),
        z: nodeZ(data, nodeRow(data, start)),
        snapDistanceMeters: Math.hypot(
          nodeX(data, nodeColumn(data, start)) - startPoint.x,
          nodeZ(data, nodeRow(data, start)) - startPoint.z
        )
      }),
      endNode: Object.freeze({
        x: nodeX(data, nodeColumn(data, goal)),
        z: nodeZ(data, nodeRow(data, goal)),
        snapDistanceMeters: Math.hypot(
          nodeX(data, nodeColumn(data, goal)) - endPoint.x,
          nodeZ(data, nodeRow(data, goal)) - endPoint.z
        )
      }),
      startTangent,
      endTangent,
      firstExpansionDiagnostics: Object.freeze({ ...firstExpansionDiagnostics }),
      regionId: coreIndex < 0 ? null : WORLD_REGION_IDS[coreIndex],
      expandedNodes,
      expandedHeadingStates: expandedNodes,
      expandedGridNodes,
      maximumSearchExpansions: data.config.maximumSearchExpansions
    });
}


function createCorridorNodeMask(fineData, coarseData, coarsePathIndices, halfWidthMeters) {
  const mask = new Uint8Array(fineData.count);
  const fineSpacing = fineData.config.planningCellSizeMeters;
  const radiusCells = Math.ceil(halfWidthMeters / fineSpacing);
  const radiusSquared = radiusCells * radiusCells;
  for (const coarseIndex of coarsePathIndices) {
    const coarseColumn = nodeColumn(coarseData, coarseIndex);
    const coarseRow = nodeRow(coarseData, coarseIndex);
    const x = nodeX(coarseData, coarseColumn);
    const z = nodeZ(coarseData, coarseRow);
    const centerColumn = Math.max(0, Math.min(fineData.columns - 1,
      Math.round((x - fineData.bounds.minX) / fineSpacing)));
    const centerRow = Math.max(0, Math.min(fineData.rows - 1,
      Math.round((z - fineData.bounds.minZ) / fineSpacing)));
    for (let dz = -radiusCells; dz <= radiusCells; dz++) {
      const row = centerRow + dz;
      if (row < 0 || row >= fineData.rows) continue;
      for (let dx = -radiusCells; dx <= radiusCells; dx++) {
        if (dx * dx + dz * dz > radiusSquared) continue;
        const column = centerColumn + dx;
        if (column < 0 || column >= fineData.columns) continue;
        mask[row * fineData.columns + column] = 1;
      }
    }
  }
  return mask;
}

function findHierarchicalGridPath(
  fineData,
  coarseData,
  startPoint,
  endPoint,
  coreIndex,
  routeIntent,
  routeSeed,
  startTangent,
  endTangent,
  viaContext,
  avoidanceIndex
) {
  if (!coarseData) {
    const direct = findGridPath(
      fineData, startPoint, endPoint, coreIndex, routeIntent, routeSeed,
      startTangent, endTangent, viaContext, avoidanceIndex
    );
    return {
      ...direct,
      totalExpandedNodes: direct.expandedNodes,
      coarseExpandedNodes: 0,
      corridorHalfWidthMeters: null,
      searchStrategy: 'fine-grid'
    };
  }

  let coarseSearch;
  try {
    coarseSearch = findGridPath(
      coarseData, startPoint, endPoint, coreIndex, routeIntent, routeSeed,
      startTangent, endTangent, viaContext, avoidanceIndex
    );
  } catch (error) {
    // Coarse sampling is only a search accelerator. If it misses a narrow
    // traversable passage or cannot represent a feasible turn, the original
    // full-resolution search remains the correctness-preserving fallback.
    if (error instanceof WorldRoutePlanningError &&
        (error.code === 'NO_FEASIBLE_CORRIDOR' || error.code === 'SEARCH_BUDGET_EXCEEDED' ||
         error.code === 'NO_VALID_PORTAL_NODE')) {
      const failedCoarseExpandedNodes = error.details?.expandedNodes || 0;
      try {
        const direct = findGridPath(
          fineData, startPoint, endPoint, coreIndex, routeIntent, routeSeed,
          startTangent, endTangent, viaContext, avoidanceIndex
        );
        return {
          ...direct,
          totalExpandedNodes: failedCoarseExpandedNodes + direct.expandedNodes,
          coarseExpandedNodes: failedCoarseExpandedNodes,
          corridorHalfWidthMeters: null,
          searchStrategy: 'fine-grid-fallback'
        };
      } catch (fineError) {
        if (fineError instanceof WorldRoutePlanningError) {
          throw new WorldRoutePlanningError(fineError.code, fineError.message, {
            ...fineError.details,
            coarseExpandedNodes: failedCoarseExpandedNodes,
            coarseSearchFailure: error.code,
            searchStrategy: 'fine-grid-fallback'
          });
        }
        throw fineError;
      }
    }
    throw error;
  }

  const corridorWidths = [
    Math.max(6000, fineData.config.planningCellSizeMeters * 16),
    Math.max(12000, fineData.config.planningCellSizeMeters * 32)
  ];
  let lastError = null;
  let fineExpandedNodes = 0;
  for (const halfWidthMeters of corridorWidths) {
    const allowedNodeMask = createCorridorNodeMask(
      fineData, coarseData, coarseSearch.indices, halfWidthMeters
    );
    try {
      const fineSearch = findGridPath(
        fineData, startPoint, endPoint, coreIndex, routeIntent, routeSeed,
        startTangent, endTangent, viaContext, avoidanceIndex, allowedNodeMask
      );
      fineExpandedNodes += fineSearch.expandedNodes;
      return {
        ...fineSearch,
        totalExpandedNodes: coarseSearch.expandedNodes + fineExpandedNodes,
        coarseExpandedNodes: coarseSearch.expandedNodes,
        corridorHalfWidthMeters: halfWidthMeters,
        searchStrategy: 'hierarchical'
      };
    } catch (error) {
      if (!(error instanceof WorldRoutePlanningError) ||
          !['NO_FEASIBLE_CORRIDOR', 'SEARCH_BUDGET_EXCEEDED'].includes(error.code)) {
        throw error;
      }
      fineExpandedNodes += error.details?.expandedNodes || 0;
      lastError = error;
    }
  }

  try {
    const direct = findGridPath(
      fineData, startPoint, endPoint, coreIndex, routeIntent, routeSeed,
      startTangent, endTangent, viaContext, avoidanceIndex
    );
    return {
      ...direct,
      totalExpandedNodes: coarseSearch.expandedNodes + fineExpandedNodes + direct.expandedNodes,
      coarseExpandedNodes: coarseSearch.expandedNodes,
      corridorHalfWidthMeters: null,
      searchStrategy: 'fine-grid-fallback'
    };
  } catch (error) {
    if (error instanceof WorldRoutePlanningError) {
      throw new WorldRoutePlanningError(error.code, error.message, {
        ...error.details,
        coarseExpandedNodes: coarseSearch.expandedNodes,
        corridorFineExpandedNodes: fineExpandedNodes,
        corridorHalfWidthsTriedMeters: Object.freeze([...corridorWidths]),
        searchStrategy: 'hierarchical-fallback',
        lastCorridorFailure: lastError?.code || null
      });
    }
    throw error;
  }
}

function samplePoint(data, x, z, coreIndex) {
  const fields = data.sampler.sample(x, z, data.sampleScratch);
  if (!sampleFieldsValid(fields, data.config, coreIndex)) {
    throw new WorldRoutePlanningError('SMOOTHING_LEFT_FEASIBLE_CORRIDOR',
      'Path simplification or resampling left the validated geographic corridor.',
      { x, z, landMask: fields.landMask, roadSuitability: fields.roadSuitability, slope: fields.slope, waterDistanceMeters: fields.waterDistanceMeters });
  }
  return fields;
}

function lineOfSight(
  data,
  a,
  b,
  coreIndex,
  avoidanceIndex,
  candidateProgress = null,
  failureDetails = null
) {
  if (avoidanceIndex?.conflictsSegment(a, b, candidateProgress)) {
    if (failureDetails) {
      Object.assign(failureDetails, {
        reason: 'AVOIDANCE_CONFLICT',
        start: { x: a.x, z: a.z },
        end: { x: b.x, z: b.z },
        candidateProgress
      });
    }
    return false;
  }
  const distance = Math.hypot(b.x - a.x, b.z - a.z);
  const validationStep = Math.min(
    data.config.planningCellSizeMeters * 0.25,
    data.config.routeSampleSpacingMeters * 0.5
  );
  const steps = Math.max(1, Math.ceil(distance / validationStep));
  for (let i = 1; i < steps; i++) {
    const t = i / steps;
    const sampleX = a.x + (b.x - a.x) * t;
    const sampleZ = a.z + (b.z - a.z) * t;
    const fields = data.sampler.sample(sampleX, sampleZ, data.sampleScratch);
    if (!sampleFieldsValid(fields, data.config, coreIndex)) {
      if (failureDetails) {
        Object.assign(failureDetails, {
          reason: 'TERRAIN_CONSTRAINT',
          samplePoint: { x: sampleX, z: sampleZ },
          fieldFailure: describeSampleFieldsFailure(fields, data.config, coreIndex)
        });
      }
      return false;
    }
  }
  return true;
}

function verticalAlignmentShortcutFeasible(data, a, b, coreIndex) {
  const horizontalDistance = Math.hypot(b.x - a.x, b.z - a.z);
  if (!(horizontalDistance > 0)) return false;
  const startElevation = data.sampler.sample(a.x, a.z, data.sampleScratch).elevationMeters;
  const endElevation = data.sampler.sample(b.x, b.z, data.sampleScratch).elevationMeters;
  const requiredElevationChange = Math.abs(endElevation - startElevation);
  const maximumElevationChange =
    data.config.maximumSustainedGrade * horizontalDistance +
    (data.config.maximumExceptionalGrade - data.config.maximumSustainedGrade) *
      Math.min(horizontalDistance, data.config.maximumExceptionalGradeDistanceMeters);
  if (requiredElevationChange > maximumElevationChange + 1e-6) return false;
  try {
    const sampled = samplePolyline(
      data,
      [a, b],
      coreIndex,
      Math.min(data.config.routeSampleSpacingMeters, data.config.frameSampleSpacingMeters)
    );
    fitWorldRoadVerticalAlignment(sampled.points, {
      maximumSustainedGrade: data.config.maximumSustainedGrade,
      maximumExceptionalGrade: data.config.maximumExceptionalGrade,
      maximumExceptionalGradeDistanceMeters: data.config.maximumExceptionalGradeDistanceMeters,
      maximumVerticalDeviationMeters: data.config.maximumVerticalDeviationMeters
    });
    return true;
  } catch (error) {
    if (error instanceof RangeError ||
        error instanceof WorldRoutePlanningError) return false;
    throw error;
  }
}

function simplifyPath(data, indices, coreIndex, startTangent = null, endTangent = null, avoidanceIndex = null, maximumShortcutNodeSpan = MAXIMUM_SHORTCUT_NODE_SPAN, viaContext = null) {
  if (indices.length <= 2) {
    return indices.map(index => ({
      x: nodeX(data, nodeColumn(data, index)),
      z: nodeZ(data, nodeRow(data, index))
    }));
  }
  const raw = indices.map(index => ({
    x: nodeX(data, nodeColumn(data, index)),
    z: nodeZ(data, nodeRow(data, index))
  }));
  const rawStations = new Float64Array(raw.length);
  for (let index = 1; index < raw.length; index++) {
    rawStations[index] = rawStations[index - 1] + Math.hypot(
      raw[index].x - raw[index - 1].x,
      raw[index].z - raw[index - 1].z
    );
  }
  const totalRawLength = rawStations[rawStations.length - 1];
  const simplified = [raw[0]];
  let anchor = 0;
  // The caller may widen this span only after a tighter simplification cannot
  // produce feasible curvature. Every shortcut still passes terrain and grade checks.
  while (anchor < raw.length - 1) {
    let candidate = Math.min(raw.length - 1, anchor + maximumShortcutNodeSpan);
    // Keep the first and final A* edges so simplification cannot erase the
    // direction constraints that make the connector meet each core portal.
    if (anchor === 0 && startTangent) candidate = 1;
    else if (endTangent && candidate === raw.length - 1 && anchor < raw.length - 2) {
      candidate = raw.length - 2;
    }
    while (candidate > anchor + 1 && (
      !lineOfSight(data, raw[anchor], raw[candidate], coreIndex, avoidanceIndex, {
        distanceFromStartMeters: rawStations[anchor],
        distanceToGoalMeters: totalRawLength - rawStations[candidate]
      }) ||
      !verticalAlignmentShortcutFeasible(data, raw[anchor], raw[candidate], coreIndex) ||
      !viaIntentShortcutFeasible(
        data, indices, anchor, candidate, viaContext, raw[anchor], raw[candidate]
      )
    )) candidate--;
    simplified.push(raw[candidate]);
    anchor = candidate;
  }
  return simplified;
}

function samplePolyline(data, polyline, coreIndex, sampleSpacingMeters = data.config.routeSampleSpacingMeters) {
  const cumulative = [0];
  for (let i = 1; i < polyline.length; i++) {
    cumulative.push(cumulative[i - 1] + Math.hypot(
      polyline[i].x - polyline[i - 1].x,
      polyline[i].z - polyline[i - 1].z
    ));
  }
  const lengthMeters = cumulative[cumulative.length - 1];
  if (!Number.isFinite(lengthMeters) || lengthMeters <= 0) {
    throw new WorldRoutePlanningError('DEGENERATE_CORRIDOR', 'The planned corridor has no measurable length.');
  }
  if (!Number.isFinite(sampleSpacingMeters) || sampleSpacingMeters <= 0) {
    throw new RangeError('Route polyline sample spacing must be positive and finite.');
  }
  const sampleCount = Math.max(2, Math.ceil(lengthMeters / sampleSpacingMeters) + 1);
  const points = [];
  let segment = 1;
  for (let i = 0; i < sampleCount; i++) {
    const station = lengthMeters * i / (sampleCount - 1);
    while (segment < cumulative.length - 1 && cumulative[segment] < station) segment++;
    const startDistance = cumulative[segment - 1];
    const endDistance = cumulative[segment];
    const span = Math.max(1e-9, endDistance - startDistance);
    const t = Math.max(0, Math.min(1, (station - startDistance) / span));
    const a = polyline[segment - 1], b = polyline[segment];
    const x = a.x + (b.x - a.x) * t;
    const z = a.z + (b.z - a.z) * t;
    const fields = samplePoint(data, x, z, coreIndex);
    points.push({
      x, y: fields.elevationMeters, z, station,
      slope: fields.slope,
      roadSuitability: fields.roadSuitability,
      waterDistanceMeters: fields.waterDistanceMeters,
      regionWeight: coreIndex < 0 ? null : fields.regionWeights[coreIndex],
      temperatureC: fields.temperatureC,
      moisture: fields.moisture,
      aridity: fields.aridity,
      snowSuitability: fields.snowSuitability,
      dominantRegion: fields.dominantRegion
    });
  }

  let maxAbsoluteGrade = 0;
  let maxAbsoluteTerrainSlope = 0;
  let minimumRoadSuitability = 1;
  let minimumWaterClearanceMeters = Infinity;
  let minimumTemperatureC = Infinity, maximumTemperatureC = -Infinity;
  let minimumMoisture = Infinity, maximumMoisture = -Infinity;
  let minimumSnowSuitability = Infinity, maximumSnowSuitability = -Infinity;
  let minimumRegionWeight = Infinity;
  for (let i = 0; i < points.length; i++) {
    const point = points[i];
    maxAbsoluteTerrainSlope = Math.max(maxAbsoluteTerrainSlope, point.slope);
    minimumRoadSuitability = Math.min(minimumRoadSuitability, point.roadSuitability);
    minimumWaterClearanceMeters = Math.min(minimumWaterClearanceMeters, point.waterDistanceMeters);
    minimumTemperatureC = Math.min(minimumTemperatureC, point.temperatureC);
    maximumTemperatureC = Math.max(maximumTemperatureC, point.temperatureC);
    minimumMoisture = Math.min(minimumMoisture, point.moisture);
    maximumMoisture = Math.max(maximumMoisture, point.moisture);
    minimumSnowSuitability = Math.min(minimumSnowSuitability, point.snowSuitability);
    maximumSnowSuitability = Math.max(maximumSnowSuitability, point.snowSuitability);
    if (point.regionWeight !== null) minimumRegionWeight = Math.min(minimumRegionWeight, point.regionWeight);
    if (i === 0) continue;
    const previous = points[i - 1];
    const distance = Math.hypot(point.x - previous.x, point.z - previous.z);
    const grade = (point.y - previous.y) / Math.max(1e-9, distance);
    const absoluteGrade = Math.abs(grade);
    maxAbsoluteGrade = Math.max(maxAbsoluteGrade, absoluteGrade);
    // This is the terrain's longitudinal gradient, not the engineered road grade.
    // Road grade is fitted separately after the horizontal corridor is validated.
  }

  let maximumCurvature = 0;
  for (let i = 1; i < points.length - 1; i++) {
    const a = points[i - 1], b = points[i], c = points[i + 1];
    const abx = b.x - a.x, abz = b.z - a.z;
    const bcx = c.x - b.x, bcz = c.z - b.z;
    const abLength = Math.hypot(abx, abz);
    const bcLength = Math.hypot(bcx, bcz);
    const angle = Math.atan2(abx * bcz - abz * bcx, abx * bcx + abz * bcz);
    maximumCurvature = Math.max(maximumCurvature,
      Math.abs(angle) / Math.max(1e-9, (abLength + bcLength) * 0.5));
  }

  return {
    points: Object.freeze(points.map(point => Object.freeze(point))),
    lengthMeters,
    metrics: Object.freeze({
      maximumTerrainLongitudinalGradient: maxAbsoluteGrade,
      maximumTerrainSlope: maxAbsoluteTerrainSlope,
      minimumRoadSuitability,
      minimumWaterClearanceMeters,
      minimumTemperatureC,
      maximumTemperatureC,
      minimumMoisture,
      maximumMoisture,
      minimumSnowSuitability,
      maximumSnowSuitability,
      minimumRegionWeight: coreIndex < 0 ? null : minimumRegionWeight,
      maximumCurvature
    })
  };
}

export class WorldRouteSearch {
  constructor(world, config) {
    const validatedConfig = validateWorldRoutePlannerConfig(config);
    if (validatedConfig.allowBridges) {
      throw new RangeError('Bridge corridors are not enabled until their road structures are implemented and validated.');
    }
    const grid = createGrid(world, validatedConfig);
    const coarseGrid = validatedConfig.planningCellSizeMeters <= 250
      ? createGrid(world, validateWorldRoutePlannerConfig({
          ...validatedConfig,
          planningCellSizeMeters: Math.max(500, validatedConfig.planningCellSizeMeters * 2)
        }))
      : null;
    WORLD_ROUTE_SEARCH_DATA.set(this, { ...grid, coarseGrid });
    Object.freeze(this);
  }

  getGridSummary() {
    const data = WORLD_ROUTE_SEARCH_DATA.get(this);
    return Object.freeze({
      columns: data.columns,
      rows: data.rows,
      nodeCount: data.count,
      traversableNodeCount: data.validNodeCount,
      planningCellSizeMeters: data.config.planningCellSizeMeters,
      coarseGridNodeCount: data.coarseGrid?.count || 0,
      coarsePlanningCellSizeMeters: data.coarseGrid?.config.planningCellSizeMeters || null
    });
  }

  validatePolyline(points, { regionId = null, sampleSpacingMeters = null } = {}) {
    const data = WORLD_ROUTE_SEARCH_DATA.get(this);
    if (!Array.isArray(points) || points.length < 2) {
      throw new TypeError('Route polyline validation requires at least two x/z points.');
    }
    for (const point of points) finitePoint(point, 'Route polyline point');
    const coreIndex = regionIndex(regionId);
    const sampleSpacing = sampleSpacingMeters ?? data.config.routeSampleSpacingMeters;
    const result = samplePolyline(data, points, coreIndex, sampleSpacing);
    if (result.metrics.maximumCurvature > data.config.maximumHorizontalCurvaturePerMeter * 1.05) {
      throw new WorldRoutePlanningError(
        'HORIZONTAL_CURVATURE_LIMIT_EXCEEDED',
        'The sampled route exceeds the configured horizontal-curvature envelope.',
        {
          maximumCurvaturePerMeter: result.metrics.maximumCurvature,
          maximumHorizontalCurvaturePerMeter: data.config.maximumHorizontalCurvaturePerMeter,
          sampleSpacingMeters: sampleSpacing
        }
      );
    }
    return Object.freeze({
      points: result.points,
      lengthMeters: result.lengthMeters,
      metrics: result.metrics
    });
  }

  planCorridor({
    id,
    from,
    to,
    start,
    end,
    regionId = null,
    routeIntent = null,
    intermediateRegions = null,
    startTangent = null,
    endTangent = null,
    avoidPaths = [],
    avoidanceIndex: suppliedAvoidanceIndex = null,
    diagnoseSelfIntersections = false,
    routeSeed
  } = {}) {
    const data = WORLD_ROUTE_SEARCH_DATA.get(this);
    if (typeof id !== 'string' || !id.trim() ||
        typeof from !== 'string' || !from.trim() ||
        typeof to !== 'string' || !to.trim() || from === to) {
      throw new TypeError('Corridor planning requires a unique ID and distinct from/to region IDs.');
    }
    finitePoint(start, 'Corridor start');
    finitePoint(end, 'Corridor end');
    const normalizedStartTangent = normalizeHorizontalTangent(startTangent, 'Corridor start tangent');
    const normalizedEndTangent = normalizeHorizontalTangent(endTangent, 'Corridor end tangent');
    if (start.x < data.bounds.minX || start.x > data.bounds.maxX ||
        start.z < data.bounds.minZ || start.z > data.bounds.maxZ ||
        end.x < data.bounds.minX || end.x > data.bounds.maxX ||
        end.z < data.bounds.minZ || end.z > data.bounds.maxZ) {
      throw new RangeError('Corridor portals must lie inside the generated world bounds.');
    }
    const coreIndex = regionIndex(regionId);
    if (routeIntent !== null && (typeof routeIntent !== 'object' || Array.isArray(routeIntent))) {
      throw new TypeError('Corridor route intent must be an object when supplied.');
    }
    const intendedRegions = intermediateRegions ?? routeIntent?.via ?? [];
    if (!Array.isArray(intendedRegions) || intendedRegions.some(id => !getGeographicRegion(id))) {
      throw new TypeError('Corridor intermediate-region intent must contain registered geographic region IDs.');
    }
    const normalizedIntent = routeIntent
      ? Object.freeze({
          ...routeIntent,
          ...(Array.isArray(routeIntent.via) ? { via: Object.freeze([...routeIntent.via]) } : {})
        })
      : null;
    const seed = normalizeWorldSeed(routeSeed ?? deriveWorldSeed(data.world.seed, 'route.corridor', id));
    const fromRegionId = from.split(':')[0];
    const toRegionId = to.split(':')[0];
    const viaContext = createViaContext(start, end, fromRegionId, toRegionId, intendedRegions);
    if (!Array.isArray(avoidPaths)) throw new TypeError('Corridor avoidPaths must be an array.');
    if (suppliedAvoidanceIndex && avoidPaths.length) {
      throw new TypeError('Supply either avoidanceIndex or avoidPaths, not both.');
    }
    const avoidanceIndex = suppliedAvoidanceIndex || (avoidPaths.length
      ? createWorldRouteAvoidanceIndex(avoidPaths, {
          cellSizeMeters: Math.max(100, Math.min(250, data.config.planningCellSizeMeters)),
          minimumSeparationMeters: data.config.minimumRoadSeparationMeters
        })
      : null);
    const gradePenaltyExponents = [2, 3, 4, 5, 6];
    const configuredTurnCostWeight = data.config.turnCostWeight;
    // First preserve the configured route preference. Only if every geometry
    // fit fails do we pay for a second A* pass that favors longer, gentler arcs.
    const fallbackTurnCostWeight = Math.min(2, Math.max(configuredTurnCostWeight * 4, configuredTurnCostWeight + 0.25));
    const turnCostWeights = [...new Set([configuredTurnCostWeight, fallbackTurnCostWeight])];
    const profileSampleSpacingMeters = Math.min(
      data.config.routeSampleSpacingMeters,
      data.config.frameSampleSpacingMeters * 0.5
    );
    const rejectedGeometryAttempts = [];
    const attemptedPathSignatures = new Set();
    const rejectedPathCandidates = [];
    let duplicatePathSearchesSkipped = 0;
    let selected = null;
    let totalExpandedNodes = 0;

    for (const turnCostWeight of turnCostWeights) {
      for (const gradePenaltyExponent of gradePenaltyExponents) {
        const attemptIntent = Object.freeze({
          ...(normalizedIntent || {}),
          gradePenaltyExponent,
          turnCostWeight
        });
        const search = findHierarchicalGridPath(
          data, data.coarseGrid, start, end, coreIndex, attemptIntent, seed,
          normalizedStartTangent, normalizedEndTangent, viaContext, avoidanceIndex
        );
        totalExpandedNodes += search.totalExpandedNodes ?? search.expandedNodes;
        const originalPathIndices = search.indices;
        const pathIndices = eraseRepeatedWorldRouteGridNodes(originalPathIndices);
        const loopErasedNodeCount = originalPathIndices.length - pathIndices.length;
        const originalViaAffinity = measureViaIntentPathAffinity(data, originalPathIndices, viaContext);
        const loopErasedViaAffinity = measureViaIntentPathAffinity(data, pathIndices, viaContext);
        const pathStartHeadingCompatible = pathIndices.length >= 2 && (
          !normalizedStartTangent || isWorldRoutePortalHeadingCompatible(
            nodeX(data, nodeColumn(data, pathIndices[1])) - nodeX(data, nodeColumn(data, pathIndices[0])),
            nodeZ(data, nodeRow(data, pathIndices[1])) - nodeZ(data, nodeRow(data, pathIndices[0])),
            normalizedStartTangent
          )
        );
        const pathEndHeadingCompatible = pathIndices.length >= 2 && (
          !normalizedEndTangent || isWorldRoutePortalHeadingCompatible(
            nodeX(data, nodeColumn(data, pathIndices[pathIndices.length - 1])) -
              nodeX(data, nodeColumn(data, pathIndices[pathIndices.length - 2])),
            nodeZ(data, nodeRow(data, pathIndices[pathIndices.length - 1])) -
              nodeZ(data, nodeRow(data, pathIndices[pathIndices.length - 2])),
            normalizedEndTangent
          )
        );
        const loopErasurePreservesViaIntent = !originalViaAffinity || (
          loopErasedViaAffinity.averageAffinity >= originalViaAffinity.averageAffinity - 0.08 &&
          loopErasedViaAffinity.minimumAffinity >= originalViaAffinity.minimumAffinity - 0.15
        );
        if (!pathStartHeadingCompatible || !pathEndHeadingCompatible || !loopErasurePreservesViaIntent) {
          const code = !pathStartHeadingCompatible || !pathEndHeadingCompatible
            ? 'PATH_LOOP_ERASURE_PORTAL_HEADING_DEGRADED'
            : 'PATH_LOOP_ERASURE_VIA_INTENT_DEGRADED';
          rejectedGeometryAttempts.push(Object.freeze({
            gradePenaltyExponent,
            turnCostWeight,
            maximumSimplificationNodeSpan: null,
            expandedNodes: search.expandedNodes,
            rawPathNodeCount: originalPathIndices.length,
            simplifiedPointCount: null,
            code,
            message: 'Removing a repeated grid-node loop would violate portal-heading or geographic via-intent constraints.',
            details: Object.freeze({
              originalPathNodeCount: originalPathIndices.length,
              loopErasedPathNodeCount: pathIndices.length,
              loopErasedNodeCount,
              originalViaAffinity,
              loopErasedViaAffinity,
              pathStartHeadingCompatible,
              pathEndHeadingCompatible
            })
          }));
          continue;
        }

        const pathSignature = pathIndices.join(',');
        if (attemptedPathSignatures.has(pathSignature)) {
          duplicatePathSearchesSkipped++;
          continue;
        }
        attemptedPathSignatures.add(pathSignature);
        const pathSearch = Object.freeze({
          ...search,
          indices: pathIndices,
          originalPathNodeCount: originalPathIndices.length,
          loopErasedNodeCount
        });
        const preLoopErasurePath = originalPathIndices.map(index => ({
          x: nodeX(data, nodeColumn(data, index)),
          z: nodeZ(data, nodeRow(data, index))
        }));
        const rawPath = pathIndices.map(index => ({
          x: nodeX(data, nodeColumn(data, index)),
          z: nodeZ(data, nodeRow(data, index))
        }));
        rejectedPathCandidates.push(Object.freeze({
          signature: pathSignature,
          points: Object.freeze(rawPath.map(point => Object.freeze({ x: point.x, z: point.z })))
        }));
        const rawPathAudit = loopErasedNodeCount > 0 || diagnoseSelfIntersections
          ? measureWorldRouteSelfIntersections(rawPath, {
              cellSizeMeters: 250,
              closedLoop: false,
              maximumExamples: 3
            })
          : null;
        if (rawPathAudit?.conflictCount > 0) {
          rejectedGeometryAttempts.push(Object.freeze({
            gradePenaltyExponent,
            turnCostWeight,
            maximumSimplificationNodeSpan: null,
            expandedNodes: search.expandedNodes,
            rawPathNodeCount: rawPath.length,
            simplifiedPointCount: null,
            code: 'RAW_PATH_SELF_INTERSECTION',
            message: 'The loop-erased A* path still contains a non-adjacent self-intersection or touch.',
            details: Object.freeze({ rawPathAudit, loopErasedNodeCount })
          }));
          continue;
        }
        const loopErasureDiagnostics = Object.freeze({
          originalNodeCount: originalPathIndices.length,
          outputNodeCount: pathIndices.length,
          removedNodeCount: loopErasedNodeCount,
          originalViaAffinity,
          outputViaAffinity: loopErasedViaAffinity,
          startHeadingCompatible: pathStartHeadingCompatible,
          endHeadingCompatible: pathEndHeadingCompatible
        });

        for (const shortcutNodeSpan of SIMPLIFICATION_NODE_SPANS) {
          // Widen only after a tighter validated spine cannot fit the required
          // curvature transitions. LOS, vertical grade and via-intent checks remain active.
          const simplifiedPath = simplifyPath(
            data, pathSearch.indices, coreIndex,
            normalizedStartTangent, normalizedEndTangent, avoidanceIndex, shortcutNodeSpan, viaContext
          );

          try {
            const geometry = fitCurvatureBoundedPolyline(simplifiedPath, {
              maximumCurvaturePerMeter: data.config.maximumHorizontalCurvaturePerMeter,
              sampleSpacingMeters: Math.min(25, profileSampleSpacingMeters)
            });
            const geometryLengthMeters = geometry.points.slice(1).reduce((sum, point, index) =>
              sum + Math.hypot(
                point.x - geometry.points[index].x,
                point.z - geometry.points[index].z
              ), 0);
            let pathLengthMeters = 0;
            for (let index = 1; index < geometry.points.length; index++) {
              const previous = geometry.points[index - 1];
              const current = geometry.points[index];
              const segmentLength = Math.hypot(current.x - previous.x, current.z - previous.z);
              const lineOfSightFailure = {};
              if (!lineOfSight(data, previous, current, coreIndex, avoidanceIndex, {
                distanceFromStartMeters: pathLengthMeters,
                distanceToGoalMeters: Math.max(0, geometryLengthMeters - pathLengthMeters - segmentLength)
              }, lineOfSightFailure)) {
                throw new WorldRoutePlanningError(
                  'CURVATURE_SMOOTHING_LEFT_FEASIBLE_CORRIDOR',
                  'A curvature-bounded transition left the validated terrain corridor or conflicted with another route.',
                  {
                    segmentIndex: index - 1,
                    start: previous,
                    end: current,
                    distanceFromStartMeters: pathLengthMeters,
                    failure: lineOfSightFailure
                  }
                );
              }
              pathLengthMeters += segmentLength;
            }

            // Re-sample the fitted curve at profile density before vertical engineering.
            const sampled = samplePolyline(data, geometry.points, coreIndex, profileSampleSpacingMeters);
            const searchedViaAffinity = measureViaIntentPathAffinity(data, pathSearch.indices, viaContext);
            const fittedViaAffinity = measureViaIntentPolylineAffinity(
              data, geometry.points, viaContext, profileSampleSpacingMeters
            );
            if (searchedViaAffinity && (
              fittedViaAffinity.averageAffinity < searchedViaAffinity.averageAffinity - 0.08 ||
              fittedViaAffinity.minimumAffinity < searchedViaAffinity.minimumAffinity - 0.15
            )) {
              throw new WorldRoutePlanningError(
                'VIA_INTENT_GEOMETRY_DEGRADED',
                'The fitted road geometry no longer preserves the geographic via-region intent of the searched path.',
                {
                  searchedViaAffinity,
                  fittedViaAffinity,
                  averageAffinityTolerance: 0.08,
                  minimumAffinityTolerance: 0.15
                }
              );
            }
            if (sampled.metrics.maximumCurvature > data.config.maximumHorizontalCurvaturePerMeter * 1.05) {
              throw new WorldRoutePlanningError(
                'HORIZONTAL_CURVATURE_LIMIT_EXCEEDED',
                'The sampled route exceeds the configured horizontal-curvature envelope.',
                {
                  maximumCurvaturePerMeter: sampled.metrics.maximumCurvature,
                  maximumHorizontalCurvaturePerMeter: data.config.maximumHorizontalCurvaturePerMeter
                }
              );
            }
            const aligned = fitWorldRoadVerticalAlignment(sampled.points, {
              maximumSustainedGrade: data.config.maximumSustainedGrade,
              maximumExceptionalGrade: data.config.maximumExceptionalGrade,
              maximumExceptionalGradeDistanceMeters: data.config.maximumExceptionalGradeDistanceMeters,
              maximumVerticalDeviationMeters: data.config.maximumVerticalDeviationMeters
            });
            const fittedPathAudit = diagnoseSelfIntersections
              ? measureWorldRouteSelfIntersections(geometry.points, {
                  cellSizeMeters: 250,
                  closedLoop: false,
                  maximumExamples: 3
                })
              : null;
            if (fittedPathAudit?.conflictCount > 0) {
              throw new WorldRoutePlanningError(
                'FITTED_PATH_SELF_INTERSECTION',
                'Clothoid fitting introduced a non-adjacent self-intersection or touch.',
                { fittedPathAudit, loopErasureDiagnostics }
              );
            }
            selected = {
              search: pathSearch,
              preLoopErasurePath,
              loopErasureDiagnostics,
              rawPath,
              simplifiedPath,
              simplifiedPointCount: simplifiedPath.length,
              maximumSimplificationSpanMeters: shortcutNodeSpan * data.config.planningCellSizeMeters,
              geometry,
              sampled,
              aligned,
              searchedViaAffinity,
              fittedViaAffinity,
              gradePenaltyExponent,
              turnCostWeight
            };
            break;
          } catch (error) {
            if (!(error instanceof RangeError) && !(error instanceof WorldRoutePlanningError)) throw error;
            rejectedGeometryAttempts.push(Object.freeze({
              gradePenaltyExponent,
              turnCostWeight,
              maximumSimplificationNodeSpan: shortcutNodeSpan,
              expandedNodes: search.expandedNodes,
              rawPathNodeCount: rawPath.length,
              pathSignature,
              simplifiedPointCount: simplifiedPath.length,
              code: error.code || 'ROAD_GEOMETRY_REJECTED',
              message: error.message,
              details: Object.freeze({ ...(error.details || {}) })
            }));
          }
        }
        if (selected) break;
      }
      if (selected) break;
    }
    if (!selected) {
      const attemptDiagnostics = rejectedGeometryAttempts.map(attempt => ({
        gradePenaltyExponent: attempt.gradePenaltyExponent,
        turnCostWeight: attempt.turnCostWeight,
        maximumSimplificationNodeSpan: attempt.maximumSimplificationNodeSpan,
        expandedNodes: attempt.expandedNodes,
        rawPathNodeCount: attempt.rawPathNodeCount,
        pathSignature: attempt.pathSignature,
        simplifiedPointCount: attempt.simplifiedPointCount,
        code: attempt.code,
        reason: attempt.message,
        details: attempt.details
      }));
      throw new WorldRoutePlanningError('NO_FEASIBLE_ROUTE_GEOMETRY',
        'No deterministic route-search pass produced curvature-bounded horizontal geometry and a valid vertical road profile.',
        {
          rejectedGeometryAttempts: Object.freeze(rejectedGeometryAttempts),
          rejectedPathCandidates: Object.freeze(rejectedPathCandidates),
          uniquePathSearchCount: attemptedPathSignatures.size,
          duplicatePathSearchesSkipped,
          gradePenaltyExponents,
          attemptDiagnostics: JSON.stringify(attemptDiagnostics)
        });
    }
    const { search, preLoopErasurePath, loopErasureDiagnostics, rawPath, simplifiedPath, simplifiedPointCount, maximumSimplificationSpanMeters, geometry, sampled, aligned, searchedViaAffinity, fittedViaAffinity, gradePenaltyExponent, turnCostWeight } = selected;
    // Diagnostic-only stage audits identify whether a self-crossing originates
    // in the grid path, shortcut simplification, or curvature fitting.
    const pathStageSelfIntersections = diagnoseSelfIntersections
      ? Object.freeze({
          preLoopErasure: measureWorldRouteSelfIntersections(preLoopErasurePath, {
            cellSizeMeters: 250, closedLoop: false, maximumExamples: 3
          }),
          raw: measureWorldRouteSelfIntersections(rawPath, {
            cellSizeMeters: 250, closedLoop: false, maximumExamples: 3
          }),
          simplified: measureWorldRouteSelfIntersections(simplifiedPath, {
            cellSizeMeters: 250, closedLoop: false, maximumExamples: 3
          }),
          fitted: measureWorldRouteSelfIntersections(geometry.points, {
            cellSizeMeters: 250, closedLoop: false, maximumExamples: 3
          })
        })
      : null;
    return Object.freeze({
      schemaVersion: 1,
      plannerVersion: data.config.plannerVersion,
      worldId: data.world.worldId,
      id,
      from,
      to,
      regionId,
      seed,
      routeIntent: normalizedIntent,
      intermediateRegions: Object.freeze([...intendedRegions]),
      points: aligned.points,
      lengthMeters: sampled.lengthMeters,
      horizontalLengthMeters: sampled.lengthMeters,
      roadLengthMeters: aligned.metrics.roadLengthMeters,
      metrics: Object.freeze({ ...sampled.metrics, ...aligned.metrics }),
      search: Object.freeze({
        expandedNodes: search.expandedNodes,
        expandedHeadingStates: search.expandedHeadingStates,
        expandedGridNodes: search.expandedGridNodes,
        curvatureFeasibilityRejectedTransitions: search.curvatureFeasibilityRejectedTransitions,
        coarseExpandedNodes: search.coarseExpandedNodes || 0,
        corridorHalfWidthMeters: search.corridorHalfWidthMeters ?? null,
        searchStrategy: search.searchStrategy || 'fine-grid',
        totalExpandedNodes,
        gradePenaltyExponent,
        maximumSimplificationSpanMeters,
        originalPathNodeCount: search.originalPathNodeCount,
        rawPathNodeCount: rawPath.length,
        loopErasedNodeCount: search.loopErasedNodeCount,
        loopErasure: loopErasureDiagnostics,
        simplifiedPointCount,
        curvatureFitPointCount: geometry.points.length,
        smoothedCornerCount: geometry.smoothedCornerCount,
        generatedCurveSamples: geometry.generatedCurveSamples,
        maximumFittedCurvaturePerMeter: geometry.maximumCurvaturePerMeter,
        outputSampleCount: sampled.points.length,
        profileSampleSpacingMeters,
        startTangent: normalizedStartTangent,
        endTangent: normalizedEndTangent,
        viaIntentAffinity: fittedViaAffinity,
        searchedViaIntentAffinity: searchedViaAffinity,
        pathStageSelfIntersections,
        turnCostWeight,
        configuredTurnCostWeight,
        usedTurnCostFallback: turnCostWeight !== configuredTurnCostWeight,
        gridNodeCount: data.count,
        traversableNodeCount: data.validNodeCount
      })
    });
  }
}
