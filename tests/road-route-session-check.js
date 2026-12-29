import assert from 'node:assert/strict';
import * as THREE from '../vendor/three.module.js';
import { ChaseCamera } from '../src/camera.js';
import { getRoadCrossSectionProfile, sampleRoadSurfaceFrame, setRoadFrameTable } from '../src/track.js';
import { RoadRouteSession } from '../src/world/RoadRouteSession.js';
import { getGeographicTransitionProfile } from '../src/world/GeographicTransitionCatalog.js';
import { RoadFrameSampler } from '../src/world/RoadFrameSampler.js';
import { buildRoadFrameTable } from '../src/world/RoadFrameTable.js';
import { ROAD_ENVIRONMENT_ORDER } from '../src/road/RoadPatternCatalog.js';
import { RoadRelativeFieldSampler } from '../src/world/RoadRelativeFieldSampler.js';
import { sampleRoadRelativeGroundPosition } from '../src/world/RoadRelativeTerrain.js';

const frameProvider = (station, out = {}) => {
  out.x = 0.00008 * station * station;
  out.y = 0.00003 * station * station;
  out.z = station;
  out.bankRadians = 0;
  return out;
};
const frameSampler = new RoadFrameSampler(frameProvider);
const initialTable = buildRoadFrameTable(frameProvider, {
  startStation: 0, endStation: 1000, sampleStep: 4, tangentStep: 2
});
frameSampler.setFrameTable(initialTable);
const geometryRevision = frameSampler.geometryVersion;
const rollingTable = buildRoadFrameTable(frameProvider, {
  startStation: 200,
  endStation: 1200,
  sampleStep: 4,
  tangentStep: 2,
  initialFrame: initialTable.sample(200, {})
});
frameSampler.setFrameTable(rollingTable, { preserveGeometry: true });
assert.equal(frameSampler.version, 2, 'rolling frame table replacement advances the frame revision');
assert.equal(frameSampler.geometryVersion, geometryRevision,
  'rolling frame replacement does not invalidate already-built road geometry');
frameSampler.setFrameTable(null, { preserveGeometry: true });
assert.equal(frameSampler.geometryVersion, geometryRevision + 1,
  'replacing or clearing the route provider invalidates road geometry');

const cupConfig = {
  mode: 'CUP',
  seed: 0xA11CE,
  environmentSchedule: [{ startStation: 0, endStation: Infinity, environmentId: 'forest' }],
  activeBehindMeters: 600,
  activeAheadMeters: 1800,
  sampleStepMeters: 4,
  frameOverlapMeters: 64,
  maxRetainedSamples: 4096,
  maxRetainedPatterns: 256,
  crossSectionProfile: getRoadCrossSectionProfile()
};

const terrainBoundarySession = new RoadRouteSession({
  mode: 'ENDLESS',
  seed: 0xF1A7,
  environmentSchedule: ['city', 'coast', 'desert', 'forest', 'snow', 'forest'].map((environmentId, index) => ({
    startStation: index * 4828,
    endStation: (index + 1) * 4828,
    environmentId
  })),
  repeatEnvironmentSchedule: true,
  transitionDistance: 1207,
  activeBehindMeters: 600,
  activeAheadMeters: 3600,
  frameOverlapMeters: 64,
  maxRetainedSamples: 8192,
  crossSectionProfile: getRoadCrossSectionProfile()
});
terrainBoundarySession.ensureRange(0, 6000);
const startTerrain = terrainBoundarySession.sampleTerrainField(0, 120);
const transitionTerrain = terrainBoundarySession.sampleTerrainField(4828, 120);
assert.equal(startTerrain.heightOffset, 0,
  'the route start begins with flat road-relative terrain');
assert.equal(transitionTerrain.heightOffset, 0,
  'every environment transition boundary has zero terrain height offset');
assert.equal(transitionTerrain.terrainBoundaryEnvelope, 0,
  'terrain relief tapers smoothly to zero at the transition boundary');
