import {
  ROAD_ENVIRONMENT_ORDER,
  ROAD_PATTERN_ENVIRONMENT_SPAN
} from './RoadPatternCatalog.js';

const clamp = (value, min, max) => Math.max(min, Math.min(max, value));
const smoothstep = value => {
  const t = clamp(value, 0, 1);
  return t * t * (3 - 2 * t);
};
const blendMaps = (from, to, t) => {
  const result = {};
  const keys = new Set([...Object.keys(from || {}), ...Object.keys(to || {})]);
  for (const key of keys) result[key] = (from?.[key] ?? 1) +
    ((to?.[key] ?? 1) - (from?.[key] ?? 1)) * t;
  return result;
};

const phase = (id, start, end, weights) => Object.freeze({
  id, start, end, weights: Object.freeze(weights)
});

export const ROAD_EXPERIENCE_PROFILES = Object.freeze({
  'forest-mountain-pass-v1': Object.freeze({
    id: 'forest-mountain-pass-v1',
    environment: 'forest',
    cycleDistance: ROAD_PATTERN_ENVIRONMENT_SPAN,
    blendDistance: 260,
    phases: Object.freeze([
      phase('forest-approach', 0, 520, {
        'mountain-ascent': 0, 'mountain-descent': 0,
        'mountain-steep-ascent': 0, 'mountain-steep-descent': 0,
        'mountain-very-steep-ascent': 0, 'mountain-very-steep-descent': 0,
        'mountain-extreme-ascent': 0, 'mountain-extreme-descent': 0,
        'mountain-climbing-sweeper': 0, 'mountain-descending-sweeper': 0,
        'mountain-ridge-traverse': 0, 'mountain-crest': 0, 'mountain-valley': 0
      }),
      phase('sustained-ascent', 520, 1650, {
        'mountain-ascent': 2.8, 'mountain-descent': 0,
        'mountain-steep-ascent': 0.72, 'mountain-steep-descent': 0,
        'mountain-very-steep-ascent': 0.24, 'mountain-very-steep-descent': 0,
        'mountain-extreme-ascent': 0.10, 'mountain-extreme-descent': 0,
        'mountain-climbing-sweeper': 1.65, 'mountain-descending-sweeper': 0,
        'mountain-ridge-traverse': 0.35, 'mountain-crest': 0.04, 'mountain-valley': 0
      }),
      phase('ridge-traverse', 1650, 2450, {
        'mountain-ascent': 0.35, 'mountain-descent': 0.12,
        'mountain-steep-ascent': 0.08, 'mountain-steep-descent': 0.04,
        'mountain-very-steep-ascent': 0.04, 'mountain-very-steep-descent': 0.02,
        'mountain-extreme-ascent': 0, 'mountain-extreme-descent': 0,
        'mountain-climbing-sweeper': 0.72, 'mountain-descending-sweeper': 0.35,
        'mountain-ridge-traverse': 2.2, 'mountain-crest': 0.85, 'mountain-valley': 0.12
      }),
      phase('ridge-crest', 2450, 3050, {
        'mountain-ascent': 0.18, 'mountain-descent': 0.18,
        'mountain-steep-ascent': 0.04, 'mountain-steep-descent': 0.04,
        'mountain-very-steep-ascent': 0.02, 'mountain-very-steep-descent': 0.02,
        'mountain-extreme-ascent': 0, 'mountain-extreme-descent': 0,
        'mountain-climbing-sweeper': 0.55, 'mountain-descending-sweeper': 0.55,
        'mountain-ridge-traverse': 0.75, 'mountain-crest': 2.5, 'mountain-valley': 0.35
      }),
      phase('sustained-descent', 3050, 4300, {
        'mountain-ascent': 0, 'mountain-descent': 2.8,
        'mountain-steep-ascent': 0, 'mountain-steep-descent': 0.72,
        'mountain-very-steep-ascent': 0, 'mountain-very-steep-descent': 0.24,
        'mountain-extreme-ascent': 0, 'mountain-extreme-descent': 0.10,
        'mountain-climbing-sweeper': 0, 'mountain-descending-sweeper': 1.65,
        'mountain-ridge-traverse': 0.35, 'mountain-crest': 0.08, 'mountain-valley': 0.25
      }),
      phase('valley-recovery', 4300, ROAD_PATTERN_ENVIRONMENT_SPAN, {
        'mountain-ascent': 0, 'mountain-descent': 0,
        'mountain-steep-ascent': 0, 'mountain-steep-descent': 0,
        'mountain-very-steep-ascent': 0, 'mountain-very-steep-descent': 0,
        'mountain-extreme-ascent': 0, 'mountain-extreme-descent': 0,
        'mountain-climbing-sweeper': 0, 'mountain-descending-sweeper': 0,
        'mountain-ridge-traverse': 0, 'mountain-crest': 0, 'mountain-valley': 0
      })
    ])
  })
});

