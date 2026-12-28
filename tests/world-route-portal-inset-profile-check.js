import assert from 'node:assert/strict';
import { generateWorldDescriptor } from '../src/world/ProceduralWorldGenerator.js';
import { createWorldRoutePlannerConfig } from '../src/world/WorldRoutePlannerContracts.js';
import { planWorldRouteNetwork } from '../src/world/WorldRouteNetworkPlanner.js';

const world = generateWorldDescriptor({
  seed: 87231,
  bounds: { minX: -60000, maxX: 60000, minZ: -60000, maxZ: 60000 }
});
const portalInsetCandidates = [0.6, 0.7, 0.8, 0.85];
const outcomes = [];
for (const corePortalInsetFraction of portalInsetCandidates) {
  const config = createWorldRoutePlannerConfig({
    planningCellSizeMeters: 1000,
    routeSampleSpacingMeters: 500,
    frameSampleSpacingMeters: 100,
    corePortalInsetFraction,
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
  try {
    const network = planWorldRouteNetwork({ world, config, routeSeed: 90210 });
    outcomes.push(Object.freeze({
      corePortalInsetFraction,
      accepted: true,
      regionOrder: network.canonicalRegionOrder,
      connectorCount: Object.keys(network.connectorsByPair).length,
      maximumTransferLengthMeters: Math.max(
        ...Object.values(network.routePathsByPair).map(path => path.routeLengthMeters)
      )
    }));
  } catch (error) {
    outcomes.push(Object.freeze({
      corePortalInsetFraction,
      accepted: false,
      code: error.code,
      rejectedCycleCount: error.details?.rejectedCycleCandidates?.length ?? 0
    }));
  }
}
console.log('world route portal inset profile: ' + JSON.stringify(outcomes));
assert.ok(outcomes.some(outcome => outcome.accepted),
  'At least one profiled portal inset must produce a valid five-region route cycle.');

console.log('world route portal inset profile checks passed.');
