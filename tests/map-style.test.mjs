import assert from 'node:assert/strict';
import { test } from 'node:test';
import { nightStyle } from '../map-style.mjs';

const provider = {
  version: 8,
  glyphs: '/fonts/{fontstack}/{range}.pbf',
  sprite: '/sprites/bright',
  sources: { openmaptiles: { type: 'vector', url: '/planet' } },
  layers: [
    { id: 'background', type: 'background', paint: { 'background-color': '#fff' } },
    { id: 'water', type: 'fill', source: 'openmaptiles', 'source-layer': 'water', paint: { 'fill-color': 'blue' } },
    { id: 'road_trunk', type: 'line', source: 'openmaptiles', 'source-layer': 'transportation', paint: { 'line-width': 3 } },
    { id: 'poi_shop', type: 'symbol', source: 'openmaptiles', 'source-layer': 'poi' },
    {
      id: 'road_label', type: 'symbol', source: 'openmaptiles', 'source-layer': 'transportation_name',
      filter: ['all', ['<=', ['get', 'ref_length'], 6], ['has', 'name']],
    },
  ],
};

test('the night style recolours the basemap without changing the provider object', () => {
  const before = structuredClone(provider);
  const style = nightStyle(provider, 'https://tiles.example/styles/bright');
  assert.deepEqual(provider, before);
  assert.deepEqual(style.layers.map(({ id }) => id), ['background', 'water', 'road_trunk', 'city-buildings-3d', 'road_label']);
  assert.notEqual(style.layers[1].paint['fill-color'], 'blue');
  assert.equal(style.layers[2].paint['line-width'], 3);
});

test('relative addresses become absolute and keep their placeholders', () => {
  const style = nightStyle(provider, 'https://tiles.example/styles/bright');
  assert.equal(style.sources.openmaptiles.url, 'https://tiles.example/planet');
  assert.equal(style.glyphs, 'https://tiles.example/fonts/{fontstack}/{range}.pbf');
});

test('roads without a reference no longer compare a missing number', () => {
  const { filter } = nightStyle(provider).layers.at(-1);
  assert.deepEqual(filter, ['all', ['<=', ['number', ['get', 'ref_length'], 7], 6], ['has', 'name']]);
});
