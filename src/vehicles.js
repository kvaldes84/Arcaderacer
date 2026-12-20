import * as THREE from '../vendor/three.module.js';
import { CONFIG } from './config.js';

const cube = new THREE.BoxGeometry(1, 1, 1);
const bodyGeo = new THREE.BufferGeometry();
bodyGeo.setAttribute('position', new THREE.Float32BufferAttribute([
  -1, 0.25, 1.9, 1, 0.25, 1.9, -1, 0.25, -1.9, 1, 0.25, -1.9,
  -0.84, 0.9, 1.35, 0.84, 0.9, 1.35, -0.92, 0.8, -1.7, 0.92, 0.8, -1.7
], 3));
bodyGeo.setIndex([0,1,5,0,5,4,2,6,7,2,7,3,0,4,6,0,6,2,1,3,7,1,7,5,4,5,7,4,7,6,0,2,3,0,3,1]);
bodyGeo.computeVertexNormals();

const cabinGeo = new THREE.BufferGeometry();
cabinGeo.setAttribute('position', new THREE.Float32BufferAttribute([
  -0.78,0.84,0.85, 0.78,0.84,0.85, -0.62,1.55,0.18, 0.62,1.55,0.18,
  -0.72,0.84,-0.95, 0.72,0.84,-0.95
], 3));
cabinGeo.setIndex([0,1,3,0,3,2,2,3,5,2,5,4,0,2,4,1,5,3,0,4,5,0,5,1]);
cabinGeo.computeVertexNormals();

const wheelGeo = new THREE.CylinderGeometry(CONFIG.CAR.WHEEL_RADIUS, CONFIG.CAR.WHEEL_RADIUS, 0.3, 12);
wheelGeo.rotateZ(Math.PI / 2);
const hubGeo = new THREE.CylinderGeometry(CONFIG.CAR.WHEEL_RADIUS * 0.385, CONFIG.CAR.WHEEL_RADIUS * 0.385, 0.315, 10);
hubGeo.rotateZ(Math.PI / 2);
const shadowGeo = new THREE.CircleGeometry(1.65, 20);
const fenderGeo = new THREE.TorusGeometry(CONFIG.CAR.WHEEL_RADIUS * 1.12, 0.065, 6, 18, Math.PI);
fenderGeo.rotateY(Math.PI / 2);
const rimGeo = new THREE.TorusGeometry(CONFIG.CAR.WHEEL_RADIUS * 0.39, 0.035, 6, 14);
rimGeo.rotateY(Math.PI / 2);
const materialCache = new Map();

const VEHICLE_PROFILES = [
  { body: [1.00, 0.94, 1.04], cabin: [1.00, 0.94, 0.98], track: 0.98, wheelbase: 1.00, roof: 1.00, wing: false, stripe: false },
  { body: [1.07, 0.98, 1.08], cabin: [1.03, 1.00, 1.02], track: 1.04, wheelbase: 1.04, roof: 1.03, wing: true, stripe: false },
  { body: [0.98, 0.90, 0.98], cabin: [0.96, 0.88, 0.94], track: 0.98, wheelbase: 0.96, roof: 0.94, wing: false, stripe: false },
  { body: [1.03, 1.02, 1.00], cabin: [1.00, 1.06, 0.96], track: 1.02, wheelbase: 1.00, roof: 1.08, wing: true, stripe: true }
];

function sharedMaterial(color, roughness = 0.7, emissive = 0) {
  const key = [color, roughness, emissive].join(':');
  if (!materialCache.has(key)) {
    materialCache.set(key, new THREE.MeshStandardMaterial({
      color, roughness, flatShading: true,
      emissive, emissiveIntensity: emissive ? 1.5 : 0
    }));
  }
  return materialCache.get(key);
}

function part(parent, geometry, material, x, y, z, sx, sy, sz) {
  const mesh = new THREE.Mesh(geometry, material);
  mesh.position.set(x, y, z);
  mesh.scale.set(sx, sy, sz);
  parent.add(mesh);
  return mesh;
}

