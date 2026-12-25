import * as THREE from '../../vendor/three.module.js';
import { CONFIG } from '../config.js';
import { attachVehicleGeometryBounds } from './VehicleBounds.js';

const cube = new THREE.BoxGeometry(1, 1, 1);

function mat(color, roughness = 0.52, metalness = 0, emissive = 0) {
  return new THREE.MeshStandardMaterial({
    color, roughness, metalness, flatShading: true,
    emissive, emissiveIntensity: emissive ? 1.2 : 0
  });
}

function box(parent, name, material, position, size, rotation = null) {
  const mesh = new THREE.Mesh(cube, material);
  mesh.name = name;
  mesh.position.set(...position);
  mesh.scale.set(...size);
  if (rotation) mesh.rotation.set(...rotation);
  parent.add(mesh);
  return mesh;
}

function beam(parent, name, start, end, width, depth, material) {
  const a = new THREE.Vector3(...start);
  const b = new THREE.Vector3(...end);
  const direction = b.clone().sub(a);
  const mesh = new THREE.Mesh(cube, material);
  mesh.name = name;
  mesh.position.copy(a).add(b).multiplyScalar(0.5);
  mesh.scale.set(width, direction.length(), depth);
  mesh.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), direction.normalize());
  parent.add(mesh);
  return mesh;
}

function quad(parent, name, points, material) {
  material.side = THREE.DoubleSide;
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.Float32BufferAttribute(points.flat(), 3));
  geometry.setIndex([0, 1, 2, 0, 2, 3]);
  geometry.computeVertexNormals();
  const mesh = new THREE.Mesh(geometry, material);
  mesh.name = name;
  parent.add(mesh);
  return mesh;
}

function createMustangShell() {
  // Forward is +Z. Six vertices per station create the continuous Fox-body shell.
  const sections = [
    { z: -2.00, width: 0.91, upper: 0.78, shoulder: 0.60, lower: 0.28 },
    { z: -1.48, width: 0.98, upper: 0.83, shoulder: 0.66, lower: 0.26 },
    { z: -0.78, width: 1.00, upper: 0.84, shoulder: 0.68, lower: 0.25 },
    { z:  0.10, width: 0.99, upper: 0.86, shoulder: 0.68, lower: 0.25 },
    { z:  0.95, width: 0.98, upper: 0.86, shoulder: 0.66, lower: 0.26 },
    { z:  1.60, width: 0.94, upper: 0.81, shoulder: 0.59, lower: 0.28 },
    { z:  2.00, width: 0.88, upper: 0.72, shoulder: 0.49, lower: 0.30 }
  ];
  const positions = [];
  for (const s of sections) {
    positions.push(
      -s.width, s.lower, s.z, s.width, s.lower, s.z,
       s.width, s.shoulder, s.z, s.upper, s.upper, s.z,
      -s.upper, s.upper, s.z, -s.width, s.shoulder, s.z
    );
  }
  const indices = [];
  for (let i = 0; i < sections.length - 1; i++) {
    const a = i * 6, b = (i + 1) * 6;
    for (let edge = 0; edge < 6; edge++) {
      const next = (edge + 1) % 6;
      indices.push(a + edge, a + next, b + next, a + edge, b + next, b + edge);
    }
  }
  for (let edge = 1; edge < 5; edge++) {
    indices.push(0, edge + 1, edge);
    const end = (sections.length - 1) * 6;
    indices.push(end, end + edge, end + edge + 1);
  }
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geometry.setIndex(indices);
  geometry.computeVertexNormals();
  geometry.computeBoundingSphere();
  return geometry;
}

