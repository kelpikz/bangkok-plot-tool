# Bangkok zoning overlay POC

Open [index.html](index.html) in a WebGL 2 browser with internet access. Use **Silom / Sathorn** or **Bang Na** to see the sample zones. Toggle **Show zoning** to hide the overlay, or change **Fill opacity** to see more of the basemap. The ground fills and outlines sit below the building layers. Zone codes use one label point per polygon feature and draw above the buildings for legibility.

Select **Draw plot**, click at least three corners, and select **Finish**. Drag a corner to update the results. RBush finds candidate zones and Turf measures their intersections. The table reports the 2556 FAR maximum and OSR minimum for each part of the plot. Draft polygons can be displayed, with their density limits marked unavailable. The rule file records the statutory colour names beside the display colours. The POC uses the requested purple and olive palette for อ.3 and ศ.1–ศ.2, which the Gazette describes as marian-plum orange and light brown, respectively. [Planning research](../../notes/research/01-bangkok-city-plan.md), [2556 Gazette](https://download.asa.or.th/03media/04law/cpa/mr56-bma.pdf)

All five zoning polygons and their assignments are invented. The five station points are approximate locations of real stations. The 500 m flag uses the shortest distance to a sample point, including zero when the point lies inside the plot. Clause 37 uses the platform boundary. The POC covers zone shares, base ratios, and the point-distance check. The ล.2 planting strip requires the separate open-space map and road annex. [Station point sources](data/stations.geojson), [Gazette clauses 36–40](https://download.asa.or.th/03media/04law/cpa/mr56-bma.pdf#page=73)

## Swap in real data

Replace [zones.geojson](data/zones.geojson) with a WGS 84 `FeatureCollection` of `Polygon` or `MultiPolygon` features. Use `[longitude, latitude]` coordinates and a `properties.zone` code. Supply `properties.plan` as `2556` or `2568-draft` where known. Omitted plans default to `2556`. Include `properties.source` so the data can be traced. Replace [stations.geojson](data/stations.geojson) with points that have `properties.name`. For `file://`, run `node tools/bundle-data.mjs` from this folder after editing the data. Hosted copies read the data files directly.

From the browser console, use `bangkok.zoning.importZones(geojson, 'EPSG:32647')` to replace the active collection and rebuild the index. Pass `EPSG:24047` for Indian 1975 UTM zone 47N. `bangkokZoning.reprojectGeoJSON(geojson, epsg)` returns the converted GeoJSON for saving. For EPSG:24047 the POC uses EPSG operation 1812 for onshore Thailand, with `+towgs84=293,836,318,0.5,1.6,-2.8,2.1`. [EPSG:24047](https://epsg.io/24047), [EPSG:1812](https://epsg.io/1812)

## VALIDATION

The Playwright test opens the page over `file://` in headless Edge. It reuses exact OpenFreeMap tile responses from the earlier POC when available. The live style and CDN libraries still load over HTTPS. The viewport is 1440 × 900. Library pins are MapLibre GL JS 6.21.0, Turf.js 7.5.1, RBush 3.0.1, Proj4js 2.20.9, MiniSearch 7.2.0, and Noto Sans Thai 5.3.1.

- Edge 158.0.4370.61 logged **0 console errors**, **0 uncaught page errors**, and **0 failed requests**. Both views show the ground overlay and extruded buildings. The 60° screenshot shows the plot after a corner drag. [0° screenshot](screenshots/pitch-00.png), [60° screenshot](screenshots/pitch-60.png)
- The five zones loaded in **1,746.7 ms**, from loader entry through MapLibre reporting the polygon and label sources ready. One plot lookup at **Finish** took **3.0 ms** for zone intersections and station distance, excluding panel rendering.
- The **6,754.91 m²** Silom plot contained **3,398.62 m² (50.31%)** in พ.5 and **3,356.29 m² (49.69%)** in ย.9. The area difference was **0.00%**, within the 0.5% tolerance. Chong Nonsi BTS was **115.33 m** from the plot. Dragging a corner changed the area to **7,305.14 m²**.
- At Silom, EPSG:24047 coordinates `[666040.789, 1517230.521]` transformed to `[100.530800, 13.722700]` with operation 1812. Omitting `towgs84` gave `[100.535754, 13.720573]`, a shift of **585.08 m**. The EPSG:32647 round trip was within **0.01 m**. [Measured values](data/validation.json)

Run [tools/validate.mjs](tools/validate.mjs) with Node to repeat the test. It uses Playwright Core 1.65.2 from the earlier POC or `tools/node_modules`. To install a local copy, run `npm install --prefix tools --no-save --no-package-lock playwright-core@1.65.2`. Set `POC_CHROMIUM` if the Chromium executable is outside the default Edge path.
