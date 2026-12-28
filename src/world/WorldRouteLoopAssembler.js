import { buildRoadFrameTable } from './RoadFrameTable.js';
import { fitWorldRoadVerticalAlignment, validateWorldRoadVerticalAlignment } from './WorldRoadVerticalAlignment.js';
import { normalizeWorldSeed, deriveWorldSeed } from './WorldSeed.js';
import { createRouteCapacityReport } from './WorldRoutePlannerContracts.js';
import { WorldRoutePlanningError, WorldRouteSearch } from './WorldRouteSearch.js';
import { measureWorldRouteSelfIntersections } from './WorldRouteQualityAudit.js';

function distance2D(a, b) { return Math.hypot(b.x - a.x, b.z - a.z); }

function percentile(sortedValues, fraction) {
  if (!sortedValues.length) return 0;
  const position = Math.max(0, Math.min(sortedValues.length - 1, (sortedValues.length - 1) * fraction));
  const lower = Math.floor(position);
  const upper = Math.ceil(position);
  const blend = position - lower;
  return sortedValues[lower] + (sortedValues[upper] - sortedValues[lower]) * blend;
}

function measureFrameCurvature(frameTable, loopLengthMeters, sampleSpacingMeters) {
  const horizontal = [];
  const spatial = [];
  const derivatives = [];
  const scratch = {};
  const sampleCount = Math.max(1, Math.ceil(loopLengthMeters / sampleSpacingMeters));
  let maximumHorizontalCurvaturePerMeter = 0;
  let maximumSpatialCurvaturePerMeter = 0;
  let maximumCurvatureDerivativePerMeterSquared = 0;
  let maximumHorizontalCurvatureStationMeters = 0;
  let maximumSpatialCurvatureStationMeters = 0;
  let maximumCurvatureDerivativeStationMeters = 0;
  for (let i = 0; i < sampleCount; i++) {
    const stationMeters = i * loopLengthMeters / sampleCount;
    const frame = frameTable.sample(stationMeters, scratch);
    const horizontalValue = Math.abs(frame.curvature || 0);
    const spatialValue = Math.abs(frame.spatialCurvature || 0);
    const derivativeValue = Math.abs(frame.curvatureDerivative || 0);
    horizontal.push(horizontalValue);
    spatial.push(spatialValue);
    derivatives.push(derivativeValue);
    if (horizontalValue > maximumHorizontalCurvaturePerMeter) {
      maximumHorizontalCurvaturePerMeter = horizontalValue;
      maximumHorizontalCurvatureStationMeters = stationMeters;
    }
    if (spatialValue > maximumSpatialCurvaturePerMeter) {
      maximumSpatialCurvaturePerMeter = spatialValue;
      maximumSpatialCurvatureStationMeters = stationMeters;
    }
    if (derivativeValue > maximumCurvatureDerivativePerMeterSquared) {
      maximumCurvatureDerivativePerMeterSquared = derivativeValue;
      maximumCurvatureDerivativeStationMeters = stationMeters;
    }
  }
  horizontal.sort((a, b) => a - b);
  spatial.sort((a, b) => a - b);
  derivatives.sort((a, b) => a - b);
  return Object.freeze({
    frameCurvatureSampleCount: sampleCount,
    maximumCurvature: maximumHorizontalCurvaturePerMeter,
    maximumHorizontalCurvaturePerMeter,
    maximumHorizontalCurvatureStationMeters,
    horizontalCurvatureP50PerMeter: percentile(horizontal, 0.50),
    horizontalCurvatureP90PerMeter: percentile(horizontal, 0.90),
    horizontalCurvatureP95PerMeter: percentile(horizontal, 0.95),
    horizontalCurvatureP99PerMeter: percentile(horizontal, 0.99),
    maximumSpatialCurvaturePerMeter,
    maximumSpatialCurvatureStationMeters,
    spatialCurvatureP95PerMeter: percentile(spatial, 0.95),
    maximumCurvatureDerivativePerMeterSquared,
    maximumCurvatureDerivativeStationMeters
  });
}

