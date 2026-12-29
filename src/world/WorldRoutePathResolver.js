import { WORLD_REGION_IDS } from './WorldSchema.js';

function validateRegionId(regionId, label) {
  if (!WORLD_REGION_IDS.includes(regionId)) {
    throw new TypeError(label + ' must identify a supported world region.');
  }
}

/**
 * Resolves a deterministic forward transfer path through the selected canonical
 * cycle. Intermediate region cores are part of the transfer and do not become
 * active Cup heat distance.
 */
export function resolveWorldRouteTransferPath(network, fromRegionId, toRegionId) {
  if (!network || !network.routePathsByPair || !network.coreCorridors ||
      !network.connectorsByPair) {
    throw new TypeError('Route transfer resolution requires a complete world route network.');
  }
  validateRegionId(fromRegionId, 'Transfer source');
  validateRegionId(toRegionId, 'Transfer destination');
  if (fromRegionId === toRegionId) {
    throw new RangeError('Route transfer source and destination must be different regions.');
  }
  const pairId = fromRegionId + '>' + toRegionId;
  const descriptor = network.routePathsByPair[pairId];
  if (!descriptor || descriptor.from !== fromRegionId || descriptor.to !== toRegionId ||
      !Array.isArray(descriptor.sectionIds)) {
    throw new RangeError('The selected world route network cannot resolve the requested directed region transfer.');
  }

  const sections = descriptor.sectionIds.map(sectionId => {
    if (typeof sectionId !== 'string') {
      throw new TypeError('Route transfer section identifiers must be strings.');
    }
    if (sectionId.startsWith('connector:')) {
      const id = sectionId.slice('connector:'.length);
      const corridor = network.connectorsByPair[id];
      if (!corridor) throw new RangeError('Route transfer references a missing connector: ' + id);
      return Object.freeze({ type: 'connector', id, corridor });
    }
    if (sectionId.startsWith('core:')) {
      const regionId = sectionId.slice('core:'.length);
      const core = network.coreCorridors[regionId];
      if (!core?.corridor) throw new RangeError('Route transfer references a missing region core: ' + regionId);
      return Object.freeze({ type: 'core', id: regionId, corridor: core.corridor });
    }
    throw new RangeError('Route transfer references an unknown section type: ' + sectionId);
  });

  const measuredLengthMeters = sections.reduce(
    (sum, section) => sum + section.corridor.roadLengthMeters,
    0
  );
  if (!Number.isFinite(descriptor.routeLengthMeters) ||
      Math.abs(measuredLengthMeters - descriptor.routeLengthMeters) > 1e-5) {
    throw new RangeError('Route transfer length does not match its resolved corridor sections.');
  }
  return Object.freeze({
    from: fromRegionId,
    to: toRegionId,
    intermediateRegions: descriptor.intermediateRegions,
    sections: Object.freeze(sections),
    routeLengthMeters: measuredLengthMeters
  });
}

/**
 * Resolves both unscored transfers for a three-heat Cup event. The requested
 * heat order is preserved; any intervening region cores remain unscored.
 */
export function resolveWorldCupRoutePath(network, selectedRegionIds) {
  if (!Array.isArray(selectedRegionIds) || selectedRegionIds.length !== 3 ||
      new Set(selectedRegionIds).size !== 3) {
    throw new TypeError('Cup route resolution requires exactly three unique environment IDs.');
  }
  for (const regionId of selectedRegionIds) validateRegionId(regionId, 'Cup region');
  const transfers = Object.freeze([
    resolveWorldRouteTransferPath(network, selectedRegionIds[0], selectedRegionIds[1]),
    resolveWorldRouteTransferPath(network, selectedRegionIds[1], selectedRegionIds[2])
  ]);
  return Object.freeze({
    regionOrder: Object.freeze([...selectedRegionIds]),
    transfers,
    totalTransferLengthMeters: transfers.reduce((sum, transfer) => sum + transfer.routeLengthMeters, 0)
  });
}
