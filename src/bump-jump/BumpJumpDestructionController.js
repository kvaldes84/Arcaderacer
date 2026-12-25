import { disposeTrafficVehicleInstance } from '../vehicles.js';
import { getBumpJumpDestructionProfile } from './DestructionProfiles.js';

const clamp = (value, min, max) => Math.max(min, Math.min(max, value));

/**
 * Owns the visual lifetime of Bump & Jump vehicles after gameplay has
 * authoritatively marked them destroyed. It does not decide whether a vehicle
 * is destroyed and does not add collision or damage behavior.
 */
export class BumpJumpDestructionController {
  constructor(scene, { maxActiveWrecks = 8 } = {}) {
    this.scene = scene;
    this.maxActiveWrecks = Math.max(1, Math.floor(maxActiveWrecks));
    this.active = [];
    this.free = [];
  }

  capture(vehicle, cause = vehicle?.bumpJumpDestructionCause || 'unknown') {
    if (!vehicle || vehicle.bumpJumpDestructionCaptured) return false;
    vehicle.bumpJumpDestructionCaptured = true;

    // Semi destruction presentation is restricted to the existing debris
    // hazard outcome. Stomps and other collision paths cannot activate it.
    if (vehicle.vehicleType === 'semi' && cause !== 'debris-hazard') return false;

    const model = vehicle.model;
    if (!model || !model.userData) return false;

    if (this.active.length >= this.maxActiveWrecks) this.releaseAt(0);

    const profile = getBumpJumpDestructionProfile(vehicle.vehicleType);
    const side = Math.sign(
      vehicle.physics?.lateralVelocity ||
      vehicle.physics?.spin ||
      vehicle.lane ||
      1
    );
    const stomp = cause === 'stomp';
    const wreck = this.free.pop() || {};
    Object.assign(wreck, {
      vehicle,
      model,
      cause,
      elapsed: 0,
      duration: profile.duration,
      baseY: model.position.y,
      baseRotationX: model.rotation.x,
      baseRotationY: model.rotation.y,
      baseRotationZ: model.rotation.z,
      verticalVelocity: profile.lift,
      angularVelocityX: profile.pitchRate * (stomp ? -1 : 1),
      angularVelocityY: clamp((vehicle.physics?.spin || 0) * 0.35, -1.2, 1.2),
      angularVelocityZ: profile.rollRate * side,
      damping: profile.damping
    });

    vehicle.bumpJumpDestructionTransferred = true;
    model.visible = true;
    if (model.userData.shadow) model.userData.shadow.visible = false;
    if (model.userData.jumpTarget) model.userData.jumpTarget.visible = false;
    this.active.push(wreck);
    return true;
  }

  update(dt) {
    const step = clamp(Number.isFinite(dt) ? dt : 0, 0, 0.05);
    if (step <= 0) return;

    for (let i = this.active.length - 1; i >= 0; i--) {
      const wreck = this.active[i];
      wreck.elapsed += step;
      wreck.verticalVelocity -= 9.8 * step;
      wreck.model.position.y += wreck.verticalVelocity * step;

      const floor = wreck.baseY + 0.035;
      if (wreck.model.position.y < floor) {
        wreck.model.position.y = floor;
        if (wreck.verticalVelocity < 0) wreck.verticalVelocity *= -0.2;
        if (Math.abs(wreck.verticalVelocity) < 0.35) wreck.verticalVelocity = 0;
      }

      wreck.angularVelocityX *= Math.exp(-wreck.damping * step);
      wreck.angularVelocityY *= Math.exp(-wreck.damping * step);
      wreck.angularVelocityZ *= Math.exp(-wreck.damping * step);
      wreck.model.rotation.x += wreck.angularVelocityX * step;
      wreck.model.rotation.y += wreck.angularVelocityY * step;
      wreck.model.rotation.z += wreck.angularVelocityZ * step;

      if (wreck.elapsed >= wreck.duration) this.releaseAt(i);
    }
  }

  releaseAt(index) {
    const wreck = this.active[index];
    if (!wreck) return false;
    this.active.splice(index, 1);

    const model = wreck.model;
    if (model) {
      model.visible = false;
      this.scene.remove(model);
      disposeTrafficVehicleInstance(model);
    }
    if (wreck.vehicle) wreck.vehicle.bumpJumpDestructionTransferred = false;

    wreck.vehicle = null;
    wreck.model = null;
    wreck.cause = null;
    this.free.push(wreck);
    return true;
  }

  reset() {
    for (let i = this.active.length - 1; i >= 0; i--) this.releaseAt(i);
  }

  get activeCount() {
    return this.active.length;
  }
}