for (let boundaryIndex = 2; boundaryIndex <= 5; boundaryIndex++) {
  const boundaryField = terrainBoundarySession.sampleTerrainField(4828 * boundaryIndex, 120);
  assert.equal(boundaryField.heightOffset, 0,
    'each directed environment boundary is flat at boundary ' + boundaryIndex);
  assert.equal(boundaryField.terrainBoundaryEnvelope, 0,
    'each directed environment boundary applies the same zero-height envelope');
}
const boundaryBeachGround = sampleRoadRelativeGroundPosition(terrainBoundarySession, 4828, -30, {});
const boundaryRoadSurface = terrainBoundarySession.sampleRoadSurface(4828, -30, {});
assert.ok(Math.abs(boundaryBeachGround.y - boundaryRoadSurface.y) < 1e-6,
  'Coast beach relief also remains flat at the geographic boundary while ocean elevation stays fixed');
terrainBoundarySession.dispose();

const first = new RoadRouteSession(cupConfig);
const repeat = new RoadRouteSession(cupConfig);
assert.equal(first.seed, cupConfig.seed >>> 0, 'route sessions expose their normalized deterministic seed');
first.ensureRange(0, 1800);
assert.equal(first.sampleFrame(-18).distance, 0,
  'route session preserves the shared frame sampler clamp for negative grid stations');
assert.equal(first.getEnvironmentAt(-18), first.getEnvironmentAt(0),
  'environment lookup clamps negative grid stations to the route origin');
assert.deepEqual(first.samplePosition(-18), first.samplePosition(0),
  'route position sampling also clamps negative grid stations to the route origin');
assert.equal(first.getSequence()[0]?.id, 'straight', 'route session preserves the designed opening road pattern');
repeat.ensureRange(0, 1800);

const firstPosition = first.samplePosition(900);
const repeatPosition = repeat.samplePosition(900);
assert.deepEqual(firstPosition, repeatPosition,
  'same seed and configuration reproduce identical centerline positions');
const firstFrame = first.sampleFrame(900);
const repeatFrame = repeat.sampleFrame(900);
for (const field of ['x', 'y', 'z', 'tangentX', 'tangentY', 'tangentZ',
  'lateralX', 'lateralY', 'lateralZ', 'upX', 'upY', 'upZ', 'heading', 'grade']) {
  assert.ok(Math.abs(firstFrame[field] - repeatFrame[field]) < 1e-10,
    'same seed reproduces the same frame field: ' + field);
}

const originalOverlapFrame = { ...first.sampleFrame(900) };
assert.equal(first.advanceWindow(1200), true,
  'advancing beyond the active ahead window builds a replacement frame window');
const replacementOverlapFrame = first.sampleFrame(900);
for (const field of ['x', 'y', 'z', 'tangentX', 'tangentY', 'tangentZ',
  'lateralX', 'lateralY', 'lateralZ', 'upX', 'upY', 'upZ']) {
  assert.ok(Math.abs(originalOverlapFrame[field] - replacementOverlapFrame[field]) < 1e-7,
    'rolling frame overlap preserves continuity: ' + field);
}
assert.ok(first.getFrameWindow().startStation > 0,
  'rolling frame windows release old route stations instead of growing from zero');

const secondOverlapFrame = { ...first.sampleFrame(900) };
assert.equal(first.advanceWindow(1500.25), true,
  'a later non-grid-aligned player station advances the rolling frame window');
const secondReplacementFrame = first.sampleFrame(900);
for (const field of ['x', 'y', 'z', 'tangentX', 'tangentY', 'tangentZ',
  'lateralX', 'lateralY', 'lateralZ', 'upX', 'upY', 'upZ']) {
  assert.ok(Math.abs(secondOverlapFrame[field] - secondReplacementFrame[field]) < 1e-7,
    'grid-aligned rolling frame replacement remains continuous at arbitrary player stations: ' + field);
}
assert.equal(first.getFrameWindow().startStation % cupConfig.sampleStepMeters, 0,
  'rolling frame windows remain aligned to the generator sample grid');

const surface = first.sampleRoadSurface(900, 3.5);
assert.ok([surface.x, surface.y, surface.z, surface.surfaceOffset, surface.surfaceSlope].every(Number.isFinite),
  'road surface sampling uses the same frame and cross-section profile');
setRoadFrameTable(first.frameTable);
const trackSurface = sampleRoadSurfaceFrame(900, 3.5, {});
for (const field of ['x', 'y', 'z', 'lateralX', 'lateralY', 'lateralZ', 'upX', 'upY', 'upZ']) {
  assert.ok(Math.abs(surface[field] - trackSurface[field]) < 1e-8,
    'route session and Track share the exact road cross-section surface: ' + field);
}

