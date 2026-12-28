const region = (id, affinity, elevation, ground, vegetation, geology, exposure = 'sheltered', spatialBand = null) =>
  Object.freeze({
    id,
    environmentAffinity: Object.freeze({ ...affinity }),
    elevationMeters: Object.freeze([...elevation]),
    groundFamily: ground,
    vegetationFamily: vegetation,
    geologyFamily: geology,
    windExposure: exposure,
    spatialBand: spatialBand ? Object.freeze({ ...spatialBand }) : null
  });

export const GEOGRAPHIC_REGION_CATALOG = Object.freeze({
  'coast-core': region('coast-core', { coast: 1 }, [0, 35], 'coastal-sand-and-soil', 'coastal-scrub', 'coastal-sedimentary', 'exposed', { key: 'coast', minInland: -10000, maxInland: 12, fadeIn: 0, fadeOut: 180 }),
  'desert-core': region('desert-core', { desert: 1 }, [30, 260], 'arid-soil', 'xeric-scrub', 'weathered-sandstone', 'exposed'),
  'forest-core': region('forest-core', { forest: 1 }, [80, 620], 'forest-loam', 'mixed-conifer', 'mountain-rock', 'variable'),
  'city-core': region('city-core', { city: 1 }, [0, 180], 'urban-hardscape', 'urban-planting', 'urban-substrate', 'sheltered'),
  'snow-core': region('snow-core', { snow: 1 }, [650, 2200], 'snow-and-exposed-rock', 'subalpine-conifer', 'alpine-rock', 'exposed'),
  'inland-coastal-hills': region('inland-coastal-hills', { coast: 0.62, desert: 0.38 }, [15, 180], 'sandy-loam', 'coastal-scrub-and-grass', 'coastal-sedimentary', 'exposed', { key: 'inlandHill', minInland: 20, maxInland: 230, fadeIn: 120, fadeOut: 170 }),
  'dry-foothills': region('dry-foothills', { desert: 0.68, forest: 0.32 }, [40, 260], 'dry-loam', 'dry-grass-and-scrub', 'weathered-rock', 'exposed', { key: 'dryFoothill', minInland: 160, maxInland: 470, fadeIn: 150, fadeOut: 170 }),
  'arid-upland': region('arid-upland', { desert: 1 }, [80, 420], 'arid-soil', 'sparse-xeric-scrub', 'mesa-and-sandstone', 'exposed', { key: 'desert', minInland: 350, maxInland: 10000, fadeIn: 220, fadeOut: 0 }),
  'open-upland': region('open-upland', { desert: 0.66, forest: 0.34 }, [100, 480], 'stony-loam', 'sparse-grass', 'upland-rock', 'exposed'),
  'dry-grassland': region('dry-grassland', { desert: 0.38, forest: 0.62 }, [120, 560], 'grassland-loam', 'dry-grass-and-young-trees', 'weathered-upland-rock', 'variable'),
  'wooded-foothills': region('wooded-foothills', { forest: 1 }, [180, 850], 'forest-loam', 'young-conifer-and-deciduous', 'foothill-rock', 'variable'),
  'forest-mountain-edge': region('forest-mountain-edge', { forest: 0.82, snow: 0.18 }, [450, 1300], 'mountain-soil-and-rock', 'montane-conifer', 'mountain-rock', 'exposed'),
  'forest-rural-edge': region('forest-rural-edge', { forest: 0.76, city: 0.24 }, [60, 420], 'forest-loam-and-clearing', 'forest-edge-and-farm-scrub', 'mixed-rural', 'variable'),
  'rural-countryside': region('rural-countryside', { forest: 0.4, city: 0.6 }, [20, 300], 'field-soil', 'grassland-and-shelterbelts', 'rural-substrate', 'variable'),
  'suburban-fringe': region('suburban-fringe', { city: 1 }, [0, 220], 'urban-edge-and-grass', 'managed-trees-and-lawns', 'urban-substrate', 'sheltered'),
  'urban-outskirts': region('urban-outskirts', { city: 1 }, [0, 180], 'urban-hardscape', 'street-trees-and-planting', 'urban-substrate', 'sheltered'),
  'industrial-outskirts': region('industrial-outskirts', { city: 0.82, snow: 0.18 }, [10, 260], 'industrial-hardscape', 'sparse-managed-planting', 'industrial-substrate', 'exposed'),
  'rural-uplands': region('rural-uplands', { city: 0.28, snow: 0.72 }, [180, 900], 'upland-soil-and-rock', 'rural-conifer-and-grass', 'upland-rock', 'exposed'),
  'mountain-forest': region('mountain-forest', { forest: 0.42, snow: 0.58 }, [450, 1450], 'mountain-soil-and-patchy-snow', 'subalpine-conifer', 'alpine-foothill-rock', 'exposed'),
  'alpine-transition': region('alpine-transition', { snow: 1 }, [850, 1900], 'patchy-snow-and-rock', 'sparse-subalpine-conifer', 'alpine-rock', 'exposed'),
  'alpine-pass': region('alpine-pass', { snow: 1 }, [1200, 2400], 'snow-and-exposed-rock', 'alpine-scrub', 'alpine-rock', 'highly-exposed'),
  'mountain-descent': region('mountain-descent', { snow: 0.58, forest: 0.42 }, [500, 1600], 'retreating-snow-and-mountain-soil', 'subalpine-conifer', 'mountain-rock', 'exposed'),
  'warm-lowlands': region('warm-lowlands', { forest: 0.22, coast: 0.78 }, [0, 260], 'warm-loam-and-coastal-soil', 'temperate-coastal-vegetation', 'coastal-sedimentary', 'variable'),
  'coastal-headland': region('coastal-headland', { coast: 1 }, [0, 120], 'coastal-soil-and-sand', 'coastal-scrub', 'coastal-cliff-rock', 'exposed')
});

export function getGeographicRegion(id) {
  return GEOGRAPHIC_REGION_CATALOG[id] || null;
}

export function listGeographicRegionIds() {
  return Object.keys(GEOGRAPHIC_REGION_CATALOG);
}
