/**
 * Computes the chase-camera anchor while preserving the original game framing.
 *
 * The camera remains at a fixed world-vertical height above the player's
 * current road elevation. Its backward offset follows the road's horizontal
 * heading, while the look target follows the upcoming road in X/Z but keeps
 * the legacy current-road elevation plus the mode's anticipation offset.
 */
export function computeChaseCameraFraming(
  frame,
  targetFrame,
  {
    cameraLateral = 0,
    cameraHeight = 0,
    cameraDistance = 0,
    targetLateral = 0,
    targetHeight = 0
  } = {},
  out = {}
) {
  const values = [
    frame?.x, frame?.y, frame?.z,
    frame?.tangentX, frame?.tangentZ,
    frame?.lateralX, frame?.lateralY, frame?.lateralZ,
    targetFrame?.x, targetFrame?.z,
    targetFrame?.lateralX, targetFrame?.lateralY, targetFrame?.lateralZ,
    cameraLateral, cameraHeight, cameraDistance, targetLateral, targetHeight
  ];
  if (!values.every(Number.isFinite)) {
    throw new TypeError('Chase-camera framing requires finite route-frame values and offsets.');
  }
  if (cameraDistance < 0) {
    throw new RangeError('Chase-camera distance cannot be negative.');
  }

  const horizontalLength = Math.hypot(frame.tangentX, frame.tangentZ);
  const tangentX = horizontalLength > 1e-9 ? frame.tangentX / horizontalLength : 0;
  const tangentZ = horizontalLength > 1e-9 ? frame.tangentZ / horizontalLength : 1;

  out.positionX = frame.x + frame.lateralX * cameraLateral - tangentX * cameraDistance;
  out.positionY = frame.y + cameraHeight + frame.lateralY * cameraLateral;
  out.positionZ = frame.z + frame.lateralZ * cameraLateral - tangentZ * cameraDistance;

  out.targetX = targetFrame.x + targetFrame.lateralX * targetLateral;
  out.targetY = frame.y + targetHeight + targetFrame.lateralY * targetLateral;
  out.targetZ = targetFrame.z + targetFrame.lateralZ * targetLateral;
  return out;
}