assert.equal(first.getEnvironmentIdAt(900), 'forest',
  'Cup session retains its fixed environment identity');
const roadCorridorField = first.sampleTerrainField(900, 0);
assert.equal(roadCorridorField.heightOffset, 0,
  'road-relative terrain fields meet the road corridor at zero offset');
const forestField = first.sampleTerrainField(900, 80);
const repeatedForestField = repeat.sampleTerrainField(900, 80);
assert.deepEqual(forestField, repeatedForestField,
  'road-relative terrain fields reproduce exactly from the same seed and environment');
assert.ok(Number.isFinite(forestField.heightOffset) &&
  forestField.vegetationSuitability >= 0 && forestField.vegetationSuitability <= 1,
  'road-relative terrain fields return finite heights and bounded ecology attributes');

const finiteSchedule = new RoadRouteSession({
  mode: 'ENDLESS',
  seed: 0xF1E1D,
  environmentSchedule: [
    { startStation: 0, endStation: 1000, environmentId: 'coast' },
    { startStation: 1000, endStation: 2000, environmentId: 'desert' }
  ],
  transitionDistance: 100,
  activeBehindMeters: 64,
  activeAheadMeters: 200,
  frameOverlapMeters: 16,
  sampleStepMeters: 4,
  maxRetainedSamples: 512,
  maxRetainedPatterns: 32
});
assert.equal(finiteSchedule.getEnvironmentIdAt(1500), 'desert',
  'finite multi-environment schedules resolve the current environment');
assert.equal(finiteSchedule.getEnvironmentBlendAt(900).blend, 0,
  'finite schedule transition starts at zero');
assert.equal(finiteSchedule.getEnvironmentBlendAt(1000).blend, 0.5,
  'finite schedule transition is centered on its boundary');
assert.equal(finiteSchedule.getEnvironmentBlendAt(1100).blend, 1,
  'finite schedule transition completes at its authored width');
const finiteFieldBefore = finiteSchedule.sampleTerrainField(999, 80);
const finiteFieldAfter = finiteSchedule.sampleTerrainField(1001, 80);
assert.ok(Math.abs(finiteFieldBefore.heightOffset - finiteFieldAfter.heightOffset) < 1,
  'finite schedule terrain field remains continuous at environment boundaries');
finiteSchedule.dispose();

const fieldSampler = new RoadRelativeFieldSampler({ seed: 0xF13D });
const environmentFieldHeights = ROAD_ENVIRONMENT_ORDER.map(environmentId =>
  fieldSampler.sample(900, 80, environmentId).heightOffset);
assert.ok(new Set(environmentFieldHeights.map(value => value.toFixed(3))).size >= 4,
  'the five environment field profiles create materially distinct landform signatures');

assert.equal(first.getPatternAt(900).id, repeat.getPatternAt(900).id,
  'pattern metadata remains deterministic');

const camera = new THREE.PerspectiveCamera(55, 1, 0.1, 2000);
const chase = new ChaseCamera(camera);
chase.setRouteSession(first);
assert.equal(chase.isForestMountainExperienceActive(900), true,
  'chase camera reads the active environment profile from its injected route session');
chase.update(1 / 60, 900, 0, 0, 20);
assert.ok([camera.position.x, camera.position.y, camera.position.z].every(Number.isFinite),
  'chase camera samples finite positions through the injected rolling frame window');
chase.setRouteSession(null);


const endlessSchedule = ['city', 'coast', 'desert', 'forest', 'snow', 'forest'].map((environmentId, index) => ({
  startStation: index * 4828.032,
  endStation: (index + 1) * 4828.032,
  environmentId,
  experienceProfileId: index === 3 ? 'forest-uphill' : index === 5 ? 'forest-downhill' : undefined
}));
const endless = new RoadRouteSession({
  mode: 'ENDLESS',
  seed: 0xE11D1E55,
  environmentSchedule: endlessSchedule,
  repeatEnvironmentSchedule: true,
  transitionDistance: 1207,
  activeBehindMeters: 128,
  activeAheadMeters: 256,
  frameOverlapMeters: 32,
  maxRetainedSamples: 1024,
  maxRetainedPatterns: 64
});
endless.advanceWindow(0);
const endlessSegmentSpan = endlessSchedule[0].endStation - endlessSchedule[0].startStation;
chase.setRouteSession(endless);
assert.equal(chase.isForestMountainExperienceActive(endlessSegmentSpan * 3 + 900), true,
  'chase camera applies mountain framing during the Endless Forest uphill segment');
