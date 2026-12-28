const clamp = (value, min, max) => Math.max(min, Math.min(max, value));

export class RoadCrossSectionProfile {
  constructor({
    roadWidth = 22,
    shoulderWidth = 0,
    surfaceThickness = 0.5,
    profilePoints = null,
    name = 'default-road-cross-section'
  } = {}) {
    if (!Number.isFinite(roadWidth) || roadWidth <= 0) {
      throw new RangeError('Road cross-section roadWidth must be positive and finite.');
    }
    if (!Number.isFinite(shoulderWidth) || shoulderWidth < 0) {
      throw new RangeError('Road cross-section shoulderWidth must be finite and non-negative.');
    }
    if (!Number.isFinite(surfaceThickness) || surfaceThickness <= 0) {
      throw new RangeError('Road cross-section surfaceThickness must be positive and finite.');
    }
    const halfExtent = roadWidth / 2 + shoulderWidth;
    const points = profilePoints || [[-halfExtent, 0], [halfExtent, 0]];
    if (!Array.isArray(points) || points.length < 2) {
      throw new TypeError('Road cross-section profilePoints requires at least two [lateral, height] points.');
    }
    this.lateral = new Float64Array(points.length);
    this.height = new Float64Array(points.length);
    for (let i = 0; i < points.length; i++) {
      const point = points[i];
      if (!Array.isArray(point) || point.length < 2 ||
          !Number.isFinite(point[0]) || !Number.isFinite(point[1])) {
        throw new TypeError('Road cross-section points must contain finite lateral and height values.');
      }
      if (i > 0 && point[0] <= points[i - 1][0]) {
        throw new RangeError('Road cross-section lateral points must be strictly increasing.');
      }
      this.lateral[i] = point[0];
      this.height[i] = point[1];
    }
    const tolerance = 1e-6;
    if (this.lateral[0] > -halfExtent + tolerance ||
        this.lateral[this.lateral.length - 1] < halfExtent - tolerance) {
      throw new RangeError('Road cross-section profile must cover the full road and shoulder width.');
    }
    this.roadWidth = roadWidth;
    this.shoulderWidth = shoulderWidth;
    this.surfaceThickness = surfaceThickness;
    this.name = String(name);
    this.pointCount = points.length;
    Object.freeze(this);
  }

  findSegment(lateral) {
    let low = 0, high = this.pointCount - 1;
    while (low + 1 < high) {
      const middle = (low + high) >>> 1;
      if (this.lateral[middle] <= lateral) low = middle;
      else high = middle;
    }
    return low;
  }

  sampleHeight(lateral) {
    if (!Number.isFinite(lateral)) throw new TypeError('Road cross-section lateral coordinate must be finite.');
    const min = this.lateral[0], max = this.lateral[this.pointCount - 1];
    const clamped = clamp(lateral, min, max);
    const index = this.findSegment(clamped);
    const span = this.lateral[index + 1] - this.lateral[index];
    const blend = span > 0 ? (clamped - this.lateral[index]) / span : 0;
    return this.height[index] + (this.height[index + 1] - this.height[index]) * blend;
  }

  sampleSlope(lateral) {
    if (!Number.isFinite(lateral)) throw new TypeError('Road cross-section lateral coordinate must be finite.');
    if (lateral < this.lateral[0] || lateral > this.lateral[this.pointCount - 1]) return 0;
    const index = this.findSegment(lateral);
    const atKnot = Math.abs(lateral - this.lateral[index]) <= 1e-9;
    if (atKnot && index > 0) {
      const leftSlope = (this.height[index] - this.height[index - 1]) /
        (this.lateral[index] - this.lateral[index - 1]);
      const rightSlope = (this.height[index + 1] - this.height[index]) /
        (this.lateral[index + 1] - this.lateral[index]);
      return (leftSlope + rightSlope) * 0.5;
    }
    return (this.height[index + 1] - this.height[index]) /
      (this.lateral[index + 1] - this.lateral[index]);
  }
}

export function createFlatRoadCrossSectionProfile({
  roadWidth = 22,
  shoulderWidth = 0,
  surfaceThickness = 0.5,
  name = 'flat-road-cross-section'
} = {}) {
  const halfExtent = roadWidth / 2 + shoulderWidth;
  return new RoadCrossSectionProfile({
    roadWidth,
    shoulderWidth,
    surfaceThickness,
    profilePoints: [[-halfExtent, 0], [halfExtent, 0]],
    name
  });
}
