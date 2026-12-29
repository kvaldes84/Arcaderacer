import assert from 'node:assert/strict';
import { generateWorldDescriptor } from '../src/world/ProceduralWorldGenerator.js';
import { createWorldRoutePlannerConfig } from '../src/world/WorldRoutePlannerContracts.js';
import { calculateWorldRouteTurnPenalty, eraseRepeatedWorldRouteGridNodes, isWorldRoutePortalHeadingCompatible, WorldRoutePlanningError, WorldRouteSearch } from '../src/world/WorldRouteSearch.js';

const straightTurnCost = calculateWorldRouteTurnPenalty(1, 1, 100, 0.2);
const fortyFiveDegreeTurnCost = calculateWorldRouteTurnPenalty(1, 2, 100, 0.2);
const ninetyDegreeTurnCost = calculateWorldRouteTurnPenalty(1, 4, 100, 0.2);
const reversalTurnCost = calculateWorldRouteTurnPenalty(1, 6, 100, 0.2);
assert.equal(straightTurnCost, 0);
assert.ok(fortyFiveDegreeTurnCost > 0);
assert.ok(ninetyDegreeTurnCost > fortyFiveDegreeTurnCost);
assert.ok(reversalTurnCost > ninetyDegreeTurnCost);
assert.deepEqual(eraseRepeatedWorldRouteGridNodes([0, 1, 2, 3, 2, 4]), [0, 1, 2, 4],
  'loop erasure removes a repeated-node cycle while retaining the outgoing path');
assert.deepEqual(eraseRepeatedWorldRouteGridNodes([0, 1, 2, 3, 1, 4, 5, 3, 6]),
  [0, 1, 4, 5, 3, 6],
  'loop erasure handles nested and later repeated nodes deterministically');
assert.deepEqual(eraseRepeatedWorldRouteGridNodes([0, 1, 1, 2]), [0, 1, 2],
  'loop erasure removes adjacent duplicate nodes');
assert.deepEqual(eraseRepeatedWorldRouteGridNodes([0, 1, 2]), [0, 1, 2],
  'loop erasure preserves already-simple paths');
assert.throws(() => eraseRepeatedWorldRouteGridNodes([0, -1, 2]), /non-negative integer/);

assert.throws(() => calculateWorldRouteTurnPenalty(-1, 1, 100, 0.2), /direction indices/);
assert.throws(() => calculateWorldRouteTurnPenalty(1, 1, 100, -1), /distance and weight/);

const northPortalTangent = Object.freeze({ x: 0, z: 1 });
assert.equal(isWorldRoutePortalHeadingCompatible(0, 1, northPortalTangent), true);
assert.equal(isWorldRoutePortalHeadingCompatible(1, 1, northPortalTangent), true,
  'an exact 45-degree right diagonal remains inside the inclusive portal-heading limit');
assert.equal(isWorldRoutePortalHeadingCompatible(-1, 1, northPortalTangent), true,
  'an exact 45-degree left diagonal remains inside the inclusive portal-heading limit');
assert.equal(isWorldRoutePortalHeadingCompatible(1, 0, northPortalTangent), false,
  'a 90-degree mismatch remains outside the portal-heading limit');
assert.equal(isWorldRoutePortalHeadingCompatible(0, -1, northPortalTangent), false,
  'a 180-degree reversal remains outside the portal-heading limit');
assert.throws(() => isWorldRoutePortalHeadingCompatible(0, 0, northPortalTangent), /non-zero horizontal length/);

const bounds = Object.freeze({ minX: -60000, maxX: 60000, minZ: -60000, maxZ: 60000 });
const world = generateWorldDescriptor({ seed: 87231, bounds });
const config = createWorldRoutePlannerConfig({
  planningCellSizeMeters: 250,
  routeSampleSpacingMeters: 125,
  frameSampleSpacingMeters: 62.5,
  corePortalInsetFraction: 0.55,
  coreJoinBlendLengthMeters: 500,
  minimumWaterClearanceMeters: 0,
  minimumLandMask: 0.4,
  minimumRoadSuitability: 0.01,
  minimumRegionWeight: 0.12,
  maximumTerrainSlope: 0.9,
  maximumVerticalDeviationMeters: 20,
  maximumSustainedGrade: 0.8,
  maximumExceptionalGrade: 0.95,
  maximumExceptionalGradeDistanceMeters: 10000,
  maximumSearchExpansions: 100000,
  maximumHorizontalCurvaturePerMeter: 0.01,
  minimumRoadSeparationMeters: 35,
  allowBridges: false
});
const search = new WorldRouteSearch(world, config);
const summary = search.getGridSummary();
assert.ok(summary.nodeCount > 10000);
assert.ok(summary.traversableNodeCount > 0);
assert.equal(summary.planningCellSizeMeters, 250);
assert.ok(summary.coarseGridNodeCount > 0);
assert.ok(summary.coarseGridNodeCount < summary.nodeCount);
assert.equal(summary.coarsePlanningCellSizeMeters, 500);

