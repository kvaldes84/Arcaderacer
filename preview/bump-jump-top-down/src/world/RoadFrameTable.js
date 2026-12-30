const EPSILON = 1e-10;
const clamp = (value, min, max) => Math.max(min, Math.min(max, value));
const positiveModulo = (value, modulus) => ((value % modulus) + modulus) % modulus;
const wrapAngle = angle => Math.atan2(Math.sin(angle), Math.cos(angle));
const lerp = (a, b, t) => a + (b - a) * t;

function dot3(ax, ay, az, bx, by, bz) {
  return ax * bx + ay * by + az * bz;
}
function cross3(ax, ay, az, bx, by, bz, out) {
  out.x = ay * bz - az * by;
  out.y = az * bx - ax * bz;
  out.z = ax * by - ay * bx;
  return out;
}
function normalize3(x, y, z, out, fallbackX = 0, fallbackY = 0, fallbackZ = 1) {
  const length = Math.hypot(x, y, z);
  if (length <= EPSILON) {
    out.x = fallbackX; out.y = fallbackY; out.z = fallbackZ;
  } else {
    out.x = x / length; out.y = y / length; out.z = z / length;
  }
  return out;
}
function angleBetween(ax, ay, az, bx, by, bz) {
  const crossX = ay * bz - az * by;
  const crossY = az * bx - ax * bz;
  const crossZ = ax * by - ay * bx;
  const crossLength = Math.hypot(crossX, crossY, crossZ);
  return Math.atan2(crossLength, clamp(dot3(ax, ay, az, bx, by, bz), -1, 1));
}
function readPosition(samplePosition, station, loopLength, startStation, endStation, allowTangentPadding, out) {
  let providerStation = station;
  if (loopLength !== null && (station < 0 || station > loopLength)) {
    providerStation = positiveModulo(station, loopLength);
  } else if (loopLength === null) {
    providerStation = allowTangentPadding ? Math.max(0, station) : clamp(station, 0, endStation);
  }
  out.bankRadians = 0;
  samplePosition(providerStation, out);
  if (!Number.isFinite(out.x) || !Number.isFinite(out.y) || !Number.isFinite(out.z)) {
    throw new TypeError('Road frame table positions must contain finite world x, y and z.');
  }
  if (!Number.isFinite(out.bankRadians)) {
    throw new TypeError('Road frame table bankRadians must be finite.');
  }
  return out;
}
function initialLateral(tangentX, tangentY, tangentZ, out) {
  // Use projected world-up for ordinary road tangents. Near vertical, choose
  // world-X to avoid a degenerate cross product.
  let refX = 0, refY = 1, refZ = 0;
  if (Math.abs(tangentY) > 0.92) {
    refX = 1; refY = 0; refZ = 0;
  }
  cross3(refX, refY, refZ, tangentX, tangentY, tangentZ, out);
  normalize3(out.x, out.y, out.z, out, 1, 0, 0);
  return out;
}
function transportLateral(previousTangent, tangent, previousLateral, out) {
  const axisX = previousTangent.y * tangent.z - previousTangent.z * tangent.y;
  const axisY = previousTangent.z * tangent.x - previousTangent.x * tangent.z;
  const axisZ = previousTangent.x * tangent.y - previousTangent.y * tangent.x;
  const sinAngle = Math.hypot(axisX, axisY, axisZ);
  const cosAngle = clamp(dot3(
    previousTangent.x, previousTangent.y, previousTangent.z,
    tangent.x, tangent.y, tangent.z
  ), -1, 1);
  if (cosAngle < -0.999999) {
    throw new RangeError('Road route contains an abrupt tangent reversal; a continuous frame cannot be transported.');
  }
  if (sinAngle <= EPSILON) {
    out.x = previousLateral.x;
    out.y = previousLateral.y;
    out.z = previousLateral.z;
  } else {
    const invAxisLength = 1 / sinAngle;
    const ax = axisX * invAxisLength, ay = axisY * invAxisLength, az = axisZ * invAxisLength;
    const angle = Math.atan2(sinAngle, cosAngle);
    const cos = Math.cos(angle), sin = Math.sin(angle);
    const axisDot = dot3(ax, ay, az, previousLateral.x, previousLateral.y, previousLateral.z);
    const crossX = ay * previousLateral.z - az * previousLateral.y;
    const crossY = az * previousLateral.x - ax * previousLateral.z;
    const crossZ = ax * previousLateral.y - ay * previousLateral.x;
    out.x = previousLateral.x * cos + crossX * sin + ax * axisDot * (1 - cos);
    out.y = previousLateral.y * cos + crossY * sin + ay * axisDot * (1 - cos);
    out.z = previousLateral.z * cos + crossZ * sin + az * axisDot * (1 - cos);
  }
  // Reproject to the new tangent plane to remove accumulated floating error.
  const projection = dot3(out.x, out.y, out.z, tangent.x, tangent.y, tangent.z);
  out.x -= tangent.x * projection;
  out.y -= tangent.y * projection;
  out.z -= tangent.z * projection;
  normalize3(out.x, out.y, out.z, out, 1, 0, 0);
  return out;
}
function rotateFrameAroundTangent(lateral, up, tangent, angle, outLateral, outUp) {
  const cos = Math.cos(angle), sin = Math.sin(angle);
  outLateral.x = lateral.x * cos + up.x * sin;
  outLateral.y = lateral.y * cos + up.y * sin;
  outLateral.z = lateral.z * cos + up.z * sin;
  cross3(tangent.x, tangent.y, tangent.z,
    outLateral.x, outLateral.y, outLateral.z, outUp);
  normalize3(outUp.x, outUp.y, outUp.z, outUp, 0, 1, 0);
}

