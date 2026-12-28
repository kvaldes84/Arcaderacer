import assert from 'node:assert/strict';
import { performance } from 'node:perf_hooks';
import { generateWorldDescriptor } from '../src/world/ProceduralWorldGenerator.js';
import { createWorldRoutePlannerConfig } from '../src/world/WorldRoutePlannerContracts.js';
import { planWorldRouteNetwork } from '../src/world/WorldRouteNetworkPlanner.js';
import { assembleWorldEndlessLoop } from '../src/world/WorldRouteLoopAssembler.js';

function orientation(a, b, c) {
  return (b.x - a.x) * (c.z - a.z) - (b.z - a.z) * (c.x - a.x);
}

function withinSegmentBounds(a, b, p, epsilon = 1e-7) {
  return p.x >= Math.min(a.x, b.x) - epsilon &&
    p.x <= Math.max(a.x, b.x) + epsilon &&
    p.z >= Math.min(a.z, b.z) - epsilon &&
    p.z <= Math.max(a.z, b.z) + epsilon;
}

function segmentsIntersect(a, b, c, d) {
  const o1 = orientation(a, b, c);
  const o2 = orientation(a, b, d);
  const o3 = orientation(c, d, a);
  const o4 = orientation(c, d, b);
  const epsilon = 1e-7;
  if (Math.abs(o1) <= epsilon && withinSegmentBounds(a, b, c)) return true;
  if (Math.abs(o2) <= epsilon && withinSegmentBounds(a, b, d)) return true;
  if (Math.abs(o3) <= epsilon && withinSegmentBounds(c, d, a)) return true;
  if (Math.abs(o4) <= epsilon && withinSegmentBounds(c, d, b)) return true;
  return (o1 > epsilon && o2 < -epsilon || o1 < -epsilon && o2 > epsilon) &&
    (o3 > epsilon && o4 < -epsilon || o3 < -epsilon && o4 > epsilon);
}

function sectionAtStation(loop, stationMeters) {
  for (const [regionId, section] of Object.entries(loop.coreSections)) {
    if (stationMeters >= section.startStation && stationMeters <= section.endStation) {
      return 'core:' + regionId;
    }
  }
  for (const [pairId, section] of Object.entries(loop.connectorSections)) {
    if (stationMeters >= section.startStation && stationMeters <= section.endStation) {
      return 'connector:' + pairId;
    }
  }
  return 'join-or-boundary';
}

function normalizedDirection(a, b) {
  const x = b.x - a.x;
  const z = b.z - a.z;
  const length = Math.hypot(x, z);
  if (length <= 1e-8) throw new RangeError('Route portal direction is degenerate.');
  return { x: x / length, z: z / length };
}

function measurePortalHeadingMismatches(network) {
  const measurements = [];
  for (const [pairId, connector] of Object.entries(network.connectorsByPair)) {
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

function measureSelfIntersections(points, cellSizeMeters = 250) {
  const segmentCount = points.length - 1;
  const buckets = new Map();
  const examples = [];
  let crossingCount = 0;
  for (let index = 0; index < segmentCount; index++) {
    const a = points[index], b = points[index + 1];
    const minCellX = Math.floor(Math.min(a.x, b.x) / cellSizeMeters);
    const maxCellX = Math.floor(Math.max(a.x, b.x) / cellSizeMeters);
    const minCellZ = Math.floor(Math.min(a.z, b.z) / cellSizeMeters);
    const maxCellZ = Math.floor(Math.max(a.z, b.z) / cellSizeMeters);
    const candidates = new Set();
    for (let cellX = minCellX; cellX <= maxCellX; cellX++) {
      for (let cellZ = minCellZ; cellZ <= maxCellZ; cellZ++) {
        const bucket = buckets.get(cellX + ':' + cellZ);
        if (bucket) for (const other of bucket) candidates.add(other);
      }
    }
    for (const other of candidates) {
      if (Math.abs(index - other) <= 1 ||
          (index === segmentCount - 1 && other === 0)) continue;
      if (!segmentsIntersect(points[other], points[other + 1], a, b)) continue;
      crossingCount++;
      if (examples.length < 20) {
        examples.push(Object.freeze({
          firstSegmentIndex: other,
          secondSegmentIndex: index,
          firstStationMeters: points[other].station,
          secondStationMeters: points[index].station
        }));
      }
    }
    for (let cellX = minCellX; cellX <= maxCellX; cellX++) {
      for (let cellZ = minCellZ; cellZ <= maxCellZ; cellZ++) {
        const key = cellX + ':' + cellZ;
        let bucket = buckets.get(key);
        if (!bucket) buckets.set(key, bucket = []);
        bucket.push(index);
      }
    }
  }
  return Object.freeze({ crossingCount, examples: Object.freeze(examples), cellSizeMeters });
}

const cases = Object.freeze([
  Object.freeze({ seed: 87231, halfExtentMeters: 60000, planningCellSizeMeters: 250 }),
  Object.freeze({ seed: 87232, halfExtentMeters: 70000, planningCellSizeMeters: 500 }),
  Object.freeze({ seed: 87233, halfExtentMeters: 80000, planningCellSizeMeters: 750 })
]);
const results = [];
const failureClasses = {};
for (const testCase of cases) {
  const memoryBefore = process.memoryUsage();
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
    const rawIntersectionAudit = measureSelfIntersections(loop.points);
    const intersectionAudit = Object.freeze({
      ...rawIntersectionAudit,
      examples: Object.freeze(rawIntersectionAudit.examples.map(example => Object.freeze({
        ...example,
        firstSection: sectionAtStation(loop, example.firstStationMeters),
        secondSection: sectionAtStation(loop, example.secondStationMeters)
      })))
    });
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
      minimumRoadSuitability: loop.metrics.minimumRoadSuitability,
      minimumWaterClearanceMeters: loop.metrics.minimumWaterClearanceMeters,
      maximumGradeChangePer100m: loop.metrics.maximumGradeChangePer100m,
      searchExpandedNodes: network.summary.totalSearchExpandedNodes,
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
      failureDetails: Object.freeze((error.details?.failures || []).map(failure => Object.freeze({
        stage: failure.stage,
        id: failure.id,
        code: failure.code,
        message: failure.message,
        expandedNodes: failure.details?.expandedNodes ?? null,
        maximumSearchExpansions: failure.details?.maximumSearchExpansions ?? null
      }))),
      totalElapsedMs: performance.now() - startedAt,
      memoryDeltaBytes: Object.freeze({
        heapUsed: process.memoryUsage().heapUsed - memoryBefore.heapUsed,
        external: process.memoryUsage().external - memoryBefore.external,
        arrayBuffers: process.memoryUsage().arrayBuffers - memoryBefore.arrayBuffers,
        rss: process.memoryUsage().rss - memoryBefore.rss
      })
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
assert.ok(acceptedCount >= 1, 'At least one explicit multi-seed profile case must produce a valid route.');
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
