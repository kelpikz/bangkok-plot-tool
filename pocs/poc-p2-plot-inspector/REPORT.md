# Silom plot inspector

Click inside the dashed outline to inspect a block. The study bounds are **100.524° to 100.545° E and 13.715° to 13.732° N**. The bounds cover the Silom, Rama IV, Narathiwat Ratchanakharin, and Sathorn road sections in the study area.

The panel gives area, perimeter, side lengths, frontage, and depth. **Edit corners** shows drag handles. **Draw a plot** starts a new outline. Click three or more corners, then select **Finish plot**. Both tools recalculate the road and zoning results.

The zoning section shows both plans, each zone's share of the plot, sourced FAR and OSR, and the floor and open-space figures that follow from them. It flags discrepancies with the map layers. It measures straight-line distance between the plot and the nearest mapped rail platform where available. It also shows any BMA ordinance polygons the plot touches and links to the Gazette entries. Building rules use the width and proposal values in the panel. Conditions without enough numeric inputs show **unknown**. Use entries, conditions, bonuses, and building-control rules show the available source and clause.

## Where the measurements come from

The build subtracts the union of DOL roads, ditches, canals, and rail polygons from the study rectangle. It also cuts gaps in DOL coverage with buffered BMA and OpenStreetMap centrelines. The build reads the OpenStreetMap road layer from the local Bangkok Protomaps archive. It uses BMA road width where available and 4 m for a centreline without a width. The app uses local files at runtime. [Road-width and height-control source POC](../poc-z5-road-width/REPORT.md)

Frontage sums plot boundary samples within 3 m of a DOL road. The longest frontage sets the primary road. When there is no qualifying DOL frontage, the panel labels any frontage from buffered centrelines as estimated. Depth is the full projection of the outline perpendicular to the primary road. Width measurements use the median of up to three perpendicular DOL transects. They join map-sheet seams and bridge gaps up to 8.5 m near the matched centreline. The panel reports BMA and DOL widths separately. The width input overrides the primary road's default for rule checks.

The data uses WGS84 coordinates from Z2 and Z5. The inspector measures local distances and areas in metres. Station data extends up to 1.5 km past the study rectangle so clicks near the edge can still find stations outside it. [Zoning geometry](../poc-z2-bma-zoning-data/REPORT.md) · [Station footprints and datum notes](../poc-z4-real-zoning-map/REPORT.md)

## Ten reference clicks

All 20 point results agree with an independent point-in-polygon check against the full Z2 files. The zoning columns describe the click. The app also intersects the whole outline with both plans. A dash means a value is missing or a width class comparison is unavailable.

| Test | Lon, lat | 2556 | 2568 draft | Primary road | BMA m | DOL m | Conflict | Area m² | Frontage m |
|---|---|---|---|---|---:|---:|---|---:|---:|
| Silom Road | 100.5306, 13.7274 | พ.5-6 | พ.8-11 | Si Lom Road | 33.00 | 33.38 | No | 1482.08 | 37.32 |
| Sathorn North | 100.5266, 13.721 | พ.5-6 | พ.8-11 | Sathon Nuea Road | 17.50 | 47.06 | Yes | 158.36 | 37.69 |
| Rama IV | 100.53092, 13.72992 | พ.5-6 | พ.8-11 | Rama IV Road | 45.20 | 41.16 | No | 29178.56 | 355.09 |
| Narathiwat | 100.52916, 13.7218 | พ.5-6 | พ.8-11 | Naradhiwas Rajanagarindra Road | 63.55 | 28.00 | Yes | 1334.86 | 111.62 |
| Soi Sala Daeng 1 | 100.54058, 13.72661 | พ.5-6 | พ.8-11 | Soi Sala Daeng 1 | — | 12.72 | — | 627.50 | 124.18 |
| Sala Daeng corner | 100.53684, 13.7241 | พ.5-6 | พ.8-11 | Sala Daeng Road | 9.00 | 10.09 | Yes | 25626.86 | 211.77 |
| Residential ย.10 | 100.5366, 13.7169 | ย.10-9 | ย.15-9 | Soi Naradhiwas Rajanagarindra 17 Yaek 5-6/1 | — | 7.51 | — | 3625.85 | 160.68 |
| Convent Road | 100.53525, 13.72364 | พ.5-6 | พ.8-11 | Convent Road | 15.20 | 15.56 | No | 68943.41 | 334.45 |
| Soi Si Lom 3 | 100.53188, 13.7248 | พ.5-6 | พ.8-11 | Soi Si Lom 3 | 7.00 | 8.11 | No | 69937.41 | 275.29 |
| Lumphini Park edge | 100.54184, 13.72758 | ส.-49 | ส.-92 | Rama IV Road | 40.60 | 37.43 | No | 369037.87 | 885.23 |

