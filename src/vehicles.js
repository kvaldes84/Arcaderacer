import * as THREE from '../vendor/three.module.js';
import { CONFIG, getTrafficVehicleSpec } from './config.js';

const cube = new THREE.BoxGeometry(1, 1, 1);
const bodyGeo = new THREE.BufferGeometry();
bodyGeo.setAttribute('position', new THREE.Float32BufferAttribute([
  -1, 0.25, 1.9, 1, 0.25, 1.9, -1, 0.25, -1.9, 1, 0.25, -1.9,
  -0.84, 0.9, 1.35, 0.84, 0.9, 1.35, -0.92, 0.8, -1.7, 0.92, 0.8, -1.7
], 3));
bodyGeo.setIndex([0,1,5,0,5,4,2,6,7,2,7,3,0,4,6,0,6,2,1,3,7,1,7,5,4,5,7,4,7,6,0,2,3,0,3,1]);
bodyGeo.computeVertexNormals();

// Shared low-poly cabin glazing. Each pane follows the sloped sports-car
// greenhouse rather than using upright rectangular blocks.
function quadGeometry(points) {
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.Float32BufferAttribute(points.flat(), 3));
  geometry.setIndex([0, 1, 2, 0, 2, 3]);
  geometry.computeVertexNormals();
  return geometry;
}

const windshieldGeo = quadGeometry([
  [-0.775, 0.88, 0.86], [0.775, 0.88, 0.86],
  [0.60, 1.52, 0.18], [-0.60, 1.52, 0.18]
]);
const rearGlassGeo = quadGeometry([
  [-0.58, 1.50, -0.42], [0.58, 1.50, -0.42],
  [0.72, 0.86, -0.95], [-0.72, 0.86, -0.95]
]);
const roofGeo = quadGeometry([
  [-0.60, 1.54, 0.18], [0.60, 1.54, 0.18],
  [0.58, 1.50, -0.42], [-0.58, 1.50, -0.42]
]);
const sideFrontGlassGeo = side => quadGeometry([
  [side * 0.775, 0.89, 0.84], [side * 0.75, 0.87, -0.18],
  [side * 0.60, 1.50, -0.18], [side * 0.60, 1.52, 0.18]
]);
const sideRearGlassGeo = side => quadGeometry([
  [side * 0.75, 0.87, -0.18], [side * 0.72, 0.86, -0.95],
  [side * 0.58, 1.48, -0.42], [side * 0.60, 1.50, -0.18]
]);
const sideGlassGeometries = [-1, 1].map(side => ({
  front: sideFrontGlassGeo(side),
  rear: sideRearGlassGeo(side)
}));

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
  // A continuous coupe cabin: raked front and rear glass, inset side
  // windows, painted roof, and three connected pillars on each side.
  const cabin = new THREE.Group();
  cabin.scale.set(profile.cabin[0], profile.cabin[1] * profile.roof, profile.cabin[2]);
  body.add(cabin);
  glass.side = THREE.DoubleSide;
  glass.needsUpdate = true;
  cabin.add(new THREE.Mesh(windshieldGeo, glass));
  cabin.add(new THREE.Mesh(rearGlassGeo, glass));
  cabin.add(new THREE.Mesh(roofGeo, paint));
  for (let i = 0; i < 2; i++) {
    const side = i === 0 ? -1 : 1;
    const panes = sideGlassGeometries[i];
    cabin.add(new THREE.Mesh(panes.front, glass));
    cabin.add(new THREE.Mesh(panes.rear, glass));
  }
  const addCabinBeam = (start, end, width = 0.065, depth = 0.075, material = paint) => {
    const direction = new THREE.Vector3().subVectors(
      new THREE.Vector3(...end), new THREE.Vector3(...start)
    );
    const beam = new THREE.Mesh(cube, material);
    beam.position.set(
      (start[0] + end[0]) * 0.5,
      (start[1] + end[1]) * 0.5,
      (start[2] + end[2]) * 0.5
    );
    beam.scale.set(width, direction.length(), depth);
    beam.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), direction.normalize());
    cabin.add(beam);
  };
  for (const side of [-1, 1]) {
    const lowerFront = [side * 0.775, 0.88, 0.84];
    const upperFront = [side * 0.60, 1.52, 0.18];
    const lowerMid = [side * 0.75, 0.86, -0.18];
    const upperMid = [side * 0.60, 1.50, -0.18];
    const lowerRear = [side * 0.72, 0.84, -0.95];
    const upperRear = [side * 0.58, 1.48, -0.42];
    addCabinBeam(lowerFront, upperFront, 0.075, 0.085); // A pillar
    addCabinBeam(lowerMid, upperMid, 0.065, 0.08); // B pillar
    addCabinBeam(lowerRear, upperRear, 0.075, 0.085); // C pillar
    addCabinBeam(upperFront, upperRear, 0.055, 0.07); // roof-side rail
    addCabinBeam(lowerFront, lowerRear, 0.045, 0.055, dark); // beltline
  }
  addCabinBeam([-0.775, 0.88, 0.84], [0.775, 0.88, 0.84], 0.045, 0.055, dark);
  addCabinBeam([-0.60, 1.52, 0.18], [0.60, 1.52, 0.18], 0.055, 0.07);
  addCabinBeam([-0.58, 1.48, -0.42], [0.58, 1.48, -0.42], 0.05, 0.065);
  addCabinBeam([-0.72, 0.86, -0.95], [0.72, 0.86, -0.95], 0.045, 0.055, dark);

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

  const ownedGeometries = [];
  const ownedMaterials = [];
  const shadowMaterial = new THREE.MeshBasicMaterial({
    color: 0x10121d, transparent: true, opacity: 0.27, depthWrite: false
  });
  ownedMaterials.push(shadowMaterial);
  const shadow = new THREE.Mesh(shadowGeo, shadowMaterial);
  shadow.rotation.x = -Math.PI / 2;
  shadow.position.y = CONFIG.ROAD.SURFACE_HALF_THICKNESS - CONFIG.CAR.ROOT_GROUND_OFFSET;
  shadow.scale.set(1.05 * profile.track, 1.5 * profile.wheelbase, 1);
  root.add(shadow);

  // Bright arcade-style ground reticle replaces the low-contrast shadow
  // during Bump & Jump. It remains on the road plane as the car rises.
  const jumpTarget = new THREE.Group();
  const targetMaterials = [
    new THREE.MeshBasicMaterial({ color: 0x42f5ff, transparent: true, opacity: 0.96, depthWrite: false }),
    new THREE.MeshBasicMaterial({ color: 0xff4bd8, transparent: true, opacity: 0.92, depthWrite: false }),
    new THREE.MeshBasicMaterial({ color: 0xffe66d, transparent: true, opacity: 0.98, depthWrite: false })
  ];
  ownedMaterials.push(...targetMaterials);
  const addTargetRing = (radius, tube, material, arc = Math.PI * 2, rotation = 0) => {
    const geometry = new THREE.TorusGeometry(radius, tube, 4, 40, arc);
    ownedGeometries.push(geometry);
    const ring = new THREE.Mesh(geometry, material);
    ring.rotation.x = -Math.PI / 2;
    ring.rotation.z = rotation;
    jumpTarget.add(ring);
  };
  addTargetRing(1.58, 0.055, targetMaterials[0], Math.PI * 0.43, 0);
  addTargetRing(1.58, 0.055, targetMaterials[0], Math.PI * 0.43, Math.PI / 2);
  addTargetRing(1.08, 0.035, targetMaterials[1]);
  addTargetRing(0.40, 0.045, targetMaterials[2]);
  const targetBar = new THREE.BoxGeometry(0.12, 0.035, 0.64);
  ownedGeometries.push(targetBar);
  for (const angle of [0, Math.PI / 2, Math.PI, Math.PI * 1.5]) {
    const tick = new THREE.Mesh(targetBar, targetMaterials[2]);
    tick.rotation.y = angle;
    tick.position.set(Math.sin(angle) * 1.83, 0, Math.cos(angle) * 1.83);
    jumpTarget.add(tick);
  }
  jumpTarget.position.y = shadow.position.y + 0.06;
  jumpTarget.visible = false;
  root.add(jumpTarget);

  root.userData = {
    wheels, body, profile, shadow, jumpTarget,
    shadowBaseY: shadow.position.y,
    shadowBaseScale: shadow.scale.clone(),
    shadowBaseOpacity: shadow.material.opacity,
    motion: { phase: 0, lastSpeed: 0 },
    driverWindowAnchor: new THREE.Vector3(-1.12, 1.22, 0.2),
    bumpJumpOwnedResources: { geometries: ownedGeometries, materials: ownedMaterials }
  };
  return root;
}


