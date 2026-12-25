const MODE_INTRO_MESSAGES = Object.freeze({
  ELIMINATION_CUP: 'PLACE HIGH IN EACH HEAT TO BUILD YOUR CUP SCORE.',
  ENDLESS: 'SURVIVE AS LONG AS YOU CAN. MILE MARKERS ADD TIME.'
});

function resolveStorage(storage) {
  if (storage !== undefined) return storage;
  try { return globalThis.localStorage; } catch { return null; }
}

export function consumeModeIntro(mode, storage = undefined) {
  const message = MODE_INTRO_MESSAGES[mode];
  if (!message) return '';
  const target = resolveStorage(storage);
  const key = 'neon-run-mode-intro-' + mode.toLowerCase() + '-v1';
  try {
    if (target?.getItem(key) === 'seen') return '';
  } catch {}
  try { target?.setItem(key, 'seen'); } catch {}
  return message;
}

const BUMP_JUMP_TUTORIAL_KEY = 'neon-run-bump-jump-tutorial-v1';
const BUMP_JUMP_TUTORIAL_STEPS = Object.freeze([
  Object.freeze({
    id: 'bump',
    tag: 'BUMP',
    copy: 'SIDE-SWIPE RIVALS TO KNOCK THEM AWAY.'
  }),
  Object.freeze({
    id: 'semi',
    tag: 'SEMI',
    copy: "NEVER HIT A SEMI'S REAR BUMPER."
  }),
  Object.freeze({
    id: 'jump',
    tag: 'JUMP',
    copy: 'WATCH FOR ROAD WARNINGS. TAP JUMP TO CLEAR DEBRIS.'
  })
]);

// A short, contextual first-mile sequence. Completion is saved only after the
// player actually completes the first mile; an early crash does not skip teaching.
export class FirstMileTutorial {
  constructor(storage = undefined) {
    this.storage = resolveStorage(storage);
    this.reset();
  }

  reset() {
    this.completed = false;
    try {
      this.completed = this.storage?.getItem(BUMP_JUMP_TUTORIAL_KEY) === 'complete';
    } catch {}
    this.step = 0;
    this.elapsed = 0;
    this.jumpUsed = false;
  }

  complete() {
    this.completed = true;
    try { this.storage?.setItem(BUMP_JUMP_TUTORIAL_KEY, 'complete'); } catch {}
  }

  update({
    dt = 0,
    distance = 0,
    mileUnits,
    semiAhead = false,
    debrisCue = false,
    jumpLaunched = false
  } = {}) {
    if (this.completed) return null;
    if (Number.isFinite(mileUnits) && distance >= mileUnits) {
      this.complete();
      return null;
    }

    if (jumpLaunched) this.jumpUsed = true;
    if (this.step >= BUMP_JUMP_TUTORIAL_STEPS.length) return null;

    this.elapsed += Math.max(0, Number(dt) || 0);

    if (this.step === 0 && this.elapsed >= 1.8 &&
        (semiAhead || this.elapsed >= 2.4)) {
      this.step++;
      this.elapsed = 0;
    } else if (this.step === 1 && this.elapsed >= 1.0 &&
        (debrisCue || this.elapsed >= 2.2)) {
      this.step++;
      this.elapsed = 0;
    } else if (this.step === 2 &&
        (this.jumpUsed || this.elapsed >= 3.2)) {
      this.step++;
      this.elapsed = 0;
    }

    const current = BUMP_JUMP_TUTORIAL_STEPS[this.step];
    return current ? { ...current, index: this.step + 1, total: BUMP_JUMP_TUTORIAL_STEPS.length } : null;
  }
}
