/**
 * Renderer-independent 3D road frame derived from route-station samples.
 * Providers map route station to world-space centerline position and may supply
 * bankRadians. Route station is never inferred from world X/Y/Z.
 */
const clamp = (value, min, max) => Math.max(min, Math.min(max, value));
const positiveModulo = (value, modulus) => ((value % modulus) + modulus) % modulus;

export class RoadFrameSampler {
  constructor(samplePosition, { sampleStep = 2, loopLength = null, frameTable = null } = {}) {
    if (typeof samplePosition !== 'function') throw new TypeError('RoadFrameSampler requires a position sampling function.');
    if (!Number.isFinite(sampleStep) || sampleStep <= 0) throw new RangeError('RoadFrameSampler sampleStep must be positive and finite.');
    if (loopLength !== null && (!Number.isFinite(loopLength) || loopLength <= 0)) {
      throw new RangeError('RoadFrameSampler loopLength must be positive and finite when supplied.');
    }
    this.samplePosition = samplePosition;
    this.sampleStep = sampleStep;
    this.loopLength = loopLength;
    this.frameTable = null;
    this.version = 0;
    this.geometryVersion = 0;
    this.center = { x: 0, y: 0, z: 0, bankRadians: 0 };
    this.before = { x: 0, y: 0, z: 0, bankRadians: 0 };
    this.after = { x: 0, y: 0, z: 0, bankRadians: 0 };
    this.frameScratch = {
      distance: 0, x: 0, y: 0, z: 0,
      tangentX: 0, tangentY: 0, tangentZ: 1,
      lateralX: 1, lateralY: 0, lateralZ: 0,
      normalX: 1, normalY: 0, normalZ: 0,
      upX: 0, upY: 1, upZ: 0,
      heading: 0, grade: 0, curvature: 0,
      horizontalCurvature: 0, verticalCurvature: 0, spatialCurvature: 0,
      bankRadians: 0, curvatureDerivative: 0, frameMode: 'gravity-aligned-legacy-compatibility'
    };
    if (frameTable) this.setFrameTable(frameTable);
  }

  setFrameTable(frameTable = null, { preserveGeometry = false } = {}) {
    if (frameTable !== null && typeof frameTable.sample !== 'function') {
      throw new TypeError('RoadFrameSampler frameTable must expose sample(distance, out).');
    }
    if (frameTable === this.frameTable) return this;
    const canPreserveGeometry = preserveGeometry && this.frameTable !== null && frameTable !== null;
    this.frameTable = frameTable;
    this.loopLength = frameTable?.loopLength ?? null;
    this.version = (this.version + 1) >>> 0;
    if (!canPreserveGeometry) this.geometryVersion = (this.geometryVersion + 1) >>> 0;
    return this;
  }

  setLoopLength(loopLength = null) {
    if (this.frameTable) {
      throw new Error('Loop length is owned by the active RoadFrameTable; replace the table to change it.');
    }
    if (loopLength !== null && (!Number.isFinite(loopLength) || loopLength <= 0)) {
      throw new RangeError('RoadFrameSampler loopLength must be positive and finite when supplied.');
    }
    if (this.loopLength !== loopLength) {
      this.loopLength = loopLength;
      this.version = (this.version + 1) >>> 0;
      this.geometryVersion = (this.geometryVersion + 1) >>> 0;
    }
    return this;
  }

  readPosition(distance, out) {
    out.bankRadians = 0;
    const providerStation = this.loopLength === null
      ? Math.max(0, distance)
      : positiveModulo(distance, this.loopLength);
    this.samplePosition(providerStation, out);
    if (!Number.isFinite(out.x) || !Number.isFinite(out.y) || !Number.isFinite(out.z)) {
      throw new TypeError('Route position samples must provide finite world x, y and z coordinates.');
    }
    if (!Number.isFinite(out.bankRadians)) {
      throw new TypeError('Route position bankRadians must be finite when supplied.');
    }
    return out;
  }

