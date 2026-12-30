import assert from 'node:assert/strict';
import * as THREE from '../vendor/three.module.js';
import { EnvironmentScenery } from '../src/EnvironmentScenery.js';
import { CONFIG } from '../src/config.js';

const scene = new THREE.Scene();
const horizon = new THREE.Group();
scene.add(horizon);
const road = (z, lateral = 0, target = null) => {
  const heading = Math.atan2(.012 * Math.cos(z * .001), 1);
  const lateralX = Math.cos(heading), lateralZ = -Math.sin(heading);
  const point = target || {};
  point.x = Math.sin(z * .001) * 12 + lateralX * lateral;
  point.y = Math.sin(z * .002) * 2;
  point.z = z + lateralZ * lateral;
  point.heading = heading;
  point.lateralX = lateralX; point.lateralY = 0; point.lateralZ = lateralZ;
  point.tangentX = Math.sin(heading); point.tangentY = 0; point.tangentZ = Math.cos(heading);
  point.upX = 0; point.upY = 1; point.upZ = 0;
  return point;
};
const makeJourneySession = (fromIndex, toIndex) => ({
  config: { activeBehindMeters: 600, activeAheadMeters: 4650, frameOverlapMeters: 64, environmentSchedule: [
    { startStation: 0, endStation: 400, environmentId: ENVIRONMENT_IDS[fromIndex] },
    { startStation: 400, endStation: 800, environmentId: ENVIRONMENT_IDS[toIndex] }
  ] },
  terrainFieldSampler: { roadEdge: 10 },
  getGeographicJourneysInRange(start, end, out = []) { out.length = 0; return out; },
  sampleRoadSurface(station, lateral, out = {}) {
    return road(station, lateral, out);
  },
  sampleTerrainField() { return { heightOffset: 0 }; },
  getGeographicRegionAt(station) {
    const progress = THREE.MathUtils.clamp((station - 100) / 300, 0, 1);
    return {
      regionId: fromIndex + '-to-' + toIndex + '-corridor',
      transitionId: fromIndex + '-to-' + toIndex,
      progress,
      environmentAffinity: {
        [ENVIRONMENT_IDS[fromIndex]]: 1 - progress,
        [ENVIRONMENT_IDS[toIndex]]: progress
      }
    };
  }
});
const ENVIRONMENT_IDS = ['coast', 'desert', 'forest', 'city', 'snow'];
const scenery = new EnvironmentScenery(scene, road, horizon);
scenery.getRoadPoint = (station, lateral = 0, target = {}) =>
  scenery.routeSession?.sampleRoadSurface
    ? scenery.routeSession.sampleRoadSurface(station, lateral, target)
    : road(station, lateral, target);
scenery.setEnvironment(0, 0);
assert.throws(() => scenery.setGeographicTransition(0, 1, 0.5, 250),
  /require a route session/,
  'the old whole-environment fallback cannot run without spatial region data');

const coastPropMaterial = scenery.environments[0].archetypes[0].material;
const desertPropMaterial = scenery.environments[1].archetypes[0].material;
const coastHorizonMaterial = scenery.horizonProfiles[0].children[0].material;
const coastOpacity = coastPropMaterial.opacity;
const desertOpacity = desertPropMaterial.opacity;
const coastHorizonOpacity = coastHorizonMaterial.opacity;
const coastTransparent = coastPropMaterial.transparent;
const coastDepthWrite = coastPropMaterial.depthWrite;

scenery.setRouteSession(makeJourneySession(0, 1));
assert.equal(scenery.desertComposition.environmentWeightAt(0), 0,
  'Desert objects remain hidden at stations that still belong to Coast');
assert.equal(scenery.desertComposition.environmentWeightAt(400), 1,
  'Desert objects are pre-filtered at their own future route stations');
assert.equal(scenery.forestComposition.environmentWeightAt(0), 0,
  'Forest objects do not bleed into Coast stations');
assert.equal(scenery.snowComposition.environmentWeightAt(0), 0,
  'Snow objects do not bleed into Coast stations');
assert.equal(scenery.ringLength, 3648,
  'route scenery allocates a ring just beyond its configured forward visibility window');