const coast = world.regions.find(region => region.id === 'coast');
const city = world.regions.find(region => region.id === 'city');
const corridorRequest = {
  id: 'coast-to-city-test',
  from: 'coast',
  to: 'city',
  start: coast.core,
  end: city.core,
  routeIntent: {
    landformIntent: 'coastal-plain-to-arid-upland',
    elevationTrend: 'gentle-rise-then-open-lowland',
    climateTrend: 'warmer-and-drier',
    via: ['inland-coastal-hills', 'dry-foothills', 'arid-upland']
  },
  routeSeed: 991
};
const diagnosticCorridorRequest = { ...corridorRequest, diagnoseSelfIntersections: true };
const corridor = search.planCorridor(diagnosticCorridorRequest);
assert.equal(corridor.worldId, world.worldId);
assert.equal(corridor.id, corridorRequest.id);
assert.deepEqual(corridor.intermediateRegions, corridorRequest.routeIntent.via);
assert.ok(Number.isFinite(corridor.metrics.minimumTemperatureC));
assert.ok(Number.isFinite(corridor.metrics.maximumMoisture));
assert.equal(corridor.points.length, corridor.search.outputSampleCount);
assert.equal(corridor.search.turnCostWeight, config.turnCostWeight);
assert.equal(corridor.search.expandedHeadingStates, corridor.search.expandedNodes);
assert.equal(corridor.search.searchStrategy, 'hierarchical');
assert.ok(corridor.search.coarseExpandedNodes > 0);
assert.ok(corridor.search.corridorHalfWidthMeters > 0);
assert.ok(corridor.search.totalExpandedNodes >=
  corridor.search.coarseExpandedNodes + corridor.search.expandedNodes);
assert.ok(corridor.search.expandedGridNodes <= corridor.search.expandedHeadingStates);
assert.ok(Number.isInteger(corridor.search.curvatureFeasibilityRejectedTransitions));
assert.ok(corridor.search.viaIntentAffinity);
assert.ok(corridor.search.loopErasure);
assert.equal(corridor.search.loopErasure.removedNodeCount, corridor.search.loopErasedNodeCount);
assert.equal(corridor.search.loopErasure.outputNodeCount, corridor.search.rawPathNodeCount);
assert.equal(
  corridor.search.originalPathNodeCount - corridor.search.rawPathNodeCount,
  corridor.search.loopErasedNodeCount
);

assert.ok(corridor.search.searchedViaIntentAffinity);
assert.ok(Number.isFinite(corridor.search.viaIntentAffinity.averageAffinity));
assert.ok(corridor.search.viaIntentAffinity.averageAffinity >=
  corridor.search.searchedViaIntentAffinity.averageAffinity - 0.08,
  'fitted geometry preserves the A* route’s geographic via-region affinity');
assert.ok(corridor.search.maximumSimplificationSpanMeters > 0);
assert.ok(corridor.search.maximumSimplificationSpanMeters <= config.planningCellSizeMeters * 48);
assert.ok(corridor.points.length > 2);
assert.ok(corridor.search.pathStageSelfIntersections);
assert.equal(corridor.search.pathStageSelfIntersections.raw.conflictCount, 0,
  'diagnostic mode reports whether the raw grid path self-intersects');
assert.equal(corridor.search.pathStageSelfIntersections.simplified.conflictCount, 0,
  'diagnostic mode reports whether simplification introduces self-intersections');
assert.equal(corridor.search.pathStageSelfIntersections.fitted.conflictCount, 0,
  'diagnostic mode reports whether curve fitting introduces self-intersections');
assert.ok(corridor.metrics.maximumCurvature <= config.maximumHorizontalCurvaturePerMeter * 1.05);
const sampledHorizontalLengthMeters = corridor.points.slice(1).reduce((sum, point, index) => {
  const previous = corridor.points[index];
  return sum + Math.hypot(point.x - previous.x, point.z - previous.z);
}, 0);
assert.ok(corridor.roadLengthMeters + 1e-6 >= sampledHorizontalLengthMeters,
  'Engineered road length must not be shorter than its emitted horizontal sample polyline.');
