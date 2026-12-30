import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import * as THREE from '../vendor/three.module.js';
import { CONFIG } from '../src/config.js';
import { EnvironmentScenery, ENVIRONMENT_DEFINITIONS } from '../src/EnvironmentScenery.js';

const scene = new THREE.Scene();
const horizon = new THREE.Group();
scene.add(horizon);
let roadOffset = 0;
const getRoadPoint = (z, lateral = 0) => {
  const heading = Math.atan2(0.012 * Math.cos(z * 0.001), 1);
  const bank = 0.08;
  const cosBank = Math.cos(bank), sinBank = Math.sin(bank);
  const cosHeading = Math.cos(heading), sinHeading = Math.sin(heading);
  const lateralX = cosHeading * cosBank;
  const lateralY = sinBank;
  const lateralZ = -sinHeading * cosBank;
  return {
    x: roadOffset + Math.sin(z * 0.001) * 12 + lateralX * lateral,
    y: Math.sin(z * 0.002) * 2 + lateralY * lateral,
    z: z + lateralZ * lateral,
    heading,
    lateralX, lateralY, lateralZ,
    tangentX: sinHeading, tangentY: 0, tangentZ: cosHeading,
    upX: -cosHeading * sinBank, upY: cosBank, upZ: sinHeading * sinBank
  };
};
const scenery = new EnvironmentScenery(scene, getRoadPoint, horizon);

assert.equal(ENVIRONMENT_DEFINITIONS.length, 5, 'all five named environments have dedicated definitions');
assert.deepEqual(ENVIRONMENT_DEFINITIONS.map(environment => environment.id),
  CONFIG.ENVIRONMENTS.map(environment => environment.prop),
  'scenery registry order and IDs match the active game environment configuration');
assert.equal(scenery.environments.length, 5);
assert.equal(scenery.horizonProfiles.length, 5);
assert.equal(scenery.props.length, 192, 'scenery uses a fixed-size recycled prop pool');
assert.equal(scenery.ringLength, 192 * 19, 'the scenery recycle ring preserves uniform prop spacing');
assert.ok(scenery.ringLength > CONFIG.ROAD.SEGMENT_COUNT * CONFIG.ROAD.SEGMENT_LENGTH,
  'the scenery recycle ring exceeds the active road geometry window');

const expectedArchetypes = [
  ['palm', 'dune', 'coastal-rock'],
  ['cactus', 'mesa', 'dry-shrub'],
  ['pine', 'forest-rock', 'stump'],
  ['city-streetlight'],
  ['snow-pine', 'snowbank', 'ice-rock']
];

for (let environmentIndex = 0; environmentIndex < 5; environmentIndex++) {
  const environment = scenery.environments[environmentIndex];
  assert.deepEqual(environment.archetypes.map(item => item.id), expectedArchetypes[environmentIndex]);
  assert.equal(environment.archetypes.length, environmentIndex === 3 ? 1 : 3);
  for (const item of environment.archetypes) {
    assert.equal(item.mesh.count, 192, 'each archetype uses a fixed-size instanced pool');
    assert.ok(item.geometry.attributes.position.count > 0, item.id + ' has renderable geometry');
    assert.ok(item.geometry.boundingBox.min.y >= -0.15, item.id + ' does not sink materially below the ground plane');
    const halfWidth = Math.max(Math.abs(item.geometry.boundingBox.min.x), Math.abs(item.geometry.boundingBox.max.x));
    assert.ok(item.offset[0] >= CONFIG.ROAD.BARRIER_CENTER + halfWidth * item.scale[1] + 0.5,
      item.id + ' remains clear of the road barrier at maximum scale');
  }
  scenery.setEnvironment(environmentIndex, environmentIndex * 1000);
  assert.equal(scenery.activeIndex, environmentIndex);
  assert.equal(environment.group.visible, true);
  assert.equal(scenery.horizonProfiles[environmentIndex].visible, true);
  assert.equal(scenery.environments.filter(entry => entry.group.visible).length, 1,
    'only one environment prop group is visible at a time');
  assert.equal(scenery.horizonProfiles.filter(group => group.visible).length, 1,
    'only one environment horizon profile is visible at a time');
  assert.ok(scenery.props.every(prop => prop.archetypeIndex >= 0 && prop.archetypeIndex < 3));
}

