import { RoadPatternEngine } from './RoadPatternEngine.js';

let activeRoadPatternPath = null;

export function activateRoadPatternPath(options = {}) {
  activeRoadPatternPath = new RoadPatternEngine(options);
  return activeRoadPatternPath;
}

export function clearRoadPatternPath() {
  activeRoadPatternPath = null;
}

export function getActiveRoadPatternPath() {
  return activeRoadPatternPath;
}
