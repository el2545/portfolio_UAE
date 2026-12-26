// Casablanca Mobility Explorer: loads a zone, replays the recording and keeps the controls in step.
// It drives one map view, 3D or 2D. Both views offer the same methods, so nothing here depends on the engine.
import { meanSpeed, readJSON, validateHeatmap } from './mobility-data.js';
import { PanelWorkshop } from './panel-workshop.js';
import { TrafficReplay } from './road-motion.js';

const i18n = window.PORTFOLIO_I18N;
const byId = (id) => document.getElementById(id);
const all = (selector) => [...document.querySelectorAll(selector)];

const ZONE_CENTERS = {
  maarif: [-7.6377, 33.5822],
  hay_hassani: [-7.6761, 33.5671],
  ben_msick: [-7.571, 33.5495],
  sidi_maarouf: [-7.6511, 33.5188],
  bd_mohammed_v: [-7.6088, 33.5884],
};
const RECORDS_PER_PAGE = 25;
const DRAW_INTERVAL = 1000 / 30;
const BUFFERING_NOTICE_DELAY = 200;
const STREET_ZOOM = 16;

const motion = matchMedia('(prefers-reduced-motion: reduce)');
const mapContainer = byId('case-map');
const mapWrap = mapContainer.closest('.di-map-wrap');
const timeline = byId('mapTimeline');

const state = {
  zone: 'maarif',
  mode: 'simulation',
  tilted: true,
  phase: 'idle', // idle | loading | ready | error
  buffering: false,
  playing: false,
  playWhenReady: false,
  step: 0,
  fraction: 0, // progress between two recorded seconds, kept when playback pauses
};
let view = null;
let workshop = null;
let starting = null;
let zoneData = null; // { replay, manifest, scenes } or { points }
let drawnVehicles = [];
let recordPage = 0;
// Each load, seek or playback run takes a number. Work that finishes with an old number is dropped.
let loadRun = 0;
let seekRun = 0;
let playRun = 0;

const frames = () => zoneData?.replay?.frames ?? [];
const currentFrame = () => frames()[state.step];
const isTraffic = () => state.mode === 'simulation';

// Live regions announce every write, so unchanged text is left alone.
function setText(element, text) {
  if (element.textContent !== text) element.textContent = text;
}

// --- Notices and indicators

function streetHint() {
  if (view.zoom < STREET_ZOOM) return 'overviewHint';
  const visible = drawnVehicles.filter((vehicle) => view.inView(vehicle));
  if (!visible.length) return 'emptyView';
  if (visible.every((vehicle) => vehicle.speed < 0.1)) return 'stoppedView';
  return state.playing ? 'sceneNoteShort' : 'resumeHint';
}

function replayNotice() {
  if (state.phase === 'idle' || state.phase === 'loading') return ['loadingScene'];
  if (state.phase === 'error') return ['loadFailure'];
  if (!isTraffic()) return ['densityTab'];
  if (state.buffering) return ['buffering'];
  if (state.playing) return ['playing', streetHint()];
  return [state.step === frames().length - 1 ? 'ended' : 'paused', streetHint()];
}

function updateNotice() {
  const [title, hint] = replayNotice();
  setText(byId('replayState'), i18n.ad(title));
  setText(byId('replayHint'), hint ? i18n.ad(hint) : '');
  const ready = state.phase === 'ready';
  byId('activeScene').disabled = !ready || !zoneData.scenes?.length;
}

