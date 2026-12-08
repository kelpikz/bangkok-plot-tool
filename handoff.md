# Handoff: Bangkok map, step 1 (flat 2D map with search)

Date: 2026-12-08. Owner: Ajitha. Ask Ajitha when something in this file is not clear.

## Goal

Build a flat 2D web map of Bangkok with place search in Thai and English. This map is the base for a plot massing tool. Later steps add 3D, building heights and the plot tool. Do not build those parts now.

The full assignment is in `notes/brief.md`. The deadline for the whole assignment is 2026-12-09 03:15 UTC. Keep this step small and finish it fast.

## Background

The research and the tests are complete. Read these files before you start:

- `reports/Bangkok 3D map data and tools.md`: the research report and the recommended stack.
- `pocs/poc-a-maplibre-open/REPORT.md`: the MapLibre test with OpenFreeMap and Thai labels.
- `pocs/poc-a2-search/REPORT.md`: the search index that this step ships.
- `pocs/data-probe/RESULTS.md`: the data downloads, including the Protomaps file.

## Decisions (agreed with Ajitha)

| Topic | Decision |
| --- | --- |
| Map engine | MapLibre GL JS 6.21.0 |
| App | React, Vite and TypeScript |
| Basemap | OpenFreeMap "liberty" style. The fallback is the Protomaps BMA file. |
| Map view | Flat 2D only. No tilt, no 3D buildings. |
| Search | The POC A2 index: the core index and the lazy places index |
| Keys and servers | No API key, no backend. All files are static. |

## Out of scope

Do not build these parts. They need more discussion with Ajitha first.

- 3D view, tilt and 3D buildings
- Building heights
- Plot drawing and road selection
- Building rules, the allowed space and concept designs
- Hosting and deployment

## Where to work

- Make the app in `app/` at the project root. Ask Ajitha if another location is better.
- The project folder is not a git repository. Ask Ajitha where the repository goes before you run `git init` or make a GitHub repository.
- Do not change files under `pocs/`, `research_notes/` or `reports/`. Copy the files that you need into `app/`.

## Tasks

### 1. App shell

- Make a Vite, React and TypeScript app. Use the current stable versions and pin exact versions in `package.json`.
- Use one full-screen map and one search panel.
- Keep the map code in its own module. Later steps add layers to it, so do not put map logic inside React components. Make a small hook or class to hold the map instance.
- Add `maplibre-gl@6.21.0` from npm.

### 2. Basemap (OpenFreeMap)

Use the style URL `https://tiles.openfreemap.org/styles/liberty`. Fetch the style JSON, change it as below, and give the changed object to MapLibre. `pocs/poc-a-maplibre-open/map.js` (lines 22 to 42) has working code for steps a to c.

a. **Thai font.** The style's glyph fonts do not render Thai well. Add a `font-faces` entry for each font in the label layers. Map the Thai range `U+0E00-0E7F` to Noto Sans Thai 5.3.1 (`@fontsource/noto-sans-thai`, file `noto-sans-thai-thai-400-normal.woff2`). Copy the font file into the app. Do not load it from a CDN.

b. **Label language.** Show Thai labels by default with the expression `['coalesce', ['get','name:th'], ['get','name'], ['get','name:en'], ['get','name_en']]`. Add a TH / EN switch. The English expression is in the same POC file.

c. **Style error fix.** Some layer filters compare `ref_length` without a default, and this causes errors. Change `['get','ref_length']` in those filters to `['number', ['get','ref_length'], 99]`, as POC A does.

d. **Flat 2D.** Remove the `building-3d` layer. Keep the flat `building` fill layer. Set `maxPitch: 0`. Turn off rotation (`dragRotate: false`, `touchPitch: false`, and `map.touchZoomRotate.disableRotation()`). Hide the compass in the navigation control.

e. **View.** Start over central Bangkok: center `[100.516, 13.746]`, zoom about 11.5. Set `maxBounds` to the Bangkok Metropolitan Region box: 99.85 to 101.00 E, 13.40 to 14.35 N.

### 3. Basemap fallback (Protomaps)

- The file is `pocs/data-probe/data/tiles/bma/bma.pmtiles` (43.1 MB, Protomaps Basemap 4.15.2, zoom 0 to 15). It covers only the BMA area.
- Use the `pmtiles` npm package for the `pmtiles://` protocol. Use `@protomaps/basemaps` to make the style layers, with the Thai language option. Pick the package versions that match basemap version 4.
- Apply the same Thai font, TH / EN switch and 2D settings as for OpenFreeMap.
- Switch to the fallback when the OpenFreeMap style request fails. Also add a URL setting `?basemap=protomaps` to force it for tests.
- The file needs HTTP range requests (status 206). Hosting is out of scope, but write down the requirement in the app README.

### 4. Search

The source files are in `pocs/poc-a2-search/`:

| File | Content |
| --- | --- |
| `search.js` | Normalising, Thai word splitting and ranking |
| `load.js` | Loads an index file and unpacks it |
| `data/index/core.js` | Core index: 30,368 entries (streets, districts, stations, main places). 3.1 MB. |
| `data/index/pois.js` | Lazy index: 545,851 places. 42.9 MB. |
| `data/licences/` | Licence files that must ship with the data |
| `tools/build.mjs` | Builds both index files. The commands are in the report. |

Do these steps:

a. **Port the search logic to TypeScript.** Do not change the ranking. The test in step 6 compares the results with POC A2.

b. **Change the file format.** Each index file is a JavaScript wrapper with base64 text of gzip data. Write a small script in `app/scripts/` that reads `core.js` and `pois.js`, takes out the base64 text, and writes the raw gzip bytes to `app/public/search/core.bin` and `pois.bin`. Then the app loads them with `fetch`. This removes the base64 overhead (about 33%). Use the `.bin` extension. Some hosts add a `Content-Encoding` header to `.gz` files, and then the unpack step fails.

c. **Run search in a Web Worker.** The lazy index is 92 MB of JSON after unpacking. If the main thread parses it, the map stops for about 1 s. Put the index loading, unpacking and queries in one worker. The page sends a query and gets the results back.

d. **Loading order.** Load the core index when the page opens. Start the lazy index download when the search box gets focus for the first time. Show core results at once. Merge the lazy results when they are ready (POC A2 `merge` function). Show a short status line while the lazy index loads.

e. **Search UI.** Use the combobox pattern: arrow keys, Enter and Escape. Each result shows the name, the other-language name and the kind (for example "MRT station"). A query runs about 100 ms after the last key press.

f. **Result on the map.** For a point, place one marker and fly to zoom 17. For a street or a district with a `bbox`, fit the map to the box. Keep only one marker.

g. **Browser support.** The code uses `Uint8Array.fromBase64` and `Promise.withResolvers`. Recent Chrome, Edge, Firefox and Safari support them. Write the minimum browser versions in the README.

### 5. Credits and licences

- Basemap credits: OpenFreeMap, © OpenMapTiles, © OpenStreetMap contributors. The style supplies these. Keep the attribution control visible.
- Search data credits: © OpenStreetMap contributors, Protomaps, Overture Maps Foundation and geoBoundaries. See `pocs/poc-a2-search/index.html` for the text.
- Copy `pocs/poc-a2-search/data/licences/` into `app/public/licences/` and link it from the credits.
- The search data is ODbL. If someone shares the index files, they must keep the ODbL attribution and licence.

## Acceptance checks

Do all checks on a production build (`vite build`). Report the result of each check to Ajitha.

1. `tsc` and `vite build` finish with no errors.
2. The map opens over Bangkok with Thai labels. Thai tone marks and vowels stack correctly. Check the Silom and Rama IV area. The TH / EN switch changes all labels.
3. The map stays flat. Tilt and rotation do nothing. No 3D buildings show.
4. Search runs the 20 test queries from the POC A2 report ("Search comparison" table). The first result for each query matches the POC A2 result. POC A2 got 18 of 20 correct. Queries are in Thai and English.
5. Measure these numbers and report them: the core index ready time, the lazy index load time, and the longest main-thread task while the lazy index loads. The map must stay responsive while it loads.
6. Force the fallback with `?basemap=protomaps` and block `tiles.openfreemap.org`. The map shows Protomaps tiles with Thai labels.
7. The browser console shows no errors.
8. The credits are visible, and the licence links open.

**Testing without a server.** Do not start a dev server or `vite preview` yourself. Ask Ajitha to start one if you need it. For headless tests, use Playwright with `page.route()` to answer requests from the `dist/` folder on disk. The `.pmtiles` file needs 206 responses with the correct byte range. POC A used `playwright-core` with Edge at `C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe`. See `pocs/poc-a-maplibre-open/tools/validate.mjs`.

## Working rules

- Prefer the simplest solution that works.
- Do not start dev servers without asking Ajitha.
- Commit messages are short and start with `feat`, `fix`, `chore` or `doc`. Do not add a co-author line.
- Do not add API keys, tokens or secrets to any file.
- Write human-facing docs (README, reports) in ASD-STE100 Simplified Technical English.

## When you finish

Give Ajitha:

- The results of the 8 acceptance checks.
- The commands to build and test the app.
- The sizes of the files in `dist/`.
- Each decision that you made that this file does not cover, and the reason for it.

## Next steps (not part of this handoff)

Ajitha will discuss these before the next step starts:

1. The 3D view and the building data
2. Building heights
3. Plot drawing and the road that the plot faces
4. The rules engine, the allowed space and the concept designs
5. Hosting. The lazy index (about 32 MB as `.bin`) and the Protomaps file (43.1 MB) both need a static host.
