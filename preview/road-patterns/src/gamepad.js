// Standard Gamepad API input. No controller is filtered by its reported name.
// Non-standard mappings are detected but intentionally left for the guided
// mapping stage; indices are never guessed for those devices.

export const GAMEPAD_CALIBRATION = {
  triggerInner: 0.03,
  triggerOuter: 0.98,
  stickInner: 0.08,
  stickOuter: 0.98,
  brakeExponent: 1.0,
  digitalSteerRiseSeconds: 0.20,
  digitalSteerReleaseSeconds: 0.12,
  menuAxisThreshold: 0.65
};

const clamp = (value, min, max) => Math.max(min, Math.min(max, value));

export function calibrateTrigger(raw, inner = GAMEPAD_CALIBRATION.triggerInner,
  outer = GAMEPAD_CALIBRATION.triggerOuter) {
  const value = Number.isFinite(raw) ? raw : 0;
  if (!(outer > inner)) return value >= outer ? 1 : 0;
  return clamp((value - inner) / (outer - inner), 0, 1);
}

export function calibrateStick(raw, inner = GAMEPAD_CALIBRATION.stickInner,
  outer = GAMEPAD_CALIBRATION.stickOuter) {
  const value = Number.isFinite(raw) ? raw : 0;
  const magnitude = Math.abs(value);
  if (!(outer > inner) || magnitude <= inner) return 0;
  return Math.sign(value) * clamp((magnitude - inner) / (outer - inner), 0, 1);
}

function buttonValue(button) {
  if (!button) return 0;
  if (Number.isFinite(button.value)) return clamp(button.value, 0, 1);
  return button.pressed ? 1 : 0;
}

function buttonPressed(pad, index) {
  const button = pad?.buttons?.[index];
  return !!button && (button.pressed === true || buttonValue(button) >= 0.5);
}

function hasMeaningfulInput(pad) {
  if (!pad) return false;
  for (const button of pad.buttons || []) {
    if (buttonValue(button) > 0.05) return true;
  }
  for (const axis of pad.axes || []) {
    if (Number.isFinite(axis) && Math.abs(axis) > GAMEPAD_CALIBRATION.stickInner) return true;
  }
  return false;
}

function isNeutral(pad) {
  if (!pad) return true;
  for (const button of pad.buttons || []) {
    if (buttonValue(button) > 0.03) return false;
  }
  for (const axis of pad.axes || []) {
    if (Number.isFinite(axis) && Math.abs(axis) > GAMEPAD_CALIBRATION.stickInner) return false;
  }
  return true;
}

function rampToward(value, target, dt) {
  if (value === target) return target;
  const rising = Math.abs(target) > Math.abs(value) || Math.sign(target) !== Math.sign(value);
  const duration = rising
    ? GAMEPAD_CALIBRATION.digitalSteerRiseSeconds
    : GAMEPAD_CALIBRATION.digitalSteerReleaseSeconds;
  const step = Math.max(0, dt) / duration;
  if (target > value) return Math.min(target, value + step);
  return Math.max(target, value - step);
}

function safePadName(pad) {
  return typeof pad?.id === 'string' && pad.id.trim() ? pad.id.trim() : 'Game controller';
}

export class GamepadController {
  constructor({
    navigatorRef = globalThis.navigator,
    eventTarget = globalThis.window,
    onAction = null,
    onDisconnect = null,
    onInputMethod = null,
    onStatusChange = null
  } = {}) {
    this.navigator = navigatorRef;
    this.eventTarget = eventTarget;
    this.onAction = onAction;
    this.onDisconnect = onDisconnect;
    this.onInputMethod = onInputMethod;
    this.onStatusChange = onStatusChange;
    this.supported = typeof this.navigator?.getGamepads === 'function';
    this.eventPads = new Map();
    this.connectedCount = 0;
    this.lastPads = [];
    this.lastPollError = null;
    this.lastEvent = null;
    this.activeIndex = null;
    this.activePadId = '';
    this.activePadName = '';
    this.activeMapping = '';
    this.ignoreUntilNeutral = false;
    this.blockedUntilNeutral = false;
    this.lastAnyInput = false;
    this.digitalSteer = 0;
    this.previousActions = {
      pause: false, confirm: false, back: false,
      up: false, down: false, left: false, right: false
    };
    this.current = this.zeroFrame(false);
    this.lastStatusSignature = '';
    this.bindEvents();
    this.notifyStatus(true);
  }