function pointAtDistance(points, station) {
  const endStation = points[points.length - 1].station;
  const target = Math.max(0, Math.min(endStation, station));
  let low = 0, high = points.length - 1;
  while (low + 1 < high) {
    const mid = (low + high) >> 1;
    if (points[mid].station < target) low = mid;
    else high = mid;
  }
  const a = points[low], b = points[high];
  const span = Math.max(1e-9, b.station - a.station);
  const t = Math.max(0, Math.min(1, (target - a.station) / span));
  const lerp = (left, right) => left + (right - left) * t;
  const point = {
    x: lerp(a.x, b.x),
    z: lerp(a.z, b.z),
    station: target
  };
  if (Number.isFinite(a.y) && Number.isFinite(b.y)) point.y = lerp(a.y, b.y);
  if (Number.isFinite(a.terrainElevationMeters) && Number.isFinite(b.terrainElevationMeters)) {
    point.terrainElevationMeters = lerp(a.terrainElevationMeters, b.terrainElevationMeters);
  }
  if (Number.isFinite(a.cutFillMeters) && Number.isFinite(b.cutFillMeters)) {
    point.cutFillMeters = lerp(a.cutFillMeters, b.cutFillMeters);
  }
  return point;
}

function slicePolyline(points, startStation, endStation) {
  const length = points[points.length - 1].station;
  if (startStation < 0 || endStation > length || endStation <= startStation) {
    throw new RangeError('Route segment trim distances are outside the source corridor.');
  }
  const result = [pointAtDistance(points, startStation)];
  for (let i = 1; i < points.length - 1; i++) {
    if (points[i].station > startStation && points[i].station < endStation) {
      result.push({ ...points[i] });
    }
  }
  result.push(pointAtDistance(points, endStation));
  return result;
}

function preserveRoadProfile(sourcePoints, validatedPoints) {
  const localSource = sourcePoints.map(point => ({
    ...point,
    station: point.station - sourcePoints[0].station
  }));
  const result = [];
  let sourceIndex = 0;
  for (const validated of validatedPoints) {
    const target = validated.station;
    while (sourceIndex + 1 < localSource.length - 1 &&
        localSource[sourceIndex + 1].station < target) {
      sourceIndex++;
    }
    const a = localSource[sourceIndex];
    const b = localSource[Math.min(localSource.length - 1, sourceIndex + 1)];
    const span = Math.max(1e-9, b.station - a.station);
    const t = Math.max(0, Math.min(1, (target - a.station) / span));
    const roadElevation = a.y + (b.y - a.y) * t;
    const terrainElevation = validated.y;
    result.push({
      ...validated,
      y: roadElevation,
      terrainElevationMeters: terrainElevation,
      cutFillMeters: roadElevation - terrainElevation
    });
  }
  return result;
}

function tangentAtDistance(points, station, blendDistance, frameSpacing) {
  const length = points[points.length - 1].station;
  const delta = Math.min(blendDistance * 0.25, frameSpacing * 2);
  const before = pointAtDistance(points, Math.max(0, station - delta));
  const after = pointAtDistance(points, Math.min(length, station + delta));
  const dx = after.x - before.x;
  const dz = after.z - before.z;
  const magnitude = Math.hypot(dx, dz);
  if (magnitude < 1e-8) {
    throw new WorldRoutePlanningError('DEGENERATE_JOIN_TANGENT',
      'A corridor join has no stable horizontal tangent.');
  }
  return { x: dx / magnitude, z: dz / magnitude };
}

