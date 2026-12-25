export const MENU_CONTROL_SELECTOR = [
  'button:not(:disabled)',
  'select:not(:disabled)',
  'input[type="checkbox"]:not(:disabled)',
  'input[type="radio"]:not(:disabled)',
  '[tabindex]:not([tabindex="-1"])'
].join(', ');

function isVisibleControl(element) {
  if (!element || element.disabled) return false;
  if (element.closest?.('.hidden')) return false;
  return typeof element.getClientRects !== 'function' || element.getClientRects().length > 0;
}

export function getMenuControls(screen) {
  if (!screen?.querySelectorAll) return [];
  return [...screen.querySelectorAll(MENU_CONTROL_SELECTOR)].filter(isVisibleControl);
}

export function moveMenuFocus(screen, direction, activeElement = globalThis.document?.activeElement) {
  const controls = getMenuControls(screen);
  if (!controls.length) return null;

  if (activeElement?.tagName === 'SELECT' &&
      (direction === 'left' || direction === 'right') &&
      activeElement.options?.length) {
    const delta = direction === 'right' ? 1 : -1;
    activeElement.selectedIndex =
      (activeElement.selectedIndex + delta + activeElement.options.length) %
      activeElement.options.length;
    const EventConstructor = activeElement.ownerDocument?.defaultView?.Event || globalThis.Event;
    if (EventConstructor) activeElement.dispatchEvent(new EventConstructor('change', { bubbles: true }));
    return activeElement;
  }

  let index = controls.indexOf(activeElement);
  if (index < 0) index = direction === 'up' || direction === 'left' ? 0 : -1;
  const step = direction === 'up' || direction === 'left' ? -1 : 1;
  const target = controls[(index + step + controls.length) % controls.length];
  target.focus?.({ preventScroll: true });
  return target;
}

export function activateMenuControl(target) {
  if (!target || target.disabled || typeof target.click !== 'function') return false;
  const tag = target.tagName;
  if (tag === 'BUTTON' || tag === 'SELECT' ||
      (tag === 'INPUT' && (target.type === 'checkbox' || target.type === 'radio'))) {
    target.click();
    return true;
  }
  return false;
}

export function isTextEntryTarget(target) {
  if (!target) return false;
  if (target.isContentEditable) return true;
  const tag = target.tagName;
  if (tag === 'TEXTAREA') return true;
  return tag === 'INPUT' && !['checkbox', 'radio', 'button', 'submit', 'reset'].includes(target.type);
}

export function focusFirstControl(screen, activeElement = globalThis.document?.activeElement) {
  const controls = getMenuControls(screen);
  if (!controls.length) return null;
  if (controls.includes(activeElement)) return activeElement;
  controls[0].focus?.({ preventScroll: true });
  return controls[0];
}

export function trapMenuTab(screen, event, activeElement = globalThis.document?.activeElement) {
  if (!screen || event?.key !== 'Tab') return false;
  const controls = getMenuControls(screen);
  if (!controls.length) {
    event.preventDefault();
    screen.focus?.({ preventScroll: true });
    return true;
  }
  const first = controls[0];
  const last = controls[controls.length - 1];
  if (event.shiftKey && (activeElement === first || !screen.contains?.(activeElement))) {
    event.preventDefault();
    last.focus?.({ preventScroll: true });
    return true;
  }
  if (!event.shiftKey && (activeElement === last || !screen.contains?.(activeElement))) {
    event.preventDefault();
    first.focus?.({ preventScroll: true });
    return true;
  }
  return false;
}