// Procedural civilian traffic models. Their geometry, wheelbase, roof height and
// collision envelope are defined in TRAFFIC_FLEET; they are not scaled player cars.
const heavyShadowGeometry = new THREE.CircleGeometry(1, 20);
const heavyShadowMaterial = new THREE.MeshBasicMaterial({
  color: 0x10121d, transparent: true, opacity: 0.28, depthWrite: false
});
const heavyWheelGeometryCache = new Map();
const trafficWheelArchGeometryCache = new Map();

function trafficBox(parent, material, x, y, z, width, height, depth) {
  return part(parent, cube, material, x, y, z, width, height, depth);
}

function trafficWheel(root, wheels, x, z, spec, front = false, tireWidth = 0.28) {
  const radius = spec.wheelRadius;
  const key = radius + ':' + tireWidth;
  let geometry = heavyWheelGeometryCache.get(key);
  if (!geometry) {
    const tire = new THREE.CylinderGeometry(radius, radius, tireWidth, 16, 1, false);
    tire.rotateZ(Math.PI / 2);
    const hub = new THREE.CylinderGeometry(radius * 0.52, radius * 0.52, tireWidth + 0.015, 12);
    hub.rotateZ(Math.PI / 2);
    const rim = new THREE.TorusGeometry(radius * 0.56, 0.035, 6, 16);
    rim.rotateY(Math.PI / 2);
    geometry = { tire, hub, rim };
    heavyWheelGeometryCache.set(key, geometry);
  }

  const rubber = sharedMaterial(0x11151c, 0.94);
  const metal = sharedMaterial(0xb9c4cc, 0.32);
  const pivot = new THREE.Group();
  pivot.position.set(x, spec.wheelCenterY, z);
  const tire = new THREE.Mesh(geometry.tire, rubber);
  pivot.add(tire);
  tire.add(new THREE.Mesh(geometry.hub, metal));
  const rim = new THREE.Mesh(geometry.rim, metal);
  rim.position.x = Math.sign(x || 1) * tireWidth * 0.31;
  tire.add(rim);
  root.add(pivot);
  pivot.userData = { tire, front };
  wheels.push(pivot);
  return pivot;
}

function trafficWheelArch(parent, material, x, z, spec) {
  const key = spec.wheelRadius;
  let geometry = trafficWheelArchGeometryCache.get(key);
  if (!geometry) {
    geometry = new THREE.TorusGeometry(spec.wheelRadius * 1.1, 0.075, 7, 18, Math.PI);
    geometry.rotateY(Math.PI / 2);
    trafficWheelArchGeometryCache.set(key, geometry);
  }
  const arch = new THREE.Mesh(geometry, material);
  arch.userData.isTrafficWheelArch = true;
  arch.position.set(x, spec.wheelCenterY, z);
  parent.add(arch);
}

function finishTrafficModel(root, body, wheels, spec, extra = {}) {
  const rootGroundOffset = CONFIG.ROAD.SURFACE_HALF_THICKNESS -
    (spec.wheelCenterY - spec.wheelRadius);
  const shadow = new THREE.Mesh(heavyShadowGeometry, heavyShadowMaterial);
  shadow.rotation.x = -Math.PI / 2;
  shadow.position.y = CONFIG.ROAD.SURFACE_HALF_THICKNESS - rootGroundOffset;
  shadow.scale.set(spec.width * 0.46, spec.length * 0.45, 1);
  root.add(shadow);
  root.userData = {
    wheels, body, shadow, motion: { phase: 0, lastSpeed: 0 },
    vehicleType: spec.id, dimensions: spec,
    halfWidth: spec.width / 2, halfLength: spec.length / 2,
    rootGroundOffset,
    bumpJumpOwnedResources: { geometries: [], materials: [] },
    ...extra
  };
  return root;
}