function createHermiteBlend(previous, previousStation, next, nextStation, blendDistance, config, search) {
  const previousLength = previous.points[previous.points.length - 1].station;
  const p0 = pointAtDistance(previous.points, previousStation);
  const p1 = pointAtDistance(next.points, nextStation);
  const previousPortal = pointAtDistance(previous.points, previousLength);
  const nextPortal = pointAtDistance(next.points, 0);
  if (distance2D(previousPortal, nextPortal) > 0.01 ||
      Math.abs((previousPortal.y ?? 0) - (nextPortal.y ?? 0)) > 0.01) {
    throw new WorldRoutePlanningError('PORTAL_PROFILE_DISCONTINUITY',
      'Core and connector road profiles do not meet at a common portal.',
      {
        previousPortal: { x: previousPortal.x, y: previousPortal.y, z: previousPortal.z },
        nextPortal: { x: nextPortal.x, y: nextPortal.y, z: nextPortal.z }
      });
  }
  const portal = {
    x: (previousPortal.x + nextPortal.x) * 0.5,
    z: (previousPortal.z + nextPortal.z) * 0.5,
    y: ((previousPortal.y ?? 0) + (nextPortal.y ?? 0)) * 0.5
  };
  const t0 = tangentAtDistance(previous.points, previousStation, blendDistance, config.frameSampleSpacingMeters);
  const tPreviousPortal = tangentAtDistance(previous.points, previousLength, blendDistance, config.frameSampleSpacingMeters);
  const tNextPortal = tangentAtDistance(next.points, 0, blendDistance, config.frameSampleSpacingMeters);
  const t1 = tangentAtDistance(next.points, nextStation, blendDistance, config.frameSampleSpacingMeters);
  const portalTangentX = tPreviousPortal.x + tNextPortal.x;
  const portalTangentZ = tPreviousPortal.z + tNextPortal.z;
  const portalTangentLength = Math.hypot(portalTangentX, portalTangentZ);
  if (portalTangentLength < 1e-6) {
    throw new WorldRoutePlanningError('INCOMPATIBLE_PORTAL_HEADINGS',
      'Adjacent core and connector headings cannot form a forward continuous transition.',
      { tangentDot: tPreviousPortal.x * tNextPortal.x + tPreviousPortal.z * tNextPortal.z });
  }
  const portalTangent = {
    x: portalTangentX / portalTangentLength,
    z: portalTangentZ / portalTangentLength
  };
  const halfSampleCount = Math.max(3,
    Math.ceil(blendDistance / config.frameSampleSpacingMeters) + 1);
  const tangentScaleFactors = [0.45, 0.6, 0.75, 0.9];
  const accepted = [];
  const failures = [];

  const appendHermiteSegment = (target, a, b, tangentA, tangentB, factor, sampleCount, profileAt) => {
    const scale = blendDistance * factor;
    const m0 = { x: tangentA.x * scale, z: tangentA.z * scale };
    const m1 = { x: tangentB.x * scale, z: tangentB.z * scale };
    for (let i = 0; i < sampleCount; i++) {
      if (target.length && i === 0) continue;
      const t = i / (sampleCount - 1);
      const t2 = t * t, t3 = t2 * t;
      const h00 = 2 * t3 - 3 * t2 + 1;
      const h10 = t3 - 2 * t2 + t;
      const h01 = -2 * t3 + 3 * t2;
      const h11 = t3 - t2;
      target.push({
        x: h00 * a.x + h10 * m0.x + h01 * b.x + h11 * m1.x,
        z: h00 * a.z + h10 * m0.z + h01 * b.z + h11 * m1.z,
        y: profileAt(t)
      });
    }
  };

  for (const factor of tangentScaleFactors) {
    const curve = [];
    appendHermiteSegment(curve, p0, portal, t0, portalTangent, factor,
      halfSampleCount, t => pointAtDistance(previous.points,
        previousStation + (previousLength - previousStation) * t).y);
    appendHermiteSegment(curve, portal, p1, portalTangent, t1, factor,
      halfSampleCount, t => pointAtDistance(next.points, nextStation * t).y);

    let station = 0;
    const profileCurve = curve.map((point, index) => {
      if (index > 0) station += distance2D(curve[index - 1], point);
      return { ...point, station };
    });
    try {
      const result = search.validatePolyline(curve, {
        sampleSpacingMeters: config.frameSampleSpacingMeters * 0.5
      });
      const preserved = preserveRoadProfile(profileCurve, result.points);
      const aligned = fitWorldRoadVerticalAlignment(preserved, {
        maximumSustainedGrade: config.maximumSustainedGrade,
        maximumExceptionalGrade: config.maximumExceptionalGrade,
        maximumExceptionalGradeDistanceMeters: config.maximumExceptionalGradeDistanceMeters,
        maximumVerticalDeviationMeters: config.maximumVerticalDeviationMeters,
        targetFromRoadProfile: true,
        startElevationMeters: p0.y,
        endElevationMeters: p1.y
      });
      const roadBlend = Object.freeze({
        ...result,
        points: aligned.points,
        metrics: Object.freeze({ ...result.metrics, ...aligned.metrics })
      });
      accepted.push({
        result: roadBlend,
        tangentScaleFactor: factor,
        minimumWaterClearanceMeters: roadBlend.metrics.minimumWaterClearanceMeters,
        maximumVerticalDeviationMeters: roadBlend.metrics.maximumVerticalDeviationMeters,
        maximumGradeChangePer100m: roadBlend.metrics.maximumGradeChangePer100m,
        maximumCurvature: roadBlend.metrics.maximumCurvature
      });
    } catch (error) {
      failures.push(Object.freeze({
        tangentScaleFactor: factor,
        code: error.code || 'JOIN_GEOGRAPHY_REJECTED',
        message: error.message,
        details: Object.freeze({ ...(error.details || {}) })
      }));
    }
  }

  if (!accepted.length) {
    throw new WorldRoutePlanningError('NO_FEASIBLE_HERMITE_JOIN',
      'No tested portal-following spline produced a geographically feasible core/connector join.',
      {
        failures: Object.freeze(failures),
        failureDiagnostics: JSON.stringify(failures),
        blendDistanceMeters: blendDistance
      });
  }
  accepted.sort((a, b) =>
    a.maximumGradeChangePer100m - b.maximumGradeChangePer100m ||
    a.maximumVerticalDeviationMeters - b.maximumVerticalDeviationMeters ||
    b.minimumWaterClearanceMeters - a.minimumWaterClearanceMeters ||
    a.maximumCurvature - b.maximumCurvature ||
    a.result.lengthMeters - b.result.lengthMeters ||
    a.tangentScaleFactor - b.tangentScaleFactor
  );
  return accepted[0].result;
}
function appendPoints(target, points, skipFirst) {
  const startIndex = target.length - (skipFirst ? 1 : 0);
  for (let i = skipFirst ? 1 : 0; i < points.length; i++) {
    target.push({ ...points[i] });
  }
  return { startIndex: Math.max(0, startIndex), endIndex: target.length - 1 };
}

