import * as THREE from '../vendor/three.module.js';
import { CONFIG } from './config.js';
import { EnvironmentScenery } from './EnvironmentScenery.js';
import { getActiveRoadPatternPath } from './road/RoadPatternPath.js';
import { createForestTerrainGeometry, sampleForestTerrainOffset } from './ForestTerrain.js';
import { createRoadRelativeTerrainGeometry, sampleRoadRelativeGroundPosition } from './world/RoadRelativeTerrain.js';
import { BumpJumpMountainPath } from './bump-jump/BumpJumpMountainPath.js';
import { RoadFrameSampler } from './world/RoadFrameSampler.js';
import { LegacyRoadFrameSampler } from './world/LegacyRoadFrameSampler.js';
import { RoadCrossSectionProfile, createFlatRoadCrossSectionProfile } from './world/RoadCrossSectionProfile.js';
const C = CONFIG.ROAD;
const START_APRON_LENGTH = 180;
const START_APRON_ROWS = 18;
let roadCrossSectionProfile = createFlatRoadCrossSectionProfile({
  roadWidth: C.WIDTH,
  surfaceThickness: C.SURFACE_HALF_THICKNESS * 2
});
let roadCrossSectionVersion = 0;
// The shared road path remains unchanged by default. Bump & Jump can
// temporarily flatten isolated hazard zones for every vehicle and the road
// mesh, then clear the override before another game mode starts.
const bumpJumpRoadPath = { zones: [], version: 0 };
const bumpJumpMountainPath = { current: null };

export function setBumpJumpMountainPath(seed, enabled = true) {
  if (!enabled) return clearBumpJumpMountainPath();
  bumpJumpMountainPath.current = new BumpJumpMountainPath(seed);
  bumpJumpRoadPath.version++;
  return bumpJumpRoadPath.version;
}

export function clearBumpJumpMountainPath() {
  if (!bumpJumpMountainPath.current) return bumpJumpRoadPath.version;
  bumpJumpMountainPath.current = null;
  bumpJumpRoadPath.version++;
  return bumpJumpRoadPath.version;
}

export function getBumpJumpMountainPath() {
  return bumpJumpMountainPath.current;
}

function roadYWithBumpJumpMountain(z) {
  const path = bumpJumpMountainPath.current;
  return path ? roadYBase(0) + path.sampleElevation(z) : roadYBase(z);
}
const smoothstep01 = value => {
  const t = Math.max(0, Math.min(1, value));
  return t * t * (3 - 2 * t);
};

export function roadXBase(z) {
  const d = Math.max(0, Math.min(1, z / 14000));
  return Math.sin(z * 0.0011) * (20 + 20 * d) +
    Math.sin(z * 0.00037) * 24 +
    Math.sin(z * 0.0026) * (4 + 15 * d) +
    Math.sin(z * 0.0048) * (1 + 5 * d);
}

export function roadYBase(z) {
  return Math.sin(z * 0.0019) * C.HILL_A + Math.sin(z * 0.00051) * C.HILL_B;
}

export function setBumpJumpRoadPathZones(zones = []) {
  bumpJumpRoadPath.zones = [...zones]
    .filter(zone => Number.isFinite(zone.warningZ) &&
      Number.isFinite(zone.zoneEndZ) &&
      Number.isFinite(zone.centerX) &&
      Number.isFinite(zone.centerY) &&
      zone.zoneEndZ > zone.warningZ)
    .sort((a, b) => a.warningZ - b.warningZ);
  bumpJumpRoadPath.version++;
  return bumpJumpRoadPath.version;
}

export function getBumpJumpRoadPathVersion() {
  return bumpJumpRoadPath.version;
}

function getFlattenedCoordinate(z, axis) {
  const base = axis === 'x' ? roadXBase : roadYWithBumpJumpMountain;
  for (const zone of bumpJumpRoadPath.zones) {
    const transition = Number.isFinite(zone.transitionLength) && zone.transitionLength > 0
      ? zone.transitionLength : CONFIG.CAR.MAX_SPEED * 2;
    const start = zone.warningZ;
    const end = zone.zoneEndZ;
    if (z < start - transition || z > end + transition) continue;
    const center = axis === 'x' ? zone.centerX : zone.centerY;
    if (z < start) {
      const blend = smoothstep01((z - (start - transition)) / transition);
      return base(z) + (center - base(z)) * blend;
    }
    if (z <= end) return center;
    const blend = smoothstep01((z - end) / transition);
    return center + (base(z) - center) * blend;
  }
  return base(z);
}

export function roadX(z) {
  if (!bumpJumpRoadPath.zones.length) {
    const patternPath = getActiveRoadPatternPath();
    if (patternPath) return patternPath.sampleX(z);
  }
  return getFlattenedCoordinate(z, 'x');
}
export function roadY(z) {
  if (bumpJumpRoadPath.zones.length) return getFlattenedCoordinate(z, 'y');
  if (bumpJumpMountainPath.current) return roadYWithBumpJumpMountain(z);
  const patternPath = getActiveRoadPatternPath();
  if (patternPath) return patternPath.sampleY(z);
  return roadYBase(z);
}
export function groundY(z) {
  return roadY(z) - C.SURFACE_HALF_THICKNESS;
}

/**
 * Compatibility seam between route station and world-space route position.
 * The current provider uses Z = route station; future geographic providers
 * can return a fully curved X/Z centerline without changing frame consumers.
 */
export function sampleRoadPosition(distance, out = {}) {
  if (!Number.isFinite(distance)) throw new TypeError('Road position requires finite route distance.');
  const station = Math.max(0, distance);
  const patternPath = !bumpJumpRoadPath.zones.length && !bumpJumpMountainPath.current
    ? getActiveRoadPatternPath() : null;
  if (patternPath && typeof patternPath.samplePosition === 'function') {
    return patternPath.samplePosition(station, out);
  }
  out.x = roadX(station);
  out.y = roadY(station);
  out.z = station;
  return out;
}

const sharedRoadFrameSampler = new RoadFrameSampler(sampleRoadPosition);
const bumpJumpLegacyFrameSampler = new LegacyRoadFrameSampler(sampleRoadPosition);
const ROAD_FRAME_SCRATCH = {};

export function isBumpJumpRoadFrameActive() {
  return Boolean(bumpJumpMountainPath.current) || bumpJumpRoadPath.zones.length > 0;
}

function getActiveRoadFrameSampler() {
  return isBumpJumpRoadFrameActive() ? bumpJumpLegacyFrameSampler : sharedRoadFrameSampler;
}

export function sampleRoadFrame(distance, out = {}) {
  return getActiveRoadFrameSampler().sample(distance, out);
}

export function sampleRoadPoint(distance, lateral = 0, vertical = 0, out = {}) {
  return getActiveRoadFrameSampler().pointAt(distance, lateral, vertical, out);
}