export function createCar(color = 0xff315f, style = 0) {
  const profile = VEHICLE_PROFILES[((Math.trunc(style) % VEHICLE_PROFILES.length) + VEHICLE_PROFILES.length) % VEHICLE_PROFILES.length];
  const root = new THREE.Group();
  const body = new THREE.Group();
  root.add(body);

  const dark = sharedMaterial(0x17243a, 0.25);
  const glass = sharedMaterial(0x78d9e7, 0.16);
  const black = sharedMaterial(0x111722);
  const chrome = sharedMaterial(0xd8e3e8, 0.3);
  const head = sharedMaterial(0xfff0a0, 0.25, 0xffd66b);
  const tail = sharedMaterial(0xff183c, 0.25, 0xff0022);
  const paint = sharedMaterial(color, 0.35);

  const shell = new THREE.Mesh(bodyGeo, paint);
  shell.scale.set(...profile.body);
  body.add(shell);
  part(body, cube, dark, 0, 0.29, 1.91 * profile.body[2], 1.85 * profile.body[0], 0.19, 0.16);
  part(body, cube, chrome, 0, 0.62, 1.38, 1.5 * profile.body[0], 0.07, 0.5);
  // Distinct front and rear fascia, side skirts and mirrors give each silhouette more depth.
  part(body, cube, black, 0, 0.53, 1.94 * profile.body[2], 0.92 * profile.body[0], 0.13, 0.045);
  part(body, cube, black, 0, 0.23, 2.00 * profile.body[2], 1.98 * profile.body[0], 0.075, 0.28);
  part(body, cube, black, 0, 0.25, -1.98 * profile.body[2], 1.82 * profile.body[0], 0.11, 0.24);
  for (const side of [-1, 1]) {
    part(body, cube, black, side * 0.96 * profile.body[0], 0.35, -0.08,
      0.13, 0.17, 2.55 * profile.body[2]);
    part(body, cube, dark, side * 0.91 * profile.body[0], 1.02 * profile.roof, 0.42,
      0.24, 0.13, 0.22);
  }
  const cabin = new THREE.Mesh(cabinGeo, dark);
  cabin.scale.set(profile.cabin[0], profile.cabin[1] * profile.roof, profile.cabin[2]);
  body.add(cabin);
  part(body, cube, glass, 0, 1.17 * profile.roof, 0.72, 1.12 * profile.cabin[0], 0.43 * profile.roof, 0.06);
  part(body, cube, glass, 0, 1.16 * profile.roof, -0.77, 1.05 * profile.cabin[0], 0.39 * profile.roof, 0.055);
  for (const side of [-1, 1]) {
    part(body, cube, glass, side * 0.68 * profile.cabin[0], 1.15 * profile.roof, -0.27,
      0.035, 0.39 * profile.roof, 0.86 * profile.cabin[2]);
  }

  if (profile.wing) {
    part(body, cube, black, 0, 1.13 * profile.roof, -1.64 * profile.body[2],
      1.75 * profile.body[0], 0.12, 0.22);
    for (const side of [-1, 1]) {
      part(body, cube, black, side * 0.52 * profile.body[0], 1.01 * profile.roof,
        -1.55 * profile.body[2], 0.09, 0.27, 0.12);
    }
    part(body, cube, paint, 0, 1.4 * profile.roof, -0.2, 1.3 * profile.body[0], 0.08, 0.12);
  }
  if (profile.stripe) {
    for (const side of [-1, 1]) {
      part(body, cube, sharedMaterial(0xf4f0e5, 0.45), side * 0.985, 0.58, -0.15,
        0.045, 0.09, 2.4);
    }
  }

  const wheels = [];
  const wheelX = 0.98 * profile.track;
  const frontZ = 1.15 * profile.wheelbase;
  const rearZ = -1.17 * profile.wheelbase;
  for (const x of [-wheelX, wheelX]) {
    for (const z of [rearZ, frontZ]) {
      const steeringPivot = new THREE.Group();
      steeringPivot.position.set(x, CONFIG.CAR.WHEEL_CENTER_Y, z);
      // Wheels are mounted to the chassis root, not the sprung body, so body roll
      // and suspension motion do not make the tires float or tilt with the shell.
      root.add(steeringPivot);
      const fender = new THREE.Mesh(fenderGeo, paint);
      fender.position.set(x * 1.015, CONFIG.CAR.WHEEL_CENTER_Y, z);
      body.add(fender);

      const tire = new THREE.Mesh(wheelGeo, black);
      steeringPivot.add(tire);
      const hub = new THREE.Mesh(hubGeo, chrome);
      hub.scale.set(0.5, 1, 1);
      tire.add(hub);
      const rim = new THREE.Mesh(rimGeo, chrome);
      rim.position.x = x < 0 ? -0.158 : 0.158;
      tire.add(rim);
      steeringPivot.userData = { tire, front: z === frontZ };
      wheels.push(steeringPivot);
    }
  }

  for (const x of [-0.68, 0.68]) {
    part(body, cube, head, x, 0.72, 1.79 * profile.body[2], 0.35, 0.17, 0.09);
    part(body, cube, tail, x, 0.72, -1.83 * profile.body[2], 0.35, 0.18, 0.09);
  }
  part(body, cube, black, 0, 0.3, -1.84 * profile.body[2], 1.7 * profile.body[0], 0.2, 0.2);

  const shadow = new THREE.Mesh(shadowGeo, new THREE.MeshBasicMaterial({
    color: 0x10121d, transparent: true, opacity: 0.27, depthWrite: false
  }));
  shadow.rotation.x = -Math.PI / 2;
  shadow.position.y = CONFIG.ROAD.SURFACE_HALF_THICKNESS - CONFIG.CAR.ROOT_GROUND_OFFSET;
  shadow.scale.set(1.05 * profile.track, 1.5 * profile.wheelbase, 1);
  root.add(shadow);
  root.userData = {
    wheels, body, profile,
    motion: { phase: 0, lastSpeed: 0 }
  };
  return root;
}

