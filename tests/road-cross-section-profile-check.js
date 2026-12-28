import assert from 'node:assert/strict';
import { RoadCrossSectionProfile, createFlatRoadCrossSectionProfile } from '../src/world/RoadCrossSectionProfile.js';

const points = [[-6, 0], [0, 0.18], [6, 0]];
const profile = new RoadCrossSectionProfile({
  roadWidth: 12,
  profilePoints: points,
  name: 'symmetric-crown'
});
assert.equal(Object.isFrozen(profile), true, 'profile metadata is immutable');
assert.equal('lateral' in profile, false, 'mutable lateral storage is not exposed');
assert.equal('height' in profile, false, 'mutable height storage is not exposed');
assert.equal(profile.pointCount, 3);
assert.equal(profile.name, 'symmetric-crown');

assert.equal(profile.sampleHeight(-6), 0);
assert.equal(profile.sampleHeight(0), 0.18);
assert.equal(profile.sampleHeight(6), 0);
assert.equal(profile.sampleHeight(-3), 0.09);
assert.equal(profile.sampleHeight(3), 0.09);
assert.equal(profile.sampleHeight(-100), 0, 'height sampling clamps outside the profile');
assert.equal(profile.sampleHeight(100), 0, 'height sampling clamps outside the profile');
assert.ok(Math.abs(profile.sampleSlope(-3) - 0.03) < 1e-12);
assert.ok(Math.abs(profile.sampleSlope(3) + 0.03) < 1e-12);
assert.ok(Math.abs(profile.sampleSlope(0)) < 1e-12, 'slope at a symmetric crown is continuous by averaged knot slope');
assert.equal(profile.sampleSlope(-7), 0, 'slope outside the profile is zero');

points[1][1] = 99;
assert.equal(profile.sampleHeight(0), 0.18, 'source point mutation cannot alter the constructed profile');

const flat = createFlatRoadCrossSectionProfile({ roadWidth: 10, shoulderWidth: 2 });
assert.equal(flat.sampleHeight(0), 0);
assert.equal(flat.sampleSlope(0), 0);
assert.equal(flat.roadWidth, 10);
assert.equal(flat.shoulderWidth, 2);

assert.throws(() => new RoadCrossSectionProfile({ roadWidth: 0 }), /roadWidth/);
assert.throws(() => new RoadCrossSectionProfile({
  roadWidth: 10,
  profilePoints: [[-5, 0], [5, 0], [4, 0]]
}), /strictly increasing/);
assert.throws(() => profile.sampleHeight(Number.NaN), /finite/);
assert.throws(() => profile.sampleSlope(Number.POSITIVE_INFINITY), /finite/);

console.log('Road cross-section profile checks passed.');
