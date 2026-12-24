import * as THREE from '../../vendor/three.module.js';
import { CONFIG } from '../config.js';
import { attachVehicleGeometryBounds } from './VehicleBounds.js';

const cube = new THREE.BoxGeometry(1, 1, 1);

function material(color, roughness = 0.55, emissive = 0) {
  return new THREE.MeshStandardMaterial({
    color, roughness, flatShading: true,
    emissive, emissiveIntensity: emissive ? 1.35 : 0
  });
}

function box(parent, name, mat, position, size, rotation = null) {
  const mesh = new THREE.Mesh(cube, mat);
  mesh.name = name;
  mesh.position.set(...position);
  mesh.scale.set(...size);
  if (rotation) mesh.rotation.set(...rotation);
  parent.add(mesh);
  return mesh;
}

function beam(parent, name, start, end, width, depth, mat) {
  const a = new THREE.Vector3(...start);
  const b = new THREE.Vector3(...end);
  const direction = b.clone().sub(a);
  const mesh = new THREE.Mesh(cube, mat);
  mesh.name = name;
  mesh.position.copy(a).add(b).multiplyScalar(0.5);
  mesh.scale.set(width, direction.length(), depth);
  mesh.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), direction.normalize());
  parent.add(mesh);
  return mesh;
}

function quad(parent, name, points, mat, doubleSided = true) {
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.Float32BufferAttribute(points.flat(), 3));
  geometry.setIndex([0, 1, 2, 0, 2, 3]);
  geometry.computeVertexNormals();
  if (doubleSided) mat.side = THREE.DoubleSide;
  const mesh = new THREE.Mesh(geometry, mat);
  mesh.name = name;
  parent.add(mesh);
  return mesh;
}