Z5 reports 17.50 m BMA and 46.28 m DOL for Sathorn North. The inspector measures 45.33 m DOL at the Z5 reference point and 47.06 m at the test block's frontage. Both widths cross the 20 m and 30 m thresholds when compared with the BMA record.

## Block sizes

The build produced 352 blocks covering 3,459,149 m². It retained blocks of at least 1 m². The median block is 1,172 m². The 10th, 25th, 75th, and 90th percentiles are 49, 199, 4,959, and 22,975 m². The largest block is 550,765 m².

| Area range, m² | Blocks |
|---|---:|
| 1 to <10 | 13 |
| 10 to <100 | 43 |
| 100 to <1,000 | 110 |
| 1,000 to <10,000 | 127 |
| 10,000 to <100,000 | 54 |
| 100,000 or more | 5 |

## Static files

Sizes include the full rules file supplied by the rules author. The app asks for the stub only if the full file cannot load. The stub has legal ratios for the 2013 plan where Z4 supplies them. The Z4 draft table has colours and no ratios.

| File | Bytes | Gzip bytes |
|---|---:|---:|
| blocks.geojson | 733,835 | 195,731 |
| fallback-roads.geojson | 177,475 | 42,031 |
| height-control.geojson | 15,562 | 4,693 |
| public-ways.geojson | 158,266 | 41,499 |
| roads.geojson | 300,811 | 65,274 |
| rules-silom.json | 148,402 | 12,336 |
| rules-silom.stub.json | 7,237 | 910 |
| stations.geojson | 4,653 | 930 |
| zones-2556.geojson | 7,938 | 1,579 |
| zones-2568-draft.geojson | 48,023 | 9,777 |
| Total | 1,602,202 | 374,760 |

## Production browser checks

The main run loaded `rules-silom.json`. It checked Silom Road, Sathorn North, and Soi Sala Daeng 1 and found numbers in all three inspector sections. Changing the road width from 4 m to 20 m changed a 6 m building-control requirement from fail to pass. Dragging a corner changed the Soi Sala Daeng outline from 627.50 m² to 689.46 m². Drawing a four-corner plot changed the area to 395.58 m².

Search, the English map labels control, and `?perf=1` worked in the main run. One OpenFreeMap request missed the replay cache. A second run forced the OpenFreeMap style request to fail and loaded road features from the local Protomaps archive. The same run forced the full rules request to return 404 and checked that the stub loaded. The replay cache has no Protomaps sprite or font assets, so that run checked the road geometry and inspector.

Type checking and the production build passed. Vite reported a bundle-size warning.

- [Silom Road](screenshots/silom.png) and [both zoning plans](screenshots/zoning-rules.png)
- [Sathorn North width conflict](screenshots/sathorn-north.png)
- [Soi Sala Daeng 1](screenshots/narrow-soi.png), [dragged corner](screenshots/edited-corner.png), and [hand-drawn plot](screenshots/drawn-plot.png)

## Known limits

1. Block outlines estimate land between roads. They can include multiple lots, road medians, small map-sheet gaps, and park land. The rectangle can truncate blocks. Draw or edit the outline using survey information for the plot itself.
2. Road attribution and widths can be wrong near junctions, divided roads, and incomplete DOL coverage. Narathiwat records 63.55 m in BMA while the test transects measure 28.00 m. Some sois have no BMA width. Use a surveyed width for a rule decision.
3. Rule checks cover the numeric inputs the rules file encodes. Some provisions need manual interpretation, and the BMA ordinance layer can retain historical polygons. Station distances use straight-line geometry and may fall back to a station point without a mapped platform.

## Reproduce

Run these commands from `app/` with Node 26 and the app dependencies installed. Keep the source files in the POC directories. The Protomaps fallback test uses `public/tiles/bma.pmtiles`. See the app README for how to copy that archive into the build.

```powershell
node scripts/build-plot-data.mjs
node scripts/plot-test.mjs
npm run typecheck
npm run build
node scripts/plot-e2e.mjs
```

The Playwright script uses headless Microsoft Edge and routes the production files from disk. Set `BENCH_EDGE` to use a different Edge executable. It replays OpenFreeMap responses from the existing benchmark cache.
