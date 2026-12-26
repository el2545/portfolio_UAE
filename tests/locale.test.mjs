import assert from 'node:assert/strict';
import { readdirSync, readFileSync } from 'node:fs';
import { test } from 'node:test';
import vm from 'node:vm';

const root = new URL('../', import.meta.url);
const read = (file) => readFileSync(new URL(file, root), 'utf8');
const LANGUAGES = ['en', 'fr', 'ar'];
const VENDOR = /^(leaflet|three|openjpeg)/;

function loadLocale(language) {
  const window = {};
  const document = { documentElement: { lang: language }, querySelectorAll: () => [] };
  vm.runInNewContext(read('locale.js'), { window, document, Intl, Date });
  return window.PORTFOLIO_I18N;
}

const locales = Object.fromEntries(LANGUAGES.map((language) => [language, loadLocale(language)]));
const scripts = readdirSync(root).filter((file) => file.endsWith('.js') && !VENDOR.test(file) && file !== 'locale.js').map(read).join('\n');

test('every text requested by a script exists in the three languages', () => {
  let checked = 0;
  for (const [, method, key] of scripts.matchAll(/i18n\.(t|ad|message|visitor|pdf)\('((?:[^'\\]|\\.)+)'/g)) {
    for (const language of LANGUAGES) assert.ok(locales[language][method](key), `${language} ${method} ${key}`);
    checked += 1;
  }
  assert.ok(checked > 40, `only ${checked} texts found`);
});

test('texts passed through a condition exist too', () => {
  const keys = {
    ad: ['loadingScene', 'loadFailure', 'densityTab', 'trafficTab', 'buffering', 'playing', 'ended', 'paused', 'overviewHint',
      'emptyView', 'stoppedView', 'sceneNoteShort', 'resumeHint', 'positive', 'negative', 'oohShort', 'doohShort'],
    message: ['vehicleLegend', 'heatLegend', 'dataError', 'mapUnavailable', 'mapUnavailableStatus', 'loadingSimulation', 'loadingHeat',
      'vectorBase', 'rasterBase', 'compatibleBase', 'maplibreHint', 'leafletHint'],
    t: ['Play', 'Pause', 'Close', 'Menu', 'Vehicles at this second', 'Weighted samples', 'Speed (m/s)', 'Source weight'],
    zoneLabel: ['maarif', 'hay_hassani', 'ben_msick', 'sidi_maarouf', 'bd_mohammed_v'],
  };
  for (const [method, list] of Object.entries(keys)) {
    for (const key of list) for (const language of LANGUAGES) assert.ok(locales[language][method](key), `${language} ${key}`);
  }
});

test('an unknown text is an error, not an empty label', () => {
  assert.throws(() => locales.fr.ad('unknown'), /Missing fr text/);
});

test('numbers, money, speeds and clock times follow each language', () => {
  const { en, fr, ar } = locales;
  assert.equal(en.money(138600), 'MAD 138,600');
  assert.equal(en.money(-161567), '−MAD 161,567');
  assert.equal(en.money(-0.4), 'MAD 0');
  assert.equal(fr.money(-161567), '−161\u202f567 MAD');
  assert.match(ar.money(138600), /^138,600 \p{Script=Arabic}+$/u);
  assert.equal(en.speed(33.96), '34.0\u00a0km/h');
  assert.equal(fr.speed(33.96), '34,0\u00a0km/h');
  assert.equal(en.clock(0), '00:00');
  assert.equal(en.clock(3599), '59:59');
  assert.equal(fr.pair('Total', '2'), 'Total\u00a0: 2');
  assert.equal(en.pair('Total', '2'), 'Total: 2');
});