function createTrafficSUV(color, spec) {
  const root = new THREE.Group();
  const body = new THREE.Group();
  root.add(body);
  const paint = sharedMaterial(color, 0.42);
  const dark = sharedMaterial(0x172536, 0.32);
  const glass = sharedMaterial(0x78c9d8, 0.2);
  const black = sharedMaterial(0x111722, 0.8);
  const chrome = sharedMaterial(0xc9d5db, 0.3);
  const head = sharedMaterial(0xffefad, 0.23, 0xffd98a);
  const tail = sharedMaterial(0xff183c, 0.25, 0xff0022);
  const wheels = [];

  trafficBox(body, dark, 0, 0.78, 0, 2.02, 0.34, 4.28);
  trafficBox(body, paint, 0, 0.99, -0.05, 2.08, 0.7, 4.26);
  trafficBox(body, paint, 0, 1.19, 1.43, 2.04, 0.36, 1.15);
  trafficBox(body, dark, 0, 0.62, 0, 2.12, 0.16, 4.35);
  trafficBox(body, black, 0, 0.55, 2.34, 2.16, 0.18, 0.13);
  trafficBox(body, black, 0, 0.55, -2.34, 2.16, 0.18, 0.13);

  // Upright greenhouse, inset glass and raised roof distinguish the SUV profile.
  trafficBox(body, paint, 0, 1.49, -0.23, 1.86, 0.66, 2.55);
  trafficBox(body, paint, 0, 1.78, -0.23, 1.92, 0.18, 2.62);
  trafficBox(body, glass, 0, 1.52, 1.08, 1.62, 0.48, 0.055).rotation.x = -0.34;
  trafficBox(body, glass, 0, 1.52, -1.52, 1.58, 0.45, 0.055).rotation.x = 0.32;
  for (const side of [-1, 1]) {
    trafficBox(body, glass, side * 0.94, 1.53, -0.28, 0.045, 0.42, 1.08);
    trafficBox(body, dark, side * 0.94, 1.42, 0.32, 0.09, 0.12, 0.08);
    trafficBox(body, black, side * 1.22, 1.52, 0.98, 0.22, 0.15, 0.26);
    trafficBox(body, chrome, side * 1.08, 0.77, 0, 0.05, 0.08, 2.45);
  }
  trafficBox(body, black, 0, 0.96, 2.23, 0.9, 0.25, 0.045);
  trafficBox(body, chrome, 0, 1.03, 2.27, 0.74, 0.08, 0.04);
  for (const x of [-0.78, 0.78]) {
    trafficBox(body, head, x, 1.15, 2.22, 0.34, 0.2, 0.07);
    trafficBox(body, tail, x, 1.12, -2.17, 0.25, 0.34, 0.07);
  }
  for (const z of [-1.52, 1.52]) {
    for (const side of [-1, 1]) trafficWheelArch(body, black, side * 1.02, z, spec);
  }
  for (const z of [-1.55, 1.55]) {
    for (const side of [-1, 1]) trafficWheel(root, wheels, side * 1.02, z, spec, z > 0, 0.27);
  }
  return finishTrafficModel(root, body, wheels, spec);
}

function createTrafficPickup(color, spec) {
  const root = new THREE.Group();
  const body = new THREE.Group();
  root.add(body);
  const paint = sharedMaterial(color, 0.4);
  const dark = sharedMaterial(0x182536, 0.34);
  const glass = sharedMaterial(0x7ccbd9, 0.2);
  const black = sharedMaterial(0x101720, 0.82);
  const chrome = sharedMaterial(0xc6d2d8, 0.32);
  const head = sharedMaterial(0xffefad, 0.23, 0xffd98a);
  const tail = sharedMaterial(0xff183c, 0.25, 0xff0022);
  const wheels = [];

  trafficBox(body, dark, 0, 0.72, 0, 2.12, 0.34, 5.35);
  trafficBox(body, paint, 0, 0.98, 0.1, 2.16, 0.62, 5.25);
  trafficBox(body, paint, 0, 1.17, 2.02, 2.08, 0.34, 1.32);
  trafficBox(body, black, 0, 0.59, 2.87, 2.18, 0.18, 0.14);
  trafficBox(body, black, 0, 0.59, -2.86, 2.18, 0.18, 0.14);

  // Separate cab, glazing and open bed with stamped side rails and tailgate.
  trafficBox(body, paint, 0, 1.43, 0.67, 1.9, 0.82, 1.92);
  trafficBox(body, paint, 0, 1.88, 0.67, 1.94, 0.18, 1.98);
  trafficBox(body, glass, 0, 1.55, 1.67, 1.62, 0.55, 0.06).rotation.x = -0.3;
  trafficBox(body, glass, 0, 1.55, -0.32, 1.55, 0.5, 0.055).rotation.x = 0.28;
  for (const side of [-1, 1]) {
    trafficBox(body, glass, side * 0.96, 1.53, 0.68, 0.045, 0.47, 0.84);
    trafficBox(body, dark, side * 0.96, 1.17, 0.68, 0.1, 0.12, 0.08);
    trafficBox(body, black, side * 1.29, 1.54, 1.4, 0.2, 0.14, 0.25);
    trafficBox(body, dark, side * 0.98, 1.0, -1.55, 0.15, 0.4, 2.22);
    trafficBox(body, paint, side * 0.98, 1.22, -1.55, 0.14, 0.18, 2.22);
  }
  trafficBox(body, dark, 0, 1.02, -1.55, 1.92, 0.16, 2.22);
  trafficBox(body, paint, 0, 1.2, -2.63, 2.0, 0.52, 0.16);
  trafficBox(body, black, 0, 0.98, 2.75, 0.95, 0.24, 0.06);
  trafficBox(body, chrome, 0, 1.06, 2.79, 0.78, 0.07, 0.035);
  for (const x of [-0.78, 0.78]) {
    trafficBox(body, head, x, 1.13, 2.7, 0.32, 0.18, 0.08);
    trafficBox(body, tail, x, 1.13, -2.72, 0.22, 0.34, 0.07);
  }
  for (const z of [-1.83, 1.8]) {
    for (const side of [-1, 1]) trafficWheelArch(body, black, side * 1.08, z, spec);
  }
  for (const z of [-1.83, 1.8]) {
    for (const side of [-1, 1]) trafficWheel(root, wheels, side * 1.08, z, spec, z > 0, 0.28);
  }
  return finishTrafficModel(root, body, wheels, spec);
}

