import * as THREE from '../../vendor/three.module.js';
import { CONFIG } from '../config.js';
import { createCar, createCamaroIROCZ } from '../vehicles.js';

const ROTATION_SECONDS = 10;
const TAU = Math.PI * 2;

function basic(color, opacity = 1) {
  return new THREE.MeshBasicMaterial({ color, transparent: opacity < 1, opacity, depthWrite: opacity === 1 });
}

export class VehicleShowcase {
  constructor(renderer) {
    this.renderer = renderer;
    this.active = false;
    this.dragging = false;
    this.pointerId = null;
    this.lastPointerX = 0;
    this.geometryCheckActive = false;
    this.geometryCameras = {};
    this.geometryViewports = [];

    this.scene = new THREE.Scene();
    this.scene.background = new THREE.Color(0x26395d);
    this.scene.fog = new THREE.Fog(0x26395d, 26, 66);
    this.camera = new THREE.PerspectiveCamera(40, 1, 0.1, 100);
    this.scene.add(new THREE.HemisphereLight(0xc8eaff, 0x29314e, 2.25));
    const key = new THREE.DirectionalLight(0xffe8cf, 2.7);
    key.position.set(-7, 12, 9);
    this.scene.add(key);
    const rim = new THREE.DirectionalLight(0x65e9ef, 1.25);
    rim.position.set(7, 5, -8);
    this.scene.add(rim);

    this.buildBackdrop();
    this.buildTurntable();

    this.vehicles = [
      { id: 'default', name: 'DEFAULT VEHICLE', create: () => createCar(CONFIG.COLORS.PLAYER, 0) },
      { id: 'camaro-iroc-z', name: '1987 CHEVROLET CAMARO IROC-Z', create: () => createCamaroIROCZ() }
    ];
    this.vehicles.forEach((entry, index) => {
      entry.car = entry.create();
      entry.car.position.y = 0.09 + CONFIG.CAR.ROOT_GROUND_OFFSET;
      entry.car.rotation.y = -0.34;
      entry.car.scale.setScalar(1.12);
      entry.car.visible = index === 0;
      this.scene.add(entry.car);
    });
    this.buildGeometryGuides();
    this.activeIndex = 0;
    this.car = this.vehicles[0].car;

    this.surface = document.getElementById('showcase-rotate-surface');
    this.vehicleIndexElement = document.getElementById('showcase-vehicle-index');
    this.vehicleNameElement = document.getElementById('showcase-vehicle-name');
    this.previousButton = document.getElementById('showcase-previous');
    this.nextButton = document.getElementById('showcase-next');
    this.previousButton?.addEventListener('click', () => this.setVehicle(this.activeIndex - 1));
    this.nextButton?.addEventListener('click', () => this.setVehicle(this.activeIndex + 1));
    this.updateVehicleLabel();
    this.bindPointerControls();
    this.geometryToggle = document.getElementById('showcase-geometry-toggle');
    this.geometryPanel = document.getElementById('showcase-geometry-panel');
    this.geometryExit = document.getElementById('showcase-geometry-exit');
    this.geometryMetricsElement = document.getElementById('showcase-geometry-metrics');
    this.geometryChecklistElement = document.getElementById('showcase-geometry-checklist');
    this.geometryConfirmButton = document.getElementById('showcase-geometry-confirm');
    this.geometryStatusElement = document.getElementById('showcase-geometry-status');
    this.geometryToggle?.addEventListener('click', () => {
      if (this.geometryCheckActive) this.exitGeometryCheck();
      else this.enterGeometryCheck();
    });
    this.geometryExit?.addEventListener('click', () => this.exitGeometryCheck());
    this.geometryChecklistElement?.querySelectorAll('input[type="checkbox"]').forEach(input => {
      input.addEventListener('change', () => this.updateGeometryCheckControls());
    });
    this.geometryConfirmButton?.addEventListener('click', () => this.confirmVisualReview());
    this.updateGeometryCheckAvailability();
    this.resize(innerWidth, innerHeight);
  }