function updateControls() {
  for (const button of all('[data-map-mode]')) button.setAttribute('aria-pressed', String(button.dataset.mapMode === state.mode));
  for (const button of all('[data-map-zone]')) button.setAttribute('aria-pressed', String(button.dataset.mapZone === state.zone));
  const supports3D = view?.supports3D !== false;
  const shows3D = state.tilted && isTraffic() && supports3D;
  for (const button of all('[data-map-view]')) {
    const tilted = button.dataset.mapView === '3d';
    button.setAttribute('aria-pressed', String(tilted === shows3D));
    button.disabled = tilted && !(supports3D && isTraffic());
    button.title = tilted && !supports3D ? i18n.message('webglRequired') : '';
  }
  document.querySelector('.di-playback').hidden = !isTraffic();
  byId('mapStreet').hidden = !isTraffic();
  byId('activeScene').hidden = !isTraffic();
  document.querySelector('.di-map-legend').dataset.mode = state.mode;
  setText(byId('mapLegendText'), i18n.message(isTraffic() ? 'vehicleLegend' : 'heatLegend'));
  byId('mapZoneLabel').textContent = i18n.zoneLabel(state.zone);
  byId('mapModeLabel').textContent = i18n.ad(isTraffic() ? 'trafficTab' : 'densityTab');
  byId('mapSourceHeat').href = `${state.zone}_heatmap.json`;
  byId('mapSourceSimulation').href = `${state.zone}_traffic.json`;
}

function updateIndicators() {
  const vehicles = currentFrame()?.vehicles;
  const speed = vehicles ? meanSpeed(vehicles) : null;
  const count = (value) => (value === undefined ? '—' : i18n.number(value, 0));
  byId('mapKpiPoints').textContent = count(vehicles?.length ?? zoneData?.points?.length);
  byId('mapKpiPointsLabel').textContent = i18n.t(isTraffic() ? 'Vehicles at this second' : 'Weighted samples');
  byId('mapKpiRecords').textContent = count(zoneData?.manifest?.records);
  byId('mapKpiSpeed').textContent = speed === null ? '—' : i18n.speed(speed * 3.6);
  byId('mapKpiSteps').textContent = count(zoneData?.manifest && frames().length);
  // Only the sample count has a meaning for the static density layer.
  for (const id of ['mapKpiRecords', 'mapKpiSpeed', 'mapKpiSteps']) byId(id).closest('.di-map-kpi').hidden = !isTraffic();
}

function updateTimeline() {
  const last = Math.max(0, frames().length - 1);
  const time = currentFrame()?.time ?? 0;
  const end = frames()[last]?.time ?? 0;
  timeline.max = String(last);
  timeline.value = String(state.step);
  timeline.setAttribute('aria-valuetext', `${i18n.clock(time)} / ${i18n.clock(end)}`);
  byId('mapTimeCurrent').textContent = i18n.clock(time);
  byId('mapTimeTotal').textContent = i18n.clock(end);
}

function setPhase(phase) {
  state.phase = phase;
  const loading = phase === 'loading';
  mapWrap.classList.toggle('is-loading', loading);
  mapContainer.setAttribute('aria-busy', String(loading));
  byId('mapRetry').hidden = phase !== 'error';
  const playable = phase === 'ready' && isTraffic();
  for (const id of ['mapPrevious', 'mapPlay', 'mapNext', 'mapTimeline', 'mapPlaybackSpeed']) byId(id).disabled = !playable;
  updateNotice();
}

function fail(error, message) {
  console.error('Mobility explorer:', error);
  stopPlayback();
  setText(byId('mapStatus'), i18n.message(message));
  setPhase('error');
}

// --- Source records and map detail

function recordRows() {
  if (!isTraffic()) {
    return (zoneData?.points ?? []).map(([lat, lng, weight], index) => [String(index + 1), lat, lng, weight]);
  }
  return (currentFrame()?.vehicles ?? []).map(({ id, lat, lng, speed }) => [id, lat, lng, speed]);
}