function cumulativeStations(points) {
  const stations = new Float64Array(points.length);
  for (let i = 1; i < points.length; i++) {
    stations[i] = stations[i - 1] + distance2D(points[i - 1], points[i]);
  }
  return stations;
}
function cumulativeSpatialStations(points) {
  const stations = new Float64Array(points.length);
  for (let i = 1; i < points.length; i++) {
    stations[i] = stations[i - 1] + Math.hypot(
      points[i].x - points[i - 1].x,
      points[i].y - points[i - 1].y,
      points[i].z - points[i - 1].z
    );
  }
  return stations;
}

function spatialStationAtHorizontalStation(points, spatialStations, horizontalStation) {
  const target = Math.max(points[0].station,
    Math.min(points[points.length - 1].station, horizontalStation));
  let low = 0, high = points.length - 1;
  while (low + 1 < high) {
    const mid = (low + high) >> 1;
    if (points[mid].station < target) low = mid;
    else high = mid;
  }
  const a = points[low], b = points[high];
  const span = Math.max(1e-9, b.station - a.station);
  const t = Math.max(0, Math.min(1, (target - a.station) / span));
  return spatialStations[low] + (spatialStations[high] - spatialStations[low]) * t;
}

function sampleClosedRoute(points, length, station, out) {
  let target = station % length;
  if (target < 0) target += length;
  let low = 0, high = points.length - 1;
  while (low + 1 < high) {
    const mid = (low + high) >> 1;
    if (points[mid].station < target) low = mid;
    else high = mid;
  }
  const a = points[low], b = points[high];
  const span = Math.max(1e-9, b.station - a.station);
  const t = Math.max(0, Math.min(1, (target - a.station) / span));
  out.x = a.x + (b.x - a.x) * t;
  out.y = a.y + (b.y - a.y) * t;
  out.z = a.z + (b.z - a.z) * t;
  out.bankRadians = 0;
  return out;
}

