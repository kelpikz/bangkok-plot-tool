# Validation of BMA Road-Width and Height-Control Layers

Test date: 2026-12-08. Workspace: `E:/Projects/generalistMachines/pocs/poc-z5-road-width/`.
Data fetched from `https://cpudgiapp.bangkok.go.th/arcgis/rest/services` (`f=geojson&outSR=4326`) and `https://api.openstreetmap.org/api/0.6/map.json`.

## Verdict

**Can the app default the road width from BMA data?**
Yes, but only as an **editable starting value** paired with a source label, a DOL public-way cross-check, and warnings. The app must never lock `ROAD_WIDTH` as a legal fact.

On 40 road segments covered by both datasets, BMA `ROAD_WIDTH` agrees well overall with DOL public-way polygons (median absolute difference **0.80 m**, **72.5%** within 2 m). However, **30.0%** of tested roads (12 of 40) change rule class across the building-control thresholds (`6, 10, 12, 16, 20, 30 m`), and **32.5%** (13 of 40) change if the 20 m threshold uses strict `> 20 m` (MR 55 cl. 41). Across all of Bangkok, `ROAD_BMA` also omits widths on **32.1%** of district roads (layer 1), records **75** invalid values (`<= 0` or `> 100 m`), and stores conflicting duplicate polylines along **33** district-boundary roads in layer 0.

**What the user must confirm in the app:**
1. The actual legal road right-of-way width between land boundaries (`Bangkok cl. 5(4)`), especially when `ROAD_WIDTH` is missing/invalid, when BMA and DOL disagree by more than 2 m, or when no DOL polygon covers the street.
2. Which plot edge is the primary road frontage, and whether a corner or through-lot triggers MR 55 cls. 45 to 46.
3. Whether a district-boundary road has conflicting BMA widths (for example Ratchadaphisek `40 m` vs `100 m`, or Phahonyothin `32 m` vs `3.6 m`).
4. Any adopted road-widening line (`MR 33 cl. 3`, Bangkok Comprehensive Plan project roads) and continuous access road width (`>= 10 m` or `>= 18 m` under MR 33 cl. 2; `>= 6 m` for `>= 15` parking spaces under Bangkok cl. 88).
5. The applicable local ordinance height and setback limits from the Royal Gazette PDF (`BD_URL1`) whenever a plot intersects a flagged `BMAGI_Planing` layer 2 polygon.

---

## Task A: Road Reserve Width (ROW)

### 1. Layer inventory and citywide data quality

Scripts: `scripts/fetch_bma_layers.py`, `scripts/explore_layers.py`, `scripts/inspect_40_candidates.py`.

| Layer | Total features | Valid `ROAD_WIDTH` (`0 < w <= 100 m`) | Null | `<= 0` or `> 100 m` | Centerline midpoint in DOL `PBW_TYPE=1` | At least 1 of 3 points in `PBW_TYPE=1` |
|---|---:|---:|---:|---:|---:|---:|
| `ROAD/ROAD_BMA` layer 0 (Public Works) | 834 | 792 (95.0%) | 41 | 1 (`1625 m`) | 635 / 792 (80.2%) | 690 / 792 (87.1%) |
| `ROAD/ROAD_BMA` layer 1 (District Offices) | 10,195 | 6,923 (67.9%) | 3,198 | 74 (70 `<= 0`, 4 `> 100`) | 3,209 / 6,923 (46.4%) | 3,698 / 6,923 (53.4%) |
| `BMA_Property2566` layer 7 (DOL map sheets) | 17,267 | n/a | n/a | n/a | n/a | n/a |

Key findings from the full download:
- **`BMA_Property2566` layer 7 breakdown**: `PBW_TYPE=1` (public ways, mostly `PARCELTYPE=13`) has **12,399** polygons. The remaining 4,868 polygons are ditches/canals (`PBW_TYPE=2`, 4,127), land parcels/public land (`PBW_TYPE=4`, 411; `PBW_TYPE=6`, 247), railways (`PBW_TYPE=3`, 82), and `PBW_TYPE=7` (1). The app must filter layer 7 to `PBW_TYPE == '1'` before measuring road width.
- **DOL coverage gaps on small sois**: Buffer proximity (`15 m`) makes layer 1 appear 89.7% covered only because side sois touch the main road's polygon at their entrance. Checking the midpoint along the soi itself drops coverage to **46.4%**.
- **District-boundary duplicates in layer 0**: 98 road segments sit on district borders with separate rows per district. Nine pairs have one `null` row and one valid row (for example Rama IV in Pathum Wan is `40.8 m` while the identical geometry in Bang Rak and Sathon is `null`). Thirty-three pairs disagree by more than 2 m (for example Ratchadaphisek Din Daeng `40 m` vs Yan Nawa `100 m`; Phahonyothin Bang Khen `32 m` vs Sai Mai `3.6 m`; Khubon Khlong Sam Wa `30 m` vs Khan Na Yao `21 m`; Chatu Chot Khlong Sam Wa `20 m` vs Sai Mai `14 m`).