scenery.reset(0, 0);
assert.ok(Math.max(...scenery.props.map(prop => prop.z)) <= 350 + 4650 + 64,
  'all initial roadside props are generated inside the active road-frame window');
const propStationsBeforeHandoff = scenery.props.map(prop => prop.z);
const propEnvironmentsBeforeHandoff = scenery.props.map(prop => prop.activeEnvironmentIndex);
scenery.setGeographicTransition(0, 1, 0.5, 250);
assert.ok(Math.abs(scenery.coastline.waterMaterial.opacity - 0.5) < 1e-6,
  'Coast ocean fades with the same regional affinity as the route-relative beach during handoff');
assert.deepEqual(scenery.props.map(prop => prop.z), propStationsBeforeHandoff,
  'geographic handoffs do not reposition props that have not passed behind the camera');
assert.deepEqual(scenery.props.map(prop => prop.activeEnvironmentIndex), propEnvironmentsBeforeHandoff,
  'geographic handoffs do not replace visible prop identities in place');
assert.equal(scenery.activeIndex, 1, 'destination environment owns procedural recycling during the journey');
assert.equal(scenery.environments[0].group.visible, true, 'environment pools remain resident rather than being swapped as cards');
assert.equal(scenery.environments[1].group.visible, true, 'destination environment pool remains resident');
assert.equal(scenery.horizonProfiles[0].visible, true, 'outgoing horizon remains present in the shared geographic corridor');
assert.equal(scenery.horizonProfiles[1].visible, true, 'incoming horizon joins the outgoing silhouette during the geographic overlap');
assert.equal(coastPropMaterial.opacity, coastOpacity, 'outgoing scenery is never opacity-faded');
assert.equal(desertPropMaterial.opacity, desertOpacity, 'incoming scenery is never opacity-faded');
assert.ok(Math.abs(coastHorizonMaterial.opacity - 0.5) < 1e-6,
  'outgoing horizon opacity follows the spatial region blend');
assert.equal(coastPropMaterial.transparent, coastTransparent, 'journeys do not change transparency state');
assert.equal(coastPropMaterial.depthWrite, coastDepthWrite, 'journeys do not disable depth writing');
scenery.update(350, 1, 1 / 60);
scenery.update(1600, 1, 1 / 60);
assert.ok(scenery.props[0].z >= 1600 + 3000 &&
  scenery.props[0].z <= 1600 + 4650 + 64,
  'recycled roadside objects return near the far horizon and remain inside the active frame window');
assert.ok(scenery.coastline.worldAnchor,
  'the Coast ocean captures a world-space anchor from the Coast route segment');
const oceanPositions = scenery.coastline.ocean.geometry.getAttribute('position');
const anchor = scenery.coastline.worldAnchor;
const firstSegmentX = oceanPositions.getX(0);
const firstSegmentZ = oceanPositions.getZ(0);
const nextSegmentX = oceanPositions.getX(169);
const nextSegmentZ = oceanPositions.getZ(169);
const segmentDeltaX = nextSegmentX - firstSegmentX;
const segmentDeltaZ = nextSegmentZ - firstSegmentZ;
assert.equal(oceanPositions.count, 80 * 169,
  'the Coast ocean retains its full bounded segment mesh');
for (let vertex = 0; vertex < oceanPositions.count; vertex++) {
  assert.ok(Number.isFinite(oceanPositions.getX(vertex)) &&
    Number.isFinite(oceanPositions.getY(vertex)) &&
    Number.isFinite(oceanPositions.getZ(vertex)),
    'the Coast water mesh remains finite across every recycled segment');
  assert.ok(Math.abs(oceanPositions.getY(vertex) - anchor.waterY) < 1e-5,
    'the Coast water surface remains on its fixed world elevation');
}

scenery.setGeographicTransition(0, 1, 0.75, 350);
assert.equal(scenery.horizonProfiles[0].visible, true, 'the outgoing horizon remains during its nonzero transition influence');
assert.ok(Math.abs(coastHorizonMaterial.opacity - (1 / 6)) < 1e-6,
  'outgoing horizon opacity decreases smoothly as the region blend advances');
assert.equal(scenery.horizonProfiles[1].visible, true, 'the destination horizon remains as its geographic region takes over');
assert.equal(coastPropMaterial.opacity, coastOpacity);
assert.equal(desertPropMaterial.opacity, desertOpacity);

