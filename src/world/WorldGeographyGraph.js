import { getGeographicRegion } from './GeographicRegionCatalog.js';
import { WORLD_REGION_IDS } from './WorldSchema.js';

export const WORLD_GEOGRAPHY_GRAPH_VERSION = 1;

const connection = (id, from, to, forwardVia, forwardIntent, reverseIntent, reverseVia = [...forwardVia].reverse()) => Object.freeze({
  id,
  from,
  to,
  directions: Object.freeze({
    forward: Object.freeze({
      via: Object.freeze([...forwardVia]),
      ...forwardIntent
    }),
    reverse: Object.freeze({
      via: Object.freeze([...reverseVia]),
      ...reverseIntent
    })
  })
});

export const WORLD_GEOGRAPHIC_CONNECTIONS = Object.freeze([
  connection('coast-city', 'coast', 'city',
    ['inland-coastal-hills', 'warm-lowlands', 'suburban-fringe', 'urban-outskirts'],
    { landformIntent: 'coastal-plain-to-urban-basin', elevationTrend: 'low-and-gently-rolling', climateTrend: 'managed-coastal-lowland' },
    { landformIntent: 'urban-basin-to-coastal-plain', elevationTrend: 'low-and-gently-rolling', climateTrend: 'managed-coastal-lowland' }),
  connection('coast-desert', 'coast', 'desert',
    ['inland-coastal-hills', 'dry-foothills', 'arid-upland'],
    { landformIntent: 'coastal-hills-to-southern-arid-upland', elevationTrend: 'gentle-rise-then-open-lowland', climateTrend: 'warmer-and-drier' },
    { landformIntent: 'arid-upland-to-coastal-hills', elevationTrend: 'gentle-descent-to-lowland', climateTrend: 'cooler-and-wetter' }),
  connection('coast-forest', 'coast', 'forest',
    ['warm-lowlands', 'rural-countryside', 'wooded-foothills', 'mountain-forest'],
    { landformIntent: 'coastal-lowland-to-wooded-mountain-foothills', elevationTrend: 'gradual-ascent', climateTrend: 'cooler-and-wetter' },
    { landformIntent: 'wooded-foothills-to-coastal-lowland', elevationTrend: 'gradual-descent', climateTrend: 'warmer-and-coastal' }),
  connection('coast-snow', 'coast', 'snow',
    ['warm-lowlands', 'rural-uplands', 'mountain-forest', 'alpine-transition', 'alpine-pass'],
    { landformIntent: 'coastal-plain-to-alpine-pass', elevationTrend: 'sustained-ascent', climateTrend: 'colder-and-snowier' },
    { landformIntent: 'alpine-pass-to-coastal-plain', elevationTrend: 'long-descent', climateTrend: 'warmer-and-wetter' },
    ['alpine-pass', 'alpine-transition', 'mountain-descent', 'rural-uplands', 'warm-lowlands']),
  connection('city-desert', 'city', 'desert',
    ['industrial-outskirts', 'rural-countryside', 'dry-grassland', 'arid-upland'],
    { landformIntent: 'urban-fringe-to-southern-desert', elevationTrend: 'lowland-to-open-upland', climateTrend: 'warmer-and-drier' },
    { landformIntent: 'southern-desert-to-urban-fringe', elevationTrend: 'open-upland-to-lowland', climateTrend: 'cooler-and-managed' }),
  connection('city-forest', 'city', 'forest',
    ['suburban-fringe', 'rural-countryside', 'forest-rural-edge', 'wooded-foothills'],
    { landformIntent: 'urban-fringe-to-forested-foothills', elevationTrend: 'gradual-ascent', climateTrend: 'cooler-and-wetter' },
    { landformIntent: 'forested-foothills-to-urban-fringe', elevationTrend: 'gradual-descent', climateTrend: 'warmer-and-managed' }),
  connection('city-snow', 'city', 'snow',
    ['industrial-outskirts', 'rural-uplands', 'mountain-forest', 'alpine-transition'],
    { landformIntent: 'urban-basin-to-alpine-ascent', elevationTrend: 'sustained-ascent', climateTrend: 'colder-and-snowier' },
    { landformIntent: 'alpine-descent-to-urban-basin', elevationTrend: 'sustained-descent', climateTrend: 'warmer-and-managed' },
    ['alpine-transition', 'mountain-descent', 'rural-uplands', 'industrial-outskirts']),
  connection('desert-forest', 'desert', 'forest',
    ['arid-upland', 'dry-grassland', 'open-upland', 'dry-foothills', 'wooded-foothills'],
    { landformIntent: 'southern-arid-upland-to-wooded-foothills', elevationTrend: 'rolling-ascent', climateTrend: 'cooler-and-wetter' },
    { landformIntent: 'wooded-foothills-to-southern-arid-upland', elevationTrend: 'rolling-descent', climateTrend: 'warmer-and-drier' }),
  connection('desert-snow', 'desert', 'snow',
    ['arid-upland', 'dry-foothills', 'mountain-forest', 'alpine-transition'],
    { landformIntent: 'southern-desert-to-alpine-highland', elevationTrend: 'long-ascent', climateTrend: 'colder-and-snowier' },
    { landformIntent: 'alpine-highland-to-southern-desert', elevationTrend: 'long-descent', climateTrend: 'warmer-and-drier' },
    ['alpine-transition', 'mountain-descent', 'mountain-forest', 'dry-foothills', 'arid-upland']),
  connection('forest-snow', 'forest', 'snow',
    ['forest-mountain-edge', 'mountain-forest', 'alpine-transition', 'alpine-pass'],
    { landformIntent: 'forested-mountain-ascent-to-alpine-pass', elevationTrend: 'mountain-ascent', climateTrend: 'colder-and-snowier' },
    { landformIntent: 'alpine-pass-descent-through-montane-forest', elevationTrend: 'mountain-descent', climateTrend: 'warmer-and-wetter' },
    ['alpine-pass', 'alpine-transition', 'mountain-descent', 'mountain-forest', 'forest-mountain-edge'])
]);

