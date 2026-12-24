import * as THREE from '../../vendor/three.module.js';
import { CONFIG } from '../config.js';
import { attachVehicleGeometryBounds } from './VehicleBounds.js';

const cube = new THREE.BoxGeometry(1, 1, 1);
const HALF_WIDTH = 0.865;
const TIRE_RADIUS = 0.44;
const TIRE_WIDTH = 0.25;
const BODY_LIFT = TIRE_RADIUS - 0.3445;
const WHEEL_Y = CONFIG.CAR.WHEEL_CENTER_Y - 0.02 + BODY_LIFT;
const FRONT_Z = 1.19;
const REAR_Z = -1.20;
const FRONT_TRACK = 56.7 * 0.0254;
const REAR_TRACK = 56.9 * 0.0254;

function mat(color, roughness = 0.55, metalness = 0, emissive = 0) {
  return new THREE.MeshStandardMaterial({
    color, roughness, metalness, flatShading: true,
    emissive, emissiveIntensity: emissive ? 1.1 : 0
  });
}
function box(parent, name, material, p, s, rotation = null) {
  const mesh = new THREE.Mesh(cube, material);
  mesh.name = name;
  mesh.position.set(...p);
  mesh.scale.set(...s);
  if (rotation) mesh.rotation.set(...rotation);
  parent.add(mesh);
  return mesh;
}
function beam(parent, name, start, end, width, depth, material) {
  const a = new THREE.Vector3(...start), b = new THREE.Vector3(...end);
  const d = b.clone().sub(a);
  const mesh = new THREE.Mesh(cube, material);
  mesh.name = name;
  mesh.position.copy(a).add(b).multiplyScalar(0.5);
  mesh.scale.set(width, d.length(), depth);
  mesh.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), d.normalize());
  parent.add(mesh);
  return mesh;
}
function quad(parent, name, points, material, owned) {
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.Float32BufferAttribute(points.flat(), 3));
  geometry.setIndex([0, 1, 2, 0, 2, 3]);
  geometry.computeVertexNormals();
  owned.push(geometry);
  const mesh = new THREE.Mesh(geometry, material);
  mesh.name = name;
  parent.add(mesh);
  return mesh;
}
function addHole(shape, coords) {
  const path = new THREE.Path();
  path.moveTo(coords[0][0], coords[0][1]);
  for (let i = 1; i < coords.length; i++) path.lineTo(coords[i][0], coords[i][1]);
  path.closePath();
  shape.holes.push(path);
}

