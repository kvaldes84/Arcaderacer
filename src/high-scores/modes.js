// Shared mode registry. Adding a playable mode here creates its leaderboard automatically.
export const HIGH_SCORE_MODES = Object.freeze([
  Object.freeze({ id: 'ELIMINATION_CUP', label: 'ELIMINATION CUP', scoreLabel: 'CUP POINTS', maxScore: 15, maxDistanceMeters: null, minPointsPerMile: null, maxPointsPerMile: null }),
  Object.freeze({ id: 'ENDLESS', label: 'ENDLESS', scoreLabel: 'SCORE', maxScore: 1350000, maxDistanceMeters: null, minPointsPerMile: 1000, maxPointsPerMile: 1350 }),
  Object.freeze({ id: 'BUMP_JUMP', label: 'BUMP & JUMP', scoreLabel: 'SCORE', maxScore: 1000000, maxDistanceMeters: null, minPointsPerMile: 1000, maxPointsPerMile: 1000 })
]);
export function getHighScoreMode(modeId) {
  return HIGH_SCORE_MODES.find(mode => mode.id === modeId) || null;
}