function renderRecords() {
  if (!document.querySelector('.di-records').open) return;
  const rows = recordRows();
  const first = recordPage * RECORDS_PER_PAGE;
  const page = rows.slice(first, first + RECORDS_PER_PAGE);
  byId('recordValue').textContent = i18n.t(isTraffic() ? 'Speed (m/s)' : 'Source weight');
  byId('recordRows').replaceChildren(...page.map(([id, lat, lng, value]) => {
    const row = document.createElement('tr');
    for (const text of [id, i18n.number(lat, 5), i18n.number(lng, 5), i18n.number(value)]) {
      const cell = row.insertCell();
      cell.dir = 'ltr';
      cell.textContent = text;
    }
    return row;
  }));
  setText(byId('recordStatus'), rows.length
    ? i18n.message('recordRange', ...[first + 1, first + page.length, rows.length].map((n) => i18n.number(n, 0)))
    : i18n.t('Load a layer to view its records.'));
  byId('recordPrevious').disabled = first === 0;
  byId('recordNext').disabled = first + RECORDS_PER_PAGE >= rows.length;
}

function turnRecordPage(change) {
  recordPage += change;
  renderRecords();
}

function showDetail(title, body) {
  byId('mapInspectorTitle').textContent = title;
  byId('mapInspectorBody').textContent = body;
  byId('mapInspector').hidden = false;
}

function showVehicle(id) {
  const frame = currentFrame();
  const vehicle = frame?.vehicles.find((candidate) => candidate.id === id);
  if (!vehicle) return;
  showDetail(i18n.message('vehicleTitle', id), i18n.message('vehicleBody', i18n.speed(vehicle.speed * 3.6), i18n.clock(frame.time)));
}

const showSample = (weight) =>
  showDetail(i18n.message('densityTitle'), i18n.message('densityBody', i18n.number(weight), i18n.zoneLabel(state.zone)));

// --- Replay

function draw(vehicles) {
  drawnVehicles = vehicles;
  view.drawVehicles(vehicles);
}

// Shows one recorded second. Resolves to false when a later request replaced this one or its data failed to load.
async function seek(target) {
  const run = ++seekRun;
  const { replay } = zoneData;
  const last = frames().length - 1;
  const step = Math.min(Math.max(target, 0), last);
  replay.pin(step);
  const notice = setTimeout(() => { state.buffering = true; updateNotice(); }, BUFFERING_NOTICE_DELAY);
  try {
    await Promise.all([replay.frame(step), replay.frame(Math.min(step + 1, last))]);
  } catch (error) {
    if (run === seekRun) fail(error, 'dataError');
    return false;
  } finally {
    clearTimeout(notice);
    if (run === seekRun) state.buffering = false;
  }
  if (run !== seekRun) return false;

  state.step = step;
  state.fraction = 0;
  recordPage = 0;
  draw(currentFrame().vehicles);
  view.drawDots();
  workshop.showFrame(currentFrame());
  updateTimeline();
  updateIndicators();
  updateNotice();
  renderRecords();
  return true;
}

function stopPlayback() {
  playRun++;
  state.playing = false;
  setText(byId('mapPlay'), i18n.t('Play'));
}

function pause() {
  stopPlayback();
  updateNotice();
}

async function play() {
  if (state.phase !== 'ready' || !isTraffic()) return;
  stopPlayback();
  const run = playRun;
  if (state.step === frames().length - 1 && !await seek(0)) return;
  if (run !== playRun) return;
  state.playing = true;
  setText(byId('mapPlay'), i18n.t('Pause'));
  updateNotice();

  const second = 1000 / Number(byId('mapPlaybackSpeed').value);
  let secondStart = performance.now() - state.fraction * second;
  let lastDraw = 0;
  const tick = async (now) => {
    if (run !== playRun) return;
    const fraction = (now - secondStart) / second;
    if (fraction >= 1) {
      if (!await seek(state.step + 1) || run !== playRun) return;
      if (state.step === frames().length - 1) {
        pause();
        return;
      }
      // Counting from the planned start keeps 1× in real time; after a slow load the clock restarts instead of rushing.
      secondStart = Math.max(secondStart + second, performance.now() - second);
    } else if (!motion.matches && now - lastDraw >= DRAW_INTERVAL) {
      state.fraction = Math.max(0, fraction);
      draw(zoneData.replay.between(currentFrame(), frames()[state.step + 1], state.fraction));
      lastDraw = now;
    }
    requestAnimationFrame(tick);
  };
  requestAnimationFrame(tick);
}