const ROAD_FRAME_TABLE_DATA = new WeakMap();

export class RoadFrameTable {
  constructor(data) {
    if (!data || typeof data !== 'object') {
      throw new TypeError('Road frame table construction requires a data object.');
    }
    const sampleCount = data.sampleCount;
    if (!Number.isInteger(sampleCount) || sampleCount < 2) {
      throw new RangeError('Road frame table requires at least two samples.');
    }
    const startStation = Number.isFinite(data.startStation) ? data.startStation : 0;
    if (startStation < 0 || !Number.isFinite(data.endStation) || data.endStation <= startStation ||
      (data.loopLength != null && (startStation !== 0 ||
        (!Number.isFinite(data.loopLength) || data.loopLength <= 0 ||
          Math.abs(data.loopLength - data.endStation) > Math.max(1e-6, data.endStation * 1e-9))))) {
      throw new RangeError('Road frame table end station and loop length are invalid.');
    }
    if (typeof data.frameMode !== 'string' || data.frameMode.length === 0) {
      throw new TypeError('Road frame table requires a frame mode identifier.');
    }
    const arrayFields = [
      'stations', 'positions', 'tangents', 'laterals',
      'bankRadians', 'curvatures', 'verticalCurvatures',
      'spatialCurvatures', 'curvatureDerivatives'
    ];
    const vectorFields = new Set(['positions', 'tangents', 'laterals']);
    const privateData = {};
    for (const field of arrayFields) {
      const source = data[field];
      if (!ArrayBuffer.isView(source) || source instanceof DataView) {
        throw new TypeError('Road frame table data field "' + field + '" must be a typed array.');
      }
      const expectedLength = sampleCount * (vectorFields.has(field) ? 3 : 1);
      if (source.length !== expectedLength) {
        throw new RangeError('Road frame table data field "' + field + '" has an invalid length.');
      }
      for (let index = 0; index < source.length; index++) {
        if (!Number.isFinite(source[index])) {
          throw new TypeError('Road frame table data field "' + field + '" must contain only finite values.');
        }
      }
      // Defensive copies keep the published table immutable even if a caller
      // retains and later mutates the arrays supplied to the constructor.
      privateData[field] = new source.constructor(source);
    }
    const stations = privateData.stations;
    if (Math.abs(stations[0] - startStation) > 1e-8 ||
      Math.abs(stations[sampleCount - 1] - data.endStation) > Math.max(1e-6, data.endStation * 1e-9)) {
      throw new RangeError('Road frame table stations must span startStation through endStation.');
    }
    for (let index = 1; index < sampleCount; index++) {
      if (!(stations[index] > stations[index - 1])) {
        throw new RangeError('Road frame table stations must be strictly increasing.');
      }
    }
    for (let index = 0; index < sampleCount; index++) {
      const offset = index * 3;
      const tangentLength = Math.hypot(
        privateData.tangents[offset], privateData.tangents[offset + 1], privateData.tangents[offset + 2]
      );
      const lateralLength = Math.hypot(
        privateData.laterals[offset], privateData.laterals[offset + 1], privateData.laterals[offset + 2]
      );
      const tangentLateralDot = dot3(
        privateData.tangents[offset], privateData.tangents[offset + 1], privateData.tangents[offset + 2],
        privateData.laterals[offset], privateData.laterals[offset + 1], privateData.laterals[offset + 2]
      );
      if (Math.abs(tangentLength - 1) > 1e-3 || Math.abs(lateralLength - 1) > 1e-3 ||
        Math.abs(tangentLateralDot) > 1e-3) {
        throw new RangeError('Road frame table tangent/lateral axes must be normalized and orthogonal.');
      }
    }
    this.startStation = startStation;
    for (const [key, value] of Object.entries(data)) {
      if (!arrayFields.includes(key) && !ArrayBuffer.isView(value)) this[key] = value;
    }
    ROAD_FRAME_TABLE_DATA.set(this, privateData);
    Object.freeze(this);
  }

