import assert from 'node:assert/strict';
import * as THREE from '../vendor/three.module.js';
import { EnvironmentScenery } from '../src/EnvironmentScenery.js';
import { GeographicField } from '../src/world/GeographicField.js';
import { WorldPlan } from '../src/world/WorldPlan.js';

const scene = new THREE.Scene();
const horizon = new THREE.Group();
scene.add(horizon);
const roadPoint = (distance, lateral = 0) => ({
  x: lateral, y: 0, z: distance
});
const scenery = new EnvironmentScenery(scene, roadPoint, horizon);
const plan = new WorldPlan({ seed: 73 });
const boundary = plan.environmentSpan;
const profile = plan.getTransitionAt(boundary).profile;
const startDistance = boundary - profile.lengthMeters / 2;
const endDistance = boundary + profile.lengthMeters / 2;
const shoreOffset = 12;
const shorelineX = roadPoint(startDistance).x - shoreOffset;
const field = new GeographicField({
  shorelineX, seed: 73, curveAmplitude: 0,
  recedeStartDistance: startDistance,
  recedeEndDistance: endDistance + 900,
  coastRecedeMeters: 520,
  regions: profile.regions
});

scenery.setGeographicJourney({
  worldPlan: plan, field, shorelineX, startDistance, endDistance,
  coastVisibilityEndDistance: endDistance + profile.routeIntent.coastVisibilityTailMeters
});
scenery.reset(0, 0);
scenery.setEnvironment(1, startDistance);
scenery.update(startDistance, 1);

const beachPositions = scenery.coastline.beach.geometry.attributes.position;
const beachWorldZ = beachPositions.getZ(0);
assert.ok(Math.abs(beachPositions.getX(0) - field.getShorelineX(beachWorldZ)) < 1e-4,
  'the beach edge uses the same shoreline coordinate as the geographic field');

const coast = scenery.environments[0];
const beachProp = scenery.props.find(prop => prop.side === -1);
assert.ok(beachProp, 'the outgoing coast retains shoreline props during the journey');
const beachArchetype = coast.archetypes[beachProp.archetypeIndex];
const beachMatrix = new THREE.Matrix4();
beachArchetype.mesh.getMatrixAt(beachProp.slot, beachMatrix);
const beachPosition = new THREE.Vector3();
const beachRotation = new THREE.Quaternion();
const beachScale = new THREE.Vector3();
beachMatrix.decompose(beachPosition, beachRotation, beachScale);
assert.ok(beachScale.x > 0.01, 'shoreline props remain active at the start of the journey');
assert.ok(Math.abs(beachPosition.x -
  (field.getShorelineX(beachProp.z) - beachProp.offset)) < 1e-4,
  'shoreline props remain anchored to the world-space beach rather than following the road');
assert.ok(Math.abs(beachPosition.z - beachProp.z) < 0.01,
  'world-space instance coordinates retain precision within Float32 matrix storage tolerance');
assert.ok(Math.abs(beachPosition.y -
  (0.6 * (1 - beachProp.offset / 48) + 0.015)) < 1e-4,
  'shoreline props rest on the anchored beach surface');

const roadSideProp = scenery.props.find(prop => prop.side === 1);
assert.ok(roadSideProp, 'coastal hillside props remain available on the inland side');
const roadSideArchetype = coast.archetypes[roadSideProp.archetypeIndex];
const roadSideMatrix = new THREE.Matrix4();
roadSideArchetype.mesh.getMatrixAt(roadSideProp.slot, roadSideMatrix);
const roadSidePosition = new THREE.Vector3();
const roadSideRotation = new THREE.Quaternion();
const roadSideScale = new THREE.Vector3();
roadSideMatrix.decompose(roadSidePosition, roadSideRotation, roadSideScale);
assert.ok(roadSideScale.x > 0.01, 'coastal inland vegetation remains visible at the journey entrance');

scenery.update(endDistance, 1);
assert.equal(scenery.coastline.group.visible, true,
  'the coastline remains present through the geographic corridor');
assert.equal(scenery.desertComposition.group.visible, true,
  'the destination composition is active during the inland handoff');
scenery.clearGeographicJourney();
assert.equal(scenery.geographicJourney, null);
assert.equal(scenery.geographicLandmarks.journey, null);
scenery.dispose();
console.log('Geographic journey continuity checks passed.');
