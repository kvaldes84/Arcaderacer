export const ROAD_PATTERN_STEP = 4;
export const ROAD_PATTERN_MAX_HEADING = 0.18;
export const ROAD_PATTERN_MAX_ELEVATION = 24;
export const ROAD_PATTERN_ENVIRONMENT_SPAN = 3 * 1609.34;
export const ROAD_PATTERN_ENVIRONMENT_BLEND = 640;

const points = values => values.map(([t, value]) => Object.freeze([t, value]));

const definitions = [
  { id: 'straight', family: 'straight', length: [320, 560], intensity: 0, maxCurvature: 0, maxGrade: 0, directional: false, curve: points([[0, 0], [1, 0]]), grade: points([[0, 0], [1, 0]]) },
  { id: 'gentle-sweeper', family: 'sweeper', length: [360, 560], intensity: 1, maxCurvature: 0.00028, maxGrade: 0.004, directional: true, curve: points([[0, 0], [0.12, 0.18], [0.34, 0.82], [0.62, 1], [0.88, 0.24], [1, 0]]), grade: points([[0, 0], [0.25, 0.25], [0.55, 0], [0.8, -0.18], [1, 0]]) },
  { id: 'medium-turn', family: 'turn', length: [320, 440], intensity: 2, maxCurvature: 0.00048, maxGrade: 0.006, directional: true, curve: points([[0, 0], [0.12, 0.22], [0.32, 1], [0.58, 0.92], [0.84, 0.18], [1, 0]]), grade: points([[0, 0], [0.3, 0.2], [0.55, 0], [0.8, -0.2], [1, 0]]) },
  { id: 'sharp-turn', family: 'turn', length: [260, 340], intensity: 3, maxCurvature: 0.00068, maxGrade: 0.004, directional: true, curve: points([[0, 0], [0.16, 0.3], [0.38, 1], [0.58, 0.9], [0.82, 0.15], [1, 0]]), grade: points([[0, 0], [0.35, 0.15], [0.65, -0.12], [1, 0]]) },
  { id: 's-bend', family: 's-bend', length: [360, 520], intensity: 2, maxCurvature: 0.00043, maxGrade: 0.009, directional: true, curve: points([[0, 0], [0.14, 0.25], [0.30, 1], [0.48, 0.2], [0.66, -1], [0.86, -0.22], [1, 0]]), grade: points([[0, 0], [0.25, 0.45], [0.5, 0], [0.75, -0.45], [1, 0]]) },
  { id: 'chicane', family: 'chicane', length: [300, 420], intensity: 3, maxCurvature: 0.00048, maxGrade: 0.003, directional: true, curve: points([[0, 0], [0.15, 0.35], [0.30, 1], [0.43, 0.12], [0.58, -1], [0.74, -0.15], [0.88, 0.42], [1, 0]]), grade: points([[0, 0], [0.5, 0], [1, 0]]) },
  { id: 'tightening-turn', family: 'turn', length: [320, 440], intensity: 2, maxCurvature: 0.00055, maxGrade: 0.004, directional: true, curve: points([[0, 0], [0.18, 0.12], [0.42, 0.38], [0.68, 0.88], [0.88, 0.4], [1, 0]]), grade: points([[0, 0], [0.5, 0.12], [1, 0]]) },
  { id: 'opening-turn', family: 'turn', length: [320, 440], intensity: 1, maxCurvature: 0.00046, maxGrade: 0.004, directional: true, curve: points([[0, 0], [0.12, 0.88], [0.32, 0.72], [0.58, 0.42], [0.84, 0.12], [1, 0]]), grade: points([[0, 0], [0.5, -0.12], [1, 0]]) },
  { id: 'double-sweeper', family: 'double-sweeper', length: [360, 520], intensity: 2, maxCurvature: 0.00038, maxGrade: 0.005, directional: true, curve: points([[0, 0], [0.12, 0.65], [0.32, 0.85], [0.48, 0.12], [0.64, -0.78], [0.86, -0.65], [1, 0]]), grade: points([[0, 0], [0.35, 0.15], [0.68, -0.15], [1, 0]]) },
  { id: 'uphill', family: 'elevation', length: [420, 620], intensity: 1, maxCurvature: 0.00008, maxGrade: 0.022, directional: false, curve: points([[0, 0], [1, 0]]), grade: points([[0, 0], [0.14, 0.35], [0.38, 1], [0.68, 0.95], [0.9, 0.28], [1, 0]]) },
  { id: 'downhill', family: 'elevation', length: [420, 620], intensity: 1, maxCurvature: 0.00008, maxGrade: 0.022, directional: false, curve: points([[0, 0], [1, 0]]), grade: points([[0, 0], [0.14, -0.35], [0.38, -1], [0.68, -0.95], [0.9, -0.28], [1, 0]]) },
  { id: 'hill-crest', family: 'elevation', length: [360, 520], intensity: 2, maxCurvature: 0.00008, maxGrade: 0.026, directional: false, curve: points([[0, 0], [1, 0]]), grade: points([[0, 0], [0.18, 0.9], [0.38, 0.55], [0.52, 0], [0.72, -0.62], [0.88, -0.85], [1, 0]]) },
  { id: 'valley-dip', family: 'elevation', length: [360, 520], intensity: 2, maxCurvature: 0.00008, maxGrade: 0.026, directional: false, curve: points([[0, 0], [1, 0]]), grade: points([[0, 0], [0.18, -0.9], [0.38, -0.55], [0.52, 0], [0.72, 0.62], [0.88, 0.85], [1, 0]]) },
  { id: 'rolling-hills', family: 'elevation', length: [480, 720], intensity: 2, maxCurvature: 0.0001, maxGrade: 0.024, directional: false, curve: points([[0, 0], [1, 0]]), grade: points([[0, 0], [0.12, 0.72], [0.28, 0.15], [0.43, -0.72], [0.58, -0.12], [0.74, 0.68], [0.88, 0.1], [1, 0]]) },
  { id: 'climbing-curve', family: 'combined', length: [420, 600], intensity: 2, maxCurvature: 0.00038, maxGrade: 0.024, directional: true, curve: points([[0, 0], [0.16, 0.2], [0.38, 0.9], [0.68, 0.72], [0.9, 0.16], [1, 0]]), grade: points([[0, 0], [0.16, 0.35], [0.42, 1], [0.72, 0.8], [0.92, 0.2], [1, 0]]) },
  { id: 'descending-curve', family: 'combined', length: [420, 600], intensity: 2, maxCurvature: 0.00038, maxGrade: 0.024, directional: true, curve: points([[0, 0], [0.16, 0.2], [0.38, 0.9], [0.68, 0.72], [0.9, 0.16], [1, 0]]), grade: points([[0, 0], [0.16, -0.35], [0.42, -1], [0.72, -0.8], [0.92, -0.2], [1, 0]]) },
  { id: 'rolling-s-bend', family: 'combined', length: [460, 620], intensity: 3, maxCurvature: 0.0004, maxGrade: 0.022, directional: true, curve: points([[0, 0], [0.14, 0.25], [0.3, 0.9], [0.48, 0.1], [0.66, -0.9], [0.86, -0.2], [1, 0]]), grade: points([[0, 0], [0.2, 0.65], [0.42, 0.15], [0.62, -0.65], [0.84, -0.12], [1, 0]]) },
  { id: 'cresting-turn', family: 'combined', length: [400, 560], intensity: 3, maxCurvature: 0.00052, maxGrade: 0.024, directional: true, curve: points([[0, 0], [0.14, 0.2], [0.38, 1], [0.62, 0.72], [0.88, 0.12], [1, 0]]), grade: points([[0, 0], [0.2, 0.9], [0.42, 0.45], [0.55, 0], [0.76, -0.55], [0.9, -0.75], [1, 0]]) }
];

