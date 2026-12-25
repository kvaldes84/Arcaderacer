import { CONFIG } from '../config.js';

const intervalWithin = (start, end, limit) => {
  const delta = end - start;
  if (Math.abs(delta) < 1e-9) return Math.abs(start) <= limit ? [0, 1] : null;
  const a = (-limit - start) / delta;
  const b = (limit - start) / delta;
  const low = Math.max(0, Math.min(a, b));
  const high = Math.min(1, Math.max(a, b));
  return low <= high ? [low, high] : null;
};

// Game speed is world-units/second. Convert the requested displayed MPH
// penalty through the same calibration used by the HUD.
const mphToGameSpeed = mph => mph * CONFIG.GAME.GAME_UNITS_PER_MILE /
  (3600 * CONFIG.HUD.SPEED_DISPLAY_SCALE);

export class BumpJumpInteractions {
  constructor() {
    this.reset();
  }

  reset() {
    this.jumpActive = false;
    this.jumpOutcome = null;
  }

  horizontalContactAt(a, b) {
    const zLimit = a.halfLength + b.halfLength;
    const xLimit = a.halfWidth + b.halfWidth;
    const zRange = intervalWithin(
      (a.prevZ ?? a.z) - (b.prevZ ?? b.z), a.z - b.z, zLimit
    );
    if (!zRange) return false;
    const xRange = intervalWithin(
      (a.prevLane ?? a.lane) - (b.prevLane ?? b.lane), a.lane - b.lane, xLimit
    );
    return !!xRange && Math.max(zRange[0], xRange[0]) <=
      Math.min(zRange[1], xRange[1]);
  }

  destroyEnemy(enemy, cause = 'stomp') {
    if (!enemy || enemy.bumpJumpDestroyed) return false;
    enemy.bumpJumpDestructionCause = cause;
    enemy.bumpJumpDestroyed = true;
    enemy.bumpJumpActive = false;
    if (enemy.model) enemy.model.visible = false;
    return true;
  }

  destroyHazard(hazard, cleared = false) {
    hazard.bumpJumpActive = false;
    hazard.bumpJumpDestroyed = !cleared;
    hazard.bumpJumpCleared = !!cleared;
    if (hazard.model) hazard.model.visible = false;
  }

  update({ jumpMotion, previousHeight = 0, player, enemies = [], hazards = [] }) {
    if (jumpMotion.launched) {
      this.jumpActive = true;
      this.jumpOutcome = null;
    }

    const height = Math.max(0, jumpMotion.height || 0);
    const descending = jumpMotion.phase === 'drop' ||
      jumpMotion.phase === 'fall' || jumpMotion.phase === 'arrival';
    const reachedJumpPeak = jumpMotion.peakReached === true;
    let stomped = 0;
    let cleared = 0;
    let debrisLanding = false;
    let debrisCrash = false;

    if (jumpMotion.inAir) {
      // The player's underside crossing a vehicle roof is a stomp. Semis are
      // deliberately excluded: they remain immune to jump/bump destruction.
      if (reachedJumpPeak && descending && height < previousHeight) {
        for (const enemy of enemies) {
          if (!enemy.bumpJumpActive || enemy.bumpJumpDestroyed) continue;
          const roof = Math.max(0, enemy.vehicleHeight || 0);
          if (previousHeight > roof && height <= roof &&
              this.horizontalContactAt(player, enemy)) {
            if (enemy.vehicleType === 'semi') {
              if (!this.jumpOutcome) this.jumpOutcome = 'semi';
            } else if (this.destroyEnemy(enemy, 'stomp')) {
              stomped++;
              if (!this.jumpOutcome || this.jumpOutcome === 'semi') this.jumpOutcome = 'vehicle';
            }
          }
        }
      }

      for (const hazard of hazards) {
        if (hazard.bumpJumpActive === false || hazard.bumpJumpDestroyed ||
            hazard.bumpJumpCleared) continue;
        if (!this.horizontalContactAt(player, hazard)) continue;
        const top = Math.max(0, hazard.height || 0);
        if (descending && height < previousHeight &&
            previousHeight > top && height <= top) {
          this.destroyHazard(hazard, false);
          debrisLanding = true;
          if (!this.jumpOutcome || this.jumpOutcome === 'semi') this.jumpOutcome = 'debris';
        } else if (height > top) {
          // Passing over a low obstacle clears it; the descending roof-crossing
          // path above is reserved for a deliberate landing onto debris.
          this.destroyHazard(hazard, true);
          cleared++;
        }
      }
    } else {
      // Debris contact at road level remains fatal. A jump must clear its top;
      // merely being in the jump cooldown does not grant obstacle immunity.
      for (const hazard of hazards) {
        if (hazard.bumpJumpActive === false || hazard.bumpJumpDestroyed ||
            hazard.bumpJumpCleared) continue;
        if (height <= (hazard.height || 0) &&
            this.horizontalContactAt(player, hazard)) {
          debrisCrash = true;
          break;
        }
      }
    }

    // Debris can also take out road-level NPCs, including semi-trucks.
    for (const hazard of hazards) {
      if (hazard.bumpJumpActive === false || hazard.bumpJumpDestroyed ||
          hazard.bumpJumpCleared) continue;
      for (const enemy of enemies) {
        if (!enemy.bumpJumpActive || enemy.bumpJumpDestroyed) continue;
        if (this.horizontalContactAt(enemy, hazard)) this.destroyEnemy(enemy, 'debris-hazard');
      }
    }

    let speedLoss = 0;
    if (!jumpMotion.inAir && this.jumpActive) {
      const lossMph = this.jumpOutcome === 'vehicle' || this.jumpOutcome === 'debris'
        ? 20 : this.jumpOutcome === 'semi' ? 0 : 10;
      speedLoss = mphToGameSpeed(lossMph);
      this.jumpActive = false;
      this.jumpOutcome = null;
    }

    return { stomped, cleared, debrisLanding, debrisCrash, speedLoss };
  }
}