  buildBackdrop() {
    const floor = new THREE.Mesh(
      new THREE.PlaneGeometry(180, 180),
      new THREE.MeshStandardMaterial({ color: 0x202b49, roughness: 0.92, metalness: 0.04 })
    );
    floor.rotation.x = -Math.PI / 2;
    floor.position.y = -0.06;
    this.scene.add(floor);

    const sun = new THREE.Mesh(new THREE.CircleGeometry(4.1, 48), basic(0xff648d, 0.92));
    sun.position.set(0, 6.4, -24);
    this.scene.add(sun);

    const mountainColors = [0x344b70, 0x293d61, 0x3b496d, 0x233651];
    const peaks = [
      [-13, 1.0, -18, 8, 5.8], [-4, 0.1, -20, 7, 4.2],
      [6, 0.7, -19, 9, 5.1], [16, 0.0, -22, 8, 4.7]
    ];
    peaks.forEach(([x, y, z, radius, height], index) => {
      const mountain = new THREE.Mesh(
        new THREE.ConeGeometry(radius, height, 5),
        basic(mountainColors[index])
      );
      mountain.position.set(x, y + height * 0.5 - 0.1, z);
      mountain.rotation.y = index * 0.37;
      this.scene.add(mountain);
    });

    const gridMaterial = basic(0x55cbd5, 0.26);
    for (let x = -28; x <= 28; x += 4) {
      const line = new THREE.Mesh(new THREE.BoxGeometry(0.035, 0.012, 76), gridMaterial);
      line.position.set(x, -0.045, -18);
      this.scene.add(line);
    }
    for (let z = -48; z <= 14; z += 4) {
      const line = new THREE.Mesh(new THREE.BoxGeometry(56, 0.012, 0.035), gridMaterial);
      line.position.set(0, -0.045, z);
      this.scene.add(line);
    }
  }

  buildTurntable() {
    const base = new THREE.Mesh(
      new THREE.CylinderGeometry(4.0, 4.25, 0.30, 56),
      new THREE.MeshStandardMaterial({ color: 0x18243e, roughness: 0.34, metalness: 0.42 })
    );
    base.position.y = 0.09;
    this.scene.add(base);

    const top = new THREE.Mesh(
      new THREE.CylinderGeometry(3.83, 3.83, 0.025, 56),
      new THREE.MeshStandardMaterial({ color: 0x34425e, roughness: 0.5, metalness: 0.22 })
    );
    top.position.y = CONFIG.ROAD.SURFACE_HALF_THICKNESS + 0.102;
    this.scene.add(top);

    const cyanRing = new THREE.Mesh(new THREE.TorusGeometry(3.83, 0.045, 8, 72), basic(0x4ff2e7));
    cyanRing.rotation.x = Math.PI / 2;
    cyanRing.position.y = CONFIG.ROAD.SURFACE_HALF_THICKNESS + 0.12;
    this.scene.add(cyanRing);

    const pinkRing = new THREE.Mesh(new THREE.TorusGeometry(3.38, 0.025, 6, 72), basic(0xff5a91, 0.9));
    pinkRing.rotation.x = Math.PI / 2;
    pinkRing.position.y = CONFIG.ROAD.SURFACE_HALF_THICKNESS + 0.125;
    this.scene.add(pinkRing);
  }

