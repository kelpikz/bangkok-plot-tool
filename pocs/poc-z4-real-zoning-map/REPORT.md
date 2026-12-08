# Bangkok zoning on the 3D map

Open [index.html](index.html) in Edge with internet access. Choose a plan or click the map for a block's ratios and BMA source. Draw a plot and select **Finish** to compare the two plans. The rail catchment switch shows straight-line buffers.

## Data

| Plan | Source records | Mapped polygons | Exact lookup shards | Display vertices | Display GeoJSON, gzip bytes |
| --- | ---: | ---: | ---: | ---: | ---: |
| 2556 in force | 607 | 607 | 202 | 38,713 | 244,389 |
| 2568 draft | 4,653 | 4,624 | 251 | 189,952 | 1,234,430 |

Mapshaper 0.8.21 simplified shared edges with a 2 m tolerance. Shapely repaired 43 draft display polygons after rounding. All 5,231 lookup geometries match Z2 exactly. Both display layers have 0 invalid polygons. The lookup fetches only shards with candidate blocks. [Z2 source data and checks](../poc-z2-bma-zoning-data/REPORT.md)

The colour table uses BMA's plan-specific renderers and the 607 2013 `LUP_COLOUR` labels. The 2013 warehouse fill follows the recorded marian-plum colour. The 2556 road labels use the line layer's `TPL_WIDTH`. Draft labels use `RideofWay` from the right-of-way areas. [Colour table](data/zone-rules.json)

## Headless Edge measurements

| Plan | Cold navigation to idle, ms | Plan load to idle, ms | Planning files, bytes | All local files, bytes | HTTPS, bytes | Replayed tiles, bytes | Total delivered, bytes | Silom orbit, fps |
| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| 2556 in force | 3,053.6 | 1,009.0 | 1,615,011 | 1,670,438 | 970,153 | 10,607,372 | 13,247,963 | 10.14 |
| 2568 draft | 3,777.7 | 1,467.4 | 3,155,468 | 3,210,895 | 970,140 | 10,607,372 | 14,788,407 | 10.29 |

Edge 158.0.4370.61 used a fresh context for each 1,440 × 900 run. Each cold run replayed 17 tiles from disk and opened 0 exact lookup shards. The orbit was one 360° rotation over Silom at 60° pitch. Headless SwiftShader gives a lower bound for GPU rendering. Both plans drew zones below `building-3d` and showed 479 rendered building features. The citywide switch took 755.2 ms. Both sessions recorded 0 console errors, 0 page errors, 0 map errors and 0 failed requests. [Measured values](data/validation.json)

### Plot lookup

The first 3,348.20 m² plot lookup took 332.6 ms. It read 6 shards, 2 indexes and the draft roadside layer, totalling 583,543 gzip bytes. The median of 5 warm lookups was 116.5 ms.

| Plan | Larger part | Smaller part | Uncovered |
| --- | --- | --- | ---: |
| 2556 in force | พ.5-7 · 2,760.49 m² (82.45%) | ย.10-11 · 587.71 m² (17.55%) | 0.00 m² |
| 2568 draft | พ.8-12 · 2,760.48 m² (82.45%) | ย.15-11 · 587.72 m² (17.55%) | 0.00 m² |

The nearest point was Surasak BTS at 225.57 m. A second plot intersected Chong Nonsi's OSM platform at 0 m. A third plot intersected ล.2-25. The map popup displayed the 2556 layer mismatch for ย.9-4 and linked to BMA. [Plot and point checks](data/validation.json)

### Five Z2 reference points

