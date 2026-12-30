import assert from 'node:assert/strict';
import * as THREE from '../vendor/three.module.js';
import { CONFIG } from '../src/config.js';
import { ForestComposition } from '../src/ForestComposition.js';
import { createForestTerrainGeometry, FOREST_TERRAIN_EDGE, sampleForestTerrainOffset } from '../src/ForestTerrain.js';

let roadOffset = 0;
const getRoadPoint = (z, lateral = 0) => {
  const roadX = roadOffset + Math.sin(z * 0.001) * 12;
  const dx = .012 * Math.cos(z * .001);
  const dy = .004 * Math.cos(z * .002);
  const heading = Math.atan2(dx, 1);
  const tangentLength = Math.hypot(dx, dy, 1);
  const lateralLength = Math.hypot(1, dx);
  const tangentX = dx / tangentLength, tangentY = dy / tangentLength, tangentZ = 1 / tangentLength;
  const lateralX = 1 / lateralLength, lateralY = 0, lateralZ = -dx / lateralLength;
  return {
    x: roadX + lateralX * lateral,
    y: Math.sin(z * .002) * 2 + sampleForestTerrainOffset(lateral, z),
    z: z + lateralZ * lateral,
    heading,
    curvature: -.000012 * Math.sin(z * .001) / (1 + dx * dx),
    grade: Math.atan2(dy, Math.sqrt(1 + dx * dx)),
    tangentX, tangentY, tangentZ,
    lateralX, lateralY, lateralZ,
    upX: tangentY * lateralZ,
    upY: tangentZ * lateralX - tangentX * lateralZ,
    upZ: -tangentY * lateralX
  };
};
assert.equal(sampleForestTerrainOffset(0, 100), 0,
  'the terrain profile does not lift the road corridor');
assert.equal(sampleForestTerrainOffset(FOREST_TERRAIN_EDGE, 100), 0,
  'terrain begins beyond the road and barrier clearance');
assert.ok(sampleForestTerrainOffset(80, 500) > 0,
  'the mountain-side terrain rises above the road');
assert.ok(sampleForestTerrainOffset(-80, 500) < 0,
  'the valley-side terrain falls away from the road');
assert.ok(sampleForestTerrainOffset(126, 500) > 10,
  'the mountainside forms a meaningful rise behind the roadside canopy');
assert.ok(sampleForestTerrainOffset(-126, 500) < -10,
  'the valley side forms a meaningful drop behind the roadside canopy');

const terrainGeometry = createForestTerrainGeometry({
  startZ: 0,
  segmentLength: 120,
  centerX: 0,
  centerY: 0,
  roadXAt: z => Math.sin(z * 0.001) * 12,
  roadYAt: z => Math.sin(z * 0.002) * 2,
  surfaceHalfThickness: 0.15
});
assert.equal(terrainGeometry.userData.forestTerrain, true,
  'Forest terrain is generated as actual road-aligned geometry');
assert.ok(terrainGeometry.attributes.position.count > 400,
  'the terrain corridor has enough cross-section and longitudinal detail');
assert.ok(terrainGeometry.attributes.color,
  'the terrain uses vertex color variation for stylized low-poly presentation');
assert.ok(Array.from(terrainGeometry.attributes.position.array).every(Number.isFinite),
  'all terrain vertices remain finite');
terrainGeometry.dispose();

const scene = new THREE.Scene();
const forest = new ForestComposition(scene, getRoadPoint);

assert.equal(forest.group.visible, false, 'forest composition starts hidden until Forest is selected');
assert.deepEqual(Object.keys(forest.layers), ['trees', 'backgroundTrees', 'understory', 'floor'],
  'forest is composed from distinct canopy, mid-story and forest-floor layers');
assert.equal(forest.getCompositionProfile(0).fromId, 'old-growth',
  'the forest begins in a mature old-growth composition');
assert.equal(forest.getCompositionProfile(360).fromId, 'shaded-ravine',
  'the first transition enters a visibly denser, moisture-rich ravine');
assert.equal(forest.getCompositionProfile(720).fromId, 'open-woodland',
  'the second profile creates broad, sunlit canopy clearings');
assert.equal(forest.getCompositionProfile(1080).fromId, 'mountain-slope',
  'the mountain profile shifts toward conifers and exposed rock');
assert.equal(forest.getCompositionProfile(1440).fromId, 'regrowth',
  'the regrowth profile uses a younger, lower canopy and fuller understory');