scenery.setEnvironment(0, 0);
const coastHorizon = scenery.horizonProfiles[0];
for (const index of [1, 2, 3, 4]) {
  const firstLayer = scenery.horizonProfiles[index].children[0];
  const matrix = new THREE.Matrix4();
  firstLayer.getMatrixAt(0, matrix);
  const scaleY = Math.hypot(matrix.elements[4], matrix.elements[5], matrix.elements[6]);
  assert.ok(matrix.elements[13] - scaleY / 2 <= -60,
    'non-Coast horizon silhouettes extend below the visible horizon to hide exposed asset bottoms');
}
assert.equal(coastHorizon.children[0].count, 6,
  'coast distance scene contains six sparse cloud clusters');
const cloudGeometry = coastHorizon.children[0].geometry;
assert.ok(cloudGeometry.boundingBox.max.y > cloudGeometry.boundingBox.min.y,
  'coast clouds use a level, rounded cluster silhouette rather than inverted pointed forms');
const firstCloud = new THREE.Matrix4();
coastHorizon.children[0].getMatrixAt(0, firstCloud);
assert.ok(firstCloud.elements[13] > 100, 'coast clouds sit high in the sky');
assert.equal(scenery.coastline.group.visible, true, 'the coast displays a dedicated shoreline and ocean');
assert.ok(scenery.coastline.beach.isMesh && scenery.coastline.ocean.isMesh,
  'shoreline and ocean use distinct surface meshes');
assert.ok(scenery.coastline.waterMaterial.isMeshStandardMaterial,
  'ocean uses the standard material path for reliable rendering');
assert.ok(scenery.coastline.cliff.isMesh, 'coastal high ground has a dedicated cliff-face mesh');
const oceanPositions = scenery.coastline.ocean.geometry.attributes.position;
const assertOceanBelowRoad = (positions, distance) => {
  const segmentIndex = Math.floor(distance / 60);
  for (let segment = 0; segment < 80; segment++) {
    for (let row = 0; row <= 12; row++) {
      const worldZ = Math.max(0, (segmentIndex + segment - 10) * 60 + row * 5);
      const roadY = scenery.getRoadPoint(worldZ).y;
      for (let column = 0; column <= 12; column++) {
        const vertex = segment * 169 + row * 13 + column;
        assert.ok(positions.getY(vertex) <= roadY - 0.2,
          'ocean water remains below the local road elevation across hills: ' +
            JSON.stringify({ segment, row, column, worldZ, waterY: positions.getY(vertex), roadY }));
      }
    }
  }
};
assertOceanBelowRoad(oceanPositions, 0);
assert.ok(scenery.getCoastWaterElevation(1.5, 100) <= 1.3,
  'Coast water remains below the raised lateral road edge');
assert.ok(scenery.getCoastWaterElevation(-1.5, 100) <= -1.7,
  'Coast water remains below the lowered lateral road edge');
const sampledRoadHeights = [];
for (let z = -500; z <= 3000; z += 100) sampledRoadHeights.push(scenery.getRoadPoint(z).y);
assert.ok(Math.min(...sampledRoadHeights) < -1.5 && Math.max(...sampledRoadHeights) > 1.5,
  'the test road contains both rising and falling hills beneath the coast scene');
scenery.update(60, 0);
const rebuiltOceanPositions = scenery.coastline.ocean.geometry.attributes.position;
assertOceanBelowRoad(rebuiltOceanPositions, 60);
const beachPositions = scenery.coastline.beach.geometry.attributes.position;
assert.ok(beachPositions.count > 4000,
  'beach geometry has enough subdivisions to form a continuous shore');
assert.ok(scenery.coastline.cliff.geometry.index.count > 0,
  'the coastline generates cliff faces where land rises above the cliff threshold');
const coastPropsOnShoreSide = scenery.props.filter(prop => prop.side === -1);
const coastPropsOnInlandSide = scenery.props.filter(prop => prop.side === 1);
assert.equal(coastPropsOnShoreSide.length, 96,
  'coast props are balanced between shoreline and inland sides');
assert.equal(coastPropsOnInlandSide.length, 96,
  'the inland side receives the same number of props as the shoreline side');
