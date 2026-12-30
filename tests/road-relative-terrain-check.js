import assert from 'node:assert/strict';
import { RoadRouteSession } from '../src/world/RoadRouteSession.js';
import { createRoadRelativeTerrainGeometry, sampleRoadRelativeGroundPosition } from '../src/world/RoadRelativeTerrain.js';
import { ROAD_ENVIRONMENT_ORDER } from '../src/road/RoadPatternCatalog.js';

function makeSession(environmentId, seed = 0x72A11) {
  const session = new RoadRouteSession({
    mode: 'CUP',
    seed,
    environmentSchedule: [{ startStation: 0, endStation: Infinity, environmentId }],
    activeBehindMeters: 64,
    activeAheadMeters: 300,
    frameOverlapMeters: 16,
    sampleStepMeters: 4,
    maxRetainedSamples: 512,
    maxRetainedPatterns: 32
  });
  session.ensureRange(0, 300);
  return session;
}

function worldVertex(geometry, vertexIndex) {
  const position = geometry.attributes.position;
  return {
    x: position.getX(vertexIndex) + geometry.userData.centerX,
    y: position.getY(vertexIndex) + geometry.userData.centerY,
    z: position.getZ(vertexIndex) + geometry.userData.centerZ
  };
}

const signatures = [];
for (const environmentId of ROAD_ENVIRONMENT_ORDER) {
  const session = makeSession(environmentId);
  const first = createRoadRelativeTerrainGeometry({
    routeSession: session, startStation: 0, segmentLength: 120
  });
  const repeat = createRoadRelativeTerrainGeometry({
    routeSession: session, startStation: 0, segmentLength: 120
  });
  assert.deepEqual(first.attributes.position.array, repeat.attributes.position.array,
    environmentId + ' terrain geometry is deterministic for the same seed and route');
  assert.deepEqual(first.attributes.color.array, repeat.attributes.color.array,
    environmentId + ' terrain color composition is deterministic');
  assert.ok([...first.attributes.position.array].every(Number.isFinite),
    environmentId + ' terrain vertices are finite');
  assert.ok([...first.attributes.normal.array].every(Number.isFinite),
    environmentId + ' terrain normals are finite');
  assert.ok([...first.attributes.color.array].every(value => value >= 0 && value <= 1),
    environmentId + ' terrain colors remain in the valid linear range');
  const index = first.index.array;
  assert.ok(index.length > 0 && Math.max(...index) < first.attributes.position.count,
    environmentId + ' terrain indices remain inside the vertex buffer');

  const edge = session.terrainFieldSampler.roadEdge;
  for (const side of [-1, 1]) {
    const surface = session.sampleRoadSurface(0, side * edge, {});
    const sideIndex = side < 0 ? 0 : 1;
    const vertexIndex = sideIndex * first.userData.sampleRows * first.userData.columnsPerSide + first.userData.columnsPerSide;
    const vertex = worldVertex(first, vertexIndex);
    assert.ok(Math.hypot(vertex.x - surface.x, vertex.y - surface.y, vertex.z - surface.z) < 1e-4,
      environmentId + ' terrain begins exactly at the road-surface edge');
  }

  signatures.push(Array.from(first.attributes.color.array.slice(0, 90))
    .map(value => value.toFixed(4)).join(','));
  first.dispose();
  repeat.dispose();
  session.dispose();
}
assert.ok(new Set(signatures).size >= 4,
  'environment terrain meshes have visibly distinct material signatures');

const curvedBaseSession = makeSession('forest', 0xC0A57);
const curvedSession = Object.create(curvedBaseSession);
curvedSession.sampleRoadSurface = (station, lateral, out = {}) => {
  const surface = curvedBaseSession.sampleRoadSurface(station, lateral, out);
  // Deliberately model a road whose world Z no longer equals route station.
  surface.z += station * 0.02;
  return surface;
};
const curvedGeometry = createRoadRelativeTerrainGeometry({
  routeSession: curvedSession, startStation: 0, segmentLength: 120
});
const curvedCenter = curvedSession.sampleRoadSurface(60, 0, {});
assert.ok(Math.abs(curvedCenter.z - 60) > 1,
  'curved-route fixture must separate world Z from route station');
assert.ok(Math.abs(curvedGeometry.userData.centerZ - curvedCenter.z) < 1e-6,
  'terrain chunk origin stores the sampled world-space center Z');
const curvedEdge = curvedSession.sampleRoadSurface(0, -curvedSession.terrainFieldSampler.roadEdge, {});
const curvedVertexIndex = curvedGeometry.userData.columnsPerSide;
const reconstructedCurvedEdge = worldVertex(curvedGeometry, curvedVertexIndex);
assert.ok(Math.hypot(
  reconstructedCurvedEdge.x - curvedEdge.x,
  reconstructedCurvedEdge.y - curvedEdge.y,
  reconstructedCurvedEdge.z - curvedEdge.z
) < 1e-4,
'terrain vertices remain anchored to road edges when world Z diverges from route station');
curvedGeometry.dispose();
curvedBaseSession.dispose();

