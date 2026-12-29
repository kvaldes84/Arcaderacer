import { getWorldGeographicConnection } from './WorldGeographyGraph.js';
import { validateWorldDescriptor } from './WorldDescriptorValidator.js';
import { deriveWorldSeed, normalizeWorldSeed } from './WorldSeed.js';
import { WORLD_REGION_IDS } from './WorldSchema.js';
import {
  createRouteCapacityReport,
  enumerateEndlessCycleCandidates,
  validateWorldRoutePlannerConfig
} from './WorldRoutePlannerContracts.js';
import { WorldRoutePlanningError, WorldRouteSearch } from './WorldRouteSearch.js';
import { measureWorldRoutePolylineIntersections, measureWorldRouteSelfIntersections } from './WorldRouteQualityAudit.js';
import { createWorldRouteAvoidanceIndex } from './WorldRouteAvoidanceIndex.js';

function createCorePortalCandidates(region, insetFraction) {
  const footprint = region.footprint;
  const rotation = footprint.rotationRadians || 0;
  const baseAxisAngle = footprint.radiusX >= footprint.radiusZ ? 0 : Math.PI * 0.5;
  // Preserve the original four deterministic orientations and their seed indices,
  // then add four interleaved headings to reduce portal-placement sensitivity.
  const localAngles = [
    baseAxisAngle,
    baseAxisAngle + Math.PI * 0.5,
    baseAxisAngle + Math.PI * 0.25,
    baseAxisAngle + Math.PI * 0.75,
    baseAxisAngle + Math.PI * 0.125,
    baseAxisAngle + Math.PI * 0.625,
    baseAxisAngle + Math.PI * 0.375,
    baseAxisAngle + Math.PI * 0.875
  ];
  const cosRotation = Math.cos(rotation);
  const sinRotation = Math.sin(rotation);
  return Object.freeze(localAngles.map((localAngle, axisIndex) => {
    const localX = Math.cos(localAngle);
    const localZ = Math.sin(localAngle);
    const axisX = localX * cosRotation + localZ * sinRotation;
    const axisZ = -localX * sinRotation + localZ * cosRotation;
    const inverseRadiusSquared =
      (localX / footprint.radiusX) ** 2 +
      (localZ / footprint.radiusZ) ** 2;
    const directionalRadius = 1 / Math.sqrt(inverseRadiusSquared);
    const offset = directionalRadius * insetFraction;
    const center = region.core;
    return Object.freeze({
      axisIndex,
      axisAngleRadians: Math.atan2(axisZ, axisX),
      entry: Object.freeze({
        x: center.x - axisX * offset,
        z: center.z - axisZ * offset
      }),
      exit: Object.freeze({
        x: center.x + axisX * offset,
        z: center.z + axisZ * offset
      })
    });
  }));
}

function coreIntent(regionId) {
  const intents = {
    coast: 'coastal-highway-and-headland',
    city: 'urban-arterial-and-boulevard',
    desert: 'southern-desert-highway-and-canyon',
    forest: 'forested-mountain-ascent-and-descent',
    snow: 'alpine-pass-and-summit-road'
  };
  return Object.freeze({ landformIntent: intents[regionId] });
}

function corridorEndpointTangent(corridor, atEnd) {
  const points = corridor.points;
  const a = atEnd ? points[points.length - 2] : points[0];
  const b = atEnd ? points[points.length - 1] : points[1];
  const dx = b.x - a.x;
  const dz = b.z - a.z;
  const magnitude = Math.hypot(dx, dz);
  if (magnitude < 1e-8) {
    throw new WorldRoutePlanningError('DEGENERATE_CORE_PORTAL_TANGENT',
      'A core corridor endpoint does not have a stable travel direction.',
      { atEnd });
  }
  return Object.freeze({ x: dx / magnitude, z: dz / magnitude });
}

function appendSelfIntersectionAvoidanceWindows(paths, candidate, examples, pairId, attempt) {
  let added = 0;
  for (let exampleIndex = 0; exampleIndex < examples.length; exampleIndex++) {
    const example = examples[exampleIndex];
    for (const [label, segmentIndex] of [
      ['first', example.firstSegmentIndex],
      ['second', example.secondSegmentIndex]
    ]) {
      if (!Number.isInteger(segmentIndex)) continue;
      const points = candidate.points.slice(
        Math.max(0, segmentIndex - 2),
        Math.min(candidate.points.length, segmentIndex + 4)
      ).map(point => Object.freeze({ x: point.x, z: point.z }));
      if (points.length < 2) continue;
      paths.push(Object.freeze({
        id: 'rejected-self-intersection:' + pairId + ':' + attempt + ':' + exampleIndex + ':' + label,
        points: Object.freeze(points)
      }));
      added++;
    }
  }
  return added;
}

function createPreBlendCapacityReport(config, coreLengthsByRegion, connectorLengthsByPair = undefined) {
  const joinBlendAllowanceMeters = config.coreJoinBlendLengthMeters * 2 *
    Math.sqrt(1 + config.maximumExceptionalGrade * config.maximumExceptionalGrade);
  const report = createRouteCapacityReport({
    requiredCoreLengthMeters: config.heatRequirement.requiredCoreLengthMeters + joinBlendAllowanceMeters,
    coreLengthsByRegion,
    connectorLengthsByPair
  });
  return Object.freeze({
    ...report,
    requiredGameplayCoreLengthMeters: config.heatRequirement.requiredCoreLengthMeters,
    joinBlendAllowanceMeters
  });
}

