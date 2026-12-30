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
  'city-to-coast': defineTransition({
    id: 'city-to-coast', from: 'city', to: 'coast', lengthMeters: 2012.3,
    routeIntent: {
      character: 'urban-coastward-departure', geographicGoal: 'leave-city-and-approach-coast',
      elevationChangeMeters: -80, climateTrend: 'warmer-and-wetter',
      roadDeparture: { peakHeadingRadians: 1.57079632679, peakProgress: 0.5, settleProgress: 0.94 }
    },
    regions: [
      { id: 'urban-outskirts', start: 0, end: 0.24, blendIn: 0.08, blendOut: 0.12 },
      { id: 'rural-countryside', start: 0.14, end: 0.66, blendIn: 0.12, blendOut: 0.12 },
      { id: 'warm-lowlands', start: 0.38, end: 0.76, blendIn: 0.12, blendOut: 0.12 },
      { id: 'coastal-headland', start: 0.68, end: 1, blendIn: 0.12, blendOut: 0.08 }
    ],
    landmarks: [
      { id: 'city-skyline-receding', at: 0.12, lifecycle: 'recede-behind-route' },
      { id: 'coastal-ridge', at: 0.52, lifecycle: 'approach-pass-recede' },
      { id: 'coastal-waterline', at: 0.88, lifecycle: 'introduce-destination' }
    ]
  }),
  'coast-to-forest': defineTransition({
    id: 'coast-to-forest', from: 'coast', to: 'forest', lengthMeters: 2012.3,
    routeIntent: {
      character: 'coastal-inland-ascent', geographicGoal: 'leave-beach-and-climb-wooded-highlands',
      elevationChangeMeters: 520, climateTrend: 'cooler-and-wetter',
      roadDeparture: { peakHeadingRadians: 3.14159265359, peakProgress: 0.5, settleProgress: 0.94 }
    },
    regions: [
      { id: 'coastal-headland', start: 0, end: 0.24, blendIn: 0.08, blendOut: 0.12 },
      { id: 'warm-lowlands', start: 0.14, end: 0.48, blendIn: 0.12, blendOut: 0.12 },
      { id: 'wooded-foothills', start: 0.36, end: 0.76, blendIn: 0.12, blendOut: 0.12 },
      { id: 'forest-mountain-edge', start: 0.68, end: 1, blendIn: 0.12, blendOut: 0.08 }
    ],
    landmarks: [
      { id: 'coastal-waterline-receding', at: 0.12, lifecycle: 'recede-behind-route' },
      { id: 'wooded-ridge', at: 0.54, lifecycle: 'approach-pass-recede' },
      { id: 'forest-canopy-line', at: 0.88, lifecycle: 'introduce-destination' }
    ]
  }),
  'forest-to-snow': defineTransition({
    id: 'forest-to-snow', from: 'forest', to: 'snow', lengthMeters: 2414,
    routeIntent: { character: 'forest-mountain-ascent', geographicGoal: 'climb-from-forest-to-alpine-snow', elevationChangeMeters: 1050, climateTrend: 'colder-and-snowier' },
    regions: [
      { id: 'forest-mountain-edge', start: 0, end: 0.28, blendIn: 0.08, blendOut: 0.12 },
      { id: 'mountain-forest', start: 0.18, end: 0.58, blendIn: 0.12, blendOut: 0.12 },
      { id: 'alpine-transition', start: 0.48, end: 0.82, blendIn: 0.12, blendOut: 0.12 },
      { id: 'alpine-pass', start: 0.72, end: 1, blendIn: 0.12, blendOut: 0.08 }
    ],
    landmarks: [
      { id: 'forest-valley-receding', at: 0.14, lifecycle: 'recede-behind-route' },
      { id: 'highland-ridge', at: 0.54, lifecycle: 'approach-pass-recede' },
      { id: 'alpine-summit', at: 0.9, lifecycle: 'introduce-destination' }
    ]
  }),
  'snow-to-forest': defineTransition({
    id: 'snow-to-forest', from: 'snow', to: 'forest', lengthMeters: 2414,
    routeIntent: { character: 'forest-mountain-descent', geographicGoal: 'descend-from-alpine-snow-to-forest-valley', elevationChangeMeters: -1050, climateTrend: 'warmer-and-wetter' },
    regions: [
      { id: 'alpine-pass', start: 0, end: 0.26, blendIn: 0.08, blendOut: 0.12 },
      { id: 'mountain-descent', start: 0.16, end: 0.52, blendIn: 0.12, blendOut: 0.12 },
      { id: 'mountain-forest', start: 0.4, end: 0.76, blendIn: 0.12, blendOut: 0.12 },
      { id: 'wooded-foothills', start: 0.68, end: 1, blendIn: 0.12, blendOut: 0.08 }
    ],
    landmarks: [
      { id: 'alpine-summit', at: 0.12, lifecycle: 'recede-behind-route' },
      { id: 'forest-valley', at: 0.54, lifecycle: 'approach-pass-recede' },
      { id: 'woodland-canopy', at: 0.9, lifecycle: 'introduce-destination' }
    ]
  }),
  'coast-to-desert': defineTransition({
    id: 'coast-to-desert', from: 'coast', to: 'desert', lengthMeters: 2012.3,
    routeIntent: {
      character: 'broad-inland-sweep', geographicGoal: 'leave-shoreline',
      elevationChangeMeters: 45, climateTrend: 'warmer-and-drier',
      roadDeparture: { peakHeadingRadians: 3.14159265359, peakProgress: 0.5, settleProgress: 0.94 }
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
    routeIntent: { character: 'rolling-foothill-approach', geographicGoal: 'enter-wooded-highlands', elevationChangeMeters: 260, climateTrend: 'cooler-and-wetter' },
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
    routeIntent: { character: 'woodland-to-urban-approach', geographicGoal: 'enter-urban-district', elevationChangeMeters: -90, climateTrend: 'managed-and-built' },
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
    routeIntent: {
      character: 'sustained-highland-ascent', geographicGoal: 'leave-urban-core-and-enter-alpine-region',
      elevationChangeMeters: 1050, climateTrend: 'colder-and-snowier',
      roadDeparture: { peakHeadingRadians: -0.14, peakProgress: 0.5, settleProgress: 0.9 }
    },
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
    routeIntent: { character: 'long-alpine-descent', geographicGoal: 'descend-to-coastal-lowland', elevationChangeMeters: -1150, climateTrend: 'warmer-and-wetter' },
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
