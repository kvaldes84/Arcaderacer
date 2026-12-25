// Initial Bump & Jump destruction motion profiles.
// These control presentation only; they never affect gameplay physics or collision.
const PROFILES = Object.freeze({
  passenger: Object.freeze({
    duration: 0.92, lift: 2.1, pitchRate: 3.0, rollRate: 3.8, damping: 3.2
  }),
  heavy: Object.freeze({
    duration: 1.18, lift: 2.5, pitchRate: 2.2, rollRate: 2.7, damping: 2.5
  }),
  semi: Object.freeze({
    duration: 1.48, lift: 2.8, pitchRate: 1.45, rollRate: 1.85, damping: 1.9
  })
});

const HEAVY_TYPES = new Set(['suv', 'pickup', 'box-truck']);

export function getBumpJumpDestructionProfile(vehicleType) {
  if (vehicleType === 'semi') return PROFILES.semi;
  if (HEAVY_TYPES.has(vehicleType)) return PROFILES.heavy;
  return PROFILES.passenger;
}
