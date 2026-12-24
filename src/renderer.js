import * as THREE from '../vendor/three.module.js';
import { CONFIG } from './config.js';

export class GameRenderer {
  constructor(container) {
    this.container = container;
    this.showcase = null;
    this.scene = new THREE.Scene();
    this.camera = new THREE.PerspectiveCamera(CONFIG.CAMERA.FOV, innerWidth / innerHeight, 0.1, 1800);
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
    this.jumpMotionBlurEnabled = false;
    this.jumpMotionBlurIntensity = CONFIG.BUMP_JUMP.JUMP_CAMERA.MOTION_BLUR_INTENSITY;
    this.jumpMotionBlurHistoryValid = false;
    this.jumpMotionBlurTargets = null;
    this.createJumpMotionBlurPass();
    this.resize();
    window.addEventListener('resize', () => this.resize());
    window.addEventListener('orientationchange', () => this.resize());
  }

  createJumpMotionBlurPass() {
    this.jumpMotionBlurWhite = new THREE.MeshBasicMaterial({ color: 0xffffff });
    this.jumpMotionBlurMaskScene = new THREE.Scene();
    this.jumpMotionBlurMaskScene.background = new THREE.Color(0x000000);
    this.jumpMotionBlurTargets = {
      current: new THREE.WebGLRenderTarget(1, 1, {
        minFilter: THREE.LinearFilter, magFilter: THREE.LinearFilter,
        format: THREE.RGBAFormat, depthBuffer: true
      }),
      history: new THREE.WebGLRenderTarget(1, 1, {
        minFilter: THREE.LinearFilter, magFilter: THREE.LinearFilter,
        format: THREE.RGBAFormat, depthBuffer: true
      }),
      mask: new THREE.WebGLRenderTarget(1, 1, {
        minFilter: THREE.LinearFilter, magFilter: THREE.LinearFilter,
        format: THREE.RGBAFormat, depthBuffer: true
      })
    };
    this.jumpMotionBlurMaterial = new THREE.ShaderMaterial({
      uniforms: {
        tCurrent: { value: this.jumpMotionBlurTargets.current.texture },
        tHistory: { value: this.jumpMotionBlurTargets.history.texture },
        tMask: { value: this.jumpMotionBlurTargets.mask.texture },
        uIntensity: { value: this.jumpMotionBlurIntensity },
        uHistoryValid: { value: 0 }
      },
      vertexShader: `
        varying vec2 vUv;
        void main() {
          vUv = uv;
          gl_Position = vec4(position, 1.0);
        }
      `,
      fragmentShader: `
        uniform sampler2D tCurrent;
        uniform sampler2D tHistory;
        uniform sampler2D tMask;
        uniform float uIntensity;
        uniform float uHistoryValid;
        varying vec2 vUv;
        void main() {
          vec4 current = texture2D(tCurrent, vUv);
          vec4 history = texture2D(tHistory, vUv);
          float foreground = texture2D(tMask, vUv).r;
          float blend = uIntensity * uHistoryValid * (1.0 - foreground);
          vec3 backgroundBlur = mix(current.rgb, history.rgb, 0.52);
          gl_FragColor = vec4(mix(current.rgb, backgroundBlur, blend), current.a);
          #include <colorspace_fragment>
        }
      `,
      depthTest: false,
      depthWrite: false,
      toneMapped: false
    });
    this.jumpMotionBlurQuadScene = new THREE.Scene();
    this.jumpMotionBlurQuadCamera = new THREE.OrthographicCamera(-1, 1, 1, -1, 0, 1);
    const quad = new THREE.Mesh(new THREE.PlaneGeometry(2, 2), this.jumpMotionBlurMaterial);
    this.jumpMotionBlurQuadScene.add(quad);
  }

  setJumpMotionBlur(enabled, intensity = this.jumpMotionBlurIntensity) {
    const nextEnabled = !!enabled;
    if (nextEnabled && !this.jumpMotionBlurEnabled) this.jumpMotionBlurHistoryValid = false;
    if (!nextEnabled) this.jumpMotionBlurHistoryValid = false;
    this.jumpMotionBlurEnabled = nextEnabled;
    this.jumpMotionBlurIntensity = THREE.MathUtils.clamp(intensity, 0, 0.65);
    this.jumpMotionBlurMaterial.uniforms.uIntensity.value = this.jumpMotionBlurIntensity;
  }

