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

const wheelGeo = new THREE.CylinderGeometry(CONFIG.CAR.WHEEL_RADIUS, CONFIG.CAR.WHEEL_RADIUS, 0.3, 9);
wheelGeo.rotateZ(Math.PI / 2);
const hubGeo = new THREE.CylinderGeometry(CONFIG.CAR.WHEEL_RADIUS * 0.385, CONFIG.CAR.WHEEL_RADIUS * 0.385, 0.315, 8);
hubGeo.rotateZ(Math.PI / 2);
const shadowGeo = new THREE.CircleGeometry(1.65, 16);
const materialCache = new Map();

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
  const root = new THREE.Group();
  const body = new THREE.Group();
  root.add(body);

  const dark = sharedMaterial(0x17243a, 0.25);
  const glass = sharedMaterial(0x78d9e7, 0.16);
  const black = sharedMaterial(0x111722);
  const chrome = sharedMaterial(0xd8e3e8, 0.3);
  const head = sharedMaterial(0xfff0a0, 0.25, 0xffd66b);
  const tail = sharedMaterial(0xff183c, 0.25, 0xff0022);

  body.add(new THREE.Mesh(bodyGeo, sharedMaterial(color, 0.35)));
  part(body, cube, dark, 0, 0.29, 1.91, 1.85, 0.19, 0.16);
  part(body, cube, chrome, 0, 0.62, 1.38, 1.5, 0.07, 0.5);
  body.add(new THREE.Mesh(cabinGeo, dark));
  part(body, cube, glass, 0, 1.17, 0.72, 1.12, 0.43, 0.06);
  part(body, cube, glass, 0, 1.16, -0.77, 1.05, 0.39, 0.055);
  for (const side of [-1, 1]) part(body, cube, glass, side * 0.68, 1.15, -0.27, 0.035, 0.39, 0.86);

  if (style !== 2) {
    part(body, cube, black, 0, 1.13, -1.64, 1.75, 0.12, 0.22);
    part(body, cube, black, -0.52, 1.01, -1.55, 0.09, 0.27, 0.12);
    part(body, cube, black, 0.52, 1.01, -1.55, 0.09, 0.27, 0.12);
  }
  if (style === 1) part(body, cube, sharedMaterial(color, 0.35), 0, 1.4, -0.2, 1.3, 0.08, 0.12);
  if (style === 3) {
    for (const side of [-1, 1]) {
      part(body, cube, sharedMaterial(0xf4f0e5, 0.45), side * 0.985, 0.58, -0.15, 0.045, 0.09, 2.4);
    }
  }

  const wheels = [];
  for (const x of [-0.98, 0.98]) {
    for (const z of [-1.17, 1.15]) {
      const wheel = new THREE.Mesh(wheelGeo, black);
      wheel.position.set(x, CONFIG.CAR.WHEEL_CENTER_Y, z);
      body.add(wheel);
      wheels.push(wheel);
      const hub = new THREE.Mesh(hubGeo, chrome);
      hub.position.set(x, CONFIG.CAR.WHEEL_CENTER_Y, z);
      hub.scale.set(0.5, 1, 1);
      body.add(hub);
    }
  }
  for (const x of [-0.68, 0.68]) {
    part(body, cube, head, x, 0.72, 1.79, 0.35, 0.17, 0.09);
    part(body, cube, tail, x, 0.72, -1.83, 0.35, 0.18, 0.09);
  }
  part(body, cube, black, 0, 0.3, -1.84, 1.7, 0.2, 0.2);

  const shadow = new THREE.Mesh(shadowGeo, new THREE.MeshBasicMaterial({
    color: 0x10121d, transparent: true, opacity: 0.27, depthWrite: false
  }));
  shadow.rotation.x = -Math.PI / 2;
  shadow.position.y = CONFIG.ROAD.SURFACE_HALF_THICKNESS - CONFIG.CAR.ROOT_GROUND_OFFSET;
  shadow.scale.set(1, 1.5, 1);
  root.add(shadow);
  root.userData = { wheels, body };
  return root;
}

export function animateCar(car, speed, steer, dt) {
  for (const wheel of car.userData.wheels) wheel.rotation.x -= speed * dt * 0.18;
  car.userData.body.rotation.z = THREE.MathUtils.damp(car.userData.body.rotation.z, -steer * 0.14, 5, dt);
  car.userData.body.rotation.x = THREE.MathUtils.damp(car.userData.body.rotation.x, -speed / 76 * 0.035, 4, dt);
}
