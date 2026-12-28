import assert from 'node:assert/strict';
import { generateWorldDescriptor } from '../src/world/ProceduralWorldGenerator.js';
import { WORLD_REGION_IDS } from '../src/world/WorldSchema.js';
import {
  createCupHeatRequirement,
  createCupRouteRequest,
  createRouteCapacityReport,
  createWorldRoutePlannerConfig,
  enumerateEndlessCycleCandidates,
  validateWorldRoutePlannerConfig
} from '../src/world/WorldRoutePlannerContracts.js';

const bounds = Object.freeze({ minX: -60000, maxX: 60000, minZ: -60000, maxZ: 60000 });
const world = generateWorldDescriptor({ seed: 87231, bounds });
const heat = createCupHeatRequirement();
assert.equal(heat.markerProgressionMeters, 8046.7);
assert.equal(heat.requiredCoreLengthMeters, 8046.7);
const extendedHeat = createCupHeatRequirement({
  markerCount: 5, markerIntervalMeters: 1609.34, leadInMeters: 120, runoutMeters: 80
});
assert.equal(extendedHeat.requiredCoreLengthMeters, 8246.7);

const config = createWorldRoutePlannerConfig({
  planningCellSizeMeters: 200,
  routeSampleSpacingMeters: 100,
  frameSampleSpacingMeters: 50,
  corePortalInsetFraction: 0.55,
  coreJoinBlendLengthMeters: 500,
  heatRequirement: heat,
  minimumWaterClearanceMeters: 80,
  minimumLandMask: 0.5,
  minimumRoadSuitability: 0.25,
  minimumRegionWeight: 0.5,
  maximumTerrainSlope: 0.18,
  maximumVerticalDeviationMeters: 20,
  maximumSustainedGrade: 0.08,
  maximumExceptionalGrade: 0.12,
  maximumExceptionalGradeDistanceMeters: 120,
  maximumSearchExpansions: 100000,
  minimumRoadSeparationMeters: 35,
  allowBridges: false
});
assert.equal(config.plannerVersion, 3);
assert.equal(config.maximumHorizontalCurvaturePerMeter, 0.00068);
assert.equal(config.turnCostWeight, 0.2);
assert.deepEqual(config.heatRequirement, heat);
assert.throws(() => createWorldRoutePlannerConfig({ ...config, maximumHorizontalCurvaturePerMeter: 0 }), /Maximum horizontal curvature/);
assert.throws(() => createWorldRoutePlannerConfig({ ...config, turnCostWeight: -0.01 }), /Turn cost weight/);
assert.throws(() => createWorldRoutePlannerConfig({ ...config, turnCostWeight: 2.01 }), /Turn cost weight/);
assert.throws(() => validateWorldRoutePlannerConfig({ ...config, plannerVersion: 1 }), /Unsupported or missing world route planner version/);
const { minimumRoadSeparationMeters: _ignoredSeparation, ...configWithoutRoadSeparation } = config;
assert.throws(
  () => createWorldRoutePlannerConfig(configWithoutRoadSeparation),
  /Minimum road separation/
);
assert.throws(() => createWorldRoutePlannerConfig({
  planningCellSizeMeters: 0, routeSampleSpacingMeters: 10
}), /planning cell size/);
assert.throws(() => createWorldRoutePlannerConfig({
  planningCellSizeMeters: 100, routeSampleSpacingMeters: 250,
  frameSampleSpacingMeters: 50,
  corePortalInsetFraction: 0.55,
  coreJoinBlendLengthMeters: 500
}), /cannot exceed the planning cell size/);
assert.throws(() => createWorldRoutePlannerConfig({
  planningCellSizeMeters: 100, routeSampleSpacingMeters: 50,
  frameSampleSpacingMeters: 25,
  corePortalInsetFraction: 0.55,
  coreJoinBlendLengthMeters: 500,
  minimumWaterClearanceMeters: 10,
  minimumLandMask: .5,
  minimumRoadSuitability: 1.1
}), /between zero and one/);
assert.throws(() => createWorldRoutePlannerConfig({
  planningCellSizeMeters: 100, routeSampleSpacingMeters: 50,
  frameSampleSpacingMeters: 25,
  corePortalInsetFraction: 0.55,
  coreJoinBlendLengthMeters: 500
}), /Minimum water clearance/);
assert.throws(() => createWorldRoutePlannerConfig({
  planningCellSizeMeters: 100, routeSampleSpacingMeters: 50,
  frameSampleSpacingMeters: 25,
  corePortalInsetFraction: 0.55,
  coreJoinBlendLengthMeters: 500,
  minimumWaterClearanceMeters: 10,
  minimumLandMask: .5,
  minimumRoadSuitability: .2,
  minimumRegionWeight: .5,
  maximumTerrainSlope: .18,
  maximumVerticalDeviationMeters: 20,
  maximumSustainedGrade: .08,
  maximumExceptionalGrade: .12,
  maximumExceptionalGradeDistanceMeters: 100,
  maximumSearchExpansions: 10000,
  minimumRoadSeparationMeters: 35,
  allowBridges: false,
  heatRequirement: { ...heat, markerProgressionMeters: NaN }
}), /totals do not match/);

