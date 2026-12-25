import assert from 'node:assert/strict';
import {
  getMenuControls, moveMenuFocus, activateMenuControl,
  isTextEntryTarget, focusFirstControl, trapMenuTab
} from '../src/ui/Navigation.js';

function control(tagName, options = {}) {
  const element = {
    tagName,
    type: options.type || '',
    disabled: !!options.disabled,
    hidden: !!options.hidden,
    options: options.options || [],
    selectedIndex: options.selectedIndex || 0,
    focused: false,
    clicked: 0,
    changed: 0,
    ownerDocument: { defaultView: { Event: class { constructor(type) { this.type = type; } } } },
    getClientRects: () => options.hidden ? [] : [{}],
    closest: selector => selector === '.hidden' && options.hidden ? {} : null,
    focus() { this.focused = true; },
    click() { this.clicked++; },
    dispatchEvent(event) { if (event.type === 'change') this.changed++; },
    matches(selector) {
      return selector.includes('input') && this.tagName === 'INPUT' ||
        selector.includes('textarea') && this.tagName === 'TEXTAREA';
    }
  };
  return element;
}

function screenWith(elements) {
  return {
    querySelectorAll: () => elements,
    contains: element => elements.includes(element)
  };
}

const first = control('BUTTON');
const second = control('INPUT', { type: 'checkbox' });
const third = control('SELECT', { options: [{}, {}, {}] });
const hidden = control('BUTTON', { hidden: true });
const disabled = control('BUTTON', { disabled: true });
const screen = screenWith([first, second, third, hidden, disabled]);

assert.deepEqual(getMenuControls(screen), [first, second, third],
  'visible buttons, selects and checkboxes are focusable; hidden and disabled controls are excluded');
assert.equal(focusFirstControl(screen), first);
assert.equal(moveMenuFocus(screen, 'down', first), second);
assert.equal(second.focused, true, 'checkbox receives programmatic focus');
assert.equal(activateMenuControl(second), true);
assert.equal(second.clicked, 1, 'gamepad confirmation can toggle a checkbox');
assert.equal(moveMenuFocus(screen, 'down', second), third);
assert.equal(moveMenuFocus(screen, 'down', third), first,
  'menu focus wraps from the final control to the first');
assert.equal(moveMenuFocus(screen, 'up', first), third,
  'menu focus wraps in the reverse direction');
assert.equal(moveMenuFocus(screen, 'right', third), third);
assert.equal(third.selectedIndex, 1, 'horizontal navigation changes a focused select');
assert.equal(third.changed, 1, 'select changes dispatch the normal change event');
assert.equal(activateMenuControl(control('BUTTON', { disabled: true })), false);
assert.equal(isTextEntryTarget({ tagName: 'INPUT', type: 'text' }), true);
assert.equal(isTextEntryTarget({ tagName: 'INPUT', type: 'checkbox' }), false);
assert.equal(isTextEntryTarget({ tagName: 'TEXTAREA' }), true);
assert.equal(isTextEntryTarget({ tagName: 'BUTTON' }), false);

let prevented = false;
const tabEvent = { key: 'Tab', shiftKey: false, preventDefault() { prevented = true; } };
assert.equal(trapMenuTab(screen, tabEvent, third), true);
assert.equal(prevented, true);
assert.equal(first.focused, true, 'Tab from the last control wraps to the first');

console.log('Navigation checks passed: focusable settings, hidden/disabled filtering, wraparound, select changes, checkbox activation, text-entry detection and dialog tab trapping.');
