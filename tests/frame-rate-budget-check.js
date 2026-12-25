import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { CONFIG } from '../src/config.js';
import { Traffic } from '../src/traffic.js';
import * as THREE from '../vendor/three.module.js';

const roadAhead = (CONFIG.ROAD.SEGMENT_COUNT - 1) * CONFIG.ROAD.SEGMENT_LENGTH;
assert.equal(CONFIG.ROAD.SEGMENT_COUNT, 12,
  'the active road ring stays at the optimized 12-segment budget');
assert.ok(roadAhead >= CONFIG.ROAD.FOG_FAR + 250,
  'the road ring retains a useful buffer beyond the full fog distance');

const rendererSource = readFileSync(new URL('../src/renderer.js', import.meta.url), 'utf8');
assert.doesNotMatch(rendererSource, /WebGLRenderTarget|renderJumpMotionBlur|jumpMotionBlur/,
  'the renderer must not reintroduce the expensive multi-pass jump blur path');

const scene = new THREE.Scene();
const traffic = new Traffic(scene);
assert.equal(traffic.cars.length, CONFIG.TRAFFIC.COUNT);
const firstViews = traffic.cars.map(car => car.simView);
const firstTrafficLists = traffic.cars.map(car => car.simView.traffic);
const firstControls = traffic.cars.map(car => car.controls);
for (let frame = 0; frame < 120; frame++) {
  traffic.update(1 / 60, frame * 0.8, 0, null, null);
}
for (let i = 0; i < traffic.cars.length; i++) {
  assert.equal(traffic.cars[i].simView, firstViews[i],
    'each NPC reuses its simulation view across frames');
  assert.equal(traffic.cars[i].simView.traffic, firstTrafficLists[i],
    'each NPC reuses its stable traffic-neighbor array');
  assert.equal(traffic.cars[i].controls, firstControls[i],
    'each NPC reuses its driver control object');
}
console.log('Frame-rate architecture budget checks passed.');