### 2. Comparison of 40 road segments (BMA `ROAD_WIDTH` vs DOL polygons vs OSM)

Scripts: `scripts/run_40_comparison.py`, `scripts/fetch_osm_40.py`, `scripts/compare_osm_40.py`.
Data: `data/road_40_benchmark.json`, `data/road_40_with_osm.json`.

We sampled 40 segments (21 central, 19 outer; 25 from layer 0, 15 from layer 1) covered by `PBW_TYPE=1` polygons. For each segment, we projected the main polyline to EPSG:32647, cast 300 m perpendicular transects (`+-150 m`) at 25%, 50%, and 75% of length, merged adjacent map-sheet intervals and narrow median cutouts (`<= 8.5 m`) around the road centerline, and took the median width across valid transects.

#### Summary metrics (`n = 40`)

| Metric | Result | Notes |
|---|---:|---|
| Median absolute difference (`|DOL - ROAD_WIDTH|`) | **0.80 m** | Mean 3.55 m; 90th percentile 14.15 m; max 28.78 m |
| Share within 2 m (`|diff| <= 2.0 m`) | **29 / 40 (72.5%)** | 11 segments disagree by > 2 m |
| Share changing rule class (`6, 10, 12, 16, 20, 30 m`, `>=` bounds) | **12 / 40 (30.0%)** | 9 with diff > 2 m; 3 near boundaries (`<= 1.4 m` diff) |
| Share changing rule class (MR 55 `> 20 m` strict bound) | **13 / 40 (32.5%)** | Watcharaphon (`20.0` vs `20.51 m`) also crosses |
| OSM `highway` match within 45 m | **38 / 40 (95.0%)** | Excluding `service` / `footway`; 39/40 including `service` |
| OSM `width` tag present | **1 / 40 (2.5%)** | Pramuan Rd (`width=4` m carriageway vs `8.8 m` ROW) |
| OSM `lanes` tag present | **21 / 40 (52.5%)** | 19/21 central (90.5%), 2/19 outer (10.5%) |

Note on Overpass availability: `overpass-api.de`, `lz4.overpass-api.de`, and `z.overpass-api.de` returned HTTP 502 or timed out during testing, so OSM ways were fetched cleanly from the official OSM API v0.6 (`api.openstreetmap.org/api/0.6/map.json`).

#### Why the 11 segments disagreed by > 2 m (and why 3 near-threshold cases flipped class)

1. **Corridor vs single-carriageway geometry (Sathorn North +28.78 m, Rama IV Pathum Wan +16.06 m)**: `ROAD_BMA` records Sathorn North as `17.5 m` (north carriageway only), while the DOL public-way polygon spans `46.28 m` across North Sathorn, Khlong Sathorn, and South Sathorn combined. On Rama IV (Pathum Wan), `Poly 9644` splits into three parallel strips separated by median cutouts (`20.68 m + 7.21 m + 19.64 m`), giving a `56.86 m` outer span vs `40.8 m` in `ROAD_BMA`.
2. **Carriageway width entered as ROW (Asok Montri +8.24 m)**: `ROAD_BMA` sets both `ROAD_WIDTH` and `SURFACE_WIDTH` to `13.5 m`, whereas the DOL polygon measures `21.74 m` (moving Asok from `12 to 16 m` into `20 to 30 m`).
3. **Stale or conflicting BMA attribute (Khlong 10-14 +18.23 m, Chatu Chot +15.57 m, Khum Klao -9.70 m)**: Khlong 10-14 (`12 m` in this segment vs `30 m` in adjacent segments) measures `30.23 m` in DOL; Chatu Chot (`14 m` vs `20 m` in Khlong Sam Wa) measures `29.57 m` in DOL. Conversely, Khum Klao records `30 m` in BMA (likely widened/planned target) while the DOL sheet still measures `20.30 m`.
4. **Inner-city narrow lanes sharing wider DOL polygons (Trok Mahannop +13.99 m, Soi Samran Rat +4.83 m)**: Narrow lanes (`2.1 m` and `4.6 m`) in Phra Nakhon merge on the DOL sheet into wider adjacent public parcels (`16.09 m` and `9.43 m`).
5. **Moderate ROW discrepancies across thresholds**: Pramuan (`8.8` vs `11.41 m`), Rong Mueang (`10.5` vs `12.83 m`), and Khlong Nong Yai (`9.0` vs `11.89 m`) cross `10 m` or `12 m`. Three roads within 1.4 m of each other also cross a boundary: Ramkhamhaeng Soi 182 (`11.0` vs `9.68 m`), Ma Charoen (`16.0` vs `15.45 m`), and Watcharaphon (`20.0` vs `20.51 m` under strict `> 20 m`).

