import { getGeographicRegion } from './GeographicRegionCatalog.js';

const freezeRegions = regions => Object.freeze(regions.map(entry => Object.freeze({ ...entry })));
const freezeLandmarks = landmarks => Object.freeze(landmarks.map(entry => Object.freeze({ ...entry })));

function defineTransition({ id, from, to, lengthMeters, routeIntent, regions, landmarks }) {
  const profile = Object.freeze({
    id, from, to, lengthMeters,
    routeIntent: Object.freeze({ ...routeIntent }),
    regions: freezeRegions(regions),
    landmarks: freezeLandmarks(landmarks)
  });
  validateGeographicTransitionProfile(profile);
  return profile;
}

export const GEOGRAPHIC_TRANSITION_CATALOG = Object.freeze({
  'coast-to-desert': defineTransition({
    id: 'coast-to-desert', from: 'coast', to: 'desert', lengthMeters: 2012.3,
    routeIntent: {
      character: 'broad-inland-sweep', geographicGoal: 'leave-shoreline',
      elevationChangeMeters: 30, lateralShiftMeters: 180,
      climateTrend: 'warmer-and-drier',
      shorelineCurveAmplitude: 8,
      shorelineRecessionMeters: 1200,
      shorelineRecessionTailMeters: 1200,
      coastVisibilityTailMeters: 1200
    },
    regions: [
      { id: 'coast-core', start: 0, end: 0.28, blendIn: 0.08, blendOut: 0.12 },
      { id: 'inland-coastal-hills', start: 0.14, end: 0.58, blendIn: 0.12, blendOut: 0.12 },
      { id: 'dry-foothills', start: 0.42, end: 0.84, blendIn: 0.12, blendOut: 0.12 },
      { id: 'arid-upland', start: 0.72, end: 1, blendIn: 0.12, blendOut: 0.08 }
    ],
    landmarks: [
      { id: 'coastal-headland', at: 0.12, lifecycle: 'recede-behind-route' },
      { id: 'inland-ridge', at: 0.48, lifecycle: 'approach-pass-recede' },
      { id: 'desert-mesa-field', at: 0.84, lifecycle: 'introduce-destination' }
    ]
  }),
  'desert-to-forest': defineTransition({
    id: 'desert-to-forest', from: 'desert', to: 'forest', lengthMeters: 2012.3,
    routeIntent: { character: 'rolling-foothill-approach', geographicGoal: 'enter-wooded-highlands', elevationChangeMeters: 0, lateralShiftMeters: 0, climateTrend: 'cooler-and-wetter' },
    regions: [
      { id: 'arid-upland', start: 0, end: 0.25, blendIn: 0.08, blendOut: 0.12 },
      { id: 'open-upland', start: 0.12, end: 0.5, blendIn: 0.12, blendOut: 0.12 },
      { id: 'dry-grassland', start: 0.36, end: 0.7, blendIn: 0.12, blendOut: 0.12 },
      { id: 'wooded-foothills', start: 0.56, end: 0.88, blendIn: 0.12, blendOut: 0.12 },
      { id: 'forest-mountain-edge', start: 0.76, end: 1, blendIn: 0.12, blendOut: 0.08 }
    ],
    landmarks: [
      { id: 'weathered-mesa', at: 0.16, lifecycle: 'recede-behind-route' },
      { id: 'wooded-ridge', at: 0.64, lifecycle: 'approach-pass-recede' },
      { id: 'forest-canopy-line', at: 0.9, lifecycle: 'introduce-destination' }
    ]
  }),
  'forest-to-city': defineTransition({
    id: 'forest-to-city', from: 'forest', to: 'city', lengthMeters: 2012.3,
    routeIntent: { character: 'woodland-to-urban-approach', geographicGoal: 'enter-urban-district', elevationChangeMeters: 0, lateralShiftMeters: 0, climateTrend: 'managed-and-built' },
    regions: [
      { id: 'forest-rural-edge', start: 0, end: 0.3, blendIn: 0.08, blendOut: 0.12 },
      { id: 'rural-countryside', start: 0.18, end: 0.56, blendIn: 0.12, blendOut: 0.12 },
      { id: 'suburban-fringe', start: 0.44, end: 0.82, blendIn: 0.12, blendOut: 0.12 },
      { id: 'urban-outskirts', start: 0.7, end: 1, blendIn: 0.12, blendOut: 0.08 }
    ],
    landmarks: [
      { id: 'forest-edge-clearance', at: 0.2, lifecycle: 'approach-pass-recede' },
      { id: 'distant-city-skyline', at: 0.62, lifecycle: 'grow-through-approach' },
      { id: 'urban-entry-structure', at: 0.9, lifecycle: 'approach-pass-recede' }
    ]
  }),
  'city-to-snow': defineTransition({
    id: 'city-to-snow', from: 'city', to: 'snow', lengthMeters: 2414,
    routeIntent: { character: 'sustained-highland-ascent', geographicGoal: 'enter-alpine-region', elevationChangeMeters: 0, lateralShiftMeters: 0, climateTrend: 'colder-and-snowier' },
    regions: [
      { id: 'urban-outskirts', start: 0, end: 0.24, blendIn: 0.08, blendOut: 0.12 },
      { id: 'industrial-outskirts', start: 0.14, end: 0.44, blendIn: 0.12, blendOut: 0.12 },
      { id: 'rural-uplands', start: 0.34, end: 0.66, blendIn: 0.12, blendOut: 0.12 },
      { id: 'mountain-forest', start: 0.56, end: 0.86, blendIn: 0.12, blendOut: 0.12 },
      { id: 'alpine-transition', start: 0.76, end: 1, blendIn: 0.12, blendOut: 0.08 }
    ],
    landmarks: [
      { id: 'city-skyline-receding', at: 0.18, lifecycle: 'recede-behind-route' },
      { id: 'distant-snow-peaks', at: 0.48, lifecycle: 'grow-through-approach' },
      { id: 'alpine-pass-marker', at: 0.9, lifecycle: 'approach-pass-recede' }
    ]
  }),
  'snow-to-coast': defineTransition({
    id: 'snow-to-coast', from: 'snow', to: 'coast', lengthMeters: 2414,
    routeIntent: { character: 'long-alpine-descent', geographicGoal: 'descend-to-coastal-lowland', elevationChangeMeters: -30, lateralShiftMeters: -180, climateTrend: 'warmer-and-wetter' },
    regions: [
      { id: 'alpine-pass', start: 0, end: 0.26, blendIn: 0.08, blendOut: 0.12 },
      { id: 'mountain-descent', start: 0.16, end: 0.5, blendIn: 0.12, blendOut: 0.12 },
      { id: 'mountain-forest', start: 0.4, end: 0.72, blendIn: 0.12, blendOut: 0.12 },
      { id: 'warm-lowlands', start: 0.62, end: 0.9, blendIn: 0.12, blendOut: 0.12 },
      { id: 'coastal-headland', start: 0.8, end: 1, blendIn: 0.12, blendOut: 0.08 }
    ],
    landmarks: [
      { id: 'alpine-summit', at: 0.12, lifecycle: 'recede-behind-route' },
      { id: 'forest-valley', at: 0.54, lifecycle: 'approach-pass-recede' },
      { id: 'coastal-waterline', at: 0.88, lifecycle: 'introduce-destination' }
    ]
  })
});