function freezeFailures(failures) {
  return Object.freeze(failures.map(item => Object.freeze({
    stage: item.stage,
    id: item.id,
    code: item.code,
    message: item.message,
    details: Object.freeze({ ...(item.details || {}) })
  })));
}

export function planWorldRouteNetwork({ world, config, routeSeed } = {}) {
  const validation = validateWorldDescriptor(world);
  if (!validation.valid) {
    throw new WorldRoutePlanningError('INVALID_WORLD_DESCRIPTOR',
      'The route planner rejected an invalid geographic world descriptor.',
      { errors: validation.errors });
  }
  const validatedConfig = validateWorldRoutePlannerConfig(config);
  const seed = normalizeWorldSeed(routeSeed ?? world.seed);
  const search = new WorldRouteSearch(world, validatedConfig);
  const coreCorridors = {};
  const failures = [];

  const requiredCoreLengthWithJoin = validatedConfig.heatRequirement.requiredCoreLengthMeters +
    validatedConfig.coreJoinBlendLengthMeters * 2 *
    Math.sqrt(1 + validatedConfig.maximumExceptionalGrade * validatedConfig.maximumExceptionalGrade);
  for (const regionId of WORLD_REGION_IDS) {
    const region = world.regions.find(item => item.id === regionId);
    const portalCandidates = createCorePortalCandidates(region, validatedConfig.corePortalInsetFraction);
    const portalAttempts = [];
    let selectedCore = null;
    for (const portals of portalCandidates) {
      try {
        const corridor = search.planCorridor({
          id: 'core:' + regionId,
          from: regionId + ':entry',
          to: regionId + ':exit',
          start: portals.entry,
          end: portals.exit,
          regionId,
          routeIntent: coreIntent(regionId),
          routeSeed: deriveWorldSeed(
            seed,
            'route.core-corridor',
            regionId,
            portals.axisIndex
          )
        });
        if (corridor.roadLengthMeters < requiredCoreLengthWithJoin) {
          portalAttempts.push(Object.freeze({
            axisIndex: portals.axisIndex,
            axisAngleRadians: portals.axisAngleRadians,
            code: 'CORE_CAPACITY_TOO_SHORT',
            roadLengthMeters: corridor.roadLengthMeters,
            requiredLengthMeters: requiredCoreLengthWithJoin
          }));
          continue;
        }
        selectedCore = Object.freeze({
          regionId,
          portalAxisIndex: portals.axisIndex,
          portalAxisAngleRadians: portals.axisAngleRadians,
          portalCandidateCount: portalCandidates.length,
          rejectedPortalAttempts: Object.freeze([...portalAttempts]),
          entryPortal: corridor.points[0],
          exitPortal: corridor.points[corridor.points.length - 1],
          corridor
        });
        break;
      } catch (error) {
        portalAttempts.push(Object.freeze({
          axisIndex: portals.axisIndex,
          axisAngleRadians: portals.axisAngleRadians,
          code: error.code || 'CORE_ROUTE_FAILED',
          message: error.message,
          details: Object.freeze({ ...(error.details || {}) })
        }));
      }
    }
    if (selectedCore) coreCorridors[regionId] = selectedCore;
    else {
      failures.push({
        stage: 'core',
        id: regionId,
        code: 'NO_FEASIBLE_CORE_PORTAL_PAIR',
        message: 'No deterministic core portal orientation produced a continuous corridor with sufficient Cup capacity.',
        details: { portalAttempts: Object.freeze(portalAttempts) }
      });
    }
  }

  if (failures.length) {
    throw new WorldRoutePlanningError('CORE_NETWORK_REJECTED',
      'One or more required environment cores could not produce a feasible continuous corridor.',
      { failures: freezeFailures(failures) });
  }

  const coreLengthsByRegion = Object.fromEntries(WORLD_REGION_IDS.map(id => [
    id, coreCorridors[id].corridor.roadLengthMeters
  ]));
  const coreCapacityReport = createPreBlendCapacityReport(validatedConfig, coreLengthsByRegion);
  if (!coreCapacityReport.accepted) {
    throw new WorldRoutePlanningError('CUP_CORE_CAPACITY_REJECTED',
      'The generated world cannot host the full active Cup heat distance in every required environment core.',
      { capacityReport: coreCapacityReport });
  }

  const endlessCycleCandidates = enumerateEndlessCycleCandidates({ world, routeSeed: seed });
  const auditCellSizeMeters = Math.max(100, Math.min(250, validatedConfig.planningCellSizeMeters));
  const joinExclusionMeters = validatedConfig.coreJoinBlendLengthMeters * 2;
  const connectorsByPair = {};
  const connectorFailures = [];

  // Connector corridors are route alternatives. They are validated against the
  // five persistent core roads, but not against every inactive alternative.
  // Active Endless cycles are audited as complete assembled routes; Cup uses
  // only the two transfer corridors selected for its deterministic event.
  for (const from of WORLD_REGION_IDS) {
    for (const to of WORLD_REGION_IDS) {
      if (from === to) continue;
      const pairId = from + '>' + to;
      const connection = getWorldGeographicConnection(from, to);
      if (!connection) {
        connectorFailures.push(Object.freeze({
          id: pairId,
          code: 'MISSING_GEOGRAPHIC_EDGE',
          message: 'The directed geographic graph does not contain this region transfer.'
        }));
        continue;
      }
      const start = coreCorridors[from].exitPortal;
      const end = coreCorridors[to].entryPortal;
      const connectorBaseSeed = deriveWorldSeed(
        seed,
        'route.directed-connector',
        from,
        to
      );
      const existingRoutePaths = Object.entries(coreCorridors).map(([regionId, core]) => ({
        id: 'core:' + regionId,
        points: core.corridor.points,
        ...(regionId === to ? {
          allowStartJoin: {
            candidatePoint: end,
            pathDistanceMeters: joinExclusionMeters,
            candidateRadiusMeters: joinExclusionMeters
          }
        } : {}),
        ...(regionId === from ? {
          allowEndJoin: {
            candidatePoint: start,
            pathDistanceMeters: joinExclusionMeters,
            candidateRadiusMeters: joinExclusionMeters
          }
        } : {})
      }));
      const avoidanceIndex = createWorldRouteAvoidanceIndex(existingRoutePaths, {
        cellSizeMeters: auditCellSizeMeters,
        minimumSeparationMeters: validatedConfig.minimumRoadSeparationMeters
      });
      const topologyAttempts = [];
      let corridor = null;
      let topologyRejectedExpandedNodes = 0;
      for (let attempt = 0; attempt < 8; attempt++) {
        const routeSeed = (connectorBaseSeed + attempt) >>> 0;
        try {
          const candidate = search.planCorridor({
            id: 'connector:' + pairId,
            from,
            to,
            start,
            end,
            startTangent: corridorEndpointTangent(coreCorridors[from].corridor, true),
            endTangent: corridorEndpointTangent(coreCorridors[to].corridor, false),
            routeIntent: connection,
            intermediateRegions: connection.via,
            avoidanceIndex,
            routeSeed
          });
          const selfAudit = measureWorldRouteSelfIntersections(candidate.points, {
            cellSizeMeters: auditCellSizeMeters,
            closedLoop: false,
            maximumExamples: 5
          });
          const coreConflicts = [];
          for (const [coreId, core] of Object.entries(coreCorridors)) {
            const audit = measureWorldRoutePolylineIntersections(
              candidate.points,
              core.corridor.points,
              {
                cellSizeMeters: auditCellSizeMeters,
                firstIgnoreStartDistanceMeters: coreId === from ? joinExclusionMeters : 0,
                firstIgnoreEndDistanceMeters: coreId === to ? joinExclusionMeters : 0,
                secondIgnoreStartDistanceMeters: coreId === to ? joinExclusionMeters : 0,
                secondIgnoreEndDistanceMeters: coreId === from ? joinExclusionMeters : 0,
                minimumSeparationMeters: validatedConfig.minimumRoadSeparationMeters,
                maximumExamples: 5
              }
            );
            if (audit.conflictCount > 0) coreConflicts.push(Object.freeze({ coreId, audit }));
          }
          if (selfAudit.conflictCount === 0 && coreConflicts.length === 0) {
            corridor = Object.freeze({
              ...candidate,
              search: Object.freeze({
                ...candidate.search,
                topologyAttemptCount: attempt + 1,
                topologyRejectedExpandedNodes,
                totalExpandedNodes: candidate.search.totalExpandedNodes + topologyRejectedExpandedNodes,
                rejectedTopologyAttempts: Object.freeze(topologyAttempts)
              })
            });
            break;
          }
          topologyRejectedExpandedNodes += candidate.search.totalExpandedNodes;
          topologyAttempts.push(Object.freeze({
            attempt,
            routeSeed,
            code: selfAudit.conflictCount > 0
              ? 'CONNECTOR_SELF_INTERSECTION'
              : 'CONNECTOR_CROSSES_CORE',
            selfAudit,
            coreConflicts: Object.freeze(coreConflicts),
            expandedNodes: candidate.search.totalExpandedNodes
          }));
        } catch (error) {
          const failedExpansions = (error.details?.expandedNodes || 0) +
            (error.details?.rejectedAlignmentAttempts || [])
              .reduce((sum, item) => sum + (item.expandedNodes || 0), 0);
          topologyRejectedExpandedNodes += failedExpansions;
          topologyAttempts.push(Object.freeze({
            attempt,
            routeSeed,
            code: error.code || 'CONNECTOR_ROUTE_FAILED',
            message: error.message,
            details: Object.freeze({ ...(error.details || {}) }),
            expandedNodes: failedExpansions
          }));
          if (error.code === 'NO_FEASIBLE_CORRIDOR' || error.code === 'SEARCH_BUDGET_EXCEEDED') break;
        }
      }
      if (!corridor) {
        connectorFailures.push(Object.freeze({
          id: pairId,
          code: 'DIRECTED_CONNECTOR_REJECTED',
          message: 'No deterministic corridor alternative connected these core portals while satisfying geographic and road-clearance constraints.',
          attempts: Object.freeze(topologyAttempts),
          topologyRejectedExpandedNodes
        }));
        continue;
      }
      connectorsByPair[pairId] = Object.freeze({
        ...corridor,
        from,
        to,
        routeIntent: connection
      });
    }
  }

  const rejectedCycleCandidates = [];
  let endlessConnectorsByPair = null;
  let selectedCycle = null;
  for (const cycleCandidate of endlessCycleCandidates) {
    const candidateConnectors = {};
    const candidateFailures = [];
    let cycleExpandedNodes = 0;
    let cycleRejectedTopologyAttempts = 0;
    let reusedDirectedConnectorCount = 0;
    let reroutedConnectorCount = 0;
    const cycleKey = cycleCandidate.order.join('>');
    for (let index = 0; index < cycleCandidate.order.length; index++) {
      const from = cycleCandidate.order[index];
      const to = cycleCandidate.order[(index + 1) % cycleCandidate.order.length];
      const connection = getWorldGeographicConnection(from, to);
      const pairId = from + '>' + to;
      if (!connection) {
        candidateFailures.push({
          id: pairId,
          code: 'MISSING_GEOGRAPHIC_EDGE',
          message: 'The candidate Endless cycle contains a missing directed geographic edge.'
        });
        break;
      }
      const start = coreCorridors[from].exitPortal;
      const end = coreCorridors[to].entryPortal;
      const connectorBaseSeed = deriveWorldSeed(
        seed,
        'route.endless-cycle-connector',
        cycleKey,
        from,
        to
      );
      const topologyAttempts = [];
      let corridor = null;
      let corridorReused = false;
      let topologyRejectedExpandedNodes = 0;

      // Directed connectors have already been validated against every core.
      // Reuse them as the first Endless-cycle candidate and only search again
      // when the selected cycle's connector set introduces a road conflict.
      const directedCandidate = connectorsByPair[pairId];
      if (directedCandidate) {
        const connectorConflicts = [];
        for (const [existingPairId, existing] of Object.entries(candidateConnectors)) {
          const audit = measureWorldRoutePolylineIntersections(
            directedCandidate.points,
            existing.points,
            {
              cellSizeMeters: auditCellSizeMeters,
              minimumSeparationMeters: validatedConfig.minimumRoadSeparationMeters,
              maximumExamples: 5
            }
          );
          if (audit.conflictCount > 0) {
            connectorConflicts.push(Object.freeze({ pairId: existingPairId, audit }));
          }
        }
        if (connectorConflicts.length === 0) {
          corridor = directedCandidate;
          corridorReused = true;
          reusedDirectedConnectorCount++;
        } else {
          topologyAttempts.push(Object.freeze({
            attempt: 'directed-reuse',
            routeSeed: null,
            code: 'DIRECTED_CONNECTOR_REUSE_CONFLICT',
            connectorConflicts: Object.freeze(connectorConflicts),
            expandedNodes: 0
          }));
        }
      }

      if (!corridor) {
        reroutedConnectorCount++;
        const existingRoutePaths = Object.entries(coreCorridors).map(([regionId, core]) => ({
          id: 'core:' + regionId,
          points: core.corridor.points,
          ...(regionId === to ? {
            allowStartJoin: {
              candidatePoint: end,
              pathDistanceMeters: joinExclusionMeters,
              candidateRadiusMeters: joinExclusionMeters
            }
          } : {}),
          ...(regionId === from ? {
            allowEndJoin: {
              candidatePoint: start,
              pathDistanceMeters: joinExclusionMeters,
              candidateRadiusMeters: joinExclusionMeters
            }
          } : {})
        }));
        existingRoutePaths.push(...Object.entries(candidateConnectors).map(([id, selected]) => ({
          id: 'connector:' + id,
          points: selected.points
        })));
        const avoidancePaths = [...existingRoutePaths];
        let avoidanceIndex = createWorldRouteAvoidanceIndex(avoidancePaths, {
          cellSizeMeters: auditCellSizeMeters,
          minimumSeparationMeters: validatedConfig.minimumRoadSeparationMeters
        });
        const rejectedGeometryPathSignatures = new Set();
        for (let attempt = 0; attempt < 8; attempt++) {
        const routeSeed = (connectorBaseSeed + attempt) >>> 0;
        try {
          const candidate = search.planCorridor({
            id: 'endless-connector:' + pairId,
            from,
            to,
            start,
            end,
            startTangent: corridorEndpointTangent(coreCorridors[from].corridor, true),
            endTangent: corridorEndpointTangent(coreCorridors[to].corridor, false),
            routeIntent: connection,
            intermediateRegions: connection.via,
            avoidanceIndex,
            diagnoseSelfIntersections: true,
            routeSeed
          });
          const selfAudit = measureWorldRouteSelfIntersections(candidate.points, {
            cellSizeMeters: auditCellSizeMeters,
            closedLoop: false,
            maximumExamples: 5
          });
          const coreConflicts = [];
          for (const [coreId, core] of Object.entries(coreCorridors)) {
            const audit = measureWorldRoutePolylineIntersections(
              candidate.points,
              core.corridor.points,
              {
                cellSizeMeters: auditCellSizeMeters,
                firstIgnoreStartDistanceMeters: coreId === from ? joinExclusionMeters : 0,
                firstIgnoreEndDistanceMeters: coreId === to ? joinExclusionMeters : 0,
                secondIgnoreStartDistanceMeters: coreId === to ? joinExclusionMeters : 0,
                secondIgnoreEndDistanceMeters: coreId === from ? joinExclusionMeters : 0,
                minimumSeparationMeters: validatedConfig.minimumRoadSeparationMeters,
                maximumExamples: 5
              }
            );
            if (audit.conflictCount > 0) coreConflicts.push(Object.freeze({ coreId, audit }));
          }
          const connectorConflicts = [];
          for (const [existingPairId, existing] of Object.entries(candidateConnectors)) {
            const audit = measureWorldRoutePolylineIntersections(
              candidate.points,
              existing.points,
              {
                cellSizeMeters: auditCellSizeMeters,
                minimumSeparationMeters: validatedConfig.minimumRoadSeparationMeters,
                maximumExamples: 5
              }
            );
            if (audit.conflictCount > 0) {
              connectorConflicts.push(Object.freeze({ pairId: existingPairId, audit }));
            }
          }
          if (selfAudit.conflictCount === 0 &&
              coreConflicts.length === 0 &&
              connectorConflicts.length === 0) {
            corridor = Object.freeze({
              ...candidate,
              search: Object.freeze({
                ...candidate.search,
                topologyAttemptCount: attempt + 1,
                topologyRejectedExpandedNodes,
                totalExpandedNodes: candidate.search.totalExpandedNodes + topologyRejectedExpandedNodes,
                rejectedTopologyAttempts: Object.freeze(topologyAttempts)
              })
            });
            break;
          }
          topologyRejectedExpandedNodes += candidate.search.totalExpandedNodes;
          topologyAttempts.push(Object.freeze({
            attempt,
            routeSeed,
            code: selfAudit.conflictCount > 0
              ? 'ENDLESS_CONNECTOR_SELF_INTERSECTION'
              : coreConflicts.length > 0
                ? 'ENDLESS_CONNECTOR_CROSSES_CORE'
                : 'ENDLESS_CONNECTOR_CROSSES_CONNECTOR',
            selfAudit,
            candidateGeometry: Object.freeze({
              pointCount: candidate.points.length,
              roadLengthMeters: candidate.roadLengthMeters,
              maximumCurvaturePerMeter: candidate.metrics.maximumCurvature,
              maximumAbsoluteGrade: candidate.metrics.maximumAbsoluteGrade,
              maximumGradeChangePer100m: candidate.metrics.maximumGradeChangePer100m,
              viaIntentAffinity: candidate.search.viaIntentAffinity,
              loopErasure: candidate.search.loopErasure,
              pathStageSelfIntersections: candidate.search.pathStageSelfIntersections,
              start: candidate.points[0],
              end: candidate.points[candidate.points.length - 1],
              selfIntersectionWindows: Object.freeze(selfAudit.examples.map(example => {
                const windowFor = segmentIndex => Object.freeze(
                  candidate.points.slice(
                    Math.max(0, segmentIndex - 2),
                    Math.min(candidate.points.length, segmentIndex + 4)
                  ).map(point => Object.freeze({
                    x: point.x,
                    z: point.z,
                    station: Number.isFinite(point.station) ? point.station : null
                  }))
                );
                return Object.freeze({
                  type: example.type,
                  firstSegmentIndex: example.firstSegmentIndex,
                  secondSegmentIndex: example.secondSegmentIndex,
                  firstPoints: windowFor(example.firstSegmentIndex),
                  secondPoints: windowFor(example.secondSegmentIndex)
                });
              }))
            }),
            coreConflicts: Object.freeze(coreConflicts),
            connectorConflicts: Object.freeze(connectorConflicts),
            expandedNodes: candidate.search.totalExpandedNodes,
            rejectedSelfIntersectionWindowCount: appendSelfIntersectionAvoidanceWindows(
              avoidancePaths,
              candidate,
              selfAudit.examples,
              pairId,
              attempt
            ),
            avoidancePathCountAfterRejection: avoidancePaths.length
          }));
          const rejectedSelfIntersectionWindowCount =
            topologyAttempts[topologyAttempts.length - 1].rejectedSelfIntersectionWindowCount;
          if (rejectedSelfIntersectionWindowCount > 0) {
            avoidanceIndex = createWorldRouteAvoidanceIndex(avoidancePaths, {
              cellSizeMeters: auditCellSizeMeters,
              minimumSeparationMeters: validatedConfig.minimumRoadSeparationMeters
            });
          }
        } catch (error) {
          const failedExpansions = (error.details?.expandedNodes || 0) +
            (error.details?.rejectedAlignmentAttempts || [])
              .reduce((sum, item) => sum + (item.expandedNodes || 0), 0);
          topologyRejectedExpandedNodes += failedExpansions;

          const rejectedPathCandidates = Array.isArray(error.details?.rejectedPathCandidates)
            ? error.details.rejectedPathCandidates
            : [];
          let addedRejectedGeometryPathCount = 0;
          let duplicateRejectedGeometryPathCount = 0;
          for (const rejectedPath of rejectedPathCandidates) {
            if (!rejectedPath || typeof rejectedPath.signature !== 'string' ||
                !Array.isArray(rejectedPath.points) || rejectedPath.points.length < 2) continue;
            if (rejectedGeometryPathSignatures.has(rejectedPath.signature)) {
              duplicateRejectedGeometryPathCount++;
              continue;
            }
            rejectedGeometryPathSignatures.add(rejectedPath.signature);
            avoidancePaths.push({
              id: 'rejected-geometry:' + pairId + ':' + attempt + ':' +
                rejectedGeometryPathSignatures.size,
              points: rejectedPath.points,
              allowStartJoin: {
                candidatePoint: start,
                pathDistanceMeters: joinExclusionMeters,
                candidateRadiusMeters: joinExclusionMeters
              },
              allowEndJoin: {
                candidatePoint: end,
                pathDistanceMeters: joinExclusionMeters,
                candidateRadiusMeters: joinExclusionMeters
              }
            });
            addedRejectedGeometryPathCount++;
          }
          if (addedRejectedGeometryPathCount > 0) {
            avoidanceIndex = createWorldRouteAvoidanceIndex(avoidancePaths, {
              cellSizeMeters: auditCellSizeMeters,
              minimumSeparationMeters: validatedConfig.minimumRoadSeparationMeters
            });
          }

          const errorDetails = { ...(error.details || {}) };
          delete errorDetails.rejectedPathCandidates;
          errorDetails.rejectedPathCandidateCount = rejectedPathCandidates.length;
          errorDetails.rejectedPathSignatures = rejectedPathCandidates.map(item => item.signature);
          errorDetails.addedRejectedGeometryPathCount = addedRejectedGeometryPathCount;
          errorDetails.duplicateRejectedGeometryPathCount = duplicateRejectedGeometryPathCount;
          errorDetails.avoidancePathCountAfterGeometryRejection = avoidancePaths.length;
          topologyAttempts.push(Object.freeze({
            attempt,
            routeSeed,
            code: error.code || 'ENDLESS_CONNECTOR_ROUTE_FAILED',
            message: error.message,
            details: Object.freeze(errorDetails),
            expandedNodes: failedExpansions
          }));
          if (error.code === 'NO_FEASIBLE_CORRIDOR' ||
              error.code === 'SEARCH_BUDGET_EXCEEDED' ||
              (error.code === 'NO_FEASIBLE_ROUTE_GEOMETRY' &&
                rejectedPathCandidates.length > 0 &&
                addedRejectedGeometryPathCount === 0)) break;
        }
      }
      }
      if (!corridorReused) {
        cycleExpandedNodes += corridor?.search.totalExpandedNodes || topologyRejectedExpandedNodes;
      }
      cycleRejectedTopologyAttempts += topologyAttempts.length;
      if (!corridor) {
        candidateFailures.push({
          id: pairId,
          code: 'ENDLESS_CYCLE_CONNECTOR_REJECTED',
          message: 'No deterministic connector alternative fit the candidate Endless cycle without crossing an existing core or selected cycle connector.',
          details: {
            pairId,
            attempts: Object.freeze(topologyAttempts),
            topologyRejectedExpandedNodes
          }
        });
        break;
      }
      candidateConnectors[pairId] = Object.freeze({
        ...corridor,
        from,
        to,
        routeIntent: connection
      });
    }
    if (candidateFailures.length === 0 &&
        Object.keys(candidateConnectors).length === cycleCandidate.order.length) {
      endlessConnectorsByPair = candidateConnectors;
      selectedCycle = Object.freeze({
        ...cycleCandidate,
        reusedDirectedConnectorCount,
        reroutedConnectorCount
      });
      break;
    }
    rejectedCycleCandidates.push(Object.freeze({
      order: cycleCandidate.order,
      failures: freezeFailures(candidateFailures),
      expandedNodes: cycleExpandedNodes,
      rejectedTopologyAttempts: cycleRejectedTopologyAttempts,
      reusedDirectedConnectorCount,
      reroutedConnectorCount
    }));
  }
  if (!endlessConnectorsByPair || !selectedCycle) {
    const corePortalSelections = Object.fromEntries(
      Object.entries(coreCorridors).map(([regionId, core]) => {
        const corridor = core.corridor;
        return [regionId, Object.freeze({
          portalAxisIndex: core.portalAxisIndex,
          portalAxisAngleRadians: core.portalAxisAngleRadians,
          entryPortal: core.entryPortal,
          exitPortal: core.exitPortal,
          portalCandidateCount: core.portalCandidateCount,
          rejectedPortalAttempts: core.rejectedPortalAttempts,
          entryTangent: corridorEndpointTangent(corridor, false),
          exitTangent: corridorEndpointTangent(corridor, true),
          roadLengthMeters: corridor.roadLengthMeters,
          maximumAbsoluteGrade: corridor.metrics.maximumAbsoluteGrade,
          maximumCurvaturePerMeter: corridor.metrics.maximumCurvature,
          maximumGradeChangePer100m: corridor.metrics.maximumGradeChangePer100m
        })];
      })
    );
    throw new WorldRoutePlanningError('NO_FEASIBLE_ENDLESS_CYCLE',
      'No candidate five-region cycle could be connected by a non-intersecting set of geographically feasible corridors.',
      {
        corePortalSelections: Object.freeze(corePortalSelections),
        rejectedCycleCandidates: Object.freeze(rejectedCycleCandidates)
      });
  }

  const routePathsByPair = {};
  for (const from of WORLD_REGION_IDS) {
    for (const to of WORLD_REGION_IDS) {
      if (from === to) continue;
      const distances = new Map(WORLD_REGION_IDS.map(regionId => [
        regionId, regionId === from ? 0 : Infinity
      ]));
      const previousRegion = new Map();
      const unvisited = new Set(WORLD_REGION_IDS);
      while (unvisited.size) {
        let current = null;
        let currentDistance = Infinity;
        for (const candidate of unvisited) {
          const distance = distances.get(candidate);
          if (distance < currentDistance) {
            current = candidate;
            currentDistance = distance;
          }
        }
        if (current === null || !Number.isFinite(currentDistance)) break;
        unvisited.delete(current);
        if (current === to) break;
        for (const next of unvisited) {
          const connector = connectorsByPair[current + '>' + next];
          if (!connector) continue;
          const intermediateCoreCost = next === to
            ? 0
            : coreCorridors[next].corridor.roadLengthMeters;
          const candidateDistance = currentDistance +
            connector.roadLengthMeters + intermediateCoreCost;
          if (candidateDistance < distances.get(next)) {
            distances.set(next, candidateDistance);
            previousRegion.set(next, current);
          }
        }
      }
      if (!Number.isFinite(distances.get(to))) continue;
      const regionPath = [];
      let cursor = to;
      while (cursor !== from) {
        regionPath.push(cursor);
        cursor = previousRegion.get(cursor);
        if (!cursor) {
          throw new WorldRoutePlanningError('BROKEN_DIRECTED_ROUTE_PATH',
            'The shortest directed transfer path has an incomplete predecessor chain.',
            { from, to });
        }
      }
      regionPath.reverse();
      const sectionIds = [];
      const intermediateRegions = [];
      let routeLengthMeters = 0;
      let current = from;
      for (let index = 0; index < regionPath.length; index++) {
        const next = regionPath[index];
        const pairId = current + '>' + next;
        const connector = connectorsByPair[pairId];
        sectionIds.push('connector:' + pairId);
        routeLengthMeters += connector.roadLengthMeters;
        if (next !== to) {
          sectionIds.push('core:' + next);
          intermediateRegions.push(next);
          routeLengthMeters += coreCorridors[next].corridor.roadLengthMeters;
        }
        current = next;
      }
      routePathsByPair[from + '>' + to] = Object.freeze({
        from,
        to,
        sectionIds: Object.freeze(sectionIds),
        intermediateRegions: Object.freeze(intermediateRegions),
        routeLengthMeters
      });
    }
  }

  const missingTransfers = WORLD_REGION_IDS.flatMap(from =>
    WORLD_REGION_IDS.filter(to => to !== from && !routePathsByPair[from + '>' + to])
      .map(to => from + '>' + to)
  );
  if (missingTransfers.length) {
    throw new WorldRoutePlanningError('INCOMPLETE_DIRECTED_ROUTE_GRAPH',
      'The generated directed corridor graph cannot connect every ordered pair of required environment cores.',
      {
        missingTransfers: Object.freeze(missingTransfers),
        connectorFailures: Object.freeze(connectorFailures)
      });
  }

  const connectorLengthsByPair = Object.fromEntries(Object.entries(connectorsByPair).map(([id, corridor]) => [
    id, corridor.roadLengthMeters
  ]));
  const cupTransferLengths = Object.values(routePathsByPair)
    .map(path => path.routeLengthMeters)
    .sort((a, b) => a - b);
  const maximumCupTransferLengthMeters = cupTransferLengths[cupTransferLengths.length - 1] || 0;
  const medianCupTransferLengthMeters = cupTransferLengths.length
    ? (cupTransferLengths[Math.floor((cupTransferLengths.length - 1) * 0.5)] +
       cupTransferLengths[Math.ceil((cupTransferLengths.length - 1) * 0.5)]) * 0.5
    : 0;
  const capacityReport = createPreBlendCapacityReport(validatedConfig, coreLengthsByRegion, connectorLengthsByPair);
  if (!capacityReport.accepted) {
    throw new WorldRoutePlanningError('CUP_CORE_CAPACITY_REJECTED',
      'The generated world cannot host the full active Cup heat distance in every required environment core.',
      { capacityReport });
  }

  const totalCoreLengthMeters = WORLD_REGION_IDS.reduce((sum, id) => sum + coreLengthsByRegion[id], 0);
  const totalConnectorLengthMeters = Object.values(connectorsByPair)
    .reduce((sum, corridor) => sum + corridor.roadLengthMeters, 0);
  const totalEndlessCycleConnectorLengthMeters = Object.values(endlessConnectorsByPair)
    .reduce((sum, corridor) => sum + corridor.roadLengthMeters, 0);
  const allCorridors = [
    ...Object.values(coreCorridors).map(entry => entry.corridor),
    ...Object.values(connectorsByPair),
    ...Object.values(endlessConnectorsByPair)
  ];
  // Reused directed corridors are wrapped for cycle metadata, but retain the
  // original search result. Count unique search objects to avoid double accounting.
  const uniqueSearchResults = new Set(allCorridors.map(corridor => corridor.search));
  const totalSearchExpandedNodes = [...uniqueSearchResults].reduce(
    (sum, searchResult) => sum + searchResult.totalExpandedNodes, 0
  );
  const rejectedCycleSearchExpandedNodes = rejectedCycleCandidates.reduce(
    (sum, candidate) => sum + candidate.expandedNodes, 0
  );
  const maximumGradePenaltyExponent = Math.max(
    ...allCorridors.map(corridor => corridor.search.gradePenaltyExponent)
  );
  const maximumRoadGrade = Math.max(
    ...allCorridors.map(corridor => corridor.metrics.maximumAbsoluteGrade)
  );
  const maximumExceptionalGradeRunMeters = Math.max(
    ...allCorridors.map(corridor => corridor.metrics.maximumExceptionalGradeRunMeters)
  );
  const maximumVerticalDeviationMeters = Math.max(
    ...allCorridors.map(corridor => corridor.metrics.maximumVerticalDeviationMeters)
  );
  const maximumCoreHorizontalCurvaturePerMeter = Math.max(
    ...Object.values(coreCorridors).map(core => core.corridor.metrics.maximumCurvature || 0)
  );
  const maximumConnectorHorizontalCurvaturePerMeter = Math.max(
    0,
    ...Object.values(connectorsByPair).map(corridor => corridor.metrics.maximumCurvature || 0)
  );
  const maximumEndlessConnectorHorizontalCurvaturePerMeter = Math.max(
    0,
    ...Object.values(endlessConnectorsByPair).map(corridor => corridor.metrics.maximumCurvature || 0)
  );
  const maximumGradeChangePer100m = Math.max(
    ...allCorridors.map(corridor => corridor.metrics.maximumGradeChangePer100m)
  );
  const minimumWaterClearanceMeters = Math.min(
    ...allCorridors.map(corridor => corridor.metrics.minimumWaterClearanceMeters)
  );
  const maximumTerrainSlope = Math.max(
    ...allCorridors.map(corridor => corridor.metrics.maximumTerrainSlope)
  );
  return Object.freeze({
    schemaVersion: 1,
    plannerVersion: validatedConfig.plannerVersion,
    worldId: world.worldId,
    routeSeed: seed,
    coreCorridors: Object.freeze(coreCorridors),
    connectorsByPair: Object.freeze(connectorsByPair),
    routePathsByPair: Object.freeze(routePathsByPair),
    endlessConnectorsByPair: Object.freeze(endlessConnectorsByPair),
    canonicalRegionOrder: Object.freeze([...selectedCycle.order]),
    endlessCycleCandidates: Object.freeze([selectedCycle]),
    rejectedCycleCandidates: Object.freeze(rejectedCycleCandidates),
    connectorFailures: Object.freeze(connectorFailures),
    capacityReport,
    summary: Object.freeze({
      coreCorridorCount: WORLD_REGION_IDS.length,
      directedConnectorCount: Object.keys(connectorsByPair).length,
      logicalDirectedPairCount: Object.keys(routePathsByPair).length,
      failedDirectedConnectorCount: connectorFailures.length,
      endlessCycleConnectorCount: Object.keys(endlessConnectorsByPair).length,
      selectedCycleOrder: Object.freeze([...selectedCycle.order]),
      rejectedCycleCandidateCount: rejectedCycleCandidates.length,
      totalEndlessCycleConnectorLengthMeters,
      maximumCupTransferLengthMeters,
      medianCupTransferLengthMeters,
      totalCoreLengthMeters,
      totalDirectedConnectorLengthMeters: totalConnectorLengthMeters,
      requiredCupCoreLengthMeters: validatedConfig.heatRequirement.requiredCoreLengthMeters,
      requiredPreBlendCoreLengthMeters: validatedConfig.heatRequirement.requiredCoreLengthMeters +
        validatedConfig.coreJoinBlendLengthMeters * 2 *
        Math.sqrt(1 + validatedConfig.maximumExceptionalGrade * validatedConfig.maximumExceptionalGrade),
      coreJoinBlendAllowanceMeters: validatedConfig.coreJoinBlendLengthMeters * 2 *
        Math.sqrt(1 + validatedConfig.maximumExceptionalGrade * validatedConfig.maximumExceptionalGrade),
      endlessCycleCandidateCount: endlessCycleCandidates.length,
      attemptedEndlessCycleCandidateCount: rejectedCycleCandidates.length + 1,
      reusedDirectedConnectorCount: selectedCycle.reusedDirectedConnectorCount ?? 0,
      reroutedEndlessConnectorCount: selectedCycle.reroutedConnectorCount ?? 0,
      totalSearchExpandedNodes,
      rejectedCycleSearchExpandedNodes,
      totalRoutePlanningExpandedNodes: totalSearchExpandedNodes + rejectedCycleSearchExpandedNodes,
      maximumGradePenaltyExponent,
      maximumRoadGrade,
      maximumExceptionalGradeRunMeters,
      maximumVerticalDeviationMeters,
      maximumCoreHorizontalCurvaturePerMeter,
      maximumConnectorHorizontalCurvaturePerMeter,
      maximumEndlessConnectorHorizontalCurvaturePerMeter,
      maximumGradeChangePer100m,
      minimumWaterClearanceMeters,
      maximumTerrainSlope
    })
  });
}
