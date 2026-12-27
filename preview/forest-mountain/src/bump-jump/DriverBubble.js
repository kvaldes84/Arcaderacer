import * as THREE from '../../vendor/three.module.js';

export const DRIVER_BUBBLE_LINES = Object.freeze({
  BUMP: Object.freeze([
    'Cute.',
    'Bold move. Wrong car.',
    'That all you got?',
    'You just made this interesting.',
    'I felt nothing.',
    "That's my good fender. Now it's personal.",
    'Hope you like walking home.',
    "I've got a wrench in the back with your name on it.",
    'Cheap shot. I keep a list.',
    "Watch the paint. It's all I own."
  ]),
  DESTROY: Object.freeze([
    'Gone. Just like that.',
    "Shouldn't have crowded the lane.",
    'Next.',
    "Didn't even break a sweat.",
    "Nothing personal. It's just traffic.",
    "Scrapyard's got a new guest.",
    "Tow truck's eating good tonight.",
    'Somebody grab a broom.',
    'Hope he packed a spare.',
    'That one\'s going in the stories I tell at the diner.'
  ]),
  MILE: Object.freeze([
    'Another mile down. Still rolling.',
    'Still cruising.',
    'The road keeps asking. I keep answering.',
    'Pace is fine. Vibes are better.',
    'Miles look good on me.',
    "Odometer's spinning like a slot machine. Jackpot.",
    "Gas station coffee and a clear road. Don't need more.",
    'Road dust in my teeth. Tastes like freedom.',
    "Another mile of road that didn't break me.",
    "Boots on the gas. Hands on the wheel. That's the whole plan."
  ])
});

const PRIORITY = Object.freeze({ BUMP: 1, DESTROY: 2, MILE: 3 });
const STORAGE_PREFIX = 'neon-run-bump-jump-driver-bubble-';
const ENTRANCE_MS = 250;
const HOLD_MS = 3000;
const EXIT_MS = 150;
const NEXT_GAP_MS = 2000;
const DESTROY_WAIT_MS = 3000;
const BUMP_COOLDOWN_MS = 10000;

export class DriverBubbleController {
  constructor(container = null, options = {}) {
    this.storage = options.storage ?? (() => {
      try { return globalThis.localStorage; } catch { return null; }
    })();
    this.random = options.random || Math.random;
    this.anchor = new THREE.Vector3(-1.12, 1.22, 0.2);
    this.element = null;
    this.textElement = null;
    if (container && typeof document !== 'undefined') {
      this.element = document.createElement('div');
      this.element.id = 'bump-jump-driver-bubble';
      this.element.className = 'driver-bubble hidden';
      this.element.setAttribute('role', 'status');
      this.element.setAttribute('aria-live', 'polite');
      this.element.setAttribute('aria-atomic', 'true');
      this.textElement = document.createElement('span');
      this.textElement.className = 'driver-bubble-text';
      this.element.append(this.textElement);
      container.append(this.element);
    }
    this.bags = Object.create(null);
    for (const scenario of Object.keys(DRIVER_BUBBLE_LINES)) this.bags[scenario] = this.loadBag(scenario);
    this.resetRun();
  }

  loadBag(scenario) {
    try {
      const saved = JSON.parse(this.storage?.getItem(STORAGE_PREFIX + scenario) || 'null');
      if (saved && Array.isArray(saved.remaining) &&
          saved.remaining.every(line => DRIVER_BUBBLE_LINES[scenario].includes(line)) &&
          (saved.lastLine === null || DRIVER_BUBBLE_LINES[scenario].includes(saved.lastLine))) {
        return { remaining: saved.remaining.slice(), lastLine: saved.lastLine };
      }
    } catch {}
    return { remaining: [], lastLine: null };
  }

  saveBag(scenario) {
    try {
      this.storage?.setItem(STORAGE_PREFIX + scenario, JSON.stringify(this.bags[scenario]));
    } catch {}
  }

