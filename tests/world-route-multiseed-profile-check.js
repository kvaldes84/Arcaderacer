import assert from 'node:assert/strict';
import { performance } from 'node:perf_hooks';
import { generateWorldDescriptor } from '../src/world/ProceduralWorldGenerator.js';
import { createWorldRoutePlannerConfig } from '../src/world/WorldRoutePlannerContracts.js';
import { planWorldRouteNetwork } from '../src/world/WorldRouteNetworkPlanner.js';
import { assembleWorldEndlessLoop } from '../src/world/WorldRouteLoopAssembler.js';

function normalizedDirection(a, b) {
  const x = b.x - a.x;
  const z = b.z - a.z;
  const length = Math.hypot(x, z);
  if (length <= 1e-8) throw new RangeError('Route portal direction is degenerate.');
  return { x: x / length, z: z / length };
}

function measurePortalHeadingMismatches(network) {
  const measurements = [];
  for (const [pairId, connector] of Object.entries(network.endlessConnectorsByPair)) {
    const [from, to] = pairId.split('>');
    const sourcePoints = network.coreCorridors[from].corridor.points;
    const destinationPoints = network.coreCorridors[to].corridor.points;
    const sourceDirection = normalizedDirection(sourcePoints.at(-2), sourcePoints.at(-1));
    const connectorStartDirection = normalizedDirection(connector.points[0], connector.points[1]);
    const connectorEndDirection = normalizedDirection(connector.points.at(-2), connector.points.at(-1));
    const destinationDirection = normalizedDirection(destinationPoints[0], destinationPoints[1]);
    const angle = (a, b) => Math.acos(Math.max(-1, Math.min(1, a.x * b.x + a.z * b.z)));
    measurements.push(Object.freeze({
      pairId,
      sourceMismatchRadians: angle(sourceDirection, connectorStartDirection),
      destinationMismatchRadians: angle(connectorEndDirection, destinationDirection)
    }));
  }
  return Object.freeze({
    maximumSourceMismatchRadians: Math.max(...measurements.map(item => item.sourceMismatchRadians)),
    maximumDestinationMismatchRadians: Math.max(...measurements.map(item => item.destinationMismatchRadians)),
    measurements: Object.freeze(measurements)
  });
}

