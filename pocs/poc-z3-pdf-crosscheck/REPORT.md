# BMA 90-Day Draft Zoning: PDF Cross-Check and Live Browser Test

This check compares BMA's online 90-day draft land-use vectors (`MapServer/7`) against the official printed 90-day draft PDF map, and tests live browser access with MapLibre GL JS.

## Verdict

1. **Can we trust the vector layer as the digital copy of the printed plan?**
   Yes, for practical zoning work, with two geometry caveats. Zone codes and direct zone-to-zone boundaries match the printed map within one native PDF pixel (`4.13 m` median offset, `99.3%` interior point agreement, zero misassigned blocks). The vectors keep true road widths instead of the widened white road ribbons printed at 1:75,000. Consumers must repair 38 invalid polygons citywide (`make_valid`) and note rare minor slivers such as `FID 882` inside `พ.8-8`. The 90-day layer is a draft until Royal Gazette publication.

2. **Should the app query live or ship a baked copy?**
   Ship a baked copy for production, and keep live fetch only as an offline build script. Live `/query` and `/export` calls succeed today with permissive CORS, even from `file://`. However, BMA exposes no uptime SLA, no formal open-data licence, and echoes any origin (`Access-Control-Allow-Credentials: true`), which can be restricted without notice. A baked copy eliminates 274 to 486 ms network latency, removes per-tile duplicate labels from `MapServer/export`, and guarantees client-side spatial lookups work offline.

---

## Task A: Printed PDF vs Online Vector Cross-Check

### 1. Sources and Rasterisation

- **Official PDF**: 90-day draft land-use map (`draft90_landuse.pdf`, Google Drive ID `1ZlhSwsH3tJOm3q05ID6xnse64AXE7f_3`, 23,865,296 bytes). The sheet is A1 (`1684 x 2384 pt`, rotated 90 deg) composed of 400 ppi raster strips. The legend prints scale `1:75,000` (which measures `~1:106,100` on the A1 sheet, `6.74 m/px` at 400 ppi) and explicitly states datum **WGS 84, UTM Zone 47N** (`EPSG:32647`).
- **Rasterisation**: Rendered with `pdftoppm -png -r 400` to `13,245 x 9,356 px` ([pdf_full_400dpi.png](data/pdf_full_400dpi.png)).
- **Online vectors**: Downloaded all `4,653` polygons (`FID` `0` to `4652`, 31,532,993 bytes, `outSR=32647`) via 5 paginated calls to BMA `Plan4BKK/ร่างผังเมืองรวมกรุงเทพมหานคร_ปิดประกาศ90วัน_20260818/MapServer/7/query` ([draft90_landuse_32647.geojson](data/draft90_landuse_32647.geojson)).

### 2. Georeferencing and Residuals

- **Window**: `6 km x 6 km` over central Bangkok (`664000` to `670000 m E`, `1516000` to `1522000 m N`), covering Silom, Sathorn, Lumpini, Pathum Wan, Ratchathewi, and Asok.
- **Method**: GDAL CLI tools are absent on this machine, so [georeference_window.py](scripts/georeference_window.py) locates the printed 2 km UTM ticks on all four map neatlines and computes 16 exact grid intersections (`664, 666, 668, 670 km E` by `1516, 1518, 1520, 1522 km N`). A numpy affine least-squares fit warps the window to a north-up `5.0 m/px` grid (`1200 x 1200 px`, [central_bkk_georef.png](data/central_bkk_georef.png)).
- **Residuals**:
  - 16 window GCPs (affine): **4.04 m** 2D RMS (`0.55 m` E, `4.01 m` N, max `6.22 m`).
  - Out-of-sample check on 25 grid intersections (`664..672 km E` by `1514..1522 km N`): **4.12 m** 2D RMS.
  - Native raster scale is `6.738 m/px` (E) by `6.743 m/px` (N) with `0.00134 deg` rotation.

### 3. Boundary Offset and 200-Point Class Agreement

[analyze_crosscheck.py](scripts/analyze_crosscheck.py) classifies the georeferenced PDF pixels against the 9 RGB swatches sampled from the printed legend (`WHITE`, `YELLOW`, `ORANGE`, `BROWN`, `RED`, `PURPLE`, `MAGENTA`, `GREEN`, `BLUE`), filters out ClearType text fringes, and inpaints black text and casing lines from surrounding fill pixels.

