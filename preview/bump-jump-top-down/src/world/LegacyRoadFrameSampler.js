/**
 * Compatibility frame for the pre-geographic road path.
 * Keeps world-Y vertical offsets and the existing X/Z lateral convention.
 * Use only for Bump & Jump until that mode receives a separately approved migration.
 */
const clamp = (value, min, max) => Math.max(min, Math.min(max, value));

export class LegacyRoadFrameSampler {
  constructor(samplePosition, { sampleStep = 2 } = {}) {
    if (typeof samplePosition !== 'function') throw new TypeError('LegacyRoadFrameSampler requires a position sampling function.');
    if (!Number.isFinite(sampleStep) || sampleStep <= 0) throw new RangeError('LegacyRoadFrameSampler sampleStep must be positive and finite.');
    this.samplePosition = samplePosition;
    this.sampleStep = sampleStep;
    this.center = { x: 0, y: 0, z: 0 };
    this.before = { x: 0, y: 0, z: 0 };
    this.after = { x: 0, y: 0, z: 0 };
    this.frameScratch = {
      distance: 0, x: 0, y: 0, z: 0,
      tangentX: 0, tangentY: 0, tangentZ: 1,
      lateralX: 1, lateralY: 0, lateralZ: 0,
      normalX: 1, normalY: 0, normalZ: 0,
      upX: 0, upY: 1, upZ: 0,
      heading: 0, grade: 0, curvature: 0,
      horizontalCurvature: 0, verticalCurvature: 0, spatialCurvature: 0,
      bankRadians: 0, curvatureDerivative: 0, frameMode: 'legacy-planar-bump-jump'
    };
  }

  readPosition(distance, out) {
    this.samplePosition(Math.max(0, distance), out);
    if (!Number.isFinite(out.x) || !Number.isFinite(out.y) || !Number.isFinite(out.z)) {
      throw new TypeError('Legacy route samples must provide finite world x, y and z coordinates.');
    }
    return out;
  }

  sample(distance, out = this.frameScratch) {
    if (!Number.isFinite(distance)) throw new TypeError('Legacy road frame sampling requires finite route distance.');
    const station = Math.max(0, distance);
    const beforeStation = Math.max(0, station - this.sampleStep);
    const afterStation = station + this.sampleStep;
    this.readPosition(station, this.center);
    this.readPosition(beforeStation, this.before);
    this.readPosition(afterStation, this.after);
    const dx = this.after.x - this.before.x;
    const dz = this.after.z - this.before.z;
    const horizontalLength = Math.hypot(dx, dz) || 1;
    const tangentX = dx / horizontalLength;
    const tangentZ = dz / horizontalLength;
    const normalX = tangentZ;
    const normalZ = -tangentX;
    const stationSpan = Math.max(1e-9, afterStation - beforeStation);
    const grade = (this.after.y - this.before.y) / stationSpan;
    const heading = Math.atan2(tangentX, tangentZ);
    const beforeDx = this.center.x - this.before.x;
    const beforeDz = this.center.z - this.before.z;
    const afterDx = this.after.x - this.center.x;
    const afterDz = this.after.z - this.center.z;
    const headingBefore = Math.hypot(beforeDx, beforeDz) > 1e-9
      ? Math.atan2(beforeDx, beforeDz)
      : Math.atan2(afterDx, afterDz);
    const headingAfter = Math.hypot(afterDx, afterDz) > 1e-9
      ? Math.atan2(afterDx, afterDz)
      : headingBefore;
    const headingDelta = Math.atan2(
      Math.sin(headingAfter - headingBefore),
      Math.cos(headingAfter - headingBefore)
    );
    const curvature = headingDelta / Math.max(this.sampleStep, stationSpan * 0.5);

    out.distance = station;
    out.pathDistance = station;
    out.x = this.center.x;
    out.y = this.center.y;
    out.z = this.center.z;
    out.tangentX = tangentX;
    out.tangentY = 0;
    out.tangentZ = tangentZ;
    out.lateralX = normalX;
    out.lateralY = 0;
    out.lateralZ = normalZ;
    out.normalX = normalX;
    out.normalY = 0;
    out.normalZ = normalZ;
    out.upX = 0;
    out.upY = 1;
    out.upZ = 0;
    out.heading = heading;
    out.grade = grade;
    out.curvature = curvature;
    out.horizontalCurvature = curvature;
    out.verticalCurvature = 0;
    out.spatialCurvature = curvature;
    out.curvatureDerivative = 0;
    out.bankRadians = 0;
    out.frameMode = 'legacy-planar-bump-jump';
    return out;
  }

  pointAt(distance, lateral = 0, vertical = 0, out = {}) {
    if (!Number.isFinite(lateral) || !Number.isFinite(vertical)) {
      throw new TypeError('Legacy road point offsets must be finite.');
    }
    const frame = this.sample(distance, this.frameScratch);
    out.x = frame.x + frame.normalX * lateral;
    out.y = frame.y + vertical;
    out.z = frame.z + frame.normalZ * lateral;
    return out;
  }
}
