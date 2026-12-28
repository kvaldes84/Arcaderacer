import assert from 'node:assert/strict';
import { generateWorldDescriptor } from '../src/world/ProceduralWorldGenerator.js';
import { createWorldRoutePlannerConfig } from '../src/world/WorldRoutePlannerContracts.js';
import { planWorldRouteNetwork } from '../src/world/WorldRouteNetworkPlanner.js';
import { assembleWorldEndlessLoop } from '../src/world/WorldRouteLoopAssembler.js';
import { resolveWorldCupRoutePath, resolveWorldRouteTransferPath } from '../src/world/WorldRoutePathResolver.js';

const bounds = Object.freeze({ minX: -60000, maxX: 60000, minZ: -60000, maxZ: 60000 });
const world = generateWorldDescriptor({ seed: 87231, bounds });
const config = createWorldRoutePlannerConfig({
  planningCellSizeMeters: 1000,
  routeSampleSpacingMeters: 500,
  frameSampleSpacingMeters: 100,
  corePortalInsetFraction: 0.55,
  coreJoinBlendLengthMeters: 250,
  minimumWaterClearanceMeters: 0,
  minimumLandMask: 0.3,
  minimumRoadSuitability: 0.01,
  minimumRegionWeight: 0.04,
  maximumTerrainSlope: 0.95,
  maximumVerticalDeviationMeters: 20,
  maximumSustainedGrade: 0.9,
  maximumExceptionalGrade: 0.99,
  maximumExceptionalGradeDistanceMeters: 100000,
  maximumSearchExpansions: 30000,
  // This 1 km grid exercises network topology, not the strict road-radius envelope.
  // The dedicated 250 m quality profile enforces the production curvature limit.
  maximumHorizontalCurvaturePerMeter: 0.01,
  minimumRoadSeparationMeters: 35,
  allowBridges: false
});
let network;
try {
  network = planWorldRouteNetwork({ world, config, routeSeed: 90210 });
} catch (error) {
  console.log('world route network planner rejected: ' + JSON.stringify({
    code: error.code,
    message: error.message,
    rejectedCycleCandidates: error.details?.rejectedCycleCandidates,
    failures: error.details?.failures,
    missingTransfers: error.details?.missingTransfers
  }));
  throw error;
}
assert.equal(network.worldId, world.worldId);
assert.equal(network.summary.coreCorridorCount, 5);
assert.ok(network.summary.directedConnectorCount > 0 && network.summary.directedConnectorCount <= 20);
assert.equal(network.summary.logicalDirectedPairCount, 20);
assert.equal(network.summary.endlessCycleCandidateCount, 12);
assert.equal(network.summary.attemptedEndlessCycleCandidateCount,
  network.summary.rejectedCycleCandidateCount + 1);
assert.equal(network.summary.endlessCycleConnectorCount, 5);
assert.equal(
  network.summary.reusedDirectedConnectorCount + network.summary.reroutedEndlessConnectorCount,
  5,
  'each selected Endless connector must be accounted for as reused or rerouted'
);
assert.equal(
  network.summary.reusedDirectedConnectorCount,
  Object.entries(network.endlessConnectorsByPair).filter(([pairId, corridor]) =>
    corridor.search === network.connectorsByPair[pairId].search
  ).length,
  'reuse diagnostics must match actual directed connector object reuse'
);
assert.equal(network.endlessCycleCandidates.length, 1);
assert.equal(network.canonicalRegionOrder.length, 5);
assert.equal(Object.keys(network.endlessConnectorsByPair).length, 5);
assert.ok(Math.abs(
  network.summary.totalEndlessCycleConnectorLengthMeters -
  Object.values(network.endlessConnectorsByPair).reduce((sum, corridor) => sum + corridor.roadLengthMeters, 0)
) < 1e-4);
assert.equal(network.summary.failedDirectedConnectorCount, network.connectorFailures.length);
assert.equal(Object.keys(network.routePathsByPair).length, 20);
assert.equal(
  network.summary.maximumCupTransferLengthMeters,
  Math.max(...Object.values(network.routePathsByPair).map(path => path.routeLengthMeters))
);
assert.ok(network.summary.totalSearchExpandedNodes > 0);
assert.ok(network.summary.maximumGradePenaltyExponent >= 2 && network.summary.maximumGradePenaltyExponent <= 6);
assert.ok(network.summary.maximumRoadGrade <= config.maximumExceptionalGrade + 1e-6);
assert.ok(network.summary.maximumExceptionalGradeRunMeters <= config.maximumExceptionalGradeDistanceMeters + 1e-6);
assert.ok(network.summary.maximumVerticalDeviationMeters <= config.maximumVerticalDeviationMeters + 0.1);
assert.ok(Number.isFinite(network.summary.maximumGradeChangePer100m));
assert.ok(network.summary.minimumWaterClearanceMeters >= config.minimumWaterClearanceMeters);
assert.equal(network.capacityReport.accepted, true);
assert.equal(network.capacityReport.coreCapacity.length, 5);
assert.equal(network.capacityReport.requiredGameplayCoreLengthMeters, config.heatRequirement.requiredCoreLengthMeters);
assert.ok(Math.abs(network.capacityReport.joinBlendAllowanceMeters -
  config.coreJoinBlendLengthMeters * 2 * Math.sqrt(1 + config.maximumExceptionalGrade ** 2)) < 1e-6);