const oldGrowthProfile = forest.getCompositionProfile(0);
const openWoodlandProfile = forest.getCompositionProfile(720);
const mountainProfile = forest.getCompositionProfile(1080);
const regrowthProfile = forest.getCompositionProfile(1440);
assert.ok(openWoodlandProfile.treeDensity < oldGrowthProfile.treeDensity * 0.6);
assert.ok(openWoodlandProfile.clearingStrength > 0.9);
assert.ok(mountainProfile.treeVariants[0] > 0.75);
assert.ok(regrowthProfile.treeScale < oldGrowthProfile.treeScale * 0.6);
const profileTransition = forest.getCompositionProfile(360 * 0.73);
assert.ok(profileTransition.blend > 0 && profileTransition.blend < 1,
  'forest composition transitions gradually rather than switching abruptly');
forest.reset(2400);
assert.equal(forest.getCompositionProfile(2400).fromId, 'old-growth');
assert.equal(forest.getCompositionProfile(2760).fromId, 'shaded-ravine');
forest.reset(0);
assert.equal(forest.layers.trees.meshes.length, 3,
  'canopy contains conifer, broadleaf and dead-snag silhouettes');
assert.equal(forest.layers.backgroundTrees.meshes.length, 3,
  'a separate background canopy band creates visible forest depth');
assert.ok(forest.layers.trees.stations >= 300,
  'the roadside canopy has enough longitudinal samples for continuous coverage');
assert.ok(forest.layers.backgroundTrees.offset[0] > forest.layers.trees.offset[1],
  'background trees remain behind the roadside canopy as a distinct depth layer');
assert.ok(forest.layers.trees.size[0] >= 25 &&
  forest.layers.trees.size[1] >= 39,
  'primary canopy is authored at full PC scene scale rather than miniature prop scale');
assert.ok(forest.layers.understory.stations >= 400 &&
  forest.layers.understory.size[0] >= 3,
  'mid-story coverage is materially denser and larger');
assert.equal(forest.layers.understory.meshes.length, 2,
  'understory contains fern and shrub silhouettes');
assert.equal(forest.layers.floor.meshes.length, 3,
  'forest floor contains rock, fallen-log and stump silhouettes');

for (const layer of Object.values(forest.layers)) {
  assert.ok(layer.instanceCount >= 350, layer.name + ' uses a substantial fixed instance pool');
  assert.ok(layer.meshes.every(entry => entry.mesh.count === layer.instanceCount),
    layer.name + ' variants share fixed-size instance buffers');
  assert.ok(layer.meshes.every(entry => entry.geometry.userData.baseAtZero),
    layer.name + ' geometry has a consistent ground-contact origin');
  assert.ok(layer.meshes.every(entry => entry.geometry.attributes.position.count > 0),
    layer.name + ' variants contain renderable geometry');
  assert.ok(layer.offset[0] - layer.maxFootprint >
    CONFIG.ROAD.BARRIER_CENTER + CONFIG.ROAD.BARRIER_THICKNESS / 2 + 1.5,
    layer.name + ' remains outside the drivable road and barrier corridor');
}

forest.group.visible = true;
forest.routeSessionActive = true;
forest.reset(0);
assert.ok(forest.group.visible);
const firstTreeSlot = forest.layers.trees.slots[0];
assert.equal(firstTreeSlot.z, CONFIG.ROAD.FOG_FAR, 'tree ring starts at the far draw horizon');
for (const [name, layer] of Object.entries(forest.layers)) {
  let activeInstances = 0;
  for (const slot of layer.slots) {
    const road = getRoadPoint(slot.z);
    const previous = getRoadPoint(slot.z - 3);
    const next = getRoadPoint(slot.z + 3);
    const yaw = Math.atan2(next.x - previous.x, 6);
    const normalX = Math.cos(yaw);
    const normalZ = -Math.sin(yaw);
    for (let sideIndex = 0; sideIndex < 2; sideIndex++) {
      const instanceIndex = slot.slot * 2 + sideIndex;
      let activeMatrix = null;
      for (const entry of layer.meshes) {
        const matrix = new THREE.Matrix4();
        entry.mesh.getMatrixAt(instanceIndex, matrix);
        const scale = Math.hypot(matrix.elements[0], matrix.elements[1], matrix.elements[2]);
        if (scale > 0.01) {
          activeMatrix = matrix;
          break;
        }
      }
      if (!activeMatrix) continue;
      activeInstances++;
      const dx = activeMatrix.elements[12] - road.x;
      const dz = activeMatrix.elements[14] - slot.z;
      const offset = Math.abs(dx * normalX + dz * normalZ);
      assert.ok(offset >= layer.offset[0] - 1e-3 && offset <= layer.offset[1] + 1e-3,
        name + ' placement stays within its authored road-relative ecological band');
      const side = sideIndex === 0 ? -1 : 1;
      const expectedGround = road.y + sampleForestTerrainOffset(side * offset, slot.z);
      assert.ok(Math.abs(activeMatrix.elements[13] - expectedGround) <= 0.03,
        name + ' instances are grounded on the matching mountainside or valley terrain');
    }
  }
  assert.ok(activeInstances > layer.slots.length * 0.8,
    name + ' populates both sides of the road with clustered variation (' +
      activeInstances + '/' + layer.slots.length * 2 + ' active)');
}