assert.equal(chase.isForestMountainExperienceActive(endlessSegmentSpan * 5 + 900), true,
  'chase camera applies mountain framing during the Endless Forest downhill segment');
assert.equal(chase.isForestMountainExperienceActive(endlessSegmentSpan + 900), false,
  'chase camera does not apply Forest mountain framing during the Coast segment');
chase.setRouteSession(null);
for (let station = 100; station <= 50000; station += 100) {
  endless.advanceWindow(station);
  const frame = endless.sampleFrame(station);
  assert.ok(Number.isFinite(frame.x + frame.y + frame.z),
    'long Endless route frames remain finite at station ' + station);
}
const retained = endless.getGeneratorWindow();
assert.ok(retained.sampleCount <= retained.capacity && retained.capacity === 1024,
  'long Endless generation retains a fixed-size sample ring');
assert.ok(retained.startStation > 40000,
  'old generator samples are recycled during long Endless runs');
assert.ok(retained.patternCount <= retained.patternCapacity && retained.patternCapacity === 64,
  'pattern metadata history remains bounded during long Endless runs');
assert.equal(endless.getEnvironmentIdAt(4828.032 * 2 + 900), 'desert',
  'Desert is a real segment in the six-environment Endless cycle');
const desertCoreRegion = endless.getGeographicRegionAt(4828.032 * 2 + 900);
assert.equal(desertCoreRegion.compositionAffinity.desert, 1,
  'the Desert core activates its own procedural scenery rather than only changing the route label');
assert.equal(endless.getEnvironmentIdAt(4828.032 * 6), 'city',
  'Endless environment schedule wraps deterministically after all six environment segments');
const span = 4828.032;
const cityCoastHalf = getGeographicTransitionProfile('city', 'coast').lengthMeters / 2;
const blendStart = endless.getEnvironmentBlendAt(span - cityCoastHalf);
const blendMid = endless.getEnvironmentBlendAt(span);
const blendEnd = endless.getEnvironmentBlendAt(span + cityCoastHalf);
assert.equal(blendStart.blend, 0, 'environment terrain transition begins at zero weight');
assert.ok(Math.abs(blendMid.blend - 0.5) < 1e-10,
  'environment terrain transition is centered on the three-mile boundary');
assert.equal(blendEnd.blend, 1, 'environment terrain transition completes at its geographic journey width');
const geographicRegion = endless.getGeographicRegionAt(span);
assert.ok(geographicRegion.regionId && geographicRegion.transitionId === 'city-to-coast',
  'the route exposes an authored geographic region at the environment boundary');
const affinityTotal = Object.values(geographicRegion.environmentAffinity)
  .reduce((sum, weight) => sum + weight, 0);
assert.ok(Math.abs(affinityTotal - 1) < 1e-8,
  'overlapping geographic regions normalize their environment affinities');
assert.ok(geographicRegion.regionWeights.length >= 2 &&
  geographicRegion.environmentAffinity.coast > 0,
  'the boundary retains blended intermediate ecology rather than switching between endpoint biomes');
assert.equal(geographicRegion.compositionAffinity.forest, 0,
  'future Forest scenery remains inactive during the City -> Coast journey');
assert.ok(geographicRegion.compositionAffinity.city > 0 &&
  geographicRegion.compositionAffinity.coast > 0,
  'only the outgoing and incoming environments contribute dedicated scenery during a journey');
assert.ok(geographicRegion.elevationMeters[0] < geographicRegion.elevationMeters[1] &&
  geographicRegion.windExposure > 0,
  'geographic region sampling exposes elevation and climate attributes');
const cityCoreRegion = endless.getGeographicRegionAt(300);
const cityCoreField = endless.sampleTerrainField(300, 80);
const originalCityField = endless.terrainFieldSampler.sample(300, 80, 3, {});
assert.equal(cityCoreRegion.transitionId, null);
assert.equal(cityCoreField.heightOffset, originalCityField.heightOffset,
  'existing City core terrain remains unchanged away from its flattened environment boundary');
assert.equal(cityCoreField.roughness, originalCityField.roughness);
assert.equal(cityCoreField.moisture, originalCityField.moisture);
const geographicField = endless.sampleTerrainField(span, 80);
assert.equal(geographicField.regionId, geographicRegion.regionId,
  'terrain fields consume the same authoritative geographic region as scenery placement');
