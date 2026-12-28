import * as THREE from '../../vendor/three.module.js';

const LANDMARK_LAYOUTS = Object.freeze({
  'coastal-headland': { side: -1, lateral: 105, height: 34, zOffset: 80, scale: [170, 54, 95], kind: 'headland' },
  'inland-ridge': { side: 1, lateral: 330, height: 52, zOffset: 180, scale: [270, 82, 105], kind: 'ridge' },
  'desert-mesa-field': { side: 1, lateral: 455, height: 46, zOffset: 260, scale: [245, 72, 145], kind: 'mesa' }
});

export class GeographicLandmarkSystem {
  constructor(scene, getRoadPoint) {
    if (!scene || typeof getRoadPoint !== 'function') {
      throw new TypeError('GeographicLandmarkSystem requires a scene and road-position resolver.');
    }
    this.scene = scene;
    this.getRoadPoint = getRoadPoint;
    this.root = new THREE.Group();
    this.root.name = 'geographic-world-landmarks';
    this.root.visible = false;
    this.scene.add(this.root);
    this.materials = {
      headland: new THREE.MeshStandardMaterial({ color: 0x887c6c, roughness: 1, flatShading: true }),
      ridge: new THREE.MeshStandardMaterial({ color: 0x77796c, roughness: 1, flatShading: true }),
      mesa: new THREE.MeshStandardMaterial({ color: 0xb77d50, roughness: 1, flatShading: true }),
      cap: new THREE.MeshStandardMaterial({ color: 0xd1a071, roughness: 1, flatShading: true })
    };
    this.geometries = {
      headland: new THREE.CylinderGeometry(0.68, 1, 1, 7, 2, false),
      ridge: new THREE.ConeGeometry(0.72, 1, 7, 2),
      mesa: new THREE.CylinderGeometry(0.72, 1, 1, 7, 2, false),
      cap: new THREE.CylinderGeometry(0.78, 0.78, 0.07, 7, 1, false)
    };
    this.landmarks = new Map();
    for (const id of Object.keys(LANDMARK_LAYOUTS)) {
      const group = new THREE.Group();
      group.name = 'landmark-' + id;
      group.visible = false;
      const layout = LANDMARK_LAYOUTS[id];
      if (layout.kind === 'headland') {
        this.addMesh(group, 'headland', [0, 0, 0], [1, 1, 1]);
        this.addMesh(group, 'headland', [-0.66, -0.1, 0.42], [0.56, 0.72, 0.62]);
        this.addMesh(group, 'headland', [0.58, -0.18, -0.38], [0.72, 0.62, 0.72]);
      } else if (layout.kind === 'ridge') {
        this.addMesh(group, 'ridge', [-0.36, 0.02, 0], [0.78, 0.92, 0.8]);
        this.addMesh(group, 'ridge', [0.1, 0.1, -0.2], [1, 1.2, 0.92]);
        this.addMesh(group, 'ridge', [0.46, -0.04, 0.25], [0.72, 0.8, 0.78]);
      } else {
        this.addMesh(group, 'mesa', [-0.36, 0, 0.08], [0.74, 0.88, 0.74]);
        this.addMesh(group, 'cap', [-0.36, 0.45, 0.08], [0.74, 1, 0.74]);
        this.addMesh(group, 'mesa', [0.32, -0.12, -0.2], [0.92, 0.68, 0.92]);
        this.addMesh(group, 'cap', [0.32, 0.22, -0.2], [0.92, 1, 0.92]);
      }
      this.root.add(group);
      this.landmarks.set(id, { id, group, layout, worldZ: 0 });
    }
    this.journey = null;
  }

  addMesh(group, geometryKey, position, scale) {
    const mesh = new THREE.Mesh(this.geometries[geometryKey], this.materials[geometryKey]);
    mesh.position.set(...position);
    mesh.scale.set(...scale);
    mesh.frustumCulled = false;
    group.add(mesh);
    return mesh;
  }

  setJourney({ worldPlan, field, startDistance, endDistance }) {
    if (!worldPlan || !field || !Number.isFinite(startDistance) ||
        !Number.isFinite(endDistance) || endDistance <= startDistance) {
      throw new TypeError('Landmark journey requires a world plan, field and valid distance bounds.');
    }
    const transition = worldPlan.getTransitionAt((startDistance + endDistance) * 0.5);
    if (!transition.active || !Array.isArray(transition.profile.landmarks)) {
      throw new Error('The active geographic transition does not define landmark beats.');
    }
    this.journey = { startDistance, endDistance };
    for (const descriptor of transition.profile.landmarks) {
      const entry = this.landmarks.get(descriptor.id);
      if (!entry) continue;
      const z = startDistance + (endDistance - startDistance) * descriptor.at +
        entry.layout.zOffset;
      const road = this.getRoadPoint(z);
      const x = road.x + entry.layout.side * entry.layout.lateral;
      entry.group.position.set(x, road.y + entry.layout.height, z);
      entry.group.rotation.y = descriptor.id === 'inland-ridge' ? -0.12 : 0.08;
      entry.worldZ = z;
    }
    this.update(startDistance);
  }

  update(distance) {
    if (!this.journey) {
      this.root.visible = false;
      return;
    }
    this.root.visible = distance >= this.journey.startDistance - 1600 &&
      distance <= this.journey.endDistance + 2200;
    for (const entry of this.landmarks.values()) {
      entry.group.visible = this.root.visible &&
        distance <= entry.worldZ + 2500 && distance >= entry.worldZ - 900;
    }
  }

  clear() {
    this.journey = null;
    this.root.visible = false;
    for (const entry of this.landmarks.values()) entry.group.visible = false;
  }

  dispose() {
    this.scene.remove(this.root);
    for (const geometry of Object.values(this.geometries)) geometry.dispose();
    for (const material of Object.values(this.materials)) material.dispose();
  }
}
