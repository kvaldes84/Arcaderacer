import assert from 'node:assert/strict';
import * as THREE from '../vendor/three.module.js';
import { CONFIG } from '../src/config.js';
import { BumpJumpController } from '../src/bump-jump/JumpController.js';
import { BumpJumpCamera } from '../src/bump-jump/JumpCamera.js';
import { ChaseCamera } from '../src/camera.js';
import { roadX, roadY } from '../src/track.js';

const jump = new BumpJumpController();
const launch = jump.update(0, 30, true);
assert.equal(launch.launched, true);
assert.equal(launch.inAir, true);
jump.update(0, 30, false);

const ascent = jump.update(0.5, 30, false);
assert.equal(ascent.phase, 'rise');
assert.ok(Math.abs(ascent.progress - 0.25) < 1e-8);
assert.ok(ascent.height > 0);
assert.ok(ascent.pose.bodyPitch < 0, 'the nose pitches upward during ascent');
assert.ok(ascent.heightRatio > 0.65 && ascent.heightRatio < 0.75);

// A second press during the jump is ignored; it cannot cut the arc short.
const cancelAttempt = jump.update(0, 30, true);
assert.equal(cancelAttempt.forcedDrop, false);
assert.equal(cancelAttempt.height, ascent.height);
jump.update(0, 30, false);

const peak = jump.update(0.5, 30, false);
assert.equal(peak.phase, 'fall');
assert.ok(Math.abs(peak.progress - 0.5) < 1e-8);
assert.ok(Math.abs(peak.height - CONFIG.BUMP_JUMP.JUMP.MAX_HEIGHT) < 1e-8);
assert.equal(peak.peakReached, true);

const descending = jump.update(0.5, 30, false);
assert.equal(descending.phase, 'fall');
assert.ok(descending.height < peak.height);
assert.ok(descending.pose.bodyPitch > 0, 'the nose pitches down during descent');

const landing = jump.update(0.5, 30, false);
assert.equal(landing.phase, 'arrival');
assert.equal(landing.inAir, true);
assert.equal(landing.airborne, false);
assert.equal(landing.height, 0);
assert.equal(landing.progress, 1);
assert.equal(landing.forcedDrop, false);
assert.equal(jump.canJump(30), false, 'the normal landing cooldown remains in force');

const locked = new BumpJumpController();
assert.equal(locked.update(0, CONFIG.BUMP_JUMP.JUMP.MIN_SPEED - 0.1, true).launched, false);

const camera = new THREE.PerspectiveCamera(65, 16 / 9, 0.1, 2000);
const chase = new ChaseCamera(camera);
const normalPose = chase.update(1 / 60, 0, 0, 0, 30, false, true);
const player = {
  position: new THREE.Vector3(roadX(0), roadY(0) + CONFIG.CAR.ROOT_GROUND_OFFSET, 0),
  rotation: new THREE.Euler(0, 0, 0),
  userData: {}
};
const jumpCamera = new BumpJumpCamera(camera);
const state = ratio => ({
  inAir: true,
  height: CONFIG.BUMP_JUMP.JUMP.MAX_HEIGHT * ratio,
  heightRatio: ratio,
  phase: ratio < 1 ? 'rise' : 'fall'
});

const cameraStart = jumpCamera.update(1 / 60, state(0), player, [], normalPose);
assert.equal(cameraStart.blend, 0);
assert.ok(camera.position.distanceTo(normalPose.position) < 1e-8);

const cameraMid = jumpCamera.update(1 / 60, state(0.5), player, [], normalPose);
assert.ok(Math.abs(cameraMid.blend - 0.5) < 1e-8);
assert.ok(camera.position.distanceTo(normalPose.position) > 0.1);

const cameraPeak = jumpCamera.update(1 / 60, state(1), player, [], normalPose);
assert.equal(cameraPeak.blend, 1);
assert.ok(camera.position.distanceTo(normalPose.position) > 1);
assert.ok(camera.fov > normalPose.fov);

const cameraReturn = jumpCamera.update(1 / 60, state(0.5), player, [], normalPose);
assert.ok(Math.abs(cameraReturn.blend - 0.5) < 1e-8);
const cameraEnd = jumpCamera.update(1 / 60, state(0), player, [], normalPose);
assert.equal(cameraEnd.blend, 0);
assert.ok(camera.position.distanceTo(normalPose.position) < 1e-8);
assert.ok(Math.abs(camera.quaternion.angleTo(normalPose.quaternion)) < 1e-8);
assert.ok(Math.abs(camera.fov - normalPose.fov) < 1e-8);

jumpCamera.update(1 / 60, state(1), player, [], normalPose);
jumpCamera.interrupt();
assert.equal(jumpCamera.recovering, true);
const recovery = jumpCamera.updateRecovery(1, normalPose);
assert.equal(recovery.complete, true);
assert.equal(jumpCamera.recovering, false);
assert.ok(camera.position.distanceTo(normalPose.position) < 1e-8);

console.log('Bump & Jump two-second arc and smooth camera checks passed.');
