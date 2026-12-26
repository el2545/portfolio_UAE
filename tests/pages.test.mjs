import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
import { test } from 'node:test';

const root = new URL('../', import.meta.url);
const PAGES = ['index.html', 'fr.html', 'ar.html'];
const html = Object.fromEntries([...PAGES, '404.html'].map((page) => [page, readFileSync(new URL(page, root), 'utf8')]));
const values = (page, attribute) => [...html[page].matchAll(new RegExp(`\\s${attribute}="([^"]*)"`, 'g'))].map((match) => match[1]);
const ids = Object.fromEntries(PAGES.map((page) => [page, values(page, 'id')]));

for (const page of PAGES) {
  test(`${page}: identifiers are unique and every reference has a target`, () => {
    assert.equal(new Set(ids[page]).size, ids[page].length, 'duplicate id');
    const references = ['for', 'aria-labelledby', 'aria-describedby', 'aria-controls']
      .flatMap((attribute) => values(page, attribute)).flatMap((value) => value.split(' '));
    for (const id of references) assert.ok(ids[page].includes(id), `no element #${id}`);
  });

  test(`${page}: local links, files and anchors exist`, () => {
    const targets = [...values(page, 'href'), ...values(page, 'src'),
      ...values(page, 'srcset').flatMap((list) => list.split(',').map((entry) => entry.trim().split(' ')[0]))];
    for (const target of targets) {
      if (/^(https?:|mailto:|tel:)/.test(target)) continue;
      const [file, anchor] = target.split('#');
      if (file && file !== './') assert.ok(existsSync(new URL(decodeURIComponent(file), root)), `missing file ${file}`);
      if (!file && anchor) assert.ok(ids[page].includes(anchor), `missing anchor #${anchor}`);
    }
  });

  test(`${page}: sharing image and translations are declared`, () => {
    const image = html[page].match(/property="og:image" content="[^"]*\/([^"/]+)"/)[1];
    assert.ok(existsSync(new URL(image, root)), image);
    for (const language of ['en', 'fr', 'ar', 'x-default']) assert.ok(html[page].includes(`hreflang="${language}"`), language);
    JSON.parse(html[page].match(/<script type="application\/ld\+json">(.*?)<\/script>/s)[1]);
  });
}

test('the three pages carry the same elements for the scripts', () => {
  for (const page of ['fr.html', 'ar.html']) assert.deepEqual([...ids[page]].sort(), [...ids['index.html']].sort(), page);
});

function cellNumber(cell, page) {
  const text = cell.replace(/<[^>]+>|&#?\w+;/g, '');
  return Number(text.replace(',', page === 'fr.html' ? '.' : '').replace(/[^\d.]/g, ''));
}

test('the quality table shows the figures of replay-diagnostics.json', () => {
  const { zones } = JSON.parse(readFileSync(new URL('replay-diagnostics.json', root), 'utf8'));
  for (const page of PAGES) {
    const table = html[page].match(/<table id="simQualityTable".*?<\/table>/s)[0];
    const rows = [...table.match(/<tbody>.*<\/tbody>/s)[0].matchAll(/<tr>.*?<\/tr>/gs)].map(([row]) =>
      [...row.matchAll(/<td[^>]*>(.*?)<\/td>/gs)].map(([, cell]) => cellNumber(cell, page)));
    const expected = Object.values(zones);
    assert.equal(rows.length, expected.length);
    rows.forEach((row, index) => {
      const zone = expected[index];
      assert.deepEqual(row, [zone.meanSpeedKmh, Math.round(zone.stoppedShare * 100), zone.finalVehicles, Math.round(zone.maxSpeedKmh), zone.reappearances], `${page} row ${index + 1}`);
    });
  }
});

test('the carbon table keeps the results printed in the paper', () => {
  // Table values read in the study, pp. 15–16: projects that change rank, and average absolute movement.
  const paper = [['0', '0', '0'], ['30', '0', '0'], ['85', '5', '0.24'], ['150', '12', '0.8']];
  for (const page of PAGES) {
    const rows = [...html[page].matchAll(/<tr[^>]*data-price="([^"]*)"[^>]*>/g)].map(([tag]) =>
      ['price', 'changed', 'movement'].map((name) => String(Number(tag.match(new RegExp(`data-${name}="([^"]*)"`))[1]))));
    assert.deepEqual(rows, paper, page);
  }
});

test('the three pages and the contact card give the same phone number', () => {
  const card = readFileSync(new URL('El-Ghali-Sany.vcf', root), 'utf8').match(/^TEL[^:]*:(\+\d+)/m)[1];
  for (const page of PAGES) {
    const [, link, shown] = html[page].match(/href="tel:(\+\d+)"><bdi dir="ltr">([^<]+)</);
    assert.deepEqual([link, shown.replaceAll(' ', '')], [card, card], page);
  }
});