// A single side elevation profile is extruded across the body width. The
// wheel wells and side windows are true cut-outs in that solid body volume.
function bodyProfile() {
  const s = new THREE.Shape();
  s.moveTo(-2.10, 0.32);
  s.lineTo(-1.66, 0.32);
  s.bezierCurveTo(-1.62, 0.68, -1.46, 0.85, -1.20, 0.86);
  s.bezierCurveTo(-0.94, 0.85, -0.77, 0.68, -0.74, 0.32);
  s.lineTo(0.73, 0.32);
  s.bezierCurveTo(0.77, 0.68, 0.94, 0.85, 1.19, 0.86);
  s.bezierCurveTo(1.45, 0.85, 1.62, 0.68, 1.66, 0.32);
  s.lineTo(1.96, 0.32);
  s.lineTo(1.96, 0.94);
  s.lineTo(1.80, 1.12);
  s.lineTo(0.90, 1.19);
  // Front windshield slope, high flat roof, rear C-pillar and upright tail.
  s.lineTo(0.38, 1.85);
  s.lineTo(-1.70, 1.85);
  s.lineTo(-1.98, 1.64);
  s.lineTo(-2.10, 1.12);
  s.closePath();
  addHole(s, [[0.82,1.21],[0.04,1.21],[0.04,1.68],[0.37,1.68]]);
  addHole(s, [[0.00,1.21],[-1.56,1.21],[-1.53,1.66],[-0.02,1.68]]);
  return s;
}
function lowerAccentProfile() {
  const s = new THREE.Shape();
  s.moveTo(-2.08,0.34);
  s.lineTo(-1.66,0.34);
  s.bezierCurveTo(-1.62,0.68,-1.46,0.85,-1.20,0.86);
  s.bezierCurveTo(-0.94,0.85,-0.77,0.68,-0.74,0.34);
  s.lineTo(0.73,0.34);
  s.bezierCurveTo(0.77,0.68,0.94,0.85,1.19,0.86);
  s.bezierCurveTo(1.45,0.85,1.62,0.68,1.66,0.34);
  s.lineTo(1.94,0.34);
  s.lineTo(1.94,0.84);
  s.lineTo(-2.08,0.84);
  s.closePath();
  return s;
}
function extrudeBody(shape, owned) {
  const g = new THREE.ExtrudeGeometry(shape, {
    depth: HALF_WIDTH * 2, bevelEnabled: false, curveSegments: 10, steps: 1
  });
  const p = g.getAttribute('position');
  for (let i = 0; i < p.count; i++) {
    const z = p.getX(i), y = p.getY(i), x = p.getZ(i) - HALF_WIDTH;
    p.setXYZ(i, x, y, z);
  }
  g.computeVertexNormals();
  g.computeBoundingSphere();
  owned.push(g);
  return g;
}
// Remove the red body-shell face that closes the windshield opening.
// The side-profile extrusion otherwise creates a solid panel across the
// windshield plane, behind the separate glass mesh.
function removeWindshieldShellFace(geometry) {
  const source = geometry.index ? geometry.toNonIndexed() : geometry;
  const attributes = source.attributes;
  const kept = Object.fromEntries(Object.keys(attributes).map(key => [key, []]));
  const position = attributes.position;
  for (let i = 0; i < position.count; i += 3) {
    const ys = [0,1,2].map(j => position.getY(i+j));
    const zs = [0,1,2].map(j => position.getZ(i+j));
    const centerY = (ys[0]+ys[1]+ys[2])/3;
    const centerZ = (zs[0]+zs[1]+zs[2])/3;
    const expectedY = 1.19 + (0.90 - centerZ) * (0.66 / 0.52);
    const ax = position.getX(i), ay = position.getY(i), az = position.getZ(i);
    const abx = position.getX(i+1)-ax, aby = position.getY(i+1)-ay, abz = position.getZ(i+1)-az;
    const acx = position.getX(i+2)-ax, acy = position.getY(i+2)-ay, acz = position.getZ(i+2)-az;
    const nx = aby*acz-abz*acy, ny = abz*acx-abx*acz, nz = abx*acy-aby*acx;
    const normalLength = Math.hypot(nx,ny,nz) || 1;
    const xs = [0,1,2].map(j => position.getX(i+j));
    const occupiesWindshieldOpening = [0,1,2].every(j =>
      ys[j] > 1.15 && ys[j] < 1.90 && zs[j] > 0.35 && zs[j] < 0.96
    );
    const spansWindshieldWidth = Math.min(...xs) < -0.80 && Math.max(...xs) > 0.80;
    const windshieldFace = occupiesWindshieldOpening && spansWindshieldWidth &&
      Math.abs(nx/normalLength) < 0.05;
    if (windshieldFace) continue;
    for (const [key, attribute] of Object.entries(attributes)) {
      for (let j = 0; j < 3; j++) {
        for (let k = 0; k < attribute.itemSize; k++) {
          kept[key].push(attribute.array[(i+j)*attribute.itemSize+k]);
        }
      }
    }
  }
  const result = new THREE.BufferGeometry();
  for (const [key, values] of Object.entries(kept)) {
    const attribute = attributes[key];
    result.setAttribute(key, new THREE.BufferAttribute(
      new attribute.array.constructor(values), attribute.itemSize, attribute.normalized
    ));
  }
  result.computeBoundingBox();
  result.computeBoundingSphere();
  if (source !== geometry) source.dispose();
  return result;
}

