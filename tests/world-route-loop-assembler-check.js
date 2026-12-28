import assert from 'node:assert/strict';
import { generateWorldDescriptor } from '../src/world/ProceduralWorldGenerator.js';
import { createWorldRoutePlannerConfig } from '../src/world/WorldRoutePlannerContracts.js';
import { planWorldRouteNetwork } from '../src/world/WorldRouteNetworkPlanner.js';
import { assembleWorldEndlessLoop } from '../src/world/WorldRouteLoopAssembler.js';

const world = generateWorldDescriptor({
  seed: 87231,
  bounds: { minX: -60000, maxX: 60000, minZ: -60000, maxZ: 60000 }
});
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
  minimumRoadSeparationMeters: 35,
  allowBridges: false
});
const network = planWorldRouteNetwork({ world, config, routeSeed: 90210 });
const loop = assembleWorldEndlessLoop({ world, config, network, routeSeed: 90210 });
assert.equal(loop.worldId, world.worldId);
assert.equal(loop.schemaVersion, 1);
assert.equal(loop.regionOrder.length, 5);
assert.equal(new Set(loop.regionOrder).size, 5);
assert.equal(loop.capacityReport.accepted, true);
assert.equal(loop.intersectionAudit.conflictCount, 0, 'accepted Endless loop must not cross or overlap itself at grade');
assert.ok(loop.metrics.maximumAbsoluteGrade <= config.maximumExceptionalGrade + 1e-6);
assert.ok(loop.metrics.maximumExceptionalGradeRunMeters <= config.maximumExceptionalGradeDistanceMeters + 1e-6);
assert.ok(loop.metrics.maximumVerticalDeviationMeters <= config.maximumVerticalDeviationMeters + 0.1);
assert.ok(loop.metrics.maximumHorizontalCurvaturePerMeter <= config.maximumHorizontalCurvaturePerMeter * 1.05, 'assembled loop curvature must remain within the corridor acceptance envelope');
assert.equal(network.endlessCycleCandidates.length, 1);
assert.equal(network.summary.endlessCycleCandidateCount, 12);
assert.equal(loop.candidateCount, 12);
assert.equal(loop.attemptedCandidateCount, network.summary.attemptedEndlessCycleCandidateCount);
assert.equal(loop.assemblyCandidateCount, 1);
assert.equal(loop.acceptedCandidateCount + loop.rejectedCandidates.length, loop.assemblyCandidateCount);
assert.ok(loop.lengthMeters > 50000);
assert.ok(loop.metrics.roadLengthMeters >= loop.metrics.horizontalLengthMeters);
assert.equal(loop.points[0].station, 0);
assert.equal(loop.points.at(-1).station, loop.lengthMeters);
assert.ok(Math.abs(loop.lengthMeters - loop.metrics.roadLengthMeters) <= 1e-6);
assert.ok(loop.points.every((point, index) => index === 0 || point.station > loop.points[index - 1].station));
assert.ok(loop.points.length > 100);
const routeEndpointPositionErrorMeters = Math.hypot(
  loop.points[0].x - loop.points.at(-1).x,
  loop.points[0].y - loop.points.at(-1).y,
  loop.points[0].z - loop.points.at(-1).z
);
assert.ok(
  routeEndpointPositionErrorMeters <= 0.01,
  'Closed route endpoint positions must agree within the 1 cm seam tolerance.'
);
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

const repeated = assembleWorldEndlessLoop({ world, config, network, routeSeed: 90210 });
assert.equal(repeated.routeId, loop.routeId);
assert.equal(repeated.lengthMeters, loop.lengthMeters);
assert.deepEqual(repeated.regionOrder, loop.regionOrder);
assert.deepEqual(repeated.seam, loop.seam);

assert.throws(() => assembleWorldEndlessLoop({
  world: { ...world, worldId: 'other-world' }, config, network
}), /complete route network/);

console.log('world endless loop assembly checks passed.');