export function animateCar(car, speed, steer, dt) {
  const safeDt = THREE.MathUtils.clamp(Number.isFinite(dt) ? dt : 0, 0, 0.05);
  const speedRatio = THREE.MathUtils.clamp(speed / CONFIG.CAR.MAX_SPEED, 0, 1);
  const steeringAngle = THREE.MathUtils.clamp(-steer * 0.32, -0.32, 0.32);
  for (const pivot of car.userData.wheels) {
    if (pivot.userData.front) {
      pivot.rotation.y = THREE.MathUtils.damp(pivot.rotation.y, steeringAngle, 9, safeDt);
    }
    pivot.userData.tire.rotation.x -= speed * safeDt / Math.max(0.1, CONFIG.CAR.WHEEL_RADIUS);
  }

  const motion = car.userData.motion;
  const acceleration = safeDt > 0 ? (speed - motion.lastSpeed) / safeDt : 0;
  motion.lastSpeed = speed;
  motion.phase += safeDt * (5 + speedRatio * 11);
  const suspension = Math.sin(motion.phase) * 0.012 * speedRatio;
  const body = car.userData.body;
  body.position.y = THREE.MathUtils.damp(body.position.y, suspension, 11, safeDt);
  const lateralLoad = THREE.MathUtils.clamp(steer * speedRatio, -1, 1);
  const pitch = THREE.MathUtils.clamp(-acceleration * 0.0012, -0.045, 0.045);
  body.rotation.z = THREE.MathUtils.damp(body.rotation.z, -lateralLoad * 0.085, 6, safeDt);
  body.rotation.x = THREE.MathUtils.damp(body.rotation.x, pitch, 5, safeDt);
}
