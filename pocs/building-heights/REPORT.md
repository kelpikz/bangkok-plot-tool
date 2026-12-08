# Bangkok Per-Building Open Height Evaluation

Date: 2026-12-07
Workspace: `E:\Projects\generalistMachines\pocs\building-heights`

## 1. Test Areas and Reference Buildings

We evaluated open building height datasets across two Bangkok test boxes and 13 skyscraper landmarks with verified public heights.

- **Silom/Sathorn CBD:** `west 100.525, south 13.718, east 100.540, north 13.728` (`3,146` Overture `2026-11-18.0` building footprints; `2,224` Overpass OSM buildings and `450` OSM `building:part` elements).
- **Suburban Bang Na:** `west 100.600, south 13.660, east 100.615, north 13.675` (`3,085` Overture footprints; `542` Overpass OSM buildings and `1` OSM `building:part`).
- **Coordinate note:** The prompt's coordinate for Empire Tower (`100.5287, 13.7187`) lies ~240 m southwest of its actual footprint (`100.53013, 13.72031`). We matched reference polygons by name and verified geometry.
- **Additional public references (from Wikipedia List of Tallest Buildings in Bangkok):** The Met (`230.6 m`), Jewelry Trade Center (`220.7 m`), Supalai Icon Sathorn (`213.9 m`, 2024), Park Silom (`204.0 m`, 2023), M Silom (`198.0 m`), Thai Wah Tower II / Banyan Tree (`194.0 m`), United Center (`187.0 m`), and Sathorn Square (`181.4 m`). Together with MahaNakhon (`314.0 m`), Baiyoke Tower II (`304.0 m`), State Tower (`247.2 m`), Empire Tower (`226.8 m`), and Bangkok Bank HQ Silom (`134.0 m`), this gives 13 landmarks (`data\reference_buildings.geojson`).

## 2. Dataset Comparison Summary

| Source (Version) | Silom Cov. | Bang Na Cov. | Landmarks MAE / RMSE (n) | Silom `1-4F` MAE / MedAE | Licence | Bangkok Download Size | Footprint Join Ease |
| :--- | :--- | :--- | :--- | :--- | :--- | :--- | :--- |
| **Overture `building` only** (`2026-11-18.0`) | 0.41% (13) `height`, 27.69% `floors` | 0.13% (4) `height`, 0.29% `floors` | N/A (0/13 height) | N/A | ODbL 1.0 (GERS: CDLA-P-2.0) | 239.09 MB (BMA Parquet); 2.58 MB local clips | Native (`id`) |
| **Overture `building` + `building_part`** | 1.40% (44) `height`, 28.73% either | 0.13% (4) `height`, 0.32% either | **0.24 / 0.44 m** (11/13) | Reference baseline | ODbL 1.0 | +0.42 MB (`building_part`) | Easy (`building_id` join) |
| **OpenStreetMap direct** (Overpass) | 0.58% (13) `height`, 39.21% either (+450 parts) | 0.74% (4) `height`, 1.66% either (+1 part) | **0.24 / 0.44 m** (11/13) | Reference (`4.00 m/F` Silom med) | ODbL 1.0 | 3.19 MB (box JSONs) | Medium (OSM ID or spatial + `building:part`) |
| **Google 2.5D Temporal** (`2023_06_30`) | **93.42%** `med>0`; **97.65%** `pos_med` | **87.55%** `med>0`; **94.55%** `pos_med` | 159.5 / 165.3 m (`med>0`); 156.3 / 162.1 m (`pos_med`, 13/13) | **3.75 / 3.10 m** (`med>0`); **3.64 / 3.10 m** (`pos_med`) | CC BY 4.0 or ODbL 1.0 | 4.20 GB (3 COGs); **29.48 MB** range-clipped | Easy (COG range clip + raster mask) |
| **GHS-OBAT** (`R2024A`, 2020 epoch) | 0.00% ID; **96.85%** spatial | 0.00% ID; **93.10%** spatial | 185.1 / 191.5 m (13/13) | 18.37 / 18.61 m (+18.37 m bias) | CC BY 4.0 | **1,268.37 MB** (THA CSV zip); 2,712.07 MB GPKG | Hard (full THA archive + spatial fallback) |
| **Microsoft Global ML** (`2026-11-12`) | **0.00%** (0 heights) | **0.00%** (0 heights) | N/A (0/13) | N/A | CDLA-Permissive-2.0 | 224.65 MB (2 quadkeys) | Easy (none to join) |
| **GlobalBuildingAtlas LoD1** (ESSD 2025) | **97.49%** (3,067) | **95.98%** (2,961) | 160.8 / 168.8 m (13/13) | 4.49 / 3.39 m | ODbL footprints; **CC BY-NC 4.0** height | 1,582.58 MB tile; **2.25 MB** DuckDB range clip | Easy (spatial overlap join) |
| **3D-GloBFP** (ESSD 2024) | 79.62% (2,505) | 69.17% (2,134) | 163.6 / 168.8 m (11/13) | 30.18 / 24.54 m (+30.17 m bias) | CC BY 4.0 | 353.90 MB (2 SHP zips) | Medium (2 shapefiles + spatial join) |
| **BKK_BHE** (Chula/EIT 2024) | 79.62% (2,505) | 65.67% (2,026) | 187.6 / 191.8 m (11/13) | 4.77 / 3.30 m | Unlicensed (GitHub repo has no LICENSE) | 199.09 MB (`mybuilding_height.gpkg`) | Medium (GPKG + spatial join) |
| **WSF3D V02** (DLR, 90 m grid) | 99.90% (3,143) | 89.69% (2,767) | 149.9 / 168.2 m (13/13) | 12.60 / 3.40 m (+11.42 m bias) | CC BY 4.0 | 2,142.40 MB global COG; **4.57 KB** clipped | Easy (`/vsicurl/` raster sample) |