function addWheel(root, body, wheels, ownedGeometries, mats, x, z, front) {
  const radius = 0.355;
  const width = 0.285;
  const pivot = new THREE.Group();
  pivot.name = front
    ? (x < 0 ? 'mustang-front-left-wheel-pivot' : 'mustang-front-right-wheel-pivot')
    : (x < 0 ? 'mustang-rear-left-wheel-pivot' : 'mustang-rear-right-wheel-pivot');
  pivot.position.set(x, CONFIG.CAR.WHEEL_CENTER_Y, z);
  root.add(pivot);

  const tireGeometry = new THREE.CylinderGeometry(radius, radius, width, 12);
  tireGeometry.rotateZ(Math.PI / 2);
  const hubGeometry = new THREE.CylinderGeometry(radius * 0.34, radius * 0.34, width + 0.014, 12);
  hubGeometry.rotateZ(Math.PI / 2);
  const rimGeometry = new THREE.TorusGeometry(radius * 0.61, 0.024, 5, 16);
  rimGeometry.rotateY(Math.PI / 2);
  const spokeGeometry = new THREE.BoxGeometry(0.025, radius * 0.68, 0.035);
  ownedGeometries.push(tireGeometry, hubGeometry, rimGeometry, spokeGeometry);

  const tire = new THREE.Mesh(tireGeometry, mats.tire);
  tire.name = front ? 'mustang-front-tire' : 'mustang-rear-tire';
  pivot.add(tire);
  const hub = new THREE.Mesh(hubGeometry, mats.wheel);
  hub.name = 'mustang-wheel-hub';
  tire.add(hub);
  const rim = new THREE.Mesh(rimGeometry, mats.wheel);
  rim.name = 'mustang-wheel-rim';
  rim.position.x = Math.sign(x) * width * 0.31;
  tire.add(rim);
  for (let i = 0; i < 16; i++) {
    const angle = i * Math.PI * 2 / 16;
    const spoke = new THREE.Mesh(spokeGeometry, mats.wheel);
    spoke.name = 'mustang-sixteen-spoke-detail';
    spoke.position.set(
      Math.sign(x) * width * 0.31,
      Math.cos(angle) * radius * 0.32,
      Math.sin(angle) * radius * 0.32
    );
    spoke.rotation.x = angle;
    tire.add(spoke);
  }
  pivot.userData = { tire, front, wheelRadius: radius, wheelWidth: width };
  wheels.push(pivot);

  const archGeometry = new THREE.TorusGeometry(radius * 1.12, 0.05, 4, 16, Math.PI);
  archGeometry.rotateY(Math.PI / 2);
  ownedGeometries.push(archGeometry);
  const arch = new THREE.Mesh(archGeometry, mats.paint);
  arch.name = front ? 'mustang-front-wheel-arch' : 'mustang-rear-wheel-arch';
  arch.position.set(x * 1.01, CONFIG.CAR.WHEEL_CENTER_Y, z);
  body.add(arch);
}

