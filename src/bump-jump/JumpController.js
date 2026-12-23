import { CONFIG } from '../config.js';

const clamp = (value, min, max) => Math.max(min, Math.min(max, value));

export class BumpJumpController {
  constructor(config = CONFIG.BUMP_JUMP.JUMP) {
    this.config = config;
    this.reset();
  }

  reset() {
    this.airborne = false;
    this.elapsed = 0;
    this.cooldownRemaining = 0;
    this.forwardSpeed = 0;
    this.height = 0;
    this.jumpHeld = false;
  }

  canJump(speed) {
    return !this.airborne &&
      this.cooldownRemaining <= 1e-8 &&
      Number.isFinite(speed) &&
      speed >= this.config.MIN_SPEED;
  }

  update(dt, speed, jumpHeld = false) {
    const safeDt = Number.isFinite(dt) ? Math.max(0, dt) : 0;
    this.cooldownRemaining = Math.max(0, this.cooldownRemaining - safeDt);

    const held = !!jumpHeld;
    const pressed = held && !this.jumpHeld;
    this.jumpHeld = held;

    let launched = false;
    if (pressed && this.canJump(speed)) {
      this.airborne = true;
      this.elapsed = 0;
      this.forwardSpeed = speed;
      launched = true;
    }

    const inAir = this.airborne;
    let preserveSpeed = null;
    if (inAir) {
      this.elapsed = Math.min(this.config.DURATION_SECONDS, this.elapsed + safeDt);
      const progress = clamp(this.elapsed / this.config.DURATION_SECONDS, 0, 1);
      this.height = 4 * this.config.MAX_HEIGHT * progress * (1 - progress);
      preserveSpeed = this.forwardSpeed;

      if (this.elapsed >= this.config.DURATION_SECONDS - 1e-8) {
        this.airborne = false;
        this.elapsed = 0;
        this.height = 0;
        this.cooldownRemaining = this.config.COOLDOWN_SECONDS;
        this.forwardSpeed = 0;
      }
    } else {
      this.height = 0;
    }

    return {
      launched,
      inAir,
      airborne: this.airborne,
      height: this.height,
      preserveSpeed,
      cooldownRemaining: this.cooldownRemaining,
      ready: this.canJump(speed)
    };
  }
}