export const ROAD_PATTERN_CATALOG = Object.freeze(
  Object.fromEntries(definitions.map(definition => [
    definition.id,
    Object.freeze({
      ...definition,
      length: Object.freeze(definition.length),
      curve: Object.freeze(definition.curve),
      grade: Object.freeze(definition.grade)
    })
  ]))
);

export const ROAD_ENVIRONMENT_ORDER = Object.freeze(['coast', 'desert', 'forest', 'city', 'snow']);
const profile = values => Object.freeze({ ...values });

export const ROAD_ENVIRONMENT_PROFILES = Object.freeze({
  coast: profile({ straight: 1.4, 'gentle-sweeper': 1.7, 'medium-turn': 0.65, 'sharp-turn': 0.10, 's-bend': 1.1, chicane: 0.05, 'tightening-turn': 0.6, 'opening-turn': 1.2, 'double-sweeper': 0.7, uphill: 0.1, downhill: 0.1, 'hill-crest': 0.35, 'valley-dip': 0.25, 'rolling-hills': 0.6, 'climbing-curve': 0.4, 'descending-curve': 0.5, 'rolling-s-bend': 0.55, 'cresting-turn': 0.25 }),
  desert: profile({ straight: 2.0, 'gentle-sweeper': 1.4, 'medium-turn': 0.8, 'sharp-turn': 0.2, 's-bend': 0.45, chicane: 0.05, 'tightening-turn': 1.1, 'opening-turn': 0.9, 'double-sweeper': 0.65, uphill: 0.1, downhill: 0.1, 'hill-crest': 0.25, 'valley-dip': 0.2, 'rolling-hills': 0.4, 'climbing-curve': 0.2, 'descending-curve': 0.25, 'rolling-s-bend': 0.2, 'cresting-turn': 0.15 }),
  forest: profile({ straight: 0.45, 'gentle-sweeper': 0.8, 'medium-turn': 1.5, 'sharp-turn': 0.55, 's-bend': 1.7, chicane: 0.35, 'tightening-turn': 1.1, 'opening-turn': 0.75, 'double-sweeper': 1.0, uphill: 0.85, downhill: 0.85, 'hill-crest': 1.1, 'valley-dip': 1.0, 'rolling-hills': 1.25, 'climbing-curve': 1.2, 'descending-curve': 1.2, 'rolling-s-bend': 1.3, 'cresting-turn': 0.9 }),
  city: profile({ straight: 1.3, 'gentle-sweeper': 0.9, 'medium-turn': 1.2, 'sharp-turn': 0.4, 's-bend': 1.0, chicane: 1.0, 'tightening-turn': 0.7, 'opening-turn': 0.7, 'double-sweeper': 1.3, uphill: 0.05, downhill: 0.05, 'hill-crest': 0.1, 'valley-dip': 0.1, 'rolling-hills': 0.2, 'climbing-curve': 0.05, 'descending-curve': 0.05, 'rolling-s-bend': 0.4, 'cresting-turn': 0.1 }),
  snow: profile({ straight: 0.75, 'gentle-sweeper': 1.1, 'medium-turn': 0.85, 'sharp-turn': 0.2, 's-bend': 0.95, chicane: 0.05, 'tightening-turn': 0.45, 'opening-turn': 0.75, 'double-sweeper': 0.7, uphill: 1.3, downhill: 1.3, 'hill-crest': 1.1, 'valley-dip': 1.1, 'rolling-hills': 1.6, 'climbing-curve': 1.3, 'descending-curve': 1.3, 'rolling-s-bend': 1.1, 'cresting-turn': 1.2 })
});
