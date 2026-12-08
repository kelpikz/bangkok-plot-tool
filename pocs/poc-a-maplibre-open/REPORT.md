# Bangkok open-data map POC

Tested on 7 December 2026.

## What works from disk

Open [index.html](index.html) directly in a WebGL 2 browser with internet access. Choose **Silom / Sathorn** for the 60° view. Right-drag to rotate or tilt. Choose **TH** or **EN** to change the labels. Use **Draw plot** to place corners, select **Finish**, then drag a corner. **Clear** restores the masked buildings.

The page uses the live OpenFreeMap Liberty style, vector tiles, sprites and PBF glyphs. It loads exact library versions from jsDelivr. The local data files are classic scripts, which the browser can load directly from disk. There is no HTTP server, API key or paid service. [OpenFreeMap quick start](https://openfreemap.org/quick_start/)

| Component | Version |
| --- | --- |
| MapLibre GL JS | 6.21.0, verified against the npm `latest` tag |
| MiniSearch | 7.2.0 |
| Turf.js | 7.5.1 |
| Noto Sans Thai, Fontsource package | 5.3.1 |
| Overture Maps data | 2026-11-18.0, schema v2.0.0 |
| PMTiles, Vector Tile and Pbf npm packages used in the data tools | 4.5.0, 3.0.0 and 5.2.1 |
| Playwright Core and headless Edge | 1.65.2 and 158.0.4370.61 |

[MapLibre npm registry](https://registry.npmjs.org/maplibre-gl/latest), [MapLibre 6.21.0 release](https://github.com/maplibre/maplibre-gl-js/releases/tag/v6.21.0), [Overture release calendar](https://docs.overturemaps.org/release-calendar/)

## Thai labels

TH uses `name:th`, then `name`, then the English fields. EN uses the English fields first, then romanized and local names. English remains visible when a place has only an English name. Road labels keep Liberty's line placement.

The research notes link to the correct early changes. PR #8237 shipped `font-faces` and Thai word wrapping in 6.7.0. PR #8337 made `Intl.Segmenter` initialization lazy in 6.8.0. Version 6.15.0 fixed mixed fonts and dropped glyphs in Thai and other Brahmic scripts when the style also defines a glyph URL. The POC uses 6.21.0 with the Thai Unicode range mapped to Noto Sans Thai. The browser shapes the Thai clusters and Liberty still supplies the other glyphs. No plugin was needed for the labels tested. [6.7.0 release](https://github.com/maplibre/maplibre-gl-js/releases/tag/v6.7.0), [PR #8337](https://github.com/maplibre/maplibre-gl-js/pull/8337), [6.15.0 release](https://github.com/maplibre/maplibre-gl-js/releases/tag/v6.15.0), [MapLibre font guide](https://github.com/maplibre/maplibre-agent-skills/blob/main/skills/maplibre-fonts-glyphs/SKILL.md)

I switched from TH to EN and back in Edge. The Thai close-up shows both marks stacked on `ที่` in `ถนนพระรามที่ 4`. The label follows the road. `ถนนสีลม` and other local road labels also render along their lines. [Thai road-label screenshot](screenshots/04-thai-road-labels.png)

## Silom and Sathorn building heights

The test box runs from 100.525° E, 13.718° N to 100.540° E, 13.728° N. The counts refer to features. A building can have multiple parts. An explicit height is a positive value in the source data. These counts do not measure the accuracy of that value.

| Source | Features in the box | Explicit heights |
| --- | ---: | --- |
| OpenFreeMap building tile | 262, including 253 that Liberty extrudes | 154 confirmed by the documented OSM tile ID encoding, including 153 extruded features. Another 52 features, all extruded, match an OSM way ID and rounded height under a nonstandard tile ID suffix. |
| Overture building export | 3,146 | 13 with a positive `height`, or 0.41%. All 13 list OpenStreetMap as their source. |

I decoded OpenFreeMap tile `14/12767/7561` and filtered by footprint bounding-box overlap. I checked tile IDs and rounded heights against one raw OSM map response for the same box. The 154 standard ID matches with explicit OSM heights all agree with the tile height after rounding up. The additional 52 matches give an estimate of 206 explicitly tagged tile features, including 205 rendered in 3D. The tile itself has a positive `render_height` for all 262 features. Its schema can encode either a tag, a floor-count estimate or a default, so the field alone cannot identify explicit heights. The live OSM snapshot and the dated tile build can differ. [Count details](data/basemap-counts.json), [OpenMapTiles building schema](https://openmaptiles.org/docs/schema/#building), [Planetiler ID encoding](https://github.com/openmaptiles/planetiler-openmaptiles#design-goals), [Planetiler height rules](https://github.com/openmaptiles/planetiler-openmaptiles/blob/main/src/main/java/org/openmaptiles/layers/Building.java), [OSM map API](https://wiki.openstreetmap.org/wiki/API_v0.6#Retrieving_map_data_by_bounding_box:_GET_/api/0.6/map)

The Overture toggle draws teal extrusions for explicit heights and blue-gray extrusions for estimated heights. Of the other 3,133 features, 862 have floor counts. The POC estimates 3.2 m per floor and uses about 5 m as a minimum. The overlay stays above the basemap where both sources cover a footprint, so similar heights can make edges and roofs overlap. [Overture building schema](https://docs.overturemaps.org/schema/reference/buildings/building/), [Overture licensing and source credits](https://docs.overturemaps.org/attribution/)

## Search

MiniSearch supports a custom tokenizer, prefix matches and field scoring in the browser. `Intl.Segmenter('th', {granularity: 'word'})` splits Thai text without relying on spaces. The search ranks exact names and street aliases ahead of partial matches. It normalizes `Si Lom` and `Silom`, Thai digits and common street words.

The index uses the data probe's 50,000 Overture records, sampled by ID hash from 524,062 places in the Bangkok-area bounding box. It also uses 29,863 named street entries from the Protomaps BMA extract. Street results use a representative segment point. The combined index has 79,863 entries and 35,365 terms. The browser builds it from a 7,747,152-byte script. The script gzips to 2,186,358 bytes. The serialized MiniSearch index is 7,329,539 bytes raw and 1,978,360 bytes gzipped. [Overture places guide](https://docs.overturemaps.org/guides/places/), [Protomaps basemap layers](https://docs.protomaps.com/basemaps/layers)

The street data comes from OpenStreetMap through Protomaps and carries the ODbL. The Overture building theme also carries the ODbL. Overture places carry permissive licenses that vary by source. [OpenStreetMap copyright](https://www.openstreetmap.org/copyright), [Overture attribution and licenses](https://docs.overturemaps.org/attribution/)

The index built in 2.06 seconds on headless Edge. Timing starts before MiniSearch adds the documents and includes the pauses between batches. Each query ran 20 times. The table shows median and 95th-percentile local query times in milliseconds. It excludes the 120 ms autocomplete delay and UI rendering. [Raw timings](data/validation.json)

**Try Photon** appears after a local miss. It sends one request when clicked, limits it to five results and uses the Bangkok-area bounding box. One bounded test request returned HTTP 200, an empty result set and CORS access for a disk origin. The evaluation below uses local search. Near matches can keep Photon hidden even if the intended place is missing. [Photon public API](https://github.com/komoot/photon#photon)

### Search quality

Yes means the result identifies the intended feature at the expected location. Near means it identifies a tenant, pier or market section instead of the target. Silom means the main road. Chatuchak means Chatuchak Weekend Market. All result names are as returned by the index.

| Query | First | Second | Third | Median / p95 (ms) |
| --- | --- | --- | --- | ---: |
| Siam Paragon | Apex Siam Paragon (near) | YOLK Siam Paragon (near) | Amici Siam Paragon (near) | 0.70 / 1.50 |
| สยามพารากอน | ซเวนเซ่น สยามพารากอน (near) | KKC Clinic สยามพารากอน (near) | แมคโดนัลด์@สยามพารากอน (near) | 0.45 / 0.60 |
| Wat Arun | Sunset Yoga at Wat Arun (no) | None | None | 0.10 / 0.20 |
| วัดอรุณ | วัดอรุณราชวราราม (no, wrong coordinates) | วัดอรุณวนารามวรมหาวิหาร (no, wrong coordinates) | ท่าเรือข้ามฟากวัดอรุณ (near) | 0.45 / 0.60 |
| Silom | ถนนสีลม / Si Lom Road (yes) | Silom Tomb (no) | silom complex (no, wrong coordinates) | 0.70 / 1.30 |
| สีลม | ถนนสีลม / Si Lom Road (yes) | สีลม (no, wrong coordinates) | สีลม สวีท (no) | 0.75 / 1.80 |
| MahaNakhon | Mahanakhon Eatery (near) | Mahanakhon Blend and Brew (no) | Club Hopper - Auto Tennis Mahanakhon (no) | 1.50 / 1.80 |
| Chatuchak | Chatuchak Market Plant (no, wrong coordinates) | Chatuchak Market, Bangkok (no, wrong coordinates) | Chatuchak Market Section 7 Art Zone (near) | 0.20 / 0.30 |
| จตุจักร | จตุจักร (no, wrong coordinates) | จตุจักร ขายส่งกลางคืน (no) | ณิชา จตุจักร (no) | 0.20 / 0.30 |
| Sukhumvit Soi 11 | ซอยสุขุมวิท 11 / Soi Sukhumvit 11 (yes) | สุขุมวิท 11 / Sukhumvit 11 (no, different street) | ซอยสุขุมวิท 11/1 / Soi Sukhumvit 11/1 (no, different street) | 6.65 / 9.20 |

Three of ten queries found the intended feature first. None of the other seven found the exact target in the top three. The sample is useful for discovering nearby businesses. Its coverage and coordinates are too uneven for reliable landmark lookup.

## Plot editing and browser validation

The editor tests footprint intersections against the loaded OpenFreeMap vector tiles. It hides each intersecting feature by ID. It also hides any intersecting Overture features when the overlay is on. Turf applies a 6 m inward buffer and the map extrudes the result to 60 m at 70% opacity. Very small or invalid plots show a message. Large buildings can lose their whole footprint when the plot touches one part of it.

The browser opened `file://` with normal file access restrictions. The direct smoke test loaded the live map. Some later live tile requests stalled during camera flights. The repeatable test caches exact OpenFreeMap PBF responses in Playwright and reuses them by URL. It still loads the page, pinned CDN libraries and style in Edge. The cache runs in the test process and starts no server.

The final run used 37 unique tile URLs. It verified right-drag rotation and drew a four-corner plot over Trinity Complex. Before and during the drag, the plot masked 8 OpenFreeMap features. The proposal geometry changed before the mouse button was released. After the drag, zero masked features rendered. **Clear** restored the filter.

The 10-second rotation covered 360° at zoom 16.6 and pitch 60. The map emitted 84 render events over 10.27 seconds at 1440 × 900, or **8.18 fps**. This headless SwiftShader software GL number is a lower bound for a typical hardware-accelerated browser. It does not estimate performance on a particular device.

The initial run logged warnings when Liberty compared a missing `ref_length` with a number. The POC now treats that case as a failed shield filter. The final map run had no console errors. It logged 19 warnings from missing Liberty icons and software GL readback stalls. The separate disk PMTiles test produced two expected browser errors and one failed request. [Console and browser results](data/validation.json), [Initial smoke log](data/smoke.json)

### Screenshots

1. [Bangkok overview](screenshots/01-bangkok-overview.png)
2. [Silom at 60° with OpenFreeMap buildings](screenshots/02-silom-basemap.png)
3. [Silom with the Overture overlay](screenshots/03-silom-overture.png)
4. [Thai road labels around Rama IV Road](screenshots/04-thai-road-labels.png)
5. [Search flight to Sukhumvit Soi 11](screenshots/05-search-sukhumvit-soi-11.png)
6. [Plot after a vertex drag, with the existing buildings hidden](screenshots/06-plot-and-proposal.png)

### Repeat the checks

Run these commands from the POC folder. The first command installs the validation tools inside `data`. The map itself opens without that install. Set `POC_CHROMIUM` to a compatible Chromium executable if Edge is installed elsewhere.

```powershell
npm install --prefix ./data/tools --cache ./data/npm-cache --no-audit --no-fund --save-exact pmtiles@4.5.0 @mapbox/vector-tile@3.0.0 pbf@5.2.1 playwright-core@1.65.2 minisearch@7.2.0
node tools/prepare.mjs
node tools/inspect-basemap.mjs
node tools/validate.mjs --smoke
node tools/validate.mjs
```

`prepare.mjs` reads the two Overture exports and the Protomaps archive from the sibling `data-probe` folder. It writes the two local browser data files and the decoded tile counts. `inspect-basemap.mjs` reads the raw OSM response at `data/reference/osm`. If you need to recreate it, save the response from the OSM map endpoint for the test box at that path. The date of the raw response affects the height comparison. [OSM map endpoint for the test box](https://api.openstreetmap.org/api/0.6/map.json?bbox=100.525,13.718,100.540,13.728)

## Protomaps alternative

`pmtiles show` identified a 43,101,347-byte PMTiles v3 archive with gzip-compressed MVT tiles. It spans zooms 0 through 15 and has 3,376 addressed tiles. The bounds are 100.3279° E, 13.4939° N, 100.9385° E and 13.9551° N. The Node `pmtiles` package read the archive header and byte ranges from disk. It decoded tile `15/25534/15122` to 254,976 bytes with 3,193 building features and 194 road features. [CLI output](data/pmtiles-show.txt), [Decoded tile counts](data/protomaps-tile.json)

The usual browser PMTiles URL loader uses HTTP byte ranges. Edge rejected the disk file's range request with `Failed to fetch` and a file-origin CORS error. The Node check uses filesystem reads. An app could also read a file selected by the user through the browser File API.

| Host | HTTP range support for PMTiles |
| --- | --- |
| GitHub Pages | Yes for the tested static asset. It returned `206` and `Content-Range`. Check cross-origin headers and keep the archive within Pages limits. [Publishing guide](https://docs.maplibre-yaml.org/guides/publishing/#large-files-range-requests-and-cors), [GitHub Pages limits](https://docs.github.com/en/pages/getting-started-with-github-pages/github-pages-limits) |
| Cloudflare Pages | Its serving docs specify `200` for range requests. The 25 MiB per-asset limit is also below the 41.1 MiB archive. [Serving Pages](https://developers.cloudflare.com/pages/configuration/serving-pages/#behavior), [Pages limits](https://developers.cloudflare.com/pages/platform/limits/#file-size) |
| Cloudflare R2 | Yes. Protomaps documents this as a supported option. Set CORS for cross-origin access. [Protomaps R2 setup](https://docs.protomaps.com/pmtiles/cloud-storage#cloudflare-r2), [R2 range API](https://developers.cloudflare.com/r2/api/workers/workers-api-usage/#handle-range-requests) |
| Netlify | Yes for the tested ordinary static asset, which returned `206`. Its legacy Large Media path has a separate limitation. [Publishing guide](https://docs.maplibre-yaml.org/guides/publishing/#large-files-range-requests-and-cors), [Netlify range discussion](https://answers.netlify.com/t/add-support-for-range-header-for-large-media-files/5733) |
| Vercel | Yes for the tested static asset, which returned `206`. The cache policy treats requests with `Range` differently. Account and deploy limits still apply. [Vercel CDN cache](https://vercel.com/docs/caching/cdn-cache), [Vercel limits](https://vercel.com/docs/limits) |

The GitHub Pages probe used a Protomaps font. The Netlify and Vercel probes used a public favicon. Each requested bytes 0 through 15 with identity encoding. They check delivery behavior on small assets. No archive was deployed. [GitHub Pages test asset](https://protomaps.github.io/basemaps-assets/fonts/Noto%20Sans%20Regular/0-255.pbf), [Netlify test asset](https://astro-starter-blog.netlify.app/favicon.svg), [Vercel test asset](https://nextjs.org/favicon.ico)

## Verdict

The open-data approach is good enough to prototype plot editing and show a proposed building in its surroundings. The local search needs better landmark selection, aliases and coordinate checks before it can reliably take users to a site. OpenFreeMap gives a useful Silom skyline, while the Overture overlay fills in footprints with mostly estimated heights. The tool needs verified building heights and parcel boundaries before it can support site decisions. Test the live map on typical phones and laptops before choosing a production basemap and hosting setup.