| Metric | Sample count | Result | Notes |
|---|---:|---|---|
| Boundary offset, all coloured zone edges | 10,821 pts | **23.76 m** median, **56.91 m** p90 | Dominated by widened road symbols on 1:75k PDF |
| Boundary offset, dissolved by PDF colour | 10,714 pts | **23.70 m** median, **55.41 m** p90 | Max `415.55 m` at vector sliver `FID 882` |
| Boundary offset, direct zone-to-zone edges | 1,772 pts | **4.13 m** median, **16.18 m** p90 | Excludes roads/water; `80.0%` within `10 m` |
| 200 random points agreement (full window) | 200 pts | **167 / 200 (83.5%)** | Same `83.5%` under 5x5 mode |
| Interior points (`>= 25 m` inside zone) | 139 pts | **138 / 139 (99.3%)** | Confirms zero misclassified blocks |

**Why the overall offset is 23.7 m and 33 random points disagree**:
- **Cartographic road widening (31 of 33 point mismatches)**: On the 1:75,000 PDF, major streets (`ถนน`) are drawn as ~75 to 85 m wide white corridors so road labels fit inside. The GIS vectors store true ~25 to 40 m road polygons, leaving a ~20 m band along each side of major streets where vectors are red/brown/blue and the PDF shows white road symbol (`0.2 to 32.3 m` from the vector road edge).
- **Omitted minor features**: Narrow canals (`น้ำ`) and minor alleys (`ถนน`) are punched out of the GIS polygons but omitted or drawn as thin line overlays on the PDF. In particular, vector polygon `FID 882` (`ถนน`, `8,574 m²`) is a stepped zigzag sliver inside block `พ.8-8` near Asok (`668444 E, 1520000 N`) that does not appear on the printed PDF (`415.5 m` outlier).
- **Remaining 2 mismatches**: One point (`#40`) falls inside a narrow un-drawn soi in `ย.13-25` (`8.6 m` from brown fill), and one point (`#113`) falls `5.1 m` (`~1 px`) from the `พ.8-12` / `ย.15-9` boundary.
- **Geometry validity**: `38` of `4,653` polygons citywide (`2` in the central window) are topologically invalid in GEOS until repaired with `make_valid`.

![Vector outlines overlaid on the georeferenced central Bangkok PDF](overlay.png)

---

## Task B: Live Browser Access Check

[live-check.html](live-check.html) loads `maplibre-gl@5.24.1` from jsDelivr, queries layer 7 for bbox `[100.518, 13.715, 100.562, 13.745]` (Silom, Sathorn, Lumpini, Asok) five times with `cache: 'no-store'`, and mounts `MapServer/export` (`bbox={bbox-epsg-3857}`, `size=256,256`, `layers=show:7`) as a raster source under the GeoJSON outlines. [test_live_browser.mjs](scripts/test_live_browser.mjs) ran it in headless Chromium `151.0.7922.34` from both `file://` and a temporary inline Node HTTP static server (`http://127.0.0.1:59809`, closed after the test).

| Check | `file://` (`Origin: null`) | Inline HTTP (`http://127.0.0.1:59809`) |
|---|---|---|
| CORS result | **PASS** (`ACAO: null`, `ACAC: true`) | **PASS** (`ACAO: http://127.0.0.1:59809`, `ACAC: true`) |
| GeoJSON feature count & size | **85 features** (`778,893 bytes`) | **85 features** (`778,893 bytes`) |
| GeoJSON query latency (5 runs) | **307.0 ms** median (`291.6 to 485.6 ms`) | **273.7 ms** median (`268.1 to 496.5 ms`) |
| `MapServer/export` tile latency | **486.1 ms** median (`40/40` HTTP 200, `135.2 to 981.3 ms`) | **453.3 ms** median (`40/40` HTTP 200, `128.1 to 1311.1 ms`) |
| Console / page / request errors | **0** | **0** |

The vector outlines from `/query` align directly with the dynamic `MapServer/export` raster tiles. Because ArcGIS `export` labels each 256x256 tile independently, large blocks show repeated zone labels.

![Headless Chromium screenshot of live-check.html](live-screenshot.png)

---

## Scripts and Outputs

- [scripts/fetch_inputs.py](scripts/fetch_inputs.py): Downloads PDF and paginated `EPSG:32647` GeoJSON to `data/`.
- [scripts/detect_utm_grid.py](scripts/detect_utm_grid.py): Detects 2 km UTM neatline ticks (`data/utm_grid_ticks.json`).
- [scripts/georeference_window.py](scripts/georeference_window.py): Computes numpy affine fit and warps `data/central_bkk_georef.png` (`data/georef_meta.json`).
- [scripts/analyze_crosscheck.py](scripts/analyze_crosscheck.py): Runs boundary offset, 200-point agreement, and writes `overlay.png` and `data/crosscheck_metrics.json`.
- [live-check.html](live-check.html) & [scripts/test_live_browser.mjs](scripts/test_live_browser.mjs): Static MapLibre 5.24.1 test page and Playwright runner (`live-screenshot.png`, `data/live_browser_metrics.json`).