for (const prop of scenery.props) {
  const archetype = scenery.environments[0].archetypes[prop.archetypeIndex];
  const matrix = new THREE.Matrix4();
  archetype.mesh.getMatrixAt(prop.slot, matrix);
  const point = scenery.getRoadPoint(prop.z);
  const dx = matrix.elements[12] - point.x;
  const dz = matrix.elements[14] - point.z;
  const horizontalLateralLength = Math.hypot(point.lateralX, point.lateralZ);
  const horizontalTangentLength = Math.hypot(point.tangentX, point.tangentZ);
  const signedOffset = dx * point.lateralX / horizontalLateralLength +
    dz * point.lateralZ / horizontalLateralLength;
  const alongRoadOffset = dx * point.tangentX / horizontalTangentLength +
    dz * point.tangentZ / horizontalTangentLength;
  assert.ok(Math.abs(signedOffset) > 0, 'coast prop is offset from the road');
  assert.ok(Math.abs(signedOffset * prop.side - prop.offset * horizontalLateralLength) < 1e-3,
    'coast prop follows the horizontal projection of the banked road lateral axis');
  assert.ok(Math.abs(alongRoadOffset) < 1e-3,
    'coast prop does not drift along the road tangent on curves');
  if (prop.side < 0) {
    const footprint = Math.max(
      Math.abs(archetype.geometry.boundingBox.min.x),
      Math.abs(archetype.geometry.boundingBox.max.x),
      Math.abs(archetype.geometry.boundingBox.min.z),
      Math.abs(archetype.geometry.boundingBox.max.z)
    ) * prop.size;
    const beachMinimum = CONFIG.ROAD.BARRIER_CENTER + CONFIG.ROAD.BARRIER_THICKNESS / 2 + 0.12;
    assert.ok(Math.abs(signedOffset) - footprint > beachMinimum,
      'shoreline prop footprint stays beyond the land-side beach boundary');
    assert.ok(Math.abs(signedOffset) + footprint < beachMinimum + 48,
      'shoreline prop footprint stays fully inside the beach and clear of the ocean');
    const beachT = (prop.offset - CONFIG.ROAD.BARRIER_CENTER - CONFIG.ROAD.BARRIER_THICKNESS / 2 - 0.12) / 48;
    const offsetPoint = scenery.getRoadPoint(prop.z, prop.side * prop.offset);
    const expectedBeachY = offsetPoint.y > 1.5 ? 0.015 : offsetPoint.y + (0 - offsetPoint.y) * beachT + 0.015;
    assert.ok(Math.abs(matrix.elements[13] - expectedBeachY) < 1e-3,
      'shoreline props rest on the sloped beach surface rather than the road elevation');
  }
}
// Route-mode Coast water follows the curved shoreline in plan view while
// remaining on one fixed world-space sea elevation.
const routeCoast = {
  config: {
    environmentSchedule: [{ environmentId: 'coast', startStation: 0, endStation: 3000 }],
    transitionDistance: 200, activeAheadMeters: 4650, sampleStepMeters: 4,
    cycleLength: 10000, repeatEnvironmentSchedule: true,
    crossSectionProfile: { roadWidth: CONFIG.ROAD.HALF_WIDTH * 2, surfaceThickness: CONFIG.ROAD.SURFACE_HALF_THICKNESS * 2 }
  },
  region: { compositionAffinity: { coast: 0, desert: 1, forest: 0, city: 0, snow: 0 } },
  getGeographicRegionAt() { return this.region; },
  samplePosition(station) {
    const s = Math.max(0, station);
    return { x: 0.00022 * s * s, y: 8 + 0.0008 * s, z: s };
  },
  terrainFieldSampler: { roadEdge: CONFIG.ROAD.BARRIER_CENTER + CONFIG.ROAD.BARRIER_THICKNESS / 2 + 0.25 },
  environmentBlend: { fromEnvironmentIndex: 1, toEnvironmentIndex: 1, blend: 0 },
  getEnvironmentBlendAt() { return this.environmentBlend; },
  engine: { sampleY(station) { return 8 + 0.0008 * station; } },
  sampleGrade() { return 0.0008; }
};
const originalRoadPointResolver = scenery.getRoadPoint;
scenery.getRoadPoint = station => routeCoast.samplePosition(station);
scenery.routeSession = routeCoast;
scenery.coastline.worldAnchor = scenery.createCoastWorldAnchor(routeCoast);
scenery.updateCoastline(60, true);
const routeOceanGeometry = scenery.coastline.ocean.geometry;
const routeOceanPositions = routeOceanGeometry.getAttribute('position');
assert.equal(routeOceanGeometry.userData.routeFollowingShoreline, true);
assert.equal(routeOceanGeometry.userData.fixedWaterElevation, scenery.coastline.worldAnchor.waterY);
assert.ok(scenery.coastline.worldAnchor.waterY < routeCoast.engine.sampleY(0) - CONFIG.ROAD.HALF_WIDTH * 0.5,
  'route ocean uses a fixed level below the lowest Coast road corridor instead of cutting through the road');
assert.equal(routeCoast.coastWaterLevel, scenery.coastline.worldAnchor.waterY,
  'route-relative beach terrain and the fixed ocean share the same route-specific water level');