export function sampleRoadSurfaceFrame(distance, lateral = 0, out = {}) {
  const frame = sampleRoadFrame(distance, out);
  if (isBumpJumpRoadFrameActive()) {
    frame.x += frame.lateralX * lateral;
    frame.y += frame.lateralY * lateral;
    frame.z += frame.lateralZ * lateral;
    frame.surfaceOffset = 0;
    frame.surfaceSlope = 0;
    return frame;
  }
  const surfaceOffset = roadCrossSectionProfile.sampleHeight(lateral);
  const surfaceSlope = roadCrossSectionProfile.sampleSlope(lateral);
  const baseLateralX = frame.lateralX, baseLateralY = frame.lateralY, baseLateralZ = frame.lateralZ;
  const baseUpX = frame.upX, baseUpY = frame.upY, baseUpZ = frame.upZ;
  frame.x += baseLateralX * lateral + baseUpX * surfaceOffset;
  frame.y += baseLateralY * lateral + baseUpY * surfaceOffset;
  frame.z += baseLateralZ * lateral + baseUpZ * surfaceOffset;
  let lateralX = baseLateralX + baseUpX * surfaceSlope;
  let lateralY = baseLateralY + baseUpY * surfaceSlope;
  let lateralZ = baseLateralZ + baseUpZ * surfaceSlope;
  const lateralLength = Math.hypot(lateralX, lateralY, lateralZ) || 1;
  lateralX /= lateralLength; lateralY /= lateralLength; lateralZ /= lateralLength;
  let upX = baseUpX - baseLateralX * surfaceSlope;
  let upY = baseUpY - baseLateralY * surfaceSlope;
  let upZ = baseUpZ - baseLateralZ * surfaceSlope;
  const upLength = Math.hypot(upX, upY, upZ) || 1;
  upX /= upLength; upY /= upLength; upZ /= upLength;
  frame.lateralX = lateralX; frame.lateralY = lateralY; frame.lateralZ = lateralZ;
  frame.normalX = lateralX; frame.normalY = lateralY; frame.normalZ = lateralZ;
  frame.upX = upX; frame.upY = upY; frame.upZ = upZ;
  frame.surfaceOffset = surfaceOffset;
  frame.surfaceSlope = surfaceSlope;
  return frame;
}

export function sampleRoadSurfacePoint(distance, lateral = 0, vertical = 0, out = {}) {
  const frame = sampleRoadSurfaceFrame(distance, lateral, out);
  frame.x += frame.upX * vertical;
  frame.y += frame.upY * vertical;
  frame.z += frame.upZ * vertical;
  return frame;
}

export function setRoadFrameTable(frameTable = null, options = {}) {
  sharedRoadFrameSampler.setFrameTable(frameTable, options);
  return frameTable;
}

export function getRoadCrossSectionProfile() {
  return roadCrossSectionProfile;
}

export function setRoadCrossSectionProfile(profile) {
  if (!(profile instanceof RoadCrossSectionProfile)) {
    throw new TypeError('Road cross-section must be a RoadCrossSectionProfile.');
  }
  if (Math.abs(profile.roadWidth - C.WIDTH) > 1e-6 ||
      Math.abs(profile.surfaceThickness - C.SURFACE_HALF_THICKNESS * 2) > 1e-6) {
    throw new RangeError('Road width and surface thickness remain fixed compatibility dimensions until physics and collision profiles migrate.');
  }
  roadCrossSectionProfile = profile;
  roadCrossSectionVersion = (roadCrossSectionVersion + 1) >>> 0;
  return roadCrossSectionVersion;
}

export function setRoadLoopLength(loopLength = null) {
  sharedRoadFrameSampler.setLoopLength(loopLength);
  return loopLength;
}

// Bump & Jump road meshes retain their original world-X/world-Y cross-section.
// Cup and Endless road meshes use the full 3D route frame.
function writeRoadVertex(positions, vertexIndex, frame, station, lateral, vertical, centerX, centerY, centerZ, legacyGeometry) {
  const profileOffset = legacyGeometry ? 0 : roadCrossSectionProfile.sampleHeight(lateral);
  const adjustedVertical = vertical + profileOffset;
  const worldX = legacyGeometry
    ? roadX(station) + lateral
    : frame.x + frame.lateralX * lateral + frame.upX * adjustedVertical;
  const worldY = legacyGeometry
    ? roadY(station) + vertical
    : frame.y + frame.lateralY * lateral + frame.upY * adjustedVertical;
  const worldZ = legacyGeometry
    ? station
    : frame.z + frame.lateralZ * lateral + frame.upZ * adjustedVertical;
  const offset = vertexIndex * 3;
  positions[offset] = worldX - centerX;
  positions[offset + 1] = worldY - centerY;
  positions[offset + 2] = worldZ - centerZ;
}

const ROAD_CURVE_STEP = 4;

function createSnowRoadTexture() {
  const canvas = document.createElement('canvas');
  canvas.width = 256;
  canvas.height = 512;
  const context = canvas.getContext('2d');
  context.clearRect(0, 0, canvas.width, canvas.height);
  context.fillStyle = 'rgba(238,246,250,0.24)';
  context.fillRect(0, 0, canvas.width, canvas.height);
  let seed = 0x51a0f;
  const random = () => {
    seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
    return seed / 4294967296;
  };
  for (let i = 0; i < 920; i++) {
    const x = random() * canvas.width;
    const y = random() * canvas.height;
    const alpha = .035 + random() * .16;
    context.fillStyle = 'rgba(247,251,255,' + alpha.toFixed(3) + ')';
    context.fillRect(x, y, 1 + random() * 5, 1 + random() * 3);
  }
  context.fillStyle = 'rgba(239,247,251,0.43)';
  context.fillRect(0, 0, 25, canvas.height);
  context.fillRect(canvas.width - 25, 0, 25, canvas.height);
  context.globalCompositeOperation = 'destination-out';
  for (const lane of CONFIG.TRAFFIC.LANES) {
    const center = (lane + C.WIDTH / 2) / C.WIDTH * canvas.width;
    const halfTrack = canvas.width * 1.05 / C.WIDTH;
    const gradient = context.createLinearGradient(center - halfTrack, 0, center + halfTrack, 0);
    gradient.addColorStop(0, 'rgba(0,0,0,0)');
    gradient.addColorStop(.24, 'rgba(0,0,0,0.82)');
    gradient.addColorStop(.76, 'rgba(0,0,0,0.82)');
    gradient.addColorStop(1, 'rgba(0,0,0,0)');
    context.fillStyle = gradient;
    context.fillRect(center - halfTrack, 0, halfTrack * 2, canvas.height);
  }
  context.globalCompositeOperation = 'source-over';
  for (let i = 0; i < 90; i++) {
    const x = random() * canvas.width;
    const y = random() * canvas.height;
    context.fillStyle = 'rgba(255,255,255,' + (.08 + random() * .18).toFixed(3) + ')';
    context.fillRect(x, y, 8 + random() * 30, .5 + random() * 1.5);
  }
  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  texture.wrapS = THREE.ClampToEdgeWrapping;
  texture.wrapT = THREE.RepeatWrapping;
  texture.generateMipmaps = true;
  texture.minFilter = THREE.LinearMipmapLinearFilter;
  texture.magFilter = THREE.LinearFilter;
  return texture;
}

function createSnowRoadGeometry(startZ) {
  const rows = Math.max(8, Math.ceil(C.SEGMENT_LENGTH / ROAD_CURVE_STEP));
  const centerZ = startZ + C.SEGMENT_LENGTH / 2;
  const centerFrame = sampleRoadFrame(centerZ, ROAD_FRAME_SCRATCH);
  const centerX = centerFrame.x, centerY = centerFrame.y, centerWorldZ = centerFrame.z;
  const legacyGeometry = isBumpJumpRoadFrameActive();
  const halfWidth = roadCrossSectionProfile.roadWidth / 2;
  const halfThickness = roadCrossSectionProfile.surfaceThickness / 2;
  const cutouts = bumpJumpRoadPath.zones.flatMap(zone => [
    ...(zone.openRoadRanges || []),
    ...(zone.replaceSurfaceRanges || [])
  ].map(range => ({
    start: zone.warningZ + range.start,
    end: zone.warningZ + range.end
  })));
  const positions = new Float32Array((rows + 1) * 2 * 3);
  const uvs = new Float32Array((rows + 1) * 2 * 2);
  const indices = [];
  for (let row = 0; row <= rows; row++) {
    const worldZ = startZ + C.SEGMENT_LENGTH * row / rows;
    const frame = legacyGeometry ? null : sampleRoadFrame(worldZ, ROAD_FRAME_SCRATCH);
    writeRoadVertex(positions, row * 2, frame, worldZ, -halfWidth, halfThickness + .018, centerX, centerY, centerWorldZ, legacyGeometry);
    writeRoadVertex(positions, row * 2 + 1, frame, worldZ, halfWidth, halfThickness + .018, centerX, centerY, centerWorldZ, legacyGeometry);
    const v = (worldZ - startZ) / 20;
    uvs.set([0, v, 1, v], row * 4);
    if (row === rows) continue;
    const nextWorldZ = startZ + C.SEGMENT_LENGTH * (row + 1) / rows;
    const isCutout = cutouts.some(range =>
      worldZ >= range.start - 1e-6 && nextWorldZ <= range.end + 1e-6
    );
    if (isCutout) continue;
    const a = row * 2;
    const b = (row + 1) * 2;
    indices.push(a, b, a + 1, a + 1, b, b + 1);
  }
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.BufferAttribute(positions, 3));
  geometry.setAttribute('uv', new THREE.BufferAttribute(uvs, 2));
  geometry.setIndex(indices);
  geometry.computeVertexNormals();
  return geometry;
}