assert.equal(geographicField.groundFamily, geographicRegion.groundFamily);
assert.equal(geographicField.geologyFamily, geographicRegion.geologyFamily);
assert.ok(geographicField.environmentAffinity.coast > 0,
  'intermediate geology and terrain fields incorporate all blended region affinities');


for (const [fromId, toId, boundaryStation] of [
  ['city', 'coast', span],
  ['coast', 'desert', span * 2],
  ['desert', 'forest', span * 3],
  ['forest', 'snow', span * 4],
  ['snow', 'forest', span * 5],
  ['forest', 'city', span * 6]
]) {
  const journeyProfile = getGeographicTransitionProfile(fromId, toId);
  const half = journeyProfile.lengthMeters / 2;
  for (const fraction of [0.18, 0.38, 0.58, 0.78, 0.92]) {
    const region = endless.getGeographicRegionAt(
      boundaryStation - half + journeyProfile.lengthMeters * fraction
    );
    assert.ok(Object.entries(region.compositionAffinity).every(([id, weight]) =>
      id === fromId || id === toId || weight <= 1e-8),
      'geographic region composition cannot activate a third environment during ' + fromId + ' -> ' + toId);
  }
}
const cityDeparture = endless.getRoadRouteIntentAt(span);
assert.ok(Math.abs(cityDeparture.targetHeading - Math.PI / 2) < 1e-6,
  'City -> Coast turns away from the static skyline by approximately 90 degrees: ' + JSON.stringify(cityDeparture));
assert.ok(Math.abs(endless.getRoadRouteIntentAt(span - cityCoastHalf)?.targetHeading ?? 1) < 1e-8,
  'City -> Coast departure begins aligned with the existing road');
const coastDesertHalf = getGeographicTransitionProfile('coast', 'desert').lengthMeters / 2;
const coastDeparture = endless.getRoadRouteIntentAt(span * 2);
assert.ok(Math.abs(coastDeparture.targetHeading - Math.PI) < 1e-6,
  'Coast -> Desert turns inland by approximately 90 degrees: ' + JSON.stringify(coastDeparture));
assert.ok(Math.abs((endless.getRoadRouteIntentAt(span * 2 + coastDesertHalf)?.targetHeading ?? 0) - Math.PI) < 1e-8,
  'Coast -> Desert keeps its completed inland heading after the turn');
const departureProbe = new RoadRouteSession({
  mode: 'ENDLESS',
  seed: 0xD1EC710,
  environmentSchedule: endlessSchedule,
  repeatEnvironmentSchedule: true,
  transitionDistance: 1207,
  activeBehindMeters: 128,
  activeAheadMeters: 256,
  maxRetainedSamples: 8192,
  maxRetainedPatterns: 256
});
const coastDepartureStartHeading = departureProbe.engine.sampleHeading(span - cityCoastHalf);
const coastDepartureEndHeading = departureProbe.engine.sampleHeading(span + cityCoastHalf);
assert.ok(Math.abs(coastDepartureEndHeading - coastDepartureStartHeading) > 1.0,
  'City -> Coast road patterns physically complete the 90-degree turn away from the static skyline');
const inlandDepartureStartHeading = departureProbe.engine.sampleHeading(span * 2 - coastDesertHalf);
const inlandDepartureEndHeading = departureProbe.engine.sampleHeading(span * 2 + coastDesertHalf);
assert.ok(Math.abs(inlandDepartureEndHeading - inlandDepartureStartHeading) > 1.0,
  'Coast -> Desert road patterns physically complete the 90-degree inland turn away from the shoreline');
const coastDepartureStartPosition = departureProbe.samplePosition(span - cityCoastHalf);
const coastDepartureEndPosition = departureProbe.samplePosition(span + cityCoastHalf);
assert.ok(coastDepartureEndPosition.x - coastDepartureStartPosition.x > 100,
  'the City-to-Coast turn advances the world-space road toward the coastline');
const inlandDepartureStartPosition = departureProbe.samplePosition(span * 2 - coastDesertHalf);
const inlandDepartureEndPosition = departureProbe.samplePosition(span * 2 + coastDesertHalf);
assert.ok(inlandDepartureStartPosition.z - inlandDepartureEndPosition.z > 100,
  'the Coast-to-Forest turn advances the world-space road inland away from the ocean');