assert.ok(corridor.lengthMeters > Math.hypot(
  city.core.x - coast.core.x, city.core.z - coast.core.z
) - 1);
assert.ok(corridor.points.every(point =>
  Number.isFinite(point.x) && Number.isFinite(point.y) && Number.isFinite(point.z) &&
  point.slope <= config.maximumTerrainSlope &&
  point.roadSuitability >= config.minimumRoadSuitability &&
  point.waterDistanceMeters >= config.minimumWaterClearanceMeters
));
assert.ok(corridor.points.every(point =>
  Number.isFinite(point.terrainElevationMeters) &&
  Math.abs(point.cutFillMeters) <= config.maximumVerticalDeviationMeters
));
for (let i = 1; i < corridor.points.length; i++) {
  const previous = corridor.points[i - 1], current = corridor.points[i];
  const horizontalDistance = Math.hypot(current.x - previous.x, current.z - previous.z);
  const roadGrade = Math.abs(current.y - previous.y) / Math.max(1e-9, horizontalDistance);
  assert.ok(roadGrade <= config.maximumSustainedGrade + 1e-6);
}
assert.ok(corridor.metrics.maximumAbsoluteGrade <= config.maximumExceptionalGrade);
assert.ok(corridor.metrics.maximumExceptionalGradeRunMeters <= config.maximumExceptionalGradeDistanceMeters + 1e-6);
assert.ok(corridor.metrics.minimumRoadSuitability >= config.minimumRoadSuitability);
assert.deepEqual(corridor, search.planCorridor(diagnosticCorridorRequest),
  'same world, config, request and seed reproduce the same sampled corridor');

const coastStart = { x: coast.core.x, z: coast.core.z - coast.footprint.radiusZ * 0.1 };
const coastEnd = { x: coast.core.x, z: coast.core.z + coast.footprint.radiusZ * 0.1 };
const coastCore = search.planCorridor({
  id: 'coast-core-test',
  from: 'coast',
  to: 'coast-core-exit',
  start: coastStart,
  end: coastEnd,
  regionId: 'coast',
  routeSeed: 123
});
assert.ok(coastCore.lengthMeters > 8000);
const coastCoreSampledHorizontalLengthMeters = coastCore.points.slice(1).reduce((sum, point, index) => {
  const previous = coastCore.points[index];
  return sum + Math.hypot(point.x - previous.x, point.z - previous.z);
}, 0);
assert.ok(coastCore.roadLengthMeters + 1e-6 >= coastCoreSampledHorizontalLengthMeters,
  'Engineered core road length must not be shorter than its emitted horizontal sample polyline.');
assert.ok(coastCore.points.every(point => point.regionWeight >= config.minimumRegionWeight),
  'region-core corridors must remain inside their required region influence');

assert.throws(() => search.planCorridor({
  id: 'bad-portal', from: 'coast', to: 'city',
  start: { x: 90000, z: 0 }, end: city.core
}), /inside the generated world bounds/);
assert.throws(() => search.planCorridor({
  id: 'bad-region', from: 'coast', to: 'city',
  start: coast.core, end: city.core, regionId: 'forest-edge'
}), /Unknown world core region/);
assert.throws(() => search.planCorridor({
  id: 'bad-bridge', from: 'coast', to: 'city',
  start: coast.core, end: city.core, routeSeed: NaN
}), /finite number or non-empty string/);
assert.throws(() => new WorldRouteSearch(world, {
  ...config, allowBridges: true
}), /Bridge corridors are not enabled/);
assert.throws(() => new WorldRouteSearch(world, {
  ...config, minimumLandMask: undefined
}), /Minimum land mask/);
assert.throws(() => new WorldRouteSearch(world, {
  ...config, plannerVersion: 999
}), /Unsupported or missing world route planner version/);

const restrictive = createWorldRoutePlannerConfig({
  planningCellSizeMeters: 250,
  routeSampleSpacingMeters: 125,
  corePortalInsetFraction: 0.55,
  coreJoinBlendLengthMeters: 500,
  minimumWaterClearanceMeters: 0,
  minimumLandMask: 0.4,
  minimumRoadSuitability: 0.01,
  minimumRegionWeight: 0.12,
  maximumTerrainSlope: 0.9,
  maximumVerticalDeviationMeters: 20,
  maximumSustainedGrade: 0.8,
  maximumExceptionalGrade: 0.95,
  maximumExceptionalGradeDistanceMeters: 10000,
  maximumSearchExpansions: 1,
  minimumRoadSeparationMeters: 35,
  allowBridges: false,
  frameSampleSpacingMeters: 62.5
});
const limited = new WorldRouteSearch(world, restrictive);
assert.throws(() => limited.planCorridor(corridorRequest), error =>
  error instanceof WorldRoutePlanningError && error.code === 'SEARCH_BUDGET_EXCEEDED'
);

console.log('world route corridor search checks passed.');