const routeOceanVertex = 10 * 169 + 6 * 13;
const routeOceanStation = scenery.coastline.worldAnchor.station + 30;
const routeOceanCenter = routeCoast.samplePosition(routeOceanStation);
const routeOceanBefore = routeCoast.samplePosition(routeOceanStation - 3);
const routeOceanAfter = routeCoast.samplePosition(routeOceanStation + 3);
const routeTangentLength = Math.hypot(
  routeOceanAfter.x - routeOceanBefore.x, routeOceanAfter.z - routeOceanBefore.z
);
const routeLateralX = (routeOceanAfter.z - routeOceanBefore.z) / routeTangentLength;
const routeLateralZ = -(routeOceanAfter.x - routeOceanBefore.x) / routeTangentLength;
const routeShoreOffset = routeCoast.terrainFieldSampler.roadEdge + 48 - 1.25;
assert.ok(Math.abs(routeOceanPositions.getX(routeOceanVertex) -
  (routeOceanCenter.x - routeLateralX * routeShoreOffset)) < 1);
assert.ok(Math.abs(routeOceanPositions.getZ(routeOceanVertex) -
  (routeOceanCenter.z - routeLateralZ * routeShoreOffset)) < 1);
assert.ok([...Array(routeOceanPositions.count)].every((_, index) =>
  Math.abs(routeOceanPositions.getY(index) - scenery.coastline.worldAnchor.waterY) < 1e-5));
scenery.applyGeographicRegionVisibility(1200);
assert.equal(scenery.coastline.group.visible, false,
  'a future Coast entry in a repeating route schedule does not keep Coast geometry visible in Desert');
assert.equal(scenery.coastline.ocean.visible, false,
  'Coast ocean is hidden when the current geographic region is Desert');
assert.equal(scenery.horizonProfiles[1].visible, true,
  'the active Desert horizon profile is visible');
assert.equal(scenery.horizonProfiles[1].userData.horizonMaterials[0].opacity, 1,
  'the active horizon profile receives full geographic blend weight');
scenery.routeSession.region = { compositionAffinity: { coast: 0.65, desert: 0.35 } };
scenery.routeSession.environmentBlend = { fromEnvironmentIndex: 0, toEnvironmentIndex: 1, blend: 0.35 };
scenery.applyGeographicRegionVisibility(1400);
assert.equal(scenery.coastline.ocean.visible, true,
  'Coast ocean remains visible while the scheduled Coast-to-Desert transition is active');
assert.ok(Math.abs(scenery.coastline.waterMaterial.opacity - 0.65) < 1e-6,
  'Coast ocean opacity follows the scheduled Coast-to-Desert blend rather than broad regional affinity');
assert.equal(scenery.horizonProfiles[0].userData.horizonMaterials[0].opacity, 0.65,
  'outgoing and incoming horizon silhouettes blend with geographic region weights');
scenery.routeSession.environmentBlend = { fromEnvironmentIndex: 0, toEnvironmentIndex: 1, blend: 1 };
scenery.applyGeographicRegionVisibility(1600);
assert.equal(scenery.coastline.group.visible, false,
  'Coast ocean and shoreline root are hidden when the scheduled transition reaches Desert');
assert.equal(scenery.coastline.ocean.visible, false,
  'Coast water cannot carry through after the Coast-to-Desert transition ends');
scenery.routeSession = null;
scenery.getRoadPoint = originalRoadPointResolver;
scenery.coastline.worldAnchor = null;
scenery.updateCoastline(0, true);

const oceanTimeBefore = scenery.coastline.waterMaterial.userData.time;
scenery.update(1, 0);
assert.ok(scenery.coastline.waterMaterial.userData.time > oceanTimeBefore,
  'ocean waves animate while the coast environment is active');

const forestHorizon = scenery.horizonProfiles[2];
assert.ok(forestHorizon.userData.horizonMaterials.length > 0 &&
  forestHorizon.userData.horizonMaterials.every(material =>
    material.transparent && material.depthWrite === false),
  'environment horizon profiles support depth-safe opacity blending');
for (const layer of forestHorizon.children) {
  const matrix = new THREE.Matrix4();
  layer.getMatrixAt(0, matrix);
  const scaleY = Math.hypot(matrix.elements[4], matrix.elements[5], matrix.elements[6]);
  assert.ok(Math.abs(matrix.elements[13] - scaleY / 2 + 65) < 1e-4,
    'forest mountain and distant tree silhouettes bury their flat bases below the visible horizon');
}

scenery.setEnvironment(2, 2000);
const forest = scenery.environments[2];
assert.equal(scenery.forestComposition.group.visible, true,
  'the dedicated layered forest composition activates with the Forest environment');