  renderJumpMotionBlur() {
    const renderer = this.renderer;
    const scene = this.scene;
    const camera = this.camera;
    const targets = this.jumpMotionBlurTargets;
    const oldTarget = renderer.getRenderTarget();
    const oldBackground = scene.background;
    const oldOverride = scene.overrideMaterial;
    const oldAutoClear = renderer.autoClear;

    renderer.autoClear = true;
    renderer.setRenderTarget(targets.current);
    renderer.render(scene, camera);

    const savedVisibility = [];
    const setForeground = (object, foregroundParent = false) => {
      const foreground = foregroundParent || object.userData?.jumpBlurForeground === true;
      savedVisibility.push([object, object.visible]);
      object.visible = foreground ? object.visible : false;
      for (const child of object.children) setForeground(child, foreground);
    };
    for (const child of scene.children) setForeground(child, false);

    scene.background = new THREE.Color(0x000000);
    scene.overrideMaterial = this.jumpMotionBlurWhite;
    renderer.setRenderTarget(targets.mask);
    renderer.render(scene, camera);

    for (let i = savedVisibility.length - 1; i >= 0; i--) {
      savedVisibility[i][0].visible = savedVisibility[i][1];
    }
    scene.background = oldBackground;
    scene.overrideMaterial = oldOverride;

    this.jumpMotionBlurMaterial.uniforms.tCurrent.value = targets.current.texture;
    this.jumpMotionBlurMaterial.uniforms.tHistory.value = targets.history.texture;
    this.jumpMotionBlurMaterial.uniforms.tMask.value = targets.mask.texture;
    this.jumpMotionBlurMaterial.uniforms.uHistoryValid.value =
      this.jumpMotionBlurHistoryValid ? 1 : 0;
    renderer.setRenderTarget(null);
    renderer.render(this.jumpMotionBlurQuadScene, this.jumpMotionBlurQuadCamera);

    const previousCurrent = targets.current;
    targets.current = targets.history;
    targets.history = previousCurrent;
    this.jumpMotionBlurMaterial.uniforms.tCurrent.value = targets.current.texture;
    this.jumpMotionBlurMaterial.uniforms.tHistory.value = targets.history.texture;
    this.jumpMotionBlurHistoryValid = true;
    renderer.setRenderTarget(oldTarget);
    renderer.autoClear = oldAutoClear;
  }

  setQuality(mode = 'AUTO') {
    this.qualityMode = ['AUTO', 'HIGH', 'LOW'].includes(mode) ? mode : 'AUTO';
    this.scale = this.qualityMode === 'LOW' ? 0.72 : 1;
    this.samples = 0;
    this.elapsed = 0;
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
    this.camera.aspect = innerWidth / innerHeight;
    this.camera.updateProjectionMatrix();
    this.showcase?.resize?.(innerWidth, innerHeight);
    const width = Math.max(1, Math.floor(innerWidth * dpr * this.scale * 0.75));
    const height = Math.max(1, Math.floor(innerHeight * dpr * this.scale * 0.75));
    for (const target of Object.values(this.jumpMotionBlurTargets)) target.setSize(width, height);
    this.jumpMotionBlurHistoryValid = false;
  }

  adapt(frameMs, dt) {
    if (this.qualityMode !== 'AUTO') return;
    this.samples += frameMs;
    this.elapsed += dt;
    if (this.elapsed < CONFIG.RENDER.ADAPT_INTERVAL) return;
    const avg = this.samples / Math.max(1, this.elapsed * 60);
    const previousScale = this.scale;
    if (avg > CONFIG.RENDER.TARGET_FRAME_MS * 1.15) {
      this.scale = Math.max(CONFIG.RENDER.MIN_SCALE, this.scale - 0.05);
    } else if (avg < CONFIG.RENDER.TARGET_FRAME_MS * 0.78) {
      this.scale = Math.min(CONFIG.RENDER.MAX_SCALE, this.scale + 0.025);
    }
    this.samples = 0;
    this.elapsed = 0;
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
    if (this.jumpMotionBlurEnabled) {
      this.renderJumpMotionBlur();
      return;
    }
    this.renderer.setRenderTarget(null);
    this.renderer.render(this.scene, this.camera);
  }

  dispose() {
    this.renderer.dispose();
    for (const target of Object.values(this.jumpMotionBlurTargets)) target.dispose();
    this.jumpMotionBlurWhite.dispose();
    this.jumpMotionBlurMaterial.dispose();
    this.jumpMotionBlurQuadScene.traverse(object => {
      if (object.geometry) object.geometry.dispose();
    });
  }
}