  refillBag(scenario) {
    const bag = this.bags[scenario];
    const lines = DRIVER_BUBBLE_LINES[scenario].slice();
    for (let i = lines.length - 1; i > 0; i--) {
      const j = Math.floor(this.random() * (i + 1));
      [lines[i], lines[j]] = [lines[j], lines[i]];
    }
    if (bag.lastLine && lines[0] === bag.lastLine) {
      const swapIndex = lines.findIndex((line, index) => index > 0 && line !== bag.lastLine);
      if (swapIndex > 0) [lines[0], lines[swapIndex]] = [lines[swapIndex], lines[0]];
    }
    bag.remaining = lines;
  }

  takeLine(scenario) {
    const bag = this.bags[scenario];
    if (!bag.remaining.length) this.refillBag(scenario);
    const line = bag.remaining.shift();
    bag.lastLine = line;
    this.saveBag(scenario);
    return line;
  }

  resetRun() {
    this.current = null;
    this.interruptNext = null;
    this.pendingDestroy = null;
    this.lastBubbleEndAt = -Infinity;
    this.lastBumpEndAt = -Infinity;
    this.bumpNpcCount = 0;
    this.destroyedNpcCount = 0;
    this.nextMile = 3;
    this.hideElement();
  }

  hideElement() {
    if (!this.element) return;
    this.element.className = 'driver-bubble hidden';
    this.element.hidden = true;
    this.element.setAttribute('aria-hidden', 'true');
  }

  showElement(scenario, line) {
    if (!this.element) return;
    this.element.hidden = false;
    this.element.setAttribute('aria-hidden', 'false');
    this.element.dataset.scenario = scenario.toLowerCase();
    this.textElement.textContent = line;
    this.element.className = 'driver-bubble is-entering';
  }

  startBubble(scenario, now) {
    const line = this.takeLine(scenario);
    this.current = {
      scenario, line, startAt: now,
      exitAt: null, finishAt: now + ENTRANCE_MS + HOLD_MS + EXIT_MS
    };
    this.showElement(scenario, line);
  }

  beginExit(now) {
    if (!this.current || this.current.exitAt !== null) return;
    this.current.exitAt = now;
    this.current.finishAt = now + EXIT_MS;
    if (this.element) {
      this.element.classList.remove('is-entering');
      this.element.classList.add('is-exiting');
    }
  }

  recordNpcBump(npc, now) {
    if (!npc || npc.bumpJumpBubbleBumpCounted) return false;
    npc.bumpJumpBubbleBumpCounted = true;
    this.bumpNpcCount++;
    if ((this.bumpNpcCount - 1) % 3 !== 0) return false;
    return this.request('BUMP', now);
  }

  recordNpcDestruction(npc, now) {
    if (!npc || !npc.bumpJumpDestroyed || npc.bumpJumpBubbleDestroyCounted) return false;
    npc.bumpJumpBubbleDestroyCounted = true;
    this.destroyedNpcCount++;
    if (this.destroyedNpcCount % 3 !== 0) return false;
    return this.request('DESTROY', now);
  }

  checkMileMarkers(distance, unitsPerMile, now) {
    let passed = 0;
    while (distance >= this.nextMile * unitsPerMile) {
      this.request('MILE', now);
      this.nextMile += 3;
      passed++;
    }
    return passed;
  }