function createTrafficBoxTruck(color, spec) {
  const root = new THREE.Group();
  const cab = new THREE.Group();
  const cargo = new THREE.Group();
  root.add(cargo, cab);
  const paint = sharedMaterial(color, 0.42);
  const cargoPaint = sharedMaterial(0xe4e8e9, 0.78);
  const dark = sharedMaterial(0x1a2735, 0.42);
  const glass = sharedMaterial(0x83cbd7, 0.2);
  const black = sharedMaterial(0x101720, 0.86);
  const chrome = sharedMaterial(0xbec9d0, 0.3);
  const head = sharedMaterial(0xffefad, 0.22, 0xffd98a);
  const tail = sharedMaterial(0xf21e3f, 0.25, 0xff001e);
  const marker = sharedMaterial(0xffb643, 0.3, 0xff8b24);
  const wheels = [];

  trafficBox(root, dark, 0, 0.85, -0.05, 2.25, 0.3, 6.85);
  trafficBox(cargo, cargoPaint, 0, 2.55, -1.05, 2.46, 2.7, 4.78);
  trafficBox(cargo, chrome, 0, 1.19, -1.05, 2.5, 0.12, 4.86);
  trafficBox(cargo, dark, 0, 1.05, -1.05, 2.42, 0.18, 4.82);
  // Side ribs, marker lamps and rub rails establish a commercial cargo body.
  for (const side of [-1, 1]) {
    for (let i = 0; i < 6; i++) {
      trafficBox(cargo, chrome, side * 1.235, 2.55, -2.92 + i * 0.75, 0.025, 2.45, 0.035);
      trafficBox(cargo, marker, side * 1.26, 1.42, -3.2 + i * 0.82, 0.035, 0.12, 0.18);
    }
    trafficBox(cargo, dark, side * 1.25, 1.34, -1.05, 0.06, 0.16, 4.7);
  }
  trafficBox(cargo, cargoPaint, 0, 2.55, -3.47, 2.42, 2.58, 0.08);
  trafficBox(cargo, dark, 0, 2.55, -3.53, 2.5, 2.72, 0.07);
  trafficBox(cargo, cargoPaint, 0, 2.55, -3.575, 2.36, 2.54, 0.035);
  for (const x of [-0.58, 0.58]) {
    trafficBox(cargo, chrome, x, 2.55, -3.61, 0.055, 2.5, 0.04);
    trafficBox(cargo, chrome, x, 2.55, -3.63, 0.018, 2.48, 0.035);
  }
  trafficBox(cargo, chrome, 0, 2.55, -3.64, 0.035, 2.5, 0.03);
  trafficBox(cargo, black, 0, 0.56, -3.61, 2.45, 0.2, 0.16);
  for (const x of [-1.08, 1.08]) {
    trafficBox(cargo, tail, x, 0.88, -3.64, 0.2, 0.42, 0.07);
    trafficBox(cargo, marker, x, 1.24, -3.61, 0.12, 0.08, 0.05);
  }

  trafficBox(cab, paint, 0, 1.65, 2.3, 2.34, 1.95, 2.5);
  trafficBox(cab, paint, 0, 3.22, 2.33, 2.36, 0.2, 2.48);
  trafficBox(cab, dark, 0, 0.72, 2.3, 2.4, 0.22, 2.58);
  trafficBox(cab, glass, 0, 2.33, 3.58, 1.94, 0.82, 0.07);
  trafficBox(cab, glass, 0, 2.33, 1.03, 1.76, 0.75, 0.07);
  for (const side of [-1, 1]) {
    trafficBox(cab, glass, side * 1.18, 2.35, 2.2, 0.05, 0.66, 0.92);
    trafficBox(cab, black, side * 1.27, 2.52, 3.15, 0.2, 0.14, 0.26);
    trafficBox(cab, chrome, side * 1.18, 1.13, 2.2, 0.055, 0.12, 0.82);
    trafficBox(cab, head, side * 0.86, 1.2, 3.58, 0.34, 0.2, 0.07);
    trafficBox(cab, marker, side * 1.1, 3.34, 3.35, 0.12, 0.08, 0.08);
  }
  trafficBox(cab, black, 0, 1.0, 3.6, 0.94, 0.3, 0.06);
  trafficBox(cab, chrome, 0, 1.05, 3.64, 0.8, 0.11, 0.04);
  trafficBox(cab, black, 0, 0.62, 3.7, 2.42, 0.2, 0.14);
  for (const z of [-2.45, -1.65]) {
    for (const side of [-1, 1]) {
      trafficWheel(root, wheels, side * 0.98, z, spec, false, 0.27);
      trafficWheel(root, wheels, side * 1.19, z, spec, false, 0.27);
    }
  }
  for (const side of [-1, 1]) trafficWheel(root, wheels, side * 1.02, 2.62, spec, true, 0.28);
  return finishTrafficModel(root, cab, wheels, spec, { trailerBody: cargo });
}

