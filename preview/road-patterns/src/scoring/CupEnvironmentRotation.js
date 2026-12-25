/**
 * Select three distinct environments for an Elimination Cup.
 * Fisher-Yates keeps every three-environment combination equally likely.
 */
export function chooseCupEnvironments(environmentCount, random = Math.random) {
  if (!Number.isInteger(environmentCount) || environmentCount < 3) {
    throw new RangeError('A Cup requires at least three registered environments.');
  }
  if (typeof random !== 'function') throw new TypeError('random must be a function');

  const indices = Array.from({ length: environmentCount }, (_, index) => index);
  for (let i = indices.length - 1; i > 0; i--) {
    const sample = random();
    if (!Number.isFinite(sample) || sample < 0 || sample >= 1) {
      throw new RangeError('random must return a number in the range [0, 1).');
    }
    const j = Math.floor(sample * (i + 1));
    [indices[i], indices[j]] = [indices[j], indices[i]];
  }
  return indices.slice(0, 3);
}