Note on `Overture` and `OSM` coverage denominators: Overpass OSM percentages use OSM buildings only as the denominator (`2,224` in Silom, `542` in Bang Na). Overpass OSM excludes the `915` Google/Microsoft-sourced footprints (`786` Google, `129` Microsoft) in Silom Overture and `2,543` (`2,110` Google, `433` Microsoft) in Bang Na Overture.

### Accuracy Against Verified Reference Buildings (m)

| Reference Building | Ref (m) | Ovt + Part | GHS-OBAT | Google 2.5D (`med` / `pos`) | GBA LoD1 | 3D-GloBFP | BKK_BHE | WSF3D (90 m) |
| :--- | :--- | :--- | :--- | :--- | :--- | :--- | :--- | :--- |
| King Power MahaNakhon | 314.0 | 314.2 | 16.8 | 44.0 / 47.5 | 64.2 | - | - | 81.8 |
| Baiyoke Tower II | 304.0 | 304.0 | 36.7 | 77.5 / 77.5 | 42.0 | 53.8 | 28.7 | 27.1 |
| State Tower | 247.2 | 247.2 | 53.2 | 88.0 / 88.5 | 58.6 | 25.8 | 26.2 | 16.5 |
| The Met | 230.6 | 230.5 | 38.4 | 54.5 / 76.0 | 106.1 | 55.9 | 25.9 | 41.9 |
| Empire Tower | 226.8 | 228.0 | 28.5 | 88.5 / 90.5 | 93.2 | 115.6 | 28.1 | 42.9 |
| Jewelry Trade Center | 220.7 | 220.0 | 37.9 | 71.0 / 71.0 | 59.4 | 43.3 | 19.1 | 110.5 |
| Supalai Icon Sathorn (2024) | 213.9 | - (57F = 182.4) | 31.9 | 59.0 / 59.0 | 29.0 | 42.8 | 30.5 | 21.1 |
| Park Silom (2023) | 204.0 | - | 31.3 | 30.5 / 35.5 | 15.5 | 61.3 | 29.1 | 33.0 |
| M Silom | 198.0 | 198.0 | 31.4 | 58.0 / 60.5 | 59.2 | - | - | 173.1 |
| Thai Wah Tower II | 194.0 | 194.0 | 39.2 | 84.0 / 84.5 | 67.3 | 56.4 | 19.3 | 101.6 |
| United Center | 187.0 | 187.0 | 41.0 | 60.5 / 63.5 | 86.1 | 13.9 | 25.4 | 61.4 |
| Sathorn Square | 181.4 | 181.0 | 25.5 | 44.0 / 44.0 | 30.8 | 52.4 | 22.6 | 165.2 |
| Bangkok Bank HQ Silom | 134.0 | 134.0 | 37.0 | 23.0 / 25.5 | 54.2 | 22.8 | 25.2 | 31.1 |
| **Mean / Median Abs Error** | - | **0.24 / 0.00** | **185.1 / 182.0** | **156.3 / 149.7 (`pos`)** | **160.8 / 150.6** | **163.6 / 171.1** | **187.6 / 183.4** | **149.9 / 171.0** |