let orderedTriples = 0;
for (const a of WORLD_REGION_IDS) for (const b of WORLD_REGION_IDS) for (const c of WORLD_REGION_IDS) {
  if (a === b || a === c || b === c) continue;
  const request = createCupRouteRequest({
    world, selectedRegions: [a, b, c], eventSeed: 1000 + orderedTriples
  });
  assert.equal(request.mode, 'cup');
  assert.equal(request.worldId, world.worldId);
  assert.deepEqual(request.regionOrder, [a, b, c]);
  assert.equal(request.connectors.length, 2);
  assert.equal(request.connectors[0].from, a);
  assert.equal(request.connectors[0].to, b);
  assert.equal(request.connectors[1].from, b);
  assert.equal(request.connectors[1].to, c);
  orderedTriples++;
}
assert.equal(orderedTriples, 60, 'all ordered Cup selections are represented by directed connectors');
assert.throws(() => createCupRouteRequest({
  world, selectedRegions: ['coast', 'coast', 'snow'], eventSeed: 1
}), /three distinct/);
assert.throws(() => createCupRouteRequest({
  world, selectedRegions: ['coast', 'snow'], eventSeed: 1
}), /three distinct/);
assert.throws(() => createCupRouteRequest({
  world, selectedRegions: ['coast', 'city', 'snow'], eventSeed: NaN
}), /finite number or non-empty string/);

const cycles = enumerateEndlessCycleCandidates({ world, routeSeed: 99 });
assert.equal(cycles.length, 12, 'five region Hamiltonian cycles reduce to twelve unique orientations');
assert.equal(cycles[0].order[0], 'coast');
assert.equal(new Set(cycles[0].order).size, 5);
assert.deepEqual(
  cycles,
  enumerateEndlessCycleCandidates({ world, routeSeed: 99 }),
  'cycle candidates and tie-breaks are deterministic'
);
assert.notDeepEqual(
  cycles.map(item => item.tieBreakSeed),
  enumerateEndlessCycleCandidates({ world, routeSeed: 100 }).map(item => item.tieBreakSeed),
  'route seed changes deterministic cycle tie-breaks'
);
assert.ok(cycles.every(candidate => candidate.connectors.length === 5));

const enough = Object.fromEntries(WORLD_REGION_IDS.map(id => [id, 9000]));
const pass = createRouteCapacityReport({
  requiredCoreLengthMeters: heat.requiredCoreLengthMeters,
  coreLengthsByRegion: enough,
  connectorLengthsByPair: { 'coast-city': 1200, 'city-forest': 2300 }
});
assert.equal(pass.accepted, true);
assert.deepEqual(pass.rejectedRegions, []);
const fail = createRouteCapacityReport({
  requiredCoreLengthMeters: heat.requiredCoreLengthMeters,
  coreLengthsByRegion: { ...enough, city: 7000 }
});
assert.equal(fail.accepted, false);
assert.deepEqual(fail.rejectedRegions, ['city']);
assert.ok(fail.coreCapacity.find(entry => entry.regionId === 'city').deficitMeters > 1000);
assert.throws(() => createRouteCapacityReport({
  requiredCoreLengthMeters: heat.requiredCoreLengthMeters,
  coreLengthsByRegion: { ...enough, snow: NaN }
}), /finite non-negative/);

console.log('world route planner contract checks passed.');
