import * as THREE from '../../vendor/three.module.js';
import { CONFIG } from '../config.js';
import {
  VEHICLE_CATALOG,
  createVehicleModel,
  getSelectedVehicleId,
  getSelectedPaintIndex
} from '../vehicles/VehicleCatalog.js';

const ROTATION_SECONDS = 10;
const TAU = Math.PI * 2;

function basic(color, opacity = 1) {
  return new THREE.MeshBasicMaterial({
    color,
    transparent: opacity < 1,
    opacity,
    depthWrite: opacity === 1
  });
}

export class VehicleShowcase {
  constructor(renderer, onSelect = null) {
    this.renderer = renderer;
    this.onSelect = onSelect;
    this.active = false;
    this.dragging = false;
    this.pointerId = null;
    this.lastPointerX = 0;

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

    this.vehicles = VEHICLE_CATALOG.map(vehicle => ({
      id: vehicle.id,
      name: vehicle.name,
      paints: vehicle.paints,
      paintIndex: getSelectedPaintIndex(vehicle.id),
      models: new Map(),
      create: paintIndex => createVehicleModel(vehicle.id, { paintIndex })
    }));
    this.vehicles.forEach((entry, index) => {
      entry.car = this.createVehicleVariant(entry, entry.paintIndex);
      entry.car.visible = index === 0;
    });
    this.activeIndex = Math.max(0, this.vehicles.findIndex(vehicle => vehicle.id === getSelectedVehicleId()));
    this.vehicles.forEach((entry, index) => {
      entry.car.visible = index === this.activeIndex;
    });
    this.car = this.vehicles[this.activeIndex].car;

    this.surface = document.getElementById('showcase-rotate-surface');
    this.vehicleIndexElement = document.getElementById('showcase-vehicle-index');
    this.vehicleNameElement = document.getElementById('showcase-vehicle-name');
    this.paintNameElement = document.getElementById('showcase-paint-name');
    this.paintSwatchElement = document.getElementById('showcase-paint-swatch');
    this.previousButton = document.getElementById('showcase-previous');
    this.nextButton = document.getElementById('showcase-next');
    this.paintPreviousButton = document.getElementById('showcase-paint-previous');
    this.paintNextButton = document.getElementById('showcase-paint-next');
    this.selectButtonElement = document.getElementById('showcase-select');

    this.previousButton?.addEventListener('click', () => this.setVehicle(this.activeIndex - 1));
    this.nextButton?.addEventListener('click', () => this.setVehicle(this.activeIndex + 1));
    this.paintPreviousButton?.addEventListener('click', () => this.setPaint(this.currentEntry().paintIndex - 1));
    this.paintNextButton?.addEventListener('click', () => this.setPaint(this.currentEntry().paintIndex + 1));

    this.updateVehicleLabel();
    this.bindPointerControls();
    this.bindKeyboardControls();
    this.resize(innerWidth, innerHeight);
  }

  currentEntry() {
    return this.vehicles[this.activeIndex];
  }

