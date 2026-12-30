import * as THREE from '../vendor/three.module.js';
import { CONFIG } from './config.js';

export class GameRenderer {
  constructor(container) {
    this.container = container;
    this.showcase = null;
    this.scene = new THREE.Scene();
    // The preview intentionally uses a pure orthographic top-down projection.
    this.camera = new THREE.OrthographicCamera(-45, 45, 45, -45, 0.1, 1800);
    this.camera.up.set(0, 0, 1);
    this.renderer = new THREE.WebGLRenderer({
      antialias: true,
      alpha: false,
      powerPreference: 'high-performance'
    });
    this.renderer.outputColorSpace = THREE.SRGBColorSpace;
    this.renderer.toneMapping = THREE.ACESFilmicToneMapping;
    this.renderer.toneMappingExposure = 1.12;
    this.renderer.setClearColor(0x17203a);
    container.insertBefore(this.renderer.domElement, container.firstChild);
    this.scene.add(new THREE.HemisphereLight(0xc4e8ff, 0x526044, 2));
    const sun = new THREE.DirectionalLight(0xffedcc, 2.1);
    sun.position.set(-100, 180, 120);
    this.scene.add(sun);
    this.scale = 1;
    this.qualityMode = 'AUTO';
    this.samples = 0;
    this.elapsed = 0;
    this.frameCount = 0;
    this.resize();
    window.addEventListener('resize', () => this.resize());
    window.addEventListener('orientationchange', () => this.resize());
  }

  setQuality(mode = 'AUTO') {
    this.qualityMode = ['AUTO', 'HIGH', 'LOW'].includes(mode) ? mode : 'AUTO';
    this.scale = this.qualityMode === 'LOW' ? 0.72 : 1;
    this.samples = 0;
    this.elapsed = 0;
    this.frameCount = 0;
    this.resize();
  }

  resize() {
    const dpr = Math.min(
      devicePixelRatio || 1,
      matchMedia('(max-width:800px)').matches
        ? CONFIG.RENDER.MAX_DPR_MOBILE
        : CONFIG.RENDER.MAX_DPR_DESKTOP
    );
    this.renderer.setPixelRatio(dpr * this.scale);
    this.renderer.setSize(innerWidth, innerHeight, false);
    const viewHeight = 92;
    const halfHeight = viewHeight * 0.5;
    const halfWidth = halfHeight * (innerWidth / Math.max(1, innerHeight));
    this.camera.left = -halfWidth;
    this.camera.right = halfWidth;
    this.camera.top = halfHeight;
    this.camera.bottom = -halfHeight;
    this.camera.updateProjectionMatrix();
    this.showcase?.resize?.(innerWidth, innerHeight);
  }

  adapt(frameMs, dt) {
    if (this.qualityMode !== 'AUTO') return;
    this.samples += frameMs;
    this.elapsed += dt;
    this.frameCount++;
    if (this.elapsed < CONFIG.RENDER.ADAPT_INTERVAL) return;
    // Average measured render samples, not an assumed 60 Hz. The old formula
    // understated frame time on 30 Hz devices and delayed quality reduction.
    const avg = this.samples / Math.max(1, this.frameCount);
    const previousScale = this.scale;
    if (avg > CONFIG.RENDER.TARGET_FRAME_MS * 1.15) {
      this.scale = Math.max(CONFIG.RENDER.MIN_SCALE, this.scale - 0.05);
    } else if (avg < CONFIG.RENDER.TARGET_FRAME_MS * 0.78) {
      this.scale = Math.min(CONFIG.RENDER.MAX_SCALE, this.scale + 0.025);
    }
    this.samples = 0;
    this.elapsed = 0;
    this.frameCount = 0;
    if (Math.abs(this.scale - previousScale) > 1e-6) this.resize();
  }

  setShowcase(showcase) {
    this.showcase = showcase || null;
    this.showcase?.resize?.(innerWidth, innerHeight);
  }

  render() {
    if (this.showcase?.active) {
      if (typeof this.showcase.render === 'function') this.showcase.render(this.renderer);
      else {
        this.renderer.setRenderTarget(null);
        this.renderer.render(this.showcase.scene, this.showcase.camera);
      }
      return;
    }
    this.renderer.setRenderTarget(null);
    this.renderer.render(this.scene, this.camera);
  }

  dispose() {
    this.renderer.dispose();
  }
}