All 10 results matched Z2. Each result lists zone, subzone, FAR and OSR. [Z2 reference table](../poc-z2-bma-zoning-data/REPORT.md#five-test-points)

| Place | Longitude, latitude | 2556 in force | 2568 draft |
| --- | --- | --- | --- |
| Silom | 100.52945, 13.72904 | พ.5 · พ.5-6 · 10 · 3% | พ.8 · พ.8-11 · 10 · 3.5% |
| Sathorn | 100.52570, 13.72259 | พ.5 · พ.5-6 · 10 · 3% | พ.8 · พ.8-11 · 10 · 3.5% |
| Asok | 100.55983, 13.73790 | พ.5 · พ.5-3 · 10 · 3% | พ.8 · พ.8-8 · 10 · 3.5% |
| Bang Na | 100.60870, 13.66935 | พ.3 · พ.3-41 · 7 · 4.5% | พ.5 · พ.5-48 · 7 · 5.5% |
| Min Buri | 100.72170, 13.81367 | พ.3 · พ.3-5 · 7 · 4.5% | พ.5 · พ.5-7 · 7 · 5.5% |

### Silom datum

At Indian 1975 UTM 47N coordinates 666040.789 E, 1517230.521 N, EPSG:1304 gives 100.53246909° E, 13.72224033° N. The change from EPSG:1812 is 187.40 m, with a UTM component of 180.84 m east and 49.71 m south. The Thai community parameters differ from EPSG:1304 by 1.08 m at this point. Z2 supplied both plans in EPSG:4326. [Datum measurements](data/validation.json)

### Screenshots

- [Silom at 60° pitch](screenshots/silom-pitch-60.png)
- [Whole BMA, 2556 in force](screenshots/whole-bma.png)
- [Whole BMA after the draft switch](screenshots/plan-switch-draft.png)
- [Plot crossing two zones in each plan](screenshots/straddling-plot.png)

## Stations

| Line | Stations | Stations with mapped platforms |
| --- | ---: | ---: |
| BTS Sukhumvit | 37 | 36 |
| BTS Silom | 14 | 10 |
| BTS Gold | 3 | 3 |
| MRT Blue | 38 | 16 |
| MRT Purple | 3 | 1 |
| MRT Yellow | 18 | 0 |
| MRT Pink | 20 | 1 |
| Airport Rail Link | 7 | 5 |
| SRT Dark Red | 8 | 0 |
| SRT Light Red | 4 | 1 |

The snapshot has 149 station points and 143 platform points. Interchanges count once per line. The Overpass snapshot is from 2026-12-08 02:01:38 UTC. The distance uses the nearest part of the mapped platform geometry. A line without a mapped platform at that station uses its station or route stop point. [Station data and provenance](data/stations.geojson), [OpenStreetMap attribution](https://www.openstreetmap.org/copyright)

## Remaining limitations

- Z2 retained 29 draft records with null geometry. The 2013 and draft layers cover 99.30% and 99.63% of the BMA administrative area, respectively. The display simplifier flagged 82 draft edge intersections it could not repair. [Z2 coverage](../poc-z2-bma-zoning-data/REPORT.md#coverage-and-geometry)
- OSM platform coverage varies by line. Some platform associations use proximity. Station and route stop fallbacks give indicative 500 m distances.
- The 2556 roadside check uses intersection with the mapped ล.2 line. A plot beside the line can still require a check against the Gazette's road annex. Later amendments to the base ratios remain unverified. [2013 Gazette](https://download.asa.or.th/03media/04law/cpa/mr56-bma.pdf)

## Reproduce

Run `node tools/validate.mjs` from this folder. The test uses Playwright Core 1.65.2 and Edge. It reads `file://` and replays available OpenFreeMap tiles from the earlier POC. The page uses MapLibre GL JS 6.21.0, Turf 7.5.1, RBush 3.0.1, Proj4js 2.20.9, MiniSearch 7.2.0 and Noto Sans Thai 5.3.1.

Pass the Mapshaper 0.8.21 executable script to `python tools/build-data.py --mapshaper <path-to-mapshaper>/bin/mapshaper`. The Python pins are in [requirements.txt](tools/requirements.txt). Pass the saved JSON replies for [stations.overpassql](tools/stations.overpassql) and [stop-positions.overpassql](tools/stop-positions.overpassql) to `python tools/build-stations.py <stations.json> <stop-positions.json>`.