const slopedSession = makeSession('forest', 0xA11CE);
const slopedGround = sampleRoadRelativeGroundPosition(slopedSession, 80, 180, {});
const slopedSurface = slopedSession.sampleRoadSurface(80, 180, {});
const displacement = [
  slopedGround.x - slopedSurface.x,
  slopedGround.y - slopedSurface.y,
  slopedGround.z - slopedSurface.z
];
const upDot = displacement[0] * slopedSurface.upX +
  displacement[1] * slopedSurface.upY + displacement[2] * slopedSurface.upZ;
const lateralDot = displacement[0] * slopedSurface.normalX +
  displacement[1] * slopedSurface.normalY + displacement[2] * slopedSurface.normalZ;
assert.ok(Math.abs(upDot - Math.hypot(...displacement)) < 1e-5,
  'terrain elevation is applied along the road-frame up axis');
assert.ok(Math.abs(lateralDot) < 1e-5,
  'terrain elevation never displaces the ground laterally');
slopedSession.dispose();

const coastSession = makeSession('coast', 0xC0A57);
const coastGeometry = createRoadRelativeTerrainGeometry({
  routeSession: coastSession, startStation: 0, segmentLength: 120
});
const coastColumns = coastGeometry.userData.columnsPerSide;
const coastVerticesPerSide = coastGeometry.userData.sampleRows * coastColumns;
const coastColor = index => [
  coastGeometry.attributes.color.getX(index),
  coastGeometry.attributes.color.getY(index),
  coastGeometry.attributes.color.getZ(index)
];
const beachNearRoad = coastColor(coastColumns);
const inlandNearRoad = coastColor(coastVerticesPerSide + coastColumns);
assert.ok(beachNearRoad[0] > beachNearRoad[1],
  'the ocean-facing Coast side retains its sand-colored beach');
assert.ok(inlandNearRoad[1] > inlandNearRoad[0],
  'the land-facing Coast side remains grassy beside the road');
const coastVertexCountPerSide = coastGeometry.userData.sampleRows * coastColumns;
const coastIndices = coastGeometry.index.array;
let coastBeachEdgeTriangles = 0;
for (let triangle = 0; triangle < coastIndices.length; triangle += 3) {
  const a = coastIndices[triangle], b = coastIndices[triangle + 1], c = coastIndices[triangle + 2];
  if (a >= coastVertexCountPerSide || b >= coastVertexCountPerSide || c >= coastVertexCountPerSide) continue;
  const maximumColumn = Math.max(a % coastColumns, b % coastColumns, c % coastColumns);
  assert.ok(maximumColumn <= 8,
    'Coast-facing terrain stops at the exact 48 m beach boundary instead of exposing a non-sand strip beside the ocean');
  if (maximumColumn === 8) coastBeachEdgeTriangles++;
}
assert.ok(coastBeachEdgeTriangles > 0,
  'Coast-facing terrain retains a continuous final sand strip up to the shoreline boundary');
coastGeometry.dispose();
const coastLateral = -coastSession.terrainFieldSampler.roadEdge - 48;
const coastGround = sampleRoadRelativeGroundPosition(coastSession, 300, coastLateral, {});
assert.ok(Math.abs(coastGround.y - 0) < 1e-3,
  'the Coast beach reaches fixed sea level independently of road elevation');
coastSession.dispose();

const seamSession = makeSession('forest', 0x51EA);
const segmentA = createRoadRelativeTerrainGeometry({
  routeSession: seamSession, startStation: 0, segmentLength: 120
});
const segmentB = createRoadRelativeTerrainGeometry({
  routeSession: seamSession, startStation: 120, segmentLength: 120
});
const rows = segmentA.userData.rows;
const columns = segmentA.userData.columnsPerSide;
const verticesPerSide = segmentA.userData.sampleRows * columns;
for (let side = 0; side < 2; side++) {
  for (let column = 0; column < columns; column++) {
    const endIndex = side * verticesPerSide + (rows + 1) * columns + column;
    const startIndex = side * verticesPerSide + columns + column;
    const a = worldVertex(segmentA, endIndex);
    const b = worldVertex(segmentB, startIndex);
    assert.ok(Math.hypot(a.x - b.x, a.y - b.y, a.z - b.z) < 1e-4,
      'adjacent terrain chunks share an exact world-space boundary vertex');
    const normalA = segmentA.attributes.normal;
    const normalB = segmentB.attributes.normal;
    const normalDifference = Math.hypot(
      normalA.getX(endIndex) - normalB.getX(startIndex),
      normalA.getY(endIndex) - normalB.getY(startIndex),
      normalA.getZ(endIndex) - normalB.getZ(startIndex)
    );
    assert.ok(normalDifference < 1e-4,
      'adjacent terrain chunks share continuous seam normals');
  }
}

segmentA.dispose();
segmentB.dispose();
seamSession.dispose();
console.log('Road-relative terrain checks passed: deterministic environment meshes, road-edge alignment, valid geometry and seamless adjacent chunks.');