const treeClearance = forest.layers.trees.offset[0] - forest.layers.trees.maxFootprint;
assert.ok(treeClearance > CONFIG.ROAD.BARRIER_CENTER + CONFIG.ROAD.BARRIER_THICKNESS / 2 + 2,
  'the canopy envelope stays well outside the road corridor, including during Bump & Jump');
for (const layer of Object.values(forest.layers)) {
  assert.ok(layer.meshes.every(entry => {
    for (let index = 0; index < entry.mesh.count; index++) {
      const matrix = new THREE.Matrix4();
      entry.mesh.getMatrixAt(index, matrix);
      if (Math.hypot(matrix.elements[0], matrix.elements[1], matrix.elements[2]) > 0.01) return true;
    }
    return false;
  }), layer.name + ' ecology selects every authored variant across the procedural ring');
}
const foliageMaterial = forest.layers.trees.meshes[0].material;
const mockShader = { uniforms: {}, vertexShader: '#include <common>' + String.fromCharCode(10) + '#include <begin_vertex>' };
foliageMaterial.onBeforeCompile(mockShader);
assert.ok(mockShader.uniforms.uForestWindTime,
  'foliage materials expose a lightweight wind animation uniform');
assert.match(mockShader.vertexShader, /forestWindWeight/,
  'foliage vertex shader applies restrained height-weighted wind sway');
assert.ok(forest.mist.count === 24, 'morning valley mist uses a fixed recycled instance pool');
assert.ok(forest.mist.material.transparent && forest.mist.material.depthWrite === false,
  'morning mist uses low-cost transparent geometry without writing depth');

const matrixBeforeReset = new THREE.Matrix4();
forest.layers.trees.meshes[0].mesh.getMatrixAt(0, matrixBeforeReset);
forest.reset(0);
const matrixAfterReset = new THREE.Matrix4();
forest.layers.trees.meshes[0].mesh.getMatrixAt(0, matrixAfterReset);
assert.deepEqual(matrixAfterReset.elements, matrixBeforeReset.elements,
  'forest composition is deterministic when restarted with the same distance seed');

const originalZ = firstTreeSlot.z;
forest.update(CONFIG.ROAD.FOG_FAR + 200);
assert.ok(mockShader.uniforms.uForestWindTime.value > 0,
  'the forest update advances the foliage wind uniform without rebuilding instance geometry');
assert.ok(firstTreeSlot.z > originalZ,
  'expired canopy instances recycle ahead of the player without accumulating objects');

let activeTree = null;
let activeTreeIndex = -1;
for (const entry of forest.layers.trees.meshes) {
  for (let index = 0; index < entry.mesh.count; index++) {
    const matrix = new THREE.Matrix4();
    entry.mesh.getMatrixAt(index, matrix);
    if (Math.hypot(matrix.elements[0], matrix.elements[1], matrix.elements[2]) > 0.01) {
      activeTree = entry;
      activeTreeIndex = index;
      break;
    }
  }
  if (activeTree) break;
}
assert.ok(activeTree, 'the recycled tree layer retains active geometry');
const beforeAlignment = new THREE.Matrix4();
activeTree.mesh.getMatrixAt(activeTreeIndex, beforeAlignment);
roadOffset += 25;
forest.refreshRoadAlignment();
const afterAlignment = new THREE.Matrix4();
activeTree.mesh.getMatrixAt(activeTreeIndex, afterAlignment);
assert.ok(Math.abs(afterAlignment.elements[12] - beforeAlignment.elements[12] - 25) < 1e-4,
  'all forest layers realign when the underlying road path changes');

forest.dispose();
assert.equal(forest.group.parent, null, 'forest composition removes its group during disposal');
console.log('Forest composition checks passed: ecological layers, deterministic placement, road clearance, mist, recycling, alignment and disposal.');
