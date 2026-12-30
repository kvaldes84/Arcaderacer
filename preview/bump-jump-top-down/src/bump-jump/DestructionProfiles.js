// Readable arcade destruction motion profiles. Presentation only:
// these values never affect gameplay physics, collisions or destruction rules.
const PROFILES = Object.freeze({
  player: Object.freeze({
    duration: 2.55, lift: 8.0, pitchRate: 6.5, rollRate: 7.4, damping: 1.25
  }),
  passenger: Object.freeze({
    duration: 1.55, lift: 6.0, pitchRate: 4.4, rollRate: 5.6, damping: 1.85
  }),
  heavy: Object.freeze({
    duration: 1.72, lift: 5.1, pitchRate: 3.0, rollRate: 3.7, damping: 1.65
  }),
  semi: Object.freeze({
    duration: 2.05, lift: 4.0, pitchRate: 1.9, rollRate: 2.4, damping: 1.45
  })
});

const HEAVY_TYPES = new Set(['suv', 'pickup', 'box-truck', 'bronco2']);

export function getBumpJumpDestructionProfile(vehicleType) {
  if (vehicleType === 'player') return PROFILES.player;
  if (vehicleType === 'semi') return PROFILES.semi;
  if (HEAVY_TYPES.has(vehicleType)) return PROFILES.heavy;
  return PROFILES.passenger;
}