export function getGeographicTransitionProfile(from, to) {
  return GEOGRAPHIC_TRANSITION_CATALOG[from + '-to-' + to] || null;
}
export function listGeographicTransitionProfiles() {
  return Object.values(GEOGRAPHIC_TRANSITION_CATALOG);
}
export function validateGeographicTransitionProfile(profile) {
  if (!profile || typeof profile.id !== 'string' || !profile.id ||
      typeof profile.from !== 'string' || typeof profile.to !== 'string' ||
      profile.from === profile.to || !Number.isFinite(profile.lengthMeters) ||
      profile.lengthMeters <= 0 || !Array.isArray(profile.regions) || !profile.regions.length) {
    throw new TypeError('Geographic transition profile has an invalid identity, length or region sequence.');
  }
  const intent = profile.routeIntent;
  if (!intent || !Number.isFinite(intent.lateralShiftMeters) ||
      !Number.isFinite(intent.elevationChangeMeters)) {
    throw new TypeError('Geographic transition ' + profile.id + ' requires finite route intent values.');
  }
  for (const key of ['shorelineCurveAmplitude', 'shorelineRecessionMeters', 'shorelineRecessionTailMeters', 'coastVisibilityTailMeters']) {
    if (intent[key] !== undefined && (!Number.isFinite(intent[key]) || intent[key] < 0)) {
      throw new RangeError('Invalid geographic route-intent value ' + key + ' in transition ' + profile.id + '.');
    }
  }
  if (profile.regions[0].start !== 0 || profile.regions[profile.regions.length - 1].end !== 1) {
    throw new RangeError('Geographic transition regions must cover the complete journey.');
  }
  let previousStart = -1;
  for (const entry of profile.regions) {
    if (!getGeographicRegion(entry.id) ||
        !Number.isFinite(entry.start) || !Number.isFinite(entry.end) ||
        entry.start < 0 || entry.end > 1 || entry.end <= entry.start ||
        !Number.isFinite(entry.blendIn) || !Number.isFinite(entry.blendOut) ||
        entry.blendIn <= 0 || entry.blendOut <= 0 || entry.start < previousStart) {
      throw new RangeError('Invalid geographic region interval in transition ' + profile.id + '.');
    }
    previousStart = entry.start;
  }
  for (let i = 1; i < profile.regions.length; i++) {
    if (profile.regions[i].start > profile.regions[i - 1].end) {
      throw new RangeError('Geographic transition ' + profile.id + ' contains a region gap.');
    }
  }
  for (const landmark of profile.landmarks) {
    if (!Number.isFinite(landmark.at) || landmark.at < 0 || landmark.at > 1 ||
        typeof landmark.id !== 'string' || !landmark.id) {
      throw new RangeError('Invalid landmark beat in transition ' + profile.id + '.');
    }
  }
  return true;
}