function seekFromControl(step) {
  stopPlayback();
  seek(step);
}

async function showActiveScene() {
  stopPlayback();
  const { scenes } = zoneData;
  const next = scenes.find(({ time }) => time > state.step + 5) ?? scenes[0];
  if (!await seek(next.time)) return;
  view.focusStreet(zoneData.manifest.focus);
  if (!motion.matches) play();
}

// --- Loading

async function loadTraffic(zone) {
  const [manifest, network, sites, scenes, crossings] = await Promise.all([
    readJSON(`${zone}_traffic.json`),
    readJSON(`${zone}_roads.json`),
    readJSON('advertising-sites.json'),
    readJSON('active-scenes.json'),
    readJSON('panel-crossings.json').catch((error) => {
      console.warn('Crossing counts unavailable; the billboards stay usable without them.', error);
      return null;
    }),
  ]);
  const replay = new TrafficReplay(manifest, network, (file) => readJSON(file, { compressed: false }));
  await replay.frame(manifest.initialTime);
  return { replay, manifest, network, scenes: scenes.zones[zone], sites: sites.zones[zone], crossings: crossings?.zones[zone].panels ?? null };
}

async function loadDensity(zone) {
  const data = await readJSON(`${zone}_heatmap.json`);
  validateHeatmap(data, zone);
  return { points: data.points };
}

function boundsOf(points) {
  const lats = points.map(([lat]) => lat);
  const lngs = points.map(([, lng]) => lng);
  return [[Math.min(...lngs), Math.min(...lats)], [Math.max(...lngs), Math.max(...lats)]];
}

async function showTraffic() {
  view.showNetwork(zoneData.network);
  workshop.show(zoneData.sites, zoneData.network, zoneData.crossings);
  if (await seek(zoneData.manifest.initialTime)) view.focusStreet(zoneData.manifest.focus);
}

function showDensity() {
  view.showDensity(zoneData.points);
  view.focusBounds(boundsOf(zoneData.points));
}

async function loadZone() {
  const run = ++loadRun;
  seekRun++;
  stopPlayback();
  zoneData = null;
  drawnVehicles = [];
  state.step = 0;
  recordPage = 0;
  byId('mapInspector').hidden = true;
  workshop.clear();
  view.clear();
  updateControls();
  updateIndicators();
  updateTimeline();
  renderRecords();
  setPhase('loading');
  setText(byId('mapStatus'), i18n.message(isTraffic() ? 'loadingSimulation' : 'loadingHeat', i18n.zoneLabel(state.zone)));
  try {
    const data = await (isTraffic() ? loadTraffic : loadDensity)(state.zone);
    if (run !== loadRun) return;
    zoneData = data;
    view.setPerspective(state.tilted && isTraffic());
    if (isTraffic()) await showTraffic();
    else showDensity();
  } catch (error) {
    if (run === loadRun) fail(error, 'dataError');
    return;
  }
  if (run !== loadRun || state.phase === 'error') return;
  setPhase('ready');
  updateIndicators();
  renderRecords();
  const hint = isTraffic() ? i18n.message(view.hint) : i18n.ad('staticHint');
  setText(byId('mapStatus'), i18n.message('loaded', i18n.zoneLabel(state.zone), i18n.message(view.base), hint));
  if (state.playWhenReady && !motion.matches) play();
  state.playWhenReady = false;
}

const supportsWebGL2 = () =>
  Boolean(document.createElement('canvas').getContext('webgl2', { failIfMajorPerformanceCaveat: true }));

async function createView() {
  const options = {
    center: ZONE_CENTERS[state.zone], motion, onVehicle: showVehicle, onSample: showSample, onMove: updateNotice,
  };
  if (supportsWebGL2()) {
    try {
      const { createView3D } = await import('./map-view-3d.js');
      return await createView3D(mapContainer, options);
    } catch (error) {
      console.warn('3D map unavailable; starting the compatible 2D map.', error);
      mapContainer.replaceChildren();
    }
  }
  const { createView2D } = await import('./map-view-2d.js');
  return createView2D(mapContainer, options);
}

