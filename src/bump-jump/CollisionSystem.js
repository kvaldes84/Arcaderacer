import { CONFIG } from '../config.js';
const clamp = (v, lo, hi) => Math.max(lo, Math.min(hi, v));
export class BumpJumpCollisionSystem {
  constructor(config = CONFIG.BUMP_JUMP.COLLISIONS) { this.config = config; this.cooldowns = new Map(); }
  reset() { this.cooldowns.clear(); }
  update(dt, player, enemies) {
    for (const [key, remaining] of this.cooldowns) {
      if (remaining <= dt) this.cooldowns.delete(key);
      else this.cooldowns.set(key, remaining - dt);
    }
    const active = enemies.filter(car => car.bumpJumpActive && !car.bumpJumpDestroyed);
    this.resolvePlayerContacts(player, active);
    const ordered = active.slice().sort((a, b) => a.z - b.z);
    for (let i = 0; i < ordered.length; i++) {
      const rear = ordered[i];
      if (rear.vehicleType === 'semi') continue;
      for (let j = i + 1; j < ordered.length; j++) {
        const front = ordered[j];
        if (front.z - rear.z > rear.halfLength + front.halfLength + 1) break;
        if (front.vehicleType !== 'semi') this.resolveVehiclePair(rear, front);
      }
    }
  }
  sweptContact(a, b) {
    const dx0 = (a.prevLane ?? a.lane) - (b.prevLane ?? b.lane);
    const dz0 = (a.prevZ ?? a.z) - (b.prevZ ?? b.z);
    const vx = (a.lane - b.lane) - dx0, vz = (a.z - b.z) - dz0;
    const denom = vx * vx + vz * vz;
    const t = denom > 1e-8 ? clamp(-(dx0 * vx + dz0 * vz) / denom, 0, 1) : 0;
    const dx = dx0 + vx * t, dz = dz0 + vz * t;
    return Math.abs(dx) <= a.halfWidth + b.halfWidth + this.config.CONTACT_MARGIN &&
      Math.abs(dz) <= a.halfLength + b.halfLength + this.config.CONTACT_MARGIN ? { dx, dz } : null;
  }
  cooling(a, b) {
    const key = [a.id, b.id].sort().join('|');
    if (this.cooldowns.has(key)) return true;
    this.cooldowns.set(key, this.config.COOLDOWN_SECONDS);
    return false;
  }
  impulse(vehicle, direction, magnitude) {
    const scale = vehicle.vehicleType === 'box-truck' ? this.config.TRUCK_LATERAL_SCALE : 1;
    vehicle.physics.lateralVelocity = clamp(vehicle.physics.lateralVelocity + direction * magnitude * scale,
      -this.config.MAX_LATERAL_VELOCITY, this.config.MAX_LATERAL_VELOCITY);
  }
  resolvePlayerContacts(player, enemies) {
    for (const enemy of enemies) {
      if (enemy.vehicleType === 'semi') continue;
      const hit = this.sweptContact(player, enemy);
      if (!hit || this.cooling(player, enemy)) continue;
      const side = Math.sign(enemy.lane - player.lane) || Math.sign(enemy.lane) || 1;
      if (Math.abs(hit.dx) > Math.abs(hit.dz)) {
        this.impulse(enemy, side, this.config.SIDE_IMPULSE);
        this.impulse(player, -side, this.config.OPPOSITE_REBOUND);
      } else if (enemy.z >= player.z) {
        player.physics.speed = Math.max(8, player.physics.speed - this.config.FRONT_SPEED_LOSS);
        this.impulse(enemy, side, this.config.OPPOSITE_REBOUND);
      } else {
        player.physics.speed = Math.min(CONFIG.CAR.MAX_SPEED, player.physics.speed + this.config.REAR_SPEED_BOOST);
        this.impulse(enemy, side, this.config.OPPOSITE_REBOUND);
      }
    }
  }
  resolveVehiclePair(rear, front) {
    const hit = this.sweptContact(rear, front);
    if (!hit || this.cooling(rear, front)) return;
    const side = Math.sign(front.lane - rear.lane) || Math.sign(front.lane) || 1;
    if (Math.abs(hit.dx) > Math.abs(hit.dz)) {
      this.impulse(front, side, this.config.SIDE_IMPULSE);
      this.impulse(rear, -side, this.config.OPPOSITE_REBOUND);
      return;
    }
    rear.physics.speed = Math.max(8, rear.physics.speed - this.config.FRONT_SPEED_LOSS);
    front.physics.speed = Math.min(CONFIG.CAR.MAX_SPEED, front.physics.speed + this.config.REAR_SPEED_BOOST);
    this.impulse(front, side, this.config.OPPOSITE_REBOUND);
  }
}
