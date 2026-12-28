import { deriveWorldSeed, normalizeWorldSeed } from './WorldSeed.js';
import { getWorldGeographicConnection } from './WorldGeographyGraph.js';
import { WORLD_REGION_IDS } from './WorldSchema.js';
import { validateWorldBounds } from './WorldCoordinates.js';

export const WORLD_ROUTE_PLANNER_VERSION = 3;
export const CUP_MARKER_COUNT = 5;
export const CUP_MARKER_INTERVAL_METERS = 1609.34;

const EPSILON = 1e-8;

function requirePositive(value, label) {
  if (!Number.isFinite(value) || value <= 0) {
    throw new RangeError(label + ' must be positive and finite.');
  }
  return value;
}

function validateWorld(world) {
  if (!world || typeof world.worldId !== 'string' || !world.worldId ||
      !Number.isInteger(world.generatorVersion) || world.generatorVersion < 1 ||
      !Number.isInteger(world.seed) || !Array.isArray(world.regions)) {
    throw new TypeError('Route planning requires a generated world descriptor.');
  }
  if (!Number.isInteger(world.seed) || world.seed < 0 || world.seed > 0xffffffff) {
    throw new TypeError('Route planning requires a normalized unsigned world seed.');
  }
  validateWorldBounds(world.bounds);
  if (world.worldId !== 'world-v' + world.generatorVersion + '-' + world.seed.toString(16).padStart(8, '0')) {
    throw new TypeError('Route planning requires a world ID matching its generator version and seed.');
  }
  const byId = new Map(world.regions.map(region => [region.id, region]));
  if (byId.size !== world.regions.length) throw new TypeError('World region IDs must be unique.');
  for (const id of WORLD_REGION_IDS) {
    const region = byId.get(id);
    if (!region || !Number.isFinite(region.core?.x) || !Number.isFinite(region.core?.z) ||
        !Number.isFinite(region.footprint?.radiusX) || !Number.isFinite(region.footprint?.radiusZ)) {
      throw new TypeError('World route planning requires a valid core and footprint for ' + id + '.');
    }
  }
  return byId;
}

export function createCupHeatRequirement({
  markerCount = CUP_MARKER_COUNT,
  markerIntervalMeters = CUP_MARKER_INTERVAL_METERS,
  leadInMeters = 0,
  runoutMeters = 0
} = {}) {
  if (!Number.isInteger(markerCount) || markerCount < 1) {
    throw new RangeError('Cup marker count must be a positive integer.');
  }
  requirePositive(markerIntervalMeters, 'Cup marker interval');
  if (!Number.isFinite(leadInMeters) || leadInMeters < 0 ||
      !Number.isFinite(runoutMeters) || runoutMeters < 0) {
    throw new RangeError('Cup lead-in and runout must be finite non-negative distances.');
  }
  const markerProgressionMeters = markerCount * markerIntervalMeters;
  return Object.freeze({
    markerCount,
    markerIntervalMeters,
    markerProgressionMeters,
    leadInMeters,
    runoutMeters,
    requiredCoreLengthMeters: markerProgressionMeters + leadInMeters + runoutMeters
  });
}

function validateHeatRequirement(requirement) {
  if (!requirement || !Number.isInteger(requirement.markerCount) || requirement.markerCount < 1 ||
      !Number.isFinite(requirement.markerIntervalMeters) || requirement.markerIntervalMeters <= 0 ||
      !Number.isFinite(requirement.leadInMeters) || requirement.leadInMeters < 0 ||
      !Number.isFinite(requirement.runoutMeters) || requirement.runoutMeters < 0) {
    throw new TypeError('Route planner heat requirement is incomplete or invalid.');
  }
  const markerProgressionMeters = requirement.markerCount * requirement.markerIntervalMeters;
  const requiredCoreLengthMeters = markerProgressionMeters + requirement.leadInMeters + requirement.runoutMeters;
  if (!Number.isFinite(requirement.markerProgressionMeters) ||
      !Number.isFinite(requirement.requiredCoreLengthMeters) ||
      Math.abs(requirement.markerProgressionMeters - markerProgressionMeters) > EPSILON ||
      Math.abs(requirement.requiredCoreLengthMeters - requiredCoreLengthMeters) > EPSILON) {
    throw new RangeError('Route planner heat requirement totals do not match its marker and buffer values.');
  }
  return createCupHeatRequirement({
    markerCount: requirement.markerCount,
    markerIntervalMeters: requirement.markerIntervalMeters,
    leadInMeters: requirement.leadInMeters,
    runoutMeters: requirement.runoutMeters
  });
}