  bindEvents() {
    this.eventTarget?.addEventListener?.('gamepadconnected', event => {
      const pad = event?.gamepad;
      if (pad && Number.isInteger(pad.index)) {
        this.eventPads.set(pad.index, safePadName(pad));
        this.lastEvent = {
          type: 'gamepadconnected',
          index: pad.index,
          id: safePadName(pad),
          mapping: typeof pad.mapping === 'string' ? pad.mapping : '',
          buttons: pad.buttons?.length ?? 0,
          axes: pad.axes?.length ?? 0
        };
      }
      this.notifyStatus(true);
    });
    this.eventTarget?.addEventListener?.('gamepaddisconnected', event => {
      const pad = event?.gamepad;
      if (pad && Number.isInteger(pad.index)) {
        this.eventPads.delete(pad.index);
        this.lastEvent = {
          type: 'gamepaddisconnected',
          index: pad.index,
          id: safePadName(pad),
          mapping: typeof pad.mapping === 'string' ? pad.mapping : '',
          buttons: pad.buttons?.length ?? 0,
          axes: pad.axes?.length ?? 0
        };
      }
      if (pad && pad.index === this.activeIndex) this.disconnectActive(pad);
      this.notifyStatus(true);
    });
  }

  zeroFrame(active = false, needsSetup = false) {
    return {
      active,
      ready: false,
      needsSetup,
      id: this.activePadId,
      name: this.activePadName,
      mapping: this.activeMapping,
      throttle: 0,
      brake: 0,
      jump: false,
      steering: 0
    };
  }

  getInfo() {
    return {
      supported: this.supported,
      connectedCount: this.connectedCount,
      active: this.activeIndex !== null,
      id: this.activePadId,
      name: this.activePadName,
      mapping: this.activeMapping,
      needsSetup: this.activeIndex !== null && this.activeMapping !== 'standard',
      pollError: this.lastPollError
    };
  }

  getDiagnostics() {
    return {
      supported: this.supported,
      connectedCount: this.connectedCount,
      activeIndex: this.activeIndex,
      activeId: this.activePadId,
      activeName: this.activePadName,
      activeMapping: this.activeMapping,
      pollError: this.lastPollError,
      lastEvent: this.lastEvent,
      pads: this.lastPads.map(pad => ({
        ...pad,
        buttons: [...pad.buttons],
        axes: [...pad.axes]
      })),
      sample: {
        ready: !!this.current.ready,
        throttle: this.current.throttle,
        brake: this.current.brake,
        steering: this.current.steering
      }
    };
  }

  notifyStatus(force = false) {
    const info = this.getInfo();
    const signature = [
      info.supported, info.connectedCount, info.active,
      info.id, info.mapping, info.needsSetup,
      info.pollError?.name || '', info.pollError?.message || ''
    ].join('|');
    if (!force && signature === this.lastStatusSignature) return;
    this.lastStatusSignature = signature;
    this.onStatusChange?.(info);
  }

  suspendUntilNeutral() {
    if (this.activeIndex !== null) this.blockedUntilNeutral = true;
    this.digitalSteer = 0;
    this.current = this.zeroFrame(this.activeIndex !== null,
      this.activeIndex !== null && this.activeMapping !== 'standard');
  }

  clear() {
    this.suspendUntilNeutral();
    this.lastAnyInput = false;
  }

