# Bangkok zoning data

## Source layers

The Bangkok Metropolitan Administration (BMA) snapshots were fetched on 8 December 2026. The 2013 plan is the operative citywide plan. The second snapshot is the fourth-revision draft from the 90-day display. The files use EPSG:4326 in longitude, latitude order. Zone and block codes use Arabic digits. The [source inventory](../../research_notes/Bangkok%20zoning%20data%20and%20overlay/official_zoning_sources.md) identifies the [2013 service](https://cpudgiapp.bangkok.go.th/arcgis/rest/services/GI_Platform/BMAGI_Planing/MapServer) and [BMA's draft display](https://plan4bangkok.com/process/).

| Plan | Layer | ArcGIS ID | Features | GeoJSON bytes | Gzip bytes |
| --- | --- | ---: | ---: | ---: | ---: |
| 2013 | Land use | 1 | 607 | 7,318,838 | 2,648,303 |
| 2013 | Open-space areas | 7 | 129 | 873,092 | 315,198 |
| 2013 | Open-space lines | 8 | 79 | 489,238 | 183,175 |
| 2013 | Planned-road lines | 4 | 136 | 312,056 | 106,583 |
| 2013 | Planned-road areas | 5 | 136 | 741,098 | 264,094 |
| Draft | Land use | 7 | 4,653 | 33,277,827 | 11,231,652 |
| Draft | Open-space parks | 13 | 365 | 781,785 | 197,402 |
| Draft | Open-space roadside | 14 | 101 | 580,991 | 202,432 |
| Draft | Open-space waterfront | 15 | 47 | 812,541 | 304,378 |
| Draft | Planned-road areas | 24 | 96 | 911,211 | 328,672 |

The 2013 open-space layers contain ล.1 through ล.6. The draft uses ลน., ลถ., and ลม. Both plans have planned right-of-way widths of 12, 16, 20, 30, 40, 50, and 60 m. The output uses `row_width_m` from `TPL_WIDTH` on 2013 lines, `TPP_WIDTH` on 2013 areas, and `RideofWay` on draft areas.

## Coverage and geometry

The administrative boundary is the union of 180 BMA subdistricts in all 50 districts. Its area is **1,576,545,610 m²**. Areas use UTM zone 47N. The counts below are separate polygon pieces and include small slivers. Overlap area counts shared ground once. [BMA administrative layer](https://cpudgiapp.bangkok.go.th/arcgis/rest/services/EXTERNAL/Basemap_2564_Public/MapServer/19)

| Measure | 2013 | Draft |
| --- | ---: | ---: |
| Total union area, m² | 1,565,818,703 | 1,571,945,506 |
| Union inside BMA, m² | 1,565,494,055 | 1,570,669,475 |
| BMA area covered | 99.30% | 99.63% |
| Gaps inside BMA, m² and pieces | 11,051,555 in 651 | 5,876,135 in 2,295 |
| Gap pieces larger than 1 m² | 516 | 245 |
| Area outside BMA, m² and pieces | 324,648 in 651 | 1,276,032 in 546 |
| Overlap, m² and pieces across the full layer | 0 in 0 | 4.39 in 1,816 |
| Feature pairs with positive overlap | 0 | 645 |

The draft union includes 3,844 road, rail, and water records. Each overlap piece is smaller than 1 m². The draft's own outline covers 1,571,945,513 m². The draft leaves 7.05 m² uncovered inside that outline and extends 0.50 m² outside it. The outline and administrative boundary differ by 7,152,160 m² across their combined areas. [BMA draft outline, layer 1](https://cpudgiapp.bangkok.go.th/arcgis/rest/services/Plan4BKK/%E0%B8%A3%E0%B9%88%E0%B8%B2%E0%B8%87%E0%B8%9C%E0%B8%B1%E0%B8%87%E0%B9%80%E0%B8%A1%E0%B8%B7%E0%B8%AD%E0%B8%87%E0%B8%A3%E0%B8%A7%E0%B8%A1%E0%B8%81%E0%B8%A3%E0%B8%B8%E0%B8%87%E0%B9%80%E0%B8%97%E0%B8%9E%E0%B8%A1%E0%B8%AB%E0%B8%B2%E0%B8%99%E0%B8%84%E0%B8%A3_%E0%B8%9B%E0%B8%B4%E0%B8%94%E0%B8%9B%E0%B8%A3%E0%B8%B0%E0%B8%81%E0%B8%B2%E0%B8%A890%E0%B8%A7%E0%B8%B1%E0%B8%99_20260818/MapServer/1)

All 607 source polygons for 2013 are valid. The draft has 38 invalid polygons. The build repaired nine and retained 29 as records with null geometry because the rings collapsed. Those 29 include 28 road records and one royal and military record. All exported non-null geometries are valid. One 2013 open-space area and one draft park needed repair.

## Zone codes and ratios

| Plan | Distinct values in the land-use layer |
| --- | --- |
| 2013, 28 | ก.1–ก.5, พ.1–พ.5, ย.1–ย.10, ศ.1–ศ.2, ส., อ.1–อ.3, ทหาร, ขาว |
| Draft, 37 | ก.1–ก.2, พ.1–พ.8, ย.1–ย.15, อ.1–อ.3, ส., ทห., ขก., อก., ถนน, ถนนเดิมขยาย, ถนนโครงการ, ทางรถไฟ, น้ำ |

Four of the 500 records with a statutory ratio differ from the legal table. The table shows the floor area ratio (FAR) as a decimal and the open space ratio (OSR) as a percentage. The output leaves `far_law` and `osr_law` null for the draft. [2013 legal table and Gazette references](../../notes/research/01-bangkok-city-plan.md)

| OBJECTID | Block | Layer FAR, OSR | Legal FAR, OSR |
| ---: | --- | --- | --- |
| 151 | ศ.2 | 4, 75% | 4, 7.5% |
| 214 | พ.3-16 | 8, 4% | 7, 4.5% |
| 234 | พ.3-16 | 8, 4% | 7, 4.5% |
| 384 | ย.9-4 | 6, 5% | 7, 4.5% |

## Road alignment

The check samples zone edges inside 50 m of each named OSM primary or trunk centerline. It samples at intervals up to 10 m and weights the distances by sampled edge length. The draft uses edges of zoning polygons and excludes the road, rail, and water classes from this test. The OSM snapshot is from 8 December 2026 at 01:55 UTC. Both carriageways can contribute to the measured length. [OpenStreetMap contributors, ODbL](https://www.openstreetmap.org/copyright)

| Road | OSM centerlines in BMA, km | 2013 median / p90, m | Draft median / p90, m |
| --- | ---: | ---: | ---: |
| Rama IV | 24.08 | 4.35 / 22.64 | 7.67 / 25.65 |
| Sukhumvit | 25.08 | 7.71 / 13.66 | 8.31 / 19.64 |
| Ratchadaphisek | 50.90 | 8.27 / 29.98 | 8.38 / 35.28 |
| Rama III | 42.29 | 7.63 / 27.66 | 10.30 / 25.60 |
| Charoen Krung | 1.24 | 4.13 / 15.08 | 7.32 / 35.46 |

The distances suggest local offsets. A fitted shift of 1.97 m west and 0.15 m south changes the 2013 median cross-road offset from 6.43 to 6.35 m. For the draft, a fit of 0.58 m west and 0.15 m north changes it from 8.06 to 7.96 m. This check includes road-edge offsets and crossings. The Charoen Krung result covers only its primary and trunk sections.

## Five test points

Each point matched one polygon in each plan. The table uses legal ratios for 2013 and layer ratios for the draft.

| Place | Longitude, latitude | 2013 zone, block, FAR, OSR | Draft zone, block, FAR, OSR |
| --- | --- | --- | --- |
| Silom | 100.52945, 13.72904 | พ.5, พ.5-6, 10, 3% | พ.8, พ.8-11, 10, 3.5% |
| Sathorn | 100.52570, 13.72259 | พ.5, พ.5-6, 10, 3% | พ.8, พ.8-11, 10, 3.5% |
| Asok | 100.55983, 13.73790 | พ.5, พ.5-3, 10, 3% | พ.8, พ.8-8, 10, 3.5% |
| Bang Na | 100.60870, 13.66935 | พ.3, พ.3-41, 7, 4.5% | พ.5, พ.5-48, 7, 5.5% |
| Min Buri | 100.72170, 13.81367 | พ.3, พ.3-5, 7, 4.5% | พ.5, พ.5-7, 7, 5.5% |

FAR stays the same at all five points. Draft OSR rises by 0.5 percentage points at Silom, Sathorn, and Asok, and by 1 point at Bang Na and Min Buri. Use the plan version with each code. For example, พ.5 appears in both plans with different limits.

## 2024 service comparison

All 1,183 geometries and shared attribute values matched by `OBJECTID` across eight corresponding layers. These include land use, two road layers, two open-space layers, and three wastewater and drainage layers. The 2024 service omits some shape, area, and length fields. Its standard query returns null geometry on six layers. The public identify endpoint returned matching native coordinates for all six. The 2013 service also has a separate building-control layer. [2013 service](https://cpudgiapp.bangkok.go.th/arcgis/rest/services/GI_Platform/BMAGI_Planing/MapServer) and [2024 service](https://cpudgiapp.bangkok.go.th/arcgis/rest/services/GI_Platform/BMAGI_Planing_2024/MapServer)

## Size and use

The table measures per-feature simplification at 2 m in UTM. The vertex totals count closing coordinates and both copies of shared edges.

| Plan | Full vertices | Vertices per km of edge | Median / p90 vertices per polygon feature | Simplified vertices | Simplified bytes | Simplified gzip bytes |
| --- | ---: | ---: | ---: | ---: | ---: | ---: |
| 2013 | 179,304 | 41.77 | 200 / 583 | 38,027 | 1,718,036 | 567,053 |
| Draft | 755,657 | 41.83 | 41 / 455 | 175,184 | 10,262,893 | 2,699,288 |

Bake versioned static files and keep full geometry for point queries. Generalize shared edges for citywide display. The 2 m test simplified features independently and reduced vertex counts by 79% and 77%. It can move shared edges apart. The delivered files retain full coordinate detail after validity repair. Tippecanoe was unavailable, so this build includes GeoJSON and gzip files. The builder writes PMTiles when Tippecanoe is available.

BMA states no licence in the service metadata. Credit the Bangkok Metropolitan Administration, Department of City Planning and Urban Development. Use the files for reference only. Check publication rights with BMA before redistribution. The 2013 comparison covers the base ratios in the legal table. Later amendments remain unverified in the layer. [BMA source and licence inventory](../../research_notes/Bangkok%20zoning%20data%20and%20overlay/official_zoning_sources.md#q5-licence-and-terms-for-reuse)

## Rebuild

Run these commands from this directory in PowerShell.

```powershell
$zoningEnv = Join-Path $env:TEMP 'bma-zoning-venv'
python -I -m venv $zoningEnv
$zoningPython = Join-Path $zoningEnv 'Scripts/python.exe'
& $zoningPython -I -m pip install -r scripts/requirements.txt
& $zoningPython -I scripts/fetch.py
& $zoningPython -I scripts/build.py
```

`fetch.py` reuses probe schemas and caches complete downloads in the system temporary directory under `bma-zoning-snapshots`. Pass `--refresh` to fetch a new snapshot. Pass the same `--cache-dir` to both scripts to keep a specific snapshot. The build writes detailed measurements to `metrics.json` in the cache.