assert.ok(network.summary.totalCoreLengthMeters >= 5 * network.capacityReport.requiredCoreLengthMeters);
assert.ok(network.summary.totalDirectedConnectorLengthMeters > 0);

for (const [regionId, core] of Object.entries(network.coreCorridors)) {
  assert.equal(core.regionId, regionId);
  assert.ok(core.corridor.roadLengthMeters >= network.capacityReport.requiredCoreLengthMeters,
    regionId + ' core corridor must host a full Cup heat');
  assert.ok(core.portalAxisIndex >= 0 && core.portalAxisIndex < 8);
  assert.equal(core.portalCandidateCount, 8);
  assert.ok(core.corridor.points.every(point => point.regionWeight >= config.minimumRegionWeight));
  assert.deepEqual(core.entryPortal, core.corridor.points[0]);
  assert.deepEqual(core.exitPortal, core.corridor.points[core.corridor.points.length - 1]);
}

function shortestTransferCost(from, to, visited = new Set([from])) {
  if (from === to) return 0;
  let best = Infinity;
  for (const next of Object.keys(network.coreCorridors)) {
    if (visited.has(next) || !network.connectorsByPair[from + '>' + next]) continue;
    const connector = network.connectorsByPair[from + '>' + next];
    const intermediateCoreCost = next === to
      ? 0
      : network.coreCorridors[next].corridor.roadLengthMeters;
    const nextVisited = new Set(visited);
    nextVisited.add(next);
    best = Math.min(best,
      connector.roadLengthMeters + intermediateCoreCost +
      shortestTransferCost(next, to, nextVisited));
  }
  return best;
}
for (const [pairId, transfer] of Object.entries(network.routePathsByPair)) {
  const [from, to] = pairId.split('>');
  const resolved = resolveWorldRouteTransferPath(network, from, to);
  assert.ok(Math.abs(transfer.routeLengthMeters - shortestTransferCost(from, to)) < 1e-4,
    pairId + ' transfer must use the shortest feasible directed path');
  assert.equal(transfer.from, from);
  assert.equal(transfer.to, to);
  assert.equal(resolved.sections.length, transfer.sectionIds.length);
  assert.ok(resolved.routeLengthMeters > 0);
  assert.deepEqual(resolved.intermediateRegions, transfer.intermediateRegions);
  for (let index = 1; index < resolved.sections.length; index++) {
    const previousEnd = resolved.sections[index - 1].corridor.points.at(-1);
    const nextStart = resolved.sections[index].corridor.points[0];
    assert.ok(Math.hypot(
      previousEnd.x - nextStart.x,
      previousEnd.y - nextStart.y,
      previousEnd.z - nextStart.z
    ) < 1e-4, pairId + ' transfer sections must be spatially continuous');
  }
}
let orderedCupTriples = 0;
for (const a of Object.keys(network.coreCorridors)) {
  for (const b of Object.keys(network.coreCorridors)) {
    for (const c of Object.keys(network.coreCorridors)) {
      if (a === b || a === c || b === c) continue;
      const cupRoute = resolveWorldCupRoutePath(network, [a, b, c]);
      assert.deepEqual(cupRoute.regionOrder, [a, b, c]);
      assert.equal(cupRoute.transfers.length, 2);
      assert.ok(cupRoute.totalTransferLengthMeters > 0);
      orderedCupTriples++;
    }
  }
}
assert.equal(orderedCupTriples, 60);