#### OSM comparison findings

- **OSM `width` is unusable (2.5%)**: Only Pramuan Rd had an OSM `width` tag (`4` m), which is one-way carriageway width, not the `8.8 m` BMA / `11.41 m` DOL reserve width.
- **OSM `lanes` cannot infer rule classes**: Even though 52.5% of our sample carried `lanes` (heavily skewed to central Bangkok), two-lane streets span three separate building-control classes: `7.0 m` (Soi Silom 3), `8.8 m` (Pramuan), `10.5 m` (Rong Mueang), `11.0 m` (Sukhumvit 11), and `15.2 m` (Convent). On divided roads (Silom, Sathorn, Rama IV, Ratchadaphisek), OSM tags per-carriageway one-way lanes (3 to 5 per side), requiring dual-carriageway pairing.

#### Full 40-segment table

| # | Road (District) | Layer / OID | Area | BMA `ROAD_WIDTH` (m) | DOL 3-transect median (m) | Diff (m) | `<= 2 m` | Class change (`>=` bounds) | OSM `highway` / `width` / `lanes` |
|---:|---|---|---|---:|---:|---:|:---:|:---:|---|
| 1 | Silom Rd (Bang Rak) | L0 / 359 | Central | 33.0 | 32.77 | -0.23 | Yes | No (`>=30`) | secondary / - / 6 (3+3) |
| 2 | Sathorn North Rd (Bang Rak) | L0 / 353 | Central | 17.5 | 46.28 | +28.78 | No | **Yes** (`16-20 -> >=30`) | primary / - / 8 (4+4) |
| 3 | Sathorn / St Louis 3 (Sathon) | L0 / 348 | Central | 19.8 | 17.88 | -1.92 | Yes | No (`16-20`) | tertiary / - / 2 |
| 4 | Rama IV Rd (Pathum Wan) | L0 / 309 | Central | 40.8 | 56.86 | +16.06 | No | No (`>=30`) | primary / - / 13 (5+8) |
| 5 | Rama IV Rd (Khlong Toei) | L0 / 595 | Central | 30.0 | 30.11 | +0.11 | Yes | No (`>=30`) | primary / - / 7 (3+4) |
| 6 | Sukhumvit Soi 11 (Watthana) | L1 / 7259 | Central | 11.0 | 11.00 | 0.00 | Yes | No (`10-12`) | residential / - / 2 |
| 7 | Sukhumvit Soi 24 (Khlong Toei) | L1 / 5599 | Central | 11.0 | 10.43 | -0.57 | Yes | No (`10-12`) | tertiary / - / - |
| 8 | Ratchadaphisek Rd (Din Daeng) | L0 / 335 | Central | 40.0 | 40.03 | +0.03 | Yes | No (`>=30`) | primary / - / 8 (4+4) |
| 9 | Ratchadaphisek Rd (Thonburi) | L0 / 488 | Central | 40.0 | 39.74 | -0.26 | Yes | No (`>=30`) | primary / - / 4 (2+2) |
| 10 | Ratchadaphisek Rd (Chatuchak) | L0 / 753 | Central | 40.2 | 41.09 | +0.89 | Yes | No (`>=30`) | primary / - / 7 (4+3) |
| 11 | Soi Samran Rat (Phra Nakhon) | L1 / 8 | Central | 4.6 | 9.43 | +4.83 | No | **Yes** (`<6 -> 6-10`) | residential / - / 1 |
| 12 | Trok Mahannop (Phra Nakhon) | L1 / 23 | Central | 2.1 | 16.09 | +13.99 | No | **Yes** (`<6 -> 16-20`) | residential / - / 2 |
| 13 | Soi Silom 3 / Piphat (Bang Rak) | L1 / 350 | Central | 7.0 | 8.27 | +1.27 | Yes | No (`6-10`) | residential / - / 2 |
| 14 | Soi Sathorn 8 (Bang Rak) | L1 / 409 | Central | 8.0 | 7.78 | -0.22 | Yes | No (`6-10`) | residential / - / - |
| 15 | Pramuan Rd (Bang Rak) | L0 / 298 | Central | 8.8 | 11.41 | +2.61 | No | **Yes** (`6-10 -> 10-12`) | tertiary / 4.0 / 2 |
| 16 | Rong Mueang Rd (Pathum Wan) | L0 / 333 | Central | 10.5 | 12.83 | +2.33 | No | **Yes** (`10-12 -> 12-16`) | tertiary / - / 2 |
| 17 | Song Sawat Rd (Samphanthawong) | L0 / 163 | Central | 11.0 | 11.54 | +0.54 | Yes | No (`10-12`) | tertiary / - / 2 |
| 18 | Convent Rd (Bang Rak) | L0 / 264 | Central | 15.2 | 15.59 | +0.39 | Yes | No (`12-16`) | residential / - / 2 |
| 19 | Asok Montri / Sukhumvit 21 (Watthana) | L0 / 639 | Central | 13.5 | 21.74 | +8.24 | No | **Yes** (`12-16 -> 20-30`) | primary / - / 4 (2+2) |
| 20 | Ekkamai / Sukhumvit 63 (Watthana) | L0 / 644 | Central | 19.5 | 19.10 | -0.40 | Yes | No (`16-20`) | primary / - / 4 |
| 21 | Thonglor / Sukhumvit 55 (Watthana) | L0 / 643 | Central | 24.0 | 23.34 | -0.66 | Yes | No (`20-30`) | secondary / - / 9 (6+3) |
| 22 | Bang Na-Trat Rd (Bang Na) | L1 / 9777 | Outer | 100.0 | 99.32 | -0.68 | Yes | No (`>=30`) | secondary / - / - |
| 23 | Soi Bang Na-Trat 13 (Bang Na) | L1 / 9681 | Outer | 5.0 | 5.72 | +0.72 | Yes | No (`<6`) | residential / - / - |
| 24 | Udom Suk / Sukhumvit 103 (Bang Na) | L0 / 634 | Outer | 24.0 | 25.22 | +1.22 | Yes | No (`20-30`) | secondary / - / - |
| 25 | Suwinthawong Soi 30 (Min Buri) | L1 / 1681 | Outer | 3.0 | 4.03 | +1.03 | Yes | No (`<6`) | residential / - / - |
| 26 | Suwinthawong Soi 22 (Min Buri) | L1 / 1706 | Outer | 4.0 | 4.40 | +0.40 | Yes | No (`<6`) | residential / - / 2 |
| 27 | Hathai Rat Soi 19 (Min Buri) | L1 / 1711 | Outer | 6.0 | 7.03 | +1.03 | Yes | No (`6-10`) | no close match / - / - |
| 28 | Ramkhamhaeng Soi 192 (Min Buri) | L1 / 1715 | Outer | 6.5 | 6.61 | +0.11 | Yes | No (`6-10`) | residential / - / - |
| 29 | Ramkhamhaeng Soi 182 (Min Buri) | L1 / 1682 | Outer | 11.0 | 9.68 | -1.32 | Yes | **Yes** (`10-12 -> 6-10`) | service only / - / - |
| 30 | Phetkasem 69 Yaek 5-1 (Bang Khae) | L1 / 7297 | Outer | 6.0 | 6.15 | +0.15 | Yes | No (`6-10`) | residential / - / - |
| 31 | Phetkasem 69 Yaek 7-1 (Bang Khae) | L1 / 7294 | Outer | 6.5 | 6.67 | +0.17 | Yes | No (`6-10`) | residential / - / - |
| 32 | Soi Inthapat 13 (Bang Khae) | L0 / 134 | Outer | 8.0 | 9.31 | +1.31 | Yes | No (`6-10`) | tertiary / - / - |
| 33 | Khlong Nong Yai Rd (Bang Khae) | L0 / 141 | Outer | 9.0 | 11.89 | +2.89 | No | **Yes** (`6-10 -> 10-12`) | tertiary / - / - |
| 34 | Soi Phetkasem 63 (Bang Khae) | L0 / 135 | Outer | 11.0 | 11.58 | +0.58 | Yes | No (`10-12`) | tertiary / - / - |
| 35 | Khlong 10-14 Rd (Nong Chok) | L0 / 4 | Outer | 12.0 | 30.23 | +18.23 | No | **Yes** (`12-16 -> >=30`) | tertiary / - / - |
| 36 | Chatu Chot Rd (Sai Mai) | L0 / 14 | Outer | 14.0 | 29.57 | +15.57 | No | **Yes** (`12-16 -> 20-30`) | primary / - / - |
| 37 | Chimphli Rd (Taling Chan) | L0 / 152 | Outer | 13.0 | 14.42 | +1.42 | Yes | No (`12-16`) | tertiary / - / - |
| 38 | Ma Charoen / Phetkasem 81 (Nong Khaem) | L0 / 202 | Outer | 16.0 | 15.45 | -0.55 | Yes | **Yes** (`16-20 -> 12-16`) | secondary / - / - |
| 39 | Watcharaphon Rd (Sai Mai) | L0 / 69 | Outer | 20.0 | 20.51 | +0.51 | Yes | No (`20-30`; MR55 **Yes**) | tertiary / - / 4 |
| 40 | Khum Klao Rd (Min Buri) | L0 / 8 | Outer | 30.0 | 20.30 | -9.70 | No | **Yes** (`>=30 -> 20-30`) | secondary / - / - |