  buildGeometryGuides() {
    const makeGrid = () => {
      const grid = new THREE.GridHelper(6, 24, 0x55cbd5, 0x344a6e);
      grid.material.transparent = true;
      grid.material.opacity = 0.42;
      return grid;
    };
    this.geometryTopGrid = makeGrid();
    this.geometryTopGrid.position.y = -0.025;
    this.scene.add(this.geometryTopGrid);

    this.geometrySideGrid = makeGrid();
    this.geometrySideGrid.rotation.z = Math.PI / 2;
    this.geometrySideGrid.position.x = 0;
    this.scene.add(this.geometrySideGrid);

    this.geometryFrontGrid = makeGrid();
    this.geometryFrontGrid.rotation.x = Math.PI / 2;
    this.geometryFrontGrid.position.z = 0;
    this.scene.add(this.geometryFrontGrid);

    this.geometryGuideMaterial = new THREE.LineBasicMaterial({
      color: 0x7afff3, transparent: true, opacity: 0.96, depthTest: false
    });
    const camaro = this.vehicles.find(vehicle => vehicle.id === 'camaro-iroc-z')?.car;
    const profile = camaro?.userData?.geometryProfile || [];
    const dimensions = camaro?.userData?.dimensions;
    this.geometrySideGuide = new THREE.Group();
    this.geometryFrontGuide = new THREE.Group();
    this.geometryTopGuide = new THREE.Group();

    if (profile.length && dimensions) {
      const sideOffsetX = dimensions.width * 0.5 + 0.022;
      const sideOutline = [
        ...profile.map(station => new THREE.Vector3(sideOffsetX, station.topY, station.z)),
        ...profile.slice().reverse().map(station => new THREE.Vector3(sideOffsetX, station.sillY, station.z))
      ];
      const sideGeometry = new THREE.BufferGeometry().setFromPoints(sideOutline);
      this.geometrySideGuide.add(new THREE.LineLoop(sideGeometry, this.geometryGuideMaterial));

      const front = profile.find(station => Math.abs(station.s - 0.060) < 1e-8);
      if (front) {
        const shoulderY = front.beltY + Math.min(0.035, (front.topY - front.beltY) * 0.34);
        const section = [
          [-front.w, front.sillY], [-front.w, front.beltY],
          [-front.w * 0.985, shoulderY], [-front.roofHalf, front.topY],
          [0, front.topY], [front.roofHalf, front.topY],
          [front.w * 0.985, shoulderY], [front.w, front.beltY],
          [front.w, front.sillY], [0, front.sillY]
        ];
        const frontZ = front.z + 0.032;
        const frontGeometry = new THREE.BufferGeometry().setFromPoints(
          section.map(([x, y]) => new THREE.Vector3(x, y, frontZ))
        );
        this.geometryFrontGuide.add(new THREE.LineLoop(frontGeometry, this.geometryGuideMaterial));
      }

      const topOutline = [
        ...profile.map(station => new THREE.Vector3(-station.w, dimensions.height + 0.025, station.z)),
        ...profile.slice().reverse().map(station => new THREE.Vector3(station.w, dimensions.height + 0.025, station.z))
      ];
      const topGeometry = new THREE.BufferGeometry().setFromPoints(topOutline);
      this.geometryTopGuide.add(new THREE.LineLoop(topGeometry, this.geometryGuideMaterial));
    }

    this.geometrySideGuide.visible = false;
    this.geometryFrontGuide.visible = false;
    this.geometryTopGuide.visible = false;
    this.scene.add(this.geometrySideGuide, this.geometryFrontGuide, this.geometryTopGuide);

    this.geometryCameras = {
      side: new THREE.OrthographicCamera(-3, 3, 2, -2, 0.1, 40),
      front: new THREE.OrthographicCamera(-2, 2, 1.5, -1.5, 0.1, 40),
      top: new THREE.OrthographicCamera(-2, 2, 3, -3, 0.1, 40)
    };
    this.geometryCameras.side.position.set(12, 0.66, 0);
    this.geometryCameras.side.up.set(0, 1, 0);
    this.geometryCameras.side.lookAt(0, 0.66, 0);
    this.geometryCameras.front.position.set(0, 0.66, 12);
    this.geometryCameras.front.up.set(0, 1, 0);
    this.geometryCameras.front.lookAt(0, 0.66, 0);
    this.geometryCameras.top.position.set(0, 12, 0);
    // Orient the plan view lengthwise across its landscape viewport.
    this.geometryCameras.top.up.set(1, 0, 0);
    this.geometryCameras.top.lookAt(0, 0.66, 0);
  }

  updateGeometryCheckAvailability() {
    const isCamaro = this.vehicles[this.activeIndex]?.id === 'camaro-iroc-z';
    if (this.geometryToggle) {
      this.geometryToggle.classList.toggle('hidden', !isCamaro);
      this.geometryToggle.disabled = !isCamaro;
    }
  }

