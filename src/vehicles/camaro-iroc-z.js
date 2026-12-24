import * as THREE from '../../vendor/three.module.js';
import { CONFIG } from '../config.js';

const LENGTH = 4.877;
const WIDTH = LENGTH * 0.398;
const HEIGHT = LENGTH * 0.261;
const WHEELBASE = LENGTH * 0.564;
const FRONT_TRACK = LENGTH * 0.317;
const REAR_TRACK = LENGTH * 0.316;
const WHEEL_DIAMETER = LENGTH * 0.149;
const WHEEL_RADIUS = WHEEL_DIAMETER / 2;
const FRONT_TIRE_WIDTH = LENGTH * 0.060;
const REAR_TIRE_WIDTH = LENGTH * 0.067;
const FRONT_AXLE_S = 0.207;
const REAR_AXLE_S = 0.771;
const FRONT_AXLE_Z = LENGTH * (0.5 - FRONT_AXLE_S);
const REAR_AXLE_Z = LENGTH * (0.5 - REAR_AXLE_S);
const WHEEL_CENTER_Y = WHEEL_RADIUS + 0.04;
const ROOT_GROUND_OFFSET = CONFIG.ROAD.SURFACE_HALF_THICKNESS -
  (WHEEL_CENTER_Y - WHEEL_RADIUS);
const MATERIAL_BUDGET = 11;
const TRIANGLE_BUDGET = 4497;
const GEOMETRY_REVISION = 'camaro-iroc-z-loft-v5';

const RAW_STATIONS = [
  [0.000, 0.158, 0.075, 0.070, 0.040, 0.144],
  [0.025, 0.179, 0.095, 0.085, 0.038, 0.164],
  [0.060, 0.192, 0.120, 0.100, 0.036, 0.176],
  [0.120, 0.199, 0.138, 0.126, 0.034, 0.184],
  [0.207, 0.198, 0.144, 0.130, 0.034, 0.182],
  [0.280, 0.195, 0.150, 0.132, 0.033, 0.178],
  [0.340, 0.192, 0.158, 0.134, 0.033, 0.172],
  [0.390, 0.180, 0.215, 0.136, 0.033, 0.158],
  [0.440, 0.144, 0.261, 0.138, 0.033, 0.144],
  [0.500, 0.144, 0.261, 0.138, 0.033, 0.144],
  [0.560, 0.142, 0.253, 0.140, 0.033, 0.142],
  [0.620, 0.168, 0.228, 0.142, 0.033, 0.154],
  [0.700, 0.189, 0.180, 0.146, 0.033, 0.174],
  [0.771, 0.199, 0.178, 0.148, 0.034, 0.184],
  [0.870, 0.195, 0.170, 0.150, 0.036, 0.180],
  [0.940, 0.185, 0.155, 0.148, 0.038, 0.170],
  [1.000, 0.168, 0.120, 0.140, 0.042, 0.154]
];

const TARGETS = Object.freeze({
  widthLength: 0.398,
  heightLength: 0.261,
  wheelbaseLength: 0.564,
  wheelDiameterLength: 0.149,
  frontTrackLength: 0.317,
  rearTrackLength: 0.316,
  frontTireWidthLength: 0.060,
  rearTireWidthLength: 0.067,
  relativeLength: 1.000
});

function createMaterials(ownedMaterials) {
  const standard = (color, roughness = 0.6, emissive = 0) => {
    const material = new THREE.MeshStandardMaterial({
      color, roughness, metalness: color === 0xc3c8ce ? 0.64 : 0.04,
      flatShading: true,
      emissive,
      emissiveIntensity: emissive ? 1.35 : 0
    });
    ownedMaterials.push(material);
    return material;
  };
  const basic = (color, opacity = 1) => {
    const material = new THREE.MeshBasicMaterial({
      color, transparent: opacity < 1, opacity, depthWrite: opacity === 1
    });
    ownedMaterials.push(material);
    return material;
  };
  const amber = basic(0xffa63a, 0.98);
  return {
    paint: standard(0xe32636, 0.29),
    black: standard(0x11151c, 0.70),
    dark: standard(0x252a31, 0.46),
    silver: standard(0xc3c8ce, 0.28),
    glass: standard(0x18323f, 0.16),
    head: standard(0xffefcf, 0.20, 0xffdba8),
    tail: standard(0xe51e34, 0.22, 0xff001e),
    shadow: basic(0x10121d, 0.27),
    targetCyan: basic(0x42f5ff, 0.96),
    targetPink: basic(0xff4bd8, 0.92),
    targetYellow: amber,
    amber
  };
}

function stationFromRaw(row) {
  const [s, w, top, belt, sill, roofHalf] = row;
  const shoulder = belt + Math.min(0.035, (top - belt) * 0.34);
  return {
    s, z: LENGTH * (0.5 - s),
    w: w * LENGTH,
    topY: top * LENGTH,
    beltY: belt * LENGTH,
    sillY: sill * LENGTH,
    shoulderY: shoulder * LENGTH,
    roofHalf: roofHalf * LENGTH
  };
}

const STATIONS = RAW_STATIONS.map(stationFromRaw);

function sectionPoints(station) {
  const w = station.w;
  const shoulderX = w * 0.985;
  const roofX = station.roofHalf;
  const yFloor = station.sillY;
  return [
    [-w, yFloor, station.z],
    [-w, station.beltY, station.z],
    [-shoulderX, station.shoulderY, station.z],
    [-roofX, station.topY, station.z],
    [0, station.topY, station.z],
    [roofX, station.topY, station.z],
    [shoulderX, station.shoulderY, station.z],
    [w, station.beltY, station.z],
    [w, yFloor, station.z],
    [0, yFloor, station.z]
  ];
}

function geometryFromFaces(positions, indices) {
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geometry.setIndex(indices);
  geometry.computeVertexNormals();
  geometry.computeBoundingBox();
  geometry.computeBoundingSphere();
  return geometry;
}