function createTrafficSemi(color, spec) {
  const root = new THREE.Group();
  const tractor = new THREE.Group();
  const trailer = new THREE.Group();
  root.add(trailer, tractor);
  const cabPaint = sharedMaterial(color, 0.35);
  const trailerPaint = sharedMaterial(0xe3e8ec, 0.78);
  const dark = sharedMaterial(0x172332, 0.38);
  const glass = sharedMaterial(0x83cbd7, 0.18);
  const black = sharedMaterial(0x101720, 0.88);
  const chrome = sharedMaterial(0xc5d0d6, 0.28);
  const head = sharedMaterial(0xfff0b2, 0.22, 0xffd98a);
  const tail = sharedMaterial(0xf31e42, 0.25, 0xff001e);
  const redReflector = sharedMaterial(0xe6494c, 0.42);
  const wheels = [];

  // U.S.-style 53-foot dry-van trailer: 16.1 m long and 2.5 m wide.
  trafficBox(trailer, dark, 0, 0.9, -3.5, 2.45, 0.32, 16.05);
  trafficBox(trailer, trailerPaint, 0, 2.65, -3.5, 2.5, 2.6, 16.0);
  trafficBox(trailer, chrome, 0, 1.32, -3.5, 2.53, 0.12, 16.05);
  trafficBox(trailer, black, 0, 1.05, -3.5, 2.46, 0.16, 16.08);

  for (const side of [-1, 1]) {
    for (let i = 0; i < 17; i++) {
      const z = -11.1 + i * 0.95;
      trafficBox(trailer, chrome, side * 1.252, 2.65, z, 0.018, 2.48, 0.03);
      trafficBox(trailer, redReflector, side * 1.275, 1.38, z, 0.035, 0.1, 0.18);
    }
    trafficBox(trailer, cabPaint, side * 1.275, 1.55, -3.5, 0.045, 0.12, 15.8);
  }
  trafficBox(trailer, trailerPaint, 0, 2.65, -11.57, 2.48, 2.52, 0.06);
  trafficBox(trailer, dark, 0, 2.65, -11.62, 2.54, 2.64, 0.06);
  for (const x of [-0.62, 0.62]) {
    trafficBox(trailer, trailerPaint, x, 2.65, -11.66, 1.18, 2.42, 0.035);
    trafficBox(trailer, chrome, x, 2.65, -11.69, 0.05, 2.43, 0.035);
  }
  trafficBox(trailer, chrome, 0, 2.65, -11.70, 0.04, 2.45, 0.035);
  trafficBox(trailer, black, 0, 0.58, -11.62, 2.5, 0.22, 0.2);
  for (const x of [-1.06, 1.06]) {
    trafficBox(trailer, tail, x, 0.9, -11.65, 0.2, 0.42, 0.08);
    trafficBox(trailer, redReflector, x, 1.23, -11.64, 0.1, 0.08, 0.06);
  }
  trafficBox(trailer, chrome, 0, 0.76, -11.62, 1.7, 0.11, 0.18);

  // Long-nose tractor sits forward of the trailer. Cab, hood, steps, exhaust
  // stacks and fifth wheel remain independently detailed from the trailer.
  trafficBox(root, dark, 0, 0.86, 6.3, 2.28, 0.3, 7.2);
  trafficBox(tractor, cabPaint, 0, 2.15, 6.5, 2.42, 2.75, 2.72);
  trafficBox(tractor, cabPaint, 0, 3.62, 6.5, 2.46, 0.22, 2.78);
  trafficBox(tractor, cabPaint, 0, 1.22, 8.82, 2.26, 0.74, 2.35);
  trafficBox(tractor, dark, 0, 0.88, 9.0, 2.35, 0.22, 2.55);
  trafficBox(tractor, glass, 0, 2.75, 7.92, 2.02, 0.78, 0.07);
  trafficBox(tractor, glass, 0, 2.75, 5.15, 1.72, 0.72, 0.07);
  trafficBox(tractor, black, 0, 1.18, 9.98, 1.18, 0.8, 0.06);
  trafficBox(tractor, chrome, 0, 1.2, 10.02, 1.02, 0.64, 0.035);
  trafficBox(tractor, black, 0, 0.63, 10.07, 2.5, 0.2, 0.18);
  for (let i = 0; i < 7; i++) {
    trafficBox(tractor, dark, -0.45 + i * 0.15, 1.2, 10.045, 0.035, 0.48, 0.018);
  }
  for (const side of [-1, 1]) {
    trafficBox(tractor, glass, side * 1.22, 2.68, 6.55, 0.05, 0.72, 0.92);
    trafficBox(tractor, black, side * 1.45, 2.62, 7.72, 0.22, 0.16, 0.32);
    trafficBox(tractor, chrome, side * 1.13, 1.0, 4.7, 0.42, 0.38, 1.1);
    trafficBox(tractor, dark, side * 1.13, 1.35, 4.7, 0.24, 0.1, 1.0);
    trafficBox(tractor, chrome, side * 1.17, 2.5, 5.15, 0.12, 1.9, 0.16);
    trafficBox(tractor, black, side * 1.17, 2.48, 5.15, 0.19, 1.8, 0.22);
    trafficBox(tractor, head, side * 0.9, 1.26, 9.97, 0.34, 0.22, 0.08);
    trafficBox(tractor, redReflector, side * 1.22, 3.76, 7.55, 0.12, 0.1, 0.12);
  }
  trafficBox(root, chrome, 0, 1.22, 4.35, 2.4, 0.14, 0.8);
  for (const z of [4.65, 5.55]) {
    for (const side of [-1, 1]) {
      trafficWheel(root, wheels, side * 0.98, z, spec, false, 0.3);
      trafficWheel(root, wheels, side * 1.23, z, spec, false, 0.3);
    }
  }
  for (const side of [-1, 1]) {
    trafficWheel(root, wheels, side * 1.04, 8.55, spec, true, 0.3);
    for (const z of [-8.8, -10.1]) {
      trafficWheel(root, wheels, side * 0.98, z, spec, false, 0.3);
      trafficWheel(root, wheels, side * 1.23, z, spec, false, 0.3);
    }
  }
  return finishTrafficModel(root, tractor, wheels, spec, { trailerBody: trailer });
}


function createCamaroIROCShellGeometry() {
  // Stations run from the short rear deck to the long, low hood (+Z is forward).
  // Four vertices per station give the body a faceted shoulder, lower sill and
  // changing hood/deck height without adding dense hidden topology.
  const stations = [
    [-2.4385, 0.70, 0.76, 0.25, 0.66],
    [-2.05,   0.86, 0.90, 0.24, 0.73],
    [-1.25,   0.91, 0.925, 0.23, 0.78],
    [-0.20,   0.91, 0.925, 0.23, 0.79],
    [0.85,    0.91, 0.925, 0.23, 0.80],
    [1.55,    0.89, 0.90, 0.24, 0.75],
    [2.05,    0.82, 0.84, 0.25, 0.65],
    [2.4385,  0.72, 0.74, 0.28, 0.54]
  ];
  const positions = [];
  const indices = [];
  for (const [z, lowerHalf, upperHalf, bottomY, topY] of stations) {
    positions.push(
      -lowerHalf, bottomY, z,
       lowerHalf, bottomY, z,
      -upperHalf, topY, z,
       upperHalf, topY, z
    );
  }
  const quad = (a, b, c, d) => indices.push(a, b, c, a, c, d);
  for (let i = 0; i < stations.length - 1; i++) {
    const a = i * 4;
    const b = (i + 1) * 4;
    quad(a, b, b + 2, a + 2);         // left flank
    quad(a + 1, a + 3, b + 3, b + 1); // right flank
    quad(a + 2, b + 2, b + 3, a + 3); // upper body surface
    quad(a, a + 1, b + 1, b);         // underside
  }
  const rear = 0;
  const front = (stations.length - 1) * 4;
  quad(rear, rear + 2, rear + 3, rear + 1);
  quad(front, front + 1, front + 3, front + 2);
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geometry.setIndex(indices);
  geometry.computeVertexNormals();
  return geometry;
}