  sample(distance, out = this.frameScratch) {
    if (!Number.isFinite(distance)) throw new TypeError('Road frame sampling requires finite route distance.');
    // The installed immutable table is authoritative for generated 3D routes.
    // Keep the finite-distance guard here so both table and compatibility paths
    // expose the same public contract.
    if (this.frameTable) return this.frameTable.sample(distance, out);
    const station = Math.max(0, distance);
    const beforeStation = this.loopLength === null
      ? Math.max(0, station - this.sampleStep)
      : station - this.sampleStep;
    const afterStation = station + this.sampleStep;
    this.readPosition(station, this.center);
    this.readPosition(beforeStation, this.before);
    this.readPosition(afterStation, this.after);

    const dx = this.after.x - this.before.x;
    const dy = this.after.y - this.before.y;
    const dz = this.after.z - this.before.z;
    const tangentLength = Math.hypot(dx, dy, dz);
    const tangentX = tangentLength > 1e-12 ? dx / tangentLength : 0;
    const tangentY = tangentLength > 1e-12 ? dy / tangentLength : 0;
    const tangentZ = tangentLength > 1e-12 ? dz / tangentLength : 1;
    const horizontalTangentLength = Math.hypot(tangentX, tangentZ);
    const heading = horizontalTangentLength > 1e-12
      ? Math.atan2(tangentX, tangentZ)
      : 0;

    const beforeDx = this.center.x - this.before.x;
    const beforeDy = this.center.y - this.before.y;
    const beforeDz = this.center.z - this.before.z;
    const afterDx = this.after.x - this.center.x;
    const afterDy = this.after.y - this.center.y;
    const afterDz = this.after.z - this.center.z;
    const beforeHorizontal = Math.hypot(beforeDx, beforeDz);
    const afterHorizontal = Math.hypot(afterDx, afterDz);
    const horizontalSpan = Math.hypot(dx, dz);
    const grade = horizontalSpan > 1e-9 ? dy / horizontalSpan : 0;
    const gradeBefore = beforeHorizontal > 1e-9 ? beforeDy / beforeHorizontal : grade;
    const gradeAfter = afterHorizontal > 1e-9 ? afterDy / afterHorizontal : grade;

    const headingBefore = beforeHorizontal > 1e-9
      ? Math.atan2(beforeDx, beforeDz)
      : Math.atan2(afterDx, afterDz);
    const headingAfter = afterHorizontal > 1e-9
      ? Math.atan2(afterDx, afterDz)
      : headingBefore;
    const headingDelta = Math.atan2(
      Math.sin(headingAfter - headingBefore),
      Math.cos(headingAfter - headingBefore)
    );
    const stationSpan = Math.max(1e-9, afterStation - beforeStation);
    const tangentSpan = Math.max(1e-9, stationSpan * 0.5);
    const horizontalCurvature = headingDelta / tangentSpan;
    const verticalCurvature = (gradeAfter - gradeBefore) / tangentSpan;

    const beforeLength = Math.hypot(beforeDx, beforeDy, beforeDz);
    const afterLength = Math.hypot(afterDx, afterDy, afterDz);
    const tangentBeforeX = beforeLength > 1e-12 ? beforeDx / beforeLength : tangentX;
    const tangentBeforeY = beforeLength > 1e-12 ? beforeDy / beforeLength : tangentY;
    const tangentBeforeZ = beforeLength > 1e-12 ? beforeDz / beforeLength : tangentZ;
    const tangentAfterX = afterLength > 1e-12 ? afterDx / afterLength : tangentX;
    const tangentAfterY = afterLength > 1e-12 ? afterDy / afterLength : tangentY;
    const tangentAfterZ = afterLength > 1e-12 ? afterDz / afterLength : tangentZ;
    const tangentDot = clamp(
      tangentBeforeX * tangentAfterX +
      tangentBeforeY * tangentAfterY +
      tangentBeforeZ * tangentAfterZ,
      -1,
      1
    );
    const spatialCurvature = Math.acos(tangentDot) / tangentSpan;

    // Gravity-aligned lateral/up basis before authored banking.
    const lateralLength = Math.hypot(tangentZ, tangentX);
    let lateralX = lateralLength > 1e-12 ? tangentZ / lateralLength : 1;
    let lateralY = 0;
    let lateralZ = lateralLength > 1e-12 ? -tangentX / lateralLength : 0;
    let upX = tangentY * lateralZ - tangentZ * lateralY;
    let upY = tangentZ * lateralX - tangentX * lateralZ;
    let upZ = tangentX * lateralY - tangentY * lateralX;
    const upLength = Math.hypot(upX, upY, upZ);
    if (upLength > 1e-12) {
      upX /= upLength; upY /= upLength; upZ /= upLength;
    } else {
      upX = 0; upY = 1; upZ = 0;
    }

    const bankRadians = this.center.bankRadians;
    const bankCos = Math.cos(bankRadians);
    const bankSin = Math.sin(bankRadians);
    const bankedLateralX = lateralX * bankCos + upX * bankSin;
    const bankedLateralY = lateralY * bankCos + upY * bankSin;
    const bankedLateralZ = lateralZ * bankCos + upZ * bankSin;
    const bankedUpX = upX * bankCos - lateralX * bankSin;
    const bankedUpY = upY * bankCos - lateralY * bankSin;
    const bankedUpZ = upZ * bankCos - lateralZ * bankSin;

    out.distance = station;
    out.pathDistance = this.loopLength === null ? station : positiveModulo(station, this.loopLength);
    out.x = this.center.x;
    out.y = this.center.y;
    out.z = this.center.z;
    out.tangentX = tangentX;
    out.tangentY = tangentY;
    out.tangentZ = tangentZ;
    out.lateralX = bankedLateralX;
    out.lateralY = bankedLateralY;
    out.lateralZ = bankedLateralZ;
    out.normalX = bankedLateralX;
    out.normalY = bankedLateralY;
    out.normalZ = bankedLateralZ;
    out.upX = bankedUpX;
    out.upY = bankedUpY;
    out.upZ = bankedUpZ;
    out.heading = heading;
    out.grade = grade;
    out.curvature = horizontalCurvature;
    out.horizontalCurvature = horizontalCurvature;
    out.verticalCurvature = verticalCurvature;
    out.spatialCurvature = spatialCurvature;
    out.bankRadians = bankRadians;
    out.frameMode = 'gravity-aligned-legacy-compatibility';
    return out;
  }

  pointAt(distance, lateral = 0, vertical = 0, out = {}) {
    if (!Number.isFinite(lateral) || !Number.isFinite(vertical)) {
      throw new TypeError('Road point offsets must be finite.');
    }
    const frame = this.sample(distance, this.frameScratch);
    out.x = frame.x + frame.lateralX * lateral + frame.upX * vertical;
    out.y = frame.y + frame.lateralY * lateral + frame.upY * vertical;
    out.z = frame.z + frame.lateralZ * lateral + frame.upZ * vertical;
    return out;
  }
}
