// Quality diagnostics of the archived SUMO recordings, read from the published replay files.
// Usage: node tools/replay-diagnostics.mjs           -> writes replay-diagnostics.json
//        node tools/replay-diagnostics.mjs --check   -> fails if the published file is stale
import fs from 'node:fs/promises';

const root = new URL('../', import.meta.url);
const read = async (file) => JSON.parse(await fs.readFile(new URL(file, root), 'utf8'));
const ZONES = ['maarif', 'hay_hassani', 'ben_msick', 'sidi_maarouf', 'bd_mohammed_v'];
const STOPPED = 0.1; // m/s, the threshold already used by the site and by SUMO's waiting time
const round = (value, digits) => Number(value.toFixed(digits));

export async function diagnose(zone) {
  const manifest = await read(`${zone}_traffic.json`);
  const vehicles = new Map(); // id -> { last, stopped, x, y }
  const gaps = [];
  let records = 0, stopped = 0, speedSum = 0, fastest = 0, peak = 0, final = 0;
  for (const chunk of manifest.chunks) {
    for (const [time, rows] of (await read(chunk.file)).frames) {
      final = rows.length;
      peak = Math.max(peak, rows.length);
      records += rows.length;
      for (const [id, , , x, y, , speed] of rows) {
        speedSum += speed;
        fastest = Math.max(fastest, speed);
        const isStopped = speed < STOPPED;
        if (isStopped) stopped++;
        const previous = vehicles.get(id);
        // SUMO omits a vehicle from the FCD output while it is off the network. An ID that
        // disappears and returns therefore left the network, which is what a teleport does.
        if (previous && time - previous.last > 1)
          gaps.push({ id, absence: time - previous.last - 1, waited: previous.stopped, jump: Math.hypot(x - previous.x, y - previous.y) });
        const continuous = previous && time - previous.last === 1;
        vehicles.set(id, { last: time, stopped: isStopped ? (continuous ? previous.stopped : 0) + 1 : 0, x, y });
      }
    }
  }
  const waited = gaps.map((gap) => gap.waited).sort((a, b) => a - b);
  return {
    records,
    vehicles: vehicles.size,
    meanSpeedKmh: round((speedSum / records) * 3.6, 1),
    maxSpeedKmh: round(fastest * 3.6, 1),
    stoppedShare: round(stopped / records, 3),
    peakVehicles: peak,
    finalVehicles: final,
    reappearances: gaps.length,
    reappearedVehicles: new Set(gaps.map((gap) => gap.id)).size,
    medianWaitBeforeGap: waited.length ? waited[waited.length >> 1] : null,
    waitedAtLeast290s: waited.filter((value) => value >= 290).length,
  };
}

if (process.argv[1] && import.meta.url.endsWith(process.argv[1].split(/[\\/]/).at(-1))) {
  const zones = {};
  for (const zone of ZONES) zones[zone] = await diagnose(zone);
  const output = JSON.stringify({
    version: 1,
    method: 'Computed from every published one-second FCD record. stoppedShare: records below 0.1 m/s. reappearances: a vehicle ID absent for at least one second that returns later; consistent with a SUMO teleport, not proof of one, and a lower bound because a vehicle that never returns is not counted.',
    zones,
  }, null, 1) + '\n';
  const target = new URL('replay-diagnostics.json', root);
  if (process.argv.includes('--check')) {
    if ((await fs.readFile(target, 'utf8')) !== output) throw new Error('replay-diagnostics.json is stale');
    console.log('PASS replay diagnostics match the published recordings');
  } else {
    await fs.writeFile(target, output);
    console.log(output);
  }
}
