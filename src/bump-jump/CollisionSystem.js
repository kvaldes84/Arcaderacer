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
    // Resolve player contact first. A vehicle can receive only one impact
    // impulse per fixed step, preventing a bump from cascading through a pack.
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
    // One positional constraint pass removes any remaining overlap in a
    // packed line. It only runs after impacts and never adds new impulses.
    this.separatePackedLongitudinal(player, active);
  }

  separatePackedLongitudinal(player, enemies) {
    const ordered = [player, ...enemies].sort(
      (a, b) => (a.prevZ ?? a.z) - (b.prevZ ?? b.z)
    );
    let front = ordered[ordered.length - 1];
    for (let i = ordered.length - 2; i >= 0; i--) {
      const rear = ordered[i];
      const lateralGap = Math.abs(front.physics.lateral - rear.physics.lateral);
      const lateralLimit = front.halfWidth + rear.halfWidth + this.config.CONTACT_MARGIN;
      if (lateralGap < lateralLimit) {
        const required = front.halfLength + rear.halfLength +
          this.config.CONTACT_MARGIN + 0.08;
        if (front.z - rear.z < required) {
          rear.z = front.z - required;
          if ('distance' in rear) rear.distance = rear.z;
        }
      }
      front = rear;
    }
  }

  contactAt(a, b) {
    const zLimit = a.halfLength + b.halfLength + this.config.CONTACT_MARGIN;
    const xLimit = a.halfWidth + b.halfWidth + this.config.CONTACT_MARGIN;
    const zRange = intervalWithin(
      (a.prevZ ?? a.z) - (b.prevZ ?? b.z), a.z - b.z, zLimit
    );
    if (!zRange) return null;
    const xRange = intervalWithin(
      (a.prevLane ?? a.lane) - (b.prevLane ?? b.lane), a.lane - b.lane, xLimit
    );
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

  pairKey(a, b) {
    return [a.id, b.id].sort().join('|');
  }

  isCooling(a, b) {
    return this.cooldowns.has(this.pairKey(a, b));
  }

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

  // An impact is a one-time change to lateral velocity and spin. There is no
  // timed force, position conveyor, or repeated nudge during cooldown.
  impulse(vehicle, direction, magnitude, spinMagnitude = 0) {
    if (vehicle.vehicleType === 'semi') return;
    const scale = vehicle.vehicleType === 'box-truck'
      ? this.config.TRUCK_LATERAL_SCALE : 1;
    vehicle.physics.lateralVelocity = clamp(
      vehicle.physics.lateralVelocity + direction * magnitude * scale,
      -this.config.MAX_LATERAL_VELOCITY,
      this.config.MAX_LATERAL_VELOCITY
    );
    if (spinMagnitude) {
      vehicle.physics.spin = clamp(
        vehicle.physics.spin + direction * spinMagnitude * scale,
        -8, 8
      );
    }
  }

  beginRecovery(vehicle) {
    const ai = vehicle.bumpJumpAI;
    if (!ai) return;
    ai.attackCommitted = false;
    ai.phase = 'RECOVER';
    ai.attackCooldownRemaining = this.config.ATTACK_RECOVERY_SECONDS;
    ai.sideCommitRemaining = 0;
    ai.planRemaining = 0;
  }

  separateSide(a, b, hit, direction) {
    const currentGap = b.physics.lateral - a.physics.lateral;
    const required = hit.xLimit;
    const penetration = required - Math.abs(currentGap);
    if (penetration <= 0) return;

    const side = Math.sign(currentGap) || direction || 1;
    const aSemi = a.vehicleType === 'semi';
    const bSemi = b.vehicleType === 'semi';
    if (aSemi) {
      b.physics.lateral = clamp(
        a.physics.lateral + side * required,
        -CONFIG.ROAD.BARRIER_LIMIT, CONFIG.ROAD.BARRIER_LIMIT
      );
      this.syncLateral(b);
    } else if (bSemi) {
      a.physics.lateral = clamp(
        b.physics.lateral - side * required,
        -CONFIG.ROAD.BARRIER_LIMIT, CONFIG.ROAD.BARRIER_LIMIT
      );
      this.syncLateral(a);
    } else {
      const halfCorrection = penetration * 0.5;
      a.physics.lateral -= side * halfCorrection;
      b.physics.lateral += side * halfCorrection;
      this.syncLateral(a);
      this.syncLateral(b);
    }
  }

  separateLongitudinal(a, b, hit) {
    const aPrevious = a.prevZ ?? a.z;
    const bPrevious = b.prevZ ?? b.z;
    let rear = aPrevious < bPrevious ? a : b;
    let front = rear === a ? b : a;
    if (Math.abs(aPrevious - bPrevious) < 1e-6) {
      rear = a.z <= b.z ? a : b;
      front = rear === a ? b : a;
    }

    const currentSeparation = front.z - rear.z;
    const penetration = hit.zLimit - currentSeparation;
    if (penetration > 0) {
      // Correct only the overlap created by this impact, once. Never keep
      // moving a vehicle along another vehicle while the pair is cooling.
      rear.z -= penetration;
      if ('distance' in rear) rear.distance = rear.z;
    }
    return { rear, front };
  }

  railwardDirection(victim, other) {
    return Math.sign(victim.lane - other.lane) ||
      Math.sign(victim.lane) ||
      Math.sign(victim.bumpJumpAI?.targetOffset) ||
      victim.bumpJumpAI?.preferredPushDirection ||
      1;
  }

  applyRearLateralKnockback(victim, other) {
    if (victim.vehicleType === 'semi') return;
    this.impulse(
      victim,
      this.railwardDirection(victim, other),
      this.config.REAR_LATERAL_IMPULSE,
      this.config.REAR_SPIN_IMPULSE
    );
  }

  determineAggressor(a, b, direction) {
    if (a.bumpJumpAI?.attackCommitted) return a;
    if (b.bumpJumpAI?.attackCommitted) return b;

    const aClosing = (a.physics.lateralVelocity || 0) * direction;
    const bClosing = -(b.physics.lateralVelocity || 0) * direction;
    if (aClosing > bClosing + 1) return a;
    if (bClosing > aClosing + 1) return b;
    if (a.isPlayer) return a;
    if (b.isPlayer) return b;
    return a;
  }

  resolveSideBump(a, b, hit) {
    this.impactedThisStep.add(a.id);
    this.impactedThisStep.add(b.id);

    // Direction from a toward b. The struck car gets the larger impact;
    // the car making contact also receives a substantial opposite rebound.
    const direction = Math.sign(b.lane - a.lane) || -Math.sign(hit.laneGap) || 1;
    const aggressor = this.determineAggressor(a, b, direction);
    const struck = aggressor === a ? b : a;
    const pushDirection = aggressor === a ? direction : -direction;

    this.separateSide(a, b, hit, direction);

    if (struck.vehicleType === 'semi') {
      // The semi remains fixed, but a vehicle that strikes it still rebounds.
      this.impulse(
        aggressor, -pushDirection, this.config.SIDE_IMPULSE,
        this.config.SIDE_SPIN_IMPULSE
      );
    } else {
      this.impulse(
        struck, pushDirection, this.config.SIDE_IMPULSE,
        this.config.SIDE_SPIN_IMPULSE
      );
      this.impulse(
        aggressor, -pushDirection, this.config.OPPOSITE_REBOUND,
        this.config.REBOUND_SPIN_IMPULSE
      );
    }

    this.beginRecovery(a);
    this.beginRecovery(b);
  }

  resolvePlayerLongitudinal(player, enemy, rear, front) {
    if (enemy.vehicleType === 'semi') {
      if (rear === player) {
        this.setSpeed(player, player.physics.speed - this.config.FRONT_SPEED_LOSS);
      }
      return;
    }

    if (rear === player) {
      // The player has hit the rear of the opponent: slow the rammer and
      // deflect the struck car once toward the outer side of the road.
      this.setSpeed(player, player.physics.speed - this.config.FRONT_SPEED_LOSS);
      this.applyRearLateralKnockback(front, player);
    } else {
      // An opponent has hit the player from behind: the player receives the
      // original one-time speed boost; the opponent is knocked off-line.
      this.setSpeed(player, player.physics.speed + this.config.REAR_SPEED_BOOST);
      this.applyRearLateralKnockback(rear, player);
    }
    this.beginRecovery(enemy);
  }

  resolveNpcLongitudinal(rear, front) {
    if (rear.vehicleType === 'semi') return;
    if (front.vehicleType === 'semi') {
      this.setSpeed(rear, rear.physics.speed - this.config.FRONT_SPEED_LOSS);
      return;
    }

    this.setSpeed(rear, rear.physics.speed - this.config.FRONT_SPEED_LOSS);
    this.setSpeed(front, front.physics.speed + this.config.REAR_SPEED_BOOST);
    this.applyRearLateralKnockback(front, rear);
    this.beginRecovery(rear);
    this.beginRecovery(front);
  }

  resolvePlayerContacts(player, enemies) {
    const nearestFirst = enemies.slice().sort(
      (a, b) => Math.abs(a.z - player.z) - Math.abs(b.z - player.z)
    );
    for (const enemy of nearestFirst) {
      const hit = this.contactAt(player, enemy);
      if (!hit || this.isCooling(player, enemy)) continue;

      if (this.impactedThisStep.has(player.id) ||
          this.impactedThisStep.has(enemy.id)) {
        if (hit.sideImpact) this.separateSide(player, enemy, hit, -Math.sign(hit.laneGap) || 1);
        else this.separateLongitudinal(player, enemy, hit);
        continue;
      }

      this.startCooldown(player, enemy);
      if (hit.sideImpact) {
        this.resolveSideBump(player, enemy, hit);
      } else {
        const { rear, front } = this.separateLongitudinal(player, enemy, hit);
        this.impactedThisStep.add(rear.id);
        this.impactedThisStep.add(front.id);
        this.resolvePlayerLongitudinal(player, enemy, rear, front);
      }
    }
  }

  resolveVehiclePair(a, b) {
    const hit = this.contactAt(a, b);
    if (!hit || this.isCooling(a, b)) return;

    if (this.impactedThisStep.has(a.id) || this.impactedThisStep.has(b.id)) {
      if (hit.sideImpact) this.separateSide(a, b, hit, -Math.sign(hit.laneGap) || 1);
      else this.separateLongitudinal(a, b, hit);
      return;
    }

    this.startCooldown(a, b);
    if (hit.sideImpact) {
      this.resolveSideBump(a, b, hit);
    } else {
      const { rear, front } = this.separateLongitudinal(a, b, hit);
      this.impactedThisStep.add(rear.id);
      this.impactedThisStep.add(front.id);
      this.resolveNpcLongitudinal(rear, front);
    }
  }
}