function createF40ShellGeometry() {
  // Forward is +Z. The six-point sections form one continuous low wedge body.
  const sections = [
    { z: -2.02, width: 0.94, hood: 0.84, lower: 0.27, shoulder: 0.58, top: 0.73 },
    { z: -1.48, width: 1.00, hood: 0.89, lower: 0.26, shoulder: 0.63, top: 0.78 },
    { z: -0.72, width: 1.02, hood: 0.90, lower: 0.25, shoulder: 0.66, top: 0.78 },
    { z:  0.15, width: 1.00, hood: 0.88, lower: 0.24, shoulder: 0.65, top: 0.75 },
    { z:  1.05, width: 0.99, hood: 0.88, lower: 0.24, shoulder: 0.62, top: 0.72 },
    { z:  1.68, width: 0.96, hood: 0.85, lower: 0.25, shoulder: 0.55, top: 0.64 },
    { z:  2.03, width: 0.91, hood: 0.81, lower: 0.28, shoulder: 0.49, top: 0.56 }
  ];
  const positions = [];
  for (const s of sections) {
    positions.push(
      -s.width, s.lower, s.z, s.width, s.lower, s.z,
       s.width, s.shoulder, s.z, s.hood, s.top, s.z,
      -s.hood, s.top, s.z, -s.width, s.shoulder, s.z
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

function addWheel(root, body, wheels, ownedGeometries, mats, x, z, front, radius, width) {
  const pivot = new THREE.Group();
  pivot.name = front ? (x < 0 ? 'f40-front-left-wheel-pivot' : 'f40-front-right-wheel-pivot')
    : (x < 0 ? 'f40-rear-left-wheel-pivot' : 'f40-rear-right-wheel-pivot');
  pivot.position.set(x, CONFIG.CAR.WHEEL_CENTER_Y, z);
  root.add(pivot);

  const tireGeometry = new THREE.CylinderGeometry(radius, radius, width, 12);
  tireGeometry.rotateZ(Math.PI / 2);
  const hubGeometry = new THREE.CylinderGeometry(radius * 0.36, radius * 0.36, width + 0.012, 10);
  hubGeometry.rotateZ(Math.PI / 2);
  const rimGeometry = new THREE.TorusGeometry(radius * 0.57, 0.027, 5, 12);
  rimGeometry.rotateY(Math.PI / 2);
  const spokeGeometry = new THREE.BoxGeometry(0.032, radius * 0.62, 0.045);
  ownedGeometries.push(tireGeometry, hubGeometry, rimGeometry, spokeGeometry);

  const tire = new THREE.Mesh(tireGeometry, mats.black);
  tire.name = front ? 'f40-front-tire' : 'f40-rear-tire';
  pivot.add(tire);
  const hub = new THREE.Mesh(hubGeometry, mats.wheel);
  hub.name = 'f40-wheel-hub';
  tire.add(hub);
  const rim = new THREE.Mesh(rimGeometry, mats.wheel);
  rim.name = 'f40-wheel-rim';
  rim.position.x = Math.sign(x) * width * 0.31;
  tire.add(rim);
  for (let i = 0; i < 5; i++) {
    const spoke = new THREE.Mesh(spokeGeometry, mats.wheel);
    spoke.name = 'f40-five-spoke-detail';
    const angle = i * Math.PI * 2 / 5;
    spoke.position.set(Math.sign(x) * width * 0.31, Math.cos(angle) * radius * 0.31,
      Math.sin(angle) * radius * 0.31);
    spoke.rotation.x = angle;
    tire.add(spoke);
  }
  pivot.userData = { tire, front, wheelRadius: radius, wheelWidth: width };
  wheels.push(pivot);

  const archGeometry = new THREE.TorusGeometry(radius * 1.12, 0.055, 4, 14, Math.PI);
  archGeometry.rotateY(Math.PI / 2);
  ownedGeometries.push(archGeometry);
  const arch = new THREE.Mesh(archGeometry, mats.paint);
  arch.name = front ? 'f40-front-wheel-arch' : 'f40-rear-wheel-arch';
  arch.position.set(x * 1.012, CONFIG.CAR.WHEEL_CENTER_Y, z);
  body.add(arch);
}

export function createFerrariF40(bodyColor = 0xe51b2b) {
  const root = new THREE.Group();
  root.name = 'player-ferrari-f40-1988';
  const body = new THREE.Group();
  body.name = 'f40-sprung-body';
  root.add(body);

  const mats = {
    paint: material(bodyColor, 0.34),
    dark: material(0x1a2027, 0.48),
    black: material(0x0d1117, 0.84),
    glass: material(0x263d49, 0.2),
    wheel: material(0xbfc6cc, 0.3),
    head: material(0xffedc7, 0.2, 0xffdca0),
    tail: material(0xe51c2c, 0.24, 0x720813),
    amber: material(0xffa33d, 0.28, 0x6b2b05)
  };
  const ownedGeometries = [];
  const ownedMaterials = Object.values(mats);
  const shellGeometry = createF40ShellGeometry();
  ownedGeometries.push(shellGeometry);
  const shell = new THREE.Mesh(shellGeometry, mats.paint);
  shell.name = 'f40-main-wedge-body-shell';
  body.add(shell);

  // Front clam, integrated bumper and low air dam.
  box(body, 'f40-front-bumper-lower', mats.black, [0, 0.30, 2.00], [1.83, 0.13, 0.12]);
  box(body, 'f40-front-air-dam', mats.black, [0, 0.235, 1.82], [1.91, 0.09, 0.30]);
  box(body, 'f40-front-central-intake', mats.black, [0, 0.405, 2.045], [0.72, 0.12, 0.035]);
  for (const side of [-1, 1]) {
    box(body, 'f40-front-brake-duct', mats.dark, [side * 0.66, 0.40, 2.035], [0.32, 0.12, 0.04]);
    box(body, 'f40-front-fog-lamp', mats.head, [side * 0.66, 0.405, 2.062], [0.16, 0.065, 0.018]);
    // Closed pop-up headlamp covers sit flush on the upper front clam.
    const cover = box(body, 'f40-pop-up-headlamp-cover', mats.paint,
      [side * 0.64, 0.585, 1.58], [0.42, 0.035, 0.30], [-0.08, 0, 0]);
    cover.rotation.x = -0.08;
    box(body, 'f40-headlamp-lens-under-cover', mats.head,
      [side * 0.64, 0.557, 1.59], [0.31, 0.018, 0.19], [-0.08, 0, 0]);
  }

  // Cabin is enclosed by painted structural rails, with separate glazing.
  const cabin = new THREE.Group();
  cabin.name = 'f40-cabin-greenhouse';
  body.add(cabin);
  quad(cabin, 'f40-windshield-glass', [
    [-0.78, 0.69, 0.92], [0.78, 0.69, 0.92],
    [0.57, 1.035, 0.23], [-0.57, 1.035, 0.23]
  ], mats.glass);
  quad(cabin, 'f40-rear-window-glass', [
    [-0.57, 1.035, -0.25], [0.57, 1.035, -0.25],
    [0.78, 0.70, -1.02], [-0.78, 0.70, -1.02]
  ], mats.glass);
  quad(cabin, 'f40-roof-panel', [
    [-0.57, 1.055, 0.23], [0.57, 1.055, 0.23],
    [0.57, 1.055, -0.25], [-0.57, 1.055, -0.25]
  ], mats.paint, false);
  for (const side of [-1, 1]) {
    quad(cabin, 'f40-side-door-glass', [
      [side * 0.78, 0.70, 0.91], [side * 0.77, 0.70, -0.20],
      [side * 0.57, 1.035, -0.20], [side * 0.57, 1.035, 0.23]
    ], mats.glass);
    // Rear quarter glazing and the bodywork that closes its perimeter.
    quad(cabin, 'f40-side-quarter-glass', [
      [side * 0.77, 0.70, -0.20], [side * 0.78, 0.70, -1.02],
      [side * 0.57, 1.035, -0.25], [side * 0.57, 1.035, -0.20]
    ], mats.glass);
    beam(cabin, 'f40-a-pillar', [side * 0.78, 0.69, 0.92], [side * 0.57, 1.055, 0.23], 0.065, 0.075, mats.paint);
    beam(cabin, 'f40-b-pillar', [side * 0.77, 0.69, -0.20], [side * 0.57, 1.055, -0.20], 0.06, 0.07, mats.paint);
    beam(cabin, 'f40-c-pillar', [side * 0.78, 0.69, -1.02], [side * 0.57, 1.055, -0.25], 0.075, 0.08, mats.paint);
    beam(cabin, 'f40-roof-side-rail', [side * 0.57, 1.055, 0.23], [side * 0.57, 1.055, -0.25], 0.055, 0.07, mats.paint);
    beam(cabin, 'f40-window-beltline', [side * 0.78, 0.69, 0.92], [side * 0.78, 0.69, -1.02], 0.045, 0.055, mats.dark);
    // Distinct side mirror housing and stem.
    beam(body, 'f40-side-mirror-stem', [side * 0.80, 0.80, 0.55], [side * 1.00, 0.86, 0.62], 0.045, 0.05, mats.dark);
    box(body, 'f40-side-mirror-housing', mats.paint, [side * 1.035, 0.87, 0.64], [0.15, 0.10, 0.22]);
    box(body, 'f40-side-mirror-glass', mats.dark, [side * 1.112, 0.87, 0.64], [0.012, 0.065, 0.16]);
  }
  beam(cabin, 'f40-windshield-header', [-0.57, 1.055, 0.23], [0.57, 1.055, 0.23], 0.05, 0.07, mats.paint);
  beam(cabin, 'f40-rear-window-header', [-0.57, 1.055, -0.25], [0.57, 1.055, -0.25], 0.05, 0.07, mats.paint);
  beam(cabin, 'f40-windshield-cowl', [-0.78, 0.69, 0.92], [0.78, 0.69, 0.92], 0.045, 0.06, mats.dark);
  beam(cabin, 'f40-rear-window-sill', [-0.78, 0.70, -1.02], [0.78, 0.70, -1.02], 0.045, 0.06, mats.paint);
  // The cabin is a closed greenhouse, not floating glass panels.
  box(body, 'f40-left-sail-panel', mats.paint, [-0.79, 0.78, -0.76], [0.16, 0.28, 0.50]);
  box(body, 'f40-right-sail-panel', mats.paint, [0.79, 0.78, -0.76], [0.16, 0.28, 0.50]);

  // Side intakes: dark recessed openings with red upper/lower lips.
  for (const side of [-1, 1]) {
    const intake = new THREE.Mesh(
      new THREE.BufferGeometry(),
      mats.black
    );
    const points = [
      [side * 1.015, 0.48, -0.40], [side * 1.015, 0.48, -1.02],
      [side * 0.96, 0.68, -0.86], [side * 0.96, 0.68, -0.48]
    ];
    intake.geometry.setAttribute('position', new THREE.Float32BufferAttribute(points.flat(), 3));
    intake.geometry.setIndex([0, 1, 2, 0, 2, 3]);
    intake.geometry.computeVertexNormals();
    intake.name = 'f40-recessed-side-air-intake';
    body.add(intake);
    beam(body, 'f40-intake-upper-lip', [side * 1.02, 0.69, -0.43], [side * 0.98, 0.69, -0.89], 0.035, 0.045, mats.paint);
    beam(body, 'f40-intake-lower-lip', [side * 1.02, 0.45, -0.40], [side * 0.98, 0.45, -1.00], 0.035, 0.045, mats.paint);
    box(body, 'f40-door-handle', mats.dark, [side * 1.005, 0.66, 0.05], [0.025, 0.045, 0.13]);
    box(body, 'f40-side-sill', mats.black, [side * 0.98, 0.34, -0.02], [0.09, 0.12, 1.92]);
  }

  // Rear engine cover: raised red surround, louvered backlight and vented deck.
  quad(body, 'f40-rear-engine-cover-window', [
    [-0.55, 0.86, -0.42], [0.55, 0.86, -0.42],
    [0.73, 0.70, -1.43], [-0.73, 0.70, -1.43]
  ], mats.glass);
  for (let i = 0; i < 8; i++) {
    box(body, 'f40-rear-window-louver', mats.black,
      [0, 0.89 - i * 0.023, -0.49 - i * 0.105], [1.10 + i * 0.035, 0.018, 0.045]);
  }
  for (let i = 0; i < 9; i++) {
    box(body, 'f40-engine-cover-vent', mats.black,
      [-0.48 + i * 0.12, 0.77, -1.58], [0.045, 0.018, 0.30]);
  }
  // Rear deck lip and full-width fixed wing with separate supports.
  box(body, 'f40-rear-wing-support-left', mats.black, [-0.63, 0.99, -1.88], [0.10, 0.34, 0.14]);
  box(body, 'f40-rear-wing-support-right', mats.black, [0.63, 0.99, -1.88], [0.10, 0.34, 0.14]);
  box(body, 'f40-full-width-rear-wing-main-plane', mats.black, [0, 1.18, -1.92], [2.16, 0.12, 0.34]);
  box(body, 'f40-rear-wing-endplate-left', mats.black, [-1.02, 1.15, -1.92], [0.055, 0.24, 0.34]);
  box(body, 'f40-rear-wing-endplate-right', mats.black, [1.02, 1.15, -1.92], [0.055, 0.24, 0.34]);

  // Four distinct round rear lamps, grouped as two per side, above a rear grille.
  const lampHousingGeometry = new THREE.CylinderGeometry(0.105, 0.105, 0.055, 12);
  const lampLensGeometry = new THREE.CylinderGeometry(0.078, 0.078, 0.06, 12);
  lampHousingGeometry.rotateX(Math.PI / 2);
  lampLensGeometry.rotateX(Math.PI / 2);
  ownedGeometries.push(lampHousingGeometry, lampLensGeometry);
  const rearLampComponents = [];
  for (const side of [-1, 1]) {
    for (const offset of [0.53, 0.82]) {
      const housing = new THREE.Mesh(lampHousingGeometry, mats.black);
      housing.name = 'f40-round-taillight-housing';
      housing.position.set(side * offset, 0.72, -2.075);
      body.add(housing);
      const lens = new THREE.Mesh(lampLensGeometry, mats.tail);
      lens.name = 'f40-round-taillight-lens';
      lens.position.set(side * offset, 0.72, -2.112);
      body.add(lens);
      rearLampComponents.push({ housing, lens });
    }
  }
  box(body, 'f40-rear-grille-panel', mats.black, [0, 0.54, -2.055], [1.68, 0.28, 0.055]);
  for (let i = 0; i < 11; i++) {
    box(body, 'f40-rear-grille-slat', mats.dark, [-0.72 + i * 0.144, 0.54, -2.09], [0.035, 0.22, 0.025]);
  }
  box(body, 'f40-rear-bumper-valance', mats.black, [0, 0.31, -2.02], [1.92, 0.15, 0.16]);
  for (const side of [-1, 1]) {
    box(body, 'f40-exhaust-outlet', mats.dark, [side * 0.40, 0.30, -2.11], [0.13, 0.08, 0.07]);
  }

  // Four matched low-poly five-spoke wheels; rear package is wider and slightly taller.
  const wheels = [];
  addWheel(root, body, wheels, ownedGeometries, mats, -0.94, 1.22, true, 0.35, 0.27);
  addWheel(root, body, wheels, ownedGeometries, mats,  0.94, 1.22, true, 0.35, 0.27);
  addWheel(root, body, wheels, ownedGeometries, mats, -1.00, -1.22, false, 0.37, 0.34);
  addWheel(root, body, wheels, ownedGeometries, mats,  1.00, -1.22, false, 0.37, 0.34);

  const shadowMaterial = new THREE.MeshBasicMaterial({
    color: 0x10121d, transparent: true, opacity: 0.27, depthWrite: false
  });
  ownedMaterials.push(shadowMaterial);
  const shadow = new THREE.Mesh(new THREE.CircleGeometry(1.65, 20), shadowMaterial);
  shadow.name = 'f40-ground-shadow';
  shadow.rotation.x = -Math.PI / 2;
  shadow.position.y = CONFIG.ROAD.SURFACE_HALF_THICKNESS - CONFIG.CAR.ROOT_GROUND_OFFSET;
  shadow.scale.set(1.12, 1.58, 1);
  root.add(shadow);

  const jumpTarget = new THREE.Group();
  jumpTarget.name = 'f40-bump-jump-ground-reticle';
  const targetMaterials = [
    new THREE.MeshBasicMaterial({ color: 0x42f5ff, transparent: true, opacity: 0.96, depthWrite: false }),
    new THREE.MeshBasicMaterial({ color: 0xff4bd8, transparent: true, opacity: 0.92, depthWrite: false }),
    new THREE.MeshBasicMaterial({ color: 0xffe66d, transparent: true, opacity: 0.98, depthWrite: false })
  ];
  ownedMaterials.push(...targetMaterials);
  const ringSpecs = [[1.58, 0.055, targetMaterials[0]], [1.08, 0.035, targetMaterials[1]], [0.40, 0.045, targetMaterials[2]]];
  for (const [radius, tube, mat] of ringSpecs) {
    const geometry = new THREE.TorusGeometry(radius, tube, 4, 32);
    ownedGeometries.push(geometry);
    const ring = new THREE.Mesh(geometry, mat);
    ring.rotation.x = -Math.PI / 2;
    jumpTarget.add(ring);
  }
  jumpTarget.position.y = shadow.position.y + 0.06;
  jumpTarget.visible = false;
  root.add(jumpTarget);

  const driverWindowAnchor = new THREE.Vector3(-0.88, 0.92, 0.18);
  const externalComponents = {};
  root.traverse(object => {
    if (!object.name.startsWith('f40-')) return;
    const key = object.name.replace(/^f40-/, '').replace(/-\\d+$/, '');
    (externalComponents[key] ||= []).push(object);
  });
  root.userData = {
    wheels, body, cabin, shell, shadow, jumpTarget,
    shadowBaseY: shadow.position.y,
    shadowBaseScale: shadow.scale.clone(),
    shadowBaseOpacity: shadow.material.opacity,
    motion: { phase: 0, lastSpeed: 0 },
    driverWindowAnchor,
    externalComponents,
    vehicleName: '1988 Ferrari F40',
    rootGroundOffset: CONFIG.CAR.ROOT_GROUND_OFFSET,
    brakeLights: [],
    rearLampComponents,
    bumpJumpOwnedResources: { geometries: ownedGeometries, materials: ownedMaterials }
  };
  attachVehicleGeometryBounds(root);
  return root;
}
