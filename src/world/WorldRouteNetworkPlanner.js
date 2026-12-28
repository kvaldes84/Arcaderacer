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

function createCorePortals(region, insetFraction) {
  const footprint = region.footprint;
  const rotation = footprint.rotationRadians || 0;
  let axisX, axisZ, majorRadius;
  if (footprint.radiusX >= footprint.radiusZ) {
    axisX = Math.cos(rotation);
    axisZ = -Math.sin(rotation);
    majorRadius = footprint.radiusX;
  } else {
    axisX = Math.sin(rotation);
    axisZ = Math.cos(rotation);
    majorRadius = footprint.radiusZ;
  }
  const offset = majorRadius * insetFraction;
  const center = region.core;
  return Object.freeze({
    entry: Object.freeze({ x: center.x - axisX * offset, z: center.z - axisZ * offset }),
    exit: Object.freeze({ x: center.x + axisX * offset, z: center.z + axisZ * offset })
  });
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

  for (const regionId of WORLD_REGION_IDS) {
    const region = world.regions.find(item => item.id === regionId);
    const portals = createCorePortals(region, validatedConfig.corePortalInsetFraction);
    try {
      const corridor = search.planCorridor({
        id: 'core:' + regionId,
        from: regionId + ':entry',
        to: regionId + ':exit',
        start: portals.entry,
        end: portals.exit,
        regionId,
        routeIntent: coreIntent(regionId),
        routeSeed: deriveWorldSeed(seed, 'route.core-corridor', regionId)
      });
      coreCorridors[regionId] = Object.freeze({
        regionId,
        entryPortal: corridor.points[0],
        exitPortal: corridor.points[corridor.points.length - 1],
        corridor
      });
    } catch (error) {
      failures.push({
        stage: 'core',
        id: regionId,
        code: error.code || 'CORE_ROUTE_FAILED',
        message: error.message,
        details: error.details || {}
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

  const connectorsByPair = {};
  for (const from of WORLD_REGION_IDS) {
    for (const to of WORLD_REGION_IDS) {
      if (from === to) continue;
      const connection = getWorldGeographicConnection(from, to);
      if (!connection) {
        failures.push({
          stage: 'connector',
          id: from + '>' + to,
          code: 'MISSING_GEOGRAPHIC_EDGE',
          message: 'No directed geographic connector is registered.',
          details: {}
        });
        continue;
      }
      const start = coreCorridors[from].exitPortal;
      const end = coreCorridors[to].entryPortal;
      const pairId = from + '>' + to;
      try {
        const connectorBaseSeed = deriveWorldSeed(seed, 'route.connector-corridor', from, to);
        const topologyAttempts = [];
        let topologyRejectedExpandedNodes = 0;
        let corridor = null;
        const joinExclusionMeters = validatedConfig.coreJoinBlendLengthMeters * 2;
        const portalAvoidanceExclusionMeters = Math.max(
          50,
          validatedConfig.minimumRoadSeparationMeters * 2
        );
        const auditCellSizeMeters = Math.max(100, Math.min(250, validatedConfig.planningCellSizeMeters));
        const avoidPaths = [
          ...Object.entries(coreCorridors).map(([coreId, core]) => ({
            id: 'core:' + coreId,
            points: core.corridor.points,
            ignoreStartDistanceMeters: coreId === to ? portalAvoidanceExclusionMeters : 0,
            ignoreEndDistanceMeters: coreId === from ? portalAvoidanceExclusionMeters : 0
          })),
          ...Object.entries(connectorsByPair).map(([existingPairId, existing]) => ({
            id: 'connector:' + existingPairId,
            points: existing.points,
            ignoreStartDistanceMeters:
              existing.from === from || existing.from === to ? portalAvoidanceExclusionMeters : 0,
            ignoreEndDistanceMeters:
              existing.to === from || existing.to === to ? portalAvoidanceExclusionMeters : 0
          }))
        ];
        const avoidanceIndex = createWorldRouteAvoidanceIndex(avoidPaths, {
          cellSizeMeters: auditCellSizeMeters,
          minimumSeparationMeters: validatedConfig.minimumRoadSeparationMeters
        });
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
            const failedExpansions = (error.details?.rejectedAlignmentAttempts || [])
              .reduce((sum, item) => sum + (item.expandedNodes || 0), 0) ||
              error.details?.expandedNodes ||
              error.details?.totalExpandedNodes ||
              0;
            topologyRejectedExpandedNodes += failedExpansions;
            topologyAttempts.push(Object.freeze({
              attempt,
              routeSeed,
              code: error.code || 'CONNECTOR_ROUTE_FAILED',
              message: error.message,
              details: Object.freeze({ ...(error.details || {}) }),
              expandedNodes: failedExpansions
            }));
            if (error.code === 'NO_FEASIBLE_CORRIDOR' || error.code === 'NO_VALID_PORTAL_NODE') break;
          }
        }
        if (!corridor) {
          throw new WorldRoutePlanningError('CONNECTOR_CORE_INTERSECTION_REJECTED',
            'No deterministic connector alternative avoided self-intersection and all environment core roads.',
            {
              pairId,
              attempts: Object.freeze(topologyAttempts),
              topologyRejectedExpandedNodes
            });
        }
        connectorsByPair[pairId] = Object.freeze({
          ...corridor,
          from,
          to,
          routeIntent: connection
        });
      } catch (error) {
        failures.push({
          stage: 'connector',
          id: pairId,
          code: error.code || 'CONNECTOR_FAILED',
          message: error.message,
          details: error.details || {}
        });
      }
    }
  }

  if (failures.length) {
    throw new WorldRoutePlanningError('CONNECTOR_NETWORK_REJECTED',
      'One or more directed geographic connectors could not produce a feasible corridor.',
      { failures: freezeFailures(failures) });
  }

  const connectorLengthsByPair = Object.fromEntries(Object.entries(connectorsByPair).map(([id, corridor]) => [
    id, corridor.roadLengthMeters
  ]));
  const capacityReport = createPreBlendCapacityReport(validatedConfig, coreLengthsByRegion, connectorLengthsByPair);
  if (!capacityReport.accepted) {
    throw new WorldRoutePlanningError('CUP_CORE_CAPACITY_REJECTED',
      'The generated world cannot host the full active Cup heat distance in every required environment core.',
      { capacityReport });
  }

  const endlessCycleCandidates = enumerateEndlessCycleCandidates({ world, routeSeed: seed });
  const totalCoreLengthMeters = WORLD_REGION_IDS.reduce((sum, id) => sum + coreLengthsByRegion[id], 0);
  const totalConnectorLengthMeters = Object.values(connectorsByPair)
    .reduce((sum, corridor) => sum + corridor.roadLengthMeters, 0);
  const allCorridors = [
    ...Object.values(coreCorridors).map(entry => entry.corridor),
    ...Object.values(connectorsByPair)
  ];
  const totalSearchExpandedNodes = allCorridors.reduce(
    (sum, corridor) => sum + corridor.search.totalExpandedNodes, 0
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
    endlessCycleCandidates,
    capacityReport,
    summary: Object.freeze({
      coreCorridorCount: WORLD_REGION_IDS.length,
      directedConnectorCount: Object.keys(connectorsByPair).length,
      totalCoreLengthMeters,
      totalDirectedConnectorLengthMeters: totalConnectorLengthMeters,
      requiredCupCoreLengthMeters: validatedConfig.heatRequirement.requiredCoreLengthMeters,
      requiredPreBlendCoreLengthMeters: validatedConfig.heatRequirement.requiredCoreLengthMeters +
        validatedConfig.coreJoinBlendLengthMeters * 2 *
        Math.sqrt(1 + validatedConfig.maximumExceptionalGrade * validatedConfig.maximumExceptionalGrade),
      coreJoinBlendAllowanceMeters: validatedConfig.coreJoinBlendLengthMeters * 2 *
        Math.sqrt(1 + validatedConfig.maximumExceptionalGrade * validatedConfig.maximumExceptionalGrade),
      endlessCycleCandidateCount: endlessCycleCandidates.length,
      totalSearchExpandedNodes,
      maximumGradePenaltyExponent,
      maximumRoadGrade,
      maximumExceptionalGradeRunMeters,
      maximumVerticalDeviationMeters,
      maximumGradeChangePer100m,
      minimumWaterClearanceMeters,
      maximumTerrainSlope
    })
  });
}
