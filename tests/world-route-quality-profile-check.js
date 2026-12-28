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
  planningCellSizeMeters: 500,
  routeSampleSpacingMeters: 100,
  frameSampleSpacingMeters: 25,
  corePortalInsetFraction: 0.55,
  coreJoinBlendLengthMeters: 500,
  minimumWaterClearanceMeters: 80,
  minimumLandMask: 0.5,
  minimumRoadSuitability: 0.25,
  minimumRegionWeight: 0.25,
  maximumTerrainSlope: 0.18,
  maximumSustainedGrade: 0.08,
  maximumExceptionalGrade: 0.12,
  maximumExceptionalGradeDistanceMeters: 120,
  maximumSearchExpansions: 100000,
  allowBridges: false
});

const network = planWorldRouteNetwork({ world, config, routeSeed: 87231 });
const loop = assembleWorldEndlessLoop({ world, config, network, routeSeed: 87231 });
const report = {
  worldSeed: world.seed,
  bounds: world.bounds,
  planningCellSizeMeters: config.planningCellSizeMeters,
  routeSampleSpacingMeters: config.routeSampleSpacingMeters,
  frameSampleSpacingMeters: config.frameSampleSpacingMeters,
  loopLengthMeters: loop.lengthMeters,
  regionOrder: loop.regionOrder,
  coreLengthsMeters: Object.fromEntries(Object.entries(loop.coreSections).map(([id, value]) => [id, value.lengthMeters])),
  maximumAbsoluteGrade: loop.metrics.maximumAbsoluteGrade,
  maximumTerrainSlope: loop.metrics.maximumTerrainSlope,
  maximumCurvature: loop.metrics.maximumCurvature,
  minimumRoadSuitability: loop.metrics.minimumRoadSuitability,
  minimumWaterClearanceMeters: loop.metrics.minimumWaterClearanceMeters,
  seam: loop.seam,
  acceptedCycleCount: loop.acceptedCandidateCount,
  rejectedCycleCount: loop.rejectedCandidates.length
};
console.log('world route strict profile: ' + JSON.stringify(report));
assert.equal(loop.capacityReport.accepted, true);
assert.ok(loop.regionOrder.length === 5);
assert.ok(loop.coreSections.coast.lengthMeters >= config.heatRequirement.requiredCoreLengthMeters);
assert.ok(loop.coreSections.city.lengthMeters >= config.heatRequirement.requiredCoreLengthMeters);
assert.ok(loop.coreSections.desert.lengthMeters >= config.heatRequirement.requiredCoreLengthMeters);
assert.ok(loop.coreSections.forest.lengthMeters >= config.heatRequirement.requiredCoreLengthMeters);
assert.ok(loop.coreSections.snow.lengthMeters >= config.heatRequirement.requiredCoreLengthMeters);
assert.ok(loop.metrics.maximumAbsoluteGrade <= config.maximumExceptionalGrade);
assert.ok(loop.metrics.maximumTerrainSlope <= config.maximumTerrainSlope);
assert.ok(loop.metrics.minimumRoadSuitability >= config.minimumRoadSuitability);
assert.ok(loop.seam.positionErrorMeters <= 0.01);
assert.ok(loop.seam.tangentAngleRadians <= 0.0008726646259971648);
assert.ok(loop.seam.lateralAngleRadians <= 0.0008726646259971648);

console.log('world route strict profile checks passed.');
