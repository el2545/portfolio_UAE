# El Ghali Sany — Portfolio

Static portfolio in English, French and Arabic: economics, policy, finance and data analysis.
Public address: https://el2545.github.io/portfolio_UAE/

## Pages and files

There is no build step. GitHub Pages serves the `main` branch from the repository root, so every public file sits at the root and can be uploaded through the GitHub web interface.

| File | Role |
|---|---|
| `index.html`, `fr.html`, `ar.html` | The three pages. Their structure must stay identical; `tests/pages.test.mjs` checks it. |
| `404.html` | Error page; sends an address with a missing `.html` to the right language. |
| `styles.css` | Design tokens, then one section per component. |
| `locale.js` | Every text and number format that scripts display, in three languages. |
| `app.js` | Menu, current section and calculator. Loads the map only when it comes near the screen. |
| `map-explorer.js` | Map state: zone, playback, records, errors and Retry. |
| `map-view-3d.js`, `map-view-2d.js` | Two interchangeable views: MapLibre with Three.js, or Leaflet when WebGL is unavailable. |
| `map-style.mjs` | Night colours for the OpenFreeMap basemap. |
| `road-motion.js`, `traffic-3d.js`, `vehicle-renderer.js`, `billboard-3d.js`, `campaign-art.js` | Movement along lanes, cars and teaching billboards. |
| `panel-workshop.js`, `panel-workshop-model.js` | Editable billboard and passage counters. |
| `advertising.js`, `advertising-model.js` | OOH/DOOH calculator: form and arithmetic. |
| `research.js` | Carbon-price scenarios of the AI-MCDM study. |
| `pdf-reader.js`, `visitor-tools.js` | PDF reader; copy and contact tools. |

## Work on it

```
python -m http.server 8000     # then open http://localhost:8000/
npm test                       # Node 22 or later, nothing to install
npm run check:data             # recomputes the quality checks shown on the page
```

Opening the HTML files by double-click does not work: scripts and data need HTTP.

`node tools/build-panel-crossings.mjs` rebuilds `panel-crossings.json`. `node tools/replay-diagnostics.mjs` rebuilds `replay-diagnostics.json`. `node tools/heat-scale.mjs` measures the density scale.

## What the map shows

The map replays archived SUMO output (FCD, one record per vehicle per second, one hour, five zones). It does not run SUMO, and it is not live or observed traffic.

- No field count was available to calibrate the networks. The results do not describe real Casablanca traffic.
- 1,260 vehicle reappearances suggest that SUMO moved blocked vehicles (teleportation). This number is inferred from gaps in the recordings; the SUMO log is not in the project, so it is a minimum. The page shows the count for each zone.
- Four of the five networks fill up during the hour, and vehicles stand still in 64% to 77% of their records.
- Cars follow the original lanes between two recorded seconds. Unresolved jumps are held until the next record instead of being drawn across roads.
- Car shapes and colours are illustrative. Billboards A and B are teaching placements, not surveyed or authorised sites.
- The density layer shows 12,000 exported points per zone. How their weights were computed is not documented.

### Passage counters

A crossing needs the same vehicle on the same lane just before and just after the gate, in two consecutive seconds. Lane changes, gaps and first appearances are left out, so the count is conservative and covers one lane.

Estimated impressions = crossings × people per vehicle × share exposed. Theoretical value = impressions / 1,000 × CPM. The default assumptions (1 person, 50%) are teaching values, not measurements.

### Calculator

Defaults come from the thesis: table 27 (p. 93) and pp. 94–95.

- Annual revenue = monthly impressions / 1,000 × CPM × fill rate × 12.
- Five-year balance = 5 × (annual revenue − annual OPEX) − CAPEX, without discounting, tax or financing.
- "Whole screen" shares one audience between the slots: MAD 138,600 a year. "Per slot" multiplies by the six slots, as the thesis does: MAD 831,600 a year. The second reading needs a measured audience for each slot.

## External services

Google Fonts (typefaces), OpenFreeMap (vector basemap) and OpenStreetMap (backup basemap). The visitor's browser contacts them directly. There are no analytics, cookies or accounts.

## Licences

Portfolio: see `LICENSE.md`. Bundled libraries: `THIRD_PARTY_LICENSES.txt`, `THREE-LICENSE.txt`, `LICENSE.txt` and `PDFJS-LICENSE*.txt`.

`DATA_REVIEW.md` and `REVIEW.md` describe earlier versions and are kept as history.