function createRoadGeometry(startZ) {
  const rows = Math.max(8, Math.ceil(C.SEGMENT_LENGTH / ROAD_CURVE_STEP));
  const centerZ = startZ + C.SEGMENT_LENGTH / 2;
  const centerFrame = sampleRoadFrame(centerZ, ROAD_FRAME_SCRATCH);
  const centerX = centerFrame.x, centerY = centerFrame.y, centerWorldZ = centerFrame.z;
  const legacyGeometry = isBumpJumpRoadFrameActive();
  const halfWidth = roadCrossSectionProfile.roadWidth / 2;
  const halfThickness = roadCrossSectionProfile.surfaceThickness / 2;
  const cutouts = bumpJumpRoadPath.zones.flatMap(zone => [
    ...(zone.openRoadRanges || []),
    ...(zone.replaceSurfaceRanges || [])
  ].map(range => ({
    start: zone.warningZ + range.start,
    end: zone.warningZ + range.end
  })));
  const positions = new Float32Array((rows + 1) * 4 * 3);
  const uvs = new Float32Array((rows + 1) * 4 * 2);
  const indices = [];

  for (let row = 0; row <= rows; row++) {
    const worldZ = startZ + C.SEGMENT_LENGTH * row / rows;
    const baseVertex = row * 4;
    const frame = legacyGeometry ? null : sampleRoadFrame(worldZ, ROAD_FRAME_SCRATCH);
    writeRoadVertex(positions, baseVertex, frame, worldZ, -halfWidth, halfThickness, centerX, centerY, centerWorldZ, legacyGeometry);
    writeRoadVertex(positions, baseVertex + 1, frame, worldZ, halfWidth, halfThickness, centerX, centerY, centerWorldZ, legacyGeometry);
    writeRoadVertex(positions, baseVertex + 2, frame, worldZ, -halfWidth, -halfThickness, centerX, centerY, centerWorldZ, legacyGeometry);
    writeRoadVertex(positions, baseVertex + 3, frame, worldZ, halfWidth, -halfThickness, centerX, centerY, centerWorldZ, legacyGeometry);
    const v = (worldZ - startZ) / 20;
    uvs.set([0, v, 1, v, 0, v, 1, v], row * 8);

    if (row === rows) continue;
    const nextWorldZ = startZ + C.SEGMENT_LENGTH * (row + 1) / rows;
    const isCutout = cutouts.some(range =>
      worldZ >= range.start - 1e-6 && nextWorldZ <= range.end + 1e-6
    );
    if (isCutout) continue;
    const a = row * 4;
    const b = (row + 1) * 4;
    indices.push(a, b, a + 1, a + 1, b, b + 1);
    indices.push(a + 2, a + 3, b + 2, a + 3, b + 3, b + 2);
    indices.push(a, a + 2, b, a + 2, b + 2, b);
    indices.push(a + 1, b + 1, a + 3, a + 3, b + 1, b + 3);
  }

  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.BufferAttribute(positions, 3));
  geometry.setAttribute('uv', new THREE.BufferAttribute(uvs, 2));
  geometry.setIndex(indices);
  geometry.computeVertexNormals();
  return geometry;
}

function createRoadsideGeometry(startZ, offsetX, width, height, offsetY) {
  const rows = Math.max(8, Math.ceil(C.SEGMENT_LENGTH / ROAD_CURVE_STEP));
  const centerZ = startZ + C.SEGMENT_LENGTH / 2;
  const centerFrame = sampleRoadFrame(centerZ, ROAD_FRAME_SCRATCH);
  const centerX = centerFrame.x, centerY = centerFrame.y, centerWorldZ = centerFrame.z;
  const legacyGeometry = isBumpJumpRoadFrameActive();
  const positions = new Float32Array((rows + 1) * 4 * 3);
  const indices = [];

  for (let row = 0; row <= rows; row++) {
    const worldZ = startZ + C.SEGMENT_LENGTH * row / rows;
    const baseVertex = row * 4;
    const frame = legacyGeometry ? null : sampleRoadFrame(worldZ, ROAD_FRAME_SCRATCH);
    writeRoadVertex(positions, baseVertex, frame, worldZ, offsetX - width / 2, offsetY + height / 2, centerX, centerY, centerWorldZ, legacyGeometry);
    writeRoadVertex(positions, baseVertex + 1, frame, worldZ, offsetX + width / 2, offsetY + height / 2, centerX, centerY, centerWorldZ, legacyGeometry);
    writeRoadVertex(positions, baseVertex + 2, frame, worldZ, offsetX - width / 2, offsetY - height / 2, centerX, centerY, centerWorldZ, legacyGeometry);
    writeRoadVertex(positions, baseVertex + 3, frame, worldZ, offsetX + width / 2, offsetY - height / 2, centerX, centerY, centerWorldZ, legacyGeometry);
    if (row === rows) continue;
    const a = row * 4, b = (row + 1) * 4;
    indices.push(a, b, a + 1, a + 1, b, b + 1);
    indices.push(a + 2, a + 3, b + 2, a + 3, b + 3, b + 2);
    indices.push(a, a + 2, b, a + 2, b + 2, b);
    indices.push(a + 1, b + 1, a + 3, a + 3, b + 1, b + 3);
  }
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.BufferAttribute(positions, 3));
  geometry.setIndex(indices);
  geometry.computeVertexNormals();
  return geometry;
}

function mergeRoadsideGeometries(geometries) {
  const vertexCount = geometries.reduce((n, g) => n + g.attributes.position.count, 0);
  const indexCount = geometries.reduce((n, g) => n + g.index.count, 0);
  const positions = new Float32Array(vertexCount * 3);
  const indices = new Uint32Array(indexCount);
  let vertexOffset = 0, indexOffset = 0;
  for (const geometry of geometries) {
    positions.set(geometry.attributes.position.array, vertexOffset * 3);
    const source = geometry.index.array;
    for (let i = 0; i < source.length; i++) indices[indexOffset + i] = source[i] + vertexOffset;
    vertexOffset += geometry.attributes.position.count;
    indexOffset += source.length;
    geometry.dispose();
  }
  const merged = new THREE.BufferGeometry();
  merged.setAttribute('position', new THREE.BufferAttribute(positions, 3));
  merged.setIndex(new THREE.BufferAttribute(indices, 1));
  merged.computeVertexNormals();
  return merged;
}

function createPairedRoadsideGeometry(startZ, centerOffsetX, width, height, offsetY) {
  return mergeRoadsideGeometries([-1, 1].map(sign =>
    createRoadsideGeometry(startZ, sign * centerOffsetX, width, height, offsetY)));
}