  getGeometryReadings() {
    const car = this.vehicles[this.activeIndex]?.car;
    if (!car?.userData?.geometryTargets || !car.userData.shell) return [];
    car.updateMatrixWorld(true);
    const data = car.userData;
    const shellBounds = new THREE.Box3().setFromObject(data.shell);
    const shellSize = new THREE.Vector3();
    shellBounds.getSize(shellSize);
    const front = data.wheels.filter(wheel => wheel.userData.front);
    const rear = data.wheels.filter(wheel => !wheel.userData.front);
    const leftFront = front.find(wheel => wheel.position.x < 0);
    const rightFront = front.find(wheel => wheel.position.x > 0);
    const leftRear = rear.find(wheel => wheel.position.x < 0);
    const rightRear = rear.find(wheel => wheel.position.x > 0);
    const length = data.dimensions.length;
    return [
      { label: 'Body width / L', key: 'widthLength', actual: shellSize.x / length, tolerance: 0.03 },
      { label: 'Height / L', key: 'heightLength', actual: shellBounds.max.y / length, tolerance: 0.03 },
      { label: 'Wheelbase / L', key: 'wheelbaseLength', actual: Math.abs(leftFront.position.z - leftRear.position.z) / length, tolerance: 0.03 },
      { label: 'Wheel diameter / L', key: 'wheelDiameterLength', actual: leftFront.userData.wheelRadius * 2 / length, tolerance: 0.10 },
      { label: 'Front track / L', key: 'frontTrackLength', actual: Math.abs(rightFront.position.x - leftFront.position.x) / length, tolerance: 0.03 },
      { label: 'Rear track / L', key: 'rearTrackLength', actual: Math.abs(rightRear.position.x - leftRear.position.x) / length, tolerance: 0.03 },
      { label: 'Front tyre width / L', key: 'frontTireWidthLength', actual: leftFront.userData.tireWidth / length, tolerance: 0.10 },
      { label: 'Rear tyre width / L', key: 'rearTireWidthLength', actual: leftRear.userData.tireWidth / length, tolerance: 0.10 },
      { label: 'Relative length', key: 'relativeLength', actual: shellSize.z / length, tolerance: 0.03 }
    ].map(row => {
      const target = data.geometryTargets[row.key];
      const error = Math.abs(row.actual - target) / target;
      return { ...row, target, error, pass: error <= row.tolerance };
    });
  }

  renderGeometryMetrics() {
    if (!this.geometryMetricsElement) return;
    this.geometryMetricsElement.replaceChildren();
    const readings = this.getGeometryReadings();
    for (const reading of readings) {
      const row = document.createElement('div');
      row.className = 'showcase-geometry-metric ' + (reading.pass ? 'pass' : 'fail');
      const name = document.createElement('span');
      name.textContent = reading.label;
      const values = document.createElement('strong');
      values.textContent = reading.actual.toFixed(3) + ' / ' + reading.target.toFixed(3);
      const status = document.createElement('i');
      status.textContent = reading.pass ? 'PASS' : 'FAIL';
      row.append(name, values, status);
      this.geometryMetricsElement.append(row);
    }
    return readings;
  }

  updateGeometryCheckControls() {
    const readings = this.getGeometryReadings();
    const ratiosPass = readings.length > 0 && readings.every(reading => reading.pass);
    const checklist = [...(this.geometryChecklistElement?.querySelectorAll('input[type="checkbox"]') || [])];
    const checklistPass = checklist.length > 0 && checklist.every(input => input.checked);
    if (this.geometryConfirmButton) this.geometryConfirmButton.disabled = !(ratiosPass && checklistPass);
    if (this.geometryStatusElement) {
      const saved = this.getSavedVisualReview();
      if (saved) {
        this.geometryStatusElement.textContent =
          'Visual review saved for this geometry revision. Formal geometry verification remains blocked by the collision-envelope conflict below.';
      } else if (ratiosPass && checklistPass) {
        this.geometryStatusElement.textContent =
          'All measured ratios and visual checklist items pass. You can save the visual review; the collision-envelope exception remains unresolved.';
      } else if (!ratiosPass) {
        this.geometryStatusElement.textContent = 'One or more geometry ratios are outside tolerance. The model cannot be verified.';
      } else {
        this.geometryStatusElement.textContent = 'Inspect all three orthographic views and complete the visual checklist.';
      }
    }
  }

  getSavedVisualReview() {
    const car = this.vehicles[this.activeIndex]?.car;
    const revision = car?.userData?.geometryRevision;
    if (!revision) return null;
    try {
      const saved = JSON.parse(localStorage.getItem('vehicle-geometry-visual-review-camaro-iroc-z') || 'null');
      return saved?.revision === revision ? saved : null;
    } catch {
      return null;
    }
  }

  confirmVisualReview() {
    const readings = this.getGeometryReadings();
    if (!readings.length || !readings.every(reading => reading.pass)) return;
    const checks = [...(this.geometryChecklistElement?.querySelectorAll('input[type="checkbox"]') || [])];
    if (!checks.length || !checks.every(input => input.checked)) return;
    const entry = this.vehicles[this.activeIndex];
    const review = {
      car: entry.id,
      revision: entry.car.userData.geometryRevision,
      confirmedAt: new Date().toISOString(),
      result: 'visual-review-only',
      readings: readings.map(({ key, actual, target, pass }) => ({ key, actual, target, pass }))
    };
    try {
      localStorage.setItem('vehicle-geometry-visual-review-camaro-iroc-z', JSON.stringify(review));
    } catch {
      // The visual review remains in the current screen if browser storage is unavailable.
    }
    this.updateGeometryCheckControls();
  }

