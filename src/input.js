// Physics uses a world-space lateral axis opposite the driver's screen direction:
// positive world X appears to the left from the chase camera. Convert physical
// left/right inputs once so touch and gamepad match the keyboard controls.
import { GamepadController } from './gamepad.js';

export function mapPhysicalControl(control) {
  if (control === 'left') return 'right';
  if (control === 'right') return 'left';
  return control;
}

export class Input {
  constructor() {
    this.keys = new Set();
    this.pointers = new Map();
    this.state = {
      left: false, right: false, brake: false, jump: false,
      throttle: undefined, steer: undefined
    };
    this.activeMethod = null;
    this.userGestureReady = false;
    this.onControllerAction = null;
    this.onControllerDisconnect = null;
    this.onControllerStatusChange = null;
    this.onInputMethodChange = null;
    this.gamepad = new GamepadController({
      navigatorRef: globalThis.navigator,
      eventTarget: globalThis.window,
      onAction: action => this.onControllerAction?.(action),
      onDisconnect: info => {
        this.setInputMethod(null);
        this.onControllerDisconnect?.(info);
      },
      onInputMethod: method => this.setInputMethod(method),
      onStatusChange: info => this.onControllerStatusChange?.(info)
    });
    this.bind();
  }

  bind() {
    const map = {
      ArrowLeft: 'right', KeyA: 'right',
      ArrowRight: 'left', KeyD: 'left',
      ArrowDown: 'brake', KeyS: 'brake',
      Space: 'jump'
    };
    const menuScreenVisible = () =>
      !!document.querySelector('.screen:not(.hidden)');
    const uiControlFocused = target =>
      !!target?.closest?.('button, select, input, textarea, [contenteditable="true"], [role="button"]');

    window.addEventListener('keydown', event => {
      if (event.isTrusted) this.markUserGesture();
      const control = map[event.code];
      if (!control) return;
      // Menu arrows and Space belong to native/menu navigation while a screen
      // is open. Never convert those interactions into driving input.
      if (menuScreenVisible() || uiControlFocused(event.target)) return;
      event.preventDefault();
      if (!event.repeat) this.setInputMethod('keyboard');
      this.keys.add(control);
      this.refresh();
    });
    window.addEventListener('keyup', event => {
      const control = map[event.code];
      if (!control) return;
      if (!menuScreenVisible() && !uiControlFocused(event.target)) event.preventDefault();
      this.keys.delete(control);
      this.refresh();
    });

    document.querySelectorAll('[data-control]').forEach(element => {
      element.draggable = false;
      element.addEventListener('pointerdown', event => {
        event.preventDefault();
        this.setInputMethod('touch');
        this.pointers.set(event.pointerId, {
          control: mapPhysicalControl(element.dataset.control),
          element
        });
        element.classList.add('active');
        try { element.setPointerCapture(event.pointerId); } catch {}
        this.refresh();
      });
      const release = event => this.releasePointer(event.pointerId);
      element.addEventListener('pointerup', release);
      element.addEventListener('pointercancel', release);
      element.addEventListener('lostpointercapture', release);
    });

    window.addEventListener('pointerup', event => this.releasePointer(event.pointerId));
    window.addEventListener('pointercancel', event => this.releasePointer(event.pointerId));
    window.addEventListener('blur', () => this.clear());
    document.addEventListener('visibilitychange', () => {
      if (document.hidden) this.clear();
    });
    window.addEventListener('contextmenu', event => event.preventDefault());
    document.addEventListener('dragstart', event => event.preventDefault());
    // Do not cancel touchend: browsers synthesize click events for UI buttons.
    document.addEventListener('gesturestart', event => event.preventDefault(), { passive: false });
    document.addEventListener('touchmove', event => {
      // Allow vertical scrolling inside long menus and settings panels.
      if (event.target?.closest?.('.screen')) return;
      event.preventDefault();
    }, { passive: false });
  }

  markUserGesture() {
    this.userGestureReady = true;
  }

  releasePointers() {
    const activePointers = [...this.pointers.entries()];
    this.pointers.clear();
    for (const [pointerId, pointer] of activePointers) {
      pointer.element.classList.remove('active');
      try {
        if (pointer.element.hasPointerCapture?.(pointerId)) {
          pointer.element.releasePointerCapture(pointerId);
        }
      } catch {}
    }
  }

  setInputMethod(method) {
    if (this.activeMethod === method) return;
    this.activeMethod = method;
    // Only the most recently active device contributes values. Release the
    // previous source before accepting the new one; simultaneous touch points
    // remain supported because they share the same "touch" source.
    if (method !== 'keyboard') this.keys.clear();
    if (method !== 'touch') this.releasePointers();
    if (method !== 'controller') this.gamepad.suspendUntilNeutral();
    this.onInputMethodChange?.(method);
    this.refresh();
  }

  releasePointer(pointerId) {
    const pointer = this.pointers.get(pointerId);
    if (!pointer) return;
    this.pointers.delete(pointerId);
    if (![...this.pointers.values()].some(active => active.element === pointer.element)) {
      pointer.element.classList.remove('active');
    }
    this.refresh();
  }

  refresh() {
    if (this.activeMethod === 'controller') {
      const pad = this.gamepad.current;
      this.state = {
        left: false,
        right: false,
        brake: pad?.ready ? pad.brake : 0,
        jump: pad?.ready ? pad.jump : false,
        // Existing physics stores lateral movement on the opposite world-space
        // sign. The controller's public steering value remains left-negative/right-positive.
        steer: pad?.ready ? -pad.steering : 0,
        throttle: pad?.ready ? pad.throttle : 0
      };
      return this.state;
    }

    let left = this.keys.has('left');
    let right = this.keys.has('right');
    let brake = this.keys.has('brake');
    let jump = this.keys.has('jump');
    for (const pointer of this.pointers.values()) {
      if (pointer.control === 'left') left = true;
      else if (pointer.control === 'right') right = true;
      else if (pointer.control === 'brake') brake = true;
      else if (pointer.control === 'jump') jump = true;
    }
    this.state = {
      left, right, brake, jump,
      throttle: undefined,
      steer: undefined
    };
    return this.state;
  }

  updateFrame(dt = 1 / 60) {
    this.gamepad.updateFrame(dt);
    return this.refresh();
  }

  // Game simulation reads the most recent frame sample. Gamepad polling and
  // menu actions run from requestAnimationFrame even while the game is paused.
  update() {
    return this.state;
  }

  getControllerInfo() {
    return this.gamepad.getInfo();
  }

  getControllerDiagnostics() {
    return this.gamepad.getDiagnostics();
  }

  clear() {
    this.keys.clear();
    this.releasePointers();
    this.gamepad.clear();
    this.setInputMethod(null);
    this.state = {
      left: false, right: false, brake: false, jump: false,
      throttle: undefined, steer: undefined
    };
  }
}