function setRoadAlignedInstance(mesh, index, worldZ, centerX, centerY, centerZ, offsetX, offsetY) {
  if (isBumpJumpRoadFrameActive()) {
    const angle = Math.atan2(roadX(worldZ + 1) - roadX(worldZ - 1), 2);
    const pitch = -Math.atan2(roadY(worldZ + 1) - roadY(worldZ - 1), 2);
    this.frameEuler.set(pitch, angle, 0, 'YXZ');
    this.frameQuaternion.setFromEuler(this.frameEuler);
    this.dummy.position.set(
      roadX(worldZ) - centerX + offsetX,
      roadY(worldZ) - centerY + offsetY,
      worldZ - centerZ
    );
  } else {
    const frame = sampleRoadSurfaceFrame(worldZ, offsetX, ROAD_FRAME_SCRATCH);
    this.frameLateral.set(frame.lateralX, frame.lateralY, frame.lateralZ);
    this.frameUp.set(frame.upX, frame.upY, frame.upZ);
    this.frameTangent.set(frame.tangentX, frame.tangentY, frame.tangentZ);
    this.frameMatrix.makeBasis(this.frameLateral, this.frameUp, this.frameTangent);
    this.frameQuaternion.setFromRotationMatrix(this.frameMatrix);
    this.dummy.position.set(
      frame.x - centerX + frame.upX * offsetY,
      frame.y - centerY + frame.upY * offsetY,
      frame.z - centerZ + frame.upZ * offsetY
    );
  }
  this.dummy.quaternion.copy(this.frameQuaternion);
  this.dummy.scale.set(1, 1, 1);
  this.dummy.updateMatrix();
  mesh.setMatrixAt(index, this.dummy.matrix);
}

function createAsphaltTexture() {
  const canvas = document.createElement('canvas');
  canvas.width = canvas.height = 128;
  const context = canvas.getContext('2d');
  const image = context.createImageData(128, 128);
  for (let i = 0; i < image.data.length; i += 4) {
    const grain = 116 + Math.random() * 24;
    image.data[i] = grain;
    image.data[i + 1] = grain;
    image.data[i + 2] = grain + 2;
    image.data[i + 3] = 255;
  }
  context.putImageData(image, 0, 0);
  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  texture.wrapS = THREE.RepeatWrapping;
  texture.wrapT = THREE.RepeatWrapping;
  texture.repeat.set(1, 6);
  texture.generateMipmaps = true;
  texture.minFilter = THREE.LinearMipmapLinearFilter;
  texture.magFilter = THREE.LinearFilter;
  return texture;
}

const material = (color, flatShading = true) => new THREE.MeshStandardMaterial({ color, roughness: 1, flatShading });

export class Track {
  constructor(scene, { deferEnvironmentInitialization = false } = {}) {
    this.scene = scene;
    this.routeSession = null;
    this.startApronGroup = null;
    this.startApronSnowOverlay = null;
    this.distance = 0;
    // A selected environment overrides distance-based rotation for fixed-location modes.
    this.fixedEnvironmentIndex = null;
    this.theme = -1;
    this.forestTerrainBlend = 0;
    this.coastGroundBlend = 0;
    this.transitionColorA = new THREE.Color();
    this.transitionColorB = new THREE.Color();
    this.nextMarkerZ = CONFIG.GAME.GAME_UNITS_PER_MILE;
    this.segments = [];
    this.bumpJumpRoadZones = [];
    this.roadPathVersion = getBumpJumpRoadPathVersion();
    this.roadFrameVersion = sharedRoadFrameSampler.geometryVersion;
    this.roadCrossSectionVersion = roadCrossSectionVersion;
    this.dummy = new THREE.Object3D();
    this.frameLateral = new THREE.Vector3();
    this.frameUp = new THREE.Vector3();
    this.frameTangent = new THREE.Vector3();
    this.frameMatrix = new THREE.Matrix4();
    this.frameQuaternion = new THREE.Quaternion();
    this.frameEuler = new THREE.Euler();
    this.buildSky();
    this.buildRoad();
    this.environmentScenery = new EnvironmentScenery(
      scene,
      (z, lateral = 0, target = null) => {
        if (this.routeSession) {
          return sampleRoadRelativeGroundPosition(this.routeSession, z, lateral, target || {});
        }
        const point = sampleRoadSurfacePoint(z, lateral, -roadCrossSectionProfile.surfaceThickness / 2, target || {});
        const terrainBlend = this.forestTerrainBlend || 0;
        point.y += sampleForestTerrainOffset(lateral, z) * terrainBlend;
        return point;
      },
      this.horizon,
      (z, lateral = 0, target = null) => {
        if (this.routeSession) {
          const point = this.routeSession.sampleRoadSurface(z, lateral, target || {});
          point.x -= point.upX * roadCrossSectionProfile.surfaceThickness / 2;
          point.y -= point.upY * roadCrossSectionProfile.surfaceThickness / 2;
          point.z -= point.upZ * roadCrossSectionProfile.surfaceThickness / 2;
          return point;
        }
        return sampleRoadSurfacePoint(z, lateral, -roadCrossSectionProfile.surfaceThickness / 2, target || {});
      },
      { deferEnvironmentInitialization }
    );
    this.environmentScenery.reset(0, 0);
    this.buildGate();
    this.applyTheme(0);
  }

  buildSky() {
    const canvas = document.createElement('canvas');
    canvas.width = 2;
    canvas.height = 256;
    const ctx = canvas.getContext('2d');
    const gradient = ctx.createLinearGradient(0, 0, 0, 256);
    gradient.addColorStop(0, '#5279b9');
    gradient.addColorStop(0.58, '#ffb18c');
    gradient.addColorStop(1, '#ffe0a0');
    ctx.fillStyle = gradient;
    ctx.fillRect(0, 0, 2, 256);
    const texture = new THREE.CanvasTexture(canvas);
    texture.colorSpace = THREE.SRGBColorSpace;
    this.skyCtx = ctx;
    this.skyTexture = texture;
    this.scene.background = texture;
    this.scene.fog = new THREE.Fog(0xf6a78f, C.FOG_NEAR, C.FOG_FAR);
    this.horizon = new THREE.Group();
    this.scene.add(this.horizon);
    // Keep the moon behind every environment's far mountain/skyline layer.
    this.moon = new THREE.Mesh(
      new THREE.SphereGeometry(48, 20, 12),
      new THREE.MeshBasicMaterial({ color: 0xffedc4, depthWrite: false })
    );
    this.moon.name = 'horizon-moon';
    this.moon.position.set(0, 90, 1600);
    this.horizon.add(this.moon);
  }