function makeLoftGeometry(stations, ownedGeometries) {
  const sections = stations.map(sectionPoints);
  const positions = sections.flat(2);
  const indices = [];
  const skipped = { sideGlass: 0, roofGlass: 0, wheelOpenings: 0 };
  const addQuad = (a, b, c, d) => indices.push(a, b, c, a, c, d);
  for (let stationIndex = 0; stationIndex < stations.length - 1; stationIndex++) {
    const sMid = (stations[stationIndex].s + stations[stationIndex + 1].s) * 0.5;
    const zMid = (stations[stationIndex].z + stations[stationIndex + 1].z) * 0.5;
    const baseA = stationIndex * 10;
    const baseB = (stationIndex + 1) * 10;
    for (let edge = 0; edge < 10; edge++) {
      const isSideGlass = (edge === 2 || edge === 5) && sMid >= 0.34 && sMid <= 0.70;
      const isRoofGlass = (edge === 3 || edge === 4) &&
        ((sMid >= 0.34 && sMid <= 0.44) ||
         (sMid >= 0.44 && sMid <= 0.56) ||
         (sMid >= 0.56 && sMid <= 0.70));
      const nearFrontArch = Math.abs(zMid - FRONT_AXLE_Z) < WHEEL_RADIUS * 1.06;
      const nearRearArch = Math.abs(zMid - REAR_AXLE_Z) < WHEEL_RADIUS * 1.06;
      const isWheelOpening = (edge === 0 || edge === 1 || edge === 6 || edge === 7) &&
        (nearFrontArch || nearRearArch);
      if (isSideGlass) { skipped.sideGlass++; continue; }
      if (isRoofGlass) { skipped.roofGlass++; continue; }
      if (isWheelOpening) { skipped.wheelOpenings++; continue; }
      addQuad(baseA + edge, baseB + edge, baseB + ((edge + 1) % 10), baseA + ((edge + 1) % 10));
    }
  }

  // Closed front and rear end caps; each cap is triangulated around a centre point.
  const appendCap = (section, ringBase, reverse) => {
    const centreIndex = positions.length / 3;
    const centre = [0, section[4][1] * 0.55 + section[9][1] * 0.45, section[0][2]];
    positions.push(...centre);
    for (let i = 0; i < 10; i++) {
      const next = (i + 1) % 10;
      indices.push(centreIndex,
        ringBase + (reverse ? next : i),
        ringBase + (reverse ? i : next));
    }
  };
  // Preserve the exact front/rear station rings and close each end once.
  appendCap(sections[0], 0, true);
  appendCap(sections[sections.length - 1], (sections.length - 1) * 10, false);

  const geometry = geometryFromFaces(positions, indices);
  ownedGeometries.push(geometry);
  return { geometry, sections, skipped };
}

function makePatchFromPairs(stations, pairForStation, material, parent, ownedGeometries, name) {
  const positions = [];
  const indices = [];
  const relevant = stations.map((station, index) => ({ station, index, pair: pairForStation(station, index) }))
    .filter(entry => entry.pair);
  for (const entry of relevant) positions.push(...entry.pair[0], ...entry.pair[1]);
  for (let i = 0; i < relevant.length - 1; i++) {
    const a = i * 2;
    const b = (i + 1) * 2;
    indices.push(a, b, b + 1, a, b + 1, a + 1);
  }
  if (relevant.length < 2) return null;
  const geometry = geometryFromFaces(positions, indices);
  ownedGeometries.push(geometry);
  const mesh = new THREE.Mesh(geometry, material);
  mesh.name = name;
  parent.add(mesh);
  return mesh;
}

function makeTopPatch(stations, startS, endS, leftRatio, rightRatio, material, parent, ownedGeometries, name) {
  const positions = [];
  const indices = [];
  const chosen = stations.filter(station => station.s >= startS - 1e-8 && station.s <= endS + 1e-8);
  const pointAt = (station, t) => [
    THREE.MathUtils.lerp(-station.roofHalf, station.roofHalf, t),
    station.topY + 0.0025,
    station.z
  ];
  for (const station of chosen) {
    positions.push(...pointAt(station, leftRatio), ...pointAt(station, rightRatio));
  }
  for (let i = 0; i < chosen.length - 1; i++) {
    const a = i * 2;
    const b = (i + 1) * 2;
    indices.push(a, b, b + 1, a, b + 1, a + 1);
  }
  const geometry = geometryFromFaces(positions, indices);
  ownedGeometries.push(geometry);
  const mesh = new THREE.Mesh(geometry, material);
  mesh.name = name;
  parent.add(mesh);
  return mesh;
}

function beam(parent, start, end, width, depth, material, name, ownedGeometries) {
  const direction = new THREE.Vector3().subVectors(
    new THREE.Vector3(...end), new THREE.Vector3(...start)
  );
  const geometry = new THREE.BoxGeometry(1, 1, 1);
  ownedGeometries.push(geometry);
  const mesh = new THREE.Mesh(geometry, material);
  mesh.position.set(
    (start[0] + end[0]) * 0.5,
    (start[1] + end[1]) * 0.5,
    (start[2] + end[2]) * 0.5
  );
  mesh.scale.set(width, direction.length(), depth);
  mesh.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), direction.normalize());
  mesh.name = name;
  parent.add(mesh);
  return mesh;
}

function tube(parent, points, radius, material, name, ownedGeometries) {
  const vectors = points.map(point => new THREE.Vector3(...point));
  const curve = new THREE.CatmullRomCurve3(vectors, false, 'centripetal', 0.25);
  // One tube segment per authored feature-line span keeps the retro hard edges
  // and avoids spending the triangle budget on smooth, ornamental tubing.
  const segments = Math.max(2, points.length - 1);
  const geometry = new THREE.TubeGeometry(curve, segments, radius, 3, false);
  ownedGeometries.push(geometry);
  const mesh = new THREE.Mesh(geometry, material);
  mesh.name = name;
  parent.add(mesh);
  return mesh;
}

function interpolateStation(s) {
  if (s <= STATIONS[0].s) return STATIONS[0];
  if (s >= STATIONS[STATIONS.length - 1].s) return STATIONS[STATIONS.length - 1];
  for (let i = 0; i < STATIONS.length - 1; i++) {
    const a = STATIONS[i];
    const b = STATIONS[i + 1];
    if (s >= a.s && s <= b.s) {
      const t = (s - a.s) / (b.s - a.s);
      const mix = key => THREE.MathUtils.lerp(a[key], b[key], t);
      return {
        s, z: LENGTH * (0.5 - s),
        w: mix('w'), topY: mix('topY'), beltY: mix('beltY'),
        sillY: mix('sillY'), shoulderY: mix('shoulderY'),
        roofHalf: mix('roofHalf')
      };
    }
  }
  return STATIONS[0];
}

function pointAt(station, index) {
  return sectionPoints(station)[index];
}

function sideRailPoint(station, side, index = 2, lift = 0.004) {
  const p = pointAt(station, index);
  return [Math.abs(p[0]) * side, p[1] + lift, p[2]];
}

function makeWheelArchPoints(side, axleZ) {
  const archRadius = WHEEL_RADIUS * 1.13;
  const points = [];
  for (let i = 0; i <= 12; i++) {
    const angle = Math.PI * i / 12;
    points.push([
      side * (WIDTH * 0.5 - 0.018),
      WHEEL_CENTER_Y + Math.sin(angle) * archRadius,
      axleZ + Math.cos(angle) * archRadius
    ]);
  }
  return points;
}