export function createCamaroIROCZ() {
  const LENGTH = 4.877;
  const WIDTH = 1.850;
  const HEIGHT = 1.275;
  const WHEELBASE = 2.565;
  const WHEEL_TRACK = WIDTH * 0.83;
  const WHEEL_RADIUS = LENGTH * 0.133 / 2;
  const WHEEL_WIDTH = 0.26;
  const WHEEL_CENTER_Y = WHEEL_RADIUS + 0.04;
  const FRONT_AXLE_Z = 1.24;
  const REAR_AXLE_Z = FRONT_AXLE_Z - WHEELBASE;
  const ROOT_GROUND_OFFSET = CONFIG.ROAD.SURFACE_HALF_THICKNESS -
    (WHEEL_CENTER_Y - WHEEL_RADIUS);

  const root = new THREE.Group();
  const body = new THREE.Group();
  root.add(body);

  // The seven standard-material roles and four basic-material roles mirror
  // the existing car's material approach; the body and cladding use two colors.
  const dark = sharedMaterial(0x17243a, 0.25);
  const glass = sharedMaterial(0x78d9e7, 0.16);
  const black = sharedMaterial(0x111722);
  const chrome = sharedMaterial(0xd8e3e8, 0.3);
  const head = sharedMaterial(0xfff0a0, 0.25, 0xffd66b);
  const tail = sharedMaterial(0xff183c, 0.25, 0xff0022);
  const paint = sharedMaterial(0x267bd0, 0.35);
  const ownedGeometries = [];
  const ownedMaterials = [];

  const shellGeometry = createCamaroIROCShellGeometry();
  ownedGeometries.push(shellGeometry);
  const shell = new THREE.Mesh(shellGeometry, paint);
  shell.material.side = THREE.DoubleSide;
  shell.material.needsUpdate = true;
  body.add(shell);

  // Dark undertray, IROC-style lower cladding, deep front air dam and rear valance.
  part(body, cube, dark, 0, 0.225, -0.02, 1.72, 0.13, 4.40);
  part(body, cube, black, 0, 0.23, 2.365, 1.80, 0.12, 0.14);
  part(body, cube, black, 0, 0.31, -2.365, 1.78, 0.17, 0.14);
  for (const side of [-1, 1]) {
    part(body, cube, black, side * 0.875, 0.34, -0.05, 0.095, 0.16, 3.60);
    part(body, cube, dark, side * 0.91, 0.47, -0.05, 0.025, 0.07, 3.16);
  }
  // Flat, elongated hood and short rear deck remain visually distinct from the cabin.
  part(body, cube, paint, 0, 0.807, 1.30, 1.56, 0.018, 1.72);
  part(body, cube, dark, 0, 0.796, 1.77, 0.045, 0.018, 0.64);
  part(body, cube, paint, 0, 0.789, -1.74, 1.40, 0.018, 0.86);

  // Large fastback greenhouse: rear glass follows one continuous steep hatch slope.
  const cabin = new THREE.Group();
  body.add(cabin);
  glass.side = THREE.DoubleSide;
  glass.needsUpdate = true;
  const windshield = quadGeometry([
    [-0.82, 0.79, 0.92], [0.82, 0.79, 0.92],
    [0.63, 1.26, 0.34], [-0.63, 1.26, 0.34]
  ]);
  const rearHatchGlass = quadGeometry([
    [-0.63, 1.26, -0.78], [0.63, 1.26, -0.78],
    [0.81, 0.75, -2.05], [-0.81, 0.75, -2.05]
  ]);
  const leftFrontGlass = quadGeometry([
    [-0.82, 0.79, 0.92], [-0.82, 0.78, -0.20],
    [-0.65, 1.24, -0.20], [-0.63, 1.26, 0.34]
  ]);
  const rightFrontGlass = quadGeometry([
    [0.82, 0.79, 0.92], [0.82, 0.78, -0.20],
    [0.65, 1.24, -0.20], [0.63, 1.26, 0.34]
  ]);
  const leftRearGlass = quadGeometry([
    [-0.82, 0.78, -0.20], [-0.81, 0.75, -2.05],
    [-0.63, 1.26, -0.78], [-0.65, 1.24, -0.20]
  ]);
  const rightRearGlass = quadGeometry([
    [0.82, 0.78, -0.20], [0.81, 0.75, -2.05],
    [0.63, 1.26, -0.78], [0.65, 1.24, -0.20]
  ]);
  const glassParts = [windshield, rearHatchGlass, leftFrontGlass,
    rightFrontGlass, leftRearGlass, rightRearGlass];
  ownedGeometries.push(...glassParts);
  for (const geometry of glassParts) cabin.add(new THREE.Mesh(geometry, glass));

  // Roof has a steeply laid-back rear edge and sits at the factory height ratio.
  part(cabin, cube, paint, 0, 1.265, -0.22, 1.30, 0.10, 1.18);
  const addCamaroBeam = (start, end, width = 0.055, depth = 0.07, material = paint) => {
    const direction = new THREE.Vector3().subVectors(
      new THREE.Vector3(...end), new THREE.Vector3(...start)
    );
    const beam = new THREE.Mesh(cube, material);
    beam.position.set(
      (start[0] + end[0]) * 0.5,
      (start[1] + end[1]) * 0.5,
      (start[2] + end[2]) * 0.5
    );
    beam.scale.set(width, direction.length(), depth);
    beam.quaternion.setFromUnitVectors(
      new THREE.Vector3(0, 1, 0), direction.normalize()
    );
    cabin.add(beam);
  };
  for (const side of [-1, 1]) {
    const lowerFront = [side * 0.82, 0.79, 0.92];
    const upperFront = [side * 0.63, 1.26, 0.34];
    const lowerMid = [side * 0.82, 0.78, -0.20];
    const upperMid = [side * 0.65, 1.24, -0.20];
    const lowerRear = [side * 0.81, 0.75, -2.05];
    const upperRear = [side * 0.63, 1.26, -0.78];
    addCamaroBeam(lowerFront, upperFront, 0.065, 0.075); // A-pillar
    addCamaroBeam(lowerMid, upperMid, 0.055, 0.07); // B-pillar
    addCamaroBeam(lowerRear, upperRear, 0.065, 0.075); // hatch/C-pillar
    addCamaroBeam(upperFront, upperRear, 0.05, 0.065); // roof-side rail
    addCamaroBeam(lowerFront, lowerRear, 0.04, 0.05, dark); // side beltline
    part(body, cube, black, side * 0.885, 1.00, 0.57, 0.16, 0.10, 0.24);
  }
  addCamaroBeam([-0.82, 0.79, 0.92], [0.82, 0.79, 0.92], 0.04, 0.055, dark);
  addCamaroBeam([-0.63, 1.26, 0.34], [0.63, 1.26, 0.34], 0.045, 0.06);
  addCamaroBeam([-0.63, 1.26, -0.78], [0.63, 1.26, -0.78], 0.045, 0.06);

  // Separate low-poly fenders and four independent wheels retain steering/spin pivots.
  const tireGeometry = new THREE.CylinderGeometry(
    WHEEL_RADIUS, WHEEL_RADIUS, WHEEL_WIDTH, 12
  );
  tireGeometry.rotateZ(Math.PI / 2);
  const hubGeometry = new THREE.CylinderGeometry(
    WHEEL_RADIUS * 0.385, WHEEL_RADIUS * 0.385, WHEEL_WIDTH + 0.015, 10
  );
  hubGeometry.rotateZ(Math.PI / 2);
  const rimGeometry = new THREE.TorusGeometry(
    WHEEL_RADIUS * 0.39, 0.035, 6, 14
  );
  rimGeometry.rotateY(Math.PI / 2);
  const archGeometry = new THREE.TorusGeometry(
    WHEEL_RADIUS * 1.13, 0.042, 5, 18, Math.PI
  );
  archGeometry.rotateY(Math.PI / 2);
  ownedGeometries.push(tireGeometry, hubGeometry, rimGeometry, archGeometry);

  const wheels = [];
  const wheelX = WHEEL_TRACK / 2;
  for (const x of [-wheelX, wheelX]) {
    for (const z of [REAR_AXLE_Z, FRONT_AXLE_Z]) {
      const pivot = new THREE.Group();
      pivot.position.set(x, WHEEL_CENTER_Y, z);
      root.add(pivot);

      const tire = new THREE.Mesh(tireGeometry, black);
      pivot.add(tire);
      const hub = new THREE.Mesh(hubGeometry, chrome);
      hub.scale.set(0.5, 1, 1);
      tire.add(hub);
      const rim = new THREE.Mesh(rimGeometry, chrome);
      rim.position.x = x < 0 ? -WHEEL_WIDTH * 0.47 : WHEEL_WIDTH * 0.47;
      tire.add(rim);
      pivot.userData = { tire, front: z === FRONT_AXLE_Z, wheelRadius: WHEEL_RADIUS };
      wheels.push(pivot);

      const arch = new THREE.Mesh(archGeometry, paint);
      arch.position.set(x, WHEEL_CENTER_Y, z);
      body.add(arch);
    }
  }

  // Distinct headlamp and full-width rear lamp meshes; brake segments brighten only
  // during deceleration in animateCar, without adding any per-car driving statistic.
  const headlights = [];
  for (const x of [-0.62, 0.62]) {
    headlights.push(part(body, cube, head, x, 0.63, 2.405, 0.34, 0.15, 0.045));
  }
  const taillights = [
    part(body, cube, tail, 0, 0.66, -2.405, 1.58, 0.20, 0.045)
  ];
  const brakeLights = [];
  for (const x of [-0.48, 0.48]) {
    const brake = part(body, cube, tail, x, 0.52, -2.405,
      0.46, 0.07, 0.048);
    brake.visible = false;
    brakeLights.push(brake);
  }
  // Dark separators make the full-width taillight read as divided segments.
  for (const x of [-0.26, 0, 0.26]) {
    part(body, cube, black, x, 0.66, -2.432, 0.025, 0.19, 0.014);
  }

  const shadowMaterial = new THREE.MeshBasicMaterial({
    color: 0x10121d, transparent: true, opacity: 0.27, depthWrite: false
  });
  ownedMaterials.push(shadowMaterial);
  const shadow = new THREE.Mesh(shadowGeo, shadowMaterial);
  shadow.rotation.x = -Math.PI / 2;
  shadow.position.y = CONFIG.ROAD.SURFACE_HALF_THICKNESS - ROOT_GROUND_OFFSET;
  shadow.scale.set(WIDTH / (2 * 1.65), LENGTH / (2 * 1.65), 1);
  root.add(shadow);

  // Keep the Bump & Jump ground reticle identical to the default car's presentation.
  const jumpTarget = new THREE.Group();
  const targetMaterials = [
    new THREE.MeshBasicMaterial({ color: 0x42f5ff, transparent: true, opacity: 0.96, depthWrite: false }),
    new THREE.MeshBasicMaterial({ color: 0xff4bd8, transparent: true, opacity: 0.92, depthWrite: false }),
    new THREE.MeshBasicMaterial({ color: 0xffe66d, transparent: true, opacity: 0.98, depthWrite: false })
  ];
  ownedMaterials.push(...targetMaterials);
  const addTargetRing = (radius, tube, material, arc = Math.PI * 2, rotation = 0) => {
    const geometry = new THREE.TorusGeometry(radius, tube, 4, 40, arc);
    ownedGeometries.push(geometry);
    const ring = new THREE.Mesh(geometry, material);
    ring.rotation.x = -Math.PI / 2;
    ring.rotation.z = rotation;
    jumpTarget.add(ring);
  };
  addTargetRing(1.58, 0.055, targetMaterials[0], Math.PI * 0.43, 0);
  addTargetRing(1.58, 0.055, targetMaterials[0], Math.PI * 0.43, Math.PI / 2);
  addTargetRing(1.08, 0.035, targetMaterials[1]);
  addTargetRing(0.40, 0.045, targetMaterials[2]);
  const targetBar = new THREE.BoxGeometry(0.12, 0.035, 0.64);
  ownedGeometries.push(targetBar);
  for (const angle of [0, Math.PI / 2, Math.PI, Math.PI * 1.5]) {
    const tick = new THREE.Mesh(targetBar, targetMaterials[2]);
    tick.rotation.y = angle;
    tick.position.set(Math.sin(angle) * 1.83, 0, Math.cos(angle) * 1.83);
    jumpTarget.add(tick);
  }
  jumpTarget.position.y = shadow.position.y + 0.06;
  jumpTarget.visible = false;
  root.add(jumpTarget);

  root.userData = {
    wheels, body, shell, shadow, jumpTarget,
    shadowBaseY: shadow.position.y,
    shadowBaseScale: shadow.scale.clone(),
    shadowBaseOpacity: shadow.material.opacity,
    motion: { phase: 0, lastSpeed: 0 },
    driverWindowAnchor: new THREE.Vector3(-0.75, 0.98, -0.28),
    headlights, taillights, brakeLights,
    dimensions: {
      length: LENGTH, width: WIDTH, height: HEIGHT,
      wheelbase: WHEELBASE, wheelTrack: WHEEL_TRACK,
      wheelRadius: WHEEL_RADIUS, wheelWidth: WHEEL_WIDTH
    },
    halfWidth: WIDTH / 2,
    halfLength: LENGTH / 2,
    vehicleHeight: HEIGHT,
    rootGroundOffset: ROOT_GROUND_OFFSET,
    bumpJumpOwnedResources: { geometries: ownedGeometries, materials: ownedMaterials }
  };
  return root;
}

