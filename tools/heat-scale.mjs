// Prints the median and highest kernel density of each density export, by zoom level, at intensity 1.
// map-view-3d.js sets heatmap-intensity close to the inverse of these peaks. Run: node tools/heat-scale.mjs
import { readFileSync } from 'node:fs';

const ZONES = ['maarif', 'hay_hassani', 'ben_msick', 'sidi_maarouf', 'bd_mohammed_v'];
const ZOOMS = [11, 12, 13, 14, 15, 16, 17, 18];
const SAMPLE_STEP = 15;
const GAUSSIAN = 0.3989422804014327; // MapLibre's kernel: weight × GAUSSIAN × exp(−4.5 × (distance / radius)²)

// Same stops as heatmap-radius in map-view-3d.js.
const radiusAt = (zoom) => (zoom <= 16 ? 12 + (zoom - 11) * 4 : 32 + (zoom - 16) * 12);

function project([lat, lng, weight], zoom) {
  const pixelsPerDegree = (512 * 2 ** zoom) / 360;
  const mercator = Math.log(Math.tan(Math.PI / 4 + (lat * Math.PI) / 360)) * (180 / Math.PI);
  return { x: lng * pixelsPerDegree, y: mercator * pixelsPerDegree, weight };
}

function densities(samples, zoom) {
  const radius = radiusAt(zoom);
  const points = samples.map((sample) => project(sample, zoom));
  const column = ({ x }) => Math.floor(x / radius);
  const row = ({ y }) => Math.floor(y / radius);
  const cells = Map.groupBy(points, (point) => `${column(point)},${row(point)}`);
  const densityAt = (centre) => {
    let total = 0;
    for (const dx of [-1, 0, 1]) for (const dy of [-1, 0, 1]) {
      for (const { x, y, weight } of cells.get(`${column(centre) + dx},${row(centre) + dy}`) ?? []) {
        const squared = ((x - centre.x) ** 2 + (y - centre.y) ** 2) / radius ** 2;
        if (squared < 1) total += weight * GAUSSIAN * Math.exp(-4.5 * squared);
      }
    }
    return total;
  };
  return points.filter((_, index) => index % SAMPLE_STEP === 0).map(densityAt).sort((a, b) => a - b);
}

for (const zone of ZONES) {
  const { points } = JSON.parse(readFileSync(new URL(`../${zone}_heatmap.json`, import.meta.url)));
  const columns = ZOOMS.map((zoom) => {
    const values = densities(points, zoom);
    return [`zoom ${zoom}`, `${values[values.length >> 1].toFixed(1)} / ${values.at(-1).toFixed(1)}`];
  });
  console.log(zone, Object.fromEntries(columns));
}
