import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { collectNpcExpertEpisode, parseNpcCollectionArgs } from './collect-expert.js';

export function parseCandidatePolicyComparisonArgs(argv = []) {
  const costArg = argv.find(arg => arg.startsWith('--candidate-cost-limit='));
  const modeArg = argv.find(arg => arg.startsWith('--candidate-mode='));
  const cooldownArg = argv.find(arg => arg.startsWith('--candidate-cooldown='));
  const riskArg = argv.find(arg => arg.startsWith('--candidate-min-predicted-offroad='));
  const candidateCostLimit = Number(costArg?.split('=')[1] ?? 20);
  const candidateMode = modeArg?.split('=')[1] ?? 'best';
  const candidateCooldownSeconds = Number(cooldownArg?.split('=')[1] ?? 0);
  const candidateMinPredictedOffroadSeconds = Number(riskArg?.split('=')[1] ?? 0.63);
  if (!Number.isFinite(candidateMinPredictedOffroadSeconds) || candidateMinPredictedOffroadSeconds < 0) throw new RangeError('candidate-min-predicted-offroad must be non-negative');
  if (!Number.isFinite(candidateCooldownSeconds) || candidateCooldownSeconds < 0) throw new RangeError('candidate-cooldown must be non-negative');
  if (!['best', 'offroad'].includes(candidateMode)) throw new RangeError('candidate-mode must be best or offroad');
  if (!Number.isFinite(candidateCostLimit) || candidateCostLimit < 0) {
    throw new RangeError('candidate-cost-limit must be a non-negative number');
  }
  const collectionArgs = argv.filter(arg =>
    !arg.startsWith('--candidate-cost-limit=') && !arg.startsWith('--candidate-mode=') &&
    !arg.startsWith('--candidate-cooldown=') && !arg.startsWith('--candidate-min-predicted-offroad=')
  );
  const options = parseNpcCollectionArgs(collectionArgs);
  return { ...options, candidateCostLimit, candidateMode, candidateCooldownSeconds, candidateMinPredictedOffroadSeconds };
}

const summarize = result => ({
  simulatedSeconds: result.simulatedSeconds,
  finishedEarly: result.finishedEarly,
  candidateOverrideCount: result.candidateOverrideCount,
  candidateOverrideContactReductionCount: result.candidateOverrideContactReductionCount ?? 0,
  candidateOverrideOffroadReductionCount: result.candidateOverrideOffroadReductionCount ?? 0,
  npcTrafficContactCount: result.npcTrafficContactCount,
  npcTrafficCollisionEvents: result.npcTrafficCollisionEvents,
  npcPlayerContactEvents: result.npcPlayerContactEvents,
  npcBarrierImpactCount: result.npcBarrierImpactCount,
  npcOffroadSeconds: result.npcOffroadSeconds,
  npcAverageSpeed: result.npcAverageSpeed,
  npcTotalDistance: result.npcTotalDistance
});

export function runCandidatePolicyComparison(options, {
  onPair = () => {},
  runEpisode = collectNpcExpertEpisode
} = {}) {
  if (typeof onPair !== 'function') throw new TypeError('onPair must be a function');
  const pairs = [];
  for (const seed of options.seeds) {
    for (const difficulty of options.difficulties) {
      for (const environmentIndex of options.environments) {
        for (const scenarioFamily of options.scenarios) {
          const episode = { seed, seconds: options.seconds, difficulty, environmentIndex, scenarioFamily };
          const baseline = summarize(runEpisode({ ...episode, onSample: () => {} }));
          const treatment = summarize(runEpisode({
            ...episode,
            onSample: () => {},
            candidateOverrideCostLimit: options.candidateCostLimit,
            candidateOverrideMode: options.candidateMode ?? 'best',
            candidateOverrideCooldownSeconds: options.candidateCooldownSeconds ?? 0,
            candidateOverrideMinPredictedOffroadSeconds: options.candidateMinPredictedOffroadSeconds ?? 0.63
          }));
          const deltas = {};
          for (const key of [
            'npcTrafficContactCount', 'npcTrafficCollisionEvents', 'npcPlayerContactEvents',
            'npcBarrierImpactCount', 'npcOffroadSeconds', 'npcAverageSpeed', 'npcTotalDistance'
          ]) {
            deltas[key] = Number.isFinite(baseline[key]) && Number.isFinite(treatment[key])
              ? Number((treatment[key] - baseline[key]).toFixed(5)) : null;
          }
          const pair = {
            schemaVersion: 1,
            evaluation: 'paired-racesim-baseline-vs-one-second-safe-candidate-override',
            context: { ...episode, candidateCostLimit: options.candidateCostLimit, candidateMode: options.candidateMode ?? 'best', candidateCooldownSeconds: options.candidateCooldownSeconds ?? 0, candidateMinPredictedOffroadSeconds: options.candidateMinPredictedOffroadSeconds ?? 0.63, minOffroadReductionSeconds: 0.05 },
            baseline,
            treatment,
            deltas
          };
          pairs.push(pair);
          onPair(pair);
        }
      }
    }
  }
  return {
    pairCount: pairs.length,
    candidateCostLimit: options.candidateCostLimit,
    pairs
  };
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const options = parseCandidatePolicyComparisonArgs(process.argv.slice(2));
  fs.mkdirSync(path.dirname(path.resolve(options.output)), { recursive: true });
  const stream = fs.createWriteStream(options.output, { encoding: 'utf8' });
  const result = runCandidatePolicyComparison(options, {
    onPair: pair => stream.write(JSON.stringify(pair) + '\n')
  });
  await new Promise((resolve, reject) => {
    stream.once('finish', resolve);
    stream.once('error', reject);
    stream.end();
  });
  const totals = result.pairs.reduce((sum, pair) => {
    for (const key of Object.keys(pair.deltas)) {
      if (Number.isFinite(pair.deltas[key])) sum[key] = (sum[key] ?? 0) + pair.deltas[key];
    }
    sum.candidateOverrideCount = (sum.candidateOverrideCount ?? 0) + pair.treatment.candidateOverrideCount;
    sum.candidateOverrideContactReductionCount = (sum.candidateOverrideContactReductionCount ?? 0) + pair.treatment.candidateOverrideContactReductionCount;
    sum.candidateOverrideOffroadReductionCount = (sum.candidateOverrideOffroadReductionCount ?? 0) + pair.treatment.candidateOverrideOffroadReductionCount;
    return sum;
  }, {});
  console.log(JSON.stringify({
    pairCount: result.pairCount,
    candidateCostLimit: result.candidateCostLimit,
    candidateMode: options.candidateMode,
    candidateCooldownSeconds: options.candidateCooldownSeconds,
    candidateMinPredictedOffroadSeconds: options.candidateMinPredictedOffroadSeconds,
    totals,
    output: path.resolve(options.output)
  }, null, 2));
}