const loop = assembleWorldEndlessLoop({ world, config, network, routeSeed: 90210 });
assert.equal(loop.worldId, world.worldId);
assert.equal(loop.schemaVersion, 1);
assert.equal(loop.regionOrder.length, 5);
assert.equal(new Set(loop.regionOrder).size, 5);
assert.equal(loop.capacityReport.accepted, true);
assert.equal(loop.intersectionAudit.conflictCount, 0);
assert.ok(loop.metrics.maximumAbsoluteGrade <= config.maximumExceptionalGrade + 1e-6);
assert.ok(loop.metrics.maximumExceptionalGradeRunMeters <= config.maximumExceptionalGradeDistanceMeters + 1e-6);
assert.ok(loop.metrics.maximumVerticalDeviationMeters <= config.maximumVerticalDeviationMeters + 0.1);
assert.equal(loop.candidateCount, network.summary.endlessCycleCandidateCount);
assert.equal(loop.attemptedCandidateCount, network.summary.attemptedEndlessCycleCandidateCount);
assert.equal(loop.assemblyCandidateCount, network.endlessCycleCandidates.length);
assert.equal(loop.acceptedCandidateCount + loop.rejectedCandidates.length, loop.assemblyCandidateCount);
assert.ok(loop.lengthMeters > 50000);
assert.ok(loop.metrics.roadLengthMeters >= loop.metrics.horizontalLengthMeters);
assert.equal(loop.points[0].station, 0);
assert.equal(loop.points.at(-1).station, loop.lengthMeters);
assert.ok(Math.abs(loop.lengthMeters - loop.metrics.roadLengthMeters) <= 1e-6);
assert.ok(loop.points.every((point, index) => index === 0 || point.station > loop.points[index - 1].station));
assert.ok(loop.points.length > 100);
assert.ok(loop.seam.positionErrorMeters <= 0.01);
assert.ok(loop.seam.tangentAngleRadians <= 0.0008726646259971648);
assert.ok(loop.seam.lateralAngleRadians <= 0.0008726646259971648);
assert.equal(loop.frameTable.frameMode, 'rotation-minimizing-parallel-transport');
for (const regionId of loop.regionOrder) {
  assert.ok(loop.coreSections[regionId].lengthMeters >= config.heatRequirement.requiredCoreLengthMeters);
}
assert.ok(loop.points.every(point =>
  point.slope <= config.maximumTerrainSlope &&
  point.roadSuitability >= config.minimumRoadSuitability &&
  Number.isFinite(point.terrainElevationMeters) &&
  Number.isFinite(point.cutFillMeters)
));
const repeatedLoop = assembleWorldEndlessLoop({ world, config, network, routeSeed: 90210 });
assert.equal(repeatedLoop.routeId, loop.routeId);
assert.equal(repeatedLoop.lengthMeters, loop.lengthMeters);
assert.deepEqual(repeatedLoop.regionOrder, loop.regionOrder);
assert.deepEqual(repeatedLoop.seam, loop.seam);
assert.throws(() => assembleWorldEndlessLoop({
  world: { ...world, worldId: 'other-world' }, config, network
}), /complete route network/);

assert.deepEqual(network.canonicalRegionOrder, network.endlessCycleCandidates[0].order);
for (const [pairId, corridor] of Object.entries(network.endlessConnectorsByPair)) {
  const [from, to] = pairId.split('>');
  assert.equal(corridor.from, from);
  assert.equal(corridor.to, to);
  assert.ok(corridor.roadLengthMeters > 0);
  assert.ok(corridor.points.length > 2);
}