function sideSurface(shape, side, offset, owned) {
  const g = new THREE.ShapeGeometry(shape, 8);
  const p = g.getAttribute('position');
  for (let i = 0; i < p.count; i++) {
    const z = p.getX(i), y = p.getY(i);
    p.setXYZ(i, side * (HALF_WIDTH + offset), y, z);
  }
  g.computeVertexNormals();
  owned.push(g);
  return g;
}
function wheelArchLip(parent, side, centerZ, name, materials, owned) {
  const x = side * (HALF_WIDTH + 0.012);
  const curve = new THREE.CatmullRomCurve3([
    new THREE.Vector3(x,0.35,centerZ+0.46),
    new THREE.Vector3(x,0.69,centerZ+0.34),
    new THREE.Vector3(x,0.85,centerZ),
    new THREE.Vector3(x,0.69,centerZ-0.34),
    new THREE.Vector3(x,0.35,centerZ-0.46)
  ]);
  const g = new THREE.TubeGeometry(curve,14,0.021,3,false);
  owned.push(g);
  const mesh = new THREE.Mesh(g,materials.lower);
  mesh.name = name;
  parent.add(mesh);
}
function makeWheel(root, wheels, owned, m, side, z, front) {
  const track = front ? FRONT_TRACK : REAR_TRACK;
  const x = side * track * 0.5;
  const pivot = new THREE.Group();
  pivot.name = front
    ? (side < 0 ? 'bronco-front-left-wheel-pivot' : 'bronco-front-right-wheel-pivot')
    : (side < 0 ? 'bronco-rear-left-wheel-pivot' : 'bronco-rear-right-wheel-pivot');
  pivot.position.set(x,WHEEL_Y,z);
  root.add(pivot);

  const tireG = new THREE.CylinderGeometry(TIRE_RADIUS,TIRE_RADIUS,TIRE_WIDTH,12);
  tireG.rotateZ(Math.PI/2);
  const rimG = new THREE.TorusGeometry(0.185,0.018,3,10);
  rimG.rotateY(Math.PI/2);
  const dishG = new THREE.CylinderGeometry(0.176,0.176,0.025,12);
  dishG.rotateZ(Math.PI/2);
  const hubG = new THREE.CylinderGeometry(0.06,0.06,0.04,8);
  hubG.rotateZ(Math.PI/2);
  const spokeG = new THREE.BoxGeometry(0.026,0.145,0.042);
  const lugG = new THREE.CircleGeometry(0.014,5);
  const sidewallG = new THREE.TorusGeometry(0.39,0.006,2,10);
  sidewallG.rotateY(Math.PI/2);
  owned.push(tireG,rimG,dishG,hubG,spokeG,lugG,sidewallG);

  const tire = new THREE.Mesh(tireG,m.tire);
  tire.name = front ? 'bronco-front-p205-tire' : 'bronco-rear-p205-tire';
  pivot.add(tire);
  for (const face of [side]) {
    const faceX = face*TIRE_WIDTH*0.43;
    const dish = new THREE.Mesh(dishG,m.wheel);
    dish.name = 'bronco-six-inch-alloy-wheel-dish';
    dish.position.x = faceX;
    tire.add(dish);
    const rim = new THREE.Mesh(rimG,m.wheel);
    rim.name = 'bronco-fifteen-inch-alloy-rim';
    rim.position.x = face*TIRE_WIDTH*0.48;
    tire.add(rim);
    for (let i=0;i<5;i++) {
      const a=i*Math.PI*2/5;
      const spoke=new THREE.Mesh(spokeG,m.wheel);
      spoke.name='bronco-five-spoke-alloy-detail';
      spoke.position.set(faceX,Math.cos(a)*0.105,Math.sin(a)*0.105);
      spoke.rotation.x=a;
      tire.add(spoke);
      const lug=new THREE.Mesh(lugG,m.dark);
      lug.name='bronco-wheel-lug-recess';
      lug.rotation.y=Math.PI/2;
      lug.position.set(faceX+face*0.013,Math.cos(a)*0.064,Math.sin(a)*0.064);
      tire.add(lug);
    }
    const hub=new THREE.Mesh(hubG,m.chrome);
    hub.name='bronco-five-lug-wheel-hub';
    hub.position.x=faceX+face*0.018;
    tire.add(hub);
    const letters=new THREE.Mesh(sidewallG,m.whiteLetter);
    letters.name='bronco-outlined-white-letter-sidewall-ring';
    letters.position.x=face*TIRE_WIDTH*0.49;
    tire.add(letters);
  }
  pivot.userData={tire,front,wheelRadius:TIRE_RADIUS,wheelWidth:TIRE_WIDTH};
  wheels.push(pivot);
}