### 3. Browser JS + Turf lookup function and 5-plot benchmark

Files: `scripts/road_lookup.mjs` (uses `@turf/turf@7.5.1` and `rbush@3.0.1`, zero Node APIs) and `scripts/test_road_lookup.mjs`.
Output: `data/road_lookup_test_results.json`.

How `lookupRoadFrontage(plot, frontageEdge, index)` works:
1. Computes the outward normal of the user-marked `frontageEdge` away from `plot`.
2. Queries the RBush index (`11,028` road polylines) within `160 m` and scores candidates by distance from edge midpoint, acute angle alignment (`0.6 * angleDeg`), and outward-side orientation (`+90` penalty if behind the plot), preferring valid non-null `ROAD_WIDTH` records when co-located district-boundary duplicates exist.
3. Casts 3 perpendicular transects (`-15 m`, `0 m`, `+15 m` along the matched road) using `turf.lineIntersect` and `turf.booleanPointInPolygon` against the `12,399` indexed `PBW_TYPE=1` polygons, bridging map-sheet seams and `<= 8.5 m` median cutouts, and takes the median width.
4. Returns `roadWidth`, `measuredPublicWayWidth`, `sourceLabel`, and `warning` when `|diff| > 2 m`, `ROAD_WIDTH` is missing/invalid (`<= 0` or `> 100 m`), a DOL polygon is missing, or co-located duplicate road records conflict.