// Hold map extent and planning resolution constant so this matrix isolates
// seed robustness. Resolution and map-size sweeps are separate diagnostics.
const cases = Object.freeze([
  Object.freeze({ seed: 87231, halfExtentMeters: 60000, planningCellSizeMeters: 250 }),
  Object.freeze({ seed: 87232, halfExtentMeters: 60000, planningCellSizeMeters: 250 }),
  Object.freeze({ seed: 87233, halfExtentMeters: 60000, planningCellSizeMeters: 250 })
]);
const results = [];
const failureClasses = {};
for (const testCase of cases) {
  const memoryBefore = process.memoryUsage();
  const caseStartedAt = performance.now();
  console.log('world route profile starting: ' + JSON.stringify({
    seed: testCase.seed,
    halfExtentMeters: testCase.halfExtentMeters,
    planningCellSizeMeters: testCase.planningCellSizeMeters
  }));
  const bounds = Object.freeze({
    minX: -testCase.halfExtentMeters,
    maxX: testCase.halfExtentMeters,
    minZ: -testCase.halfExtentMeters,
    maxZ: testCase.halfExtentMeters
  });
  const world = generateWorldDescriptor({ seed: testCase.seed, bounds });
  const config = createWorldRoutePlannerConfig({
    planningCellSizeMeters: testCase.planningCellSizeMeters,
    routeSampleSpacingMeters: testCase.planningCellSizeMeters * 0.4,
    frameSampleSpacingMeters: testCase.planningCellSizeMeters * 0.1,
    corePortalInsetFraction: 0.38,
    coreJoinBlendLengthMeters: 750,
    minimumWaterClearanceMeters: 85,
    minimumLandMask: 0.5,
    minimumRoadSuitability: 0.25,
    minimumRegionWeight: 0.25,
    maximumTerrainSlope: 0.18,
    maximumVerticalDeviationMeters: 25,
    maximumSustainedGrade: 0.08,
    maximumExceptionalGrade: 0.12,
    maximumExceptionalGradeDistanceMeters: 120,
    maximumSearchExpansions: 200000,
    maximumHorizontalCurvaturePerMeter: 0.002,
    minimumRoadSeparationMeters: 35,
    allowBridges: false
  });
  const startedAt = performance.now();
  try {
    const planningStartedAt = performance.now();
    const network = planWorldRouteNetwork({ world, config, routeSeed: testCase.seed });
    const planningElapsedMs = performance.now() - planningStartedAt;
    const assemblyStartedAt = performance.now();
    const loop = assembleWorldEndlessLoop({ world, config, network, routeSeed: testCase.seed });
    const assemblyElapsedMs = performance.now() - assemblyStartedAt;
    const intersectionAudit = loop.intersectionAudit;
    const portalHeadingAudit = measurePortalHeadingMismatches(network);
    const coreMargins = Object.values(loop.coreSections).map(section =>
      section.lengthMeters - config.heatRequirement.requiredCoreLengthMeters
    );
    const connectorLengths = Object.values(loop.connectorSections).map(section => section.lengthMeters);
    const memoryAfter = process.memoryUsage();
    results.push(Object.freeze({
      seed: testCase.seed,
      bounds,
      planningCellSizeMeters: config.planningCellSizeMeters,
      routeSampleSpacingMeters: config.routeSampleSpacingMeters,
      frameSampleSpacingMeters: config.frameSampleSpacingMeters,
      status: 'accepted',
      regionOrder: loop.regionOrder,
      loopLengthMeters: loop.lengthMeters,
      coreLengthsMeters: Object.fromEntries(Object.entries(loop.coreSections).map(([id, value]) => [id, value.lengthMeters])),
      minimumCupCoreMarginMeters: Math.min(...coreMargins),
      connectorLengthRangeMeters: Object.freeze({
        minimum: Math.min(...connectorLengths),
        maximum: Math.max(...connectorLengths)
      }),
      maximumAbsoluteGrade: loop.metrics.maximumAbsoluteGrade,
      maximumVerticalDeviationMeters: loop.metrics.maximumVerticalDeviationMeters,
      maximumHorizontalCurvaturePerMeter: loop.metrics.maximumHorizontalCurvaturePerMeter,
      maximumHorizontalCurvatureStationMeters: loop.metrics.maximumHorizontalCurvatureStationMeters,
      horizontalCurvatureP95PerMeter: loop.metrics.horizontalCurvatureP95PerMeter,
      horizontalCurvatureP99PerMeter: loop.metrics.horizontalCurvatureP99PerMeter,
      maximumCurvatureDerivativePerMeterSquared: loop.metrics.maximumCurvatureDerivativePerMeterSquared,
      maximumCurvatureDerivativeStationMeters: loop.metrics.maximumCurvatureDerivativeStationMeters,
      seam: loop.seam,
      intersectionAudit,
      portalHeadingAudit,
      connectorViaIntentAffinity: Object.fromEntries(
        Object.entries(network.connectorsByPair).map(([id, corridor]) =>
          [id, corridor.search.viaIntentAffinity]
        )
      ),
      minimumRoadSuitability: loop.metrics.minimumRoadSuitability,
      minimumWaterClearanceMeters: loop.metrics.minimumWaterClearanceMeters,
      maximumGradeChangePer100m: loop.metrics.maximumGradeChangePer100m,
      searchExpandedNodes: network.summary.totalSearchExpandedNodes,
      reusedDirectedConnectorCount: network.summary.reusedDirectedConnectorCount,
      reroutedEndlessConnectorCount: network.summary.reroutedEndlessConnectorCount,
      planningElapsedMs,
      assemblyElapsedMs,
      totalElapsedMs: performance.now() - startedAt,
      memoryDeltaBytes: Object.freeze({
        heapUsed: memoryAfter.heapUsed - memoryBefore.heapUsed,
        external: memoryAfter.external - memoryBefore.external,
        arrayBuffers: memoryAfter.arrayBuffers - memoryBefore.arrayBuffers,
        rss: memoryAfter.rss - memoryBefore.rss
      })
    }));
    console.log('world route profile case accepted: ' + JSON.stringify({
      seed: testCase.seed,
      elapsedMs: performance.now() - caseStartedAt,
      reusedDirectedConnectorCount: network.summary.reusedDirectedConnectorCount,
      reroutedEndlessConnectorCount: network.summary.reroutedEndlessConnectorCount
    }));
  } catch (error) {
    const code = error.code || error.name || 'UNKNOWN_FAILURE';
    failureClasses[code] = (failureClasses[code] || 0) + 1;
    results.push(Object.freeze({
      seed: testCase.seed,
      bounds,
      planningCellSizeMeters: config.planningCellSizeMeters,
      routeSampleSpacingMeters: config.routeSampleSpacingMeters,
      frameSampleSpacingMeters: config.frameSampleSpacingMeters,
      status: 'rejected',
      failureCode: code,
      failureMessage: error.message,
      failureDetails: Object.freeze([
        ...(error.details?.failures || []).map(failure => ({
          order: failure.order ?? failure.details?.regionOrder ?? null,
          stage: failure.stage,
          id: failure.id,
          code: failure.code,
          message: failure.message,
          expandedNodes: failure.details?.expandedNodes ?? null,
          maximumSearchExpansions: failure.details?.maximumSearchExpansions ?? null,
          intersectionCount: failure.details?.intersectionAudit?.crossingCount ?? null,
          intersectionTouchCount: failure.details?.intersectionAudit?.touchCount ?? null,
          overlapPairCount: failure.details?.intersectionAudit?.overlapPairCount ?? null,
          overlapLengthMeters: failure.details?.intersectionAudit?.overlapLengthMeters ?? null,
          conflictCount: failure.details?.intersectionAudit?.conflictCount ?? null,
          intersectionExamples: failure.details?.intersectionAudit?.examples?.slice(0, 5) ?? [],
          portalAttempts: failure.details?.portalAttempts?.map(attempt => ({
            axisIndex: attempt.axisIndex,
            axisAngleRadians: attempt.axisAngleRadians,
            code: attempt.code,
            roadLengthMeters: attempt.roadLengthMeters,
            requiredLengthMeters: attempt.requiredLengthMeters,
            expandedNodes: attempt.details?.expandedNodes
          })) ?? []
        })),
        ...(error.details?.rejectedCycleCandidates || []).map(candidate => ({
          order: candidate.order,
          expandedNodes: candidate.expandedNodes,
          rejectedTopologyAttempts: candidate.rejectedTopologyAttempts,
          reusedDirectedConnectorCount: candidate.reusedDirectedConnectorCount,
          reroutedConnectorCount: candidate.reroutedConnectorCount,
          failures: (candidate.failures || []).map(failure => ({
            id: failure.id,
            code: failure.code,
            message: failure.message,
            topologyRejectedExpandedNodes: failure.details?.topologyRejectedExpandedNodes ?? null,
            attempts: (failure.details?.attempts || []).map(attempt => ({
              attempt: attempt.attempt,
              routeSeed: attempt.routeSeed,
              code: attempt.code,
              message: attempt.message,
              expandedNodes: attempt.expandedNodes ?? attempt.details?.expandedNodes ?? null,
              maximumSearchExpansions: attempt.details?.maximumSearchExpansions ?? null,
              selfConflictCount: attempt.selfAudit?.conflictCount ?? null,
              coreConflicts: (attempt.coreConflicts || []).map(item => ({
                coreId: item.coreId,
                conflictCount: item.audit.conflictCount,
                examples: item.audit.examples?.slice(0, 5) ?? []
              })),
              connectorConflicts: (attempt.connectorConflicts || []).map(item => ({
                pairId: item.pairId,
                conflictCount: item.audit.conflictCount,
                examples: item.audit.examples?.slice(0, 5) ?? []
              }))
            }))
          }))
        }))
      ]),
      totalElapsedMs: performance.now() - startedAt,
      memoryDeltaBytes: Object.freeze({
        heapUsed: process.memoryUsage().heapUsed - memoryBefore.heapUsed,
        external: process.memoryUsage().external - memoryBefore.external,
        arrayBuffers: process.memoryUsage().arrayBuffers - memoryBefore.arrayBuffers,
        rss: process.memoryUsage().rss - memoryBefore.rss
      })
    }));
    console.log('world route profile case rejected: ' + JSON.stringify({
      seed: testCase.seed,
      elapsedMs: performance.now() - caseStartedAt,
      failureCode: code
    }));
  }
}

const acceptedCount = results.filter(result => result.status === 'accepted').length;
console.log('world route multi-seed profile: ' + JSON.stringify({
  caseCount: cases.length,
  acceptedCount,
  rejectedCount: cases.length - acceptedCount,
  failureClasses,
  results
}));
assert.equal(acceptedCount, cases.length, 'Every controlled seed must produce a valid route; one successful seed is not sufficient evidence of deterministic seed robustness.');
for (const result of results.filter(entry => entry.status === 'accepted')) {
  assert.ok(result.loopLengthMeters > 0);
  assert.ok(result.minimumCupCoreMarginMeters >= -0.01);
  assert.ok(result.seam.positionErrorMeters <= 0.01);
  assert.ok(result.seam.tangentAngleRadians <= 0.0008726646259971648);
  assert.ok(result.seam.lateralAngleRadians <= 0.0008726646259971648);
  assert.ok(Number.isFinite(result.planningElapsedMs));
  assert.ok(Number.isFinite(result.assemblyElapsedMs));
}

console.log('world route multi-seed profile checks passed.');