### Accuracy Across Height Bands in Silom and Bang Na

Because skyscrapers saturate below ~100 m in optical/SAR models, we also compared each dataset against OSM `num_floors * 3.2 m` in Silom CBD:

- **Google 2.5D (`pos_med`, n=875):** All floors `MAE 6.41 m, MedAE 4.10 m, RMSE 11.90 m`. On 1 to 4 floors (`<=15 m`, n=484): **`MAE 3.64 m, MedAE 3.10 m, RMSE 5.30 m, bias -0.38 m`**. On 5 to 12 floors (`15-40 m`, n=343): `MAE 6.90 m, MedAE 6.40 m`.
- **GlobalBuildingAtlas LoD1 (n=877):** All floors `MAE 6.86 m, MedAE 4.50 m, RMSE 13.20 m`. Slightly worse than Google 2.5D on `1-4F` (`MAE 4.49 m, RMSE 7.35 m`), slightly lower MedAE on `5-12F` (`MAE 6.51 m, MedAE 5.30 m`). Fails completely on finished high-rise condos in Bang Na (`5.7 m` on 34-floor Ideo Mobi Eastpoint, `6.5 m` on 26-floor The Sky Sukhumvit, `9.2 m` on 30-floor Ideo Mobi Eastgate), where Google 2.5D predicts `68.5 m`, `62.5 m`, and `58.0 m`.
- **BKK_BHE (n=810):** Strong on `1-4F` (`MAE 4.77 m, MedAE 3.30 m`) and `5-12F` (`MAE 5.36 m, MedAE 4.32 m`), but hard-caps at `45.00 m` across all of Silom (`RMSE 16.77 m` overall).
- **GHS-OBAT R2024A (n=873):** Inflates `1-4F` low-rise buildings in Silom by **`+18.37 m` bias** (`MAE 18.37 m, MedAE 18.61 m`), because it copies 100 m `GHS-BUILT-H` raster averages onto small footprints. In Bang Na (`n=2,872`), its `11.51 m` median overstates typical 1 to 3 story suburban homes.
- **WSF3D V02 (n=877):** Coarse `90 m` cells inflate `1-4F` Silom buildings by `+11.42 m` bias (`RMSE 28.18 m`).
- **3D-GloBFP (n=810):** Overpredicts `1-4F` Silom buildings by **`+30.17 m` bias** (`RMSE 36.91 m`) and gives a `23.85 m` median height in suburban Bang Na.

## 3. Verified Official URLs

- **GHS-OBAT R2024A (no 2025 or 2026 release exists; 2020 epoch, Data in Brief 2025 DOI `10.1016/j.dib.2025.111751`):**
  - Dataset card: `https://data.jrc.ec.europa.eu/dataset/f41a22f1-5741-4c41-86eb-6384654f6927`
  - Thailand CSV (`1,268.37 MB`): `https://jeodpp.jrc.ec.europa.eu/ftp/jrc-opendata/GHSL/GHS_OBAT_GLOBE_R2024A/GHS_OBAT_CSV_GLOBE_R2024A/V1-0/GHS_OBAT_CSV_THA_E2020_R2024A_V1_0.zip`
  - Thailand GPKG (`2,712.07 MB`): `https://jeodpp.jrc.ec.europa.eu/ftp/jrc-opendata/GHSL/GHS_OBAT_GLOBE_R2024A/GHS_OBAT_GPKG_GLOBE_R2024A/V1-0/GHS_OBAT_GPKG_THA_E2020_R2024A_V1_0.zip`