function angleBetween(a, b) {
  const dot = Math.max(-1, Math.min(1,
    a.tangentX * b.tangentX + a.tangentY * b.tangentY + a.tangentZ * b.tangentZ));
  return Math.acos(dot);
}

function assembleCandidate({ world, config, network, search, candidate, routeSeed, joinCache }) {
  const blend = config.coreJoinBlendLengthMeters;
  const rawPoints = [];
  const coreRanges = {};
  const connectorRanges = {};
  const order = candidate.order;

  for (let i = 0; i < order.length; i++) {
    const regionId = order[i];
    const nextRegionId = order[(i + 1) % order.length];
    const pairId = regionId + '>' + nextRegionId;
    const core = network.coreCorridors[regionId].corridor;
    const connector = network.endlessConnectorsByPair[pairId];
    const nextCore = network.coreCorridors[nextRegionId].corridor;
    const coreLength = core.lengthMeters;
    const connectorLength = connector.lengthMeters;
    if (coreLength <= blend * 2 || connectorLength <= blend * 2) {
      throw new WorldRoutePlanningError('INSUFFICIENT_JOIN_RUNOUT',
        'A core or connector corridor is too short to support the configured smooth join blends.',
        { regionId, pairId, coreLength, connectorLength, blendLength: blend });
    }

    const coreSlice = slicePolyline(core.points, blend, coreLength - blend);
    const coreValidation = search.validatePolyline(coreSlice, {
      regionId, sampleSpacingMeters: config.frameSampleSpacingMeters * 0.5
    });
    const coreInterior = preserveRoadProfile(coreSlice, coreValidation.points);
    const connectorSlice = slicePolyline(connector.points, blend, connectorLength - blend);
    const connectorValidation = search.validatePolyline(connectorSlice, {
      sampleSpacingMeters: config.frameSampleSpacingMeters * 0.5
    });
    const connectorInterior = preserveRoadProfile(connectorSlice, connectorValidation.points);
    const outgoingJoinKey = 'core-exit:' + pairId;
    let outgoingBlend = joinCache.get(outgoingJoinKey);
    if (!outgoingBlend) {
      outgoingBlend = createHermiteBlend(
        core, coreLength - blend, connector, blend, blend, config, search
      );
      joinCache.set(outgoingJoinKey, outgoingBlend);
    }
    const incomingJoinKey = 'connector-exit:' + pairId;
    let incomingBlend = joinCache.get(incomingJoinKey);
    if (!incomingBlend) {
      incomingBlend = createHermiteBlend(
        connector, connectorLength - blend, nextCore, blend, blend, config, search
      );
      joinCache.set(incomingJoinKey, incomingBlend);
    }

    const coreAppend = appendPoints(rawPoints, coreInterior, i > 0);
    coreRanges[regionId] = { startIndex: coreAppend.startIndex, endIndex: coreAppend.endIndex };

    appendPoints(rawPoints, outgoingBlend.points, true);
    const connectorAppend = appendPoints(rawPoints, connectorInterior, true);
    appendPoints(rawPoints, incomingBlend.points, true);
    connectorRanges[pairId] = {
      startIndex: coreAppend.endIndex,
      endIndex: rawPoints.length - 1,
      connectorInteriorStartIndex: connectorAppend.startIndex,
      connectorInteriorEndIndex: connectorAppend.endIndex
    };
  }

  if (rawPoints.length < 4 || distance2D(rawPoints[0], rawPoints[rawPoints.length - 1]) > 1e-5) {
    throw new WorldRoutePlanningError('ENDLESS_LOOP_POSITION_SEAM_FAILED',
      'Assembled Endless route does not return to its exact starting position.');
  }

  const rawStations = cumulativeStations(rawPoints);
  const profileSourcePoints = rawPoints.map((point, index) => ({
    ...point,
    station: rawStations[index]
  }));
  const validatedLoop = search.validatePolyline(rawPoints, {
    sampleSpacingMeters: config.frameSampleSpacingMeters * 0.5
  });
  const preservedLoopPoints = preserveRoadProfile(profileSourcePoints, validatedLoop.points);
  const fittedLoop = fitWorldRoadVerticalAlignment(preservedLoopPoints, {
    maximumSustainedGrade: config.maximumSustainedGrade,
    maximumExceptionalGrade: config.maximumExceptionalGrade,
    maximumExceptionalGradeDistanceMeters: config.maximumExceptionalGradeDistanceMeters,
    maximumVerticalDeviationMeters: config.maximumVerticalDeviationMeters,
    targetFromRoadProfile: true,
    closedLoop: true
  });
  const validatedRoadProfile = validateWorldRoadVerticalAlignment(fittedLoop.points, {
    maximumSustainedGrade: config.maximumSustainedGrade,
    maximumExceptionalGrade: config.maximumExceptionalGrade,
    maximumExceptionalGradeDistanceMeters: config.maximumExceptionalGradeDistanceMeters,
    maximumVerticalDeviationMeters: config.maximumVerticalDeviationMeters,
    closedLoop: true
  });
  const alignedLoop = Object.freeze({
    points: validatedRoadProfile.points,
    metrics: Object.freeze({ ...fittedLoop.metrics, ...validatedRoadProfile.metrics })
  });
  const spatialStations = cumulativeSpatialStations(alignedLoop.points);
  const loopLengthMeters = spatialStations[spatialStations.length - 1];
  const routePoints = Object.freeze(alignedLoop.points.map((point, index) =>
    Object.freeze({ ...point, horizontalStationMeters: point.station, station: spatialStations[index] })
  ));
  const coreLengthsByRegion = {};
  const coreSections = {};
  for (const regionId of order) {
    const range = coreRanges[regionId];
    const startStation = spatialStationAtHorizontalStation(
      alignedLoop.points, spatialStations, rawStations[range.startIndex]
    );
    const endStation = spatialStationAtHorizontalStation(
      alignedLoop.points, spatialStations, rawStations[range.endIndex]
    );
    const lengthMeters = endStation - startStation;
    coreLengthsByRegion[regionId] = lengthMeters;
    coreSections[regionId] = Object.freeze({ startStation, endStation, lengthMeters });
  }
  const capacityReport = createRouteCapacityReport({
    requiredCoreLengthMeters: config.heatRequirement.requiredCoreLengthMeters,
    coreLengthsByRegion
  });
  if (!capacityReport.accepted) {
    throw new WorldRoutePlanningError('BLENDED_CUP_CORE_CAPACITY_REJECTED',
      'Join blending leaves insufficient continuous environment-core distance for the active Cup heat.',
      { capacityReport, blendLengthMeters: blend });
  }

  const connectorSections = {};
  for (const [pairId, range] of Object.entries(connectorRanges)) {
    const startStation = spatialStationAtHorizontalStation(
      alignedLoop.points, spatialStations, rawStations[range.startIndex]
    );
    const endStation = spatialStationAtHorizontalStation(
      alignedLoop.points, spatialStations, rawStations[range.endIndex]
    );
    connectorSections[pairId] = Object.freeze({
      startStation,
      endStation,
      lengthMeters: endStation - startStation,
      connectorInteriorStartStation: spatialStationAtHorizontalStation(
        alignedLoop.points, spatialStations, rawStations[range.connectorInteriorStartIndex]
      ),
      connectorInteriorEndStation: spatialStationAtHorizontalStation(
        alignedLoop.points, spatialStations, rawStations[range.connectorInteriorEndIndex]
      )
    });
  }

  const intersectionAudit = measureWorldRouteSelfIntersections(routePoints, {
    cellSizeMeters: Math.max(100, Math.min(250, config.planningCellSizeMeters)),
    closedLoop: true
  });
  if (intersectionAudit.conflictCount > 0) {
    const sectionAtStation = stationMeters => {
      for (const [regionId, section] of Object.entries(coreSections)) {
        if (stationMeters >= section.startStation && stationMeters <= section.endStation) {
          return 'core:' + regionId;
        }
      }
      for (const [pairId, section] of Object.entries(connectorSections)) {
        if (stationMeters >= section.startStation && stationMeters <= section.endStation) {
          return 'connector:' + pairId;
        }
      }
      return 'join-or-boundary';
    };
    const examples = intersectionAudit.examples.map(example => Object.freeze({
      ...example,
      firstSection: example.firstStationMeters === null ? null : sectionAtStation(example.firstStationMeters),
      secondSection: example.secondStationMeters === null ? null : sectionAtStation(example.secondStationMeters)
    }));
    throw new WorldRoutePlanningError('ENDLESS_LOOP_SELF_INTERSECTION',
      'The candidate Endless route crosses or overlaps itself in the horizontal world plane; the current world has no grade-separated road structures.',
      {
        regionOrder: Object.freeze([...order]),
        intersectionAudit: Object.freeze({ ...intersectionAudit, examples: Object.freeze(examples) }),
        coreSections: Object.freeze(coreSections),
        connectorSections: Object.freeze(connectorSections)
      });
  }

  const frameTable = buildRoadFrameTable(
    (station, out) => sampleClosedRoute(routePoints, loopLengthMeters, station, out),
    {
      loopLength: loopLengthMeters,
      sampleStep: config.frameSampleSpacingMeters,
      tangentStep: config.frameSampleSpacingMeters * 0.5
    }
  );
  const frameCurvatureMetrics = measureFrameCurvature(
    frameTable, loopLengthMeters, config.frameSampleSpacingMeters * 0.5
  );
  // Match the corridor-level 5% acceptance envelope. The fitter's smaller
  // tolerance is numerical; assembled frame curvature must not gain a looser
  // allowance at loop joins or during frame-table construction.
  if (frameCurvatureMetrics.maximumHorizontalCurvaturePerMeter >
      config.maximumHorizontalCurvaturePerMeter * 1.05) {
    throw new WorldRoutePlanningError(
      'ENDLESS_LOOP_CURVATURE_LIMIT_EXCEEDED',
      'The assembled Endless road-frame table exceeds the configured horizontal-curvature envelope.',
      {
        maximumHorizontalCurvaturePerMeter: frameCurvatureMetrics.maximumHorizontalCurvaturePerMeter,
        configuredMaximumHorizontalCurvaturePerMeter: config.maximumHorizontalCurvaturePerMeter,
        maximumHorizontalCurvatureStationMeters: frameCurvatureMetrics.maximumHorizontalCurvatureStationMeters
      }
    );
  }
  const startFrame = frameTable.sample(0, {});
  const endFrame = frameTable.sample(loopLengthMeters, {});
  const seam = Object.freeze({
    positionErrorMeters: Math.hypot(
      startFrame.x - endFrame.x,
      startFrame.y - endFrame.y,
      startFrame.z - endFrame.z
    ),
    tangentAngleRadians: angleBetween(startFrame, endFrame),
    lateralAngleRadians: Math.acos(Math.max(-1, Math.min(1,
      startFrame.lateralX * endFrame.lateralX +
      startFrame.lateralY * endFrame.lateralY +
      startFrame.lateralZ * endFrame.lateralZ
    )))
  });
  if (seam.positionErrorMeters > 0.01 || seam.tangentAngleRadians > 0.0008726646259971648 ||
      seam.lateralAngleRadians > 0.0008726646259971648) {
    throw new WorldRoutePlanningError('ENDLESS_LOOP_FRAME_SEAM_FAILED',
      'Assembled Endless route failed route-frame position, tangent or lateral seam validation.',
      { seam });
  }

  return Object.freeze({
    schemaVersion: 1,
    plannerVersion: config.plannerVersion,
    worldId: world.worldId,
    routeSeed,
    routeId: 'endless-loop:' + world.worldId + ':' + order.join('>') + ':s' + routeSeed.toString(16),
    regionOrder: Object.freeze([...order]),
    lengthMeters: loopLengthMeters,
    points: routePoints,
    coreSections: Object.freeze(coreSections),
    connectorSections: Object.freeze(connectorSections),
    capacityReport,
    metrics: Object.freeze({
      ...validatedLoop.metrics,
      ...alignedLoop.metrics,
      ...frameCurvatureMetrics,
      maximumPolylineCurvaturePerMeter: validatedLoop.metrics.maximumCurvature,
      horizontalLengthMeters: validatedLoop.lengthMeters,
      roadLengthMeters: loopLengthMeters
    }),
    seam,
    intersectionAudit,
    frameTable,
    cycleTieBreakSeed: candidate.tieBreakSeed,
    search: Object.freeze({
      routePointCount: validatedLoop.points.length,
      corridorProfileSampleSpacingMeters: Math.min(config.routeSampleSpacingMeters, config.frameSampleSpacingMeters),
      frameSampleSpacingMeters: config.frameSampleSpacingMeters,
      geometryValidationSampleSpacingMeters: config.frameSampleSpacingMeters * 0.5,
      joinBlendLengthMeters: blend
    })
  });
}