  enterGeometryCheck() {
    if (this.vehicles[this.activeIndex]?.id !== 'camaro-iroc-z') return;
    const car = this.car;
    this.geometrySavedTransform = {
      position: car.position.clone(),
      rotation: car.rotation.clone(),
      scale: car.scale.clone()
    };
    car.position.set(0, 0, 0);
    car.rotation.set(0, 0, 0);
    car.scale.setScalar(1);
    car.updateMatrixWorld(true);
    this.geometryCheckActive = true;
    this.dragging = false;
    this.pointerId = null;
    this.geometryPanel?.classList.remove('hidden');
    document.getElementById('vehicle-showcase')?.classList.add('geometry-check-active');
    this.geometryToggle?.classList.add('hidden');
    document.getElementById('showcase-hint')?.classList.add('hidden');
    document.getElementById('showcase-vehicle-label')?.classList.add('hidden');
    this.renderGeometryMetrics();
    this.updateGeometryCheckControls();
    this.resize(innerWidth, innerHeight);
  }

  exitGeometryCheck() {
    if (!this.geometryCheckActive) return;
    const transform = this.geometrySavedTransform;
    if (transform) {
      this.car.position.copy(transform.position);
      this.car.rotation.copy(transform.rotation);
      this.car.scale.copy(transform.scale);
    }
    this.geometrySavedTransform = null;
    this.geometryCheckActive = false;
    this.geometryPanel?.classList.add('hidden');
    document.getElementById('vehicle-showcase')?.classList.remove('geometry-check-active');
    this.geometryToggle?.classList.remove('hidden');
    document.getElementById('showcase-hint')?.classList.remove('hidden');
    document.getElementById('showcase-vehicle-label')?.classList.remove('hidden');
    this.resize(innerWidth, innerHeight);
  }

  fitGeometryCamera(camera, viewport, worldWidth, worldHeight) {
    const aspect = viewport.w / Math.max(1, viewport.h);
    const halfHeight = Math.max(worldHeight * 0.5, worldWidth / (2 * aspect)) * 1.08;
    camera.left = -halfHeight * aspect;
    camera.right = halfHeight * aspect;
    camera.top = halfHeight;
    camera.bottom = -halfHeight;
    camera.updateProjectionMatrix();
  }

  render(renderer) {
    renderer.setRenderTarget(null);
    if (!this.geometryCheckActive) {
      renderer.render(this.scene, this.camera);
      return;
    }
    const width = innerWidth;
    const height = innerHeight;
    const narrow = width / Math.max(1, height) < 0.82;
    const viewports = narrow ? [
      { id: 'side', x: width * 0.03, y: height * 0.14, w: width * 0.94, h: height * 0.24, label: 'SIDE' },
      { id: 'front', x: width * 0.03, y: height * 0.41, w: width * 0.45, h: height * 0.19, label: 'FRONT' },
      { id: 'top', x: width * 0.52, y: height * 0.41, w: width * 0.45, h: height * 0.19, label: 'TOP' }
    ] : [
      { id: 'side', x: width * 0.02, y: height * 0.20, w: width * 0.63, h: height * 0.36, label: 'SIDE' },
      { id: 'front', x: width * 0.03, y: height * 0.61, w: width * 0.29, h: height * 0.29, label: 'FRONT' },
      { id: 'top', x: width * 0.34, y: height * 0.61, w: width * 0.29, h: height * 0.29, label: 'TOP' }
    ];
    renderer.setScissorTest(true);
    for (const viewport of viewports) {
      const camera = this.geometryCameras[viewport.id];
      const webglY = height - (viewport.y + viewport.h);
      renderer.setViewport(viewport.x, webglY, viewport.w, viewport.h);
      renderer.setScissor(viewport.x, webglY, viewport.w, viewport.h);
      renderer.clear(true, true, true);
      this.geometrySideGuide.visible = viewport.id === 'side';
      this.geometryFrontGuide.visible = viewport.id === 'front';
      this.geometryTopGuide.visible = viewport.id === 'top';
      renderer.render(this.scene, camera);
    }
    this.geometrySideGuide.visible = false;
    this.geometryFrontGuide.visible = false;
    this.geometryTopGuide.visible = false;
    renderer.setScissorTest(false);
    renderer.setViewport(0, 0, width, height);
  }