  sample(distance, out = {}) {
    if (!Number.isFinite(distance)) throw new TypeError('Road frame table sampling requires finite route distance.');
    const data = ROAD_FRAME_TABLE_DATA.get(this);
    const station = Math.max(0, distance);
    const pathStation = this.loopLength === null
      ? clamp(station, this.startStation, this.endStation)
      : positiveModulo(station, this.loopLength);

    let low = 0, high = this.sampleCount - 1;
    while (low + 1 < high) {
      const middle = (low + high) >>> 1;
      if (data.stations[middle] <= pathStation) low = middle;
      else high = middle;
    }
    const index = Math.min(low, this.sampleCount - 2);
    const start = data.stations[index];
    const end = data.stations[index + 1];
    const blend = end > start ? clamp((pathStation - start) / (end - start), 0, 1) : 0;
    const a3 = index * 3, b3 = (index + 1) * 3;

    const span = end - start;
    const t2 = blend * blend, t3 = t2 * blend;
    const h00 = 2 * t3 - 3 * t2 + 1;
    const h10 = t3 - 2 * t2 + blend;
    const h01 = -2 * t3 + 3 * t2;
    const h11 = t3 - t2;
    const dh00 = (6 * t2 - 6 * blend) / span;
    const dh10 = 3 * t2 - 4 * blend + 1;
    const dh01 = (-6 * t2 + 6 * blend) / span;
    const dh11 = 3 * t2 - 2 * blend;

    // Cubic Hermite interpolation keeps centerline position C1-continuous
    // and makes the sampled tangent the derivative of that same centerline.
    const x = h00 * data.positions[a3] +
      h10 * span * data.tangents[a3] +
      h01 * data.positions[b3] +
      h11 * span * data.tangents[b3];
    const y = h00 * data.positions[a3 + 1] +
      h10 * span * data.tangents[a3 + 1] +
      h01 * data.positions[b3 + 1] +
      h11 * span * data.tangents[b3 + 1];
    const z = h00 * data.positions[a3 + 2] +
      h10 * span * data.tangents[a3 + 2] +
      h01 * data.positions[b3 + 2] +
      h11 * span * data.tangents[b3 + 2];
    normalize3(
      dh00 * data.positions[a3] +
        dh10 * data.tangents[a3] +
        dh01 * data.positions[b3] +
        dh11 * data.tangents[b3],
      dh00 * data.positions[a3 + 1] +
        dh10 * data.tangents[a3 + 1] +
        dh01 * data.positions[b3 + 1] +
        dh11 * data.tangents[b3 + 1],
      dh00 * data.positions[a3 + 2] +
        dh10 * data.tangents[a3 + 2] +
        dh01 * data.positions[b3 + 2] +
        dh11 * data.tangents[b3 + 2],
      out
    );
    const tangentX = out.x, tangentY = out.y, tangentZ = out.z;
    let lateralX = lerp(data.laterals[a3], data.laterals[b3], blend);
    let lateralY = lerp(data.laterals[a3 + 1], data.laterals[b3 + 1], blend);
    let lateralZ = lerp(data.laterals[a3 + 2], data.laterals[b3 + 2], blend);
    const lateralProjection = dot3(lateralX, lateralY, lateralZ, tangentX, tangentY, tangentZ);
    lateralX -= tangentX * lateralProjection;
    lateralY -= tangentY * lateralProjection;
    lateralZ -= tangentZ * lateralProjection;
    const lateralLength = Math.hypot(lateralX, lateralY, lateralZ) || 1;
    lateralX /= lateralLength; lateralY /= lateralLength; lateralZ /= lateralLength;
    let upX = tangentY * lateralZ - tangentZ * lateralY;
    let upY = tangentZ * lateralX - tangentX * lateralZ;
    let upZ = tangentX * lateralY - tangentY * lateralX;
    const upLength = Math.hypot(upX, upY, upZ) || 1;
    upX /= upLength; upY /= upLength; upZ /= upLength;

    const horizontalLength = Math.hypot(tangentX, tangentZ);
    out.distance = station;
    out.pathDistance = pathStation;
    out.x = x; out.y = y; out.z = z;
    out.tangentX = tangentX; out.tangentY = tangentY; out.tangentZ = tangentZ;
    out.lateralX = lateralX; out.lateralY = lateralY; out.lateralZ = lateralZ;
    out.normalX = lateralX; out.normalY = lateralY; out.normalZ = lateralZ;
    out.upX = upX; out.upY = upY; out.upZ = upZ;
    out.heading = horizontalLength > EPSILON ? Math.atan2(tangentX, tangentZ) : 0;
    out.grade = horizontalLength > EPSILON ? tangentY / horizontalLength : 0;
    out.curvature = lerp(data.curvatures[index], data.curvatures[index + 1], blend);
    out.horizontalCurvature = out.curvature;
    out.verticalCurvature = lerp(data.verticalCurvatures[index], data.verticalCurvatures[index + 1], blend);
    out.spatialCurvature = lerp(data.spatialCurvatures[index], data.spatialCurvatures[index + 1], blend);
    out.bankRadians = lerp(data.bankRadians[index], data.bankRadians[index + 1], blend);
    out.curvatureDerivative = lerp(data.curvatureDerivatives[index], data.curvatureDerivatives[index + 1], blend);
    out.frameMode = this.frameMode;
    return out;
  }
}