  buildRoad() {
    const groundGeometry = new THREE.PlaneGeometry(5000, 5000, 1, 128);
    groundGeometry.rotateX(-Math.PI / 2);
    this.ground = new THREE.Mesh(groundGeometry, material(0x419d80));
    this.ground.frustumCulled = false;
    this.groundBaseX = Float32Array.from(
      Array.from({ length: groundGeometry.attributes.position.count }, (_, i) =>
        groundGeometry.attributes.position.getX(i))
    );
    this.scene.add(this.ground);
    this.updateGround();

    // Reuse immutable materials and instanced base geometries across segments.
    // Combine each left/right pair into one mesh per material.
    this.roadMaterials = {
      road: new THREE.MeshStandardMaterial({ color: 0x41475f, map: createAsphaltTexture(), roughness: 0.96, metalness: 0, flatShading: false }),
      snowOverlay: new THREE.MeshStandardMaterial({
        color: 0xffffff, map: createSnowRoadTexture(), transparent: true, opacity: .86,
        roughness: 1, metalness: 0, depthWrite: false, polygonOffset: true,
        polygonOffsetFactor: -1, side: THREE.DoubleSide
      }),
      shoulder: material(0xf1eee7, false),
      edge: material(0xffffff, false),
      barrier: material(0x9aa5ad, false),
      strip: material(0xffffff),
      post: material(0x68737c),
      dash: material(0xf6f1d8),
      terrain: new THREE.MeshStandardMaterial({
        color: 0xffffff, vertexColors: true, roughness: 1,
        flatShading: true, side: THREE.DoubleSide
      })
    };
    this.roadDetailGeometries = {
      strip: new THREE.BoxGeometry(1.5, 0.06, 5),
      post: new THREE.BoxGeometry(0.2, 1.05, 0.22),
      dash: new THREE.BoxGeometry(0.14, 0.045, 7)
    };

    for (let i = 0; i < C.SEGMENT_COUNT; i++) {
      const startZ = i * C.SEGMENT_LENGTH;
      const group = new THREE.Group();
      const terrain = new THREE.Mesh(new THREE.BufferGeometry(), this.roadMaterials.terrain);
      terrain.name = 'forest-mountain-terrain';
      terrain.frustumCulled = false;
      terrain.visible = false;
      group.add(terrain);
      const roadMesh = new THREE.Mesh(createRoadGeometry(startZ), this.roadMaterials.road);
      group.add(roadMesh);
      const snowOverlay = new THREE.Mesh(createSnowRoadGeometry(startZ), this.roadMaterials.snowOverlay);
      snowOverlay.name = 'snow-road-surface-treatment';
      snowOverlay.visible = false;
      snowOverlay.frustumCulled = false;
      group.add(snowOverlay);
      const detailGroup = new THREE.Group();
      group.add(detailGroup);
      const shoulder = new THREE.Mesh(createPairedRoadsideGeometry(startZ, 11.6, 1.5, 0.34, 0.02), this.roadMaterials.shoulder);
      const strips = new THREE.InstancedMesh(this.roadDetailGeometries.strip, this.roadMaterials.strip, 24);
      const edge = new THREE.Mesh(createPairedRoadsideGeometry(startZ, 9.8, 0.16, 0.05, 0.2), this.roadMaterials.edge);
      const barrier = new THREE.Mesh(createPairedRoadsideGeometry(startZ, C.BARRIER_CENTER, C.BARRIER_THICKNESS, 0.24, 1.02), this.roadMaterials.barrier);
      const barrierPosts = new THREE.InstancedMesh(this.roadDetailGeometries.post, this.roadMaterials.post, 24);
      const dashes = new THREE.InstancedMesh(this.roadDetailGeometries.dash, this.roadMaterials.dash, 24);
      detailGroup.add(shoulder, edge, barrier, strips, barrierPosts, dashes);
      // Keep culling disabled for recycled curved segments; see regression coverage.
      const roadMeshes = [roadMesh, snowOverlay, shoulder, edge, barrier, strips, barrierPosts, dashes];
      for (const mesh of roadMeshes) mesh.frustumCulled = false;
      this.scene.add(group);
      this.segments.push({
        group, detailGroup, terrain, roadMesh, snowOverlay, shoulder, edge, barrier, strips, barrierPosts, dashes,
        start: startZ, geometryStart: startZ, terrainGeometryStart: Number.NaN, detailsInitialized: false
      });
    }
  }

  clearStartApron() {
    if (!this.startApronGroup) return;
    this.scene.remove(this.startApronGroup);
    for (const geometry of this.startApronGroup.userData.ownedGeometries || []) geometry.dispose();
    this.startApronGroup = null;
    this.startApronSnowOverlay = null;
  }

  refreshStartApron() {
    this.clearStartApron();
    if (!this.routeSession || !this.roadMaterials?.road || !this.roadDetailGeometries?.dash) return;

    const frame = sampleRoadFrame(0, {});
    const halfWidth = roadCrossSectionProfile.roadWidth / 2;
    const halfThickness = roadCrossSectionProfile.surfaceThickness / 2;
    const basis = new THREE.Matrix4().makeBasis(
      new THREE.Vector3(frame.lateralX, frame.lateralY, frame.lateralZ),
      new THREE.Vector3(frame.upX, frame.upY, frame.upZ),
      new THREE.Vector3(frame.tangentX, frame.tangentY, frame.tangentZ)
    );
    const pointAt = (station, lateral, vertical) => {
      const point = sampleRoadSurfacePoint(0, lateral, vertical, {});
      point.x += frame.tangentX * station;
      point.y += frame.tangentY * station;
      point.z += frame.tangentZ * station;
      return point;
    };

    const positions = new Float32Array((START_APRON_ROWS + 1) * 2 * 3);
    const uvs = new Float32Array((START_APRON_ROWS + 1) * 2 * 2);
    const indices = [];
    for (let row = 0; row <= START_APRON_ROWS; row++) {
      const station = -START_APRON_LENGTH + START_APRON_LENGTH * row / START_APRON_ROWS;
      for (let side = 0; side < 2; side++) {
        const lateral = side ? halfWidth : -halfWidth;
        const point = pointAt(station, lateral, halfThickness);
        const vertex = row * 2 + side;
        positions.set([point.x, point.y, point.z], vertex * 3);
        uvs.set([side, (station + START_APRON_LENGTH) / 20], vertex * 2);
      }
      if (row === START_APRON_ROWS) continue;
      const first = row * 2;
      const next = (row + 1) * 2;
      indices.push(first, next, first + 1, first + 1, next, next + 1);
    }

    const roadGeometry = new THREE.BufferGeometry();
    roadGeometry.setAttribute('position', new THREE.BufferAttribute(positions, 3));
    roadGeometry.setAttribute('uv', new THREE.BufferAttribute(uvs, 2));
    roadGeometry.setIndex(indices);
    roadGeometry.computeVertexNormals();
    const group = new THREE.Group();
    group.name = 'route-start-road-apron';
    const roadMesh = new THREE.Mesh(roadGeometry, this.roadMaterials.road);
    roadMesh.name = 'route-start-road-apron-surface';
    roadMesh.frustumCulled = false;
    group.add(roadMesh);
    const snowOverlay = new THREE.Mesh(roadGeometry, this.roadMaterials.snowOverlay);
    snowOverlay.name = 'route-start-snow-road-surface-treatment';
    snowOverlay.visible = this.theme === 4;
    snowOverlay.frustumCulled = false;
    group.add(snowOverlay);
    this.startApronSnowOverlay = snowOverlay;

    const dashStations = [];
    for (let station = -START_APRON_LENGTH + 8; station <= -16; station += 16) {
      dashStations.push(station);
    }
    const laneOffsets = [-4.75, 0, 4.75];
    const dashes = new THREE.InstancedMesh(
      this.roadDetailGeometries.dash, this.roadMaterials.dash,
      dashStations.length * laneOffsets.length
    );
    const dummy = new THREE.Object3D();
    let dashIndex = 0;
    for (const station of dashStations) {
      for (const lateral of laneOffsets) {
        const point = pointAt(station, lateral, halfThickness + 0.04);
        dummy.position.set(point.x, point.y, point.z);
        dummy.quaternion.setFromRotationMatrix(basis);
        dummy.scale.set(1, 1, 1);
        dummy.updateMatrix();
        dashes.setMatrixAt(dashIndex++, dummy.matrix);
      }
    }
    dashes.instanceMatrix.needsUpdate = true;
    dashes.frustumCulled = false;
    group.add(dashes);

    const edgeGeometry = new THREE.BoxGeometry(0.16, 0.05, START_APRON_LENGTH);
    const edges = new THREE.InstancedMesh(edgeGeometry, this.roadMaterials.edge, 2);
    for (let index = 0; index < 2; index++) {
      const lateral = index ? halfWidth : -halfWidth;
      const point = pointAt(-START_APRON_LENGTH / 2, lateral, halfThickness + 0.2);
      dummy.position.set(point.x, point.y, point.z);
      dummy.quaternion.setFromRotationMatrix(basis);
      dummy.scale.set(1, 1, 1);
      dummy.updateMatrix();
      edges.setMatrixAt(index, dummy.matrix);
    }
    edges.instanceMatrix.needsUpdate = true;
    edges.frustumCulled = false;
    group.add(edges);

    group.userData.startStation = -START_APRON_LENGTH;
    group.userData.endStation = 0;
    group.userData.ownedGeometries = [roadGeometry, edgeGeometry];
    this.scene.add(group);
    this.startApronGroup = group;
  }