function makeWheelAssembly(root, side, front, materials, ownedGeometries) {
  const track = front ? FRONT_TRACK : REAR_TRACK;
  const tireWidth = front ? FRONT_TIRE_WIDTH : REAR_TIRE_WIDTH;
  const axleZ = front ? FRONT_AXLE_Z : REAR_AXLE_Z;
  const pivot = new THREE.Group();
  pivot.name = front ? 'front-wheel-pivot' : 'rear-wheel-pivot';
  pivot.position.set(side * track * 0.5, WHEEL_CENTER_Y, axleZ);
  root.add(pivot);

  const tireGeometry = new THREE.CylinderGeometry(WHEEL_RADIUS, WHEEL_RADIUS, tireWidth, 12, 1, false);
  tireGeometry.rotateZ(Math.PI / 2);
  ownedGeometries.push(tireGeometry);
  const tire = new THREE.Mesh(tireGeometry, materials.black);
  tire.name = 'low-profile-performance-tire';
  pivot.add(tire);

  const outerFaceX = side * (tireWidth * 0.5 + 0.012);
  const hubGeometry = new THREE.CylinderGeometry(WHEEL_RADIUS * 0.30, WHEEL_RADIUS * 0.30, 0.065, 10, 1, false);
  hubGeometry.rotateZ(Math.PI / 2);
  ownedGeometries.push(hubGeometry);
  const hub = new THREE.Mesh(hubGeometry, materials.silver);
  hub.position.x = outerFaceX;
  hub.name = 'five-spoke-wheel-hub';
  tire.add(hub);

  const rimGeometry = new THREE.TorusGeometry(WHEEL_RADIUS * 0.76, 0.018, 3, 12);
  rimGeometry.rotateY(Math.PI / 2);
  ownedGeometries.push(rimGeometry);
  const rim = new THREE.Mesh(rimGeometry, materials.silver);
  rim.position.x = outerFaceX + side * 0.006;
  rim.name = 'alloy-rim-ring';
  tire.add(rim);

  const spokes = [];
  const spokeGeometry = new THREE.BoxGeometry(0.038, WHEEL_RADIUS * 0.72, WHEEL_RADIUS * 0.16);
  ownedGeometries.push(spokeGeometry);
  for (let spokeIndex = 0; spokeIndex < 5; spokeIndex++) {
    const angle = spokeIndex * Math.PI * 2 / 5;
    const spoke = new THREE.Mesh(spokeGeometry, materials.silver);
    spoke.position.set(
      outerFaceX + side * 0.008,
      Math.cos(angle) * WHEEL_RADIUS * 0.34,
      Math.sin(angle) * WHEEL_RADIUS * 0.34
    );
    spoke.rotation.x = angle;
    spoke.name = 'five-spoke-alloy-spoke';
    tire.add(spoke);
    spokes.push(spoke);
  }

  const capGeometry = new THREE.CylinderGeometry(WHEEL_RADIUS * 0.12, WHEEL_RADIUS * 0.12, 0.075, 8, 1, false);
  capGeometry.rotateZ(Math.PI / 2);
  ownedGeometries.push(capGeometry);
  const centerCap = new THREE.Mesh(capGeometry, materials.black);
  centerCap.position.x = outerFaceX + side * 0.015;
  centerCap.name = 'alloy-wheel-centre-cap';
  tire.add(centerCap);



  pivot.userData = {
    tire,
    front,
    wheelRadius: WHEEL_RADIUS,
    tireWidth,
    spokes,
    hub,
    rim,
    centerCap
  };
  return pivot;
}

function makeTarget(root, materials, ownedGeometries) {
  const target = new THREE.Group();
  target.name = 'bump-jump-ground-reticle';
  const addRing = (radius, tubeRadius, material, arc = Math.PI * 2, rotation = 0) => {
    const geometry = new THREE.TorusGeometry(radius, tubeRadius, 3, 24, arc);
    ownedGeometries.push(geometry);
    const ring = new THREE.Mesh(geometry, material);
    ring.rotation.x = -Math.PI / 2;
    ring.rotation.z = rotation;
    target.add(ring);
  };
  addRing(1.58, 0.055, materials.targetCyan, Math.PI * 0.43, 0);
  addRing(1.58, 0.055, materials.targetCyan, Math.PI * 0.43, Math.PI / 2);
  addRing(1.08, 0.035, materials.targetPink);
  addRing(0.40, 0.045, materials.targetYellow);
  const tickGeometry = new THREE.BoxGeometry(0.12, 0.035, 0.64);
  ownedGeometries.push(tickGeometry);
  for (const angle of [0, Math.PI / 2, Math.PI, Math.PI * 1.5]) {
    const tick = new THREE.Mesh(tickGeometry, materials.targetYellow);
    tick.rotation.y = angle;
    tick.position.set(Math.sin(angle) * 1.83, 0, Math.cos(angle) * 1.83);
    target.add(tick);
  }
  target.position.y = CONFIG.ROAD.SURFACE_HALF_THICKNESS - ROOT_GROUND_OFFSET + 0.06;
  target.visible = false;
  root.add(target);
  return target;
}

function addFeatureLine(parent, points, radius, material, name, ownedGeometries) {
  return tube(parent, points, radius, material, name, ownedGeometries);
}

function createComponentMap(components) {
  return {
    bodyShell: components.shell,
    front: {
      fascia: components.frontFascia, bumper: components.frontBumper,
      grille: components.grille, headlights: components.headlights,
      headlightHousings: components.headlightHousings,
      fogLights: components.fogLights, airDam: components.frontAirDam
    },
    cabin: {
      windshield: components.windshield,
      sideGlass: components.sideWindows,
      roof: {
        rails: components.roofRails, panels: components.tTopPanels,
        centreBar: components.roofCentreBar,
        frontHeader: components.roofFrontHeader, rearHeader: components.roofRearHeader
      },
      rearGlass: components.rearHatch,
      rearGlassFrame: components.rearHatchFrames,
      bPillars: components.bPillars,
      rearSailPanels: components.rearQuarterPanels,
      rearInterior: components.rearCabinInterior
    },
    trim: { exhaustTip: components.exhaustTip, groundEffects: components.groundEffects },
    mirrors: components.mirrors,
    rear: {
      fascia: components.rearFascia, bumper: components.rearBumper,
      taillightBandBacking: components.tailBandBacking,
      taillightHousings: components.taillightHousings,
      taillights: components.taillights,
      spoiler: {
        blade: components.spoilerBlade, supports: components.spoilerSupports,
        stopLamp: components.spoilerStop
      }
    },
    wheelArches: components.wheelArches,
    wheels: components.wheels,
    featureLines: components.features
  };
}

