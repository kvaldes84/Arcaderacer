import assert from 'node:assert/strict';
import {
  ROAD_ENVIRONMENT_ORDER,
  ROAD_ENVIRONMENT_PROFILES,
  ROAD_PATTERN_CATALOG,
  ROAD_PATTERN_ENVIRONMENT_SPAN,
  ROAD_PATTERN_MAX_ELEVATION,
  ROAD_PATTERN_MAX_HEADING,
  ROAD_PATTERN_STEP
} from '../src/road/RoadPatternCatalog.js';
import { RoadPatternEngine } from '../src/road/RoadPatternEngine.js';
import { activateRoadPatternPath, clearRoadPatternPath } from '../src/road/RoadPatternPath.js';
import { roadX, roadXBase, roadY, roadYBase, setBumpJumpRoadPathZones } from '../src/track.js';

function sampleSequence(seed, environmentIndex, end = 18000) {
  const engine = new RoadPatternEngine({ seed, environmentIndex });
  const samples = [];
  for (let z = 0; z <= end; z += 32) {
    samples.push([engine.sampleX(z), engine.sampleY(z), engine.sampleHeading(z)]);
  }
  return { engine, samples };
}

const first = sampleSequence(0x1234ABCD, 0);
const repeat = sampleSequence(0x1234ABCD, 0);
const otherSeed = sampleSequence(0x1234ABCE, 0);
assert.deepEqual(first.samples, repeat.samples,
  'identical seeds and profiles reproduce identical road coordinates');
assert.notDeepEqual(first.samples, otherSeed.samples,
  'different seeds produce different road geometry');

for (const environment of ROAD_ENVIRONMENT_ORDER) {
  const weights = ROAD_ENVIRONMENT_PROFILES[environment];
  assert.ok(weights, environment + ' has a road profile');
  for (const id of Object.keys(ROAD_PATTERN_CATALOG)) {
    assert.ok(Number.isFinite(weights[id]) && weights[id] > 0,
      environment + ' retains a nonzero chance for pattern ' + id);
  }
}
assert.equal(new Set(ROAD_ENVIRONMENT_ORDER.map(name =>
  JSON.stringify(ROAD_ENVIRONMENT_PROFILES[name]))).size, 5,
  'all five environments have distinct weighting profiles');

const engine = first.engine;
const sequence = engine.getSequence();
assert.ok(sequence.length >= 20, 'long generated roads contain many reusable patterns');
assert.equal(sequence[0].id, 'straight', 'each run begins with a readable opening straight');
assert.ok(sequence.every((entry, index) =>
  index === 0 || entry.id !== sequence[index - 1].id),
  'the same exact pattern is not selected consecutively');

let maximumHeading = 0;
let maximumGrade = 0;
let maximumCurvature = 0;
let maximumElevationOffset = 0;
for (let z = 0; z <= 18000; z += ROAD_PATTERN_STEP) {
  maximumHeading = Math.max(maximumHeading, Math.abs(engine.sampleHeading(z)));
  maximumGrade = Math.max(maximumGrade, Math.abs(engine.sampleGrade(z)));
  maximumCurvature = Math.max(maximumCurvature, Math.abs(engine.sampleCurvature(z)));
  maximumElevationOffset = Math.max(maximumElevationOffset, Math.abs(engine.sampleY(z)));
}
assert.ok(maximumHeading <= ROAD_PATTERN_MAX_HEADING + 1e-9,
  'road heading remains within its designed limit');
assert.ok(maximumGrade <= 0.026 + 1e-9,
  'road gradient remains within its designed limit');
assert.ok(maximumCurvature <= 0.00068 + 1e-9,
  'road curvature remains within the catalog limit');
assert.ok(maximumElevationOffset <= ROAD_PATTERN_MAX_ELEVATION + 1e-6,
  'the full elevation profile remains inside the designed vertical envelope');
assert.ok(Math.max(...sequence.map(entry => Math.abs(entry.direction))) <= 1);
assert.ok(Math.max(...sequence.map(entry => entry.length)) <= 720);
assert.ok(Math.max(...sequence.map(entry => entry.length)) >= 260);

