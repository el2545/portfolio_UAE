// The two teaching billboards: preview, visitor's own text, crossing counts and audience estimate.
// Drawing on the map is left to the active map view.
import { segmentSnapshot } from './advertising-model.js';
import { campaignDraft, campaignSlot, drawCampaign, setCampaignDraft } from './campaign-art.js';
import { countPanelEvents, estimatePanelAudience } from './panel-workshop-model.js';
import { toLngLat } from './road-motion.js';

const i18n = window.PORTFOLIO_I18N;
const byId = (id) => document.getElementById(id);
const FORMATS = {
  ooh: { colour: '#aa702b', description: 'oohShort' },
  dooh: { colour: '#176d73', description: 'doohShort' },
};
const COUNTS = ['uniqueVehicles', 'crossings', 'eligibleCrossings'];
const ESTIMATES = ['estimatedImpressions', 'estimatedValue'];

export class PanelWorkshop {
  sites = [];
  selected = 'A';
  frame = null;
  crossings = null;

  // onSeek(second) moves the replay; view is the active map view.
  constructor(view, onSeek) {
    this.view = view;
    this.onSeek = onSeek;
    this.scene = byId('adScene');
    this.form = byId('panelForm');
    this.form.addEventListener('submit', (event) => event.preventDefault());
    this.form.addEventListener('input', () => this.readDraft());
    byId('panelResetText').addEventListener('click', () => {
      this.form.elements.text.value = '';
      this.readDraft();
    });
    byId('panelPreviewSlot').addEventListener('click', () => {
      if (this.frame) this.onSeek(Math.floor(this.frame.time / 60) * 60 + campaignDraft.slot * 10);
    });
    this.scene.addEventListener('click', (event) => {
      const button = event.target.closest('[data-ad-site]');
      if (button) this.select(button.dataset.adSite, { focus: true });
    });
    byId('adExplain').addEventListener('click', async (event) => {
      if (!document.fullscreenElement) return;
      // The link leads outside the map, so the page has to be visible again before it scrolls.
      event.preventDefault();
      const { hash } = event.currentTarget;
      await document.exitFullscreen();
      location.hash = hash;
    });
  }

  readDraft() {
    setCampaignDraft(this.form.elements.text.value, Number(this.form.elements.slot.value));
    this.view.setAdvertisingTime(this.frame?.time ?? 0);
    this.update();
  }

  clear() {
    this.sites = [];
    this.frame = null;
    this.scene.hidden = true;
  }

  // crossings is null when the counts could not be loaded; the billboards still work without them.
  show(sites, network, crossings) {
    this.crossings = crossings;
    this.sites = sites.map((site) => {
      const project = (point) => toLngLat(...point, network.origin, network.scale);
      const gate = crossings?.find((panel) => panel.id === site.id);
      const button = document.createElement('button');
      button.type = 'button';
      button.className = `di-ad-pin di-ad-pin--${site.kind}`;
      button.textContent = site.id;
      button.setAttribute('aria-label', `${i18n.ad('open')} ${site.id} · ${site.kind.toUpperCase()}`);
      button.addEventListener('click', (event) => {
        event.stopPropagation();
        this.select(site.id, { focus: true });
      });
      return {
        site, button, events: gate?.events,
        position: project(site.position),
        lines: { segment: site.segment.map(project), colour: FORMATS[site.kind].colour, gate: gate?.line.map(project) },
      };
    });
    this.scene.hidden = false;
    this.view.setPanels(this.sites);
    this.select(this.selected);
  }

  get current() { return this.sites.find(({ site }) => site.id === this.selected); }

  select(id, { focus = false } = {}) {
    if (!this.sites.length) return;
    this.selected = id;
    for (const button of this.scene.querySelectorAll('[data-ad-site]')) {
      button.setAttribute('aria-pressed', String(button.dataset.adSite === id));
    }
    byId('adSiteDescription').textContent = i18n.ad(FORMATS[this.current.site.kind].description);
    this.view.drawPanelLines(this.current.lines);
    if (focus) this.view.focusPanel(this.current);
    this.update();
  }

  showFrame(frame) {
    this.frame = frame;
    this.view.setAdvertisingTime(frame.time);
    this.update();
  }

  update() {
    if (!this.frame || !this.current) return;
    this.updatePreview();
    this.updateTraffic();
    this.updateCounts();
  }

  updatePreview() {
    const { kind } = this.current.site;
    const { time } = this.frame;
    const digital = kind === 'dooh';
    const ownText = campaignDraft.text && (!digital || campaignSlot(time) === campaignDraft.slot);
    drawCampaign(byId('adCreative'), kind, time);
    byId('adCreative').setAttribute('aria-label', `${i18n.ad('showcase')} · ${ownText ? campaignDraft.text : i18n.ad('campaign')}`);
    byId('adLoopLabel').textContent = digital
      ? i18n.ad('slotLabel', { slot: i18n.number(campaignSlot(time) + 1, 0) })
      : i18n.ad('fixedPoster');
    byId('adLoopNote').hidden = !digital;
  }

  updateTraffic() {
    const { site } = this.current;
    const { count, speed } = segmentSnapshot(site, this.frame.vehicles);
    const length = `${i18n.number(site.end - site.start, 0)} ${i18n.ad('lengthUnit')}`;
    const average = speed === null ? '' : ` · ${i18n.speed(speed)} (${i18n.ad('speed')})`;
    byId('adTraffic').textContent = [
      `${i18n.ad('segment')} · ${length} · ${i18n.ad('recorded')} ${i18n.clock(this.frame.time)}`,
      `${i18n.pair(i18n.ad('vehicles'), i18n.number(count, 0))}${average}`,
    ].join('\n');
  }

  updateCounts() {
    const { site, events } = this.current;
    const { elements } = this.form;
    const digital = site.kind === 'dooh';
    const write = (name, value) => { byId(`panel-${name}`).textContent = value; };
    elements.slot.disabled = !digital;
    byId('panelPreviewSlot').hidden = !digital;
    if (!events) {
      byId('panelPeriodLabel').textContent = i18n.ad('workshopUnavailable');
      for (const name of [...COUNTS, ...ESTIMATES]) write(name, '—');
      return;
    }

    const counts = countPanelEvents(events, this.frame.time, Number(elements.period.value), digital ? campaignDraft.slot : null);
    byId('panelPeriodLabel').textContent = i18n.ad('periodReadout', { start: i18n.clock(counts.start), end: i18n.clock(counts.end) });
    write('uniqueVehicles', i18n.number(counts.vehicles, 0));
    write('crossings', i18n.number(counts.passages, 0));
    write('eligibleCrossings', i18n.number(counts.eligible, 0));

    const assumptions = [elements.occupants, elements.visibility, elements.cpm];
    for (const field of assumptions) field.setAttribute('aria-invalid', String(!field.checkValidity()));
    const valid = assumptions.every((field) => field.checkValidity());
    byId('panelError').hidden = valid;
    byId('panelError').textContent = valid ? '' : i18n.ad('workshopError');
    if (!valid) {
      for (const name of ESTIMATES) write(name, '—');
      return;
    }
    const estimate = estimatePanelAudience(counts.eligible, ...assumptions.map((field) => field.valueAsNumber));
    write('estimatedImpressions', i18n.number(estimate.impressions, 1));
    write('estimatedValue', i18n.number(estimate.value, 2));
  }
}
