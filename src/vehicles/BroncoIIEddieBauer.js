import * as THREE from '../../vendor/three.module.js';
import { CONFIG } from '../config.js';

const cube = new THREE.BoxGeometry(1, 1, 1);

function material(color, roughness = 0.55, metalness = 0, emissive = 0) {
  return new THREE.MeshStandardMaterial({
    color, roughness, metalness, flatShading: true,
    emissive, emissiveIntensity: emissive ? 1.15 : 0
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

function quad(parent, name, points, mat, ownedGeometries) {
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.Float32BufferAttribute(points.flat(), 3));
  geometry.setIndex([0, 1, 2, 0, 2, 3]);
  geometry.computeVertexNormals();
  mat.side = THREE.DoubleSide;
  const mesh = new THREE.Mesh(geometry, mat);
  mesh.name = name;
  parent.add(mesh);
  ownedGeometries.push(geometry);
  return mesh;
}

function createBroncoShellGeometry() {
  // Six-point body stations form the connected tub, hood and lower tailgate shell.
  // The upper greenhouse is built separately so its side windows remain real openings.
  const sections = [
    { z: -1.94, width: 0.84, upperWidth: 0.71, bottom: 0.25, shoulder: 1.00, top: 1.08 },
    { z: -1.58, width: 0.87, upperWidth: 0.74, bottom: 0.24, shoulder: 1.06, top: 1.12 },
    { z: -0.78, width: 0.87, upperWidth: 0.75, bottom: 0.24, shoulder: 1.08, top: 1.14 },
    { z:  0.54, width: 0.87, upperWidth: 0.75, bottom: 0.24, shoulder: 1.08, top: 1.14 },
    { z:  1.27, width: 0.85, upperWidth: 0.73, bottom: 0.25, shoulder: 0.94, top: 1.25 },
    { z:  1.91, width: 0.82, upperWidth: 0.70, bottom: 0.28, shoulder: 0.82, top: 1.20 }
  ];
  const positions = [];
  for (const s of sections) {
    positions.push(
      -s.width, s.bottom, s.z,
       s.width, s.bottom, s.z,
       s.width, s.shoulder, s.z,
       s.upperWidth, s.top, s.z,
      -s.upperWidth, s.top, s.z,
      -s.width, s.shoulder, s.z
    );
  }
  const indices = [];
  for (let i = 0; i < sections.length - 1; i++) {
    const a = i * 6;
    const b = (i + 1) * 6;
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

function createTwoToneSidePanel(side, ownedGeometries) {
  // A single shaped panel follows both wheel openings rather than laying a
  // rectangular colour sticker over the tyres.
  const shape = new THREE.Shape();
  shape.moveTo(-1.96, 0.84);
  shape.lineTo(1.96, 0.84);
  shape.lineTo(1.96, 0.30);
  shape.lineTo(1.59, 0.30);
  shape.quadraticCurveTo(1.20, 0.88, 0.81, 0.30);
  shape.lineTo(-0.80, 0.30);
  shape.quadraticCurveTo(-1.19, 0.88, -1.59, 0.30);
  shape.lineTo(-1.96, 0.30);
  shape.closePath();

  const geometry = new THREE.ShapeGeometry(shape, 12);
  const positions = geometry.getAttribute('position');
  for (let i = 0; i < positions.count; i++) {
    const u = positions.getX(i);
    const y = positions.getY(i);
    positions.setXYZ(i, side * 0.876, y, -u);
  }
  geometry.computeVertexNormals();
  ownedGeometries.push(geometry);
  return geometry;
}

function addWheel(root, body, wheels, ownedGeometries, mats, x, z, front) {
  const radius = 0.345;
  const width = 0.205;
  const pivot = new THREE.Group();
  pivot.name = front
    ? (x < 0 ? 'bronco-front-left-wheel-pivot' : 'bronco-front-right-wheel-pivot')
    : (x < 0 ? 'bronco-rear-left-wheel-pivot' : 'bronco-rear-right-wheel-pivot');
  pivot.position.set(x, CONFIG.CAR.WHEEL_CENTER_Y - 0.02, z);
  root.add(pivot);

  const tireGeometry = new THREE.CylinderGeometry(radius, radius, width, 12);
  tireGeometry.rotateZ(Math.PI / 2);
  const hubGeometry = new THREE.CylinderGeometry(radius * 0.24, radius * 0.24, width + 0.02, 10);
  hubGeometry.rotateZ(Math.PI / 2);
  const rimGeometry = new THREE.TorusGeometry(radius * 0.55, 0.018, 3, 12);
  rimGeometry.rotateY(Math.PI / 2);
  const spokeGeometry = new THREE.BoxGeometry(0.045, radius * 0.78, 0.055);
  const whitewallGeometry = new THREE.TorusGeometry(radius * 0.90, 0.008, 3, 8);
  whitewallGeometry.rotateY(Math.PI / 2);
  const archGeometry = new THREE.TorusGeometry(radius * 1.15, 0.042, 3, 12, Math.PI);
  archGeometry.rotateY(Math.PI / 2);
  ownedGeometries.push(
    tireGeometry, hubGeometry, rimGeometry, spokeGeometry, whitewallGeometry, archGeometry
  );

  const tire = new THREE.Mesh(tireGeometry, mats.tire);
  tire.name = front ? 'bronco-front-all-season-tire' : 'bronco-rear-all-season-tire';
  pivot.add(tire);

  const hub = new THREE.Mesh(hubGeometry, mats.wheel);
  hub.name = 'bronco-five-lug-wheel-hub';
  tire.add(hub);

  const rim = new THREE.Mesh(rimGeometry, mats.wheel);
  rim.name = 'bronco-five-spoke-wheel-rim';
  rim.position.x = Math.sign(x) * width * 0.34;
  tire.add(rim);

  for (let i = 0; i < 5; i++) {
    const angle = i * Math.PI * 2 / 5;
    const spoke = new THREE.Mesh(spokeGeometry, mats.wheel);
    spoke.name = 'bronco-five-spoke-wheel-detail';
    spoke.position.set(
      Math.sign(x) * width * 0.35,
      Math.cos(angle) * radius * 0.34,
      Math.sin(angle) * radius * 0.34
    );
    spoke.rotation.x = angle;
    tire.add(spoke);
  }

  for (const face of [-1, 1]) {
    const sidewall = new THREE.Mesh(whitewallGeometry, mats.whiteLetter);
    sidewall.name = 'bronco-outlined-white-letter-sidewall-ring';
    sidewall.position.x = face * width * 0.46;
    tire.add(sidewall);
  }

  pivot.userData = { tire, front, wheelRadius: radius, wheelWidth: width };
  wheels.push(pivot);

  const arch = new THREE.Mesh(archGeometry, mats.lower);
  arch.name = front ? 'bronco-front-wheel-arch-lip' : 'bronco-rear-wheel-arch-lip';
  arch.position.set(Math.sign(x) * 0.87, CONFIG.CAR.WHEEL_CENTER_Y - 0.02, z);
  body.add(arch);
}

export function createBroncoII() {
  const root = new THREE.Group();
  root.name = 'player-1989-ford-bronco-ii-eddie-bauer-4x4';
  const body = new THREE.Group();
  body.name = 'bronco-sprung-body';
  root.add(body);

  const mats = {
    paint: material(0x74323a, 0.38, 0.16),
    lower: material(0xc8b99d, 0.48, 0.12),
    accent: material(0xe8d9b8, 0.42, 0.10),
    accentDark: material(0x522c31, 0.42, 0.12),
    dark: material(0x202329, 0.58),
    black: material(0x0b0e12, 0.88),
    glass: material(0x1d3039, 0.20, 0.08),
    chrome: material(0xc4cbd0, 0.25, 0.78),
    wheel: material(0xbec5c9, 0.30, 0.72),
    tire: material(0x111317, 0.90),
    whiteLetter: material(0xe7e3d8, 0.62, 0.02),
    head: material(0xf1eee2, 0.20, 0.08, 0x56606a),
    red: material(0xb51e2b, 0.23, 0.02, 0x520710),
    amber: material(0xd98b32, 0.25, 0.02, 0x633108),
    reverse: material(0xd8ddd8, 0.22, 0.03, 0x3f4948)
  };
  const ownedGeometries = [];
  const ownedMaterials = Object.values(mats);

  const shellGeometry = createBroncoShellGeometry();
  ownedGeometries.push(shellGeometry);
  const shell = new THREE.Mesh(shellGeometry, mats.paint);
  shell.name = 'bronco-main-body-shell';
  body.add(shell);

  // The distinctive lower Light Sandalwood body colour is a shaped panel with
  // cut-outs for the wheel arches; the dual Eddie Bauer paint stripes sit above it.
  for (const side of [-1, 1]) {
    const lowerPanel = new THREE.Mesh(
      createTwoToneSidePanel(side, ownedGeometries), mats.lower
    );
    lowerPanel.name = 'bronco-eddie-bauer-two-tone-side-panel';
    body.add(lowerPanel);

    beam(body, 'bronco-upper-accent-stripe', [side * 0.884, 0.91, 0.91],
      [side * 0.884, 0.91, -1.69], 0.018, 0.016, mats.accent);
    beam(body, 'bronco-lower-accent-stripe', [side * 0.886, 0.97, 0.91],
      [side * 0.886, 0.97, -1.69], 0.012, 0.015, mats.accentDark);
    box(body, 'bronco-rocker-edge', mats.dark,
      [side * 0.855, 0.29, -0.01], [0.05, 0.075, 3.72]);
    box(body, 'bronco-door-handle', mats.chrome,
      [side * 0.89, 1.12, 0.48], [0.03, 0.055, 0.16]);
    beam(body, 'bronco-front-door-shut-line', [side * 0.87, 0.34, 0.16],
      [side * 0.87, 1.13, 0.16], 0.014, 0.016, mats.accentDark);

    // Factory-style bright low-mount western swingaway mirror: long stem,
    // separate housing and reflective face.
    beam(body, 'bronco-swingaway-mirror-stem', [side * 0.86, 1.15, 0.72],
      [side * 0.99, 1.23, 0.74], 0.04, 0.043, mats.chrome);
    box(body, 'bronco-swingaway-mirror-housing', mats.chrome,
      [side * 1.025, 1.25, 0.76], [0.12, 0.14, 0.21]);
    box(body, 'bronco-swingaway-mirror-glass', mats.dark,
      [side * 1.091, 1.25, 0.76], [0.014, 0.10, 0.16]);

    // The driver-side fuel flap is placed on the left rear quarter, above the arch.
    if (side < 0) {
      box(body, 'bronco-fuel-filler-door-outline', mats.accentDark,
        [side * 0.882, 0.82, -1.73], [0.025, 0.22, 0.26]);
      box(body, 'bronco-fuel-filler-door', mats.paint,
        [side * 0.898, 0.82, -1.73], [0.018, 0.18, 0.22]);
    }
  }

  // The 1989 aero nose uses a square grille/headlamp layout, not XL Sport's
  // optional brush guard or fog lamps.
  box(body, 'bronco-front-fascia', mats.paint, [0, 0.91, 1.93], [1.74, 0.57, 0.12]);
  box(body, 'bronco-front-grille-bright-surround', mats.chrome,
    [0, 0.99, 2.006], [0.96, 0.59, 0.055]);
  box(body, 'bronco-front-grille-opening', mats.black,
    [0, 0.99, 2.041], [0.85, 0.48, 0.035]);
  for (let i = 0; i < 4; i++) {
    box(body, 'bronco-front-grille-horizontal-bar', mats.chrome,
      [0, 0.80 + i * 0.125, 2.066], [0.83, 0.027, 0.018]);
  }
  for (let i = 0; i < 3; i++) {
    box(body, 'bronco-front-grille-vertical-bar', mats.chrome,
      [-0.30 + i * 0.30, 0.99, 2.068], [0.025, 0.46, 0.018]);
  }
  const ovalGeometry = new THREE.SphereGeometry(0.105, 12, 8);
  ovalGeometry.scale(1, 0.62, 0.20);
  ownedGeometries.push(ovalGeometry);
  const fordOval = new THREE.Mesh(ovalGeometry, mats.dark);
  fordOval.name = 'bronco-front-oval-emblem';
  fordOval.position.set(0, 0.99, 2.084);
  body.add(fordOval);

  for (const side of [-1, 1]) {
    box(body, 'bronco-front-headlamp-bright-frame', mats.chrome,
      [side * 0.66, 1.055, 2.006], [0.38, 0.30, 0.055]);
    box(body, 'bronco-front-headlamp-housing', mats.dark,
      [side * 0.66, 1.055, 2.044], [0.33, 0.25, 0.04]);
    box(body, 'bronco-front-headlamp-lens', mats.head,
      [side * 0.66, 1.055, 2.071], [0.29, 0.21, 0.025]);
    box(body, 'bronco-front-amber-turn-signal', mats.amber,
      [side * 0.66, 0.84, 2.068], [0.30, 0.09, 0.024]);
  }

  // Bright wraparound front bumper with its separate black rub strip.
  box(body, 'bronco-front-bright-wraparound-bumper', mats.chrome,
    [0, 0.49, 2.005], [2.02, 0.19, 0.20]);
  box(body, 'bronco-front-bumper-rub-strip', mats.black,
    [0, 0.51, 2.111], [1.63, 0.055, 0.022]);
  for (const side of [-1, 1]) {
    beam(body, 'bronco-front-bumper-corner-return',
      [side * 0.91, 0.49, 2.01], [side * 1.00, 0.47, 1.75], 0.14, 0.14, mats.chrome);
  }

  // Closed two-door greenhouse: front door glass, large privacy quarter glass,
  // painted roof, full-width rear window frame and solid side pillars.
  const cabin = new THREE.Group();
  cabin.name = 'bronco-enclosed-greenhouse';
  body.add(cabin);
  quad(cabin, 'bronco-windshield-glass', [
    [-0.80, 1.18, 0.86], [0.80, 1.18, 0.86],
    [0.71, 1.75, 0.36], [-0.71, 1.75, 0.36]
  ], mats.glass, ownedGeometries);
  quad(cabin, 'bronco-roof-panel', [
    [-0.74, 1.84, 0.36], [0.74, 1.84, 0.36],
    [0.75, 1.84, -1.40], [-0.75, 1.84, -1.40]
  ], mats.paint, ownedGeometries);
  quad(cabin, 'bronco-rear-window-glass', [
    [-0.73, 1.12, -1.965], [0.73, 1.12, -1.965],
    [0.73, 1.62, -1.965], [-0.73, 1.62, -1.965]
  ], mats.glass, ownedGeometries);

  for (const side of [-1, 1]) {
    quad(cabin, 'bronco-front-door-glass', [
      [side * 0.87, 1.18, 0.80], [side * 0.87, 1.18, 0.10],
      [side * 0.76, 1.72, 0.10], [side * 0.76, 1.72, 0.36]
    ], mats.glass, ownedGeometries);
    quad(cabin, 'bronco-rear-privacy-quarter-glass', [
      [side * 0.87, 1.18, 0.04], [side * 0.87, 1.18, -1.28],
      [side * 0.76, 1.72, -1.28], [side * 0.76, 1.72, 0.04]
    ], mats.glass, ownedGeometries);

    beam(cabin, 'bronco-a-pillar', [side * 0.87, 1.18, 0.86],
      [side * 0.71, 1.82, 0.36], 0.075, 0.085, mats.paint);
    beam(cabin, 'bronco-b-pillar', [side * 0.87, 1.18, 0.10],
      [side * 0.76, 1.82, 0.10], 0.09, 0.10, mats.paint);
    beam(cabin, 'bronco-c-pillar', [side * 0.87, 1.18, -1.28],
      [side * 0.76, 1.82, -1.28], 0.18, 0.15, mats.paint);
    beam(cabin, 'bronco-roof-side-rail', [side * 0.71, 1.78, 0.36],
      [side * 0.75, 1.78, -1.40], 0.075, 0.12, mats.paint);
    beam(cabin, 'bronco-side-window-beltline', [side * 0.87, 1.18, 0.86],
      [side * 0.87, 1.18, -1.28], 0.045, 0.055, mats.dark);
  }

  beam(cabin, 'bronco-windshield-header', [-0.71, 1.80, 0.36],
    [0.71, 1.80, 0.36], 0.06, 0.10, mats.paint);
  beam(cabin, 'bronco-rear-roof-header', [-0.75, 1.84, -1.40],
    [0.75, 1.84, -1.40], 0.07, 0.08, mats.paint);
  beam(cabin, 'bronco-windshield-cowl', [-0.80, 1.18, 0.86],
    [0.80, 1.18, 0.86], 0.045, 0.06, mats.dark);
  beam(cabin, 'bronco-rear-window-upper-frame', [-0.76, 1.64, -1.97],
    [0.76, 1.64, -1.97], 0.065, 0.075, mats.paint);
  beam(cabin, 'bronco-rear-window-lower-sill', [-0.76, 1.11, -1.97],
    [0.76, 1.11, -1.97], 0.065, 0.075, mats.lower);
  for (const side of [-1, 1]) {
    beam(cabin, 'bronco-rear-window-side-frame', [side * 0.76, 1.11, -1.97],
      [side * 0.76, 1.64, -1.97], 0.06, 0.075, mats.paint);
  }

  // A dark interior bulkhead and floor keep the cabin from reading as an empty shell.
  box(cabin, 'bronco-interior-cabin-backdrop', mats.dark,
    [0, 1.29, -0.60], [1.48, 0.36, 2.30]);

  // Two front windshield wipers; the rear defroster and powered wiper/washer
  // are separate visible pieces on the vertical liftgate glass.
  for (const side of [-1, 1]) {
    beam(body, 'bronco-front-windshield-wiper', [side * 0.59, 1.18, 0.89],
      [side * 0.16, 1.18, 0.96], 0.018, 0.018, mats.dark);
  }
  for (let i = 0; i < 6; i++) {
    box(body, 'bronco-rear-window-defroster-line', mats.accent,
      [0, 1.18 + i * 0.075, -1.982], [1.43, 0.009, 0.009]);
  }
  const rearWiper = beam(body, 'bronco-rear-window-wiper-arm',
    [-0.12, 1.18, -2.012], [-0.50, 1.38, -2.012], 0.025, 0.027, mats.dark);
  rearWiper.name = 'bronco-rear-window-wiper-arm';
  box(body, 'bronco-rear-window-wiper-blade', mats.black,
    [-0.57, 1.40, -2.012], [0.30, 0.025, 0.035], [0, 0, -0.15]);

  // Lower rear liftgate panel and step bumper. The outside spare stays on its
  // factory swingaway carrier, not on the roof or inside the cargo bay.
  box(body, 'bronco-rear-liftgate-lower-panel', mats.lower,
    [0, 0.68, -1.972], [1.78, 0.77, 0.065]);
  box(body, 'bronco-rear-liftgate-seam', mats.accentDark,
    [0, 1.075, -2.012], [1.65, 0.018, 0.018]);
  box(body, 'bronco-rear-liftgate-handle', mats.chrome,
    [0.62, 1.01, -2.025], [0.18, 0.055, 0.035]);

  const rearLampComponents = [];
  for (const side of [-1, 1]) {
    const x = side * 0.76;
    box(body, 'bronco-rear-taillight-housing', mats.black,
      [x, 0.78, -2.01], [0.19, 0.79, 0.065]);
    const redUpper = box(body, 'bronco-rear-taillight-red-upper', mats.red,
      [x, 0.99, -2.053], [0.145, 0.31, 0.025]);
    const redLower = box(body, 'bronco-rear-taillight-red-lower', mats.red,
      [x, 0.75, -2.053], [0.145, 0.14, 0.025]);
    const amber = box(body, 'bronco-rear-taillight-amber-section', mats.amber,
      [x, 0.59, -2.053], [0.145, 0.12, 0.025]);
    const reverse = box(body, 'bronco-rear-taillight-reverse-section', mats.reverse,
      [x, 0.47, -2.053], [0.145, 0.08, 0.025]);
    rearLampComponents.push({ redUpper, redLower, amber, reverse });
  }

  box(body, 'bronco-rear-bright-step-bumper', mats.chrome,
    [0, 0.39, -2.08], [1.84, 0.20, 0.21]);
  box(body, 'bronco-rear-bumper-rub-strip', mats.black,
    [0, 0.43, -2.194], [1.56, 0.06, 0.025]);
  box(body, 'bronco-rear-bumper-step-pad', mats.dark,
    [0, 0.51, -2.195], [0.82, 0.035, 0.025]);

  // Swingaway spare: upright all-season tyre, black cargo cover, and tubular
  // carrier hinged at the rear corner. It is distinct from the tailgate glass.
  const spareTireGeometry = new THREE.CylinderGeometry(0.345, 0.345, 0.205, 16);
  spareTireGeometry.rotateX(Math.PI / 2);
  const spareCoverGeometry = new THREE.CylinderGeometry(0.295, 0.295, 0.04, 16);
  spareCoverGeometry.rotateX(Math.PI / 2);
  const spareCoverRingGeometry = new THREE.TorusGeometry(0.278, 0.014, 4, 16);
  const spareHubGeometry = new THREE.SphereGeometry(0.095, 12, 8);
  spareHubGeometry.scale(1, 0.75, 0.20);
  ownedGeometries.push(spareTireGeometry, spareCoverGeometry, spareCoverRingGeometry, spareHubGeometry);

  const spareTire = new THREE.Mesh(spareTireGeometry, mats.tire);
  spareTire.name = 'bronco-swingaway-spare-tire';
  spareTire.position.set(0, 0.70, -2.15);
  body.add(spareTire);

  const spareCover = new THREE.Mesh(spareCoverGeometry, mats.black);
  spareCover.name = 'bronco-swingaway-spare-cargo-cover';
  spareCover.position.set(0, 0.70, -2.285);
  body.add(spareCover);

  const spareCoverRing = new THREE.Mesh(spareCoverRingGeometry, mats.accent);
  spareCoverRing.name = 'bronco-spare-cover-outer-ring';
  spareCoverRing.position.set(0, 0.70, -2.312);
  body.add(spareCoverRing);

  const spareHub = new THREE.Mesh(spareHubGeometry, mats.lower);
  spareHub.name = 'bronco-spare-cover-centre-medallion';
  spareHub.position.set(0, 0.70, -2.314);
  body.add(spareHub);

  const carrier = mats.chrome;
  beam(body, 'bronco-spare-carrier-upper-arm', [0.36, 1.12, -2.32],
    [0.99, 1.12, -2.32], 0.055, 0.06, carrier);
  beam(body, 'bronco-spare-carrier-lower-arm', [0.36, 0.28, -2.32],
    [0.99, 0.28, -2.32], 0.055, 0.06, carrier);
  beam(body, 'bronco-spare-carrier-hinge-post', [0.99, 0.28, -2.32],
    [0.99, 1.12, -2.32], 0.075, 0.075, carrier);
  beam(body, 'bronco-spare-carrier-upper-brace', [0.36, 1.12, -2.32],
    [0.02, 0.97, -2.32], 0.045, 0.05, carrier);
  beam(body, 'bronco-spare-carrier-lower-brace', [0.36, 0.28, -2.32],
    [0.02, 0.43, -2.32], 0.045, 0.05, carrier);
  box(body, 'bronco-spare-carrier-hinge-cover', mats.dark,
    [1.00, 0.70, -2.25], [0.09, 0.24, 0.12]);

  // Four identical five-spoke wheels, with the factory 15-inch cast-aluminium
  // face and outlined-white-letter all-season tyre treatment.
  const wheels = [];
  const frontZ = 1.19;
  const rearZ = -1.20;
  for (const x of [-0.72, 0.72]) {
    addWheel(root, body, wheels, ownedGeometries, mats, x, frontZ, true);
    addWheel(root, body, wheels, ownedGeometries, mats, x, rearZ, false);
  }

  const shadowMaterial = new THREE.MeshBasicMaterial({
    color: 0x10121d, transparent: true, opacity: 0.29, depthWrite: false
  });
  ownedMaterials.push(shadowMaterial);
  const shadowGeometry = new THREE.CircleGeometry(1.72, 24);
  ownedGeometries.push(shadowGeometry);
  const shadow = new THREE.Mesh(shadowGeometry, shadowMaterial);
  shadow.name = 'bronco-ground-shadow';
  shadow.rotation.x = -Math.PI / 2;
  shadow.position.y = CONFIG.ROAD.SURFACE_HALF_THICKNESS - CONFIG.CAR.ROOT_GROUND_OFFSET;
  shadow.scale.set(1.18, 1.62, 1);
  root.add(shadow);

  const jumpTarget = new THREE.Group();
  jumpTarget.name = 'bronco-bump-jump-ground-reticle';
  const targetMaterials = [
    new THREE.MeshBasicMaterial({ color: 0x42f5ff, transparent: true, opacity: 0.96, depthWrite: false }),
    new THREE.MeshBasicMaterial({ color: 0xff4bd8, transparent: true, opacity: 0.92, depthWrite: false }),
    new THREE.MeshBasicMaterial({ color: 0xffe66d, transparent: true, opacity: 0.98, depthWrite: false })
  ];
  ownedMaterials.push(...targetMaterials);
  for (const [radius, tube, mat] of [
    [1.62, 0.055, targetMaterials[0]],
    [1.12, 0.035, targetMaterials[1]],
    [0.42, 0.045, targetMaterials[2]]
  ]) {
    const geometry = new THREE.TorusGeometry(radius, tube, 4, 36);
    ownedGeometries.push(geometry);
    const ring = new THREE.Mesh(geometry, mat);
    ring.rotation.x = -Math.PI / 2;
    jumpTarget.add(ring);
  }
  jumpTarget.position.y = shadow.position.y + 0.06;
  jumpTarget.visible = false;
  root.add(jumpTarget);

  const externalComponents = {};
  root.traverse(object => {
    if (!object.name.startsWith('bronco-')) return;
    const key = object.name.replace(/^bronco-/, '').replace(/-\d+$/, '');
    (externalComponents[key] ||= []).push(object);
  });

  root.userData = {
    wheels, body, cabin, shell, shadow, jumpTarget,
    shadowBaseY: shadow.position.y,
    shadowBaseScale: shadow.scale.clone(),
    shadowBaseOpacity: shadow.material.opacity,
    motion: { phase: 0, lastSpeed: 0 },
    driverWindowAnchor: new THREE.Vector3(-0.88, 1.38, 0.43),
    externalComponents,
    vehicleName: '1989 Ford Bronco II Eddie Bauer 4x4',
    rootGroundOffset: CONFIG.CAR.ROOT_GROUND_OFFSET,
    brakeLights: [],
    rearLampComponents,
    bumpJumpOwnedResources: { geometries: ownedGeometries, materials: ownedMaterials }
  };
  return root;
}
