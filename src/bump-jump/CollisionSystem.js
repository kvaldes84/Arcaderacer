import { CONFIG } from '../config.js';

const clamp = (value, min, max) => Math.max(min, Math.min(max, value));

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
    this.impactedThisStep = new Set();
  }

  reset() {
    this.cooldowns.clear();
    this.impactedThisStep.clear();
  }

  update(dt, player, enemies) {
    this.impactedThisStep.clear();
    for (const [key, remaining] of this.cooldowns) {
      if (remaining <= dt) this.cooldowns.delete(key);
      else this.cooldowns.set(key, remaining - dt);
    }
    const active = enemies.filter(car => car.bumpJumpActive && !car.bumpJumpDestroyed);
    // Resolve the player collision first so its directly struck opponent is
    // marked for this step before enemy-to-enemy contacts are considered.
    this.resolvePlayerContacts(player, active);
    const ordered = active.slice().sort(
      (a, b) => (a.prevZ ?? a.z) - (b.prevZ ?? b.z)
    );
    for (let i = 0; i < ordered.length; i++) {
      const rear = ordered[i];
      for (let j = i + 1; j < ordered.length; j++) {
        const front = ordered[j];
        if ((front.prevZ ?? front.z) - (rear.prevZ ?? rear.z) >
            rear.halfLength + front.halfLength + this.config.CONTACT_MARGIN) break;
        this.resolveVehiclePair(rear, front);
      }
    }
    // The pair corrections above can alter a packed line after its player
    // contact was handled. Re-run only the physical separation constraints;
    // this pass never creates additional bump impulses.
    this.separateRemainingLongitudinalOverlaps(player, active);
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
    const zGap = lerp(a.prevZ ?? a.z, a.z, t) -
      lerp(b.prevZ ?? b.z, b.z, t);
    return {
      laneGap, zGap, xLimit, zLimit,
      sideImpact: Math.abs(laneGap) / xLimit > Math.abs(zGap) / zLimit
    };
  }

  pairKey(a, b) { return [a.id, b.id].sort().join('|'); }
  isCooling(a, b) { return this.cooldowns.has(this.pairKey(a, b)); }

  startCooldown(a, b) {
    this.cooldowns.set(this.pairKey(a, b), this.config.COOLDOWN_SECONDS);
  }

  setSpeed(vehicle, speed) {
    const cap = vehicle.vehicleType === 'semi'
      ? CONFIG.CAR.MAX_SPEED * CONFIG.BUMP_JUMP.ENEMIES.SEMI_SPEED_FRACTION
      : vehicle.isPlayer
        ? CONFIG.CAR.MAX_SPEED
        : CONFIG.CAR.MAX_SPEED * CONFIG.BUMP_JUMP.ENEMIES.CATCHUP_SPEED_FRACTION;
    vehicle.physics.speed = clamp(speed, 0, cap);
    if ('speed' in vehicle) vehicle.speed = vehicle.physics.speed;
  }

  syncLateral(vehicle) {
    if ('lane' in vehicle) {
      vehicle.lane = vehicle.physics.lateral;
      vehicle.lateral = vehicle.physics.lateral;
    }
  }

  impulse(vehicle, direction, magnitude) {
    if (vehicle.vehicleType === 'semi') return;
    const scale = vehicle.vehicleType === 'box-truck' ? this.config.TRUCK_LATERAL_SCALE : 1;
    vehicle.physics.lateralVelocity = clamp(
      vehicle.physics.lateralVelocity + direction * magnitude * scale,
      -this.config.MAX_LATERAL_VELOCITY, this.config.MAX_LATERAL_VELOCITY
    );
  }

  rebound(vehicle, direction) {
    if (vehicle.vehicleType === 'semi') return;
    this.impulse(vehicle, direction, this.config.OPPOSITE_REBOUND);
  }

  beginRecovery(vehicle) {
    const ai = vehicle.bumpJumpAI;
    if (!ai) return;
    ai.attackCommitted = false;
    ai.phase = 'RECOVER';
    ai.attackCooldownRemaining = this.config.ATTACK_RECOVERY_SECONDS;
    ai.sideCommitRemaining = 0;
  }

  separateSide(a, b, hit, direction, displacedVehicle) {
    const clearance = 0.06;
    let displaced = displacedVehicle;
    // A semi cannot be displaced. Move the other body clear instead.
    if (displaced.vehicleType === 'semi') displaced = displaced === a ? b : a;
    const awayDirection = displaced === b ? direction : -direction;
    const fixed = displaced === b ? a : b;
    const currentSeparation =
      (displaced.physics.lateral - fixed.physics.lateral) * awayDirection;
    const requiredSeparation = hit.xLimit + clearance;
    if (currentSeparation < requiredSeparation) {
      displaced.physics.lateral = clamp(
        fixed.physics.lateral + awayDirection * requiredSeparation,
        -CONFIG.ROAD.BARRIER_LIMIT, CONFIG.ROAD.BARRIER_LIMIT
      );
      this.syncLateral(displaced);
    }
  }

  separateLongitudinal(a, b, hit) {
    const clearance = 0.08;
    const rear = (a.prevZ ?? a.z) <= (b.prevZ ?? b.z) ? a : b;
    const front = rear === a ? b : a;
    const requiredSeparation = hit.zLimit + clearance;
    const currentSeparation = front.z - rear.z;
    // Swept contact may have happened earlier in this frame. Only correct a
    // body pair that is still overlapping now; never teleport a car because
    // two paths merely crossed during the fixed step.
    if (currentSeparation < requiredSeparation) {
      rear.z = front.z - requiredSeparation;
      if ('distance' in rear) rear.distance = rear.z;
    }
    return { rear, front };
  }

  applyForwardBump(front) {
    if (front.vehicleType === 'semi') return;
    const boost = this.config.FORWARD_BUMP_BOOST;
    this.setSpeed(front, front.physics.speed + boost);
    const ai = front.bumpJumpAI;
    if (ai) {
      ai.forwardBoostRemaining = this.config.FORWARD_BOOST_HOLD_SECONDS;
      ai.forwardBoostAmount = boost;
    }
  }

  resolveSideBump(a, b, hit) {
    this.impactedThisStep.add(a.id);
    this.impactedThisStep.add(b.id);
    const direction = -Math.sign(hit.laneGap) || 1; // From a toward b.
    let aggressor;
    if (a.bumpJumpAI?.attackCommitted) aggressor = a;
    else if (b.bumpJumpAI?.attackCommitted) aggressor = b;
    else {
      const closing = (
        (a.physics.lateralVelocity || 0) - (b.physics.lateralVelocity || 0)
      ) * direction;
      if (closing > 1) aggressor = a;
      else if (closing < -1) aggressor = b;
      else if (a.isPlayer) aggressor = a;
      else if (b.isPlayer) aggressor = b;
      else aggressor = a;
    }

    const struck = aggressor === a ? b : a;
    const pushDirection = aggressor === a ? direction : -direction;
    if (struck.vehicleType === 'semi') {
      this.separateSide(a, b, hit, direction, aggressor);
      this.rebound(aggressor, -pushDirection);
    } else {
      this.separateSide(a, b, hit, direction, struck);
      this.impulse(struck, pushDirection, this.config.SIDE_IMPULSE);
      this.rebound(aggressor, -pushDirection);
    }
    this.beginRecovery(a);
    this.beginRecovery(b);
  }

  separateRemainingLongitudinalOverlaps(player, enemies) {
    for (const enemy of enemies) {
      const hit = this.contactAt(player, enemy);
      if (hit && !hit.sideImpact) this.separateLongitudinal(player, enemy, hit);
    }
    const ordered = enemies.slice().sort(
      (a, b) => (b.prevZ ?? b.z) - (a.prevZ ?? a.z)
    );
    for (let i = 0; i < ordered.length; i++) {
      const front = ordered[i];
      for (let j = i + 1; j < ordered.length; j++) {
        const rear = ordered[j];
        if ((front.prevZ ?? front.z) - (rear.prevZ ?? rear.z) >
            rear.halfLength + front.halfLength + this.config.CONTACT_MARGIN) break;
        const hit = this.contactAt(rear, front);
        if (hit && !hit.sideImpact) this.separateLongitudinal(rear, front, hit);
      }
    }
  }

  resolvePlayerContacts(player, enemies) {
    const nearestFirst = enemies.slice().sort(
      (a, b) => Math.abs(a.z - player.z) - Math.abs(b.z - player.z)
    );
    for (const enemy of nearestFirst) {
      const hit = this.contactAt(player, enemy);
      if (!hit) continue;

      if (hit.sideImpact) {
        if (this.isCooling(player, enemy)) {
          const direction = -Math.sign(hit.laneGap) || 1;
          const displaced = enemy.vehicleType === 'semi' ? player : enemy;
          this.separateSide(player, enemy, hit, direction, displaced);
          continue;
        }
        if (this.impactedThisStep.has(player.id) || this.impactedThisStep.has(enemy.id)) {
          const direction = -Math.sign(hit.laneGap) || 1;
          const displaced = enemy.vehicleType === 'semi' ? player : enemy;
          this.separateSide(player, enemy, hit, direction, displaced);
          continue;
        }
        this.startCooldown(player, enemy);
        this.resolveSideBump(player, enemy, hit);
        continue;
      }

      const { rear, front } = this.separateLongitudinal(player, enemy, hit);
      if (this.isCooling(player, enemy)) continue;
      this.startCooldown(player, enemy);
      if (this.impactedThisStep.has(rear.id) || this.impactedThisStep.has(front.id)) continue;
      this.impactedThisStep.add(rear.id);
      this.impactedThisStep.add(front.id);
      if (front.vehicleType === 'semi' || rear.vehicleType === 'semi') {
        if (front.vehicleType === 'semi') {
          this.setSpeed(rear, rear.physics.speed - this.config.FRONT_SPEED_LOSS);
        }
      } else {
        this.applyForwardBump(front);
      }
    }
  }

  resolveVehiclePair(a, b) {
    const hit = this.contactAt(a, b);
    if (!hit) return;
    if (hit.sideImpact) {
      const direction = -Math.sign(hit.laneGap) || 1;
      if (this.isCooling(a, b)) {
        const displaced = b.vehicleType === 'semi' ? a : b;
        this.separateSide(a, b, hit, direction, displaced);
        return;
      }
      if (this.impactedThisStep.has(a.id) || this.impactedThisStep.has(b.id)) {
        const displaced = b.vehicleType === 'semi' ? a : b;
        this.separateSide(a, b, hit, direction, displaced);
        return;
      }
      this.startCooldown(a, b);
      this.resolveSideBump(a, b, hit);
      return;
    }

    const { rear, front } = this.separateLongitudinal(a, b, hit);
    if (this.isCooling(a, b)) return;
    this.startCooldown(a, b);
    if (this.impactedThisStep.has(rear.id) || this.impactedThisStep.has(front.id)) return;
    this.impactedThisStep.add(rear.id);
    this.impactedThisStep.add(front.id);
    if (rear.vehicleType !== 'semi' && front.vehicleType !== 'semi') {
      this.applyForwardBump(front);
    }
  }
}