assert.ok(forest.archetypes.every(entry => entry.mesh.visible === false),
  'legacy isolated Forest props are hidden so they cannot dilute the new ecological composition');
for (const prop of scenery.props) {
  const archetype = forest.archetypes[prop.archetypeIndex];
  const matrix = new THREE.Matrix4();
  archetype.mesh.getMatrixAt(prop.slot, matrix);
  const scaleY = Math.hypot(matrix.elements[4], matrix.elements[5], matrix.elements[6]);
  const worldBottom = matrix.elements[13] + archetype.geometry.boundingBox.min.y * scaleY;
  const expectedGround = scenery.getRoadPoint(prop.z, prop.side * prop.offset).y;
  assert.ok(Math.abs(worldBottom - expectedGround) < 1e-3,
    'forest roadside props contact the actual ground mesh instead of floating');
}

scenery.setEnvironment(3, 0);
assert.equal(scenery.forestComposition.group.visible, false,
  'layered forest geometry is hidden immediately when leaving the Forest environment');
const city = scenery.environments[3];
for (const family of city.cityBlocks.familyMeshes) family.mesh.visible = false;
city.cityBlocks.sidewalks.visible = false;
scenery.setEnvironment(3, 0);
assert.ok(city.cityBlocks.familyMeshes.every(family => family.mesh.visible) &&
  city.cityBlocks.sidewalks.visible,
  'Bump & Jump City restores buildings and sidewalks after a procedural route hid them');
assert.equal(city.cityBlocks.familyMeshes.reduce((total, family) => total + family.mesh.count, 0), 384,
  'compact family meshes render exactly one active instance per building without hidden duplicates');
assert.ok(city.cityBlocks.familyMeshes.every(family => family.mesh.count > 0),
  'each architectural family has active instances in the city');
assert.equal(city.cityBlocks.sidewalks.count, 384, 'both city streets have continuous instanced sidewalk strips');
assert.equal(city.group.visible, true, 'city building layer is visible with the city environment');
const cityHorizon = scenery.horizonProfiles[3].children[0];
const cityBuildingMatrix = new THREE.Matrix4();
cityHorizon.getMatrixAt(0, cityBuildingMatrix);
const cityBuildingHeight = Math.hypot(
  cityBuildingMatrix.elements[4], cityBuildingMatrix.elements[5], cityBuildingMatrix.elements[6]
);
assert.ok(Math.abs(cityBuildingMatrix.elements[13] - cityBuildingHeight / 2 + 65) < 1e-4,
  'distant city buildings bury their flat bases below the visible skyline line');
