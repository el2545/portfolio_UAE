// Basemap styles. Everything here is a pure function of the provider's JSON, so it can be tested without a map.
export const VECTOR_STYLE_URL = 'https://tiles.openfreemap.org/styles/bright';

const NIGHT = {
  land: '#0a1b2d', area: '#10273a', green: '#123036', water: '#0c3044', building: '#203546',
  major: '#9a543b', road: '#465866', minorLine: '#33485a', label: '#c9d6de', halo: '#0a1b2d',
};

export const rasterStyle = {
  version: 8,
  sources: {
    osm: {
      type: 'raster',
      tiles: ['https://tile.openstreetmap.org/{z}/{x}/{y}.png'],
      tileSize: 256,
      maxzoom: 19,
      attribution: '© OpenStreetMap contributors',
    },
  },
  layers: [
    { id: 'night-background', type: 'background', paint: { 'background-color': NIGHT.land } },
    {
      id: 'osm', type: 'raster', source: 'osm',
      paint: { 'raster-saturation': -0.85, 'raster-brightness-max': 0.62, 'raster-contrast': 0.22 },
    },
  ],
};

// The provider compares ref_length with 6 without a default, which logs an error for roads that have no reference.
function guardMissingRef(expression) {
  if (!Array.isArray(expression)) return expression;
  const [operator, operand, limit] = expression;
  if (operator === '<=' && operand?.[0] === 'get' && operand[1] === 'ref_length' && limit === 6) {
    return ['<=', ['number', ['get', 'ref_length'], 7], 6];
  }
  return expression.map(guardMissingRef);
}

function nightPaint(layer) {
  const id = layer.id;
  const source = layer['source-layer'];
  if (layer.type === 'background') return { 'background-color': NIGHT.land };
  if (layer.type === 'fill') {
    const fills = { water: NIGHT.water, building: NIGHT.building, park: NIGHT.green, landcover: NIGHT.green };
    const paint = { 'fill-color': fills[source] ?? NIGHT.area };
    if (layer.paint?.['fill-outline-color']) paint['fill-outline-color'] = NIGHT.minorLine;
    return paint;
  }
  if (layer.type === 'line') {
    if (source === 'waterway') return { 'line-color': NIGHT.water };
    if (source !== 'transportation') return { 'line-color': NIGHT.minorLine };
    return { 'line-color': /motorway|trunk|primary/.test(id) ? NIGHT.major : NIGHT.road };
  }
  if (layer.type === 'symbol') return { 'text-color': NIGHT.label, 'text-halo-color': NIGHT.halo };
  return {};
}

const isClutter = (layer) => layer.type === 'symbol' && /poi|housenumber|transit|shield/.test(layer.id);

const buildings = {
  id: 'city-buildings-3d',
  source: 'openmaptiles',
  'source-layer': 'building',
  type: 'fill-extrusion',
  minzoom: 14,
  paint: {
    'fill-extrusion-color': '#263d4e',
    'fill-extrusion-height': ['interpolate', ['linear'], ['zoom'], 14, 0, 15, ['coalesce', ['get', 'render_height'], 0]],
    'fill-extrusion-base': ['coalesce', ['get', 'render_min_height'], 0],
    'fill-extrusion-opacity': 0.24,
  },
};

export function nightStyle(style, sourceUrl = VECTOR_STYLE_URL) {
  const absolute = (value) => new URL(value, sourceUrl).href.replaceAll('%7B', '{').replaceAll('%7D', '}');
  const sources = Object.fromEntries(Object.entries(style.sources).map(([id, source]) => {
    const copy = { ...source };
    if (source.url) copy.url = absolute(source.url);
    if (source.tiles) copy.tiles = source.tiles.map(absolute);
    return [id, copy];
  }));
  const layers = style.layers.filter((layer) => !isClutter(layer)).map((layer) => {
    const themed = { ...layer, paint: { ...layer.paint, ...nightPaint(layer) } };
    if (layer.filter) themed.filter = guardMissingRef(layer.filter);
    return themed;
  });
  if (sources.openmaptiles) {
    const firstLabel = layers.findIndex((layer) => layer.type === 'symbol');
    layers.splice(firstLabel < 0 ? layers.length : firstLabel, 0, buildings);
  }
  const result = { ...style, sources, layers };
  if (typeof style.sprite === 'string') result.sprite = absolute(style.sprite);
  if (Array.isArray(style.sprite)) result.sprite = style.sprite.map((sprite) => ({ ...sprite, url: absolute(sprite.url) }));
  if (style.glyphs) result.glyphs = absolute(style.glyphs);
  return result;
}
