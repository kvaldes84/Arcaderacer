import { CONFIG } from '../config.js';

const clamp = (value, min, max) => Math.max(min, Math.min(max, value));
const smoothstep = value => {
  const t = clamp(value, 0, 1);
  return t * t * (3 - 2 * t);
};
const radians = degrees => degrees * Math.PI / 180;
const lerp = (a, b, t) => a + (b - a) * t;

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
    let phase = 'ground';
    let phaseProgress = 0;
    let pose = null;
    let camera = null;

    if (inAir) {
      this.elapsed = Math.min(this.config.DURATION_SECONDS, this.elapsed + safeDt);
      const c = this.config;
      const squashEnd = c.GROUND_SQUASH_SECONDS;
      const riseEnd = squashEnd + c.RISE_SECONDS;
      const apexEnd = riseEnd + c.APEX_HOLD_SECONDS;
      const tipEnd = apexEnd + c.TIP_OVER_SECONDS;
      const fallEnd = tipEnd + c.FALL_SECONDS;
      const elapsed = this.elapsed;

      let height = 0;
      let bodyOffsetY = 0;
      let bodyScaleX = 1;
      let bodyScaleY = 1;
      let bodyPitch = 0;
      let bodyRoll = 0;
      let wheelScaleY = 1;
      let wheelSpinMultiplier = 1;

      if (elapsed < squashEnd) {
        phase = 'squash';
        phaseProgress = clamp(elapsed / squashEnd, 0, 1);
        const squash = smoothstep(phaseProgress);
        bodyOffsetY = -c.GROUND_SQUASH_DROP * squash;
        bodyScaleY = lerp(1, c.GROUND_SQUASH_BODY_SCALE, squash);
        wheelScaleY = lerp(1, c.GROUND_SQUASH_TIRE_SCALE, squash);
      } else if (elapsed < riseEnd) {
        phase = 'rise';
        const riseElapsed = elapsed - squashEnd;
        const riseProgress = clamp(riseElapsed / c.RISE_SECONDS, 0, 1);
        phaseProgress = riseProgress;

        // This exponent makes the car pass 24 ft at 0.12 s into the 0.34 s rise,
        // with maximum vertical velocity immediately after the launch begins.
        const timeFraction = clamp(c.RISE_TO_24_SECONDS / c.RISE_SECONDS, 0.001, 0.999);
        const exponent = Math.log(1 - (24 / 30)) / Math.log(1 - timeFraction);
        const heightFraction = 1 - Math.pow(1 - riseProgress, exponent);
        height = c.MAX_HEIGHT * clamp(heightFraction, 0, 1);

        const stretchProgress = smoothstep(
          (riseElapsed - c.LAUNCH_STRETCH_HOLD_SECONDS) /
          Math.max(0.001, c.RISE_SECONDS - c.LAUNCH_STRETCH_HOLD_SECONDS)
        );
        bodyScaleY = lerp(c.LAUNCH_STRETCH_SCALE, c.APEX_STRETCH_SCALE, stretchProgress);
        bodyScaleX = lerp(c.LAUNCH_WIDTH_SCALE, 0.98, stretchProgress);

        // Negative X rotation points the nose upward (the model faces +Z).
        bodyPitch = -radians(c.LAUNCH_PITCH_DEGREES) *
          (1 - smoothstep(riseProgress / 0.70));
        wheelSpinMultiplier = 1 - (1 - c.APEX_WHEEL_SPIN_FRACTION) *
          smoothstep(riseElapsed / c.WHEEL_SPINDOWN_SECONDS);
      } else if (elapsed < apexEnd) {
        phase = 'apex';
        phaseProgress = clamp((elapsed - riseEnd) / c.APEX_HOLD_SECONDS, 0, 1);
        height = c.MAX_HEIGHT;
        bodyScaleX = 0.98;
        bodyScaleY = c.APEX_STRETCH_SCALE;
        // The root stays exactly at 30 ft. Only a small chassis settle and body sway remain.
        bodyOffsetY = 0.025 * (1 - smoothstep(phaseProgress / 0.18));
        bodyPitch = radians(0.65) * Math.sin(phaseProgress * Math.PI * 2);
        bodyRoll = radians(c.APEX_BODY_SWAY_DEGREES) *
          Math.sin(phaseProgress * Math.PI * 1.5);
        wheelSpinMultiplier = c.APEX_WHEEL_SPIN_FRACTION;
      } else if (elapsed < tipEnd) {
        phase = 'tip-over';
        phaseProgress = clamp((elapsed - apexEnd) / c.TIP_OVER_SECONDS, 0, 1);
        height = c.MAX_HEIGHT;
        bodyScaleX = 0.98;
        bodyScaleY = c.APEX_STRETCH_SCALE;
        bodyPitch = radians(c.TIP_OVER_PITCH_DEGREES) * smoothstep(phaseProgress);
        wheelSpinMultiplier = c.APEX_WHEEL_SPIN_FRACTION;
      } else if (elapsed < fallEnd) {
        phase = 'fall';
        phaseProgress = clamp((elapsed - tipEnd) / c.FALL_SECONDS, 0, 1);
        height = c.MAX_HEIGHT * (1 - phaseProgress * phaseProgress);
        bodyScaleX = 0.98;
        bodyScaleY = c.APEX_STRETCH_SCALE;
        // Keep the nose down, easing from the brief 20-degree tip to a stable 14-degree fall.
        const pitchSettle = smoothstep(phaseProgress / 0.16);
        bodyPitch = radians(lerp(c.TIP_OVER_PITCH_DEGREES, c.FALL_PITCH_DEGREES, pitchSettle));
        wheelSpinMultiplier = c.APEX_WHEEL_SPIN_FRACTION;
      } else {
        phase = 'arrival';
        phaseProgress = clamp(
          (elapsed - fallEnd) / c.ARRIVAL_SETTLE_SECONDS, 0, 1
        );
        const settle = smoothstep(phaseProgress);
        height = 0;
        bodyOffsetY = -c.ARRIVAL_COMPRESSION * (1 - settle);
        bodyScaleY = lerp(c.ARRIVAL_BODY_SCALE, 1, settle);
        wheelScaleY = lerp(c.ARRIVAL_TIRE_SCALE, 1, settle);
        bodyPitch = radians(c.FALL_PITCH_DEGREES) * (1 - settle);
        wheelSpinMultiplier = lerp(c.APEX_WHEEL_SPIN_FRACTION, 1, settle);
      }

      const heightRatio = clamp(height / c.MAX_HEIGHT, 0, 1);
      const presentation = CONFIG.BUMP_JUMP.PRESENTATION;
      let shakeX = 0;
      let shakeY = 0;
      if (phase === 'rise') {
        const riseElapsed = elapsed - squashEnd;
        const launchEnvelope = 1 - smoothstep(riseElapsed / 0.18);
        const frequency = presentation.CAMERA_SHAKE_FREQUENCY;
        shakeX = presentation.CAMERA_TAKEOFF_SHAKE *
          launchEnvelope * Math.sin(riseElapsed * frequency);
        shakeY = presentation.CAMERA_TAKEOFF_SHAKE * 0.55 *
          launchEnvelope * Math.sin(riseElapsed * frequency * 1.19);
      } else if (phase === 'arrival') {
        const landingEnvelope = 1 - smoothstep(phaseProgress);
        const landingTime = phaseProgress * c.ARRIVAL_SETTLE_SECONDS;
        const frequency = presentation.CAMERA_SHAKE_FREQUENCY;
        shakeX = presentation.CAMERA_LANDING_SHAKE *
          landingEnvelope * Math.sin(landingTime * frequency);
        shakeY = presentation.CAMERA_LANDING_SHAKE * 0.42 *
          landingEnvelope * Math.sin(landingTime * frequency * 1.13);
      }

      pose = {
        bodyOffsetY, bodyScaleX, bodyScaleY,
        bodyPitch, bodyRoll, wheelScaleY, wheelSpinMultiplier,
        height, heightRatio
      };
      camera = {
        heightFollow: height * presentation.CAMERA_AIR_HEIGHT_FOLLOW,
        pullback: presentation.CAMERA_AIR_PULLBACK * heightRatio,
        fovBoost: presentation.CAMERA_AIR_FOV_BOOST * heightRatio,
        shakeX, shakeY
      };
      this.height = height;
      preserveSpeed = this.forwardSpeed;

      if (elapsed >= c.DURATION_SECONDS - 1e-8) {
        this.airborne = false;
        this.elapsed = 0;
        this.height = 0;
        this.cooldownRemaining = c.COOLDOWN_SECONDS;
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
      ready: this.canJump(speed),
      phase,
      phaseProgress,
      pose,
      camera: inAir ? camera : null
    };
  }
}
