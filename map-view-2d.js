// Leaflet view for browsers without WebGL2, or when the 3D engine cannot start.
// It has the same methods as the 3D view in map-view-3d.js.
import { loadScript, loadStylesheet, withTimeout } from './load-asset.js';
import { paintColours, paintIndex, toLngLat } from './road-motion.js';
import { createCarSprites } from './vehicle-renderer.js';

const i18n = window.PORTFOLIO_I18N;
const STREET_ZOOM = 16;
const CAR_LENGTH_METRES = 5;
const CAR_SPRITE_PIXELS = 38;
const latLng = ([lng, lat]) => [lat, lng];

async function loadLeaflet() {
  await loadStylesheet('leaflet.css');
  if (!window.L) await loadScript('leaflet.js');
  if (!window.L.heatLayer) await loadScript('leaflet-heat.js');
  return window.L;
}

export async function createView2D(container, options) {
  const leaflet = await withTimeout(loadLeaflet(), 15_000, 'Compatible map');
  return new View2D(leaflet, container, options);
}

class View2D {
  supports3D = false;
  base = 'compatibleBase';
  hint = 'leafletHint';
  vehicles = [];
  samples = [];
  cars = new Map();
  sprites = createCarSprites();

  constructor(leaflet, container, { center, motion, onVehicle, onSample, onMove }) {
    this.leaflet = leaflet;
    this.motion = motion;
    this.onVehicle = onVehicle;
    this.map = leaflet.map(container, {
      center: latLng(center), zoom: 13, preferCanvas: true, scrollWheelZoom: false, zoomControl: false,
    });
    leaflet.control.zoom({ zoomInTitle: i18n.t('Zoom in'), zoomOutTitle: i18n.t('Zoom out') }).addTo(this.map);
    leaflet.tileLayer('https://tile.openstreetmap.org/{z}/{x}/{y}.png', {
      maxZoom: 19, attribution: '&copy; OpenStreetMap contributors',
    }).addTo(this.map);
    this.roads = leaflet.layerGroup().addTo(this.map);
    this.dots = leaflet.layerGroup().addTo(this.map);
    this.carLayer = leaflet.layerGroup().addTo(this.map);
    this.panels = leaflet.layerGroup().addTo(this.map);
    this.panelLines = leaflet.layerGroup().addTo(this.map);
    this.map.on('moveend', () => {
      this.drawVehicles(this.vehicles);
      this.drawDots();
      onMove();
    });
    this.map.on('zoomend', () => this.showMarkersAtStreetZoom());
    this.map.on('click', ({ containerPoint }) => {
      const sample = this.nearestSample(containerPoint);
      if (sample) onSample(sample[2]);
    });
  }

  clear() {
    this.heat?.remove();
    this.heat = null;
    this.samples = [];
    this.roads.clearLayers();
    this.drawVehicles([]);
    this.drawDots();
    this.clearPanels();
  }

  showDensity(points) {
    this.samples = points;
    this.heat = this.leaflet.heatLayer(points, {
      radius: 18, blur: 14, max: 60, maxZoom: 16, minOpacity: 0.02,
      gradient: { 0.15: '#17364d', 0.42: '#2e7d8f', 0.69: '#d0a34b', 1: '#b74922' },
    }).addTo(this.map);
  }

  nearestSample(target) {
    let nearest = null;
    let best = 12 ** 2;
    for (const sample of this.samples) {
      const { x, y } = this.map.latLngToContainerPoint([sample[0], sample[1]]);
      const distance = (x - target.x) ** 2 + (y - target.y) ** 2;
      if (distance < best) [nearest, best] = [sample, distance];
    }
    return nearest;
  }

  showNetwork(network) {
    const lanes = network.lanes.filter((lane) => lane && lane.driveable !== false).map((lane) =>
      lane.shape.map(([x, y]) => latLng(toLngLat(x, y, network.origin, network.scale))));
    this.leaflet.polyline(lanes, { color: '#536777', weight: 2, opacity: 0.35, interactive: false }).addTo(this.roads);
  }

