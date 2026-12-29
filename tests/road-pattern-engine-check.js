import assert from 'node:assert/strict';
import * as THREE from '../vendor/three.module.js';
import { CONFIG } from '../src/config.js';
import { ChaseCamera } from '../src/camera.js';
import {
  ROAD_ENVIRONMENT_ORDER,
  ROAD_ENVIRONMENT_PROFILES,
  ROAD_PATTERN_CATALOG,
  ROAD_PATTERN_ENVIRONMENT_SPAN,
  ROAD_PATTERN_MAX_ELEVATION,
  ROAD_PATTERN_MAX_GRADE,
  ROAD_PATTERN_MAX_HEADING,
  ROAD_PATTERN_STEP
} from '../src/road/RoadPatternCatalog.js';
import { RoadPatternEngine } from '../src/road/RoadPatternEngine.js';
import {
  ROAD_ENVIRONMENT_EXPERIENCES,
  ROAD_EXPERIENCE_CONTROLLED_PATTERNS,
  ROAD_EXPERIENCE_PROFILES
} from '../src/road/RoadExperienceCatalog.js';
import { activateRoadPatternPath, clearRoadPatternPath } from '../src/road/RoadPatternPath.js';
import { roadX, roadXBase, roadY, roadYBase, sampleRoadFrame, sampleRoadPoint, setBumpJumpRoadPathZones } from '../src/track.js';