for (const [pairId, corridor] of Object.entries(network.connectorsByPair)) {
  const [from, to] = pairId.split('>');
  assert.equal(corridor.from, from);
  assert.equal(corridor.to, to);
  assert.ok(corridor.lengthMeters > 0);
  assert.ok(corridor.search.viaIntentAffinity,
    pairId + ' connector must evaluate its ordered geographic via intent');
  assert.ok(corridor.search.viaIntentAffinity.sampleCount > 0);
  assert.ok(Number.isFinite(corridor.search.viaIntentAffinity.averageAffinity));
  assert.ok(corridor.search.viaIntentAffinity.averageAffinity >= 0 &&
    corridor.search.viaIntentAffinity.averageAffinity <= 1);
  const sourceExit = network.coreCorridors[from].exitPortal;
  const destinationEntry = network.coreCorridors[to].entryPortal;
  const connectorStart = corridor.points[0];
  assert.ok(Math.hypot(
    connectorStart.x - sourceExit.x,
    connectorStart.y - sourceExit.y,
    connectorStart.z - sourceExit.z
  ) < 1e-4, pairId + ' connector must begin at its source core exit');
  const connectorEnd = corridor.points[corridor.points.length - 1];
  assert.ok(Math.hypot(
    connectorEnd.x - destinationEntry.x,
    connectorEnd.y - destinationEntry.y,
    connectorEnd.z - destinationEntry.z
  ) < 1e-4, pairId + ' connector must end at its destination core entry');
  const sourcePoints = network.coreCorridors[from].corridor.points;
  const destinationPoints = network.coreCorridors[to].corridor.points;
  const sourcePrevious = sourcePoints[sourcePoints.length - 2];
  const sourceLast = sourcePoints[sourcePoints.length - 1];
  const destinationFirst = destinationPoints[0];
  const destinationNext = destinationPoints[1];
  const connectorFirst = corridor.points[0];
  const connectorSecond = corridor.points[1];
  const connectorPrevious = corridor.points[corridor.points.length - 2];
  const connectorLast = corridor.points[corridor.points.length - 1];
  const startDot =
    (connectorSecond.x - connectorFirst.x) * (sourceLast.x - sourcePrevious.x) +
    (connectorSecond.z - connectorFirst.z) * (sourceLast.z - sourcePrevious.z);
  const endDot =
    (connectorLast.x - connectorPrevious.x) * (destinationNext.x - destinationFirst.x) +
    (connectorLast.z - connectorPrevious.z) * (destinationNext.z - destinationFirst.z);
  const startHeadingDot = startDot / (
    Math.hypot(connectorSecond.x - connectorFirst.x, connectorSecond.z - connectorFirst.z) *
    Math.hypot(sourceLast.x - sourcePrevious.x, sourceLast.z - sourcePrevious.z)
  );
  const endHeadingDot = endDot / (
    Math.hypot(connectorLast.x - connectorPrevious.x, connectorLast.z - connectorPrevious.z) *
    Math.hypot(destinationNext.x - destinationFirst.x, destinationNext.z - destinationFirst.z)
  );
  assert.ok(startHeadingDot >= Math.SQRT1_2 - 1e-6,
    pairId + ' connector source heading mismatch must not exceed 45 degrees');
  assert.ok(endHeadingDot >= Math.SQRT1_2 - 1e-6,
    pairId + ' connector destination heading mismatch must not exceed 45 degrees');
}

const repeated = planWorldRouteNetwork({ world, config, routeSeed: 90210 });
assert.deepEqual(network, repeated, 'same world, planner config and route seed reproduce the complete network');

const smallWorld = generateWorldDescriptor({
  seed: 87231,
  bounds: { minX: -10000, maxX: 10000, minZ: -12500, maxZ: 12500 }
});
assert.throws(() => planWorldRouteNetwork({ world: smallWorld, config, routeSeed: 90210 }), error =>
  error.code === 'CORE_NETWORK_REJECTED' || error.code === 'CUP_CORE_CAPACITY_REJECTED',
  'undersized world bounds must be rejected instead of shrinking Cup heat capacity');

console.log('world route network planner checks passed.');