  updateVehicleLabel() {
    const entry = this.vehicles[this.activeIndex];
    if (this.vehicleIndexElement) {
      this.vehicleIndexElement.textContent = String(this.activeIndex + 1).padStart(2, '0');
    }
    if (this.vehicleNameElement) this.vehicleNameElement.textContent = entry.name;
  }

  setVehicle(index) {
    if (!this.vehicles.length) return;
    if (this.geometryCheckActive) this.exitGeometryCheck();
    const nextIndex = ((Math.trunc(index) % this.vehicles.length) + this.vehicles.length) %
      this.vehicles.length;
    if (nextIndex === this.activeIndex) return;
    this.vehicles[this.activeIndex].car.visible = false;
    this.activeIndex = nextIndex;
    const entry = this.vehicles[this.activeIndex];
    this.car = entry.car;
    this.car.visible = true;
    this.car.rotation.y = -0.34;
    this.dragging = false;
    this.pointerId = null;
    this.updateVehicleLabel();
    this.updateGeometryCheckAvailability();
  }

  bindPointerControls() {
    if (!this.surface) return;
    this.surface.addEventListener('pointerdown', event => {
      if (this.geometryCheckActive) return;
      if (event.button !== undefined && event.button !== 0) return;
      if (event.target.closest('button')) return;
      this.dragging = true;
      this.pointerId = event.pointerId;
      this.lastPointerX = event.clientX;
      this.surface.setPointerCapture(event.pointerId);
      event.preventDefault();
    });
    this.surface.addEventListener('pointermove', event => {
      if (!this.dragging || event.pointerId !== this.pointerId) return;
      const delta = event.clientX - this.lastPointerX;
      this.lastPointerX = event.clientX;
      this.car.rotation.y += delta * 0.012;
      event.preventDefault();
    });
    const release = event => {
      if (!this.dragging || (event.pointerId !== undefined && event.pointerId !== this.pointerId)) return;
      this.dragging = false;
      this.pointerId = null;
    };
    this.surface.addEventListener('pointerup', release);
    this.surface.addEventListener('pointercancel', release);
    this.surface.addEventListener('lostpointercapture', release);
  }

  show() {
    this.active = true;
    this.updateGeometryCheckAvailability();
    this.dragging = false;
    this.pointerId = null;
  }

  hide() {
    this.active = false;
    this.dragging = false;
    this.pointerId = null;
  }

  update(dt) {
    if (!this.active || this.dragging || this.geometryCheckActive) return;
    const safeDt = THREE.MathUtils.clamp(Number.isFinite(dt) ? dt : 0, 0, 0.05);
    this.car.rotation.y += TAU * safeDt / ROTATION_SECONDS;
  }

  resize(width, height) {
    const aspect = Math.max(0.35, width / Math.max(1, height));
    const narrow = aspect < 0.82;
    const viewports = narrow ? [
      { id: 'side', w: width * 0.94, h: height * 0.24, worldWidth: 5.4, worldHeight: 1.6 },
      { id: 'front', w: width * 0.45, h: height * 0.19, worldWidth: 2.3, worldHeight: 1.6 },
      { id: 'top', w: width * 0.45, h: height * 0.19, worldWidth: 2.2, worldHeight: 5.4 }
    ] : [
      { id: 'side', w: width * 0.63, h: height * 0.36, worldWidth: 5.4, worldHeight: 1.6 },
      { id: 'front', w: width * 0.29, h: height * 0.29, worldWidth: 2.3, worldHeight: 1.6 },
      { id: 'top', w: width * 0.29, h: height * 0.29, worldWidth: 2.2, worldHeight: 5.4 }
    ];
    for (const viewport of viewports) {
      this.fitGeometryCamera(this.geometryCameras[viewport.id], viewport,
        viewport.worldWidth, viewport.worldHeight);
    }
    this.camera.aspect = aspect;
    this.camera.fov = aspect < 0.78 ? 37 : 40;
    const distance = aspect < 0.78 ? 13.8 : aspect < 1.25 ? 11.4 : 9.6;
    const sideAngle = aspect < 0.78 ? 0.28 : 0.38;
    this.camera.position.set(distance * sideAngle, 1.9 + distance * 0.105, distance * 0.92);
    this.camera.lookAt(0, 0.92, 0);
    this.camera.updateProjectionMatrix();
  }
}