departureProbe.dispose();
const journeyScratch = [];
const firstJourneyRange = endless.getGeographicJourneysInRange(span - 1800, span + 1800, journeyScratch);
assert.equal(firstJourneyRange.length, 1,
  'the route exposes one directed geographic journey inside its authored corridor');
assert.equal(firstJourneyRange[0].id, 'city-to-coast');
assert.equal(firstJourneyRange[0].landmarks.length, 3,
  'each geographic journey carries its authored landmark beats');
assert.ok(firstJourneyRange[0].startStation < span && firstJourneyRange[0].endStation > span,
  'geographic journey bounds straddle the environment boundary');
const wrapJourney = endless.getGeographicJourneysInRange(span * 6 - 1200, span * 6 + 1200, journeyScratch)
  .find(journey => journey.boundaryStation === span * 6);
assert.equal(wrapJourney?.id, 'forest-to-city',
  'geographic journey lookup preserves the authored Forest-to-City wraparound');

const fieldBeforeBoundary = endless.sampleTerrainField(span - 1, 80);
const fieldAfterBoundary = endless.sampleTerrainField(span + 1, 80);
assert.ok(Math.abs(fieldBeforeBoundary.heightOffset - fieldAfterBoundary.heightOffset) < 1,
  'road-relative terrain height remains continuous across an environment boundary');



const directionalSpan = 3 * 1609.344;
const directionalSession = new RoadRouteSession({
  mode: 'ENDLESS',
  seed: 0xD1EC710,
  environmentSchedule: ['city', 'coast', 'desert', 'forest', 'snow', 'forest'].map((environmentId, index) => ({
    startStation: index * directionalSpan,
    endStation: (index + 1) * directionalSpan,
    environmentId,
    experienceProfileId: index === 3 ? 'forest-uphill' : index === 5 ? 'forest-downhill' : undefined
  })),
  repeatEnvironmentSchedule: true,
  transitionDistance: 1207,
  activeBehindMeters: 600,
  activeAheadMeters: 3600,
  frameOverlapMeters: 64,
  maxRetainedSamples: 8192,
  crossSectionProfile: getRoadCrossSectionProfile()
});
const uphillWeights = directionalSession.engine.getWeightsAt(directionalSpan * 3 + 1800);
const downhillWeights = directionalSession.engine.getWeightsAt(directionalSpan * 5 + 1800);
assert.equal(directionalSession.getExperienceProfileAtSegment(2, 5), 'forest-downhill',
  'the repeated Forest schedule entry identifies its downhill profile');
assert.ok(uphillWeights['mountain-ascent'] > 0 &&
  uphillWeights['mountain-descent'] === 0,
  'the first Forest segment resolves its own uphill road-experience profile');
assert.ok(downhillWeights['mountain-descent'] > 0 &&
  downhillWeights['mountain-ascent'] === 0,
  'the repeated Forest segment resolves its distinct downhill road-experience profile: ' + JSON.stringify({ ascent: downhillWeights['mountain-ascent'], descent: downhillWeights['mountain-descent'] }));
const repeatedDirectionalSession = new RoadRouteSession({
  mode: 'ENDLESS',
  seed: 0xD1EC710,
  environmentSchedule: ['city', 'coast', 'desert', 'forest', 'snow', 'forest'].map((environmentId, index) => ({
    startStation: index * directionalSpan,
    endStation: (index + 1) * directionalSpan,
    environmentId,
    experienceProfileId: index === 3 ? 'forest-uphill' : index === 5 ? 'forest-downhill' : undefined
  })),
  repeatEnvironmentSchedule: true,
  transitionDistance: 1207,
  activeBehindMeters: 600,
  activeAheadMeters: 3600,
  frameOverlapMeters: 64,
  maxRetainedSamples: 8192,
  crossSectionProfile: getRoadCrossSectionProfile()
});
assert.deepEqual(
  directionalSession.engine.getWeightsAt(directionalSpan * 3 + 1800),
  repeatedDirectionalSession.engine.getWeightsAt(directionalSpan * 3 + 1800),
  'directional Forest profile selection remains deterministic for a fixed route schedule'
);
const coastHeading = directionalSession.engine.sampleHeading(directionalSpan + 1207);
assert.ok(coastHeading > 1.0 && coastHeading < 2.1,
  'the City-to-Coast route produces a real approximately 90-degree global turn');
