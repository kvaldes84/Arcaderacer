import { CONFIG } from '../config.js';

const clamp = (value, min, max) => Math.max(min, Math.min(max, value));
const radians = degrees => degrees * Math.PI / 180;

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
    this.peakReached = false;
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
      this.height = 0;
      this.peakReached = false;
      launched = true;
    }

    const inAir = this.airborne;
    let preserveSpeed = null;
    let phase = 'ground';
    let phaseProgress = 0;
    let progress = 0;
    let pose = null;

    if (inAir) {
      this.elapsed = Math.min(this.config.DURATION_SECONDS, this.elapsed + safeDt);
      progress = clamp(this.elapsed / this.config.DURATION_SECONDS, 0, 1);
      if (progress >= 1 - 1e-8) progress = 1;
      const heightRatio = Math.sin(Math.PI * progress);
      const descending = progress >= 0.5;
      phase = progress >= 1 ? 'arrival' : descending ? 'fall' : 'rise';
      phaseProgress = descending
        ? clamp((progress - 0.5) * 2, 0, 1)
        : clamp(progress * 2, 0, 1);

      const height = this.config.MAX_HEIGHT * heightRatio;
      const pitchWave = Math.sin(Math.PI * 2 * progress);
      // The vehicle's nose rises on ascent and pitches down on descent.
      const bodyPitch = -radians(this.config.MAX_PITCH_DEGREES) * pitchWave;
      const bodyStretch = 1 + 0.075 * heightRatio;
      const wheelSpinMultiplier = 1 - 0.78 * heightRatio;

      pose = {
        bodyOffsetY: 0,
        bodyScaleX: 1 - 0.018 * heightRatio,
        bodyScaleY: bodyStretch,
        bodyPitch,
        bodyRoll: 0,
        wheelScaleY: 1,
        wheelSpinMultiplier,
        height,
        heightRatio
      };
      this.height = height;
      this.peakReached = progress >= 0.5;
      preserveSpeed = this.forwardSpeed;

      if (progress >= 1 - 1e-8) {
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
      heightRatio: pose?.heightRatio ?? 0,
      progress,
      peakReached: this.peakReached,
      forcedDrop: false,
      preserveSpeed,
      cooldownRemaining: this.cooldownRemaining,
      ready: this.canJump(speed),
      phase,
      phaseProgress,
      pose,
      cameraPhase: inAir ? 'JUMP' : 'none',
      phaseDurations: {
        RISE: this.config.RISE_SECONDS,
        FALL: this.config.FALL_SECONDS
      }
    };
  }
}
