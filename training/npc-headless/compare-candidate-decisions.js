import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { collectNpcExpertEpisode, parseNpcCollectionArgs } from './collect-expert.js';
import { selectSafetyImprovementCandidate } from './candidate-rollout.js';

// Off-road mode is kept separate from contact mode so forecast false positives do not contaminate the off-road signal.
export function extractOutcomeWindow(stepMetrics, startTime, durationSeconds = 1) {
  if (!Array.isArray(stepMetrics) || !stepMetrics.length ||
      !Number.isFinite(startTime) || !Number.isFinite(durationSeconds) || durationSeconds <= 0) {
    return null;
  }
  let start = null;
  let end = null;
  for (const sample of stepMetrics) {
    if (sample.time < startTime - 1e-8) start = sample;
    if (sample.time <= startTime + durationSeconds + 1e-8) end = sample;
    else break;
  }
  if (!start || !end || end.time <= start.time) return null;
  const delta = key => Number((end[key] - start[key]).toFixed(5));
  const activeTime = end.npcActiveTime - start.npcActiveTime;
  const speedDistance = end.npcSpeedDistance - start.npcSpeedDistance;
  return {
    startTime: start.time,
    endTime: end.time,
    durationSeconds: Number((end.time - start.time).toFixed(5)),
    npcTrafficContactCount: delta('npcTrafficContactCount'),
    npcTrafficCollisionEvents: delta('npcTrafficCollisionEvents'),
    npcPlayerContactEvents: delta('npcPlayerContactEvents'),
    npcBarrierImpactCount: delta('npcBarrierImpactCount'),
    npcOffroadSeconds: delta('npcOffroadSeconds'),
    npcAverageSpeed: activeTime > 0 ? Number((speedDistance / activeTime).toFixed(5)) : null,
    npcTotalDistance: delta('npcTotalDistance')
  };
}

export function selectCandidateForTarget(evaluation, targetMode = 'best', maxPlannerCostDelta = 20, minPlannerOffroadSeconds = 0.63) {
  if (targetMode === 'offroad') {
    const planner = evaluation?.plannerChoice;
    if (!planner || !evaluation.plannerChoiceSafetyDominated || planner.offroadSeconds < minPlannerOffroadSeconds) return null;
    const alternative = evaluation.safetyDominators
      .filter(candidate => candidate.plannerCostDelta <= maxPlannerCostDelta &&
        candidate.offroadSeconds <= planner.offroadSeconds - 0.05)
      .sort((a, b) =>
        (planner.offroadSeconds - b.offroadSeconds) - (planner.offroadSeconds - a.offroadSeconds) ||
        a.plannerCostDelta - b.plannerCostDelta
      )[0] ?? null;
    return alternative ? { ...alternative, overrideReason: 'predicted-offroad-reduction' } : null;
  }
  if (targetMode === 'contact') {
    const planner = evaluation?.plannerChoice;
    if (!planner || !evaluation.plannerChoiceSafetyDominated) return null;
    const alternative = evaluation.safetyDominators
      .filter(candidate => candidate.plannerCostDelta <= maxPlannerCostDelta &&
        candidate.collisionCount < planner.collisionCount)
      .sort((a, b) =>
        (planner.collisionCount - b.collisionCount) - (planner.collisionCount - a.collisionCount) ||
        a.plannerCostDelta - b.plannerCostDelta
      )[0] ?? null;
    return alternative ? { ...alternative, overrideReason: 'predicted-contact-reduction' } : null;
  }
  return selectSafetyImprovementCandidate(evaluation, { maxPlannerCostDelta });
}

function selectTarget(candidates, targetMode = 'best') {
  const compare = targetMode === 'offroad'
    ? (a, b) => b.predictedOffroadReduction - a.predictedOffroadReduction ||
      a.plannerCostDelta - b.plannerCostDelta
    : targetMode === 'contact'
      ? (a, b) => b.predictedContactReduction - a.predictedContactReduction ||
        a.plannerCostDelta - b.plannerCostDelta
      : (a, b) => b.predictedContactReduction - a.predictedContactReduction ||
        b.predictedOffroadReduction - a.predictedOffroadReduction ||
        a.plannerCostDelta - b.plannerCostDelta;
  return candidates.sort((a, b) => compare(a, b) ||
    a.context.simulationTimeSeconds - b.context.simulationTimeSeconds)[0] ?? null;
}