const firstCityBlock = city.cityBlocks.props[0];
const firstCityBlockZ = firstCityBlock.z;
const citySpacing = scenery.ringLength / city.cityBlocks.props.length;
const cityRoadPoint = scenery.getRoadPoint(firstCityBlockZ);
const cityLateral = [cityRoadPoint.lateralX, cityRoadPoint.lateralY, cityRoadPoint.lateralZ];
for (let sideIndex = 0; sideIndex < 2; sideIndex++) {
  const familyIndex = firstCityBlock.familyIndices[sideIndex];
  const family = city.cityBlocks.familyMeshes[familyIndex];
  const matrix = new THREE.Matrix4();
  family.mesh.getMatrixAt(firstCityBlock.instances[sideIndex].instanceIndex, matrix);
  const scaleX = Math.hypot(matrix.elements[0], matrix.elements[1], matrix.elements[2]);
  const dx = matrix.elements[12] - cityRoadPoint.x;
  const dy = matrix.elements[13] - cityRoadPoint.y;
  const dz = matrix.elements[14] - cityRoadPoint.z;
  const signedOffset = dx * cityLateral[0] + dy * cityLateral[1] + dz * cityLateral[2];
  assert.ok(Math.sign(signedOffset) === (sideIndex === 0 ? -1 : 1),
    'each frontage slot places one building on each side of the road');
  const lateralExtent = Math.max(
    Math.abs(family.geometry.boundingBox.min.x),
    Math.abs(family.geometry.boundingBox.max.x)
  ) * scaleX;
  const horizontalLateralLength = Math.hypot(cityRoadPoint.lateralX, cityRoadPoint.lateralZ);
  const horizontalSignedOffset = dx * cityRoadPoint.lateralX / horizontalLateralLength +
    dz * cityRoadPoint.lateralZ / horizontalLateralLength;
  const frontageBase = CONFIG.ROAD.BARRIER_CENTER + CONFIG.ROAD.BARRIER_THICKNESS / 2 + 3.2;
  assert.ok(Math.abs(horizontalSignedOffset) - lateralExtent >=
    frontageBase * horizontalLateralLength + 0.74,
    'the complete upright building footprint clears the banked sidewalk with its designed service gap');
  const scaleY = Math.hypot(matrix.elements[4], matrix.elements[5], matrix.elements[6]);
  const buildingOffset = frontageBase + (lateralExtent + 0.75) / horizontalLateralLength;
  const buildingPoint = scenery.getRoadPoint(firstCityBlockZ, (sideIndex === 0 ? -1 : 1) * buildingOffset);
  const cityGroundY = buildingPoint.y - CONFIG.ROAD.SURFACE_HALF_THICKNESS;
  const worldBottom = matrix.elements[13] + family.geometry.boundingBox.min.y * scaleY;
  assert.ok(Math.abs(family.geometry.boundingBox.min.y) < 1e-6,
    'every architectural family has an exact zero-height ground-contact plane');
  assert.ok(Math.abs(worldBottom - cityGroundY) < 1e-3,
    'building base contacts the actual terrain surface beneath its frontage');
  assert.ok(Math.abs(matrix.elements[13] - cityGroundY) < 1e-3,
    'building transform is anchored to terrain height, not road-center height');
}
// Audit every live building instance against the actual ground-plane height
// at its own longitudinal position, not only the first frontage pair.
for (const block of city.cityBlocks.props) {
  for (let sideIndex = 0; sideIndex < 2; sideIndex++) {
    const family = city.cityBlocks.familyMeshes[block.familyIndices[sideIndex]];
    const matrix = new THREE.Matrix4();
    family.mesh.getMatrixAt(block.instances[sideIndex].instanceIndex, matrix);
    const scaleX = Math.hypot(matrix.elements[0], matrix.elements[1], matrix.elements[2]);
    const lateralExtent = Math.max(
      Math.abs(family.geometry.boundingBox.min.x),
      Math.abs(family.geometry.boundingBox.max.x)
    ) * scaleX;
    const centerPoint = scenery.getRoadPoint(block.z);
    const horizontalLateralLength = Math.hypot(centerPoint.lateralX, centerPoint.lateralZ);
    const frontageBase = CONFIG.ROAD.BARRIER_CENTER + CONFIG.ROAD.BARRIER_THICKNESS / 2 + 3.2;
    const buildingOffset = frontageBase + (lateralExtent + 0.75) / horizontalLateralLength;
    const buildingPoint = scenery.getRoadPoint(block.z, (sideIndex === 0 ? -1 : 1) * buildingOffset);
    const groundAtBlock = buildingPoint.y - CONFIG.ROAD.SURFACE_HALF_THICKNESS;
    const scaleY = Math.hypot(matrix.elements[4], matrix.elements[5], matrix.elements[6]);
    const worldBottom = matrix.elements[13] + family.geometry.boundingBox.min.y * scaleY;
    const groundError = worldBottom - groundAtBlock;
    assert.ok(Math.abs(groundError) < 1e-3,
      `every recycled building instance contacts the ground plane at its own road distance (error=${groundError}, block=${block.z}, side=${sideIndex}, offset=${buildingOffset})`);
    assert.ok(Math.abs(family.geometry.boundingBox.max.y - 1) < 1e-5,
      'building instance height scale represents its complete normalized silhouette height');
  }
}

