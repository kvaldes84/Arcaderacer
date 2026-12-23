import assert from 'node:assert/strict';
import {
  createSeededRandom,
  deriveRoadRuntimeMetrics,
  getJumpGapLimits,
  getRoadHazardTier,
  validateRoadHazardZone
} from '../src/bump-jump/RoadHazardPlanner.js';

const metrics = deriveRoadRuntimeMetrics({
  maxSpeed: 76,
  airTime: 2.96,
  minJumpSpeed: 25,
  roadWidth: 22,
  carWidth: 2.15,
  accelerationDistance: 9.19,
  laneChangeDistance: 43.58
});

assert.equal(metrics.u, 76);
assert.equal(metrics.airDistanceAtMaxSpeed, 224.96);
assert.equal(metrics.airDistanceAtMinJumpSpeed, 74);
assert.equal(metrics.rockMinLength, 236.208);
assert.equal(metrics.rockMaxLength, 440.8);
assert.equal(metrics.narrowBridgeWidth, 11);
assert.equal(metrics.narrowBridgeWarningLead, 152);
assert.equal(metrics.washedOutRoadWarningLead, 76);
assert.equal(metrics.washedOutRoadRunout, 38);
assert.equal(metrics.takeoffBandDepth, 5.32);
assert.equal(metrics.rollingWindow, 145 * metrics.u);
assert.equal(metrics.jumpCountWindow, 60 * metrics.u);
assert.equal(metrics.requiredJumpEventWindow, 45 * metrics.u);
assert.ok(Math.abs(metrics.sideBridgeWidth - 7.26) < 1e-9);
assert.equal(metrics.takeoffBandDepth, 5.32);
assert.equal(metrics.maxClearLineShiftDistance, 76);

const earlyTier = getRoadHazardTier(2);
assert.equal(earlyTier.minSpacingMultiplier, 20);
assert.equal(earlyTier.maxSpacingMultiplier, 40);
assert.equal(earlyTier.maxRollingShare, 0.25);
assert.deepEqual(earlyTier.weights, {
  rockField: 40,
  narrowBridge: 35,
  washedOutRoad: 25,
  washedOutBridge: 0,
  linkedBridgeJumps: 0
});
const middleTier = getRoadHazardTier(5);
assert.equal(middleTier.minSpacingMultiplier, 14);
assert.equal(middleTier.maxSpacingMultiplier, 30);
assert.equal(middleTier.maxRollingShare, 0.30);
assert.deepEqual(middleTier.weights, {
  rockField: 30,
  narrowBridge: 25,
  washedOutRoad: 30,
  washedOutBridge: 15,
  linkedBridgeJumps: 0
});
const tier = getRoadHazardTier(8);
assert.equal(tier.minSpacingMultiplier, 10);
assert.equal(tier.maxSpacingMultiplier, 24);
assert.equal(tier.maxRollingShare, 0.35);
assert.deepEqual(tier.weights, {
  rockField: 25,
  narrowBridge: 20,
  washedOutRoad: 30,
  washedOutBridge: 20,
  linkedBridgeJumps: 5
});
assert.equal(tier.rollingWindowMultiplier, 145);
assert.equal(tier.cooldownMultipliers.linkedBridgeJumps, 180);
assert.equal(getRoadHazardTier(0).minSpacingMultiplier, 20);
assert.equal(getRoadHazardTier(11).maxSpacingMultiplier, 24);
assert.equal(getRoadHazardTier(Number.NaN), null);

const randomA = createSeededRandom(12345);
const randomB = createSeededRandom(12345);
const sequenceA = Array.from({ length: 8 }, () => randomA());
const sequenceB = Array.from({ length: 8 }, () => randomB());
assert.deepEqual(sequenceA, sequenceB);
assert.ok(sequenceA.every(value => value >= 0 && value < 1));

const bridgeLimits = getJumpGapLimits(metrics, metrics.jMin, 0.40, 0.60);
assert.equal(bridgeLimits.minGap, 29.6);
assert.equal(bridgeLimits.maxGap, 44.4);
assert.ok(bridgeLimits.valid(44.4));
assert.ok(bridgeLimits.launchWindowSeconds(44.4) >= 1);
assert.ok(!bridgeLimits.valid(50));

const washedRoadLimits = getJumpGapLimits(metrics, metrics.jMin, 0.30, 0.50);
assert.equal(washedRoadLimits.minGap, 22.2);
assert.equal(washedRoadLimits.maxGap, 37);
assert.ok(washedRoadLimits.valid(37));

const rockZone = {
  type: 'rockField',
  warningZ: 0,
  hazardStartZ: 228,
  hazardEndZ: 228 + metrics.rockMinLength,
  zoneEndZ: 228 + metrics.rockMinLength,
  clearWidth: Math.max(metrics.roadWidth * 0.42, metrics.carWidth * 1.5)
};
assert.deepEqual(validateRoadHazardZone(rockZone, metrics), []);
assert.ok(validateRoadHazardZone({
  ...rockZone,
  clearWidth: metrics.roadWidth * 0.2
}, metrics).some(error => error.includes('clear line')));

const gap = 0.60 * metrics.airDistanceAtMinJumpSpeed;
const warningLead = metrics.jumpWarningLead(gap);
const runout = metrics.jumpRunout(gap);
const jumpZone = {
  type: 'washedOutBridge',
  warningZ: 0,
  hazardStartZ: warningLead,
  gapStartZ: warningLead,
  gapEndZ: warningLead + gap,
  hazardEndZ: warningLead + gap,
  zoneEndZ: warningLead + gap + runout,
  jumpSpeed: metrics.jMin
};
assert.deepEqual(validateRoadHazardZone(jumpZone, metrics), []);
assert.ok(validateRoadHazardZone({
  ...jumpZone,
  zoneEndZ: jumpZone.gapEndZ
}, metrics).some(error => error.includes('runout')));
assert.ok(validateRoadHazardZone(rockZone, metrics, {
  markerPositions: [rockZone.hazardStartZ + 1]
}).some(error => error.includes('mile marker')));

console.log('Road hazard planner checks passed.');