#### Timing and 5-plot test results (+ corner-edge and invalid-value checks)

- GeoJSON load in Node: **556.0 ms**
- RBush index build (11,028 roads + 12,399 `PBW_TYPE=1` polygons): **59.5 ms**

| Test plot | Matched road (`Layer / OID`) | `ROAD_WIDTH` (m) | DOL median (m) [3 transects] | Warning returned | Timing (cold / warm avg) |
|---|---|---:|---:|---|---:|
| 1. Silom Rd (Bang Rak) | ถนนสีลม (`L0 / 359`) | 33.0 | 31.44 `[31.44, 31.31, 84.4]` | `null` | 12.87 ms / 4.74 ms |
| 2. Sukhumvit Soi 24 (Khlong Toei) | ซอยสุขุมวิท 24 (`L1 / 5599`) | 11.0 | 10.31 `[10.04, 10.31, 10.4]` | `null` | 3.35 ms / 3.31 ms |
| 3. Asok Montri (Watthana) | ถนนสุขุมวิท 21 (`L0 / 639`) | 13.5 | 21.74 `[21.18, 21.74, 21.8]` | `Discrepancy > 2 m` (`+8.24 m`) | 3.64 ms / 3.44 ms |
| 4. Phetkasem 69 Yaek 5-1 (Bang Khae) | เพชรเกษม 69 แยก 5-1 (`L1 / 7297`) | 6.0 | 6.19 `[5.95, 28.67, 6.19]` | `null` | 3.67 ms / 3.57 ms |
| 5. Soi Silom 30 (Bang Rak) | ซอยสีลม 30 (`L1 / 370`) | `null` | `null` `[]` | Missing `ROAD_WIDTH`; no DOL polygon | 3.18 ms / 2.75 ms |
| 6a. Corner plot: Silom edge | ถนนสีลม (`L0 / 359`) | 33.0 | 33.59 `[169, 33.59, 33.47]` | `null` | 3.93 ms / 3.83 ms |
| 6b. Same corner plot: Soi Silom 3 edge | ซอยสีลม 3 (`L1 / 350`) | 7.0 | 9.06 `[11.36, 9.06, 8.7]` | `Discrepancy > 2 m` (`+2.06 m`) | 3.31 ms / 3.31 ms |
| 7. Invalid `>100 m` check (Bang Na) | ซอยชุมชนร่วมสามัคคี (`L1 / 9756`) | `null` (raw `300`) | `null` `[]` | Invalid `ROAD_WIDTH (300 m)`; no DOL polygon | 2.25 ms / 0.26 ms |