export function buildRoadFrameTable(samplePosition, {
  sampleStep = 4,
  tangentStep = sampleStep * 0.5,
  startStation = 0,
  endStation,
  initialFrame = null,
  allowTangentPadding = false,
  loopLength = null,
  seamPositionTolerance = 0.01,
  seamAngleTolerance = 0.0008726646259971648,
  seamBankTolerance = 0.0008726646259971648
} = {}) {
  if (typeof samplePosition !== 'function') throw new TypeError('Road frame table builder requires a position sampler.');
  if (!Number.isFinite(sampleStep) || sampleStep <= 0) throw new RangeError('Road frame table sampleStep must be positive and finite.');
  if (!Number.isFinite(tangentStep) || tangentStep <= 0) throw new RangeError('Road frame table tangentStep must be positive and finite.');
  if (loopLength !== null) {
    if (!Number.isFinite(loopLength) || loopLength <= 0) throw new RangeError('Road frame table loopLength must be positive and finite.');
    endStation = loopLength;
  }
  if (!Number.isFinite(startStation) || startStation < 0) throw new RangeError('Road frame table startStation must be finite and non-negative.');
  if (!Number.isFinite(endStation) || endStation <= startStation) throw new RangeError('Road frame table endStation must be greater than startStation.');
  if (initialFrame !== null && (!initialFrame || !Number.isFinite(initialFrame.distance) ||
      Math.abs(initialFrame.distance - startStation) > 1e-5 ||
      ![initialFrame.tangentX, initialFrame.tangentY, initialFrame.tangentZ,
        initialFrame.lateralX, initialFrame.lateralY, initialFrame.lateralZ,
        initialFrame.upX, initialFrame.upY, initialFrame.upZ].every(Number.isFinite))) {
    throw new TypeError('Road frame table initialFrame must be a finite frame sampled at startStation.');
  }

  const intervalCount = Math.ceil((endStation - startStation) / sampleStep);
  const sampleCount = intervalCount + 1;
  const stations = new Float64Array(sampleCount);
  const positions = new Float64Array(sampleCount * 3);
  const tangents = new Float64Array(sampleCount * 3);
  const laterals = new Float64Array(sampleCount * 3);
  const ups = new Float64Array(sampleCount * 3);
  const bankRadians = new Float64Array(sampleCount);
  const headings = new Float64Array(sampleCount);
  const grades = new Float64Array(sampleCount);
  const curvatures = new Float64Array(sampleCount);
  const verticalCurvatures = new Float64Array(sampleCount);
  const spatialCurvatures = new Float64Array(sampleCount);
  const curvatureDerivatives = new Float64Array(sampleCount);
  const positionScratch = { x: 0, y: 0, z: 0, bankRadians: 0 };
  const beforeScratch = { x: 0, y: 0, z: 0, bankRadians: 0 };
  const afterScratch = { x: 0, y: 0, z: 0, bankRadians: 0 };
  const lateralScratch = { x: 0, y: 0, z: 0 };
  const upScratch = { x: 0, y: 0, z: 0 };
  const tangentScratch = { x: 0, y: 0, z: 0 };

  for (let i = 0; i < sampleCount; i++) {
    const station = i === intervalCount ? endStation : Math.min(endStation, startStation + i * sampleStep);
    stations[i] = station;
    readPosition(samplePosition, station, loopLength, startStation, endStation, allowTangentPadding, positionScratch);
    const offset = i * 3;
    positions[offset] = positionScratch.x;
    positions[offset + 1] = positionScratch.y;
    positions[offset + 2] = positionScratch.z;
    bankRadians[i] = positionScratch.bankRadians;
  }

  if (loopLength !== null) {
    const dx = positions[0] - positions[(sampleCount - 1) * 3];
    const dy = positions[1] - positions[(sampleCount - 1) * 3 + 1];
    const dz = positions[2] - positions[(sampleCount - 1) * 3 + 2];
    if (Math.hypot(dx, dy, dz) > seamPositionTolerance) {
      throw new RangeError('Closed road frame table endpoints do not meet within the position seam tolerance.');
    }
    if (Math.abs(wrapAngle(bankRadians[0] - bankRadians[sampleCount - 1])) > seamBankTolerance) {
      throw new RangeError('Closed road frame table bank profile is discontinuous at the seam.');
    }
  }

  for (let i = 0; i < sampleCount; i++) {
    const station = stations[i];
    readPosition(samplePosition, station - tangentStep, loopLength, startStation, endStation, allowTangentPadding, beforeScratch);
    readPosition(samplePosition, station + tangentStep, loopLength, startStation, endStation, allowTangentPadding, afterScratch);
    normalize3(
      afterScratch.x - beforeScratch.x,
      afterScratch.y - beforeScratch.y,
      afterScratch.z - beforeScratch.z,
      tangentScratch
    );
    const offset = i * 3;
    tangents[offset] = tangentScratch.x;
    tangents[offset + 1] = tangentScratch.y;
    tangents[offset + 2] = tangentScratch.z;
    const horizontal = Math.hypot(tangentScratch.x, tangentScratch.z);
    headings[i] = horizontal > EPSILON ? Math.atan2(tangentScratch.x, tangentScratch.z) : 0;
    grades[i] = horizontal > EPSILON ? tangentScratch.y / horizontal : 0;
  }

  const firstTangent = {
    x: tangents[0], y: tangents[1], z: tangents[2]
  };
  if (initialFrame) {
    const inheritedTangentAngle = angleBetween(
      initialFrame.tangentX, initialFrame.tangentY, initialFrame.tangentZ,
      firstTangent.x, firstTangent.y, firstTangent.z
    );
    if (inheritedTangentAngle > 0.02) {
      throw new RangeError('Inherited road frame tangent does not match the new rolling window boundary.');
    }
  }
  if (initialFrame) {
    const bank = Number.isFinite(initialFrame.bankRadians) ? initialFrame.bankRadians : 0;
    const cos = Math.cos(bank), sin = Math.sin(bank);
    const baseLateral = {
      x: initialFrame.lateralX * cos - initialFrame.upX * sin,
      y: initialFrame.lateralY * cos - initialFrame.upY * sin,
      z: initialFrame.lateralZ * cos - initialFrame.upZ * sin
    };
    const projection = dot3(baseLateral.x, baseLateral.y, baseLateral.z,
      firstTangent.x, firstTangent.y, firstTangent.z);
    normalize3(baseLateral.x - firstTangent.x * projection,
      baseLateral.y - firstTangent.y * projection,
      baseLateral.z - firstTangent.z * projection, lateralScratch, 1, 0, 0);
  } else {
    initialLateral(firstTangent.x, firstTangent.y, firstTangent.z, lateralScratch);
  }
  let previousTangent = { ...firstTangent };
  let previousLateral = { ...lateralScratch };
  let previousUp = cross3(previousTangent.x, previousTangent.y, previousTangent.z,
    previousLateral.x, previousLateral.y, previousLateral.z, upScratch);
  normalize3(previousUp.x, previousUp.y, previousUp.z, previousUp, 0, 1, 0);
  laterals[0] = previousLateral.x; laterals[1] = previousLateral.y; laterals[2] = previousLateral.z;
  ups[0] = previousUp.x; ups[1] = previousUp.y; ups[2] = previousUp.z;

  for (let i = 1; i < sampleCount; i++) {
    const offset = i * 3;
    const currentTangent = {
      x: tangents[offset], y: tangents[offset + 1], z: tangents[offset + 2]
    };
    transportLateral(previousTangent, currentTangent, previousLateral, lateralScratch);
    cross3(currentTangent.x, currentTangent.y, currentTangent.z,
      lateralScratch.x, lateralScratch.y, lateralScratch.z, upScratch);
    normalize3(upScratch.x, upScratch.y, upScratch.z, upScratch, 0, 1, 0);
    laterals[offset] = lateralScratch.x; laterals[offset + 1] = lateralScratch.y; laterals[offset + 2] = lateralScratch.z;
    ups[offset] = upScratch.x; ups[offset + 1] = upScratch.y; ups[offset + 2] = upScratch.z;
    previousTangent = currentTangent;
    previousLateral = { ...lateralScratch };
  }

  if (loopLength !== null) {
    const endOffset = (sampleCount - 1) * 3;
    const endTangent = { x: tangents[endOffset], y: tangents[endOffset + 1], z: tangents[endOffset + 2] };
    const tangentSeamAngle = angleBetween(
      firstTangent.x, firstTangent.y, firstTangent.z,
      endTangent.x, endTangent.y, endTangent.z
    );
    if (tangentSeamAngle > seamAngleTolerance) {
      throw new RangeError('Closed road frame table tangent is discontinuous at the seam.');
    }
    const endLateral = { x: laterals[endOffset], y: laterals[endOffset + 1], z: laterals[endOffset + 2] };
    const startLateral = { x: laterals[0], y: laterals[1], z: laterals[2] };
    const cross = cross3(endLateral.x, endLateral.y, endLateral.z,
      startLateral.x, startLateral.y, startLateral.z, {});
    const residualTwist = Math.atan2(
      dot3(firstTangent.x, firstTangent.y, firstTangent.z, cross.x, cross.y, cross.z),
      dot3(endLateral.x, endLateral.y, endLateral.z, startLateral.x, startLateral.y, startLateral.z)
    );
    for (let i = 0; i < sampleCount; i++) {
      const offset = i * 3;
      const tangent = { x: tangents[offset], y: tangents[offset + 1], z: tangents[offset + 2] };
      const lateral = { x: laterals[offset], y: laterals[offset + 1], z: laterals[offset + 2] };
      const up = { x: ups[offset], y: ups[offset + 1], z: ups[offset + 2] };
      const correction = residualTwist * (stations[i] / loopLength);
      rotateFrameAroundTangent(lateral, up, tangent, correction, lateralScratch, upScratch);
      laterals[offset] = lateralScratch.x; laterals[offset + 1] = lateralScratch.y; laterals[offset + 2] = lateralScratch.z;
      ups[offset] = upScratch.x; ups[offset + 1] = upScratch.y; ups[offset + 2] = upScratch.z;
    }
  }

  // Authored road banking is applied after parallel transport and loop twist correction.
  for (let i = 0; i < sampleCount; i++) {
    const offset = i * 3;
    const tangent = { x: tangents[offset], y: tangents[offset + 1], z: tangents[offset + 2] };
    const lateral = { x: laterals[offset], y: laterals[offset + 1], z: laterals[offset + 2] };
    const up = { x: ups[offset], y: ups[offset + 1], z: ups[offset + 2] };
    const bank = bankRadians[i];
    const cos = Math.cos(bank), sin = Math.sin(bank);
    const bankedLateralX = lateral.x * cos + up.x * sin;
    const bankedLateralY = lateral.y * cos + up.y * sin;
    const bankedLateralZ = lateral.z * cos + up.z * sin;
    const bankedUpX = up.x * cos - lateral.x * sin;
    const bankedUpY = up.y * cos - lateral.y * sin;
    const bankedUpZ = up.z * cos - lateral.z * sin;
    laterals[offset] = bankedLateralX; laterals[offset + 1] = bankedLateralY; laterals[offset + 2] = bankedLateralZ;
    ups[offset] = bankedUpX; ups[offset + 1] = bankedUpY; ups[offset + 2] = bankedUpZ;
  }

  const neighborIndices = (index) => {
    if (loopLength !== null) {
      const previous = index === 0 ? sampleCount - 2 : index - 1;
      const next = index === sampleCount - 1 ? 1 : index + 1;
      const previousStation = index === 0 ? stations[previous] - loopLength : stations[previous];
      const nextStation = index === sampleCount - 1 ? stations[next] + loopLength : stations[next];
      return { previous, next, previousStation, nextStation };
    }
    const previous = Math.max(0, index - 1);
    const next = Math.min(sampleCount - 1, index + 1);
    return { previous, next, previousStation: stations[previous], nextStation: stations[next] };
  };
  for (let i = 0; i < sampleCount; i++) {
    const { previous, next, previousStation, nextStation } = neighborIndices(i);
    const delta = Math.max(EPSILON, nextStation - previousStation);
    curvatures[i] = wrapAngle(headings[next] - headings[previous]) / delta;
    verticalCurvatures[i] = (grades[next] - grades[previous]) / delta;
    const p = previous * 3, n = next * 3;
    spatialCurvatures[i] = angleBetween(
      tangents[p], tangents[p + 1], tangents[p + 2],
      tangents[n], tangents[n + 1], tangents[n + 2]
    ) / delta;
  }
  for (let i = 0; i < sampleCount; i++) {
    const { previous, next, previousStation, nextStation } = neighborIndices(i);
    curvatureDerivatives[i] = (curvatures[next] - curvatures[previous]) /
      Math.max(EPSILON, nextStation - previousStation);
  }

  if (loopLength !== null) {
    const endOffset = (sampleCount - 1) * 3;
    const tangentAngle = angleBetween(
      tangents[0], tangents[1], tangents[2],
      tangents[endOffset], tangents[endOffset + 1], tangents[endOffset + 2]
    );
    const lateralAngle = angleBetween(
      laterals[0], laterals[1], laterals[2],
      laterals[endOffset], laterals[endOffset + 1], laterals[endOffset + 2]
    );
    if (tangentAngle > seamAngleTolerance || lateralAngle > seamAngleTolerance) {
      throw new RangeError('Rotation-minimizing frame table failed its closed-loop frame seam check.');
    }
    // Store exact endpoint copies after tolerance validation to prevent interpolation cracks.
    positions[endOffset] = positions[0];
    positions[endOffset + 1] = positions[1];
    positions[endOffset + 2] = positions[2];
    tangents[endOffset] = tangents[0]; tangents[endOffset + 1] = tangents[1]; tangents[endOffset + 2] = tangents[2];
    laterals[endOffset] = laterals[0]; laterals[endOffset + 1] = laterals[1]; laterals[endOffset + 2] = laterals[2];
    ups[endOffset] = ups[0]; ups[endOffset + 1] = ups[1]; ups[endOffset + 2] = ups[2];
    bankRadians[sampleCount - 1] = bankRadians[0];
    headings[sampleCount - 1] = headings[0];
    grades[sampleCount - 1] = grades[0];
    curvatures[sampleCount - 1] = curvatures[0];
    verticalCurvatures[sampleCount - 1] = verticalCurvatures[0];
    spatialCurvatures[sampleCount - 1] = spatialCurvatures[0];
    curvatureDerivatives[sampleCount - 1] = curvatureDerivatives[0];
  }

  return new RoadFrameTable({
    sampleStep, tangentStep, startStation, endStation, loopLength, sampleCount, stations,
    positions, tangents, laterals, ups, bankRadians, headings, grades,
    curvatures, verticalCurvatures, spatialCurvatures, curvatureDerivatives,
    frameMode: 'rotation-minimizing-parallel-transport'
  });
}