  disconnectActive(pad = null) {
    if (this.activeIndex === null) return;
    const disconnected = {
      index: this.activeIndex,
      id: this.activePadId || pad?.id || '',
      name: this.activePadName || safePadName(pad)
    };
    this.activeIndex = null;
    this.activePadId = '';
    this.activePadName = '';
    this.activeMapping = '';
    this.ignoreUntilNeutral = false;
    this.blockedUntilNeutral = false;
    this.lastAnyInput = false;
    this.digitalSteer = 0;
    this.previousActions = {
      pause: false, confirm: false, back: false,
      up: false, down: false, left: false, right: false
    };
    this.current = this.zeroFrame(false);
    this.onInputMethod?.(null);
    this.onDisconnect?.(disconnected);
    this.notifyStatus(true);
  }

  readPads() {
    if (!this.supported) {
      this.lastPollError = {
        name: 'Unsupported',
        message: 'This browser does not expose navigator.getGamepads().'
      };
      return [];
    }
    try {
      const list = this.navigator.getGamepads();
      this.lastPollError = null;
      if (!list) {
        this.lastPollError = {
          name: 'Unavailable',
          message: 'navigator.getGamepads() returned no list.'
        };
        return [];
      }
      const pads = [];
      for (let index = 0; index < list.length; index++) {
        const pad = list[index];
        if (!pad || pad.connected === false) continue;
        pads.push(pad);
      }
      this.lastPads = pads.map(pad => ({
        index: pad.index,
        id: safePadName(pad),
        mapping: typeof pad.mapping === 'string' ? pad.mapping : '',
        connected: pad.connected !== false,
        buttons: Array.from(pad.buttons || [], buttonValue),
        axes: Array.from(pad.axes || [], axis => Number.isFinite(axis) ? axis : 0)
      }));
      return pads;
    } catch (error) {
      this.lastPollError = {
        name: typeof error?.name === 'string' ? error.name : 'Error',
        message: typeof error?.message === 'string' && error.message
          ? error.message : 'The browser blocked or failed to read gamepad state.'
      };
      this.lastPads = [];
      return [];
    }
  }

  updateActions(pad) {
    const threshold = GAMEPAD_CALIBRATION.menuAxisThreshold;
    const axisX = Number.isFinite(pad.axes?.[0]) ? pad.axes[0] : 0;
    const axisY = Number.isFinite(pad.axes?.[1]) ? pad.axes[1] : 0;
    const current = {
      pause: buttonPressed(pad, 9),
      confirm: buttonPressed(pad, 0),
      back: buttonPressed(pad, 1),
      up: buttonPressed(pad, 12) || axisY < -threshold,
      down: buttonPressed(pad, 13) || axisY > threshold,
      left: buttonPressed(pad, 14) || axisX < -threshold,
      right: buttonPressed(pad, 15) || axisX > threshold
    };
    for (const type of Object.keys(current)) {
      if (current[type] && !this.previousActions[type]) {
        if (type === 'pause' || type === 'confirm' || type === 'back') {
          this.onAction?.({ type, pad: this.getInfo() });
        } else {
          this.onAction?.({ type: 'navigate', direction: type, pad: this.getInfo() });
        }
      }
    }
    this.previousActions = current;
  }