export function assembleWorldEndlessLoop({ world, config, network, routeSeed } = {}) {
  if (!network || network.worldId !== world?.worldId ||
      !network.coreCorridors || !network.endlessConnectorsByPair ||
      !Array.isArray(network.endlessCycleCandidates)) {
    throw new TypeError('Endless loop assembly requires a complete route network for the supplied world.');
  }
  const seed = normalizeWorldSeed(routeSeed ?? network.routeSeed);
  const search = new WorldRouteSearch(world, config);
  const failures = [];
  const acceptedCandidateSummaries = [];
  let selected = null;
  const joinCache = new Map();
  const compareCandidates = (a, b) =>
    a.lengthMeters - b.lengthMeters ||
    a.cycleTieBreakSeed - b.cycleTieBreakSeed;

  for (const candidate of network.endlessCycleCandidates) {
    try {
      const assembled = assembleCandidate({
        world, config, network, search, candidate, joinCache,
        routeSeed: deriveWorldSeed(seed, 'route.endless-loop', candidate.order.join('>'))
      });
      acceptedCandidateSummaries.push(Object.freeze({
        regionOrder: assembled.regionOrder,
        lengthMeters: assembled.lengthMeters,
        maximumGradeChangePer100m: assembled.metrics.maximumGradeChangePer100m,
        maximumHorizontalCurvaturePerMeter: assembled.metrics.maximumHorizontalCurvaturePerMeter,
        selfIntersectionCount: assembled.intersectionAudit.crossingCount
      }));
      if (!selected || compareCandidates(assembled, selected) < 0) selected = assembled;
      // Do not retain every fully sampled loop/frame table. The route candidate
      // summaries are enough for diagnostics; only the best complete candidate
      // remains live, keeping generation memory bounded.
    } catch (error) {
      failures.push(Object.freeze({
        order: candidate.order,
        code: error.code || 'LOOP_ASSEMBLY_FAILED',
        message: error.message,
        details: Object.freeze({ ...(error.details || {}) })
      }));
    }
  }
  if (!selected) {
    throw new WorldRoutePlanningError('NO_VALID_ENDLESS_LOOP',
      'No candidate region order could be assembled into a closed, capacity-valid, non-intersecting route-frame loop.',
      { failures: Object.freeze(failures) });
  }
  return Object.freeze({
    ...selected,
    routeSeed: seed,
    candidateCount: network.summary?.endlessCycleCandidateCount ?? network.endlessCycleCandidates.length,
    attemptedCandidateCount: network.summary?.attemptedEndlessCycleCandidateCount ?? network.endlessCycleCandidates.length,
    assemblyCandidateCount: network.endlessCycleCandidates.length,
    acceptedCandidateCount: acceptedCandidateSummaries.length,
    acceptedCandidateSummaries: Object.freeze(acceptedCandidateSummaries),
    rejectedCandidates: Object.freeze(failures),
    plannerRejectedCandidates: network.rejectedCycleCandidates || Object.freeze([])
  });
}