for (const entry of sequence.slice(1)) {
  const boundary = entry.start;
  const beforeX = engine.sampleX(boundary - ROAD_PATTERN_STEP);
  const atX = engine.sampleX(boundary);
  const afterX = engine.sampleX(boundary + ROAD_PATTERN_STEP);
  const beforeY = engine.sampleY(boundary - ROAD_PATTERN_STEP);
  const atY = engine.sampleY(boundary);
  const afterY = engine.sampleY(boundary + ROAD_PATTERN_STEP);
  assert.ok(Math.abs((atX - beforeX) - (afterX - atX)) < 2.5,
    'horizontal direction changes remain bounded at pattern boundaries');
  assert.ok(Math.abs((atY - beforeY) - (afterY - atY)) < 0.35,
    'elevation changes remain bounded at pattern boundaries');
  assert.ok(Math.abs(engine.sampleGrade(boundary)) < 0.01,
    'vertical profile returns smoothly to its boundary condition');
}

const boundary = ROAD_PATTERN_ENVIRONMENT_SPAN;
const endless = new RoadPatternEngine({
  seed: 99,
  environmentAt: distance => Math.floor(distance / ROAD_PATTERN_ENVIRONMENT_SPAN) % 5
});
const left = endless.sampleX(boundary - 4);
const center = endless.sampleX(boundary);
const right = endless.sampleX(boundary + 4);
assert.ok(Number.isFinite(left) && Number.isFinite(center) && Number.isFinite(right),
  'environment transitions retain valid road coordinates');
assert.ok(Math.abs((center - left) - (right - center)) < 2.5,
  'environment weighting transitions do not create a geometric discontinuity');
assert.equal(endless.getEnvironmentAt(boundary - 640), 0,
  'the outgoing environment remains active at the start of the blend window');
assert.equal(endless.getEnvironmentAt(boundary), 1,
  'the established three-mile boundary selects the next environment');
assert.equal(endless.getEnvironmentAt(boundary + 640), 1,
  'the incoming environment remains active at the end of the blend window');
const blendStart = endless.getWeightsAt(boundary - 640);
const blendMiddle = endless.getWeightsAt(boundary);
const blendEnd = endless.getWeightsAt(boundary + 640);
for (const id of Object.keys(ROAD_PATTERN_CATALOG)) {
  assert.ok(Math.abs(blendStart[id] - ROAD_ENVIRONMENT_PROFILES.coast[id]) < 1e-9,
    'the transition starts with the outgoing environment profile');
  assert.ok(Math.abs(blendEnd[id] - ROAD_ENVIRONMENT_PROFILES.desert[id]) < 1e-9,
    'the transition ends with the incoming environment profile');
  assert.ok(Math.abs(blendMiddle[id] -
    (ROAD_ENVIRONMENT_PROFILES.coast[id] + ROAD_ENVIRONMENT_PROFILES.desert[id]) / 2) < 1e-9,
    'the transition midpoint is an even blend of adjacent profiles');
}
assert.equal(endless.getEnvironmentAt(ROAD_PATTERN_ENVIRONMENT_SPAN * 5), 0,
  'the five-environment rotation wraps to Coast after Snow');

clearRoadPatternPath();
const baseX = roadXBase(700);
const baseY = roadYBase(700);
assert.equal(roadX(700), baseX, 'legacy road path remains active when patterns are disabled');
assert.equal(roadY(700), baseY, 'legacy elevation path remains active when patterns are disabled');

activateRoadPatternPath({ seed: 7, environmentIndex: 2 });
assert.notEqual(roadX(700), baseX, 'active pattern path supplies horizontal coordinates');
assert.notEqual(roadY(700), baseY, 'active pattern path supplies elevation coordinates');
clearRoadPatternPath();
assert.equal(roadX(700), baseX, 'clearing a pattern session restores the original road path');
assert.equal(roadY(700), baseY, 'clearing a pattern session restores original elevation');

setBumpJumpRoadPathZones([{
  warningZ: 500, zoneEndZ: 700, centerX: 12, centerY: 3, transitionLength: 100
}]);
activateRoadPatternPath({ seed: 7, environmentIndex: 2 });
assert.equal(roadX(600), 12, 'Bump & Jump path overrides take precedence over the pattern provider');
assert.equal(roadY(600), 3, 'Bump & Jump elevation overrides remain authoritative');
clearRoadPatternPath();
setBumpJumpRoadPathZones([]);
assert.equal(roadX(700), roadXBase(700));
assert.equal(roadY(700), roadYBase(700));

console.log('Road-pattern engine checks passed: determinism, environment profiles, continuity, limits and legacy-path isolation.');