export function createMustangGT50(bodyColor = 0x454b55, lowerColor = 0x92979c) {
  const root = new THREE.Group();
  root.name = 'player-1989-mustang-gt-50-hatchback';
  const body = new THREE.Group();
  body.name = 'mustang-sprung-body';
  root.add(body);

  const mats = {
    paint: mat(bodyColor, 0.34, 0.42),
    lower: mat(lowerColor, 0.48, 0.28),
    dark: mat(0x1b2027, 0.58),
    black: mat(0x0b0e13, 0.84),
    glass: mat(0x253b48, 0.2, 0.08),
    wheel: mat(0xbcc3c8, 0.28, 0.72),
    tire: mat(0x111318, 0.88),
    head: mat(0xe9f0ee, 0.2, 0.12, 0x64717b),
    fog: mat(0xffe7b4, 0.2, 0.05, 0x8b622e),
    red: mat(0xc91c2b, 0.24, 0.02, 0x59050c),
    amber: mat(0xe49a36, 0.25, 0.02, 0x5b3108),
    reverse: mat(0xd9e0df, 0.22, 0.02, 0x46504f),
    stop: mat(0xf02b35, 0.2, 0.02, 0x9c1019)
  };
  const ownedGeometries = [];
  const ownedMaterials = Object.values(mats);
  const shellGeometry = createMustangShell();
  ownedGeometries.push(shellGeometry);
  const shell = new THREE.Mesh(shellGeometry, mats.paint);
  shell.name = 'mustang-main-fox-body-shell';
  body.add(shell);

  // GT-specific front bumper, lower air dam, center intake and paired fog lamps.
  box(body, 'mustang-front-bumper-fascia', mats.paint, [0, 0.43, 1.985], [1.78, 0.35, 0.13]);
  box(body, 'mustang-front-air-dam', mats.lower, [0, 0.285, 1.91], [1.93, 0.18, 0.24]);
  box(body, 'mustang-front-center-grille-opening', mats.black, [0, 0.59, 2.055], [0.52, 0.15, 0.035]);
  for (const side of [-1, 1]) {
    box(body, 'mustang-front-headlamp-housing', mats.dark, [side * 0.61, 0.665, 2.018], [0.43, 0.23, 0.055]);
    box(body, 'mustang-front-headlamp-lens', mats.head, [side * 0.61, 0.665, 2.052], [0.36, 0.17, 0.025]);
    box(body, 'mustang-front-amber-corner-marker', mats.amber, [side * 0.855, 0.57, 2.015], [0.075, 0.14, 0.035]);
    box(body, 'mustang-front-fog-lamp-housing', mats.black, [side * 0.62, 0.365, 2.07], [0.23, 0.15, 0.07]);
    const fog = new THREE.Mesh(new THREE.CylinderGeometry(0.066, 0.066, 0.035, 12), mats.fog);
    fog.name = 'mustang-round-hella-fog-lamp';
    fog.rotation.x = Math.PI / 2;
    fog.position.set(side * 0.62, 0.365, 2.112);
    body.add(fog);
  }
  box(body, 'mustang-front-lower-grille', mats.black, [0, 0.405, 2.06], [0.55, 0.09, 0.035]);

  // Hatchback greenhouse: raked windshield, framed doors and flush rear quarter glass.
  const cabin = new THREE.Group();
  cabin.name = 'mustang-hatchback-greenhouse';
  body.add(cabin);
  quad(cabin, 'mustang-windshield-glass', [
    [-0.78, 0.78, 0.92], [0.78, 0.78, 0.92],
    [0.62, 1.22, 0.24], [-0.62, 1.22, 0.24]
  ], mats.glass);
  quad(cabin, 'mustang-hatch-glass', [
    [-0.62, 1.22, -0.48], [0.62, 1.22, -0.48],
    [0.83, 0.75, -1.53], [-0.83, 0.75, -1.53]
  ], mats.glass);
  quad(cabin, 'mustang-roof-panel', [
    [-0.62, 1.24, 0.24], [0.62, 1.24, 0.24],
    [0.62, 1.24, -0.48], [-0.62, 1.24, -0.48]
  ], mats.paint, false);
  for (const side of [-1, 1]) {
    quad(cabin, 'mustang-door-glass', [
      [side * 0.78, 0.78, 0.91], [side * 0.80, 0.77, -0.30],
      [side * 0.62, 1.22, -0.30], [side * 0.62, 1.22, 0.24]
    ], mats.glass);
    quad(cabin, 'mustang-rear-quarter-glass', [
      [side * 0.80, 0.77, -0.30], [side * 0.83, 0.75, -1.53],
      [side * 0.62, 1.22, -0.48], [side * 0.62, 1.22, -0.30]
    ], mats.glass);
    beam(cabin, 'mustang-a-pillar', [side * 0.78, 0.78, 0.92], [side * 0.62, 1.24, 0.24], 0.065, 0.075, mats.paint);
    beam(cabin, 'mustang-b-pillar', [side * 0.80, 0.77, -0.30], [side * 0.62, 1.24, -0.30], 0.06, 0.07, mats.paint);
    beam(cabin, 'mustang-c-pillar', [side * 0.83, 0.75, -1.53], [side * 0.62, 1.24, -0.48], 0.12, 0.10, mats.paint);
    beam(cabin, 'mustang-roof-side-rail', [side * 0.62, 1.24, 0.24], [side * 0.62, 1.24, -0.48], 0.055, 0.07, mats.paint);
    beam(cabin, 'mustang-window-beltline', [side * 0.78, 0.77, 0.92], [side * 0.83, 0.75, -1.53], 0.045, 0.055, mats.dark);
    // Distinct mirror housing and reflective face.
    beam(body, 'mustang-mirror-stem', [side * 0.79, 0.82, 0.63], [side * 0.96, 0.87, 0.67], 0.04, 0.045, mats.dark);
    box(body, 'mustang-mirror-housing', mats.paint, [side * 0.99, 0.88, 0.68], [0.13, 0.09, 0.19]);
    box(body, 'mustang-mirror-glass', mats.wheel, [side * 1.058, 0.88, 0.68], [0.012, 0.06, 0.13]);
  }
  beam(cabin, 'mustang-windshield-header', [-0.62, 1.24, 0.24], [0.62, 1.24, 0.24], 0.05, 0.07, mats.paint);
  beam(cabin, 'mustang-hatch-upper-frame', [-0.62, 1.24, -0.48], [0.62, 1.24, -0.48], 0.05, 0.07, mats.paint);
  beam(cabin, 'mustang-windshield-cowl', [-0.78, 0.78, 0.92], [0.78, 0.78, 0.92], 0.045, 0.06, mats.dark);
  beam(cabin, 'mustang-hatch-lower-sill', [-0.83, 0.75, -1.53], [0.83, 0.75, -1.53], 0.06, 0.07, mats.paint);
  // The hatch side is closed by solid quarter panels, not floating glass.
  box(body, 'mustang-left-rear-sail-panel', mats.paint, [-0.82, 0.80, -1.18], [0.17, 0.30, 0.62]);
  box(body, 'mustang-right-rear-sail-panel', mats.paint, [0.82, 0.80, -1.18], [0.17, 0.30, 0.62]);

  // GT lower bodyside protection, flared rocker moldings and integrated spats.
  for (const side of [-1, 1]) {
    box(body, 'mustang-body-side-protection-molding', mats.lower,
      [side * 0.995, 0.48, -0.02], [0.07, 0.14, 2.35]);
    box(body, 'mustang-flared-rocker-molding', mats.lower,
      [side * 0.99, 0.34, 0.00], [0.14, 0.14, 2.38]);
    box(body, 'mustang-front-rocker-spat', mats.lower,
      [side * 0.99, 0.36, 0.96], [0.18, 0.19, 0.28]);
    box(body, 'mustang-rear-rocker-spat', mats.lower,
      [side * 0.99, 0.36, -1.20], [0.18, 0.19, 0.28]);
    box(body, 'mustang-door-handle', mats.dark,
      [side * 1.008, 0.69, 0.30], [0.025, 0.045, 0.16]);
    beam(body, 'mustang-door-shut-line', [side * 1.005, 0.43, 0.78],
      [side * 1.005, 0.75, -0.28], 0.018, 0.018, mats.dark);
    box(body, 'mustang-rear-quarter-vent', mats.dark,
      [side * 0.99, 0.68, -0.78], [0.025, 0.10, 0.22]);
  }

  // Hatch-mounted single wing with integrated high-mounted stop-lamp strip.
  box(body, 'mustang-rear-wing-support-left', mats.dark, [-0.63, 1.02, -1.66], [0.12, 0.20, 0.16]);
  box(body, 'mustang-rear-wing-support-right', mats.dark, [0.63, 1.02, -1.66], [0.12, 0.20, 0.16]);
  box(body, 'mustang-single-hatch-spoiler', mats.paint, [0, 1.13, -1.73], [1.96, 0.13, 0.38]);
  box(body, 'mustang-integrated-high-mounted-stop-lamp', mats.stop,
    [0, 1.065, -1.925], [0.44, 0.045, 0.025]);

  // Wraparound tri-colour rear lamp units with separate louver overlays.
  for (const side of [-1, 1]) {
    const x = side * 0.64;
    box(body, 'mustang-taillight-dark-housing', mats.black, [x, 0.64, -2.035], [0.56, 0.31, 0.055]);
    box(body, 'mustang-taillight-red-section', mats.red, [x - side * 0.13, 0.64, -2.07], [0.22, 0.25, 0.025]);
    box(body, 'mustang-taillight-amber-section', mats.amber, [x, 0.64, -2.07], [0.18, 0.25, 0.025]);
    box(body, 'mustang-taillight-reverse-section', mats.reverse, [x + side * 0.14, 0.64, -2.07], [0.20, 0.25, 0.025]);
    for (let i = 0; i < 5; i++) {
      box(body, 'mustang-taillight-louver', mats.dark,
        [x, 0.535 + i * 0.052, -2.092], [0.57, 0.018, 0.025]);
    }
    box(body, 'mustang-wraparound-tail-side-return', mats.black,
      [side * 0.94, 0.64, -1.91], [0.055, 0.27, 0.28]);
  }
  box(body, 'mustang-rear-license-recess', mats.black, [0, 0.43, -2.045], [0.50, 0.13, 0.035]);
  box(body, 'mustang-rear-bumper-valance', mats.lower, [0, 0.31, -2.00], [1.92, 0.16, 0.15]);
  for (const side of [-1, 1]) {
    box(body, 'mustang-dual-exhaust-outlet', mats.dark, [side * 0.52, 0.27, -2.09], [0.14, 0.07, 0.07]);
  }

  const wheels = [];
  addWheel(root, body, wheels, ownedGeometries, mats, -0.94, 1.16, true);
  addWheel(root, body, wheels, ownedGeometries, mats, 0.94, 1.16, true);
  addWheel(root, body, wheels, ownedGeometries, mats, -0.94, -1.16, false);
  addWheel(root, body, wheels, ownedGeometries, mats, 0.94, -1.16, false);

  const shadowMaterial = new THREE.MeshBasicMaterial({
    color: 0x10121d, transparent: true, opacity: 0.27, depthWrite: false
  });
  ownedMaterials.push(shadowMaterial);
  const shadow = new THREE.Mesh(new THREE.CircleGeometry(1.65, 20), shadowMaterial);
  shadow.name = 'mustang-ground-shadow';
  shadow.rotation.x = -Math.PI / 2;
  shadow.position.y = CONFIG.ROAD.SURFACE_HALF_THICKNESS - CONFIG.CAR.ROOT_GROUND_OFFSET;
  shadow.scale.set(1.10, 1.55, 1);
  root.add(shadow);

  const jumpTarget = new THREE.Group();
  jumpTarget.name = 'mustang-bump-jump-ground-reticle';
  const targetMaterials = [
    new THREE.MeshBasicMaterial({ color: 0x42f5ff, transparent: true, opacity: 0.96, depthWrite: false }),
    new THREE.MeshBasicMaterial({ color: 0xff4bd8, transparent: true, opacity: 0.92, depthWrite: false }),
    new THREE.MeshBasicMaterial({ color: 0xffe66d, transparent: true, opacity: 0.98, depthWrite: false })
  ];
  ownedMaterials.push(...targetMaterials);
  for (const [radius, tube, material] of [
    [1.58, 0.055, targetMaterials[0]], [1.08, 0.035, targetMaterials[1]], [0.40, 0.045, targetMaterials[2]]
  ]) {
    const geometry = new THREE.TorusGeometry(radius, tube, 4, 32);
    ownedGeometries.push(geometry);
    const ring = new THREE.Mesh(geometry, material);
    ring.rotation.x = -Math.PI / 2;
    jumpTarget.add(ring);
  }
  jumpTarget.position.y = shadow.position.y + 0.06;
  jumpTarget.visible = false;
  root.add(jumpTarget);

  const externalComponents = {};
  root.traverse(object => {
    if (!object.name.startsWith('mustang-')) return;
    const key = object.name.replace(/^mustang-/, '').replace(/-\\d+$/, '');
    (externalComponents[key] ||= []).push(object);
  });

  root.userData = {
    wheels, body, cabin, shell, shadow, jumpTarget,
    shadowBaseY: shadow.position.y,
    shadowBaseScale: shadow.scale.clone(),
    shadowBaseOpacity: shadow.material.opacity,
    motion: { phase: 0, lastSpeed: 0 },
    driverWindowAnchor: new THREE.Vector3(-0.89, 0.91, 0.15),
    externalComponents,
    vehicleName: '1989 Ford Mustang GT 5.0 Hatchback',
    rootGroundOffset: CONFIG.CAR.ROOT_GROUND_OFFSET,
    brakeLights: [],
    rearLampComponents: [],
    bumpJumpOwnedResources: { geometries: ownedGeometries, materials: ownedMaterials }
  };
  attachVehicleGeometryBounds(root);
  return root;
}