scenery.setGeographicTransition(0, 1, 1, 401);
assert.equal(scenery.transitionState, null, 'journey state is cleared at its spatial endpoint');
assert.equal(scenery.horizonProfiles[0].visible, false);
assert.equal(scenery.horizonProfiles[1].visible, true);
assert.equal(coastHorizonMaterial.opacity, 0);
assert.equal(coastPropMaterial.opacity, coastOpacity);
assert.equal(desertPropMaterial.opacity, desertOpacity);
assert.equal(coastPropMaterial.transparent, coastTransparent);
assert.equal(coastPropMaterial.depthWrite, coastDepthWrite);
const coastAnchorAfterExit = { ...scenery.coastline.worldAnchor };
scenery.applyGeographicRegionVisibility(700);
assert.equal(scenery.coastline.group.visible, false,
  'the Coast composition is hidden after the geographic transition corridor ends');
assert.equal(scenery.coastline.ocean.visible, false,
  'Coast ocean cannot persist into the destination environment after its regional influence ends');
assert.ok(scenery.environments.every(environment =>
  environment.archetypes.every(entry => entry.mesh.visible)),
  'pooled environment scenery meshes remain resident through geographic handoffs');
assert.deepEqual(scenery.coastline.worldAnchor, coastAnchorAfterExit,
  'leaving Coast does not rotate or relocate the ocean with the road');

for (let fromIndex = 0; fromIndex < 5; fromIndex++) {
  const toIndex = (fromIndex + 1) % 5;
  scenery.setRouteSession(null);
  assert.equal(scenery.ringLength, scenery.baseRingLength,
    'leaving a route session restores the full legacy scenery pool span for Bump & Jump');
  assert.equal(scenery.forestComposition.ringLength, scenery.baseRingLength,
    'Forest composition restores its full pool span outside Cup/Endless');
  assert.equal(scenery.desertComposition.ringLength, scenery.baseRingLength,
    'Desert composition restores its full pool span outside Cup/Endless');
  assert.equal(scenery.snowComposition.ringLength, scenery.baseRingLength,
    'Snow composition restores its full pool span outside Cup/Endless');
  scenery.reset(0, fromIndex);
  assert.equal(scenery.desertComposition.routeSessionActive, false);
  assert.equal(scenery.forestComposition.routeSessionActive, false);
  assert.equal(scenery.snowComposition.routeSessionActive, false);
  assert.ok(scenery.props[0].z < CONFIG.ROAD.FOG_FAR,
    'legacy Bump & Jump roadside props seed near the player rather than beyond the fog horizon');
  const selectedComposition = fromIndex === 1 ? scenery.desertComposition
    : fromIndex === 2 ? scenery.forestComposition
      : fromIndex === 4 ? scenery.snowComposition : null;
  if (selectedComposition) {
    const firstLayerSlot = Object.values(selectedComposition.layers)[0].slots[0];
    assert.ok(firstLayerSlot.z < CONFIG.ROAD.FOG_FAR,
      'legacy Bump & Jump composition seeds visible objects near the player for environment ' + fromIndex);
  }
  const propStations = scenery.props.map(prop => prop.z);
  assert.ok(Math.max(...propStations) - Math.min(...propStations) > scenery.baseRingLength * 0.9,
    'Bump & Jump roadside props must repopulate the full forward scenery span after a route-mode exit');
  scenery.setRouteSession(makeJourneySession(fromIndex, toIndex));
  const incomingCamera = new THREE.PerspectiveCamera();
  incomingCamera.position.set(-11, 8, 920 + fromIndex);
  scenery.setGeographicTransition(fromIndex, toIndex, 0.5, 350, { camera: incomingCamera });
  assert.equal(scenery.horizonProfiles[fromIndex].visible, true,
    'outgoing horizon remains during the geographic blend for ' + fromIndex + ' -> ' + toIndex);
  assert.equal(scenery.horizonProfiles[toIndex].visible, true,
    'destination horizon joins the outgoing profile during the geographic blend for ' + fromIndex + ' -> ' + toIndex);
  const expectedOutgoingWeight =
    scenery.routeSession.getGeographicRegionAt(350).environmentAffinity[ENVIRONMENT_IDS[fromIndex]];
  assert.ok(Math.abs(scenery.horizonProfiles[fromIndex].userData.horizonMaterials[0].opacity -
    expectedOutgoingWeight) < 1e-6,
    'outgoing horizon opacity follows the sampled regional affinity');
  if (toIndex === 4) {
    assert.ok(scenery.snowComposition.weather.previousCameraPosition.distanceTo(incomingCamera.position) < 1e-6,
      'incoming Snow weather initializes against the live camera');
  }
  if (fromIndex === 4) {
    assert.ok(scenery.snowComposition.weather.previousCameraPosition.distanceTo(incomingCamera.position) < 1e-6,
      'outgoing Snow weather reanchors to the live camera before resuming after inactivity');
  }
  scenery.setGeographicTransition(fromIndex, toIndex, 1, 401, { camera: incomingCamera });
  assert.equal(scenery.transitionState, null, 'each directed geographic journey clears at completion');
  assert.equal(scenery.horizonProfiles[fromIndex].visible, false);
  assert.equal(scenery.horizonProfiles[toIndex].visible, true);
}