export function createCamaroIROCZ() {
  const root = new THREE.Group();
  root.name = 'player-camaro-iroc-z';
  const body = new THREE.Group();
  body.name = 'camaro-body-animation-group';
  root.add(body);

  const ownedGeometries = [];
  const ownedMaterials = [];
  const materials = createMaterials(ownedMaterials);
  materials.glass.side = THREE.DoubleSide;
  materials.glass.needsUpdate = true;
  const { geometry: shellGeometry, sections, skipped } = makeLoftGeometry(STATIONS, ownedGeometries);
  const shell = new THREE.Mesh(shellGeometry, materials.paint);
  shell.name = 'single-station-lofted-body-shell';
  shell.material.side = THREE.DoubleSide;
  body.add(shell);

  const cabin = new THREE.Group();
  cabin.name = 'camaro-greenhouse';
  body.add(cabin);
  const frontFascia = new THREE.Group();
  frontFascia.name = 'integrated-front-fascia-assembly';
  body.add(frontFascia);
  const rearFascia = new THREE.Group();
  rearFascia.name = 'integrated-rear-fascia-assembly';
  body.add(rearFascia);

  const frontFaceZ = LENGTH * (0.5 - 0.060);
  const rearFaceZ = LENGTH * (0.5 - 0.940);
  const frontFasciaPanel = new THREE.Mesh(new THREE.BoxGeometry(WIDTH * 0.98, LENGTH * 0.085, 0.035), materials.paint);
  ownedGeometries.push(frontFasciaPanel.geometry);
  frontFasciaPanel.position.set(0, LENGTH * 0.078, frontFaceZ - 0.018);
  frontFasciaPanel.name = 'integrated-front-bumper-fascia';
  frontFascia.add(frontFasciaPanel);
  const rearFasciaPanel = new THREE.Mesh(new THREE.BoxGeometry(WIDTH * 0.96, LENGTH * 0.12, 0.035), materials.paint);
  ownedGeometries.push(rearFasciaPanel.geometry);
  rearFasciaPanel.position.set(0, LENGTH * 0.095, rearFaceZ + 0.018);
  rearFasciaPanel.name = 'integrated-rear-bumper-fascia';
  rearFascia.add(rearFasciaPanel);

  const frontBumper = new THREE.Mesh(new THREE.BoxGeometry(WIDTH * 0.88, LENGTH * 0.045, 0.075), materials.paint);
  ownedGeometries.push(frontBumper.geometry);
  frontBumper.position.set(0, LENGTH * 0.042, LENGTH * 0.492);
  frontBumper.name = 'integrated-body-colour-front-bumper';
  frontFascia.add(frontBumper);
  const rearBumper = new THREE.Mesh(new THREE.BoxGeometry(WIDTH * 0.90, LENGTH * 0.052, 0.07), materials.paint);
  ownedGeometries.push(rearBumper.geometry);
  rearBumper.position.set(0, LENGTH * 0.036, -LENGTH * 0.492);
  rearBumper.name = 'integrated-body-colour-rear-bumper';
  rearFascia.add(rearBumper);

  const frontAirDam = new THREE.Mesh(new THREE.BoxGeometry(WIDTH * 0.91, LENGTH * 0.040, 0.055), materials.black);
  ownedGeometries.push(frontAirDam.geometry);
  frontAirDam.position.set(0, LENGTH * 0.018, LENGTH * 0.483);
  frontAirDam.name = 'front-wraparound-air-dam';
  frontFascia.add(frontAirDam);

  const rearValance = new THREE.Mesh(new THREE.BoxGeometry(WIDTH * 0.90, LENGTH * 0.040, 0.05), materials.black);
  ownedGeometries.push(rearValance.geometry);
  rearValance.position.set(0, LENGTH * 0.018, -LENGTH * 0.483);
  rearValance.name = 'rear-black-valance';
  rearFascia.add(rearValance);

  // The exact 17 supplied stations drive the shell, glass boundaries, creases and QA ratios.
  const stationLookup = s => STATIONS.find(station => Math.abs(station.s - s) < 1e-8) || interpolateStation(s);
  const windshield = makeTopPatch(STATIONS, 0.340, 0.440, 0, 1, materials.glass, cabin, ownedGeometries, 'separate-raked-windshield');
  const rearHatch = makeTopPatch(STATIONS, 0.560, 0.700, 0, 1, materials.glass, cabin, ownedGeometries, 'separate-fastback-hatch-glass');

  const tTopPanels = [];
  tTopPanels.push(makeTopPatch(STATIONS, 0.440, 0.560, 0, 0.475, materials.glass, cabin, ownedGeometries, 'left-t-top-glass-panel'));
  tTopPanels.push(makeTopPatch(STATIONS, 0.440, 0.560, 0.525, 1, materials.glass, cabin, ownedGeometries, 'right-t-top-glass-panel'));

  const sideWindows = [];
  const doorWindows = [];
  const quarterWindows = [];
  for (const side of [-1, 1]) {
    const doorWindow = makePatchFromPairs(STATIONS, station => {
      if (station.s < 0.340 - 1e-8 || station.s > 0.560 + 1e-8) return null;
      const points = sectionPoints(station);
      return side < 0 ? [points[2], points[3]] : [points[5], points[6]];
    }, materials.glass, cabin, ownedGeometries, side < 0 ? 'driver-door-glass' : 'passenger-door-glass');
    if (doorWindow) { doorWindows.push(doorWindow); sideWindows.push(doorWindow); }
    const quarterWindow = makePatchFromPairs(STATIONS, station => {
      if (station.s < 0.560 - 1e-8 || station.s > 0.620 + 1e-8) return null;
      const points = sectionPoints(station);
      return side < 0 ? [points[2], points[3]] : [points[5], points[6]];
    }, materials.glass, cabin, ownedGeometries, side < 0 ? 'driver-rear-quarter-glass' : 'passenger-rear-quarter-glass');
    if (quarterWindow) { quarterWindows.push(quarterWindow); sideWindows.push(quarterWindow); }
  }

  const roofRails = [];
  const roofCentreBar = beam(cabin,
    [0, HEIGHT + 0.012, LENGTH * (0.5 - 0.440)],
    [0, HEIGHT + 0.012, LENGTH * (0.5 - 0.560)],
    0.055, 0.045, materials.paint, 't-top-centre-longitudinal-bar', ownedGeometries);
  for (const side of [-1, 1]) {
    const a = stationLookup(0.440);
    const b = stationLookup(0.560);
    const rail = tube(cabin, [
      [side * a.roofHalf, a.topY + 0.009, a.z],
      [side * b.roofHalf, b.topY + 0.009, b.z]
    ], 0.032, materials.paint, 'painted-t-top-outer-rail', ownedGeometries);
    roofRails.push(rail);
  }
  const roofFrontHeader = beam(cabin,
    [-stationLookup(0.440).roofHalf, stationLookup(0.440).topY + 0.008, stationLookup(0.440).z],
    [stationLookup(0.440).roofHalf, stationLookup(0.440).topY + 0.008, stationLookup(0.440).z],
    0.045, 0.05, materials.paint, 't-top-front-header', ownedGeometries);
  const roofRearHeader = beam(cabin,
    [-stationLookup(0.560).roofHalf, stationLookup(0.560).topY + 0.008, stationLookup(0.560).z],
    [stationLookup(0.560).roofHalf, stationLookup(0.560).topY + 0.008, stationLookup(0.560).z],
    0.045, 0.05, materials.paint, 't-top-rear-header', ownedGeometries);

  // Windshield surround and A-pillars close the leading edge of the greenhouse.
  const windshieldFrame = [];
  const windBase = stationLookup(0.340);
  const roofFront = stationLookup(0.440);
  windshieldFrame.push(beam(cabin,
    [-windBase.w * 0.985, windBase.shoulderY, windBase.z],
    [-roofFront.roofHalf, roofFront.topY, roofFront.z],
    0.050, 0.058, materials.paint, 'driver-a-pillar', ownedGeometries));
  windshieldFrame.push(beam(cabin,
    [windBase.w * 0.985, windBase.shoulderY, windBase.z],
    [roofFront.roofHalf, roofFront.topY, roofFront.z],
    0.050, 0.058, materials.paint, 'passenger-a-pillar', ownedGeometries));
  const cowlHeader = beam(cabin,
    [-windBase.w * 0.985, windBase.shoulderY, windBase.z],
    [windBase.w * 0.985, windBase.shoulderY, windBase.z],
    0.036, 0.04, materials.black, 'windshield-lower-cowl-reveal', ownedGeometries);
  windshieldFrame.push(cowlHeader);

  // Door/quarter glass framing; the painted sail panels stay opaque behind the rear quarter panes.
  const sideFrames = [];
  for (const side of [-1, 1]) {
    const doorFront = stationLookup(0.340);
    const roofB = stationLookup(0.560);
    const quarterEnd = stationLookup(0.620);
    sideFrames.push(beam(cabin,
      [side * doorFront.w * 0.985, doorFront.shoulderY, doorFront.z],
      [side * roofFront.roofHalf, roofFront.topY, roofFront.z],
      0.044, 0.052, materials.paint, 'side-window-front-frame', ownedGeometries));
    sideFrames.push(beam(cabin,
      [side * roofFront.roofHalf, roofFront.topY, roofFront.z],
      [side * roofB.roofHalf, roofB.topY, roofB.z],
      0.040, 0.045, materials.paint, 'side-window-roof-edge', ownedGeometries));
    sideFrames.push(beam(cabin,
      [side * roofB.roofHalf, roofB.topY, roofB.z],
      [side * quarterEnd.w * 0.985, quarterEnd.shoulderY, quarterEnd.z],
      0.050, 0.058, materials.paint, 'rear-quarter-c-pillar', ownedGeometries));
    sideFrames.push(beam(cabin,
      [side * doorFront.w * 0.985, doorFront.shoulderY, doorFront.z],
      [side * roofB.w * 0.985, roofB.shoulderY, roofB.z],
      0.025, 0.03, materials.black, 'side-glass-beltline-seal', ownedGeometries));
  }

  // A distinct B-pillar divider separates the door glass from the rear-quarter pane.
  const bPillars = [];
  for (const side of [-1, 1]) {
    const b = stationLookup(0.560);
    bPillars.push(beam(cabin,
      [side * b.w * 0.985, b.shoulderY, b.z],
      [side * b.roofHalf, b.topY, b.z],
      0.048, 0.052, materials.paint, 'painted-side-window-b-pillar-divider', ownedGeometries));
  }

  const rearHatchFrames = [];
  const rearHatchTop = stationLookup(0.560);
  const rearHatchBottom = stationLookup(0.700);
  for (const side of [-1, 1]) {
    rearHatchFrames.push(beam(cabin,
      [side * rearHatchTop.roofHalf, rearHatchTop.topY + 0.006, rearHatchTop.z],
      [side * rearHatchBottom.roofHalf, rearHatchBottom.topY + 0.006, rearHatchBottom.z],
      0.038, 0.045, materials.black, 'rear-hatch-side-reveal-rail', ownedGeometries));
  }
  const rearHatchHeader = beam(cabin,
    [-rearHatchTop.roofHalf, rearHatchTop.topY + 0.008, rearHatchTop.z],
    [rearHatchTop.roofHalf, rearHatchTop.topY + 0.008, rearHatchTop.z],
    0.038, 0.045, materials.black, 'rear-hatch-upper-header', ownedGeometries);
  const rearHatchSill = beam(cabin,
    [-rearHatchBottom.roofHalf, rearHatchBottom.topY + 0.008, rearHatchBottom.z],
    [rearHatchBottom.roofHalf, rearHatchBottom.topY + 0.008, rearHatchBottom.z],
    0.038, 0.045, materials.black, 'rear-hatch-lower-sill', ownedGeometries);

  const rearQuarterPanels = [];
  for (const side of [-1, 1]) {
    const sail = makePatchFromPairs(STATIONS, station => {
      if (station.s < 0.620 - 1e-8 || station.s > 0.700 + 1e-8) return null;
      const points = sectionPoints(station);
      return side < 0 ? [points[2], points[3]] : [points[5], points[6]];
    }, materials.paint, body, ownedGeometries, side < 0 ? 'driver-painted-rear-sail-panel' : 'passenger-painted-rear-sail-panel');
    if (sail) rearQuarterPanels.push(sail);
  }

  // The interior bulkhead, rear seat and parcel shelf close the visual void behind the hatch.
  const rearCabinInterior = new THREE.Group();
  rearCabinInterior.name = 'rear-cabin-interior-structure';
  cabin.add(rearCabinInterior);
  const rearSeatBack = new THREE.Mesh(new THREE.BoxGeometry(1.22, 0.33, 0.13), materials.black);
  ownedGeometries.push(rearSeatBack.geometry);
  rearSeatBack.position.set(0, 0.91, -1.10);
  rearSeatBack.name = 'rear-seat-back';
  rearCabinInterior.add(rearSeatBack);
  const rearParcelShelf = new THREE.Mesh(new THREE.BoxGeometry(1.43, 0.045, 0.31), materials.dark);
  ownedGeometries.push(rearParcelShelf.geometry);
  rearParcelShelf.position.set(0, 0.72, -1.55);
  rearParcelShelf.name = 'rear-parcel-shelf';
  rearCabinInterior.add(rearParcelShelf);
  for (const side of [-1, 1]) {
    const headrest = new THREE.Mesh(new THREE.BoxGeometry(0.24, 0.16, 0.13), materials.black);
    ownedGeometries.push(headrest.geometry);
    headrest.position.set(side * 0.34, 1.12, -1.10);
    headrest.name = 'rear-seat-headrest';
    rearCabinInterior.add(headrest);
  }
  const cabinFloor = new THREE.Mesh(new THREE.BoxGeometry(1.48, 0.045, 1.75), materials.black);
  ownedGeometries.push(cabinFloor.geometry);
  cabinFloor.position.set(0, 0.45, -0.20);
  cabinFloor.name = 'cabin-floor';
  rearCabinInterior.add(cabinFloor);

  // Sport mirrors are mirrored copies of one coherent housing/base design.
  const mirrors = [];
  for (const side of [-1, 1]) {
    const mount = beam(body,
      [side * 0.79, 0.78, 0.82], [side * 0.91, 0.84, 0.82],
      0.045, 0.05, materials.black, 'sport-mirror-mount', ownedGeometries);
    const housingGeometry = new THREE.DodecahedronGeometry(0.10, 0);
    ownedGeometries.push(housingGeometry);
    const housing = new THREE.Mesh(housingGeometry, materials.paint);
    housing.scale.set(1.25, 0.72, 1.35);
    housing.position.set(side * 0.955, 0.865, 0.83);
    housing.name = 'body-colour-sport-mirror-housing';
    body.add(housing);
    const mirrorGlass = new THREE.Mesh(new THREE.BoxGeometry(0.016, 0.085, 0.135), materials.black);
    ownedGeometries.push(mirrorGlass.geometry);
    mirrorGlass.position.set(side * 1.02, 0.865, 0.83);
    mirrorGlass.name = 'sport-mirror-glass';
    body.add(mirrorGlass);
    mirrors.push({ mount, housing, glass: mirrorGlass });
  }

  // Hood louvres are distinct inset mesh pieces, not a texture overlay.
  const hoodLouvers = [];
  for (const side of [-1, 1]) {
    const insert = new THREE.Mesh(new THREE.BoxGeometry(0.27, 0.018, 0.57), materials.black);
    ownedGeometries.push(insert.geometry);
    insert.position.set(side * 0.42, LENGTH * 0.151 + 0.007, LENGTH * 0.268);
    insert.name = 'black-hood-louvre-insert';
    body.add(insert);
    const slats = [];
    for (let i = 0; i < 4; i++) {
      const slat = new THREE.Mesh(new THREE.BoxGeometry(0.205, 0.012, 0.025), materials.silver);
      ownedGeometries.push(slat.geometry);
      slat.position.set(side * 0.42, LENGTH * 0.151 + 0.017, LENGTH * (0.23 + i * 0.026));
      slat.name = 'hood-louvre-slat';
      body.add(slat);
      slats.push(slat);
    }
    hoodLouvers.push({ insert, slats });
  }

  // Flush quad rectangular lamps: dark bezels are shallow, lenses sit proud of them.
  const headlights = [];
  const headlightHousings = [];
  const headlightCenters = [-0.166 * LENGTH, -0.106 * LENGTH, 0.106 * LENGTH, 0.166 * LENGTH];
  for (const x of headlightCenters) {
    const housing = new THREE.Mesh(new THREE.BoxGeometry(LENGTH * 0.052, LENGTH * 0.035, 0.014), materials.black);
    ownedGeometries.push(housing.geometry);
    housing.position.set(x, LENGTH * 0.099, frontFaceZ + 0.006);
    housing.name = 'shallow-headlamp-gasket';
    frontFascia.add(housing);
    headlightHousings.push(housing);
    const lens = new THREE.Mesh(new THREE.BoxGeometry(LENGTH * 0.044, LENGTH * 0.027, 0.012), materials.head);
    ownedGeometries.push(lens.geometry);
    lens.position.set(x, LENGTH * 0.099, frontFaceZ + 0.017);
    lens.name = 'flush-mounted-rectangular-headlamp-lens';
    frontFascia.add(lens);
    headlights.push(lens);
  }

  const grille = new THREE.Mesh(new THREE.BoxGeometry(LENGTH * 0.074, LENGTH * 0.019, 0.016), materials.black);
  ownedGeometries.push(grille.geometry);
  grille.position.set(0, LENGTH * 0.079, frontFaceZ + 0.017);
  grille.name = 'narrow-central-grille-opening';
  frontFascia.add(grille);
  const grilleSlats = [];
  for (let i = 0; i < 3; i++) {
    const slat = new THREE.Mesh(new THREE.BoxGeometry(LENGTH * 0.067, 0.009, 0.009), materials.dark);
    ownedGeometries.push(slat.geometry);
    slat.position.set(0, LENGTH * (0.073 + i * 0.007), frontFaceZ + 0.026);
    slat.name = 'front-grille-horizontal-slat';
    frontFascia.add(slat);
    grilleSlats.push(slat);
  }

  const fogLights = [];
  for (const x of [-0.128 * LENGTH, 0.128 * LENGTH]) {
    const fog = new THREE.Mesh(new THREE.BoxGeometry(0.20, 0.075, 0.012), materials.head);
    ownedGeometries.push(fog.geometry);
    fog.position.set(x, LENGTH * 0.058, frontFaceZ + 0.018);
    fog.name = 'low-mounted-halogen-fog-lamp';
    frontFascia.add(fog);
    fogLights.push(fog);
  }

  const hoodCentreCrease = tube(body, [
    [0, LENGTH * 0.151, LENGTH * 0.36],
    [0, LENGTH * 0.151, LENGTH * 0.31],
    [0, LENGTH * 0.148, LENGTH * 0.27]
  ], 0.007, materials.paint, 'raised-hood-centre-crease', ownedGeometries);

  const frontMarkers = [];
  const rearMarkers = [];
  for (const side of [-1, 1]) {
    const frontMarker = new THREE.Mesh(new THREE.BoxGeometry(0.026, 0.085, 0.14), materials.amber);
    ownedGeometries.push(frontMarker.geometry);
    frontMarker.position.set(side * WIDTH * 0.485, LENGTH * 0.085, LENGTH * 0.397);
    frontMarker.name = 'front-amber-side-marker';
    body.add(frontMarker);
    frontMarkers.push(frontMarker);
    const rearMarker = new THREE.Mesh(new THREE.BoxGeometry(0.026, 0.085, 0.14), materials.amber);
    ownedGeometries.push(rearMarker.geometry);
    rearMarker.position.set(side * WIDTH * 0.478, LENGTH * 0.085, -LENGTH * 0.40);
    rearMarker.name = 'rear-amber-side-marker';
    body.add(rearMarker);
    rearMarkers.push(rearMarker);
  }

  // Continuous recessed black backing completes the full-width tail-lamp band.
  const tailBandBacking = new THREE.Mesh(
    new THREE.BoxGeometry(WIDTH * 0.94, LENGTH * 0.070, 0.014), materials.black
  );
  ownedGeometries.push(tailBandBacking.geometry);
  tailBandBacking.position.set(0, LENGTH * 0.112, rearFaceZ + 0.012);
  tailBandBacking.name = 'full-width-recessed-tail-lamp-band-backing';
  rearFascia.add(tailBandBacking);

  // Recessed, black-backed, separate left/right tricolour tail assemblies.
  const taillights = [];
  const taillightHousings = [];
  const tailFace = rearFaceZ - 0.006;
  for (const side of [-1, 1]) {
    const housing = new THREE.Mesh(new THREE.BoxGeometry(LENGTH * 0.185, LENGTH * 0.049, 0.018), materials.black);
    ownedGeometries.push(housing.geometry);
    housing.position.set(side * LENGTH * 0.094, LENGTH * 0.112, tailFace);
    housing.name = 'separate-black-backed-tricolour-tail-housing';
    rearFascia.add(housing);
    taillightHousings.push(housing);
    const segmentXs = [side * LENGTH * 0.142, side * LENGTH * 0.094, side * LENGTH * 0.046];
    const segmentMats = [materials.tail, materials.amber, materials.tail];
    for (let segment = 0; segment < 3; segment++) {
      const lens = new THREE.Mesh(new THREE.BoxGeometry(LENGTH * 0.044, LENGTH * 0.036, 0.010), segmentMats[segment]);
      ownedGeometries.push(lens.geometry);
      lens.position.set(segmentXs[segment], LENGTH * 0.112, tailFace - 0.015);
      lens.name = segment === 1 ? 'amber-centre-tail-lens' : 'red-tail-lens';
      rearFascia.add(lens);
      taillights.push(lens);
    }
  }

  // Single short stainless exhaust outlet, recessed within the rear bumper envelope.
  const exhaustGeometry = new THREE.CylinderGeometry(0.034, 0.034, 0.040, 8, 1, false);
  exhaustGeometry.rotateX(Math.PI / 2);
  ownedGeometries.push(exhaustGeometry);
  const exhaustTip = new THREE.Mesh(exhaustGeometry, materials.silver);
  exhaustTip.position.set(WIDTH * 0.30, LENGTH * 0.048, -LENGTH * 0.496);
  exhaustTip.name = 'stainless-rear-exhaust-tip';
  rearFascia.add(exhaustTip);

  const tailBandOutline = [];
  tailBandOutline.push(tube(rearFascia, [
    [-WIDTH * 0.44, LENGTH * 0.143, rearFaceZ - 0.018],
    [0, LENGTH * 0.143, rearFaceZ - 0.018],
    [WIDTH * 0.44, LENGTH * 0.143, rearFaceZ - 0.018]
  ], 0.008, materials.dark, 'recessed-taillight-band-upper-edge', ownedGeometries));
  tailBandOutline.push(tube(rearFascia, [
    [-WIDTH * 0.44, LENGTH * 0.081, rearFaceZ - 0.018],
    [0, LENGTH * 0.081, rearFaceZ - 0.018],
    [WIDTH * 0.44, LENGTH * 0.081, rearFaceZ - 0.018]
  ], 0.008, materials.dark, 'recessed-taillight-band-lower-edge', ownedGeometries));

  // The 1987 spoiler carries the high-mounted centre stop lamp.
  const spoilerBlade = new THREE.Mesh(new THREE.BoxGeometry(WIDTH * 0.88, 0.065, 0.16), materials.paint);
  ownedGeometries.push(spoilerBlade.geometry);
  spoilerBlade.position.set(0, LENGTH * 0.160, -LENGTH * 0.461);
  spoilerBlade.name = 'body-colour-rear-spoiler-blade';
  body.add(spoilerBlade);
  const spoilerSupports = [];
  for (const side of [-1, 1]) {
    spoilerSupports.push(beam(body,
      [side * WIDTH * 0.29, LENGTH * 0.142, -LENGTH * 0.438],
      [side * WIDTH * 0.29, LENGTH * 0.165, -LENGTH * 0.468],
      0.055, 0.08, materials.black, 'rear-spoiler-support', ownedGeometries));
  }
  const spoilerStop = new THREE.Mesh(new THREE.BoxGeometry(LENGTH * 0.085, 0.028, 0.012), materials.tail);
  ownedGeometries.push(spoilerStop.geometry);
  spoilerStop.position.set(0, LENGTH * 0.163, -LENGTH * 0.482);
  spoilerStop.name = 'integrated-spoiler-third-stop-lamp';
  spoilerStop.visible = false;
  body.add(spoilerStop);

  // Side skirts are the factory ground-effects extensions, separate from the shell.
  const groundEffects = [];
  const rockerFeatures = [];
  for (const side of [-1, 1]) {
    const skirt = new THREE.Mesh(new THREE.BoxGeometry(0.105, 0.105, LENGTH * 0.72), materials.black);
    ownedGeometries.push(skirt.geometry);
    skirt.position.set(side * WIDTH * 0.462, LENGTH * 0.055, 0);
    skirt.name = 'black-ground-effects-side-skirt';
    body.add(skirt);
    groundEffects.push(skirt);
    rockerFeatures.push(tube(body, [
      [side * WIDTH * 0.476, LENGTH * 0.074, LENGTH * 0.31],
      [side * WIDTH * 0.476, LENGTH * 0.074, 0],
      [side * WIDTH * 0.476, LENGTH * 0.074, -LENGTH * 0.31]
    ], 0.009, materials.silver, 'rocker-panel-accent-crease', ownedGeometries));
  }

  // Hard feature edges are physical mesh geometry, not painted texture detail.
  const noseCrease = tube(body, [
    [-WIDTH * 0.40, LENGTH * 0.073, LENGTH * 0.493],
    [0, LENGTH * 0.076, LENGTH * 0.495],
    [WIDTH * 0.40, LENGTH * 0.073, LENGTH * 0.493]
  ], 0.009, materials.paint, 'nose-crease', ownedGeometries);

  const hoodLeadingEdge = tube(body, [
    [-WIDTH * 0.46, LENGTH * 0.121, LENGTH * (0.5 - 0.060)],
    [0, LENGTH * 0.122, LENGTH * (0.5 - 0.060)],
    [WIDTH * 0.46, LENGTH * 0.121, LENGTH * (0.5 - 0.060)]
  ], 0.008, materials.dark, 'leading-hood-edge', ownedGeometries);

  const fenderCrests = [];
  for (const side of [-1, 1]) {
    const points = [0.060, 0.120, 0.207, 0.280, 0.340, 0.390, 0.440, 0.500, 0.560, 0.620, 0.700, 0.771, 0.870]
      .map(s => sideRailPoint(interpolateStation(s), side, 2, 0.010));
    fenderCrests.push(addFeatureLine(body, points, 0.009, materials.paint,
      'front-to-rear-fender-crest', ownedGeometries));
  }

  const hoodShutLines = [];
  for (const side of [-1, 1]) {
    hoodShutLines.push(addFeatureLine(body, [
      [side * LENGTH * 0.122, LENGTH * 0.150, LENGTH * 0.34],
      [side * LENGTH * 0.142, LENGTH * 0.143, LENGTH * 0.28],
      [side * LENGTH * 0.160, LENGTH * 0.135, LENGTH * 0.20],
      [side * LENGTH * 0.168, LENGTH * 0.120, LENGTH * 0.08]
    ], 0.0045, materials.dark, 'hood-panel-shut-line', ownedGeometries));
  }

  const beltlineCreases = [];
  for (const side of [-1, 1]) {
    const points = [0.120, 0.207, 0.280, 0.340, 0.390, 0.440, 0.500, 0.560, 0.620, 0.700, 0.771, 0.870, 0.940]
      .map(s => {
        const station = interpolateStation(s);
        return [side * station.w, station.beltY, station.z];
      });
    beltlineCreases.push(addFeatureLine(body, points, 0.006, materials.paint,
      'continuous-beltline-crease', ownedGeometries));
  }

  const doorShutLines = [];
  const doorHandles = [];
  for (const side of [-1, 1]) {
    const frontDoorS = interpolateStation(0.360);
    const rearDoorS = interpolateStation(0.560);
    doorShutLines.push(tube(body, [
      [side * frontDoorS.w * 0.985, frontDoorS.sillY, frontDoorS.z],
      [side * frontDoorS.w * 0.985, frontDoorS.beltY, frontDoorS.z],
      [side * frontDoorS.w * 0.985, frontDoorS.shoulderY, frontDoorS.z]
    ], 0.0048, materials.dark, 'front-door-shut-line', ownedGeometries));
    doorShutLines.push(tube(body, [
      [side * rearDoorS.w * 0.985, rearDoorS.sillY, rearDoorS.z],
      [side * rearDoorS.w * 0.985, rearDoorS.beltY, rearDoorS.z],
      [side * rearDoorS.w * 0.985, rearDoorS.shoulderY, rearDoorS.z]
    ], 0.0048, materials.dark, 'rear-door-shut-line', ownedGeometries));
    const handle = new THREE.Mesh(new THREE.BoxGeometry(0.095, 0.018, 0.014), materials.black);
    ownedGeometries.push(handle.geometry);
    handle.position.set(side * (WIDTH * 0.46), LENGTH * 0.152, LENGTH * 0.035);
    handle.name = 'recessed-door-handle';
    body.add(handle);
    doorHandles.push(handle);
  }

  const wheelArches = [];
  const wheelPivots = [];
  for (const side of [-1, 1]) {
    for (const [front, axleZ] of [[false, REAR_AXLE_Z], [true, FRONT_AXLE_Z]]) {
      const arch = tube(body, makeWheelArchPoints(side, axleZ), 0.018, materials.paint,
        front ? 'front-wheel-arch-hard-lip' : 'rear-wheel-arch-hard-lip', ownedGeometries);
      wheelArches.push(arch);
      wheelPivots.push(makeWheelAssembly(root, side, front, materials, ownedGeometries));
    }
  }

  const rearBumperStep = tube(rearFascia, [
    [-WIDTH * 0.42, LENGTH * 0.038, -LENGTH * 0.491],
    [0, LENGTH * 0.038, -LENGTH * 0.496],
    [WIDTH * 0.42, LENGTH * 0.038, -LENGTH * 0.491]
  ], 0.009, materials.dark, 'rear-bumper-step-crease', ownedGeometries);

  const tailPanelEdges = tailBandOutline;
  const roofToHatchTransition = rearHatchHeader;

  const shadowGeometry = new THREE.CircleGeometry(1, 32);
  ownedGeometries.push(shadowGeometry);
  const shadow = new THREE.Mesh(shadowGeometry, materials.shadow);
  shadow.name = 'camaro-footprint-shadow';
  shadow.rotation.x = -Math.PI / 2;
  shadow.position.y = CONFIG.ROAD.SURFACE_HALF_THICKNESS - ROOT_GROUND_OFFSET;
  shadow.scale.set(WIDTH * 0.5, LENGTH * 0.5, 1);
  root.add(shadow);

  const jumpTarget = makeTarget(root, materials, ownedGeometries);

  const features = {
    noseCrease,
    hoodLeadingEdge,
    fenderCrests,
    hoodShutLines,
    beltlineCreases,
    doorShutLines,
    doorHandles,
    rockerFeatures,
    wheelArches,
    windshieldFrame,
    roofToHatchTransition,
    rearHatchFrames,
    spoilerLip: spoilerBlade,
    taillightBand: tailPanelEdges,
    rearBumperStep
  };

  const components = {
    shell, frontFascia, frontBumper, frontAirDam,
    rearFascia, rearBumper, grille, headlights, headlightHousings,
    fogLights, mirrors, windshield, sideWindows, tTopPanels, roofRails,
    roofCentreBar, roofFrontHeader, roofRearHeader, rearHatch,
    rearHatchFrames, rearHatchHeader, rearHatchSill, rearQuarterPanels, bPillars,
    rearCabinInterior, spoilerBlade, spoilerSupports, spoilerStop, tailBandBacking,
    groundEffects, taillightHousings, taillights, wheelArches, features, wheels: wheelPivots,
    exhaustTip
  };

  const measured = {
    widthLength: WIDTH / LENGTH,
    heightLength: HEIGHT / LENGTH,
    wheelbaseLength: WHEELBASE / LENGTH,
    wheelDiameterLength: WHEEL_DIAMETER / LENGTH,
    frontTrackLength: FRONT_TRACK / LENGTH,
    rearTrackLength: REAR_TRACK / LENGTH,
    frontTireWidthLength: FRONT_TIRE_WIDTH / LENGTH,
    rearTireWidthLength: REAR_TIRE_WIDTH / LENGTH,
    relativeLength: 1.000
  };

  root.userData = {
    wheels: wheelPivots,
    body,
    shell,
    cabin,
    windshield,
    rearHatch,
    shadow,
    jumpTarget,
    frontFascia,
    rearFascia,
    frontBumper,
    rearBumper,
    mirrors,
    roofRails,
    tTopPanels,
    roofSpine: roofCentreBar,
    roofFrontHeader,
    roofRearHeader,
    rearHatchFrames,
    bPillars,
    rearHatchHeader,
    rearHatchSill,
    rearQuarterPanels,
    rearCabinInterior,
    rearSeatBack,
    rearParcelShelf,
    taillightBandBacking: tailBandBacking,
    taillightHousings,
    rearSpoiler: { blade: spoilerBlade, supports: spoilerSupports, stopLamp: spoilerStop },
    hoodVents: hoodLouvers,
    groundEffects,
    wheelSpokeCount: 5,
    wheelArches,
    sideMarkers: { front: frontMarkers, rear: rearMarkers },
    exhaustTip,
    grille,
    headlightHousings,
    headlights,
    fogLights,
    taillights,
    brakeLights: [spoilerStop],
    driverWindowAnchor: new THREE.Vector3(-0.80, 0.86, 0.16),
    dimensions: {
      length: LENGTH,
      width: WIDTH,
      height: HEIGHT,
      wheelbase: WHEELBASE,
      wheelTrack: (FRONT_TRACK + REAR_TRACK) * 0.5,
      frontTrack: FRONT_TRACK,
      rearTrack: REAR_TRACK,
      wheelRadius: WHEEL_RADIUS,
      wheelDiameter: WHEEL_DIAMETER,
      frontTireWidth: FRONT_TIRE_WIDTH,
      rearTireWidth: REAR_TIRE_WIDTH,
      frontOverhang: LENGTH * 0.207,
      rearOverhang: LENGTH * 0.229,
      wheelCenterY: WHEEL_CENTER_Y
    },
    geometryProfile: STATIONS.map(station => ({ ...station })),
    geometrySections: sections,
    geometryTargets: TARGETS,
    geometryMeasured: measured,
    geometryRevision: GEOMETRY_REVISION,
    geometryCheck: {
      target: TARGETS,
      measured,
      triangleBudget: TRIANGLE_BUDGET,
      materialBudget: MATERIAL_BUDGET,
      stationCount: STATIONS.length,
      skippedLoftFaces: skipped
    },
    externalComponents: createComponentMap(components),
    shadowBaseY: shadow.position.y,
    shadowBaseScale: shadow.scale.clone(),
    shadowBaseOpacity: shadow.material.opacity,
    motion: { phase: 0, lastSpeed: 0 },
    halfWidth: WIDTH * 0.5,
    halfLength: LENGTH * 0.5,
    vehicleHeight: HEIGHT,
    rootGroundOffset: ROOT_GROUND_OFFSET,
    bumpJumpOwnedResources: { geometries: ownedGeometries, materials: ownedMaterials }
  };
  return root;
}

export const CAMARO_GEOMETRY_SPEC = Object.freeze({
  length: LENGTH,
  width: WIDTH,
  height: HEIGHT,
  wheelbase: WHEELBASE,
  wheelRadius: WHEEL_RADIUS,
  wheelDiameter: WHEEL_DIAMETER,
  frontTrack: FRONT_TRACK,
  rearTrack: REAR_TRACK,
  frontTireWidth: FRONT_TIRE_WIDTH,
  rearTireWidth: REAR_TIRE_WIDTH,
  targets: TARGETS,
  stations: RAW_STATIONS.map(row => [...row]),
  revision: GEOMETRY_REVISION,
  triangleBudget: TRIANGLE_BUDGET,
  materialBudget: MATERIAL_BUDGET
});
