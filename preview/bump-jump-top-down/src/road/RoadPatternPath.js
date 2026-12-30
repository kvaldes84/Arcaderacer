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

/**
 * Transitional compatibility seam: Game owns and disposes the session; legacy
 * roadX/roadY and camera consumers resolve it through this narrow provider.
 * Bump & Jump clears this seam and retains its independent road path.
 */
export function activateRoadRouteSession(session) {
  if (!session || typeof session.samplePosition !== 'function' ||
      typeof session.sampleX !== 'function' || typeof session.sampleY !== 'function') {
    throw new TypeError('Active route session must expose position and road-axis sampling.');
  }
  activeRoadPatternPath = session;
  return session;
}