scenery.setRouteSession(null);
scenery.reset(0, 4);
const transitionCamera = new THREE.PerspectiveCamera();
transitionCamera.position.set(17, 9, 1260);
transitionCamera.quaternion.setFromAxisAngle(new THREE.Vector3(0, 1, 0), 0.18);
const snowFlakeBaseOpacity = scenery.snowComposition.weather.flakeMaterial.uniforms.uTransitionOpacity.value;
for (const localRoadY of [-2, 0, 2]) {
  const localWaterY = scenery.getCoastWaterElevation(localRoadY, 1628);
  assert.ok(localWaterY <= localRoadY - 0.25,
    'Coast water remains at least 25 cm below each local road-edge elevation');
}
scenery.setRouteSession(makeJourneySession(4, 0));
scenery.setGeographicTransition(4, 0, 0.5, 350, { camera: transitionCamera });
assert.equal(scenery.snowComposition.weather.flakeMaterial.uniforms.uTransitionOpacity.value, snowFlakeBaseOpacity,
  'airborne snow shader is not opacity-faded during a geographic journey');
assert.ok(Number.isFinite(scenery.snowComposition.weather.groundMaterial.opacity) &&
  scenery.snowComposition.weather.groundMaterial.opacity >= 0 &&
  scenery.snowComposition.weather.groundMaterial.opacity <= 1,
  'ground drift opacity remains finite and bounded during the geographic journey');
scenery.setGeographicTransition(4, 0, 1, 401, { camera: transitionCamera });
assert.equal(scenery.snowComposition.weather.flakeMaterial.uniforms.uTransitionOpacity.value, snowFlakeBaseOpacity,
  'airborne snow shader retains its authored opacity');
assert.ok(Number.isFinite(scenery.snowComposition.weather.groundMaterial.opacity) &&
  scenery.snowComposition.weather.groundMaterial.opacity >= 0 &&
  scenery.snowComposition.weather.groundMaterial.opacity <= 1,
  'ground drift opacity remains finite and bounded after the geographic journey');

scenery.setRouteSession(makeJourneySession(0, 3));
scenery.reset(0, 0);
const citySession = makeJourneySession(0, 3);
citySession.getGeographicRegionAt = station => {
  const cityWeight = Math.max(0, Math.min(1, (station - 2500) / 1000));
  return { environmentAffinity: { coast: 1 - cityWeight, city: cityWeight }, windExposure: 0.5 };
};
scenery.setRouteSession(citySession);
scenery.reset(0, 0);
const city = scenery.environments[3].cityBlocks;
assert.equal(city.props[0].instances, null,
  'future City buildings stay hidden while their own stations are still in Coast');
assert.ok(city.props.some(block => block.z >= 3000 && block.instances?.length === 2),
  'future City buildings are already generated at their correct route stations');
assert.ok(scenery.environments[3].cityBlocks.familyMeshes.every(family => family.mesh.visible),
  'the City building pool remains resident so distant City blocks can render before arrival');
scenery.dispose();
console.log('Environment scenery transition checks passed.');