export function createBroncoII({ body: bodyColor = 0x74323a, secondary: lowerColor = 0xc8b99d } = {}) {
  const root=new THREE.Group();
  root.name='player-1989-ford-bronco-ii-eddie-bauer-4x4';
  const body=new THREE.Group();
  body.name='bronco-sprung-body';
  body.position.y=BODY_LIFT;
  root.add(body);
  const m={
    paint:mat(bodyColor,0.38,0.12), lower:mat(lowerColor,0.48,0.08),
    accent:mat(bodyColor === lowerColor ? 0x9ba1a6 : lowerColor,0.42,0.08), accentDark:mat(bodyColor === lowerColor ? 0x62686d : bodyColor,0.42,0.08),
    dark:mat(0x202329,0.58), black:mat(0x0b0e12,0.88),
    glass:mat(0x1d3039,0.20,0.08), chrome:mat(0xc4cbd0,0.25,0.72),
    wheel:mat(0xbec5c9,0.30,0.68), tire:mat(0x111317,0.90),
    whiteLetter:mat(0xe7e3d8,0.62,0.01), head:mat(0xf1eee2,0.20,0.06,0x41484d),
    red:mat(0xb51e2b,0.23,0.02,0x520710), amber:mat(0xd98b32,0.25,0.02,0x633108),
    reverse:mat(0xd8ddd8,0.22,0.03,0x3f4948)
  };
  const ownedGeometries=[];
  const ownedMaterials=Object.values(m);
  // The extruded profile is transformed into X/Y/Z with a reflection; use
  // double-sided surfaces so both exterior body flanks and all glazing render.
  m.paint.side=THREE.DoubleSide;
  m.lower.side=THREE.DoubleSide;
  m.glass.side=THREE.DoubleSide;
  const shellGeometry=removeWindshieldShellFace(extrudeBody(bodyProfile(),ownedGeometries));
  ownedGeometries.push(shellGeometry);
  const shell=new THREE.Mesh(shellGeometry,m.paint);
  shell.name='bronco-main-body-shell';
  body.add(shell);

  const accentShape=lowerAccentProfile();
  for (const side of [-1,1]) {
    const accent=new THREE.Mesh(sideSurface(accentShape,side,0.006,ownedGeometries),m.lower);
    accent.name='bronco-eddie-bauer-two-tone-side-panel';
    body.add(accent);
    beam(body,'bronco-upper-accent-stripe',[side*0.878,0.89,1.54],[side*0.878,0.89,-1.86],0.018,0.014,m.accent);
    beam(body,'bronco-lower-accent-stripe',[side*0.879,0.94,1.52],[side*0.879,0.94,-1.84],0.012,0.014,m.accentDark);
    beam(body,'bronco-front-door-shut-line',[side*0.879,0.36,0.02],[side*0.879,1.18,0.02],0.014,0.018,m.accentDark);
    box(body,'bronco-door-handle',m.chrome,[side*0.884,1.04,0.49],[0.024,0.055,0.15]);
    beam(body,'bronco-swingaway-mirror-stem',[side*0.86,1.13,0.78],[side*1.00,1.22,0.80],0.038,0.040,m.chrome);
    box(body,'bronco-swingaway-mirror-housing',m.chrome,[side*1.035,1.23,0.81],[0.12,0.14,0.20]);
    box(body,'bronco-swingaway-mirror-glass',m.dark,[side*1.097,1.23,0.81],[0.012,0.10,0.15]);
    wheelArchLip(body,side,FRONT_Z,'bronco-front-wheel-arch-lip',m,ownedGeometries);
    wheelArchLip(body,side,REAR_Z,'bronco-rear-wheel-arch-lip',m,ownedGeometries);
    if(side<0){
      box(body,'bronco-fuel-filler-door-outline',m.accentDark,[side*0.874,0.80,-1.80],[0.018,0.20,0.22]);
      box(body,'bronco-fuel-filler-door',m.paint,[side*0.887,0.80,-1.80],[0.014,0.16,0.18]);
    }
  }

  // Small 1989 aero headlamps, full-width centred grille and chrome bumper.
  box(body,'bronco-front-grille-bright-surround',m.chrome,[0,0.98,1.977],[0.91,0.43,0.045]);
  box(body,'bronco-front-grille-opening',m.black,[0,0.98,2.006],[0.83,0.36,0.025]);
  for(let i=0;i<4;i++) box(body,'bronco-front-grille-horizontal-bar',m.chrome,[0,0.83+i*0.10,2.022],[0.82,0.018,0.012]);
  for(let i=0;i<3;i++) box(body,'bronco-front-grille-vertical-bar',m.chrome,[-0.28+i*0.28,0.98,2.026],[0.018,0.35,0.012]);
  const ovalG=new THREE.SphereGeometry(0.083,12,8);
  ovalG.scale(1,0.62,0.20); ownedGeometries.push(ovalG);
  const oval=new THREE.Mesh(ovalG,m.dark); oval.name='bronco-front-oval-emblem';
  oval.position.set(0,0.98,2.040); body.add(oval);
  for(const side of [-1,1]){
    box(body,'bronco-front-headlamp-bright-frame',m.chrome,[side*0.65,1.055,1.976],[0.31,0.235,0.045]);
    box(body,'bronco-front-headlamp-housing',m.dark,[side*0.65,1.055,2.010],[0.275,0.205,0.025]);
    box(body,'bronco-front-headlamp-lens',m.head,[side*0.65,1.055,2.028],[0.245,0.175,0.018]);
    box(body,'bronco-front-amber-turn-signal',m.amber,[side*0.65,0.855,2.027],[0.24,0.085,0.018]);
  }
  box(body,'bronco-front-bright-wraparound-bumper',m.chrome,[0,0.47,2.015],[1.94,0.18,0.18]);
  box(body,'bronco-front-bumper-rub-strip',m.black,[0,0.49,2.11],[1.62,0.05,0.018]);
  for(const side of [-1,1]) beam(body,'bronco-front-bumper-corner-return',[side*0.86,0.47,2.015],[side*0.96,0.46,1.80],0.12,0.12,m.chrome);

  // Raked windscreen and two framed side-window openings.
  quad(body,'bronco-windshield-glass',[[-0.78,1.18,0.95],[0.78,1.18,0.95],[0.70,1.77,0.45],[-0.70,1.77,0.45]],m.glass,ownedGeometries);
  for(const side of [-1,1]){
    quad(body,'bronco-front-door-glass',[[side*0.872,1.21,0.82],[side*0.872,1.21,0.04],[side*0.872,1.68,0.04],[side*0.872,1.68,0.37]],m.glass,ownedGeometries);
    quad(body,'bronco-rear-privacy-quarter-glass',[[side*0.872,1.21,0],[side*0.872,1.21,-1.56],[side*0.872,1.66,-1.53],[side*0.872,1.68,-0.02]],m.glass,ownedGeometries);
    beam(body,'bronco-a-pillar',[side*0.80,1.18,0.90],[side*0.70,1.85,0.38],0.075,0.080,m.paint);
    beam(body,'bronco-b-pillar',[side*0.872,1.20,0.04],[side*0.79,1.83,0.04],0.085,0.09,m.paint);
    beam(body,'bronco-c-pillar',[side*0.872,1.20,-1.56],[side*0.76,1.83,-1.70],0.17,0.14,m.paint);
    beam(body,'bronco-roof-side-rail',[side*0.70,1.84,0.38],[side*0.76,1.84,-1.70],0.07,0.08,m.paint);
    beam(body,'bronco-side-window-beltline',[side*0.872,1.20,0.82],[side*0.872,1.20,-1.56],0.035,0.04,m.dark);
  }
  beam(body,'bronco-windshield-header',[-0.70,1.80,0.39],[0.70,1.80,0.39],0.055,0.075,m.paint);
  beam(body,'bronco-windshield-cowl',[-0.78,1.18,0.95],[0.78,1.18,0.95],0.04,0.05,m.dark);
  beam(body,'bronco-rear-roof-header',[-0.76,1.84,-1.70],[0.76,1.84,-1.70],0.07,0.08,m.paint);

  box(body,'bronco-interior-cabin-backdrop',m.dark,[0,1.43,-0.64],[1.46,0.50,2.40]);
  box(body,'bronco-interior-floor',m.black,[0,1.12,-0.36],[1.45,0.08,2.80]);
  for(const side of [-1,1]) beam(body,'bronco-front-windshield-wiper',[side*0.58,1.195,0.96],[side*0.16,1.195,1.02],0.015,0.015,m.dark);

  // Separate, framed rear liftgate glass with defroster and powered wiper.
  quad(body,'bronco-rear-window-glass',[[-0.70,1.13,-2.12],[0.70,1.13,-2.12],[0.70,1.62,-2.00],[-0.70,1.62,-2.00]],m.glass,ownedGeometries);
  beam(body,'bronco-rear-window-upper-frame',[-0.73,1.64,-1.99],[0.73,1.64,-1.99],0.055,0.065,m.paint);
  beam(body,'bronco-rear-window-lower-sill',[-0.73,1.12,-2.13],[0.73,1.12,-2.13],0.06,0.07,m.lower);
  for(const side of [-1,1]) beam(body,'bronco-rear-window-side-frame',[side*0.72,1.12,-2.13],[side*0.72,1.64,-1.99],0.06,0.07,m.paint);
  for(let i=0;i<6;i++){
    const y=1.19+i*0.065, z=-2.12+(y-1.13)*0.245;
    beam(body,'bronco-rear-window-defroster-line',[-0.61,y,z],[0.61,y,z],0.008,0.008,m.accent);
  }
  beam(body,'bronco-rear-window-wiper-arm',[-0.08,1.22,-2.11],[0.34,1.42,-2.06],0.022,0.022,m.dark);
  box(body,'bronco-rear-window-wiper-blade',m.black,[0.39,1.44,-2.055],[0.27,0.022,0.03],[0,0,-0.12]);

  // Lower tailgate, vertical rear lamps and step bumper.
  box(body,'bronco-rear-liftgate-lower-panel',m.lower,[0,0.75,-2.085],[1.63,0.72,0.055]);
  box(body,'bronco-rear-liftgate-seam',m.accentDark,[0,1.12,-2.12],[1.55,0.018,0.015]);
  box(body,'bronco-rear-liftgate-handle',m.chrome,[0.53,1.05,-2.13],[0.15,0.045,0.025]);
  const rearLampComponents=[];
  for(const side of [-1,1]){
    const x=side*0.77;
    box(body,'bronco-rear-taillight-housing',m.black,[x,0.84,-2.12],[0.16,0.66,0.05]);
    const redUpper=box(body,'bronco-rear-taillight-red-upper',m.red,[x,1.01,-2.155],[0.125,0.28,0.018]);
    const redLower=box(body,'bronco-rear-taillight-red-lower',m.red,[x,0.79,-2.155],[0.125,0.12,0.018]);
    const amber=box(body,'bronco-rear-taillight-amber-section',m.amber,[x,0.64,-2.155],[0.125,0.12,0.018]);
    const reverse=box(body,'bronco-rear-taillight-reverse-section',m.reverse,[x,0.51,-2.155],[0.125,0.08,0.018]);
    rearLampComponents.push({redUpper,redLower,amber,reverse});
  }
  box(body,'bronco-rear-bright-step-bumper',m.chrome,[0,0.40,-2.17],[1.92,0.18,0.19]);
  box(body,'bronco-rear-bumper-rub-strip',m.black,[0,0.43,-2.27],[1.58,0.05,0.018]);
  box(body,'bronco-rear-bumper-step-pad',m.dark,[0,0.51,-2.275],[0.74,0.03,0.02]);

  // Full-size upright spare tyre on its corner-hinged swingaway carrier.
  const spareG=new THREE.CylinderGeometry(TIRE_RADIUS,TIRE_RADIUS,TIRE_WIDTH,12); spareG.rotateX(Math.PI/2);
  const coverG=new THREE.CylinderGeometry(0.385,0.385,0.035,12); coverG.rotateX(Math.PI/2);
  const ringG=new THREE.TorusGeometry(0.36,0.014,3,10);
  const hubG=new THREE.SphereGeometry(0.075,10,8); hubG.scale(1,0.8,0.25);
  ownedGeometries.push(spareG,coverG,ringG,hubG);
  const spare=new THREE.Mesh(spareG,m.tire); spare.name='bronco-swingaway-spare-tire'; spare.position.set(0,0.77,-2.23); body.add(spare);
  const cover=new THREE.Mesh(coverG,m.black); cover.name='bronco-swingaway-spare-cargo-cover'; cover.position.set(0,0.77,-2.36); body.add(cover);
  const ring=new THREE.Mesh(ringG,m.accent); ring.name='bronco-spare-cover-outer-ring'; ring.position.set(0,0.77,-2.386); body.add(ring);
  const spareHub=new THREE.Mesh(hubG,m.lower); spareHub.name='bronco-spare-cover-centre-medallion'; spareHub.position.set(0,0.77,-2.39); body.add(spareHub);
  beam(body,'bronco-spare-carrier-upper-arm',[0.34,1.11,-2.39],[0.91,1.11,-2.39],0.05,0.055,m.chrome);
  beam(body,'bronco-spare-carrier-lower-arm',[0.34,0.40,-2.39],[0.91,0.40,-2.39],0.05,0.055,m.chrome);
  beam(body,'bronco-spare-carrier-hinge-post',[0.91,0.40,-2.39],[0.91,1.11,-2.39],0.065,0.065,m.chrome);
  beam(body,'bronco-spare-carrier-upper-brace',[0.34,1.11,-2.39],[0.02,0.96,-2.39],0.04,0.045,m.chrome);
  beam(body,'bronco-spare-carrier-lower-brace',[0.34,0.40,-2.39],[0.02,0.55,-2.39],0.04,0.045,m.chrome);
  box(body,'bronco-spare-carrier-hinge-cover',m.dark,[0.92,0.76,-2.34],[0.08,0.22,0.09]);

  // 4WD underbody sits clearly above the road: 9.3-inch transfer-case
  // clearance and lower front/rear differential housings.
  box(body,'bronco-underbody-centre-pan',m.black,[0,0.38,-0.10],[1.36,0.15,2.50]);
  for(const side of [-1,1]) box(body,'bronco-ladder-frame-rail',m.dark,[side*0.58,0.36,-0.10],[0.10,0.12,2.75]);
  const transfer=box(body,'bronco-transfer-case-low-point',m.dark,[0,0.36,-0.25],[0.35,0.12,0.44]);
  const transferCaseClearance=(transfer.position.y-transfer.scale.y/2+body.position.y)-(WHEEL_Y-TIRE_RADIUS);
  for(const z of [FRONT_Z,REAR_Z]){
    box(body,z>0?'bronco-front-axle-tube':'bronco-rear-axle-tube',m.dark,[0,0.34,z],[FRONT_TRACK,0.075,0.075]);
    const g=new THREE.SphereGeometry(0.105,12,8);
    const diff=new THREE.Mesh(g,m.dark);
    diff.name=z>0?'bronco-front-differential-housing':'bronco-rear-differential-housing';
    diff.scale.set(1,0.88,1.10);
    diff.position.set(0,0.34,z);
    body.add(diff); ownedGeometries.push(g);
  }

  const wheels=[];
  for(const side of [-1,1]){
    makeWheel(root,wheels,ownedGeometries,m,side,FRONT_Z,true);
    makeWheel(root,wheels,ownedGeometries,m,side,REAR_Z,false);
  }

  const shadowMat=new THREE.MeshBasicMaterial({color:0x10121d,transparent:true,opacity:0.29,depthWrite:false});
  ownedMaterials.push(shadowMat);
  const shadowG=new THREE.CircleGeometry(1.72,24); ownedGeometries.push(shadowG);
  const shadow=new THREE.Mesh(shadowG,shadowMat);
  shadow.name='bronco-ground-shadow'; shadow.rotation.x=-Math.PI/2;
  shadow.position.y=CONFIG.ROAD.SURFACE_HALF_THICKNESS-CONFIG.CAR.ROOT_GROUND_OFFSET;
  shadow.scale.set(1.12,1.58,1); root.add(shadow);

  const jumpTarget=new THREE.Group(); jumpTarget.name='bronco-bump-jump-ground-reticle';
  const targetMats=[
    new THREE.MeshBasicMaterial({color:0x42f5ff,transparent:true,opacity:0.96,depthWrite:false}),
    new THREE.MeshBasicMaterial({color:0xff4bd8,transparent:true,opacity:0.92,depthWrite:false}),
    new THREE.MeshBasicMaterial({color:0xffe66d,transparent:true,opacity:0.98,depthWrite:false})
  ];
  ownedMaterials.push(...targetMats);
  for(const [radius,tube,material] of [[1.58,0.05,targetMats[0]],[1.08,0.032,targetMats[1]],[0.39,0.042,targetMats[2]]]){
    const g=new THREE.TorusGeometry(radius,tube,3,24); ownedGeometries.push(g);
    const ringMesh=new THREE.Mesh(g,material); ringMesh.rotation.x=-Math.PI/2; jumpTarget.add(ringMesh);
  }
  jumpTarget.position.y=shadow.position.y+0.06; jumpTarget.visible=false; root.add(jumpTarget);

  const externalComponents={};
  root.traverse(object=>{
    if(!object.name.startsWith('bronco-')) return;
    const key=object.name.replace(/^bronco-/,'').replace(/-\d+$/,'');
    (externalComponents[key] ||= []).push(object);
  });
  root.userData={
    wheels,body,cabin:body,shell,shadow,jumpTarget,
    shadowBaseY:shadow.position.y,shadowBaseScale:shadow.scale.clone(),
    shadowBaseOpacity:shadow.material.opacity,motion:{phase:0,lastSpeed:0},
    driverWindowAnchor:new THREE.Vector3(-0.88,1.43+BODY_LIFT,0.47),
    externalComponents,vehicleName:'1989 Ford Bronco II Eddie Bauer 4x4',
    rootGroundOffset:CONFIG.CAR.ROOT_GROUND_OFFSET,brakeLights:[],rearLampComponents,
    dimensions:{
      wheelbase:94*0.0254,overallLength:161.9*0.0254,bodyWidth:68*0.0254,
      overallHeight:70.4*0.0254,frontTrack:FRONT_TRACK,rearTrack:REAR_TRACK,
      tireDiameter:TIRE_RADIUS*2,truckTireLift:BODY_LIFT,transferCaseClearance,
      windshieldRakeDegrees:Math.atan2(0.90-0.39,1.77-1.18)*180/Math.PI,
      rearGlassRakeDegrees:Math.atan2(2.085-1.86,1.62-1.13)*180/Math.PI
    },
    bumpJumpOwnedResources:{geometries:ownedGeometries,materials:ownedMaterials}
  };
  attachVehicleGeometryBounds(root);
  return root;
}
