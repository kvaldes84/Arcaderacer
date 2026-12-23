import assert from 'node:assert/strict';
import {
  GamepadController,
  calibrateStick,
  calibrateTrigger
} from '../src/gamepad.js';

const approx = (actual, expected, tolerance = 1e-8) =>
  assert.ok(Math.abs(actual - expected) <= tolerance, actual + ' != ' + expected);

class FakeTarget {
  constructor() { this.listeners = new Map(); }
  addEventListener(type, callback) {
    if (!this.listeners.has(type)) this.listeners.set(type, []);
    this.listeners.get(type).push(callback);
  }
  dispatch(type, event = {}) {
    for (const callback of this.listeners.get(type) || []) callback({ type, ...event });
  }
}

function makePad(index = 0, mapping = 'standard', id = 'Xbox Wireless Controller') {
  return {
    index, id, mapping, connected: true,
    axes: [0, 0, 0, 0],
    buttons: Array.from({ length: 17 }, () => ({ pressed: false, value: 0 }))
  };
}
function press(pad, index, value = 1) {
  pad.buttons[index] = { pressed: value >= 0.5, value };
}
function release(pad, index) { press(pad, index, 0); }

function checkCalibration() {
  approx(calibrateTrigger(0), 0);
  approx(calibrateTrigger(0.03), 0);
  approx(calibrateTrigger(0.98), 1);
  approx(calibrateTrigger(1), 1);
  approx(calibrateTrigger(0.505), 0.5);
  approx(calibrateStick(0), 0);
  approx(calibrateStick(0.08), 0);
  approx(calibrateStick(0.98), 1);
  approx(calibrateStick(-0.98), -1);
  approx(calibrateStick(0.53), 0.5);
}

function checkStandardControllerLifecycle() {
  const events = new FakeTarget();
  let pads = [];
  const actions = [];
  const methods = [];
  const disconnects = [];
  const statuses = [];
  const controller = new GamepadController({
    navigatorRef: { getGamepads: () => pads },
    eventTarget: events,
    onAction: action => actions.push(action),
    onInputMethod: method => methods.push(method),
    onDisconnect: info => disconnects.push(info),
    onStatusChange: info => statuses.push(info)
  });

  const first = makePad();
  pads = [first];
  controller.updateFrame(1 / 60);
  assert.equal(controller.getInfo().connectedCount, 1);
  assert.equal(controller.getInfo().active, false,
    'a merely connected controller is not claimed before input');

  press(first, 0);
  controller.updateFrame(1 / 60);
  assert.equal(controller.getInfo().active, true,
    'first input claims the first controller');
  assert.equal(controller.current.ready, false,
    'the button that reveals a controller is consumed');
  assert.deepEqual(actions, [], 'the reveal press cannot confirm a menu action');

  release(first, 0);
  controller.updateFrame(1 / 60);
  assert.equal(controller.current.ready, true);
  assert.equal(controller.current.throttle, 0);

  // Xbox A is standard-mapped button 0 and is the Bump & Jump action.
  press(first, 0);
  controller.updateFrame(1 / 60);
  assert.equal(controller.current.jump, true,
    'Xbox A sends a held jump signal after controller discovery');
  assert.equal(actions.filter(item => item.type === 'confirm').length, 1,
    'the A button remains the menu confirm action');
  controller.updateFrame(1 / 60);
  assert.equal(controller.current.jump, true, 'jump remains held while A is held');
  assert.equal(actions.filter(item => item.type === 'confirm').length, 1,
    'a held A button does not repeat the menu confirm edge');
  release(first, 0);
  controller.updateFrame(1 / 60);
  assert.equal(controller.current.jump, false, 'jump releases when A is released');

  first.axes[0] = -0.98;
  press(first, 7, 0.505);
  press(first, 6, 0.505);
  const active = controller.updateFrame(1 / 60);
  approx(active.steering, -1, 1e-8);
  approx(active.throttle, 0.5, 1e-8);
  approx(active.brake, 0.5, 1e-8);

  first.axes[0] = 0;
  release(first, 7);
  release(first, 6);
  press(first, 9);
  controller.updateFrame(1 / 60);
  assert.equal(actions.filter(item => item.type === 'pause').length, 1);
  controller.updateFrame(1 / 60);
  assert.equal(actions.filter(item => item.type === 'pause').length, 1,
    'pause is edge-triggered and fires once per press');
  release(first, 9);
  controller.updateFrame(1 / 60);
  press(first, 9);
  controller.updateFrame(1 / 60);
  assert.equal(actions.filter(item => item.type === 'pause').length, 2);

  const second = makePad(1, 'standard', 'Logitech Gamepad F710');
  press(second, 0);
  pads = [first, second];
  controller.updateFrame(1 / 60);
  assert.equal(controller.getInfo().id, first.id,
    'other connected controllers are ignored while the active pad remains connected');

  pads = [second];
  controller.updateFrame(1 / 60);
  assert.equal(disconnects.length, 1);
  assert.equal(controller.getInfo().id, second.id,
    'the next controller may claim input after the active controller disconnects');
  assert.equal(controller.current.ready, false,
    'input already held by the newly active controller is gated until neutral');
  assert.equal(controller.current.throttle, 0);
  assert.equal(controller.current.brake, 0);
  assert.equal(controller.current.steering, 0);
  assert.ok(methods.includes('controller'));
  assert.ok(statuses.length > 0);
}