export function createTrafficVehicle(index, color = CONFIG.COLORS.TRAFFIC[0]) {
  const spec = getTrafficVehicleSpec(index);
  if (spec.kind === 'suv') return createTrafficSUV(color, spec);
  if (spec.kind === 'pickup') return createTrafficPickup(color, spec);
  if (spec.kind === 'box-truck') return createTrafficBoxTruck(color, spec);
  if (spec.kind === 'semi') return createTrafficSemi(color, spec);
  const model = createCar(color, spec.style || 0);
  model.userData.shadow = model.children.find(child => child.isMesh && child.geometry === shadowGeo);
  model.userData.vehicleType = spec.id;
  model.userData.dimensions = spec;
  model.userData.halfWidth = spec.width / 2;
  model.userData.halfLength = spec.length / 2;
  model.userData.rootGroundOffset = CONFIG.ROAD.SURFACE_HALF_THICKNESS -
    (spec.wheelCenterY - spec.wheelRadius);
  return model;
}


export function disposeTrafficVehicleInstance(model) {
  const owned = model?.userData?.bumpJumpOwnedResources;
  if (!owned || owned.disposed) return false;
  for (const geometry of owned.geometries) geometry?.dispose?.();
  for (const material of owned.materials) material?.dispose?.();
  owned.geometries.length = 0;
  owned.materials.length = 0;
  owned.disposed = true;
  return true;
}