  setRouteSession(session = null) {
    if (session !== null && (typeof session.sampleRoadSurface !== 'function' ||
        typeof session.sampleTerrainField !== 'function')) {
      throw new TypeError('Track route session must expose road surface and terrain field sampling.');
    }
    if (session === this.routeSession) return this;
    this.routeSession = session;
    this.refreshStartApron();
    this.environmentScenery?.setRouteSession(session);
    // Route-session installation is followed immediately by Track.reset().
    // Do not align old pooled scenery against a new session's frame window:
    // stale stations may lie outside that window (notably Cup heat 2/3).
    for (const segment of this.segments) segment.terrainGeometryStart = Number.NaN;
    return this;
  }

  updateRoadRelativeTerrainSegment(segment) {
    if (!segment.terrain || !this.routeSession) return;
    const previousGeometry = segment.terrain.geometry;
    segment.terrain.geometry = createRoadRelativeTerrainGeometry({
      routeSession: this.routeSession,
      startStation: segment.start,
      segmentLength: C.SEGMENT_LENGTH
    });
    previousGeometry?.dispose();
    segment.terrainGeometryStart = segment.start;
    segment.terrain.visible = true;
  }

  isForestMountainTerrainActive() {
    const terrainBlend = Number.isFinite(this.forestTerrainBlend)
      ? this.forestTerrainBlend : this.theme === 2 ? 1 : 0;
    return terrainBlend > 0.001 && (Boolean(getActiveRoadPatternPath()) || Boolean(getBumpJumpMountainPath()));
  }

  updateForestTerrainSegment(segment) {
    if (!segment.terrain) return;
    const centerZ = segment.start + C.SEGMENT_LENGTH / 2;
    const centerX = roadX(centerZ);
    const centerY = roadY(centerZ);
    const previousGeometry = segment.terrain.geometry;
    segment.terrain.geometry = createForestTerrainGeometry({
      startZ: segment.start,
      segmentLength: C.SEGMENT_LENGTH,
      centerX,
      centerY,
      roadXAt: roadX,
      roadYAt: roadY,
      surfaceHalfThickness: C.SURFACE_HALF_THICKNESS
    });
    previousGeometry?.dispose();
    segment.terrainGeometryStart = segment.start;
    segment.terrain.visible = true;
  }

  updateGround() {
    const roadRelativeTerrainActive = Boolean(this.routeSession);
    const terrainBlend = roadRelativeTerrainActive
      ? 1 : THREE.MathUtils.clamp(this.forestTerrainBlend || 0, 0, 1);
    const terrainActive = roadRelativeTerrainActive || this.isForestMountainTerrainActive();
    // Route-relative terrain is authoritative in Cup/Endless; the legacy plane must not intersect it.
    this.ground.visible = !roadRelativeTerrainActive && terrainBlend < 0.999;
    const terrainMaterial = this.roadMaterials?.terrain;
    if (terrainMaterial) {
      const transparent = terrainBlend < 0.999;
      const depthWrite = terrainBlend >= 0.999;
      if (terrainMaterial.transparent !== transparent || terrainMaterial.depthWrite !== depthWrite) {
        terrainMaterial.needsUpdate = true;
      }
      terrainMaterial.opacity = terrainBlend;
      terrainMaterial.transparent = transparent;
      terrainMaterial.depthWrite = depthWrite;
    }
    if (terrainActive) {
      for (const segment of this.segments) {
        if (roadRelativeTerrainActive) {
          if (segment.terrainGeometryStart !== segment.start ||
              segment.terrain.geometry?.userData?.roadRelativeTerrain !== true) {
            this.updateRoadRelativeTerrainSegment(segment);
          } else {
            segment.terrain.visible = true;
          }
        } else if (segment.terrainGeometryStart !== segment.start) {
          this.updateForestTerrainSegment(segment);
        } else {
          segment.terrain.visible = true;
        }
      }
    } else {
      for (const segment of this.segments) if (segment.terrain) segment.terrain.visible = false;
    }
    const positions = this.ground.geometry.attributes.position;
    const coastBlend = THREE.MathUtils.clamp(this.coastGroundBlend || 0, 0, 1);
    const groundOriginX = roadX(this.distance);
    const shoreOffset = C.BARRIER_CENTER + C.BARRIER_THICKNESS / 2 + 0.12;
    for (let i = 0; i < positions.count; i++) {
      const worldZ = this.distance + 500 + positions.getZ(i);
      positions.setY(i, groundY(worldZ));
      if (this.groundBaseX[i] < 0 && coastBlend > 0.001) {
        const yaw = Math.atan2(roadX(worldZ + 3) - roadX(worldZ - 3), 6);
        const coastEdgeX = roadX(worldZ) - Math.cos(yaw) * shoreOffset;
        positions.setX(i, THREE.MathUtils.lerp(
          this.groundBaseX[i], coastEdgeX - groundOriginX, coastBlend
        ));
      } else {
        positions.setX(i, this.groundBaseX[i]);
      }
    }
    positions.needsUpdate = true;
    this.ground.geometry.computeVertexNormals();
    this.ground.position.set(groundOriginX, 0, this.distance + 500);
  }

  updateHorizonAnchor(distance) {
    const frame = sampleRoadFrame(distance, ROAD_FRAME_SCRATCH);
    // Keep the horizon at its full route-relative distance so the player
    // cannot drive through it. Apply parallax to orientation only: distant
    // coastlines and skylines lag the road's turn without losing their depth.
    const HORIZON_HEADING_PARALLAX = 0.30;
    const HORIZON_ELEVATION_PARALLAX = 0.08;
    this.horizon.position.set(frame.x, frame.y * HORIZON_ELEVATION_PARALLAX, frame.z);
    const routeHeading = Math.atan2(frame.tangentX, frame.tangentZ);
    this.horizon.quaternion.setFromAxisAngle(
      this.frameUp.set(0, 1, 0),
      routeHeading * HORIZON_HEADING_PARALLAX
    );
  }

  buildGate() {
    this.gate = new THREE.Group();
    const glow = new THREE.MeshStandardMaterial({ color: 0x51f2e7, emissive: 0x25d9ca, emissiveIntensity: 2 });
    const post = new THREE.BoxGeometry(0.65, 12, 0.65);
    for (const x of [-10, 10]) {
      const mesh = new THREE.Mesh(post, glow);
      mesh.position.set(x, 6, 0);
      this.gate.add(mesh);
    }
    const top = new THREE.Mesh(new THREE.BoxGeometry(22, 0.65, 0.65), glow);
    top.position.y = 12;
    this.gate.add(top);
    const label = new THREE.Mesh(new THREE.BoxGeometry(8, 1.2, 0.5), new THREE.MeshBasicMaterial({ color: 0xffffff }));
    label.position.y = 14;
    this.gate.add(label);
    this.scene.add(this.gate);
  }

  prepareEnvironments(indices, options = {}) {
    return this.environmentScenery.prepareEnvironments(indices, options);
  }

  prepareBackgroundEnvironments() {
    return this.environmentScenery.prepareBackgroundEnvironments();
  }

  pauseBackgroundPreparation() {
    this.environmentScenery.pauseBackgroundPreparation();
  }

