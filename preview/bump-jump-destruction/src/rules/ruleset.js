export const RULESET = Object.freeze({
  racers: 5,
  heats: 3,
  pointsByPlace: Object.freeze([5, 4, 3, 2, 1]),
  aliveAfterMarker: Object.freeze([5, 4, 3, 2, 1]),
  eliminationTrigger: 'LAST_TO_CROSS',
  cupTiebreak: Object.freeze(['points', 'firstPlaces', 'lastHeatPlace'])
});

export function markerAliveTarget(markerNumber, ruleset = RULESET) {
  return ruleset.aliveAfterMarker[markerNumber - 1] ?? 1;
}