const inlandHeading = directionalSession.engine.sampleHeading(directionalSpan * 2 + 1207);
assert.ok(Math.abs(Math.abs(inlandHeading) - Math.PI) < 0.55,
  'the Coast-to-Forest route produces a second approximately 90-degree turn inland');
repeatedDirectionalSession.dispose();

const baseJourneyCycle = [
  { environmentId: 'city' },
  { environmentId: 'coast' },
  { environmentId: 'desert' },
  { environmentId: 'forest', experienceProfileId: 'forest-uphill' },
  { environmentId: 'snow' },
  { environmentId: 'forest', experienceProfileId: 'forest-downhill' }
];
for (let startIndex = 0; startIndex < baseJourneyCycle.length; startIndex++) {
  const rotated = baseJourneyCycle.map((_, offset) =>
    baseJourneyCycle[(startIndex + offset) % baseJourneyCycle.length]
  ).map((entry, index) => ({
    startStation: index * directionalSpan,
    endStation: (index + 1) * directionalSpan,
    ...entry
  }));
  const rotatedSession = new RoadRouteSession({
    mode: 'ENDLESS',
    seed: 0xC1C1E + startIndex,
    environmentSchedule: rotated,
    repeatEnvironmentSchedule: true,
    transitionDistance: 1207,
    activeBehindMeters: 600,
    activeAheadMeters: 3600,
    frameOverlapMeters: 64,
    maxRetainedSamples: 8192,
    crossSectionProfile: getRoadCrossSectionProfile()
  });
  rotatedSession.ensureRange(0, directionalSpan * 6 + 1207);
  const citySegment = rotated.find(entry => entry.environmentId === 'city');
  const headingBeforeCityCoast = rotatedSession.sampleFrame(citySegment.endStation - 800, {}).heading;
  const headingAfterCityCoast = rotatedSession.sampleFrame(citySegment.endStation + 800, {}).heading;
  const cityCoastTurn = Math.atan2(
    Math.sin(headingAfterCityCoast - headingBeforeCityCoast),
    Math.cos(headingAfterCityCoast - headingBeforeCityCoast)
  );
  assert.ok(Math.abs(cityCoastTurn) > 1,
    'every cyclic starting environment preserves the geographic City-to-Coast turn');
  assert.equal(rotatedSession.getEnvironmentIdAt(0), rotated[0].environmentId,
    'Endless accepts each valid starting environment in the directed cycle');
  for (let segmentIndex = 0; segmentIndex < rotated.length; segmentIndex++) {
    const entry = rotated[segmentIndex];
    if (entry.environmentId === 'forest') {
      assert.equal(rotatedSession.getExperienceProfileAtSegment(2, segmentIndex),
        entry.experienceProfileId,
        'Forest uphill/downhill identity survives every valid cycle rotation');
    }
  }
  for (let boundaryIndex = 1; boundaryIndex <= rotated.length; boundaryIndex++) {
    const fromId = rotated[(boundaryIndex - 1) % rotated.length].environmentId;
    const toId = rotated[boundaryIndex % rotated.length].environmentId;
    let expectedHeading = null;
    if (fromId === 'city' && toId === 'coast') {
      expectedHeading = rotated[0].environmentId === 'coast' ? 0 : Math.PI / 2;
    } else if (fromId === 'coast' && toId === 'forest') {
      expectedHeading = rotated[0].environmentId === 'coast' ? Math.PI / 2 : Math.PI;
    }
    if (expectedHeading !== null) {
      const intent = rotatedSession.getRoadRouteIntentAt(boundaryIndex * directionalSpan + 1207);
      assert.ok(intent && Math.abs(intent.targetHeading - expectedHeading) < 1e-6,
        'each completed Coast/City turn retains its 90-degree global heading');
    }
  }
  rotatedSession.dispose();
}
directionalSession.dispose();

first.dispose();
first.dispose();
assert.throws(() => first.sampleFrame(900), /disposed/,
  'disposed route sessions reject sampling and repeated disposal is safe');

repeat.dispose();
endless.dispose();
setRoadFrameTable(null);

console.log('Road route session checks passed: deterministic generation, rolling frame continuity, shared surface sampling, bounded long-run storage and disposal.');
