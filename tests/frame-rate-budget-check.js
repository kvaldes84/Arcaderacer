import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { CONFIG } from '../src/config.js';
import { Traffic } from '../src/traffic.js';
import { GameRenderer } from '../src/renderer.js';
import * as THREE from '../vendor/three.module.js';

const roadAhead = (CONFIG.ROAD.SEGMENT_COUNT - 1) * CONFIG.ROAD.SEGMENT_LENGTH;
assert.equal(CONFIG.ROAD.SEGMENT_COUNT, 12,
  'the active road ring stays at the optimized 12-segment budget');
assert.ok(roadAhead >= CONFIG.ROAD.FOG_FAR + 250,
  'the road ring retains a useful buffer beyond the full fog distance');

const rendererSource = readFileSync(new URL('../src/renderer.js', import.meta.url), 'utf8');
assert.doesNotMatch(rendererSource, /WebGLRenderTarget|renderJumpMotionBlur|jumpMotionBlur/,
  'the renderer must not reintroduce the expensive multi-pass jump blur path');

function makeAdaptiveRenderer(scale = 1) {
  const renderer = Object.create(GameRenderer.prototype);
  Object.assign(renderer, {
    qualityMode: 'AUTO', scale, samples: 0, elapsed: 0, frameCount: 0,
    resizeCalls: 0,
    resize() { this.resizeCalls++; }
  });
  return renderer;
}
const slowRenderer = makeAdaptiveRenderer(1);
for (let frame = 0; frame < 16; frame++) slowRenderer.adapt(1000 / 30, 1 / 30);
assert.equal(slowRenderer.scale, 0.95,
  'AUTO quality must reduce resolution when measured frame time is 30 FPS');
assert.equal(slowRenderer.frameCount, 0, 'adaptive samples reset after each measurement window');

const targetRenderer = makeAdaptiveRenderer(0.95);
for (let frame = 0; frame < 31; frame++) targetRenderer.adapt(1000 / 60, 1 / 60);
assert.equal(targetRenderer.scale, 0.95,
  'AUTO quality must hold resolution at the 60 FPS target');

const fastRenderer = makeAdaptiveRenderer(0.95);
for (let frame = 0; frame < 61; frame++) fastRenderer.adapt(1000 / 120, 1 / 120);
assert.equal(fastRenderer.scale, 0.975,
  'AUTO quality may restore resolution when measured frame time has headroom');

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