  createVehicleVariant(entry, paintIndex) {
    if (!entry.models.has(paintIndex)) {
      const model = entry.create(paintIndex);
      model.position.y = 0.09 + CONFIG.CAR.ROOT_GROUND_OFFSET;
      model.rotation.y = -0.34;
      model.scale.setScalar(1.12);
      model.visible = false;
      entry.models.set(paintIndex, model);
      this.scene.add(model);
    }
    return entry.models.get(paintIndex);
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

  updateVehicleLabel() {
    const entry = this.currentEntry();
    const selectedPaint = entry.paints[entry.paintIndex];
    const selected = entry.id === getSelectedVehicleId() &&
      entry.paintIndex === getSelectedPaintIndex(entry.id);

    if (this.vehicleIndexElement) {
      this.vehicleIndexElement.textContent = String(this.activeIndex + 1).padStart(2, '0');
    }
    if (this.vehicleNameElement) this.vehicleNameElement.textContent = entry.name;
    if (this.paintNameElement) this.paintNameElement.textContent = selectedPaint.name;
    if (this.paintSwatchElement) {
      this.paintSwatchElement.style.backgroundColor = '#' + selectedPaint.body.toString(16).padStart(6, '0');
    }
    if (this.selectButtonElement) {
      this.selectButtonElement.textContent = selected ? 'CURRENTLY SELECTED' : 'SELECT VEHICLE + COLOR';
      this.selectButtonElement.disabled = selected;
      this.selectButtonElement.setAttribute('aria-pressed', String(selected));
    }
  }

  setVehicle(index) {
    const nextIndex = ((Math.trunc(index) % this.vehicles.length) + this.vehicles.length) %
      this.vehicles.length;
    if (nextIndex === this.activeIndex) return;

    this.car.visible = false;
    this.activeIndex = nextIndex;
    const entry = this.currentEntry();
    this.car = this.createVehicleVariant(entry, entry.paintIndex);
    this.car.visible = true;
    this.dragging = false;
    this.pointerId = null;
    this.updateVehicleLabel();
  }

  setPaint(index) {
    const entry = this.currentEntry();
    const nextIndex = ((Math.trunc(index) % entry.paints.length) + entry.paints.length) %
      entry.paints.length;
    if (nextIndex === entry.paintIndex) return;

    this.car.visible = false;
    entry.paintIndex = nextIndex;
    this.car = this.createVehicleVariant(entry, nextIndex);
    this.car.visible = true;
    this.updateVehicleLabel();
  }

  selectCurrentVehicle() {
    const entry = this.currentEntry();
    if (!entry) return false;
    if (entry.id === getSelectedVehicleId() &&
        entry.paintIndex === getSelectedPaintIndex(entry.id)) return true;
    if (typeof this.onSelect !== 'function') return false;

    const applied = this.onSelect(entry.id, entry.paintIndex);
    if (applied === false) return false;
    this.updateVehicleLabel();
    return true;
  }

  bindKeyboardControls() {
    window.addEventListener('keydown', event => {
      if (!this.active || event.altKey || event.ctrlKey || event.metaKey) return;
      if (event.key === 'ArrowLeft') {
        event.preventDefault();
        this.setVehicle(this.activeIndex - 1);
      } else if (event.key === 'ArrowRight') {
        event.preventDefault();
        this.setVehicle(this.activeIndex + 1);
      } else if (event.key === 'ArrowUp') {
        event.preventDefault();
        this.setPaint(this.currentEntry().paintIndex - 1);
      } else if (event.key === 'ArrowDown') {
        event.preventDefault();
        this.setPaint(this.currentEntry().paintIndex + 1);
      }
    });
  }

  bindPointerControls() {
    if (!this.surface) return;
    this.surface.addEventListener('pointerdown', event => {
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
    this.dragging = false;
    this.pointerId = null;
    const selectedIndex = this.vehicles.findIndex(vehicle => vehicle.id === getSelectedVehicleId());
    if (selectedIndex >= 0) this.setVehicle(selectedIndex);
    this.updateVehicleLabel();
  }

  hide() {
    this.active = false;
    this.dragging = false;
    this.pointerId = null;
  }

  update(dt) {
    if (!this.active || this.dragging) return;
    const safeDt = THREE.MathUtils.clamp(Number.isFinite(dt) ? dt : 0, 0, 0.05);
    this.car.rotation.y += TAU * safeDt / ROTATION_SECONDS;
  }

  resize(width, height) {
    const aspect = Math.max(0.35, width / Math.max(1, height));
    this.camera.aspect = aspect;
    this.camera.fov = aspect < 0.78 ? 37 : 40;
    const distance = aspect < 0.78 ? 13.8 : aspect < 1.25 ? 11.4 : 9.6;
    const sideAngle = aspect < 0.78 ? 0.28 : 0.38;
    this.camera.position.set(distance * sideAngle, 1.9 + distance * 0.105, distance * 0.92);
    this.camera.lookAt(0, 0.92, 0);
    this.camera.updateProjectionMatrix();
  }
}
