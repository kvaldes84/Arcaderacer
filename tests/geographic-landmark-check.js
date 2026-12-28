import assert from 'node:assert/strict';
import * as THREE from '../vendor/three.module.js';
import { GeographicField } from '../src/world/GeographicField.js';
import { GeographicLandmarkSystem } from '../src/world/GeographicLandmarkSystem.js';
import { WorldPlan } from '../src/world/WorldPlan.js';

const scene = new THREE.Scene();
const roadPoint = distance => ({ x: Math.sin(distance * 0.001) * 8, y: 0, z: distance });
const system = new GeographicLandmarkSystem(scene, roadPoint);
const plan = new WorldPlan({ seed: 17 });
const span = plan.environmentSpan;
const profile = plan.getTransitionAt(span).profile;
const start = span - profile.lengthMeters / 2;
const end = span + profile.lengthMeters / 2;
const field = new GeographicField({
  shorelineX: -12, seed: 17, curveAmplitude: 0,
  recedeStartDistance: start, recedeEndDistance: end + 900, coastRecedeMeters: 520,
  regions: profile.regions
});
system.setJourney({ worldPlan: plan, field, startDistance: start, endDistance: end });
assert.equal(system.landmarks.size, 3);
assert.ok(system.landmarks.get('coastal-headland').group.position.x < -80);
assert.ok(system.landmarks.get('inland-ridge').group.position.x > 250);
assert.ok(system.landmarks.get('desert-mesa-field').group.position.x > 400);
system.update(start);
assert.equal(system.root.visible, true);
system.update(end + 5000);
assert.equal(system.root.visible, false);
system.clear();
assert.equal(system.journey, null);
system.dispose();
console.log('Geographic landmark checks passed.');