  resumeBackgroundPreparation() {
    return this.environmentScenery.resumeBackgroundPreparation();
  }

  setFixedEnvironment(index = null) {
    if (index === null) {
      this.fixedEnvironmentIndex = null;
      return;
    }
    if (!Number.isInteger(index) || index < 0 || index >= CONFIG.ENVIRONMENTS.length) {
      throw new RangeError('Invalid fixed environment index');
    }
    this.fixedEnvironmentIndex = index;
  }

  applyTheme(index) {
    if (index === this.theme) return;
    this.theme = index;
    const theme = CONFIG.ENVIRONMENTS[index];
    this.forestTerrainBlend = index === 2 ? 1 : 0;
    this.coastGroundBlend = index === 0 ? 1 : 0;
    this.scene.fog.color.set(theme.fog);
    const gradient = this.skyCtx.createLinearGradient(0, 0, 0, 256);
    gradient.addColorStop(0, theme.sky);
    gradient.addColorStop(0.62, theme.horizon);
    gradient.addColorStop(1, theme.horizon);
    this.skyCtx.fillStyle = gradient;
    this.skyCtx.fillRect(0, 0, 2, 256);
    this.skyTexture.needsUpdate = true;
    this.ground.material.color.set(theme.ground);
    for (const segment of this.segments) segment.roadMesh.material.color.set(theme.road);
    for (const segment of this.segments) segment.snowOverlay.visible = index === 4 && segment.roadMesh.visible;
    if (this.startApronSnowOverlay) {
      this.startApronSnowOverlay.visible = index === 4;
      this.startApronSnowOverlay.material.opacity = 0.86;
    }
    this.environmentScenery?.setEnvironment(index, this.distance);
    this.updateHorizonAnchor(this.distance);
    if (this.isForestMountainTerrainActive()) this.environmentScenery?.refreshRoadAlignment();
  }

  applyGeographicTransition(fromIndex, toIndex, progress, weatherMotion = null) {
    const from = CONFIG.ENVIRONMENTS[fromIndex];
    const to = CONFIG.ENVIRONMENTS[toIndex];
    const blendColor = (a, b) => this.transitionColorA.set(a).lerp(this.transitionColorB.set(b), progress);
    const sky = blendColor(from.sky, to.sky);
    const horizon = blendColor(from.horizon, to.horizon);
    const gradient = this.skyCtx.createLinearGradient(0, 0, 0, 256);
    gradient.addColorStop(0, sky.getStyle());
    gradient.addColorStop(0.62, horizon.getStyle());
    gradient.addColorStop(1, horizon.getStyle());
    this.skyCtx.fillStyle = gradient;
    this.skyCtx.fillRect(0, 0, 2, 256);
    this.skyTexture.needsUpdate = true;
    this.scene.fog.color.copy(blendColor(from.fog, to.fog));
    const roadColor = blendColor(from.road, to.road);
    for (const segment of this.segments) {
      segment.roadMesh.material.color.copy(roadColor);
      const snowWeight = fromIndex === 4 ? 1 - progress : 0;
      const incomingSnowWeight = toIndex === 4 ? progress : 0;
      const snowWeightTotal = Math.max(snowWeight, incomingSnowWeight);
      segment.snowOverlay.visible = snowWeightTotal > 0.001 && segment.roadMesh.visible;
      segment.snowOverlay.material.opacity = 0.86 * snowWeightTotal;
    }
    if (this.startApronSnowOverlay) {
      const snowWeight = fromIndex === 4 ? 1 - progress : 0;
      const incomingSnowWeight = toIndex === 4 ? progress : 0;
      const snowWeightTotal = Math.max(snowWeight, incomingSnowWeight);
      this.startApronSnowOverlay.visible = snowWeightTotal > 0.001;
      this.startApronSnowOverlay.material.opacity = 0.86 * snowWeightTotal;
    }
    this.theme = toIndex;
    this.environmentScenery?.setGeographicTransition(fromIndex, toIndex, progress, this.distance, weatherMotion);
    this.updateHorizonAnchor(this.distance);
  }

  setNextMarker(mile) {
    this.nextMarkerZ = mile * CONFIG.GAME.MARKER_INTERVAL * CONFIG.GAME.GAME_UNITS_PER_MILE;
  }

  setBumpJumpRoadZones(zones = []) {
    this.bumpJumpRoadZones = [...zones].sort((a, b) => a.warningZ - b.warningZ);
    setBumpJumpRoadPathZones(this.bumpJumpRoadZones);
  }

  clearBumpJumpRoadZones() {
    if (!this.bumpJumpRoadZones.length) return;
    this.setBumpJumpRoadZones([]);
  }

  updateBumpJumpRoadPieceVisibility(segment) {
    const start = segment.start;
    const end = start + C.SEGMENT_LENGTH;
    const intersectsRanges = (zone, names) => names.some(name =>
      (zone[name] || []).some(range => {
        const rangeStart = zone.warningZ + range.start;
        const rangeEnd = zone.warningZ + range.end;
        return start < rangeEnd && end > rangeStart;
      })
    );
    const replaced = this.bumpJumpRoadZones.some(zone =>
      zone.replaceRoadSurface === true &&
      start >= zone.warningZ - 1e-5 && end <= zone.zoneEndZ + 1e-5
    );
    const changedSurface = this.bumpJumpRoadZones.some(zone =>
      intersectsRanges(zone, ['openRoadRanges', 'replaceSurfaceRanges'])
    );
    const removeRails = this.bumpJumpRoadZones.some(zone =>
      intersectsRanges(zone, ['openEdgeRanges', 'replaceSurfaceRanges'])
    );
    segment.roadMesh.visible = !replaced;
    if (segment.snowOverlay) segment.snowOverlay.visible = this.theme === 4 && !replaced;
    // The geometry itself contains precise 4-unit cutouts. Hide markings and
    // roadside hardware on affected recycled segments so they do not cross
    // bridge decks or open gaps.
    segment.edge.visible = !changedSurface;
    segment.dashes.visible = !changedSurface;
    // Shoulder slabs and red/white rumble strips are road-edge details too.
    // They must not float above water or across a narrow replacement deck.
    segment.shoulder.visible = !changedSurface;
    segment.strips.visible = !changedSurface;
    segment.barrier.visible = !removeRails;
    segment.barrierPosts.visible = !removeRails;
  }

  reset(distance = 0) {
    this.distance = distance;
    const total = C.SEGMENT_COUNT * C.SEGMENT_LENGTH;
    const cycleStart = Math.floor(distance / total) * total;
    for (let i = 0; i < this.segments.length; i++) {
      this.segments[i].start = cycleStart + i * C.SEGMENT_LENGTH;
      // A new mode/heat may have activated a different road-coordinate provider.
      // Force every recycled mesh to rebuild from the active path, even at z=0.
      this.segments[i].geometryStart = Number.NaN;
      this.segments[i].terrainGeometryStart = Number.NaN;
    }

    // Re-seed the scenery ring around the new heat's start distance. Track.update()
    // only advances segments and props, so a new heat must explicitly rewind them.
    this.theme = -1;
    const mile = Math.floor(distance / CONFIG.GAME.GAME_UNITS_PER_MILE);
    const environmentIndex = this.fixedEnvironmentIndex ??
      (Math.floor(mile / 3) % CONFIG.ENVIRONMENTS.length);
    this.environmentScenery.reset(distance, environmentIndex);
    this.applyTheme(environmentIndex);
    // reset() has already rebuilt scenery placement for the active provider and
    // forces every segment mesh below to rebuild. Mark these revisions current
    // so update() does not immediately perform a second full scenery alignment.
    this.roadPathVersion = getBumpJumpRoadPathVersion();
    this.roadFrameVersion = sharedRoadFrameSampler.geometryVersion;
    this.roadCrossSectionVersion = roadCrossSectionVersion;
    this.update(distance);
  }