---

## Task B: Height-Control Areas (`GI_Platform/BMAGI_Planing` layer 2)

Scripts: `scripts/analyze_ordinance_polygons.py`, `scripts/fetch_gazette_pdfs.py`.
Data: `data/bmagi_ordinance_zones.geojson` (**147 polygons**, **59 `BD_CODE` groups**, all `UPDATE_YEAR = 2564`).

### 1. Gazette PDF access block (`ratchakitcha.soc.go.th`)

Every `BD_URL1` / `BD_URL2` link in `BMAGI_Planing` layer 2 points to `http://www.ratchakitcha.soc.go.th/DATA/PDF/...`. Automated HTTPS requests with verified TLS (cert valid 29 Oct 2026 to 27 Jan 2027) returned **HTTP 403** from Cloudflare (`server: cloudflare`, HTML `<title>Just a moment...</title>`), which is an anti-bot challenge. Per safety rules, we did not bypass or solve the Cloudflare challenge or pull cached mirrors.

Where a prior workspace note (`E:/Projects/generalistMachines/notes/research/02-building-control.md`) already recorded verified primary clauses for two of these ordinances, those clauses are included below and explicitly attributed to `02-building-control.md`. The remaining Gazette PDFs on `ratchakitcha.soc.go.th` require manual browser opening by the user.

### 2. Five Rattanakosin and Central Bangkok ordinance groups

| `BD_CODE` | Ordinance name & Gazette link (`BD_URL1` / `BD_URL2`) | Polygons / `BD_SITE` sub-areas | Extracted height limit(s) & other rules | Status / clause source |
|---|---|---:|---|---|
| **1.1** | Inner Rattanakosin B.E. 2528 (`2528/A/064/19.PDF`) | 5 (`บริเวณที่ 1` to `4`, `1.56 km2`) | Blocked by Cloudflare HTTP 403 on `ratchakitcha.soc.go.th`. Sub-area height limits and banned uses could not be opened directly. | Blocked (`BD_URL1` anti-bot challenge) |
| **1.2** | Outer Rattanakosin B.E. 2530 (`2530/A/056/108.PDF`) | 10 (`บริเวณที่ 1` to `10`, `2.21 km2`) | Blocked by Cloudflare HTTP 403 on `ratchakitcha.soc.go.th`. Sub-area height limits and banned uses could not be opened directly. | Blocked (`BD_URL1` anti-bot challenge) |
| **1.3** | Thonburi opposite Rattanakosin B.E. 2535 & No. 2 B.E. 2563 (`2535/A/065/16.PDF`, `2563/E/130/T_0059.PDF`) | 6 (`บริเวณที่ 1` to `5`, `1.86 km2`) | **Area 2 residential amendment (cl. 4/1(3))**: excludes row buildings, shophouses, row houses, dormitories, and condominiums; qualifying dwellings cap at **16 m** from nearest road or sidewalk edge to highest part. Other sub-area limits in original B.E. 2535 text are blocked by HTTP 403. | `1.3` B.E. 2563 cl. 4/1(3) from `02-building-control.md`; `BD_URL1` blocked |
| **1.5** | Adjacent to Rattanakosin B.E. 2542 (`2542/D/032/50.PDF`) | 32 (`บริเวณที่ 1` + 31 temple buffers, `4.07 km2`) | Blocked by Cloudflare HTTP 403 on `ratchakitcha.soc.go.th`. Height caps and temple-buffer rules could not be opened directly. | Blocked (`BD_URL1` anti-bot challenge) |
| **2.6** | Chao Phraya both banks B.E. 2542 (`2542/D/040/47.PDF`) | 1 (45 m riverside strip, `2.72 km2`) | **Within 45 m of Chao Phraya banks (cls. 3 to 4)**: `0 to 3 m` allows listed infrastructure/boundary structures only; `> 3 to 15 m` caps height at **<= 8 m** (`>= 2 m` boundary setback or `>= 4 m` between buildings); `> 15 to 45 m` caps height at **<= 16 m** from nearest road to highest part (with gable/Thai-roof exception). | Cls. 3 to 4 from `02-building-control.md`; `BD_URL1` blocked |