- **Google Open Buildings 2.5D Temporal (`2023_06_30`, public GCS without Earth Engine):**
  - Manifest: `https://storage.googleapis.com/open-buildings-temporal-data/v1/manifests/31_EPSG_32647_2023_06_30.json`
  - Silom/State/Baiyoke COG (`1,791.46 MB`): `https://storage.googleapis.com/open-buildings-temporal-data/v1/geotiffs/30e2c_2023_06_30/tile_wHHmRWWfT5c.tif`
  - Bang Na West COG (`759.56 MB`): `https://storage.googleapis.com/open-buildings-temporal-data/v1/geotiffs/30e2c_2023_06_30/tile_2PjBfguk1SU.tif`
  - Bang Na East COG (`1,647.01 MB`): `https://storage.googleapis.com/open-buildings-temporal-data/v1/geotiffs/311d4_2023_06_30/tile_DCVo88P8a5Q.tif`
- **Overture Maps (`2026-11-18.0`):**
  - Buildings Parquet: `https://overturemaps-us-west-2.s3.us-west-2.amazonaws.com/release/2026-11-18.0/theme=buildings/type=building/part-00354-d3bd0721-d632-54ee-bcf5-84610d1a4530-c000.zstd.parquet`
  - Parts Parquet: `https://overturemaps-us-west-2.s3.us-west-2.amazonaws.com/release/2026-11-18.0/theme=buildings/type=building_part/part-00000-74dfba53-4a2a-5d69-a83d-c508588c736e-c000.zstd.parquet`
- **OpenStreetMap:** Queried via Overpass (`https://ovp.dresel.systems/api-as/interpreter`) for test boxes and reference towers.
- **Microsoft Global ML Building Footprints (`2026-11-12`):**
  - Links index: `https://bfppub.blob.core.windows.net/%24web/2026-11-12/dataset-links.csv`
  - Height coverage map (`22.19 MB`): `https://minedbuildings.z5.web.core.windows.net/global-buildings/buildings-with-height-coverage.geojson`
  - Bangkok quadkeys `132203310` (`113.22 MB`) and `132203311` (`111.43 MB`): `https://bfppub.z5.web.core.windows.net/2026-11-12/global-buildings.geojsonl/RegionName=Thailand/quadkey=132203310/part-00000-4b4e6876-7466-49a9-940f-834dab87ccde.c000.csv.gz` and `.../quadkey=132203311/part-00138-4b4e6876-7466-49a9-940f-834dab87ccde.c000.csv.gz`
- **Other Thailand sources:**
  - GlobalBuildingAtlas LoD1 (TUM, Dec 2025): `https://data.source.coop/tge-labs/globalbuildingatlas-lod1/e100_n15_e105_n10.parquet` (`1,582.58 MB`)
  - 3D-GloBFP (ESSD 2024): `https://ndownloader.figshare.com/files/54098081` (`2089`, `142.79 MB`) and `https://ndownloader.figshare.com/files/54098096` (`2087`, `211.11 MB`)
  - BKK_BHE (Srinoi et al., 2024): `https://github.com/lookmeebbear/BKK_BHE` (`mybuilding_height.gpkg`, `199.09 MB`)
  - WSF3D V02 (DLR): `https://download.geoservice.dlr.de/WSF3D/files/global/WSF3D_V02_BuildingHeight.tif` (`2,142.40 MB`)
  - GISTDA 3D: Open portal entry `https://opendata.gistda.or.th/dataset/gistda-3d-3d-tiles` returned HTTP 404; `https://3d.gistda.or.th` API requires an API key.
  - AW3D30 (v4.1, 2024): ~30 m DSM without building polygons; already ingested by `GHS-BUILT-H` and `GHS-OBAT`.

## 4. Recommended Height-Fill Waterfall Rule

We recommend a five-step, fully open-commercial waterfall built on Overture Maps `2026-11-18.0` polygons:

1. **Overture/OSM direct `height` (building plus `building_part`):** Use building `height` if present, else `max(building_part.height)` joined by `building_id` (and extrude individual `building_part` polygons directly when present for stepped towers).
2. **Overture/OSM `num_floors * 3.2 m` (building plus `building_part`):** Use building `num_floors`, else `max(building_part.num_floors)`, multiplied by `3.2 m`. Empirical Bangkok ratios span `2.97 m/floor` in Bang Na residential towers to `4.00 m/floor` in Silom commercial towers, making `3.2 m` a balanced default.
3. **Google Open Buildings 2.5D Temporal (`pos_med`):** Sample `EPSG:32647` pixels intersecting the footprint (with `all_touched=True` fallback for tiny polygons) and take the median of pixels strictly above `0 m`. Using positive pixels (`pos_med`) raises coverage over `med_all > 0` (`97.65%` vs `93.42%` in Silom; `94.55%` vs `87.55%` in Bang Na) while improving Silom low-rise and overall RMSE (`11.90 m` vs `12.67 m`).
4. **GHS-OBAT R2024A (`CC BY 4.0`):** Spatial centroid point-in-polygon fallback when Google 2.5D has no positive pixel inside the footprint.
5. **Footprint-area defaults:** `<80 m2 -> 4.5 m`, `80 to 250 m2 -> 7.5 m`, `250 to 800 m2 -> 12.0 m`, `>=800 m2 -> 20.0 m`.

Total downloaded data across all experiments stayed at `1,817.46 MB` (`1.775 GiB`) across `58` files, excluding local zip extractions. Applied to our 13 reference buildings, this waterfall reaches `13/13` coverage with **`MedAE 0.10 m`, `MAE 15.58 m`, and `RMSE 47.54 m`** (only Park Silom lacks OSM tags and falls back to Google 2.5D).

### Buildings Filled Per Step

| Step | Silom CBD (`n = 3,146`) | Bang Na (`n = 3,085`) |
| :--- | :--- | :--- |
| 1. Overture/OSM direct `height` (incl. parts) | 44 (1.40%) | 4 (0.13%) |
| 2. Overture/OSM `num_floors * 3.2 m` (incl. parts) | 860 (27.34%) | 6 (0.19%) |
| 3. Google 2.5D Temporal (`pos_med > 0 m`) | 2,170 (68.98%) | 2,907 (94.23%) |
| 4. GHS-OBAT R2024A (spatial join) | 70 (2.23%) | 167 (5.41%) |
| 5. Footprint-area default (`<80` / `80-250` m2) | 2 (0.06%) | 1 (0.03%) |
| **Total real-data coverage (Steps 1 to 4)** | **3,144 (99.94%)** | **3,084 (99.97%)** |
| **Final distribution (median / p90 / max)** | **7.00 / 19.20 / 314.20 m** | **5.00 / 10.50 / 108.80 m** |

If `CC BY-NC 4.0` is acceptable and `Google 2.5D (med > 0)` is used at Step 3, inserting `GlobalBuildingAtlas LoD1` at Step 4 before `GHS-OBAT` fills `160` (`5.09%`) buildings in Silom and `302` (`9.79%`) in Bang Na instead of `GHS-OBAT`, leaving `2` (`0.06%`) defaults in Silom and `0` in Bang Na. Because Google 2.5D (`pos_med`) already achieves `99.94%` (`Silom`) and `99.97%` (`Bang Na`) real data without non-commercial terms, we exclude `GlobalBuildingAtlas` from the primary production rule.

## 5. Method and Failures Observed

### Method
1. **Overture and OSM extraction:** Read `Silom` from `E:\Projects\generalistMachines\pocs\data-probe\out\silom_buildings.geojson` (`3,146` rows) and queried Bang Na, reference towers, and `building_part` polygons directly from Overture S3 GeoParquet via DuckDB (`-I`, offline local `httpfs`/`spatial` extensions). Extracted OSM directly via Overpass for comparison.
2. **Vector joins and raster sampling:** Spatial joins matched overlapping polygons by maximum intersection area (`ST_Intersects` plus Shapely `STRtree`), point-in-polygon (`covers` for GHS-OBAT CSV centroids), and exact pixel masking (`rasterio` `geometry_mask` with `all_touched=True` fallback for narrow footprints). All downloaded data was read with `python -I`.
3. **Floor-to-height validation:** Evaluated each source against all 13 skyscraper landmarks and against Silom OSM `floors * 3.2 m` grouped into low-rise (`<=15 m`), mid-rise (`15-40 m`), and high-rise (`>40 m`) bands.

