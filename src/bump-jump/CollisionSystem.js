import { CONFIG } from '../config.js';
const clamp = (v, lo, hi) => Math.max(lo, Math.min(hi, v));
const intervalWithin = (start, end, limit) => {
  const delta = end - start;
  if (Math.abs(delta) < 1e-9) return Math.abs(start) <= limit ? [0, 1] : null;
  const a = (-limit - start) / delta;
  const b = (limit - start) / delta;
  const low = Math.max(0, Math.min(a, b));
  const high = Math.min(1, Math.max(a, b));
  return low <= high ? [low, high] : null;
};
const lerp = (a, b, t) => a + (b - a) * t;

export class BumpJumpCollisionSystem {
  constructor(config = CONFIG.BUMP_JUMP.COLLISIONS) {
    this.config = config;
    this.cooldowns = new Map();
  }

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
      for (let j = i + 1; j < ordered.length; j++) {
        const front = ordered[j];
        if (front.z - rear.z > rear.halfLength + front.halfLength + this.config.CONTACT_MARGIN) break;
        this.resolveVehiclePair(rear, front);
      }
    }
  }

  contactAt(a, b) {
    const zLimit = a.halfLength + b.halfLength + this.config.CONTACT_MARGIN;
    const xLimit = a.halfWidth + b.halfWidth + this.config.CONTACT_MARGIN;
    const zRange = intervalWithin((a.prevZ ?? a.z) - (b.prevZ ?? b.z), a.z - b.z, zLimit);
    if (!zRange) return null;
    const xRange = intervalWithin((a.prevLane ?? a.lane) - (b.prevLane ?? b.lane), a.lane - b.lane, xLimit);
    if (!xRange) return null;
    const low = Math.max(zRange[0], xRange[0]);
    const high = Math.min(zRange[1], xRange[1]);
    if (low > high) return null;
    const t = (low + high) * 0.5;
    const laneGap = lerp(a.prevLane ?? a.lane, a.lane, t) -
      lerp(b.prevLane ?? b.lane, b.lane, t);
    const zGap = lerp(a.prevZ ?? a.z, a.z, t) - lerp(b.prevZ ?? b.z, b.z, t);
    const lateralPenetration = xLimit - Math.abs(laneGap);
    const longitudinalPenetration = zLimit - Math.abs(zGap);
    return { laneGap, zGap, sideImpact: lateralPenetration < longitudinalPenetration };
  }

  cooling(a, b) {
    const key = [a.id, b.id].sort().join('|');
    if (this.cooldowns.has(key)) return true;
    this.cooldowns.set(key, this.config.COOLDOWN_SECONDS);
    return false;
  }

  setSpeed(vehicle, speed) {
    vehicle.physics.speed = clamp(speed, 0, CONFIG.CAR.MAX_SPEED);
    if ('speed' in vehicle) vehicle.speed = vehicle.physics.speed;
  }

  impulse(vehicle, direction, magnitude) {
    if (vehicle.vehicleType === 'semi') return;
    const scale = vehicle.vehicleType === 'box-truck' ? this.config.TRUCK_LATERAL_SCALE : 1;
    const impulse = magnitude * scale;
    vehicle.physics.lateral = clamp(
      vehicle.physics.lateral + direction * this.config.SIDE_POSITION_NUDGE * scale,
      -CONFIG.ROAD.BARRIER_LIMIT, CONFIG.ROAD.BARRIER_LIMIT
    );
    vehicle.physics.lateralVelocity = clamp(
      vehicle.physics.lateralVelocity + direction * impulse,
      -this.config.MAX_LATERAL_VELOCITY, this.config.MAX_LATERAL_VELOCITY
    );
    if ('lane' in vehicle) {
      vehicle.lane = vehicle.physics.lateral;
      vehicle.lateral = vehicle.physics.lateral;
    }
  }

  rebound(vehicle, direction) {
    if (vehicle.vehicleType === 'semi') return;
    this.impulse(vehicle, direction, this.config.OPPOSITE_REBOUND);
  }

  resolvePlayerContacts(player, enemies) {
    for (const enemy of enemies) {
      const hit = this.contactAt(player, enemy);
      if (!hit || this.cooling(player, enemy)) continue;
      const side = Math.sign(hit.laneGap) ||
        Math.sign((enemy.prevLane ?? enemy.lane) - (player.prevLane ?? player.lane)) || 1;
      if (hit.sideImpact) {
        this.impulse(enemy, side, this.config.SIDE_IMPULSE);
        this.rebound(player, -side);
        continue;
      }
      if (hit.zGap < 0) {
        this.setSpeed(player, player.physics.speed - this.config.FRONT_SPEED_LOSS);
      } else if (enemy.vehicleType !== 'semi') {
        this.setSpeed(enemy, enemy.physics.speed - this.config.REAR_SPEED_LOSS);
      }
    }
  }

  resolveVehiclePair(rear, front) {
    const hit = this.contactAt(rear, front);
    if (!hit || this.cooling(rear, front)) return;
    const side = Math.sign(front.lane - rear.lane) ||
      Math.sign((front.prevLane ?? front.lane) - (rear.prevLane ?? rear.lane)) || 1;
    if (hit.sideImpact) {
      this.impulse(front, side, this.config.SIDE_IMPULSE);
      this.rebound(rear, -side);
      return;
    }
    if (rear.vehicleType !== 'semi') {
      this.setSpeed(rear, rear.physics.speed - this.config.REAR_SPEED_LOSS);
    }
  }
}