export function runSingleDecisionCandidateComparison(options, {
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
          const candidates = [];
          const baselineResult = runEpisode({
            ...episode,
            onSample: () => {},
            captureStepMetrics: true,
            onCandidateEvaluation: ({ context, evaluation, diagnostic }) => {
              const alternative = selectCandidateForTarget(
                evaluation, options.targetMode ?? 'best', options.candidateCostLimit,
                options.candidateMinPredictedOffroadSeconds ?? 0.63
              );
              if (!alternative) return;
              const planner = evaluation.plannerChoice;
              candidates.push({
                context,
                targetOffset: alternative.targetOffset,
                plannerCostDelta: alternative.plannerCostDelta,
                predictedContactReduction: planner.collisionCount - alternative.collisionCount,
                predictedOffroadReduction: Number((planner.offroadSeconds - alternative.offroadSeconds).toFixed(5)),
                predictedPlannerOffroadSeconds: planner.offroadSeconds,
                egoLateral: diagnostic.ego.lateral,
                egoUsableHalfWidth: diagnostic.ego.usableHalfWidth,
                egoLateralRatio: Number((Math.abs(diagnostic.ego.lateral) / diagnostic.ego.usableHalfWidth).toFixed(5)),
                overrideReason: alternative.overrideReason
              });
            }
          });
          const target = selectTarget(candidates.filter(candidate =>
            candidate.context.simulationTimeSeconds <= options.seconds - 1.05
          ), options.targetMode ?? 'best');
          let treatmentResult = null;
          let baselineWindow = null;
          let treatmentWindow = null;
          let deltas = null;
          let preDecisionParity = null;
          if (target) {
            treatmentResult = runEpisode({
              ...episode,
              onSample: () => {},
              captureStepMetrics: true,
              candidateOverrideAt: {
                racerId: target.context.racerId,
                decisionIndex: target.context.decisionIndex,
                targetOffset: target.targetOffset,
                maxPlannerCostDelta: options.candidateCostLimit
              }
            });
            baselineWindow = extractOutcomeWindow(
              baselineResult.stepMetrics, target.context.simulationTimeSeconds, 1
            );
            treatmentWindow = extractOutcomeWindow(
              treatmentResult.stepMetrics, target.context.simulationTimeSeconds, 1
            );
            const preDecision = (result) => {
              const sample = result.stepMetrics.filter(item =>
                item.time < target.context.simulationTimeSeconds - 1e-8
              ).at(-1);
              return sample ? [
                sample.npcTrafficContactCount, sample.npcTrafficCollisionEvents,
                sample.npcPlayerContactEvents, sample.npcBarrierImpactCount,
                sample.npcOffroadSeconds, sample.npcSpeedDistance,
                sample.npcActiveTime, sample.npcTotalDistance
              ] : null;
            };
            preDecisionParity = JSON.stringify(preDecision(baselineResult)) ===
              JSON.stringify(preDecision(treatmentResult));
            if (baselineWindow && treatmentWindow) {
              deltas = {};
              for (const key of Object.keys(baselineWindow)) {
                if (key === 'startTime' || key === 'endTime' || key === 'durationSeconds') continue;
                deltas[key] = Number.isFinite(baselineWindow[key]) && Number.isFinite(treatmentWindow[key])
                  ? Number((treatmentWindow[key] - baselineWindow[key]).toFixed(5)) : null;
              }
            }
          }
          const pair = {
            schemaVersion: 1,
            evaluation: 'single-decision-paired-racesim-counterfactual',
            context: { ...episode, candidateCostLimit: options.candidateCostLimit, targetMode: options.targetMode ?? 'best', candidateMinPredictedOffroadSeconds: options.candidateMinPredictedOffroadSeconds ?? 0.63 },
            targetDecision: target,
            baselineWindow,
            treatmentWindow,
            deltas,
            treatmentOverrideApplied: treatmentResult?.candidateOverrideCount === 1,
            treatmentOverrideContext: treatmentResult?.candidateOverrideAppliedAt ?? null,
            preDecisionParity
          };
          pairs.push(pair);
          onPair(pair);
        }
      }
    }
  }
  return {
    pairCount: pairs.length,
    targetedPairCount: pairs.filter(pair => pair.targetDecision).length,
    successfulOverrideCount: pairs.filter(pair => pair.treatmentOverrideApplied).length,
    candidateCostLimit: options.candidateCostLimit,
    pairs
  };
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const args = process.argv.slice(2);
  const costArg = args.find(arg => arg.startsWith('--candidate-cost-limit='));
  const targetArg = args.find(arg => arg.startsWith('--candidate-target='));
  const riskArg = args.find(arg => arg.startsWith('--candidate-min-predicted-offroad='));
  const candidateCostLimit = Number(costArg?.split('=')[1] ?? 20);
  const targetMode = targetArg?.split('=')[1] ?? 'best';
  const candidateMinPredictedOffroadSeconds = Number(riskArg?.split('=')[1] ?? 0.63);
  if (!Number.isFinite(candidateMinPredictedOffroadSeconds) || candidateMinPredictedOffroadSeconds < 0) {
    throw new RangeError('candidate-min-predicted-offroad must be non-negative');
  }
  if (!['best', 'contact', 'offroad'].includes(targetMode)) {
    throw new RangeError('candidate-target must be best, contact, or offroad');
  }
  if (!Number.isFinite(candidateCostLimit) || candidateCostLimit < 0) {
    throw new RangeError('candidate-cost-limit must be a non-negative number');
  }
  const options = parseNpcCollectionArgs(args.filter(arg =>
    !arg.startsWith('--candidate-cost-limit=') && !arg.startsWith('--candidate-target=') &&
    !arg.startsWith('--candidate-min-predicted-offroad=')
  ));
  options.candidateCostLimit = candidateCostLimit;
  options.targetMode = targetMode;
  options.candidateMinPredictedOffroadSeconds = candidateMinPredictedOffroadSeconds;
  fs.mkdirSync(path.dirname(path.resolve(options.output)), { recursive: true });
  const stream = fs.createWriteStream(options.output, { encoding: 'utf8' });
  const result = runSingleDecisionCandidateComparison(options, {
    onPair: pair => stream.write(JSON.stringify(pair) + '\n')
  });
  await new Promise((resolve, reject) => {
    stream.once('finish', resolve);
    stream.once('error', reject);
    stream.end();
  });
  const valid = result.pairs.filter(pair => pair.deltas);
  const totals = valid.reduce((sum, pair) => {
    for (const [key, value] of Object.entries(pair.deltas)) {
      if (Number.isFinite(value)) sum[key] = (sum[key] ?? 0) + value;
    }
    return sum;
  }, {});
  console.log(JSON.stringify({
    pairCount: result.pairCount,
    targetedPairCount: result.targetedPairCount,
    successfulOverrideCount: result.successfulOverrideCount,
    candidateCostLimit: result.candidateCostLimit,
    targetMode: options.targetMode,
    candidateMinPredictedOffroadSeconds: options.candidateMinPredictedOffroadSeconds,
    pairedOutcomeDeltaTotals: totals,
    output: path.resolve(options.output)
  }, null, 2));
}
