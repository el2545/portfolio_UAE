// Reading and checking the archived SUMO exports.
const finite = (value) => typeof value === 'number' && Number.isFinite(value);

export function meanSpeed(vehicles) {
  if (!vehicles.length) return null;
  return vehicles.reduce((total, vehicle) => total + vehicle.speed, 0) / vehicles.length;
}

// A heat point is [latitude, longitude, weight]; the export does not document the weight's unit.
export function validateHeatmap(data, zone) {
  if (data.type !== 'sumo_geo_heatmap' || data.zone !== zone || !data.points?.length) {
    throw new Error(`Invalid density export for ${zone}`);
  }
  for (const [lat, lng, weight] of data.points) {
    const valid = finite(lat) && Math.abs(lat) <= 90 && finite(lng) && Math.abs(lng) <= 180;
    if (!valid || !finite(weight) || weight < 0) throw new Error(`Invalid density sample in ${zone}`);
  }
}

// GitHub Pages serves .gz files as they are, while some servers decode them on the way.
async function readCompressed(url, signal) {
  const response = await fetch(url + '.gz', { signal });
  if (!response.ok) throw new Error(`HTTP ${response.status} for ${url}.gz`);
  const bytes = new Uint8Array(await response.arrayBuffer());
  const compressed = bytes[0] === 0x1f && bytes[1] === 0x8b;
  if (!compressed) return JSON.parse(new TextDecoder().decode(bytes));
  const stream = new Blob([bytes]).stream().pipeThrough(new DecompressionStream('gzip'));
  return new Response(stream).json();
}

export async function readJSON(url, { compressed = true } = {}) {
  const signal = AbortSignal.timeout(45_000);
  if (compressed && 'DecompressionStream' in window) {
    try {
      return await readCompressed(url, signal);
    } catch (error) {
      if (signal.aborted) throw error;
      console.warn('Compressed export unavailable; reading the plain JSON instead.', error);
    }
  }
  const response = await fetch(url, { signal });
  if (!response.ok) throw new Error(`HTTP ${response.status} for ${url}`);
  return response.json();
}