Note: Central Bangkok also includes `2.1` Victory Monument (2 polys, `0.28 km2`), `2.2` Suan Chitralada Palace (4 polys, `8.56 km2`), `2.3` Cultural Centre (3 polys, `0.22 km2`), and `2.8` Benchakitti Park (1 poly, `0.93 km2`), all linking to `ratchakitcha.soc.go.th`.

### 3. Which polygons of the 147 in `BMAGI_Planing` layer 2 must the app flag?

Overlap tests on sample plots confirm that **`BD_TYPE = 7` covers nearly the entire city**: `BD_CODE = 7.1` (retail/wholesale commercial buildings B.E. 2548, 4 polygons, **1,575.90 km2**) hit every test plot from Silom and Sukhumvit 24 to Bang Khae. Flagging all 147 polygons indiscriminately would trigger a false-positive warning on 100% of Bangkok plots.

| `BD_TYPE` | Groups & polygon count | Total area | App flagging rule |
|---|---|---:|---|
| **`1`** (`1.1` to `1.6`) | 6 groups, **60 polygons** | 20.94 km2 | **Flag prominently (height & conservation zone)**: Rattanakosin Inner, Outer, Thonburi Opposite, Wat Arun, Adjacent to Rattanakosin, Rama VIII Bridge. |
| **`2`** (`2.1` to `2.8`) | 8 groups, **21 polygons** | 25.29 km2 | **Flag prominently (height & landmark buffer)**: Victory Monument, Chitralada Palace, Cultural Centre, Suan Luang Rama IX, Princess Mother Park, Chao Phraya Both Banks, Thawi Watthana Palace, Benchakitti Park. |
| **`6`** (`6.1` to `6.37`) | 37 groups, **41 polygons** | 18.48 km2 | **Flag as roadside ordinance strip**: 37 arterial strips (setback, use, and height/facade rules along roads such as Ratchadaphisek, Rama III, Rama IX, Srinakarin, Ratchaphruek). |
| **`3`, `4`, `5`, `8`** | 6 groups, **16 polygons** | 337.65 km2 | **Flag as area-specific use/building ordinance**: `3.1` inner-city use ban (4), `4.1` Eastern Green Area (1), `5.1 to 5.3` Taling Chan / Phasi Charoen / Bang Khun Thian-Thung Khru (8), `8.1` Lat Krabang & Prawet B.E. 2563 (3). Fix the `8.1` label in UI (`BD_SHORTNAME` wrongly says signboard B.E. 2550, while `BD_FULLNAME` is B.E. 2563 Lat Krabang/Prawet building control). |
| **`7`** (`7.1`, `7.2`) | 2 groups, **9 polygons** | 1,713.43 km2 | **Do NOT flag on general height/plot checks**: `7.1` (4 polys, 1,575.90 km2) applies only to large retail/wholesale uses; `7.2` (5 polys, 137.53 km2) applies only to signboards. Surface only when those specific building types are selected. |

Summary of flagging rule: the app must flag **138 of the 147 polygons** (`BD_TYPE` 1, 2, 3, 4, 5, 6, 8), with the **81 polygons in `BD_TYPE` 1 and 2** flagged as primary height-control areas, and keep the **9 polygons in `BD_TYPE = 7`** suppressed from general plot height alerts.