  updateFrame(dt = 1 / 60) {
    const pads = this.readPads();
    // Polling is authoritative: discard stale event records when the browser
    // omits gamepaddisconnected or briefly returns sparse Gamepad slots.
    const liveIndices = new Set(pads.map(pad => pad.index));
    for (const index of this.eventPads.keys()) {
      if (!liveIndices.has(index)) this.eventPads.delete(index);
    }
    this.connectedCount = pads.length;
    this.notifyStatus();

    if (this.activeIndex !== null) {
      const stillConnected = pads.find(pad => pad.index === this.activeIndex);
      if (!stillConnected) {
        this.disconnectActive();
      }
    }

    if (this.activeIndex === null) {
      const candidate = pads.find(hasMeaningfulInput);
      if (!candidate) {
        this.current = this.zeroFrame(false);
        return this.current;
      }
      this.activeIndex = candidate.index;
      this.activePadId = typeof candidate.id === 'string' ? candidate.id : '';
      this.activePadName = safePadName(candidate);
      this.activeMapping = typeof candidate.mapping === 'string' ? candidate.mapping : '';
      this.ignoreUntilNeutral = true;
      this.blockedUntilNeutral = false;
      this.lastAnyInput = true;
      this.digitalSteer = 0;
      this.previousActions = {
        pause: false, confirm: false, back: false,
        up: false, down: false, left: false, right: false
      };
      this.current = this.zeroFrame(true, this.activeMapping !== 'standard');
      this.onInputMethod?.('controller');
      this.notifyStatus(true);
      return this.current;
    }

    const pad = pads.find(item => item.index === this.activeIndex);
    if (!pad) {
      this.current = this.zeroFrame(false);
      return this.current;
    }

    // Only the Gamepad API's standard mapping has a defined button/axis layout.
    // Unknown mappings are reported, never guessed or blocked by device name.
    this.activePadId = typeof pad.id === 'string' ? pad.id : this.activePadId;
    this.activePadName = safePadName(pad);
    this.activeMapping = typeof pad.mapping === 'string' ? pad.mapping : '';
    if (this.activeMapping !== 'standard') {
      this.current = this.zeroFrame(true, true);
      this.notifyStatus();
      return this.current;
    }

    if (this.blockedUntilNeutral) {
      if (isNeutral(pad)) {
        this.blockedUntilNeutral = false;
        this.lastAnyInput = false;
        this.digitalSteer = 0;
        this.previousActions = {
          pause: false, confirm: false, back: false,
          up: false, down: false, left: false, right: false
        };
      }
      this.current = { ...this.zeroFrame(true), ready: true };
      return this.current;
    }

    if (this.ignoreUntilNeutral) {
      if (isNeutral(pad)) {
        this.ignoreUntilNeutral = false;
        this.lastAnyInput = false;
        this.previousActions = {
          pause: false, confirm: false, back: false,
          up: false, down: false, left: false, right: false
        };
      }
      this.current = { ...this.zeroFrame(true), ready: true };
      return this.current;
    }

    const activity = hasMeaningfulInput(pad);
    if (activity && !this.lastAnyInput) this.onInputMethod?.('controller');
    this.lastAnyInput = activity;
    this.updateActions(pad);

    const axisX = Number.isFinite(pad.axes?.[0]) ? pad.axes[0] : 0;
    const stickSteering = calibrateStick(axisX);
    const dpadDirection = Number(buttonPressed(pad, 15)) - Number(buttonPressed(pad, 14));
    this.digitalSteer = rampToward(this.digitalSteer, dpadDirection, dt);
    const digitalSteering = this.digitalSteer;
    const steering = Math.abs(stickSteering) >= Math.abs(digitalSteering)
      ? stickSteering : digitalSteering;

    const rawThrottle = buttonValue(pad.buttons?.[7]);
    const rawBrake = buttonValue(pad.buttons?.[6]);
    const throttle = calibrateTrigger(rawThrottle);
    const calibratedBrake = calibrateTrigger(rawBrake);
    const brake = Math.pow(calibratedBrake, GAMEPAD_CALIBRATION.brakeExponent);

    this.current = {
      active: true,
      ready: true,
      needsSetup: false,
      id: this.activePadId,
      name: this.activePadName,
      mapping: this.activeMapping,
      // Standard mapping: Xbox A is button 0. It also confirms menus,
      // but the menu handler ignores confirmation while a race is active.
      jump: buttonPressed(pad, 0),
      throttle,
      brake,
      steering
    };
    return this.current;
  }
}