  request(scenario, now) {
    if (!PRIORITY[scenario]) return false;
    this.advance(now);
    const current = this.current;

    if (scenario === 'BUMP') {
      if (current || this.pendingDestroy) return false;
      if (now - this.lastBubbleEndAt < NEXT_GAP_MS ||
          now - this.lastBumpEndAt < BUMP_COOLDOWN_MS) return false;
      this.startBubble(scenario, now);
      return true;
    }

    if (scenario === 'DESTROY') {
      if (current?.scenario === 'MILE') {
        if (this.pendingDestroy) return false;
        const mileEnd = current.finishAt;
        const eligibleAt = mileEnd + NEXT_GAP_MS;
        if (eligibleAt > now + DESTROY_WAIT_MS) return false;
        this.pendingDestroy = { eligibleAt, deadline: now + DESTROY_WAIT_MS };
        return true;
      }
      if (current?.scenario === 'BUMP') {
        if (current.exitAt === null) this.beginExit(now);
        if (!this.interruptNext || PRIORITY[this.interruptNext] < PRIORITY.DESTROY) {
          this.interruptNext = 'DESTROY';
        }
        return true;
      }
      if (current) return false;
      if (this.pendingDestroy) return false;
      if (now - this.lastBubbleEndAt < NEXT_GAP_MS) return false;
      this.startBubble(scenario, now);
      return true;
    }

    // MILE is the highest-priority event and never waits for the inter-bubble gap.
    if (current?.scenario === 'MILE') return false;
    this.pendingDestroy = null;
    if (current) {
      if (current.exitAt === null) this.beginExit(now);
      if (!this.interruptNext || PRIORITY[this.interruptNext] < PRIORITY.MILE) {
        this.interruptNext = 'MILE';
      }
      return true;
    }
    this.startBubble('MILE', now);
    return true;
  }

  advance(now) {
    if (this.current) {
      if (this.current.exitAt === null && now >= this.current.startAt + ENTRANCE_MS + HOLD_MS) {
        const naturalFinish = this.current.startAt + ENTRANCE_MS + HOLD_MS + EXIT_MS;
        if (now >= naturalFinish) {
          this.current.exitAt = naturalFinish - EXIT_MS;
          this.current.finishAt = naturalFinish;
        } else {
          this.beginExit(now);
        }
      }
      if (this.current && now >= this.current.finishAt) {
        const ended = this.current;
        this.lastBubbleEndAt = ended.finishAt;
        if (ended.scenario === 'BUMP') this.lastBumpEndAt = ended.finishAt;
        this.current = null;
        this.hideElement();
        const next = this.interruptNext;
        this.interruptNext = null;
        if (next) this.startBubble(next, Math.max(ended.finishAt, now));
      }
    }

    if (!this.current && this.pendingDestroy) {
      if (now > this.pendingDestroy.deadline) {
        this.pendingDestroy = null;
      } else if (now >= this.pendingDestroy.eligibleAt &&
          now - this.lastBubbleEndAt >= NEXT_GAP_MS) {
        this.pendingDestroy = null;
        this.startBubble('DESTROY', now);
      }
    }
  }

  updateRealTime(now, game) {
    if (game?.activeMode !== 'BUMP_JUMP' ||
        (game.mode !== 'running' && game.mode !== 'paused')) {
      if (this.current || this.pendingDestroy) this.resetRun();
      return;
    }
    this.advance(now);
    this.updateAnchor(game.player, game.camera, window.innerWidth, window.innerHeight);
  }

  updateAnchor(player, camera, width, height) {
    if (!this.element || !this.current || !player?.visible || !camera) return;
    camera.updateMatrixWorld(true);
    const anchor = player.userData?.driverWindowAnchor || this.anchor;
    const point = player.localToWorld(anchor.clone()).project(camera);
    if (point.z < -1 || point.z > 1) {
      this.element.style.visibility = 'hidden';
      return;
    }
    this.element.style.visibility = 'visible';
    const x = Math.max(14, Math.min(width - 14, (point.x * 0.5 + 0.5) * width));
    const y = Math.max(24, Math.min(height - 18, (-point.y * 0.5 + 0.5) * height));
    const bubbleWidth = this.element.offsetWidth || 0;
    const left = Math.max(12, Math.min(width - bubbleWidth - 12, x - 18));
    this.element.style.left = left + 'px';
    this.element.style.top = (y - 8) + 'px';
  }

  clear() {
    this.resetRun();
  }
}

export const DRIVER_BUBBLE_TIMING = Object.freeze({
  entranceMs: ENTRANCE_MS,
  holdMs: HOLD_MS,
  exitMs: EXIT_MS,
  gapMs: NEXT_GAP_MS,
  bumpCooldownMs: BUMP_COOLDOWN_MS,
  destroyWaitMs: DESTROY_WAIT_MS
});
