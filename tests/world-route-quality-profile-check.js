import { CONFIG } from '../src/config.js';
import { writeFileSync } from 'node:fs';
import assert from 'node:assert/strict';
import { performance } from 'node:perf_hooks';
import { generateWorldDescriptor } from '../src/world/ProceduralWorldGenerator.js';
import { createWorldRoutePlannerConfig } from '../src/world/WorldRoutePlannerContracts.js';
import { planWorldRouteNetwork } from '../src/world/WorldRouteNetworkPlanner.js';
import { assembleWorldEndlessLoop } from '../src/world/WorldRouteLoopAssembler.js';
import { measureWorldRouteSelfIntersections } from '../src/world/WorldRouteQualityAudit.js';

const profileStartedAt = performance.now();
const memoryBefore = process.memoryUsage();
const world = generateWorldDescriptor({
  seed: 87231,
  bounds: { minX: -60000, maxX: 60000, minZ: -60000, maxZ: 60000 }
});
const config = createWorldRoutePlannerConfig({
  planningCellSizeMeters: 250,
  routeSampleSpacingMeters: 100,
  frameSampleSpacingMeters: 25,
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

let network;
try {
  network = planWorldRouteNetwork({ world, config, routeSeed: 87231 });
} catch (error) {
  const summarizeAttempts = attempts => (attempts || []).map(attempt => ({
    attempt: attempt.attempt,
    routeSeed: attempt.routeSeed,
    code: attempt.code,
    message: attempt.message,
    expandedNodes: attempt.expandedNodes ?? attempt.details?.expandedNodes ?? null,
    maximumSearchExpansions: attempt.details?.maximumSearchExpansions ?? null,
    searchDiagnostics: {
      searchStrategy: attempt.details?.searchStrategy ?? null,
      coarseExpandedNodes: attempt.details?.coarseExpandedNodes ?? null,
      corridorFineExpandedNodes: attempt.details?.corridorFineExpandedNodes ?? null,
      corridorHalfWidthsTriedMeters: attempt.details?.corridorHalfWidthsTriedMeters ?? null,
      coarseSearchFailure: attempt.details?.coarseSearchFailure ?? null,
      lastCorridorFailure: attempt.details?.lastCorridorFailure ?? null,
      expandedHeadingStates: attempt.details?.expandedHeadingStates ?? null,
      expandedGridNodes: attempt.details?.expandedGridNodes ?? null,
      stateCount: attempt.details?.stateCount ?? null,
      start: attempt.details?.start ?? null,
      end: attempt.details?.end ?? null,
      startNode: attempt.details?.startNode ?? null,
      endNode: attempt.details?.endNode ?? null,
      startTangent: attempt.details?.startTangent ?? null,
      endTangent: attempt.details?.endTangent ?? null,
      firstExpansionDiagnostics: attempt.details?.firstExpansionDiagnostics ?? null,
      regionId: attempt.details?.regionId ?? null,
      attemptDiagnostics: attempt.details?.attemptDiagnostics ?? null,
      uniquePathSearchCount: attempt.details?.uniquePathSearchCount ?? null,
      duplicatePathSearchesSkipped: attempt.details?.duplicatePathSearchesSkipped ?? null,
      rejectedPathCandidateCount: attempt.details?.rejectedPathCandidateCount ?? null,
      rejectedPathSignatures: attempt.details?.rejectedPathSignatures ?? null,
      addedRejectedGeometryPathCount: attempt.details?.addedRejectedGeometryPathCount ?? null,
      duplicateRejectedGeometryPathCount: attempt.details?.duplicateRejectedGeometryPathCount ?? null,
      avoidancePathCountAfterGeometryRejection: attempt.details?.avoidancePathCountAfterGeometryRejection ?? null,
      loopErasureDiagnostics: attempt.details?.loopErasureDiagnostics ?? null,
      rawPathAudit: attempt.details?.rawPathAudit ?? null,
      fittedPathAudit: attempt.details?.fittedPathAudit ?? null
    },
    selfAudit: attempt.selfAudit ? {
      crossingCount: attempt.selfAudit.crossingCount,
      touchCount: attempt.selfAudit.touchCount,
      overlapPairCount: attempt.selfAudit.overlapPairCount,
      conflictCount: attempt.selfAudit.conflictCount,
      examples: attempt.selfAudit.examples
    } : null,
    candidateGeometry: attempt.candidateGeometry ? {
      pointCount: attempt.candidateGeometry.pointCount ?? null,
      roadLengthMeters: attempt.candidateGeometry.roadLengthMeters ?? null,
      maximumCurvaturePerMeter: attempt.candidateGeometry.maximumCurvaturePerMeter ?? null,
      maximumAbsoluteGrade: attempt.candidateGeometry.maximumAbsoluteGrade ?? null,
      maximumGradeChangePer100m: attempt.candidateGeometry.maximumGradeChangePer100m ?? null,
      viaIntentAffinity: attempt.candidateGeometry.viaIntentAffinity ?? null,
      loopErasure: attempt.candidateGeometry.loopErasure ?? null,
      pathStageSelfIntersections: attempt.candidateGeometry.pathStageSelfIntersections ?? null,
      start: attempt.candidateGeometry.start ?? null,
      end: attempt.candidateGeometry.end ?? null,
      selfIntersectionWindows: attempt.candidateGeometry.selfIntersectionWindows ?? []
    } : null,
    coreConflicts: (attempt.coreConflicts || []).map(item => ({
      coreId: item.coreId,
      conflictCount: item.audit.conflictCount,
      crossingCount: item.audit.crossingCount,
      overlapPairCount: item.audit.overlapPairCount,
      examples: item.audit.examples
    })),
    connectorConflicts: (attempt.connectorConflicts || []).map(item => ({
      pairId: item.pairId,
      conflictCount: item.audit.conflictCount,
      crossingCount: item.audit.crossingCount,
      overlapPairCount: item.audit.overlapPairCount,
      examples: item.audit.examples
    }))
  }));
  const failures = (error.details?.failures || []).map(failure => ({
    stage: failure.stage,
    id: failure.id,
    code: failure.code,
    message: failure.message,
    attempts: summarizeAttempts(failure.details?.attempts)
  }));
  const rejectedCycleCandidates = (error.details?.rejectedCycleCandidates || []).map(candidate => ({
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
      attempts: summarizeAttempts(failure.details?.attempts)
    }))
  }));
  const memoryAfter = process.memoryUsage();
  const failureMetrics = Object.freeze({
    elapsedMs: performance.now() - profileStartedAt,
    memoryDeltaBytes: Object.freeze({
      heapUsed: memoryAfter.heapUsed - memoryBefore.heapUsed,
      external: memoryAfter.external - memoryBefore.external,
      arrayBuffers: memoryAfter.arrayBuffers - memoryBefore.arrayBuffers,
      rss: memoryAfter.rss - memoryBefore.rss
    })
  });
  const networkDiagnosticJson = JSON.stringify({
    code: error.code,
    message: error.message,
    profileMetrics: failureMetrics,
    corePortalSelections: error.details?.corePortalSelections ?? null,
    failures,
    rejectedCycleCandidates
  });
  // Preserve the complete structured diagnostic independently of Actions log
  // limits. The console chunks remain convenient for quick inspection.
  writeFileSync('route-quality-diagnostics.json', networkDiagnosticJson + '\n', 'utf8');
  const diagnosticChunkSize = 12000;
  const diagnosticChunkCount = Math.ceil(networkDiagnosticJson.length / diagnosticChunkSize);
  for (let index = 0; index < diagnosticChunkCount; index++) {
    const chunk = networkDiagnosticJson.slice(
      index * diagnosticChunkSize,
      (index + 1) * diagnosticChunkSize
    );
    console.log('world route strict profile network rejected part ' +
      (index + 1) + '/' + diagnosticChunkCount + ': ' + chunk);
  }
  throw error;
}
let loop;
try {
  loop = assembleWorldEndlessLoop({ world, config, network, routeSeed: 87231 });
} catch (error) {
  const failures = (error.details?.failures || []).map(failure => ({
    order: failure.order ?? failure.details?.regionOrder ?? null,
    code: failure.code,
    message: failure.message,
    intersectionAudit: failure.details?.intersectionAudit ? {
      crossingCount: failure.details.intersectionAudit.crossingCount,
      touchCount: failure.details.intersectionAudit.touchCount,
      overlapPairCount: failure.details.intersectionAudit.overlapPairCount,
      overlapLengthMeters: failure.details.intersectionAudit.overlapLengthMeters,
      conflictCount: failure.details.intersectionAudit.conflictCount,
      examples: failure.details.intersectionAudit.examples.slice(0, 5)
    } : null,
    coreSections: failure.details?.coreSections ?? null,
    connectorSections: failure.details?.connectorSections ?? null
  }));
  const corridorAudits = {
    cores: Object.fromEntries(Object.entries(network.coreCorridors).map(([id, value]) => {
      const audit = measureWorldRouteSelfIntersections(value.corridor.points, { closedLoop: false });
      return [id, {
        crossingCount: audit.crossingCount,
        touchCount: audit.touchCount,
        overlapPairCount: audit.overlapPairCount,
        conflictCount: audit.conflictCount
      }];
    })),
    connectors: Object.fromEntries(Object.entries(network.connectorsByPair).map(([id, value]) => {
      const audit = measureWorldRouteSelfIntersections(value.points, { closedLoop: false });
      return [id, {
        crossingCount: audit.crossingCount,
        touchCount: audit.touchCount,
        overlapPairCount: audit.overlapPairCount,
        conflictCount: audit.conflictCount,
        viaIntentAffinity: value.search.viaIntentAffinity
      }];
    }))
  };
  console.log('world route strict profile corridor audits: ' + JSON.stringify(corridorAudits));
  console.log('world route strict profile candidate conflicts: ' + JSON.stringify(failures.map(failure => ({
    order: failure.order,
    code: failure.code,
    crossingCount: failure.intersectionAudit?.crossingCount ?? 0,
    touchCount: failure.intersectionAudit?.touchCount ?? 0,
    overlapPairCount: failure.intersectionAudit?.overlapPairCount ?? 0,
    conflictCount: failure.intersectionAudit?.conflictCount ?? 0,
    examples: failure.intersectionAudit?.examples ?? []
  }))));
  console.log('world route strict profile first candidate section ranges: ' + JSON.stringify({
    coreSections: failures[0]?.coreSections ?? null,
    connectorSections: failures[0]?.connectorSections ?? null
  }));
  throw error;
}
const corridorSearches = [...new Set([
  ...Object.values(network.coreCorridors).map(entry => entry.corridor.search),
  ...Object.values(network.connectorsByPair).map(corridor => corridor.search),
  ...Object.values(network.endlessConnectorsByPair).map(corridor => corridor.search)
])];
const designSpeedMetersPerSecond = CONFIG.CAR.MAX_SPEED;
const curvatureHotspotStation = loop.metrics.maximumHorizontalCurvatureStationMeters;
const curvatureHotspotIndex = loop.points.findIndex(point => point.station >= curvatureHotspotStation);
const curvatureHotspotSection = Object.entries(loop.coreSections).find(([, section]) =>
  curvatureHotspotStation >= section.startStation && curvatureHotspotStation <= section.endStation
)?.[0] || Object.entries(loop.connectorSections).find(([, section]) =>
  curvatureHotspotStation >= section.startStation && curvatureHotspotStation <= section.endStation
)?.[0] || 'join-or-boundary';
const curvatureHotspotPoints = loop.points.slice(
  Math.max(0, curvatureHotspotIndex - 2),
  Math.min(loop.points.length, curvatureHotspotIndex + 3)
).map(point => ({
  station: point.station,
  x: point.x,
  y: point.y,
  z: point.z
}));
const report = {
  worldSeed: world.seed,
  bounds: world.bounds,
  planningCellSizeMeters: config.planningCellSizeMeters,
  routeSampleSpacingMeters: config.routeSampleSpacingMeters,
  frameSampleSpacingMeters: config.frameSampleSpacingMeters,
  maximumHorizontalCurvaturePerMeter: config.maximumHorizontalCurvaturePerMeter,
  loopLengthMeters: loop.lengthMeters,
  regionOrder: loop.regionOrder,
  maximumCupTransferLengthMeters: network.summary.maximumCupTransferLengthMeters,
  medianCupTransferLengthMeters: network.summary.medianCupTransferLengthMeters,
  totalEndlessCycleConnectorLengthMeters: network.summary.totalEndlessCycleConnectorLengthMeters,
  selectedCycleOrder: network.canonicalRegionOrder,
  attemptedEndlessCycleCandidateCount: network.summary.attemptedEndlessCycleCandidateCount,
  rejectedEndlessCycleCandidateCount: network.summary.rejectedCycleCandidateCount,
  failedCupDirectConnectorCount: network.summary.failedDirectedConnectorCount,
  reusedDirectedConnectorCount: network.summary.reusedDirectedConnectorCount,
  reroutedEndlessConnectorCount: network.summary.reroutedEndlessConnectorCount,
  corePortalAxisIndices: Object.fromEntries(
    Object.entries(network.coreCorridors).map(([id, core]) => [id, core.portalAxisIndex])
  ),
  coreLengthsMeters: Object.fromEntries(Object.entries(loop.coreSections).map(([id, value]) => [id, value.lengthMeters])),
  coreStationRanges: Object.fromEntries(Object.entries(loop.coreSections).map(([id, value]) => [id, { startStationMeters: value.startStation, endStationMeters: value.endStation }])),
  connectorStationRanges: Object.fromEntries(Object.entries(loop.connectorSections).map(([id, value]) => [id, { startStationMeters: value.startStation, endStationMeters: value.endStation, lengthMeters: value.lengthMeters }])),
  maximumAbsoluteGrade: loop.metrics.maximumAbsoluteGrade,
  maximumVerticalDeviationMeters: loop.metrics.maximumVerticalDeviationMeters,
  maximumCoreHorizontalCurvaturePerMeter: network.summary.maximumCoreHorizontalCurvaturePerMeter,
  maximumConnectorHorizontalCurvaturePerMeter: network.summary.maximumConnectorHorizontalCurvaturePerMeter,
  maximumCutMeters: loop.metrics.maximumCutMeters,
  maximumFillMeters: loop.metrics.maximumFillMeters,
  maximumExceptionalGradeRunMeters: loop.metrics.maximumExceptionalGradeRunMeters,
  maximumGradeChangePer100m: loop.metrics.maximumGradeChangePer100m,
  maximumTerrainSlope: loop.metrics.maximumTerrainSlope,
  maximumFrameCurvaturePerMeter: loop.metrics.maximumHorizontalCurvaturePerMeter,
  maximumFrameCurvatureStationMeters: loop.metrics.maximumHorizontalCurvatureStationMeters,
  maximumCurvatureHotspotSection: curvatureHotspotSection,
  maximumCurvatureHotspotPoints: curvatureHotspotPoints,
  maximumPolylineCurvaturePerMeter: loop.metrics.maximumPolylineCurvaturePerMeter,
  frameCurvatureP50PerMeter: loop.metrics.horizontalCurvatureP50PerMeter,
  frameCurvatureP90PerMeter: loop.metrics.horizontalCurvatureP90PerMeter,
  frameCurvatureP95PerMeter: loop.metrics.horizontalCurvatureP95PerMeter,
  frameCurvatureP99PerMeter: loop.metrics.horizontalCurvatureP99PerMeter,
  maximumSpatialCurvaturePerMeter: loop.metrics.maximumSpatialCurvaturePerMeter,
  maximumSpatialCurvatureStationMeters: loop.metrics.maximumSpatialCurvatureStationMeters,
  maximumCurvatureDerivativePerMeterSquared: loop.metrics.maximumCurvatureDerivativePerMeterSquared,
  minimumFrameRadiusMeters: loop.metrics.maximumHorizontalCurvaturePerMeter > 0 ? 1 / loop.metrics.maximumHorizontalCurvaturePerMeter : Infinity,
  designSpeedMetersPerSecond,
  maximumLateralAccelerationAtDesignSpeedMetersPerSecondSquared: loop.metrics.maximumHorizontalCurvaturePerMeter * designSpeedMetersPerSecond ** 2,
  p95LateralAccelerationAtDesignSpeedMetersPerSecondSquared: loop.metrics.horizontalCurvatureP95PerMeter * designSpeedMetersPerSecond ** 2,
  minimumRoadSuitability: loop.metrics.minimumRoadSuitability,
  minimumWaterClearanceMeters: loop.metrics.minimumWaterClearanceMeters,
  seam: loop.seam,
  acceptedCycleCount: loop.acceptedCandidateCount,
  rejectedCycleCount: loop.rejectedCandidates.length,
  maximumGradePenaltyExponent: Math.max(...corridorSearches.map(search => search.gradePenaltyExponent)),
  maximumSimplificationSpanMeters: Math.max(...corridorSearches.map(search => search.maximumSimplificationSpanMeters)),
  profileSampleSpacingMeters: Math.min(...corridorSearches.map(search => search.profileSampleSpacingMeters)),
  geometryValidationSampleSpacingMeters: loop.search.geometryValidationSampleSpacingMeters,
  totalExpandedNodes: corridorSearches.reduce((sum, search) => sum + search.totalExpandedNodes, 0),
  totalElapsedMs: performance.now() - profileStartedAt,
  memoryDeltaBytes: Object.freeze({
    heapUsed: process.memoryUsage().heapUsed - memoryBefore.heapUsed,
    external: process.memoryUsage().external - memoryBefore.external,
    arrayBuffers: process.memoryUsage().arrayBuffers - memoryBefore.arrayBuffers,
    rss: process.memoryUsage().rss - memoryBefore.rss
  })
};
console.log('world route strict profile: ' + JSON.stringify(report));
assert.equal(loop.capacityReport.accepted, true);
assert.equal(loop.regionOrder.length, 5);
for (const regionId of ['coast', 'city', 'desert', 'forest', 'snow']) {
  assert.ok(loop.coreSections[regionId].lengthMeters >= config.heatRequirement.requiredCoreLengthMeters);
}
assert.ok(loop.metrics.maximumAbsoluteGrade <= config.maximumExceptionalGrade + 1e-6);
assert.ok(loop.metrics.maximumExceptionalGradeRunMeters <= config.maximumExceptionalGradeDistanceMeters + 1e-6);
assert.ok(loop.metrics.maximumVerticalDeviationMeters <= config.maximumVerticalDeviationMeters + 0.1);
assert.ok(Number.isFinite(loop.metrics.maximumGradeChangePer100m));
assert.ok(Number.isFinite(loop.metrics.maximumHorizontalCurvaturePerMeter));
assert.ok(
  loop.metrics.maximumHorizontalCurvaturePerMeter <= config.maximumHorizontalCurvaturePerMeter * 1.05,
  'assembled loop curvature must remain within the 5% acceptance envelope'
);
assert.ok(Number.isFinite(loop.metrics.maximumSpatialCurvaturePerMeter));
assert.ok(loop.metrics.frameCurvatureSampleCount > 0);
for (const entry of Object.values(network.coreCorridors)) {
  assert.ok(entry.corridor.metrics.maximumAbsoluteGrade <= config.maximumExceptionalGrade + 1e-6);
  assert.ok(entry.corridor.metrics.maximumVerticalDeviationMeters <= config.maximumVerticalDeviationMeters + 0.1);
  assert.ok(entry.corridor.metrics.maximumExceptionalGradeRunMeters <= config.maximumExceptionalGradeDistanceMeters + 1e-6);
}
for (const corridor of [
  ...Object.values(network.connectorsByPair),
  ...Object.values(network.endlessConnectorsByPair)
]) {
  assert.ok(corridor.metrics.maximumAbsoluteGrade <= config.maximumExceptionalGrade + 1e-6);
  assert.ok(corridor.metrics.maximumVerticalDeviationMeters <= config.maximumVerticalDeviationMeters + 0.1);
  assert.ok(corridor.metrics.maximumExceptionalGradeRunMeters <= config.maximumExceptionalGradeDistanceMeters + 1e-6);
}
assert.ok(loop.metrics.maximumTerrainSlope <= config.maximumTerrainSlope);
assert.ok(loop.metrics.minimumRoadSuitability >= config.minimumRoadSuitability);
assert.ok(loop.metrics.minimumWaterClearanceMeters >= config.minimumWaterClearanceMeters);
assert.ok(loop.seam.positionErrorMeters <= 0.01);
assert.ok(loop.seam.tangentAngleRadians <= 0.0008726646259971648);
assert.ok(loop.seam.lateralAngleRadians <= 0.0008726646259971648);

console.log('world route strict profile checks passed.');
