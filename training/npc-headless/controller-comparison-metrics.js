export const FITNESS_PROFILES = {
  base: { distance: 100, active: 20, collisions: 100, barriers: 20, contacts: 8, offroad: 250, brake: 10, stopped: 25, nearEdge: 25, spin: 25 },
  safetyHeavy: { distance: 75, active: 10, collisions: 150, barriers: 30, contacts: 12, offroad: 350, brake: 8, stopped: 40, nearEdge: 40, spin: 40 },
  progressWeighted: { distance: 150, active: 20, collisions: 100, barriers: 20, contacts: 8, offroad: 250, brake: 5, stopped: 15, nearEdge: 25, spin: 25 }
};

export function scoreMetrics(metrics, activeNpcRatio, weights = FITNESS_PROFILES.base) {
  return metrics.distanceKm * weights.distance + activeNpcRatio * weights.active
    - metrics.trafficCollisions * weights.collisions
    - metrics.barrierImpacts * weights.barriers
    - metrics.trafficVehicleContacts * weights.contacts
    - metrics.offroadSampleRate * weights.offroad
    - metrics.brakeSampleRate * weights.brake
    - metrics.stoppedSampleRate * weights.stopped
    - metrics.nearEdgeSampleRate * weights.nearEdge
    - metrics.spinSampleRate * weights.spin;
}

export function pairedSeedBootstrap(candidateRuns, baselineRuns, metricKey, seed = 81001, samples = 10000) {
  const baselineMap = new Map(baselineRuns.map(run => [`${run.seed}|${run.environmentIndex}|${run.scenarioFamily}`, run]));
  const clusters = new Map();
  for (const run of candidateRuns) {
    const baseline = baselineMap.get(`${run.seed}|${run.environmentIndex}|${run.scenarioFamily}`);
    if (!baseline) throw new Error('paired comparison case is missing');
    const delta = metricKey === 'fitness' ? run.fitness - baseline.fitness : run.metrics[metricKey] - baseline.metrics[metricKey];
    if (!clusters.has(run.seed)) clusters.set(run.seed, []);
    clusters.get(run.seed).push(delta);
  }
  const values = [...clusters.values()].map(items => items.reduce((sum, value) => sum + value, 0) / items.length);
  let state = seed >>> 0;
  const random = () => {
    state += 0x6D2B79F5;
    let value = state;
    value = Math.imul(value ^ (value >>> 15), value | 1);
    value ^= value + Math.imul(value ^ (value >>> 7), value | 61);
    return ((value ^ (value >>> 14)) >>> 0) / 4294967296;
  };
  const estimates = [];
  for (let i = 0; i < samples; i++) {
    let sum = 0;
    for (let j = 0; j < values.length; j++) sum += values[Math.floor(random() * values.length)];
    estimates.push(sum / values.length);
  }
  estimates.sort((a, b) => a - b);
  return {
    mean: Number((values.reduce((sum, value) => sum + value, 0) / values.length).toFixed(6)),
    lower95: Number(estimates[Math.floor(samples * 0.025)].toFixed(6)),
    upper95: Number(estimates[Math.floor(samples * 0.975)].toFixed(6)),
    seedClusters: values.length
  };
}