  update(distance, weatherMotion = null) {
    this.distance = distance;
    const total = C.SEGMENT_COUNT * C.SEGMENT_LENGTH;
    const roadPathChanged = this.roadPathVersion !== getBumpJumpRoadPathVersion();
    const roadFrameChanged = this.roadFrameVersion !== sharedRoadFrameSampler.geometryVersion;
    const crossSectionChanged = this.roadCrossSectionVersion !== roadCrossSectionVersion;
    if (roadPathChanged || roadFrameChanged || crossSectionChanged) {
      for (const segment of this.segments) {
        segment.geometryStart = Number.NaN;
        segment.terrainGeometryStart = Number.NaN;
      }
      this.roadPathVersion = getBumpJumpRoadPathVersion();
      this.roadFrameVersion = sharedRoadFrameSampler.geometryVersion;
      this.roadCrossSectionVersion = roadCrossSectionVersion;
      this.environmentScenery?.refreshRoadAlignment();
    }
    for (const segment of this.segments) {
      while (segment.start + C.SEGMENT_LENGTH < distance - C.SEGMENT_LENGTH) segment.start += total;
      // Track the start used to build the actual geometry, not just the value
      // assigned by reset(). This catches resets that move start before update().
      const segmentGeometryChanged = segment.start !== segment.geometryStart;
      if (segmentGeometryChanged) {
        const previousGeometry = segment.roadMesh.geometry;
        segment.roadMesh.geometry = createRoadGeometry(segment.start);
        previousGeometry.dispose();
        const previousSnowGeometry = segment.snowOverlay.geometry;
        segment.snowOverlay.geometry = createSnowRoadGeometry(segment.start);
        previousSnowGeometry.dispose();
        segment.geometryStart = segment.start;
      }
      const z = segment.start + C.SEGMENT_LENGTH / 2;
      const centerFrame = sampleRoadFrame(z, ROAD_FRAME_SCRATCH);
      const centerX = centerFrame.x, centerY = centerFrame.y, centerZ = centerFrame.z;
      segment.group.position.set(centerX, centerY, centerZ);
      segment.group.rotation.set(0, 0, 0);
      this.updateBumpJumpRoadPieceVisibility(segment);
      if (segmentGeometryChanged) {
        for (const [mesh, offsetX, width, height, offsetY] of [
          [segment.shoulder, 11.6, 1.5, 0.34, 0.02],
          [segment.edge, 9.8, 0.16, 0.05, 0.2],
          [segment.barrier, C.BARRIER_CENTER, C.BARRIER_THICKNESS, 0.24, 1.02]
        ]) {
          const oldGeometry = mesh.geometry;
          mesh.geometry = createPairedRoadsideGeometry(segment.start, offsetX, width, height, offsetY);
          oldGeometry.dispose();
        }
      }
      // Instance bounds must be computed only after their transforms are populated.
      // Recompute on first setup and when a recycled segment receives new transforms.
      if (segmentGeometryChanged || !segment.detailsInitialized) {
        let index = 0;
        for (const sign of [-1, 1]) {
          for (let j = 0; j < 12; j++) {
            const worldZ = segment.start + C.SEGMENT_LENGTH / 2 - 60 + j * 10;
            setRoadAlignedInstance.call(this, segment.strips, index, worldZ, centerX, centerY, centerZ, sign * 11.6, 0.22);
            segment.strips.setColorAt(index, new THREE.Color(j % 2 ? 0xf5eee0 : 0xf04e64));
            index++;
          }
        }
        segment.strips.instanceMatrix.needsUpdate = true;
        if (segment.strips.instanceColor) segment.strips.instanceColor.needsUpdate = true;

        index = 0;
        for (const sign of [-1, 1]) {
          for (let j = 0; j < 12; j++) {
            const worldZ = segment.start + C.SEGMENT_LENGTH / 2 - 55 + j * 10;
            setRoadAlignedInstance.call(this, segment.barrierPosts, index++, worldZ, centerX, centerY, centerZ, sign * C.BARRIER_CENTER, 0.68);
          }
        }
        segment.barrierPosts.instanceMatrix.needsUpdate = true;

        index = 0;
        for (const laneOffset of [-4.75, 0, 4.75]) {
          for (let j = 0; j < 8; j++) {
            const worldZ = segment.start + C.SEGMENT_LENGTH / 2 - 53 + j * 16;
            setRoadAlignedInstance.call(this, segment.dashes, index++, worldZ, centerX, centerY, centerZ, laneOffset, 0.2);
          }
        }
        segment.dashes.instanceMatrix.needsUpdate = true;

        segment.strips.computeBoundingSphere();
        segment.barrierPosts.computeBoundingSphere();
        segment.dashes.computeBoundingSphere();
        segment.detailsInitialized = true;
      }
    }
    this.updateHorizonAnchor(distance);
    // The route session is the single authority for environment journeys.
    // Cup schedules contain one fixed environment; Endless schedules repeat
    // all five environments and expose the active spatial corridor here.
    const journey = this.routeSession?.getEnvironmentBlendAt?.(distance, {}) ?? null;
    const hasGeographicJourney = Boolean(journey &&
      journey.fromEnvironmentIndex !== journey.toEnvironmentIndex);
    const environmentIndex = hasGeographicJourney
      ? journey.toEnvironmentIndex
      : journey?.fromEnvironmentIndex ?? this.fixedEnvironmentIndex ?? this.theme;
    if (hasGeographicJourney) {
      this.applyGeographicTransition(
        journey.fromEnvironmentIndex,
        journey.toEnvironmentIndex,
        journey.blend,
        weatherMotion
      );
    } else {
      this.environmentScenery?.clearTransition();
      this.applyTheme(environmentIndex);
      for (const segment of this.segments) {
        segment.snowOverlay.material.opacity = 0.86;
      }
    }
    this.updateGround();
    this.environmentScenery.update(
      distance, environmentIndex, weatherMotion?.deltaSeconds ?? 1 / 60, weatherMotion
    );
    const gateFrame = sampleRoadFrame(this.nextMarkerZ, ROAD_FRAME_SCRATCH);
    if (isBumpJumpRoadFrameActive()) {
      const angle = Math.atan2(roadX(this.nextMarkerZ + 1) - roadX(this.nextMarkerZ - 1), 2);
      const pitch = -Math.atan2(roadY(this.nextMarkerZ + 1) - roadY(this.nextMarkerZ - 1), 2);
      this.frameEuler.set(pitch, angle, 0, 'YXZ');
      this.frameQuaternion.setFromEuler(this.frameEuler);
      this.gate.position.set(roadX(this.nextMarkerZ), roadY(this.nextMarkerZ) + C.SURFACE_HALF_THICKNESS, this.nextMarkerZ);
    } else {
      this.frameLateral.set(gateFrame.lateralX, gateFrame.lateralY, gateFrame.lateralZ);
      this.frameUp.set(gateFrame.upX, gateFrame.upY, gateFrame.upZ);
      this.frameTangent.set(gateFrame.tangentX, gateFrame.tangentY, gateFrame.tangentZ);
      this.frameMatrix.makeBasis(this.frameLateral, this.frameUp, this.frameTangent);
      this.frameQuaternion.setFromRotationMatrix(this.frameMatrix);
      this.gate.position.set(
        gateFrame.x + gateFrame.upX * roadCrossSectionProfile.surfaceThickness / 2,
        gateFrame.y + gateFrame.upY * roadCrossSectionProfile.surfaceThickness / 2,
        gateFrame.z + gateFrame.upZ * roadCrossSectionProfile.surfaceThickness / 2
      );
    }
    this.gate.quaternion.copy(this.frameQuaternion);
  }
}
