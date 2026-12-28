/**
 * Renderer-independent road-aligned coordinate frame derived from route samples.
 * Providers supply world-space centerline positions; this class derives tangent,
 * lateral normal, grade, heading and curvature for road-attached content.
 */
export class RoadFrameSampler {
  constructor(samplePosition, { sampleStep = 2 } = {}) {
    if (typeof samplePosition !== 'function') throw new TypeError('RoadFrameSampler requires a position sampling function.');
    if (!Number.isFinite(sampleStep) || sampleStep <= 0) throw new RangeError('RoadFrameSampler sampleStep must be positive and finite.');
    this.samplePosition = samplePosition;
    this.sampleStep = sampleStep;
    this.center = { x: 0, y: 0, z: 0 };
    this.before = { x: 0, y: 0, z: 0 };
    this.after = { x: 0, y: 0, z: 0 };
    this.frameScratch = {
      distance: 0, x: 0, y: 0, z: 0,
      tangentX: 0, tangentZ: 1, normalX: 1, normalZ: 0,
      heading: 0, grade: 0, curvature: 0
    };
  }

  readPosition(distance, out) {
    this.samplePosition(distance, out);
    if (![out.x, out.y, out.z].every(Number.isFinite)) {
      throw new TypeError('Route position samples must provide finite world x, y and z coordinates.');
    }
    return out;
  }

  sample(distance, out = this.frameScratch) {
    if (!Number.isFinite(distance)) throw new TypeError('Road frame sampling requires finite route distance.');
    const station = Math.max(0, distance);
    const beforeStation = Math.max(0, station - this.sampleStep);
    const afterStation = station + this.sampleStep;
    this.readPosition(station, this.center);
    this.readPosition(beforeStation, this.before);
    this.readPosition(afterStation, this.after);

    const dx = this.after.x - this.before.x;
    const dz = this.after.z - this.before.z;
    const tangentLength = Math.hypot(dx, dz);
    const tangentX = tangentLength > 1e-9 ? dx / tangentLength : 0;
    const tangentZ = tangentLength > 1e-9 ? dz / tangentLength : 1;
    const headingBefore = beforeStation < station
      ? Math.atan2(this.center.x - this.before.x, this.center.z - this.before.z)
      : Math.atan2(this.after.x - this.center.x, this.after.z - this.center.z);
    const headingAfter = Math.atan2(this.after.x - this.center.x, this.after.z - this.center.z);
    const headingDelta = Math.atan2(Math.sin(headingAfter - headingBefore), Math.cos(headingAfter - headingBefore));
    const stationSpan = Math.max(1e-9, afterStation - beforeStation);

    out.distance = station;
    out.x = this.center.x;
    out.y = this.center.y;
    out.z = this.center.z;
    out.tangentX = tangentX;
    out.tangentZ = tangentZ;
    out.normalX = tangentZ;
    out.normalZ = -tangentX;
    out.heading = Math.atan2(tangentX, tangentZ);
    out.grade = (this.after.y - this.before.y) / stationSpan;
    out.curvature = headingDelta / Math.max(this.sampleStep, stationSpan * 0.5);
    return out;
  }

  pointAt(distance, lateral = 0, vertical = 0, out = {}) {
    if (!Number.isFinite(lateral) || !Number.isFinite(vertical)) throw new TypeError('Road point offsets must be finite.');
    const frame = this.sample(distance, this.frameScratch);
    out.x = frame.x + frame.normalX * lateral;
    out.y = frame.y + vertical;
    out.z = frame.z + frame.normalZ * lateral;
    return out;
  }
}