export function animateCar(car, speed, steer, dt, jumpPose = null) {
  const safeDt = THREE.MathUtils.clamp(Number.isFinite(dt) ? dt : 0, 0, 0.05);
  const speedRatio = THREE.MathUtils.clamp(speed / CONFIG.CAR.MAX_SPEED, 0, 1);
  const steeringAngle = THREE.MathUtils.clamp(-steer * 0.32, -0.32, 0.32);
  const wheelSpinMultiplier = jumpPose
    ? THREE.MathUtils.clamp(jumpPose.wheelSpinMultiplier, 0, 1)
    : 1;

  for (const pivot of car.userData.wheels) {
    if (pivot.userData.front) {
      pivot.rotation.y = THREE.MathUtils.damp(pivot.rotation.y, steeringAngle, 9, safeDt);
    }
    pivot.userData.tire.rotation.x -=
      speed * safeDt * wheelSpinMultiplier / Math.max(0.1, pivot.userData.wheelRadius || CONFIG.CAR.WHEEL_RADIUS);
    // Only the Bump & Jump pose compresses the tires. Normal modes remain at scale 1.
    pivot.scale.y = jumpPose
      ? jumpPose.wheelScaleY
      : THREE.MathUtils.damp(pivot.scale.y, 1, 18, safeDt);
  }

  const motion = car.userData.motion;
  const acceleration = safeDt > 0 ? (speed - motion.lastSpeed) / safeDt : 0;
  motion.lastSpeed = speed;
  for (const brakeLight of car.userData.brakeLights || []) {
    brakeLight.visible = acceleration < -CONFIG.CAR.BRAKING * 0.18;
  }
  motion.phase += safeDt * (5 + speedRatio * 11);
  const suspension = Math.sin(motion.phase) * 0.012 * speedRatio;
  const body = car.userData.body;
  const lateralLoad = THREE.MathUtils.clamp(steer * speedRatio, -1, 1);
  const pitch = THREE.MathUtils.clamp(-acceleration * 0.0012, -0.045, 0.045);

  if (jumpPose) {
    // The jump pose is supplied only by the Bump & Jump player update.
    // The vehicle root controls height; these transforms animate the chassis
    // and wheels without moving the root or changing any other game mode.
    body.position.y = jumpPose.bodyOffsetY;
    body.scale.x = jumpPose.bodyScaleX;
    body.scale.y = jumpPose.bodyScaleY;
    body.rotation.z = jumpPose.bodyRoll;
    body.rotation.x = jumpPose.bodyPitch;
  } else {
    body.position.y = THREE.MathUtils.damp(body.position.y, suspension, 11, safeDt);
    body.scale.x = THREE.MathUtils.damp(body.scale.x, 1, 18, safeDt);
    body.scale.y = THREE.MathUtils.damp(body.scale.y, 1, 18, safeDt);
    body.rotation.z = THREE.MathUtils.damp(body.rotation.z, -lateralLoad * 0.085, 6, safeDt);
    body.rotation.x = THREE.MathUtils.damp(body.rotation.x, pitch, 5, safeDt);
  }

  const shadow = car.userData.shadow;
  const jumpTarget = car.userData.jumpTarget;
  const shadowBaseScale = car.userData.shadowBaseScale;
  if (jumpTarget) {
    jumpTarget.visible = !!jumpPose;
    if (jumpPose) {
      const height = Math.max(0, jumpPose.height || 0);
      const heightRatio = THREE.MathUtils.clamp(jumpPose.heightRatio || 0, 0, 1);
      jumpTarget.position.y = car.userData.shadowBaseY - height + 0.06;
      jumpTarget.scale.setScalar(1 + heightRatio * 0.42);
    }
  }
  if (shadow && shadowBaseScale) {
    shadow.visible = !jumpPose;
    const baseY = car.userData.shadowBaseY;
    const baseOpacity = car.userData.shadowBaseOpacity;
    if (jumpPose) {
      const height = Math.max(0, jumpPose.height || 0);
      const heightRatio = THREE.MathUtils.clamp(jumpPose.heightRatio || 0, 0, 1);
      const shadowScale = 1 + heightRatio * CONFIG.BUMP_JUMP.PRESENTATION.SHADOW_SCALE_GAIN;
      const shadowOpacity = 1 - heightRatio * CONFIG.BUMP_JUMP.PRESENTATION.SHADOW_OPACITY_LOSS;
      shadow.position.y = baseY - height;
      shadow.scale.set(
        shadowBaseScale.x * shadowScale,
        shadowBaseScale.y * shadowScale,
        shadowBaseScale.z
      );
      shadow.material.opacity = baseOpacity * shadowOpacity;
    } else {
      shadow.position.y = THREE.MathUtils.damp(shadow.position.y, baseY, 12, safeDt);
      shadow.scale.x = THREE.MathUtils.damp(shadow.scale.x, shadowBaseScale.x, 12, safeDt);
      shadow.scale.y = THREE.MathUtils.damp(shadow.scale.y, shadowBaseScale.y, 12, safeDt);
      shadow.material.opacity = THREE.MathUtils.damp(
        shadow.material.opacity, baseOpacity, 12, safeDt
      );
    }
  }
}
