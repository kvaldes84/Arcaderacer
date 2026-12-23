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
      const launchEnd = this.config.LAUNCH_SECONDS;
      const hangEnd = launchEnd + this.config.HANG_SECONDS;
      if (this.elapsed <= launchEnd) {
        // A steep cubic ease-out creates a forceful initial launch, then
        // quickly settles into the suspended part of the jump.
        const launchProgress = clamp(this.elapsed / launchEnd, 0, 1);
        this.height = this.config.MAX_HEIGHT *
          (1 - Math.pow(1 - launchProgress, 3));
      } else if (this.elapsed <= hangEnd) {
        // Hold the car at its apex while the existing vehicle suspension
        // animation continues to provide movement through the chassis.
        this.height = this.config.MAX_HEIGHT;
      } else {
        // Gravity-like quadratic fall: slow at the start, then accelerate
        // toward a decisive landing instead of tracing a symmetric arc.
        const dropProgress = clamp(
          (this.elapsed - hangEnd) / this.config.DROP_SECONDS, 0, 1
        );
        this.height = this.config.MAX_HEIGHT * (1 - dropProgress * dropProgress);
      }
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
