// MapLibre + Three.js view. It has the same methods as the 2D view in map-view-2d.js.
import { loadStylesheet, withTimeout } from './load-asset.js';
import { VECTOR_STYLE_URL, nightStyle, rasterStyle } from './map-style.mjs';
import { paintColours, paintIndex, toLngLat } from './road-motion.js';

const i18n = window.PORTFOLIO_I18N;
const STREET_ZOOM = 16;
const TILT = { pitch: 58, bearing: -18 };
const FLAT = { pitch: 0, bearing: 0 };
const collection = (features = []) => ({ type: 'FeatureCollection', features });
const line = (coordinates, properties = {}) => ({ type: 'Feature', properties, geometry: { type: 'LineString', coordinates } });
const point = (coordinates, properties) => ({ type: 'Feature', properties, geometry: { type: 'Point', coordinates } });

async function chooseStyle() {
  try {
    const response = await fetch(VECTOR_STYLE_URL, { signal: AbortSignal.timeout(4500) });
    if (!response.ok) throw new Error(`HTTP ${response.status}`);
    return { style: nightStyle(await response.json()), base: 'vectorBase' };
  } catch (error) {
    console.warn('Vector basemap unavailable; using raster tiles.', error);
    return { style: rasterStyle, base: 'rasterBase' };
  }
}

const mapLocale = () => ({
  'NavigationControl.ZoomIn': i18n.t('Zoom in'),
  'NavigationControl.ZoomOut': i18n.t('Zoom out'),
  'NavigationControl.ResetBearing': i18n.t('Reset bearing to north'),
  'FullscreenControl.Enter': i18n.t('Enter fullscreen'),
  'FullscreenControl.Exit': i18n.t('Exit fullscreen'),
  'AttributionControl.ToggleAttribution': i18n.t('Toggle attribution'),
  'Map.Title': i18n.t('Map'),
  'CooperativeGesturesHandler.WindowsHelpText': i18n.t('Use Ctrl + scroll to zoom the map'),
  'CooperativeGesturesHandler.MacHelpText': i18n.t('Use ⌘ + scroll to zoom the map'),
  'CooperativeGesturesHandler.MobileHelpText': i18n.t('Use two fingers to move the map'),
});

// Line widths follow the network's lane widths in metres from street zoom upwards.
const laneWidth = (margin) => {
  const width = ['+', ['get', 'width'], margin];
  return ['interpolate', ['exponential', 2], ['zoom'], 14, ['*', width, 0.126], 20, ['*', width, 8.08]];
};

const projectLayers = [
  {
    id: 'traffic-heat', type: 'heatmap', source: 'heat-points', maxzoom: 24,
    paint: {
      'heatmap-weight': ['get', 'weight'],
      // Set from the kernel density of the five exports (tools/heat-scale.mjs), so that only the densest
      // places reach the last colour. All zones share one scale and can be compared at the same zoom.
      'heatmap-intensity': ['interpolate', ['linear'], ['zoom'],
        11, 0.0032, 12, 0.0048, 13, 0.0075, 14, 0.012, 15, 0.019, 16, 0.032, 17, 0.046, 18, 0.075],
      'heatmap-radius': ['interpolate', ['linear'], ['zoom'], 11, 12, 16, 32, 20, 80],
      'heatmap-opacity': 0.76,
      'heatmap-color': ['interpolate', ['linear'], ['heatmap-density'],
        0, 'rgba(46,125,143,0)', 0.08, 'rgba(46,125,143,0.55)', 0.35, '#2e7d8f', 0.69, '#d0a34b', 1, '#b74922'],
    },
  },
  ...[['sumo-road-edge', '#6c7b83', 0.35], ['sumo-road-surface', '#344551', 0]].map(([id, colour, margin]) => ({
    id, type: 'line', source: 'sumo-roads', minzoom: STREET_ZOOM,
    layout: { 'line-join': 'round', 'line-cap': 'round' },
    paint: { 'line-color': colour, 'line-width': laneWidth(margin) },
  })),
  {
    id: 'vehicle-dots', type: 'circle', source: 'vehicle-dots', maxzoom: STREET_ZOOM,
    paint: {
      'circle-color': ['get', 'colour'],
      'circle-radius': ['interpolate', ['linear'], ['zoom'], 11, 1.6, 16, 4],
      'circle-stroke-color': '#0a1b2d', 'circle-stroke-width': 0.5,
    },
  },
  {
    id: 'ad-segment-line', type: 'line', source: 'ad-segment',
    paint: { 'line-color': ['get', 'colour'], 'line-width': 5, 'line-opacity': 0.8, 'line-dasharray': [2, 2] },
  },
  {
    id: 'panel-gate-line', type: 'line', source: 'panel-gate', minzoom: STREET_ZOOM,
    paint: { 'line-color': '#ffffff', 'line-width': 4 },
  },
];