export const ROAD_EXPERIENCE_PROFILES = Object.freeze({
  ...ROAD_EXPERIENCE_PROFILES,
  'forest-uphill': createForestDirectionProfile('forest-uphill', 'uphill'),
  'forest-downhill': createForestDirectionProfile('forest-downhill', 'downhill')
});


const forestDirectionalWeights = (direction) => {
  const ascending = direction === 'uphill';
  const weights = {};
  for (const id of [
    'mountain-ascent', 'mountain-descent',
    'mountain-steep-ascent', 'mountain-steep-descent',
    'mountain-very-steep-ascent', 'mountain-very-steep-descent',
    'mountain-extreme-ascent', 'mountain-extreme-descent',
    'mountain-climbing-sweeper', 'mountain-descending-sweeper',
    'mountain-ridge-traverse', 'mountain-crest', 'mountain-valley'
  ]) weights[id] = 0;
  if (ascending) Object.assign(weights, {
    'mountain-ascent': 2.8, 'mountain-steep-ascent': 0.72,
    'mountain-very-steep-ascent': 0.24, 'mountain-extreme-ascent': 0.10,
    'mountain-climbing-sweeper': 1.65, 'mountain-ridge-traverse': 0.35
  });
  else Object.assign(weights, {
    'mountain-descent': 2.8, 'mountain-steep-descent': 0.72,
    'mountain-very-steep-descent': 0.24, 'mountain-extreme-descent': 0.10,
    'mountain-descending-sweeper': 1.65, 'mountain-ridge-traverse': 0.35,
    'mountain-valley': 0.2
  });
  return Object.freeze(weights);
};
const zeroForestWeights = forestDirectionalWeights('level');
const createForestDirectionProfile = (id, direction) => Object.freeze({
  id,
  environment: 'forest',
  cycleDistance: ROAD_PATTERN_ENVIRONMENT_SPAN,
  blendDistance: 260,
  phases: Object.freeze([
    phase('forest-' + direction + '-approach', 0, 520, zeroForestWeights),
    phase('forest-sustained-' + direction, 520, 3650, forestDirectionalWeights(direction)),
    phase('forest-' + direction + '-recovery', 3650, ROAD_PATTERN_ENVIRONMENT_SPAN, zeroForestWeights)
  ])
});

export const ROAD_ENVIRONMENT_EXPERIENCES = Object.freeze({
  forest: 'forest-mountain-pass-v1'
});
export const ROAD_EXPERIENCE_CONTROLLED_PATTERNS = Object.freeze([
  'mountain-ascent', 'mountain-descent',
  'mountain-steep-ascent', 'mountain-steep-descent',
  'mountain-very-steep-ascent', 'mountain-very-steep-descent',
  'mountain-extreme-ascent', 'mountain-extreme-descent',
  'mountain-climbing-sweeper', 'mountain-descending-sweeper',
  'mountain-ridge-traverse', 'mountain-crest', 'mountain-valley'
]);

export function sampleRoadExperienceWeights(profile, distance, cycleIndex = 0, wrap = false) {
  if (!profile || !Array.isArray(profile.phases) || !profile.phases.length) return {};
  const d = clamp(distance, 0, profile.cycleDistance);
  const phases = profile.phases;
  let index = phases.findIndex(item => d >= item.start && d < item.end);
  if (index < 0) index = phases.length - 1;
  const current = phases[index];
  const previous = phases[index - 1] || null;
  const next = phases[index + 1] || (wrap ? phases[0] : null);
  const halfBlend = profile.blendDistance * 0.5;

  if (previous && d < current.start + halfBlend) {
    const t = smoothstep((d - (current.start - halfBlend)) / profile.blendDistance);
    return blendMaps(previous.weights, current.weights, t);
  }
  if (next && d > current.end - halfBlend) {
    const t = smoothstep((d - (current.end - halfBlend)) / profile.blendDistance);
    return blendMaps(current.weights, next.weights, t);
  }
  return current.weights;
}

export function getRoadExperienceEnvironmentIndex(environment) {
  return ROAD_ENVIRONMENT_ORDER.indexOf(environment);
}