function sampleSequence(seed, environmentIndex, end = 18000, experienceProfiles = {}) {
  const engine = new RoadPatternEngine({ seed, environmentIndex, experienceProfiles });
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
    assert.ok(Number.isFinite(weights[id] ?? 0) && (weights[id] ?? 0) >= 0,
      environment + ' has a finite nonnegative weight for pattern ' + id);
    if (!id.startsWith('mountain-')) {
      assert.ok(weights[id] > 0, environment + ' retains ordinary road pattern ' + id);
    } else {
      assert.equal(weights[id] > 0, environment === 'forest',
        'mountain-pass patterns are isolated to Forest during this release');
    }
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
assert.ok(maximumGrade <= ROAD_PATTERN_MAX_GRADE + 1e-9,
  'road gradient remains within the global 15% design limit');
assert.ok(maximumCurvature <= 0.00068 + 1e-9,
  'road curvature remains within the catalog limit');
assert.ok(maximumElevationOffset <= ROAD_PATTERN_MAX_ELEVATION + 1e-6,
  'the full elevation profile remains inside the designed vertical envelope');
assert.ok(Math.max(...sequence.map(entry => Math.abs(entry.direction))) <= 1);
assert.ok(Math.max(...sequence.map(entry => entry.length)) <= 720);
assert.ok(Math.max(...sequence.map(entry => entry.length)) >= 260);

for (const definition of Object.values(ROAD_PATTERN_CATALOG)) {
  assert.ok(definition.maxGrade <= ROAD_PATTERN_MAX_GRADE,
    definition.id + ' does not exceed the global grade limit');
  if (definition.maxGrade >= 0.09) {
    assert.ok(definition.maxCurvature <= 0.00004,
      definition.id + ' keeps steep grades on near-straight road geometry');
  }
  if (definition.maxGrade >= 0.13) {
    assert.ok(definition.maxCurvature <= 0.00002 && definition.length[1] <= 128,
      definition.id + ' keeps 13–15% grades brief and nearly straight');
  }
}
assert.deepEqual(ROAD_PATTERN_CATALOG['mountain-very-steep-ascent'].gradeRange, [0.11, 0.12],
  'the route catalog includes a distinct 11–12% grade tier');
assert.deepEqual(ROAD_PATTERN_CATALOG['mountain-extreme-ascent'].gradeRange, [0.13, 0.15],
  'the route catalog reserves 13–15% grades for rare extreme sections');
const forestRun = sampleSequence(0xF07E57, 2, 18000, ROAD_ENVIRONMENT_EXPERIENCES);
const forestSequence = forestRun.engine.getSequence();

function assertArcLengthSampling(sampledEngine, label) {
  const start = {};
  const end = {};
  let maximumStepError = 0;
  for (let station = 0; station < 18000; station += ROAD_PATTERN_STEP) {
    sampledEngine.samplePosition(station, start);
    sampledEngine.samplePosition(station + ROAD_PATTERN_STEP, end);
    const measuredDistance = Math.hypot(
      end.x - start.x, end.y - start.y, end.z - start.z
    );
    maximumStepError = Math.max(maximumStepError,
      Math.abs(measuredDistance - ROAD_PATTERN_STEP));
  }
  assert.ok(maximumStepError <= 1e-6,
    label + ' preserves route station as true 3D centerline distance; maximum step error=' +
    maximumStepError);
}
assertArcLengthSampling(engine, 'ordinary road patterns');
assertArcLengthSampling(forestRun.engine, 'steep Forest road patterns');
assert.ok(forestSequence.some(entry => entry.id.startsWith('mountain-')),
  'Forest route composition selects authored mountain-pass patterns');
assert.ok(forestSequence.some(entry => entry.gradeScale >= 0.05),
  'Forest route composition generates grades of at least 5%');
assert.ok(forestSequence.every(entry => entry.gradeScale <= 0.15 + 1e-9),
  'Forest route composition never exceeds 15% grade');
let forestMaximumGrade = 0;
let forestHighGradeSamples = 0;
for (let z = 0; z <= 18000; z += ROAD_PATTERN_STEP) {
  const grade = Math.abs(forestRun.engine.sampleGrade(z));
  forestMaximumGrade = Math.max(forestMaximumGrade, grade);
  if (grade >= 0.05) forestHighGradeSamples++;
}
assert.ok(forestMaximumGrade >= 0.05 && forestMaximumGrade <= ROAD_PATTERN_MAX_GRADE + 1e-9,
  'Forest road geometry realizes the requested 5–15% grade range');
assert.ok(forestHighGradeSamples >= 20,
  'steeper mountain grades persist for meaningful road distances, not isolated samples');
assert.deepEqual(
  sampleSequence(0xF07E57, 2, 18000, ROAD_ENVIRONMENT_EXPERIENCES).engine.getSequence(),
  forestSequence,
  'authored Forest experience phases remain deterministic for a fixed seed'
);
assert.equal(forestRun.engine.getWeightsAt(200)['mountain-ascent'], 0,
  'the Forest approach phase does not begin with an abrupt steep climb');
assert.ok(forestRun.engine.getWeightsAt(900)['mountain-ascent'] >
  forestRun.engine.getWeightsAt(200)['mountain-ascent'],
  'the Forest route director progressively emphasizes the sustained ascent');
assert.ok(forestRun.engine.getWeightsAt(3500)['mountain-descent'] >
  forestRun.engine.getWeightsAt(900)['mountain-descent'],
  'the Forest route director deliberately transitions from ascent to descent');

const forestProfile = ROAD_EXPERIENCE_PROFILES['forest-mountain-pass-v1'];
assert.equal(ROAD_ENVIRONMENT_EXPERIENCES.forest, forestProfile.id,
  'Forest maps to a versioned road-experience profile');
assert.equal(forestProfile.phases[0].start, 0,
  'the first Forest experience phase starts at the environment origin');
for (let i = 0; i < forestProfile.phases.length; i++) {
  const phase = forestProfile.phases[i];
  assert.ok(phase.end > phase.start, phase.id + ' has positive duration');
  if (i > 0) assert.equal(forestProfile.phases[i - 1].end, phase.start,
    'Forest experience phases are contiguous without gaps or overlaps');
  for (const id of ROAD_EXPERIENCE_CONTROLLED_PATTERNS) {
    assert.ok(Number.isFinite(phase.weights[id]) && phase.weights[id] >= 0,
      phase.id + ' defines a finite multiplier for ' + id);
  }
}
assert.equal(forestProfile.phases.at(-1).end, forestProfile.cycleDistance,
  'the Forest experience phases cover the full environment span');

const endlessForestEngine = new RoadPatternEngine({
  seed: 0xC0FFEE,
  environmentSpan: ROAD_PATTERN_ENVIRONMENT_SPAN,
  transitionDistance: 640,
  environmentAt: distance => Math.floor(Math.max(0, distance) /
    ROAD_PATTERN_ENVIRONMENT_SPAN) % ROAD_ENVIRONMENT_ORDER.length,
  experienceProfiles: ROAD_ENVIRONMENT_EXPERIENCES
});
const forestEntry = ROAD_PATTERN_ENVIRONMENT_SPAN * 2;
const forestExit = ROAD_PATTERN_ENVIRONMENT_SPAN * 3;
assert.equal(endlessForestEngine.getWeightsAt(forestEntry - 640)['mountain-ascent'], 0,
  'mountain patterns do not leak into the preceding environment');
assert.equal(endlessForestEngine.getWeightsAt(forestEntry)['mountain-ascent'], 0,
  'the Forest approach phase begins without a sudden steep ascent');
assert.ok(endlessForestEngine.getWeightsAt(forestEntry + 900)['mountain-ascent'] > 0,
  'Endless enables the Forest ascent after the approach phase');
assert.equal(endlessForestEngine.getWeightsAt(forestExit)['mountain-descent'], 0,
  'mountain patterns are removed cleanly at the Forest-to-next-environment transition');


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

const forestCameraPath = activateRoadPatternPath({
  seed: 0xF07E57,
  environmentIndex: 2,
  experienceProfiles: ROAD_ENVIRONMENT_EXPERIENCES
});
assert.notEqual(roadX(700), baseX, 'active pattern path supplies horizontal coordinates');
assert.notEqual(roadY(700), baseY, 'active pattern path supplies elevation coordinates');
const adaptedFrame = sampleRoadFrame(700);
assert.equal(adaptedFrame.distance, 700);
assert.ok([adaptedFrame.tangentX, adaptedFrame.tangentY, adaptedFrame.tangentZ,
  adaptedFrame.lateralX, adaptedFrame.lateralY, adaptedFrame.lateralZ,
  adaptedFrame.upX, adaptedFrame.upY, adaptedFrame.upZ].every(Number.isFinite),
  'RoadPatternEngine coordinates adapt into a finite 3D road frame');
const adaptedPoint = sampleRoadPoint(700, 4, 1.2);
assert.ok(Number.isFinite(adaptedPoint.x + adaptedPoint.y + adaptedPoint.z),
  'the legacy pattern provider supports frame-relative road points');

let steepCameraDistance = null;
for (let distance = 520; distance < 4300; distance += ROAD_PATTERN_STEP) {
  const grade = Math.abs(forestCameraPath.sampleGrade(distance));
  const lookAheadDelta = roadY(distance + CONFIG.CAMERA.LOOK_AHEAD) - roadY(distance);
  if (grade >= 0.05 && Math.abs(lookAheadDelta) > 1.2) {
    steepCameraDistance = distance;
    break;
  }
}
assert.ok(Number.isFinite(steepCameraDistance),
  'the Forest experience provides a sustained grade for camera validation');

const camera = new THREE.PerspectiveCamera(55, 1, 0.1, 2000);
const chase = new ChaseCamera(camera);
const cameraDt = 0.1;
const cameraSpeed = CONFIG.CAR.MAX_SPEED;
const currentRoadY = roadY(steepCameraDistance);
const aheadRoadY = roadY(steepCameraDistance + CONFIG.CAMERA.LOOK_AHEAD);
const expectedLead = THREE.MathUtils.clamp(aheadRoadY - currentRoadY, -8, 8) * 0.35;
const currentFrame = sampleRoadFrame(steepCameraDistance);
const targetFrame = sampleRoadFrame(steepCameraDistance + CONFIG.CAMERA.LOOK_AHEAD);
const expectedDamping = 4 + Math.min(2, Math.abs(currentFrame.grade) * 10);
const expectedCameraY = THREE.MathUtils.damp(
  chase.normalPosition.y,
  currentFrame.y + CONFIG.CAMERA.HEIGHT + 0.5,
  expectedDamping,
  cameraDt
);
chase.update(cameraDt, steepCameraDistance, 0, 0, cameraSpeed);
assert.ok(Math.abs(chase.normalTarget.y - (currentFrame.y + 2 + expectedLead)) < 1e-6,
  'Forest mountain camera preserves baseline framing while anticipating the upcoming grade');
assert.ok(Math.abs(chase.normalPosition.y - expectedCameraY) < 1e-6,
  'Forest mountain camera preserves player-relative height while increasing damping in proportion to road grade');
assert.equal(chase.normalPosition.z, chase.desiredPosition.z,
  'chase camera preserves immediate longitudinal tracking instead of accumulating high-speed follow lag');
assert.ok(chase.isForestMountainExperienceActive(steepCameraDistance),
  'camera elevation adaptation is enabled for the Forest mountain-pass experience');

clearRoadPatternPath();
chase.update(cameraDt, steepCameraDistance, 0, 0, cameraSpeed);
assert.equal(chase.normalTarget.y, sampleRoadFrame(steepCameraDistance).y + 2,
  'non-mountain camera look target preserves current-road elevation');
assert.equal(chase.isForestMountainExperienceActive(steepCameraDistance), false,
  'Bump & Jump and non-profile sessions do not activate mountain camera behavior');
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