export async function createView3D(container, options) {
  const [maplibre, { Traffic3D }, { style, base }] = await Promise.all([
    withTimeout(import('./maplibre-gl.mjs'), 12_000, 'Map engine'),
    import('./traffic-3d.js'),
    chooseStyle(),
    loadStylesheet('maplibre-gl.css'),
  ]);
  const view = new View3D(maplibre, container, style, options);
  try {
    await withTimeout(view.map.once('load'), 20_000, 'Map start');
    view.addLayers(new Traffic3D(maplibre));
  } catch (error) {
    view.destroy();
    throw error;
  }
  view.base = base;
  return view;
}

class View3D {
  supports3D = true;
  hint = 'maplibreHint';
  tilted = true;
  vehicles = [];
  markers = [];
  // Set while the camera flies to the street, so a 2D/3D switch does not stop it half-way.
  flight = null;

  constructor(maplibre, container, style, { center, motion, onVehicle, onMove }) {
    this.maplibre = maplibre;
    this.motion = motion;
    this.map = new maplibre.Map({
      container, style, center, zoom: 13.2, ...TILT, canvasContextAttributes: { antialias: true },
      cooperativeGestures: true, locale: mapLocale(),
    });
    this.map.addControl(new maplibre.NavigationControl({ visualizePitch: true }), 'top-right');
    this.map.addControl(new maplibre.FullscreenControl({ container: container.parentElement }), 'top-right');
    this.map.addControl(new maplibre.ScaleControl({ unit: 'metric' }), 'bottom-left');
    this.map.touchPitch.enable();
    this.onVehicle = onVehicle;
    this.onMove = onMove;
  }

  addLayers(traffic) {
    for (const id of ['heat-points', 'sumo-roads', 'vehicle-dots', 'ad-segment', 'panel-gate']) {
      this.map.addSource(id, { type: 'geojson', data: collection() });
    }
    for (const layer of projectLayers) this.map.addLayer(layer);
    this.traffic = traffic;
    this.map.addLayer(traffic);
    this.map.on('zoom', () => this.showMarkersAtStreetZoom());
    this.map.on('moveend', () => { this.drawDots(); this.onMove(); });
    this.map.on('click', ({ point }) => {
      const vehicle = this.nearestVehicle(point);
      if (vehicle) this.onVehicle(vehicle.id);
    });
  }

  setSource(id, features) { this.map.getSource(id).setData(collection(features)); }

  clear() {
    for (const id of ['heat-points', 'sumo-roads']) this.setSource(id, []);
    this.drawVehicles([]);
    this.drawDots();
    this.clearPanels();
  }

  showDensity(points) {
    this.setSource('heat-points', points.map(([lat, lng, weight]) => point([lng, lat], { weight })));
  }