  // Each car is a DOM element, so only the cars in view are created.
  drawVehicles(vehicles) {
    this.vehicles = vehicles;
    const drawn = this.zoom >= STREET_ZOOM ? vehicles.filter((vehicle) => this.inView(vehicle)) : [];
    const ids = new Set(drawn.map(({ id }) => id));
    for (const [id, marker] of this.cars) {
      if (ids.has(id)) continue;
      marker.remove();
      this.cars.delete(id);
    }
    for (const vehicle of drawn) this.placeCar(vehicle);
  }

  placeCar(vehicle) {
    let marker = this.cars.get(vehicle.id);
    if (!marker) {
      marker = this.leaflet.marker([vehicle.lat, vehicle.lng], {
        icon: this.leaflet.divIcon({
          className: 'di-car-marker', html: '<span class="di-car-sprite"></span>', iconSize: [24, 44], iconAnchor: [12, 22],
        }),
        // The records table lists every vehicle for keyboard and screen-reader users.
        keyboard: false,
      }).on('click', () => this.onVehicle(vehicle.id)).addTo(this.carLayer);
      marker.getElement().firstElementChild.style.backgroundImage = `url("${this.sprites[paintIndex(vehicle.id)]}")`;
      this.cars.set(vehicle.id, marker);
    }
    const metresPerPixel = 156543.03392 * Math.cos(vehicle.lat * Math.PI / 180) / 2 ** this.zoom;
    const scale = CAR_LENGTH_METRES / metresPerPixel / CAR_SPRITE_PIXELS;
    marker.setLatLng([vehicle.lat, vehicle.lng]);
    marker.getElement().firstElementChild.style.transform = `rotate(${vehicle.angle}deg) scale(${scale})`;
  }

  drawDots() {
    this.dots.clearLayers();
    if (this.zoom >= STREET_ZOOM) return;
    for (const vehicle of this.vehicles) {
      this.leaflet.circleMarker([vehicle.lat, vehicle.lng], {
        radius: 2.5, stroke: false, fillOpacity: 1, fillColor: paintColours[paintIndex(vehicle.id)], interactive: false,
      }).addTo(this.dots);
    }
  }

  get zoom() { return this.map.getZoom(); }
  inView({ lat, lng }) { return this.map.getBounds().contains([lat, lng]); }
  get animate() { return !this.motion.matches; }

  setPerspective() {}
  focusStreet(center) { this.map.setView(latLng(center), 18, { animate: this.animate }); }
  focusBounds(bounds) {
    this.map.fitBounds(bounds.map(latLng), { padding: [35, 35], maxZoom: 15, animate: this.animate });
  }

  // --- Teaching billboards
  setPanels(panels) {
    this.clearPanels();
    for (const { button, position } of panels) {
      this.leaflet.marker(latLng(position), {
        icon: this.leaflet.divIcon({ html: button, className: 'di-ad-leaflet', iconSize: [85, 30], iconAnchor: [42, 48] }),
        keyboard: false,
      }).addTo(this.panels);
    }
    this.showMarkersAtStreetZoom();
  }

  clearPanels() {
    this.panels.clearLayers();
    this.panelLines.clearLayers();
  }

  showMarkersAtStreetZoom() {
    this.panels.eachLayer((marker) => {
      marker.getElement().style.visibility = this.zoom >= STREET_ZOOM ? 'visible' : 'hidden';
    });
  }

  drawPanelLines({ segment, colour, gate }) {
    this.panelLines.clearLayers();
    const draw = (points, style) => this.leaflet.polyline(points.map(latLng), { interactive: false, ...style }).addTo(this.panelLines);
    draw(segment, { color: colour, weight: 5, dashArray: '6 6' });
    if (gate) draw(gate, { color: '#ffffff', weight: 4 });
  }

  focusPanel({ position }) { this.map.setView(latLng(position), 19, { animate: this.animate }); }
  setAdvertisingTime() {}

  resize() { this.map.invalidateSize({ pan: false }); }
  destroy() { this.map.remove(); }
}