for (let sideIndex = 0; sideIndex < 2; sideIndex++) {
  const sidewalkMatrix = new THREE.Matrix4();
  city.cityBlocks.sidewalks.getMatrixAt(sideIndex, sidewalkMatrix);
  const sidewalkWidth = Math.hypot(
    sidewalkMatrix.elements[0], sidewalkMatrix.elements[1], sidewalkMatrix.elements[2]
  );
  const sidewalkOffset = Math.abs(
    (sidewalkMatrix.elements[12] - cityRoadPoint.x) * cityLateral[0] +
    (sidewalkMatrix.elements[13] - cityRoadPoint.y) * cityLateral[1] +
    (sidewalkMatrix.elements[14] - cityRoadPoint.z) * cityLateral[2]
  );
  const side = sideIndex === 0 ? -1 : 1;
  const expectedSidewalkOffset = CONFIG.ROAD.BARRIER_CENTER + CONFIG.ROAD.BARRIER_THICKNESS / 2 + 1.6;
  const sidewalkPoint = scenery.getRoadPoint(firstCityBlockZ, side * expectedSidewalkOffset);
  const sidewalkUp = new THREE.Vector3(
    sidewalkMatrix.elements[4], sidewalkMatrix.elements[5], sidewalkMatrix.elements[6]
  ).normalize();
  assert.ok(Math.abs(sidewalkWidth - 3.2) < 1e-3 &&
    Math.abs(sidewalkOffset - expectedSidewalkOffset) < 1e-3,
    'sidewalk strips fill the planned road-to-building frontage setback');
  assert.ok(sidewalkUp.dot(new THREE.Vector3(
    sidewalkPoint.upX, sidewalkPoint.upY, sidewalkPoint.upZ
  )) > .9999,
    'city sidewalks inherit the full banked road-surface orientation');
  assert.ok(Math.abs(sidewalkMatrix.elements[12] - (sidewalkPoint.x + sidewalkPoint.upX * .09)) < 1e-3 &&
    Math.abs(sidewalkMatrix.elements[13] - (sidewalkPoint.y + sidewalkPoint.upY * .09)) < 1e-3 &&
    Math.abs(sidewalkMatrix.elements[14] - (sidewalkPoint.z + sidewalkPoint.upZ * .09)) < 1e-3,
    'city sidewalks are lifted along the local road-up axis');
}
const nextBlock = city.cityBlocks.props[1];
const nextFamily = city.cityBlocks.familyMeshes[nextBlock.familyIndices[0]];
const nextFrontage = new THREE.Matrix4();
nextFamily.mesh.getMatrixAt(nextBlock.instances[0].instanceIndex, nextFrontage);
const frontageLength = Math.hypot(nextFrontage.elements[8], nextFrontage.elements[9], nextFrontage.elements[10]);
assert.ok(frontageLength > 20 && citySpacing - frontageLength < 1.4,
  'successive buildings form a near-continuous frontage with narrow service gaps');
const allFamilies = new Set(city.cityBlocks.props.flatMap(block => block.familyIndices));
assert.equal(allFamilies.size, 5,
  'district-weighted generation distributes all five architectural families across the city');
assert.equal(city.cityBlocks.familyMeshes.length, 5,
  'city has five separately modeled architectural families');
const familyVertexCounts = city.cityBlocks.familyMeshes.map(family => family.geometry.attributes.position.count);
assert.ok(new Set(familyVertexCounts).size >= 5 && familyVertexCounts.every(count => count > 300),
  'each building type has its own detailed, non-reused facade and silhouette geometry');
assert.deepEqual(city.cityBlocks.familyMeshes.map(family => family.type.id),
  ['storefront', 'glass-tower', 'apartment', 'industrial', 'art-deco'],
  'the city registry exposes five purpose-built architectural types');
assert.ok(city.cityBlocks.familyMeshes.every(family =>
  family.geometry.userData.cityBuildingType === family.type.id &&
  family.geometry.userData.baseAtZero),
  'each family geometry declares its identity and exact terrain-contact base');
const familyMaterials = city.cityBlocks.familyMeshes.map(family => family.material);
assert.equal(new Set(familyMaterials).size, 5,
  'each architectural family owns a separately tuned physical material');
assert.ok(familyMaterials[1].metalness > 0.25 && familyMaterials[1].roughness < 0.4,
  'glass towers use a noticeably smoother, more metallic curtain-wall material');
assert.ok(familyMaterials[2].roughness > 0.85 && familyMaterials[2].metalness < 0.05,
  'residential buildings use a matte painted/stucco material');
assert.ok(familyMaterials[3].metalness > 0.1 && familyMaterials[3].roughness < 0.85,
  'industrial buildings use a distinct coated-metal material');
const familyHeightRanges = city.cityBlocks.props.flatMap((block, slot) =>
  block.familyIndices.map((familyIndex, sideIndex) => {
    const matrix = new THREE.Matrix4();
    city.cityBlocks.familyMeshes[familyIndex].mesh.getMatrixAt(block.instances[sideIndex].instanceIndex, matrix);
    return Math.hypot(matrix.elements[4], matrix.elements[5], matrix.elements[6]);
  })
);
assert.ok(Math.max(...familyHeightRanges) >= 44 && Math.min(...familyHeightRanges) <= 30,
  'district and building-type profiles produce both low neighborhood blocks and tall downtown towers');
const facadeFamily = city.cityBlocks.familyMeshes[firstCityBlock.familyIndices[0]].mesh;
const facadeTint = facadeFamily.instanceColor;
assert.ok(facadeTint && facadeTint.getX(0) > 0.4 &&
  facadeTint.getY(0) > 0.35 && facadeTint.getZ(0) > 0.35,
  'district tints preserve readable facade brightness under the dusk material');