function checkDpadAndUnknownMapping() {
  const events = new FakeTarget();
  const pad = makePad();
  let pads = [pad];
  const controller = new GamepadController({
    navigatorRef: { getGamepads: () => pads },
    eventTarget: events
  });
  press(pad, 0);
  controller.updateFrame(1 / 60);
  release(pad, 0);
  controller.updateFrame(1 / 60);
  press(pad, 14);
  const digital = controller.updateFrame(0.2);
  assert.equal(digital.steering, -1,
    'D-pad steering ramps to full lock over the configured interval');

  const unknown = makePad(2, '', 'Unlisted USB controller');
  press(unknown, 0);
  pads = [unknown];
  const other = new GamepadController({
    navigatorRef: { getGamepads: () => pads },
    eventTarget: events
  });
  other.updateFrame(1 / 60);
  assert.equal(other.current.needsSetup, true,
    'a non-standard controller is detected without assuming standard button indices');
  assert.equal(other.current.throttle, 0);
}

function checkDisconnectPollingWithoutEvent() {
  const events = new FakeTarget();
  const pad = makePad();
  let pads = [pad];
  let disconnected = 0;
  const controller = new GamepadController({
    navigatorRef: { getGamepads: () => pads },
    eventTarget: events,
    onDisconnect: () => { disconnected++; }
  });
  events.dispatch('gamepadconnected', { gamepad: pad });
  controller.updateFrame(1 / 60);
  let diagnostics = controller.getDiagnostics();
  assert.equal(diagnostics.connectedCount, 1);
  assert.equal(diagnostics.pads[0].id, pad.id);
  assert.equal(diagnostics.pads[0].mapping, 'standard');
  assert.equal(diagnostics.lastEvent.type, 'gamepadconnected');
  press(pad, 0);
  controller.updateFrame(1 / 60);
  assert.equal(controller.getInfo().active, true);

  // Simulate a browser that omits gamepaddisconnected. Polling still has to
  // clear the active device and its connection count on the next frame.
  pads = [];
  controller.updateFrame(1 / 60);
  assert.equal(controller.getInfo().active, false);
  assert.equal(controller.getInfo().connectedCount, 0);
  diagnostics = controller.getDiagnostics();
  assert.equal(diagnostics.pads.length, 0);
  assert.equal(diagnostics.pollError, null);
  assert.equal(controller.current.throttle, 0);
  assert.equal(controller.current.brake, 0);
  assert.equal(controller.current.steering, 0);
  assert.equal(disconnected, 1);
}


function checkPollFailureDiagnostics() {
  const events = new FakeTarget();
  const controller = new GamepadController({
    navigatorRef: {
      getGamepads() {
        const error = new Error('Gamepad access blocked by policy');
        error.name = 'SecurityError';
        throw error;
      }
    },
    eventTarget: events
  });
  controller.updateFrame(1 / 60);
  const diagnostics = controller.getDiagnostics();
  assert.equal(diagnostics.supported, true,
    'a present API remains distinct from a failed API read');
  assert.equal(diagnostics.connectedCount, 0);
  assert.equal(diagnostics.pollError.name, 'SecurityError');
  assert.match(diagnostics.pollError.message, /blocked by policy/);
}

checkCalibration();
checkPollFailureDiagnostics();
checkStandardControllerLifecycle();
checkDpadAndUnknownMapping();
checkDisconnectPollingWithoutEvent();
console.log('Gamepad controller checks passed: calibration, reveal gating, analog controls, D-pad ramp, menu edge actions, single-pad ownership, disconnect and unknown mappings.');