export function createWorldRoutePlannerConfig({
  planningCellSizeMeters,
  routeSampleSpacingMeters,
  frameSampleSpacingMeters,
  corePortalInsetFraction,
  coreJoinBlendLengthMeters,
  heatRequirement = createCupHeatRequirement(),
  minimumWaterClearanceMeters,
  minimumLandMask,
  minimumRoadSuitability,
  minimumRegionWeight,
  maximumTerrainSlope,
  maximumVerticalDeviationMeters,
  maximumSustainedGrade,
  maximumExceptionalGrade,
  maximumExceptionalGradeDistanceMeters,
  maximumSearchExpansions,
  maximumHorizontalCurvaturePerMeter = 0.00068,
  turnCostWeight = 0.2,
  minimumRoadSeparationMeters,
  allowBridges
} = {}) {
  requirePositive(planningCellSizeMeters, 'Route planning cell size');
  requirePositive(routeSampleSpacingMeters, 'Route sample spacing');
  requirePositive(frameSampleSpacingMeters, 'Frame sample spacing');
  if (frameSampleSpacingMeters > routeSampleSpacingMeters + EPSILON) {
    throw new RangeError('Frame sample spacing cannot exceed route sample spacing.');
  }
  requirePositive(coreJoinBlendLengthMeters, 'Core/connector join blend length');
  if (coreJoinBlendLengthMeters < frameSampleSpacingMeters * 2) {
    throw new RangeError('Core/connector join blend must span at least two frame samples.');
  }
  if (!Number.isFinite(corePortalInsetFraction) || corePortalInsetFraction <= 0 || corePortalInsetFraction >= 0.9) {
    throw new RangeError('Core portal inset fraction must be greater than zero and less than 0.9.');
  }
  if (routeSampleSpacingMeters > planningCellSizeMeters + EPSILON) {
    throw new RangeError('Route sample spacing cannot exceed the planning cell size.');
  }
  const normalizedHeatRequirement = validateHeatRequirement(heatRequirement);
  if (!Number.isFinite(minimumWaterClearanceMeters) || minimumWaterClearanceMeters < 0) {
    throw new RangeError('Minimum water clearance must be finite and non-negative.');
  }
  for (const [value, label] of [
    [minimumLandMask, 'Minimum land mask'],
    [minimumRoadSuitability, 'Minimum road suitability'],
    [minimumRegionWeight, 'Minimum region weight']
  ]) {
    if (!Number.isFinite(value) || value < 0 || value > 1) {
      throw new RangeError(label + ' must be between zero and one.');
    }
  }
  requirePositive(maximumTerrainSlope, 'Maximum terrain slope');
  requirePositive(maximumVerticalDeviationMeters, 'Maximum road vertical deviation');
  requirePositive(maximumSustainedGrade, 'Maximum sustained grade');
  if (!Number.isFinite(maximumExceptionalGrade) ||
      maximumExceptionalGrade < maximumSustainedGrade || maximumExceptionalGrade > 1) {
    throw new RangeError('Maximum exceptional grade must be at least the sustained grade and no greater than one.');
  }
  if (!Number.isFinite(maximumExceptionalGradeDistanceMeters) ||
      maximumExceptionalGradeDistanceMeters < 0) {
    throw new RangeError('Exceptional-grade distance must be finite and non-negative.');
  }
  if (!Number.isInteger(maximumSearchExpansions) || maximumSearchExpansions < 1) {
    throw new RangeError('Maximum search expansions must be a positive integer.');
  }
  requirePositive(maximumHorizontalCurvaturePerMeter, 'Maximum horizontal curvature');
  if (!Number.isFinite(turnCostWeight) || turnCostWeight < 0 || turnCostWeight > 2) {
    throw new RangeError('Turn cost weight must be between zero and two.');
  }
  requirePositive(minimumRoadSeparationMeters, 'Minimum road separation');
  if (typeof allowBridges !== 'boolean') throw new TypeError('allowBridges must be explicitly configured as boolean.');
  return Object.freeze({
    plannerVersion: WORLD_ROUTE_PLANNER_VERSION,
    planningCellSizeMeters,
    routeSampleSpacingMeters,
    frameSampleSpacingMeters,
    corePortalInsetFraction,
    coreJoinBlendLengthMeters,
    heatRequirement: normalizedHeatRequirement,
    minimumWaterClearanceMeters,
    minimumLandMask,
    minimumRoadSuitability,
    minimumRegionWeight,
    maximumTerrainSlope,
    maximumVerticalDeviationMeters,
    maximumSustainedGrade,
    maximumExceptionalGrade,
    maximumExceptionalGradeDistanceMeters,
    maximumSearchExpansions,
    maximumHorizontalCurvaturePerMeter,
    turnCostWeight,
    minimumRoadSeparationMeters,
    allowBridges
  });
}

export function createCupRouteRequest({ world, selectedRegions, eventSeed, heatRequirement } = {}) {
  validateWorld(world);
  if (!Array.isArray(selectedRegions) || selectedRegions.length !== 3 ||
      new Set(selectedRegions).size !== 3 ||
      selectedRegions.some(id => !WORLD_REGION_IDS.includes(id))) {
    throw new TypeError('Cup route requests require three distinct registered environment IDs.');
  }
  const normalizedSeed = normalizeWorldSeed(eventSeed);
  const normalizedHeatRequirement = validateHeatRequirement(heatRequirement || createCupHeatRequirement());
  const connectors = [];
  for (let index = 0; index < selectedRegions.length - 1; index++) {
    const from = selectedRegions[index];
    const to = selectedRegions[index + 1];
    const connection = getWorldGeographicConnection(from, to);
    if (!connection) throw new RangeError('No geographic connector is registered for ' + from + ' to ' + to + '.');
    connectors.push(Object.freeze({
      from,
      to,
      connectionId: connection.connection.id,
      direction: connection.direction,
      intermediateRegions: connection.via
    }));
  }
  return Object.freeze({
    schemaVersion: 1,
    plannerVersion: WORLD_ROUTE_PLANNER_VERSION,
    mode: 'cup',
    worldId: world.worldId,
    worldSeed: world.seed >>> 0,
    eventSeed: normalizedSeed,
    regionOrder: Object.freeze([...selectedRegions]),
    connectors: Object.freeze(connectors),
    heatRequirement: normalizedHeatRequirement
  });
}