const cityStreetlights = city.archetypes[0];
for (const prop of scenery.props) {
  const matrix = new THREE.Matrix4();
  cityStreetlights.mesh.getMatrixAt(prop.slot, matrix);
  const expectedPoint = scenery.getRoadPoint(prop.z, prop.side * prop.offset);
  const expectedX = expectedPoint.x;
  const expectedY = expectedPoint.y;
  const expectedZ = expectedPoint.z;
  assert.ok(Math.abs(matrix.elements[12] - expectedX) < 1e-3 &&
    Math.abs(matrix.elements[13] - expectedY) < 1e-3 &&
    Math.abs(matrix.elements[14] - expectedZ) < 1e-3,
    'city streetlights follow the curved road normal rather than world X');
  assert.ok(prop.offset >= CONFIG.ROAD.BARRIER_CENTER + CONFIG.ROAD.BARRIER_THICKNESS / 2 &&
    prop.offset <= CONFIG.ROAD.BARRIER_CENTER + CONFIG.ROAD.BARRIER_THICKNESS / 2 + 3.2,
    'city streetlight bases remain inside the sidewalk strip');
}
scenery.update(firstCityBlockZ + 101, 3);
assert.ok(city.cityBlocks.props[0].z > firstCityBlockZ,
  'city buildings recycle ahead of the player without accumulating objects');
assert.equal(city.cityBlocks.nextIndex, 1,
  'city recycling advances only the next expired instance instead of scanning the full pool');

// Restore the snow environment before checking road-path alignment below.
scenery.setEnvironment(4, 4000);
const alignmentProp = scenery.props[0];
const alignmentMesh = scenery.environments[4].archetypes[alignmentProp.archetypeIndex].mesh;
const alignmentBefore = new THREE.Matrix4();
alignmentMesh.getMatrixAt(alignmentProp.slot, alignmentBefore);
roadOffset += 25;
scenery.refreshRoadAlignment();
const alignmentAfter = new THREE.Matrix4();
alignmentMesh.getMatrixAt(alignmentProp.slot, alignmentAfter);
assert.ok(Math.abs(alignmentAfter.elements[12] - alignmentBefore.elements[12] - 25) < 1e-4,
  'scenery matrices refresh when the underlying road path changes');

const initialZ = scenery.props[0].z;
scenery.update(initialZ + 101, scenery.activeIndex);
assert.equal(scenery.props[0].z - scenery.props[191].z, 19,
  'recycled first prop remains evenly spaced after the final prop');
assert.equal(scenery.nextPropIndex, 1,
  'scenery recycling advances its cursor only after a prop expires');
assert.ok(scenery.props[0].z > initialZ + 101 + 50,
  'a recycled legacy prop re-enters ahead of the player after its previous slot expires');
scenery.update(initialZ + scenery.ringLength * 2 + 150, scenery.activeIndex);
assert.ok(scenery.props[0].z >= initialZ + scenery.ringLength * 2,
  'large distance advances recycle props until they are ahead of the player');
assert.equal(scenery.nextPropIndex, 0,
  'large distance jumps safely re-seed the ring and reset its cursor');

const trackSource = readFileSync(new URL('../src/track.js', import.meta.url), 'utf8');
assert.match(trackSource, /this\.moon\.position\.set\(0, 90, 1600\)/,
  'moon is placed behind the farthest environment horizon geometry');
assert.match(trackSource, /this\.horizon\.add\(this\.moon\)/,
  'moon remains part of the shared background scene');
assert.match(trackSource, /this\.horizon\.position\.set\(frame\.x, frame\.y \* HORIZON_ELEVATION_PARALLAX, frame\.z\)/,
  'distant horizon remains at full route-relative depth and cannot be passed by the player');
assert.match(trackSource, /routeHeading \* HORIZON_HEADING_PARALLAX/,
  'distant horizon lags route heading so coastlines and skylines shift across the view through turns');
assert.match(trackSource, /HORIZON_HEADING_PARALLAX = 0\.30/);
assert.match(trackSource, /HORIZON_ELEVATION_PARALLAX = 0\.08/);
assert.match(trackSource, /setFromAxisAngle/,
  'distant scenery remains level instead of inheriting road pitch and banking');

scenery.reset(0, 0);
assert.equal(scenery.activeIndex, 0);
assert.equal(scenery.props[0].z, 50,
  'legacy non-route scenery seeds close to the player instead of beyond the fog horizon');
scenery.dispose();

console.log('Environment scenery checks passed: five unique prop sets, five distinct horizon profiles, instancing, switching, recycling and disposal.');