  showNetwork(network) {
    this.traffic.setNetwork(network);
    this.setSource('sumo-roads', network.lanes.filter((lane) => lane && lane.driveable !== false).map((lane) =>
      line(lane.shape.map(([x, y]) => toLngLat(x, y, network.origin, network.scale)), { width: lane.width })));
  }

  drawVehicles(vehicles) {
    this.vehicles = vehicles;
    this.traffic.update(vehicles);
  }

  // The car models exist only at street zoom. Below it, each recorded vehicle is a dot, refreshed once per recorded second.
  drawDots() {
    const visible = this.map.getZoom() < STREET_ZOOM ? this.vehicles : [];
    this.setSource('vehicle-dots', visible.map((vehicle) =>
      point([vehicle.lng, vehicle.lat], { colour: paintColours[paintIndex(vehicle.id)] })));
  }

  get zoom() { return this.map.getZoom(); }

  inView({ lng, lat }) {
    const { x, y } = this.map.project([lng, lat]);
    const { clientWidth, clientHeight } = this.map.getCanvas();
    return x >= 0 && y >= 0 && x <= clientWidth && y <= clientHeight;
  }

  nearestVehicle(target) {
    let nearest = null;
    let best = 20 ** 2;
    for (const vehicle of this.vehicles) {
      const { x, y } = this.map.project([vehicle.lng, vehicle.lat]);
      const distance = (x - target.x) ** 2 + (y - target.y) ** 2;
      if (distance < best) [nearest, best] = [vehicle, distance];
    }
    return nearest;
  }

  move(camera, duration) {
    this.map.easeTo({ ...camera, duration: this.motion.matches ? 0 : duration });
  }

  setPerspective(tilted) {
    this.tilted = tilted;
    if (this.map.getLayer('city-buildings-3d')) {
      this.map.setLayoutProperty('city-buildings-3d', 'visibility', tilted ? 'visible' : 'none');
    }
    this.move({ ...this.flight, ...(tilted ? TILT : FLAT) }, 850);
  }

  focusStreet(center) {
    this.map.stop();
    this.flight = { center, zoom: innerWidth < 760 ? 18.8 : 18.6 };
    this.map.once('moveend', () => { this.flight = null; });
    this.move({ ...this.flight, pitch: this.tilted ? TILT.pitch : 0, bearing: TILT.bearing }, 850);
  }

  focusBounds(bounds) {
    const camera = this.map.cameraForBounds(bounds, { padding: innerWidth < 760 ? 44 : 72, maxZoom: 15.25 });
    if (camera) this.move({ ...camera, ...(this.tilted ? TILT : FLAT) }, 1000);
  }

  // --- Teaching billboards
  setPanels(panels) {
    this.clearPanels();
    this.traffic.setBillboards(panels.map(({ site }) => site));
    this.markers = panels.map(({ button, position }) =>
      new this.maplibre.Marker({ element: button, anchor: 'bottom', offset: [0, -72] }).setLngLat(position).addTo(this.map));
    this.showMarkersAtStreetZoom();
  }

  clearPanels() {
    this.traffic.setBillboards([]);
    this.markers.forEach((marker) => marker.remove());
    this.markers = [];
    this.setSource('ad-segment', []);
    this.setSource('panel-gate', []);
  }

  showMarkersAtStreetZoom() {
    for (const marker of this.markers) marker.getElement().style.visibility = this.zoom >= STREET_ZOOM ? 'visible' : 'hidden';
  }

  drawPanelLines({ segment, colour, gate }) {
    this.setSource('ad-segment', [line(segment, { colour })]);
    this.setSource('panel-gate', gate ? [line(gate)] : []);
  }

  focusPanel({ position, site }) {
    const pitch = this.map.getPitch();
    this.move({ center: position, zoom: 19, pitch, bearing: pitch > 0 ? site.angle : 0 }, 650);
  }

  setAdvertisingTime(time) { this.traffic.setAdvertisingTime(time); }

  resize() { this.map.resize(); }
  destroy() { this.map.remove(); }
}