function permutations(items) {
  if (items.length <= 1) return [items];
  const output = [];
  for (let i = 0; i < items.length; i++) {
    const head = items[i];
    const tail = items.slice(0, i).concat(items.slice(i + 1));
    for (const rest of permutations(tail)) output.push([head, ...rest]);
  }
  return output;
}

function cycleLength(order, regions) {
  let total = 0;
  for (let i = 0; i < order.length; i++) {
    const a = regions.get(order[i]).core;
    const b = regions.get(order[(i + 1) % order.length]).core;
    total += Math.hypot(b.x - a.x, b.z - a.z);
  }
  return total;
}

export function enumerateEndlessCycleCandidates({ world, routeSeed } = {}) {
  const regions = validateWorld(world);
  const seed = normalizeWorldSeed(routeSeed ?? world.seed);
  const anchor = 'coast';
  const remaining = WORLD_REGION_IDS.filter(id => id !== anchor);
  const candidates = [];
  for (const permutation of permutations(remaining)) {
    // Fixing the coast anchor removes rotational duplicates. Keeping one
    // orientation removes the equivalent reverse traversal.
    if (permutation[0] > permutation[permutation.length - 1]) continue;
    const order = [anchor, ...permutation];
    const connectors = [];
    let valid = true;
    for (let i = 0; i < order.length; i++) {
      const from = order[i];
      const to = order[(i + 1) % order.length];
      const connection = getWorldGeographicConnection(from, to);
      if (!connection) { valid = false; break; }
      connectors.push(Object.freeze({
        from, to,
        connectionId: connection.connection.id,
        direction: connection.direction,
        intermediateRegions: connection.via
      }));
    }
    if (!valid) continue;
    const geometricLowerBoundMeters = cycleLength(order, regions);
    const tieBreakSeed = deriveWorldSeed(seed, 'route.endless-cycle-order', order.join('>'));
    candidates.push(Object.freeze({
      order: Object.freeze(order),
      connectors: Object.freeze(connectors),
      geometricLowerBoundMeters,
      tieBreakSeed
    }));
  }
  candidates.sort((a, b) =>
    a.geometricLowerBoundMeters - b.geometricLowerBoundMeters ||
    a.tieBreakSeed - b.tieBreakSeed
  );
  return Object.freeze(candidates);
}

export function createRouteCapacityReport({
  requiredCoreLengthMeters,
  coreLengthsByRegion,
  connectorLengthsByPair = {}
} = {}) {
  requirePositive(requiredCoreLengthMeters, 'Required environment-core length');
  if (!coreLengthsByRegion || typeof coreLengthsByRegion !== 'object' || Array.isArray(coreLengthsByRegion)) {
    throw new TypeError('Core route lengths must be supplied by environment ID.');
  }
  const coreCapacity = WORLD_REGION_IDS.map(regionId => {
    const available = coreLengthsByRegion[regionId];
    if (!Number.isFinite(available) || available < 0) {
      throw new TypeError('A finite non-negative core route length is required for ' + regionId + '.');
    }
    const deficit = Math.max(0, requiredCoreLengthMeters - available);
    return Object.freeze({
      regionId,
      availableLengthMeters: available,
      requiredLengthMeters: requiredCoreLengthMeters,
      deficitMeters: deficit,
      sufficient: deficit <= EPSILON
    });
  });
  const connectorLengths = Object.entries(connectorLengthsByPair).map(([pairId, lengthMeters]) => {
    if (!Number.isFinite(lengthMeters) || lengthMeters <= 0) {
      throw new TypeError('Connector length must be positive and finite: ' + pairId + '.');
    }
    return Object.freeze({ pairId, lengthMeters });
  });
  return Object.freeze({
    requiredCoreLengthMeters,
    coreCapacity: Object.freeze(coreCapacity),
    connectorLengths: Object.freeze(connectorLengths),
    accepted: coreCapacity.every(entry => entry.sufficient),
    rejectedRegions: Object.freeze(coreCapacity.filter(entry => !entry.sufficient).map(entry => entry.regionId))
  });
}

export function validateWorldRoutePlannerConfig(config) {
  if (!config || config.plannerVersion !== WORLD_ROUTE_PLANNER_VERSION) {
    throw new TypeError('Unsupported or missing world route planner version.');
  }
  return createWorldRoutePlannerConfig(config);
}