async function openMap() {
  setPhase('loading');
  setText(byId('mapStatus'), i18n.ad('loadingScene'));
  mapContainer.classList.remove('is-fallback');
  mapContainer.replaceChildren();
  try {
    view = await createView();
  } catch (error) {
    mapContainer.classList.add('is-fallback');
    mapContainer.textContent = i18n.message('mapUnavailable');
    fail(error, 'mapUnavailableStatus');
    return;
  }
  workshop = new PanelWorkshop(view, seekFromControl);
  new ResizeObserver(() => view.resize()).observe(mapContainer);
  await loadZone();
}

// Starts the map once, or reloads the chosen zone when the map already exists.
function refresh() {
  if (view) return loadZone();
  updateControls();
  starting ??= openMap().finally(() => { starting = null; });
  return starting;
}

// --- Visitor actions

function chooseMode(mode) {
  if (mode === state.mode && state.phase === 'ready') {
    if (isTraffic()) play();
    return;
  }
  state.mode = mode;
  state.playWhenReady = isTraffic();
  refresh();
}

function chooseZone(zone) {
  if (zone === state.zone && state.phase !== 'error') return;
  state.playWhenReady = state.playing;
  state.zone = zone;
  refresh();
}

function choosePerspective(tilted) {
  state.tilted = tilted;
  updateControls();
  view?.setPerspective(tilted);
}

function showBillboards() {
  if (isTraffic() && state.phase === 'ready') {
    workshop.select(workshop.selected, { focus: true });
    play();
  } else {
    chooseMode('simulation');
  }
  mapContainer.scrollIntoView({ block: 'center' });
}

function showWholeZone() {
  if (state.phase === 'ready') view.focusBounds(zoneData.manifest?.bounds ?? boundsOf(zoneData.points));
}

function bindControls() {
  const onClick = (id, action) => byId(id).addEventListener('click', action);
  for (const button of all('[data-map-mode]')) button.addEventListener('click', () => chooseMode(button.dataset.mapMode));
  for (const button of all('[data-map-zone]')) button.addEventListener('click', () => chooseZone(button.dataset.mapZone));
  for (const button of all('[data-map-view]')) button.addEventListener('click', () => choosePerspective(button.dataset.mapView === '3d'));
  onClick('mapPrevious', () => seekFromControl(state.step - 1));
  onClick('mapNext', () => seekFromControl(state.step + 1));
  onClick('mapPlay', () => (state.playing ? pause() : play()));
  onClick('mapStreet', () => { if (state.phase === 'ready') view.focusStreet(zoneData.manifest.focus); });
  onClick('mapOverview', showWholeZone);
  onClick('activeScene', showActiveScene);
  onClick('adStart', showBillboards);
  onClick('mapRetry', refresh);
  onClick('mapInspectorClose', () => { byId('mapInspector').hidden = true; });
  onClick('recordPrevious', () => turnRecordPage(-1));
  onClick('recordNext', () => turnRecordPage(1));
  timeline.addEventListener('input', () => seekFromControl(timeline.valueAsNumber));
  byId('mapPlaybackSpeed').addEventListener('change', () => { if (state.playing) play(); });
  document.querySelector('.di-records').addEventListener('toggle', () => {
    if (state.playing) pause();
    renderRecords();
  });
  // Reading a document or leaving the tab should not let the recording run on unseen.
  document.addEventListener('visibilitychange', () => { if (document.hidden && state.playing) pause(); });
  document.addEventListener('portfolio:reading', () => { if (state.playing) pause(); });
}

export function startExplorer() {
  bindControls();
  updateControls();
  const observer = new IntersectionObserver((entries) => {
    if (!entries.some((entry) => entry.isIntersecting)) return;
    observer.disconnect();
    if (!view) refresh();
  }, { rootMargin: '200px' });
  observer.observe(mapContainer);
}