export function getWorldGeographicConnection(from, to) {
  if (typeof from !== 'string' || typeof to !== 'string') return null;
  const direct = WORLD_GEOGRAPHIC_CONNECTIONS.find(item => item.from === from && item.to === to);
  if (direct) return Object.freeze({ connection: direct, direction: 'forward', ...direct.directions.forward });
  const reverse = WORLD_GEOGRAPHIC_CONNECTIONS.find(item => item.from === to && item.to === from);
  if (reverse) return Object.freeze({ connection: reverse, direction: 'reverse', ...reverse.directions.reverse });
  return null;
}

export function validateWorldGeographyGraph(graph = WORLD_GEOGRAPHIC_CONNECTIONS, requiredRegionIds = WORLD_REGION_IDS) {
  const errors = [];
  if (!Array.isArray(graph) || graph.length === 0) {
    return Object.freeze({ valid: false, errors: Object.freeze(['Geographic adjacency graph must contain connections.']) });
  }
  const required = new Set(requiredRegionIds);
  const adjacency = new Map(requiredRegionIds.map(id => [id, new Set()]));
  const seen = new Set();
  for (const item of graph) {
    if (!item || typeof item.id !== 'string' || !required.has(item.from) || !required.has(item.to) || item.from === item.to) {
      errors.push('Geographic connection has invalid identity or endpoints.');
      continue;
    }
    if (seen.has(item.id)) errors.push('Geographic connection ID is duplicated: ' + item.id);
    seen.add(item.id);
    for (const direction of ['forward', 'reverse']) {
      const profile = item.directions?.[direction];
      if (!profile || !Array.isArray(profile.via) ||
          profile.via.some(regionId => !getGeographicRegion(regionId)) ||
          typeof profile.landformIntent !== 'string' ||
          typeof profile.elevationTrend !== 'string' ||
          typeof profile.climateTrend !== 'string') {
        errors.push('Geographic connection direction is incomplete: ' + item.id + '/' + direction);
      }
    }
    adjacency.get(item.from)?.add(item.to);
    adjacency.get(item.to)?.add(item.from);
  }
  for (const from of requiredRegionIds) {
    const visited = new Set([from]);
    const queue = [from];
    while (queue.length) {
      const current = queue.shift();
      for (const next of adjacency.get(current) || []) {
        if (visited.has(next)) continue;
        visited.add(next);
        queue.push(next);
      }
    }
    for (const target of requiredRegionIds) {
      if (!visited.has(target)) errors.push('Geographic core is unreachable: ' + from + ' -> ' + target);
    }
  }
  return Object.freeze({ valid: errors.length === 0, errors: Object.freeze(errors) });
}