### Failures and Caveats
- **GHS-OBAT ID mismatch and distribution bottleneck:** There is no 2025 or 2026 GHS-OBAT release. All `6,231` Overture `2026-11-18.0` test polygons had `0.00%` exact `id` match to `GHS-OBAT R2024A` because JRC uses older H3 hex GERS IDs rather than 2026 UUIDs. Additionally, `adm1` stores `Bangkok Metropolis` (not `Bangkok`), JRC `jeodpp` timed out under HTTP/2 `curl` and throttled sustained `--http1.1` transfers to ~365 KB/s (`56m31s` for `1.27 GB`), and the single zip-wide Deflate CSV forces downloading all 45.1 million Thai buildings.
- **Microsoft Global ML has zero heights in Thailand:** Both `buildings-with-height-coverage.geojson` and all `2,681,453` records in Bangkok quadkeys `132203310` and `132203311` contain `height: null`.
- **Overture parent-only vs `building_part` trap:** Parent `type=building` rows returned `0/13` landmark heights because OSM mappers attach heights of complex Bangkok towers to `building:part` (`type=building_part`).
- **Supertall saturation across all ML/RS datasets:** Google 2.5D max pixels saturate at `95-99.5 m`, BKK_BHE caps at `45 m`, and GlobalBuildingAtlas, GHS-OBAT, 3D-GloBFP, and WSF3D all show `150-188 m` MAE on 134 to 314 m skyscrapers. Newer towers (`Park Silom` 2023, `Supalai Icon` 2024, and four Bang Na `98 m` towers mapped in OSM `way/1360337099-106`) appear near ground level (`0-10 m`) in 2020 to 2023 satellite datasets.
- **Coarse-grid smearing in GHS-OBAT, 3D-GloBFP, and WSF3D:** 90 to 100 m averages (`GHS-OBAT`, `WSF3D`) and `3D-GloBFP`'s high positive bias (`+30.17 m` on `1-4F`) make low-rise neighborhoods appear unrealistically tall.
- **OSM tag errors and missing 66 Tower:** Observed corrupted OSM tags (`way/852641915` `sook station` tagged `building:levels=5, height=150`; three Silom house ways `way/1219285663-5` tagged `height=3, building:levels=3`). Also, Overture and OSM lack a distinct polygon at `66 Tower` (`13.68202, 100.61001`). We recommend guarding Step 1 so `height / num_floors` outside `1.8-8.0 m` falls back to `num_floors * 3.2 m` or Google 2.5D.
- **WSF3D and GISTDA gaps:** WSF3D `tiles/` omits Bangkok (`e100_n14_e101_n13`), and GDAL `/vsicurl/` to `download.geoservice.dlr.de` failed Windows certificate revocation checks until `GDAL_HTTP_SSL_VERIFYSTATUS=NO` was set. GISTDA's open portal URL returned HTTP 404 and its 3D API requires registration and an API key.

## 6. Verdict

Use Overture `2026-11-18.0` (`building` plus `building_part` `height` and `num_floors * 3.2 m`) first, then Google Open Buildings 2.5D Temporal (`pos_med > 0 m`), then `GHS-OBAT R2024A`, and finally footprint-area defaults. Overture and OSM `building_part` tags are the only open source with accurate skyscraper heights (`0.00 m` median error on `11/13` landmarks). Google 2.5D Temporal gives the best accuracy on unmapped low buildings (`3.64 m` MAE on 1 to 4 floors) and suburban Bang Na (`94.55%` coverage) under commercial-friendly `CC BY 4.0` and `ODbL 1.0` terms. Other datasets fall short: `Microsoft Global ML` has zero Thailand heights, `GHS-OBAT` and `3D-GloBFP` inflate low buildings (`+18` to `+30 m` bias), `BKK_BHE` lacks a license and caps at `45 m`, and `GlobalBuildingAtlas` (`CC BY-NC 4.0`) bars commercial maps.
