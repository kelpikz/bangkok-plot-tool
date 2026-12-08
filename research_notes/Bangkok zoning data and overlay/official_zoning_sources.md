# Official government sources of Bangkok zoning geometry (2013 plan and 4th Revision draft)

Probe date: 2026-12-08. Probe origin: a home network in Chennai, India (ipinfo returned IP 49.37.219.236, country IN). All raw responses are in `E:/Projects/generalistMachines/pocs/zoning-probe/official/` (2.4 MB). Links named "probe file" point to those files. The big full downloads (7.9 MB, 9.6 MB, etc.) were kept out of the folder to stay under the 5 MB limit; they can be re-pulled with the queries shown below.

Headline: BMA runs a public, no-login, no-key ArcGIS Server at `https://cpudgiapp.bangkok.go.th/arcgis/rest/services`. It serves real zone polygons with zone codes for BOTH the 2013 plan and the 4th Revision draft (both the 15-day and the 90-day versions). It answers any browser origin (CORS reflects the caller origin). The host named in the brief (`bmagis.bangkok.go.th`) did not answer from India. The WMS/WFS is not enabled. No licence text is in the service metadata.

## Q1. Which official endpoints respond live, and what do they expose?

### Takeaway
One BMA host works and has all the zoning geometry: `cpudgiapp.bangkok.go.th` (ArcGIS Server 11.5). Most other hosts in the brief were blocked, reset, or did not resolve from India, so their status is "not verified", not "dead". BMA's own site `plan4bangkok.com` works and lists the official 4th Revision draft PDFs.

### Cited Findings

#### Endpoint status table (all probes 2026-12-08 from India, browser User-Agent)
| Endpoint | Result | Meaning |
|---|---|---|
| `https://cpudgiapp.bangkok.go.th/arcgis/rest/services?f=json` | HTTP 200, JSON, ArcGIS 11.5, 25 folders | LIVE, open, no token. [probe file](../../pocs/zoning-probe/official/cpudgiapp_inventory.json) |
| `https://bmagis.bangkok.go.th/arcgis/rest/services?f=json` | TCP reset after connect (curl 35/56), also over http. DNS resolves to 203.155.220.62. WebFetch from another network also got ECONNRESET | Not reachable from here. Cause not known (geo-block or host down). |
| `https://bmaip.bangkok.go.th` | DNS does not resolve | Not reachable / not existing from here |
| `https://bmaplanning.bangkok.go.th` | HTTP 403, Cloudflare "Just a moment" challenge | Behind bot challenge. Page content not read. [probe file](../../pocs/zoning-probe/official/h_bmaplanning.txt) |
| `https://plan4bangkok.com` | HTTP 200, WordPress (Elementor), Apache. Built by consultant Chotichinda Consultants (footer) | LIVE. Information site, no map viewer in the HTML. |
| `https://webportal.bangkok.go.th/cpd`, `https://www.bangkok.go.th` | HTTP 403 Cloudflare challenge | Blocked for curl |
| `https://cpd.bangkok.go.th`, `https://data.bangkok.go.th` | TCP reset | Not reachable from here |
| `https://cpudapp.bangkok.go.th` | HTTP 403 Cloudflare challenge | Blocked. plan4bangkok links its district online-meeting rooms here. |
| `https://citydataportal.bangkok.go.th` | HTTP 200, IIS page with meta refresh to `/cms/home` (portal page loads, 29 KB). No dataset API probed. | Live portal, no zoning data found |
| `https://gdcatalog.go.th/api/3/action/package_search` | HTTP 200 CKAN JSON, `Access-Control-Allow-Origin: *` | Live. No Bangkok zoning geometry in it (see below). [probe file](../../pocs/zoning-probe/official/b_gdcat_q1.json) |
| `https://data.go.th` and `/api/3/action/package_search` | HTTP 403 "Access Denied, your request has been blocked" (Cloudflare) | Blocked for curl |
| `landuse.dpt.go.th`, `gis.dpt.go.th` (guessed names) | DNS does not resolve | These host names probably do not exist. No DPT GIS endpoint found. |

#### The working BMA ArcGIS server (`cpudgiapp.bangkok.go.th`)
- Pointer to this host came from a search hit: a data.go.th dataset "BDCTL_POLYGON" lists `https://cpudgiapp.bangkok.go.th/arcgis/rest/services/GI_Platform/BMAGI_Planing/MapServer/2` (secondary pointer, labelled land-use data, released 2022-08-31, licence not specified) — [dev.data.go.th BDCTL_POLYGON (search listing only; page could not be opened, certificate error)](https://dev.data.go.th/en/dataset/bdctl_polygon). I then verified the host live.
- Server root lists 25 folders, including `GI_Platform`, `Plan4BKK`, `ROAD`, `Basemap_Service`, `EXTERNAL`, `Thematic`, `Community`, `BMA_Property`, `BMA_Parcel`, `DOL`, `BMA3D`, `HID`, `KPI2567`, `PM25`, `RISK`, `Taxmap`, `Utilities` — [root JSON](https://cpudgiapp.bangkok.go.th/arcgis/rest/services?f=json), [full walk](../../pocs/zoning-probe/official/cpudgiapp_inventory.json).
- `GET /arcgis/rest/info?f=json` shows ArcGIS 11.5.0, token security available but the planning layers answer without a token — [info](https://cpudgiapp.bangkok.go.th/arcgis/rest/info?f=json).
- Zoning-relevant services found (layer IDs verified; counts from `returnCountOnly`):

| Service (MapServer) | What it is | Zoning layers (id: name, geometry, count) |
|---|---|---|
| `GI_Platform/BMAGI_Planing` ("กฎหมายผังเมือง") | 2013 plan, legal layers. Source SR EPSG:32647 | 1: land-use plan, polygon, 607. 2: building-control ordinances, polygon. 4: transport plan lines, 136. 5: transport plan areas, polygon, 136. 7: open-space areas (ล.๑ ล.๔ ล.๕ ล.๖), polygon, 129. 8: open-space lines (ล.๒ ล.๓), 79. 10-12: utility and drainage projects |
| `GI_Platform/BMAGI_Planing_2024` | Same layers as above, copy (land-use also 607, transport area 136) | 1, 4, 7, 8, 10-11 |
| `Plan4BKK/ร่างผังเมืองรวมกรุงเทพมหานคร_ปิดประกาศ90วัน_20260818` | 4th Revision draft as put on 90-day display (name carries date 2026-08-18). Layers 0-99, 7 groups | 7: land-use plan, polygon, 4,653. 13: ลน. open space polygon, 365. 14: ลถ. roadside open space, 101. 15: ลม. river/canal open space, 47. 22-24: roads (24 = by right-of-way width, polygon, 96). 20: mass transit lines, 34. 99: conservation zones, 12. 65: rivers, 224. 89: low-lying areas, 225. Flood return-period layers 91-93 |
| `Plan4BKK/Comprehensiveplan4_15day` | Earlier 15-day display version of the draft (2024-25 version, with ล.๑ ล.๒ ล.๓ naming) | 1: land-use plan, polygon, 9,635. 27: ล.๑ 324. 25: ล.๒ 82. 26: ล.๓ 36. 5-7: transport lines/areas (366 / 148 / 148) |
| `Plan4BKK/ร่างฉบับความเห็นกรมโยธาฯ` | Draft with comments by DPT ("ความเห็นกรมโยธาฯ") | 1: land-use, polygon, 3,743. 0: transport lines, 106 |
| `BMACPUDCDC/การใช้ประโยชน์ที่ดินระดับ1` | Existing land use (survey), not zoning | 5: land_use_lv1, polygon, 11,179 |
| `ROAD/ROAD_BMA` | Existing roads (BMA, district, other agencies) | 0-2 |
| `BMAIndexIndian1975Map` | Map-sheet index in EPSG:24047 (Indian 1975) | 1 layer |
| `Basemap_Service/*`, `EXTERNAL/Basemap_2564_Public` | BMA basemaps (roads, canals, buildings, boundaries) EPSG:32647 / 102100 | 13-20 layers |

- Sources: the layer lists are in [cpudgiapp_plan_services.json](../../pocs/zoning-probe/official/cpudgiapp_plan_services.json); layer schemas are in the `layerinfo_*.json` files in the same folder.
- `plan4bangkok.com` official 90-day page states the dates of public display and the publishing channels: "ตั้งแต่วันที่ 10 สิงหาคม 2569 จนถึงวันที่ 9 พฤศจิกายน 2569", shown at City Hall, the BMA City Planning dept, 50 district offices, DPT, and "on the websites bmaplanning.bangkok.go.th and plan4bangkok.com" — [plan4bangkok.com/process](https://plan4bangkok.com/process/), [probe file](../../pocs/zoning-probe/official/b_p4b_process.html). So the 10 Aug to 9 Nov 2026 window in the brief is confirmed by the primary source.
- `gdcatalog.go.th` (CKAN, 24,352 hits for a loose "ผังเมือง" query): exact-phrase search "ผังเมืองรวม" gives 16 datasets, all provincial CSV/PDF/XLSX lists (Ayutthaya, Saraburi, Lopburi ...) and DPT's "รายชื่อผังเมืองที่ประกาศบังคับใช้" (CSV/XLSX, licence "Open Data Common"). No Bangkok zone polygons. Queries "ผังเมืองรวมกรุงเทพมหานคร" and Thai phrase queries with spaces returned HTTP 500 — [CKAN search](https://gdcatalog.go.th/api/3/action/package_search?q=%22%E0%B8%9C%E0%B8%B1%E0%B8%87%E0%B9%80%E0%B8%A1%E0%B8%B7%E0%B8%AD%E0%B8%87%E0%B8%A3%E0%B8%A7%E0%B8%A1%22), [probe file](../../pocs/zoning-probe/official/b_gdcat_q3.json).
- Status of the plans (secondary sources): Thai Public Policy Watch says the draft was displayed 10 Aug–9 Nov 2026, planned road lines fell from 148 to 96, and the plan is expected to take effect in late 2570 BE (about late 2027), after petitions, committee review, Bangkok Council and Royal Gazette publication — [policywatch.thaipbs.or.th](https://policywatch.thaipbs.or.th/article/agriculture-68). A web-search summary said the provincial committee approved the draft on 9 April 2026 and that BMA extended the notice period by amended notices; WebFetch of the same article did not show any extension, so the extension claim is unconfirmed.

### Inferences
- The brief's list of hosts is partly out of date or geo-fenced. `cpudgiapp` (not `bmagis`) is the working data host. A Thai-IP probe may show more (bmagis, data.bangkok.go.th, bmaplanning viewer).
- The 15-day layer set and the 90-day layer set have different zone schemes (see Q2), so a tool must pick one version and label it.
- Mixed host naming (`cpudgiapp` in `GI_Platform` for 2013, `Plan4BKK` folder for the draft) strongly suggests that plan4bangkok.com and bmaplanning.bangkok.go.th web viewers read from this same server. This is not verified (viewer JS could not be read; bmaplanning is behind Cloudflare, plan4bangkok.com has no viewer in its HTML).

### Gaps
- `bmagis.bangkok.go.th`, `data.bangkok.go.th`, `cpd.bangkok.go.th` reset the connection; `bmaip.bangkok.go.th` has no DNS. Need a probe from a Thai IP to say if they are down or geo-blocked.
- `bmaplanning.bangkok.go.th` viewer JS not inspected (Cloudflare challenge). The network calls the public viewer makes are therefore unknown.
- No DPT (กรมโยธาธิการและผังเมือง) GIS/WMS endpoint found. Searches for DPT ArcGIS/WMS returned only news and papers. Guessed host names did not resolve.
- `data.go.th` CKAN API blocked for curl, so Bangkok-specific records there (e.g., BDCTL_POLYGON) were not read directly.
- `citydataportal.bangkok.go.th`: only the front page loaded; its dataset list was not walked.

## Q2. Can zone polygons with zone codes be downloaded? (query results, counts, sample features)

### Takeaway
Yes. All three land-use layers answer `/query` and return GeoJSON in EPSG:4326 (`outSR=4326`) with zone-code attributes. The full 2013 layer (607 polygons) and the full 90-day draft layer (4,653 polygons) were downloaded in full, in a few calls, with no login. Important: the 2013 scheme and the 4th Revision scheme use different zone codes.

### Cited Findings
- Query used (2013 land use): `https://cpudgiapp.bangkok.go.th/arcgis/rest/services/GI_Platform/BMAGI_Planing/MapServer/1/query?where=1%3D1&outFields=*&f=geojson&outSR=4326&resultRecordCount=3` returned HTTP 200, `application/geo+json`. Layer limits: maxRecordCount 1000, formats JSON/geoJSON/PBF, capabilities "Map,Query,Data" — [layer JSON](https://cpudgiapp.bangkok.go.th/arcgis/rest/services/GI_Platform/BMAGI_Planing/MapServer/1?f=json), [sample](../../pocs/zoning-probe/official/sample_lu2013.geojson).

#### 2013 plan, land use (GI_Platform/BMAGI_Planing/MapServer/1)
- CRS: source EPSG:32647 (WGS 84 / UTM 47N). Extent x 643,529–709,558 and y 1,491,241–1,543,361 m. Count 607. 596 Polygon + 11 MultiPolygon. Full download in 2 calls (`OBJECTID>=lo AND OBJECTID<lo+400`).
- Fields: `LUP_ZONE` (zone code, Thai numerals, display field), `LUP_SUBZON` (block number, e.g. ก.๔-๓๔), `LUP_USE` (numeric land-use code), `LUP_FAR`, `LUP_OSR`, `LUP_F_SETB`/`S_SETB`/`R_SETB` (setbacks), `LUP_MIN_LO` (min plot size), `LUP_MAX_HE` (max height), `LUP_COLOUR` (colour name), `LUP_DEST` (land-use class name), `LAW_URL`, `TABLE_URL` (Google Drive PDFs), `LUP_ID`.
- Sample feature properties: `{"LUP_USE":8600,"LUP_ZONE":"ก.๕","LUP_SUBZON":"ก.๕-๑๓","LUP_FAR":1,"LUP_OSR":40,"LUP_F_SETB":2,"LUP_S_SETB":1,"LUP_R_SETB":2,"LUP_COLOUR":"เขตสีเขียว","LUP_DEST":"ที่ดินประเภทชนบทและเกษตรกรรม",...}`.
- Zone codes present in the 607 polygons (count): ก.๑ 16, ก.๒ 13, ก.๓ 2, ก.๔ 38, ก.๕ 13, พ.๑ 20, พ.๒ 5, พ.๓ 44, พ.๔ 5, พ.๕ 7, ย.๑ 4, ย.๒ 17, ย.๓ 70, ย.๔ 40, ย.๕ 37, ย.๖ 48, ย.๗ 30, ย.๘ 27, ย.๙ 31, ย.๑๐ 13, ศ.๑ 6, ศ.๒ 1, ส. 74, อ.๑ 6, อ.๒ 6, อ.๓ 1, ทหาร 25 (military), ขาว 8 (white, "others"). So ย.1–ย.10, พ.1–พ.5, อ.1–อ.3, ก.1–ก.5, ศ.1–2 and ส. all exist.
- The plan polygons are zone blocks (not parcels): 607 blocks for the whole city. Roads and water are not coloured polygons here.
- Check against the legal FAR/OSR table in `notes/research/01-bangkok-city-plan.md`: 496 of 500 checked polygons match. 4 differ: ศ.๒ OSR 75 (law 7.5), ย.๙ FAR 6/OSR 5 (law 7/4.5), พ.๓ FAR 8/OSR 4 twice (law 7/4.5). Could be data errors or sub-zone rules; not verified. Use the law table for FAR/OSR and the layer only for geometry and code.

#### 2013 plan, open space and transport
- Open-space areas layer 7: 129 polygons; `OSPA_TYPE` values ล.๑, ล.๔, ล.๕, ล.๖; fields `OSPA_DESCT`, `OPSA_CODE` (e.g. ล.๑-๕๖), `OSPA_NAME` (e.g. "สวนรมณีนาถ ..."). Open-space lines layer 8: 79 lines; `OSPL_TYPE` ล.๒ (roadside) and ล.๓ (river/canal side). So ล.๑ and ล.๒ from the brief are both present, as areas and as lines — [sample](../../pocs/zoning-probe/official/sample_2013_openspace_area.geojson), [lines](../../pocs/zoning-probe/official/sample_2013_openspace_line.geojson).
- Transport plan, lines layer 4 (136) and area layer 5 (136): fields `TPL_CODE` (road type letter ก ข ค ง จ ฉ ช), `TPL_NAME` (e.g. ค๒), `TPL_WIDTH` (right-of-way m; values 12, 16, 20, 30, 40, 50, 60), `TPL_COLOUR`, length. So planned road widths are available as an attribute — [sample](../../pocs/zoning-probe/official/sample_2013_transport_line.geojson).

#### 4th Revision draft, 90-day display version (Plan4BKK/ร่างผังเมืองรวม...ปิดประกาศ90วัน_20260818/MapServer)
- Service output SR is EPSG:102100 (Web Mercator) but each layer's source SR is EPSG:32647; `outSR=4326` works. This service says "Pagination is not supported", so `resultRecordCount` fails; use `where=FID>=a AND FID<b` slices. maxRecordCount 2000.
- Land-use layer 7: count 4,653 (4,085 Polygon, 568 MultiPolygon), full download done (5 calls). Fields: `LP_DESCRIP` (class name), `GROUP_BLOC` (zone code, ASCII digits), `BLOCK_CODE` (block, e.g. ก.1-21; blank for roads and water), `DISTRICT_N` (district name), `SQ_KM`, `Rai`, `FAR`, `OSR`, `ข้อกำหนด` (link to PDF rule on Google Drive).
- Sample feature: `{"FID":1,"LP_DESCRIP":"ชนบทและเกษตรกรรม","GROUP_BLOC":"ก.1","BLOCK_CODE":"ก.1-21","DISTRICT_N":"บางขุนเทียน","SQ_KM":3.88,"Rai":2425.27,"FAR":1,"OSR":50,"ข้อกำหนด":"https://drive.google.com/file/d/1BBta2NhyMf5fhUHtnRS0tZbpHTq9miDi/view"}` — [sample file](../../pocs/zoning-probe/official/sample_draft90_landuse.geojson).
- Zone codes in the 90-day draft (with FAR/OSR from the attributes): ก.1 (1, 50), ก.2 (1.5, 40), อก. (0.5, 125; "conservation rural and agricultural"), ย.1–ย.5 low density, ย.6–ย.10 medium, ย.11–ย.15 high (FAR 1 up to 8), พ.1–พ.8 (FAR 3 up to 10), อ.1–อ.3, ส. (institutional), ทห. (royal and military), ขก. (special economic promotion), plus non-zone classes ถนน, ถนนเดิมขยาย, ถนนโครงการ, ทางรถไฟ, น้ำ (roads, widened roads, project roads, railway, water). So the draft has ย.1–15, พ.1–8 and no ศ. and no ก.3–5. Area by `GROUP_BLOC` (sum of `SQ_KM`) is in the downloaded file; e.g. ก.1 221 km2, ก.2 246 km2, อก. 47 km2.
- 15-day draft layer (Comprehensiveplan4_15day/1): 9,635 polygons, fields `LP_DESCRIP`, `DES_NEW` (zone code in Thai numerals), `LUP_CODE`, `FAR`, `OSR`, `LINK`. Same ย.๑–ย.๑๕, พ.๑–พ.๘ scheme, but only ก.๑–ก.๓ and different block splits (so it is an older/fragmented version) — [sample](../../pocs/zoning-probe/official/sample_draft15_landuse.geojson).
- Draft open space (90-day): layer 13 ลน. (365 polygons; `MainCode`, `Code_NO` e.g. ลน.-135, `Name`, `AreaRai`), layer 14 ลถ. roadside (101), layer 15 ลม. river/canal (47). The 90-day draft renames the old ล.๑/ล.๒/ล.๓ to ลน./ลถ./ลม. (15-day draft still uses ล.๑/๒/๓) — [sample](../../pocs/zoning-probe/official/sample_draft90_openspace_ln.geojson).
- Draft roads (90-day): layer 24, polygon, 96 features (matches the "96 road lines" figure in the press); fields `Name`, `ประเภทถนน`, `RideofWay` (m), `ProjType`, `ข้อกำหนด` — [sample](../../pocs/zoning-probe/official/sample_draft90_roads_width.geojson). Layer 23 has 242 lines classified by road type.
- Other formats on the layers: ArcGIS `export` (image) works: HTTP 200 `image/png` 26 KB for a 512 px tile of 2013 land use — [export sample](../../pocs/zoning-probe/official/export_sample.png). PBF is also listed. `WMSServer` and `WFSServer` GetCapabilities at `/arcgis/services/.../MapServer/WMSServer` returned HTTP 400 (not enabled). There is no tile cache for planning layers (only the basemap services have `_TILE`).

### Inferences
- A map tool can fetch the whole 2013 zone layer (about 8 MB GeoJSON at full precision for 607 blocks) and the 90-day draft layer (about 10 MB for 4,653 polygons) once, then store them as static files. This avoids live calls to BMA.
- Because the two schemes differ (2013: ย.1–10, พ.1–5, ศ.1–2, ก.1–5; draft: ย.1–15, พ.1–8, ก.1–2, อก., ขก., ทห.), the same code (e.g. ย.5) means different FAR/OSR in each. A tool must key every polygon by (plan version, code).
- The 2013 layer is the legally in-force plan data; the draft is not law until Royal Gazette publication (expected late 2027 per press).

### Gaps
- Whether the 2013 layer geometry equals the legal gazette map exactly (digitising tolerance) is not known. BMA states no accuracy or scale in the service metadata (`copyrightText` and `description` are empty).
- The 2013 layer has 607 blocks. I did not test if it covers all 50 districts completely (extent covers the whole city, 643–710 km easting, 1491–1543 km northing).
- Amendments after 2013 (e.g. the March 2026 targeted amendment in `01-bangkok-city-plan.md`) were not checked in the layer. Service update dates are not exposed.
- `GI_Platform/BMAGI_Planing_2024` could not be told apart from `BMAGI_Planing` beyond equal counts; no diff was run.

## Q3. CORS headers: can a browser app call the BMA service directly?

### Takeaway
Yes. The BMA ArcGIS server echoes any `Origin` back in `Access-Control-Allow-Origin` and answers pre-flight. A browser app on any domain can call `/query` (GET or POST) directly. The fragile part is availability and policy, not CORS.

### Cited Findings
- GET `/GI_Platform/BMAGI_Planing/MapServer/1/query?...f=geojson` with `Origin: https://some-random-app.example` returned `Access-Control-Allow-Origin: https://some-random-app.example`, `Access-Control-Allow-Credentials: true`, `Vary: Origin`, `Cache-Control: must-revalidate,max-age=0,public`, `Server` IIS 10 / ASP.NET — [probe file](../../pocs/zoning-probe/official/h_cpudgiapp_layer2.txt) (same pattern on root and layers). Without an `Origin` header there is no `Access-Control-Allow-Origin` (only `Vary: Origin`).
- OPTIONS pre-flight with `Origin: http://localhost:5173`, request method POST and header `content-type` returned HTTP 200 with `Access-Control-Allow-Methods: GET,HEAD,POST,OPTIONS`, `Access-Control-Allow-Headers: Content-Type, X-Esri-Authorization, Authorization`, `Access-Control-Allow-Origin: http://localhost:5173`, `Access-Control-Allow-Private-Network: true` — [probe file](../../pocs/zoning-probe/official/h_preflight_cpudgiapp.txt). A POST `/query` from localhost origin also returned the CORS header.
- Google Drive file downloads (official PDFs) send `Access-Control-Allow-Origin: *` on the final response (methods GET,HEAD,OPTIONS), after a 303 redirect — [probe file](../../pocs/zoning-probe/official/h_drive_landuse.txt). Credentials false.
- `gdcatalog.go.th` CKAN API: `Access-Control-Allow-Origin: *`, methods POST,PUT,GET,DELETE,OPTIONS — [probe file](../../pocs/zoning-probe/official/h_gdcat_q1.txt).
- Hosts behind Cloudflare challenge (`bmaplanning`, `webportal`, `cpudapp`, `data.go.th`) return HTML challenge pages, so a plain browser `fetch` from another site would fail there. `bmagis`, `data.bangkok.go.th` returned no HTTP response at all.
- No API key or login: planning layers answered without token. `/arcgis/admin` returns 302 (admin is not open) — probe notes in this section.

### Inferences
- Browser-direct use is technically possible today. Reflecting any origin with credentials true is a loose server setting that BMA could tighten at any time. Do not depend on it for a public product.

### Gaps
- Rate limits, bot rules or IP geo-fencing for Thai versus foreign IPs were not tested (single origin in India worked for all `cpudgiapp` calls).
- CORS on `plan4bangkok.com` pages was not tested (not needed; it has no data API).

## Q4. Official PDF maps: downloadable, resolution, coordinate grid?

### Takeaway
The 90-day draft maps are official A1 PDFs that anyone can download from `plan4bangkok.com` (hosted on Google Drive). They are raster scans at 400 ppi (about 9,350 x 13,250 px), scale 1:75,000, with a UTM kilometre grid and lat/long ticks printed in the frame, so they can be georeferenced by hand. They carry no embedded geo-reference. No equivalent official PDF set for the 2013 plan was found.

### Cited Findings
- `plan4bangkok.com/process/` lists 29 PDFs: BMA notice, boundary map (3), land-use map (4), open-space map (5), transport map (6), utilities (7, 8), natural resources (9), water plan (10), conservation zones (11), land-use rules (12), annex tables (13), the "list of items" for each map (14–21), petition forms and a summary table of land-use rules (28) — [plan4bangkok.com/process](https://plan4bangkok.com/process/). The older `plan4bangkok.com/download/` lists the 2023–24 hearing materials (Google Drive folders): district-meeting documents for the 50 districts, 15-day display documents, progress report — [plan4bangkok.com/download](https://plan4bangkok.com/download/).
- Live download test (`https://drive.google.com/uc?export=download&id=<id>`), HTTP 200, no login, no quota page:

| Map | Drive file id | Size | Pages / size | 
|---|---|---|---|
| 3 Boundary of plan area | 1vDmgKSeVD1ffmyiaGvGZ9a-JvW6i19eO | 11.7 MB | 1 page, A1 |
| 4 Land-use plan | 1ZlhSwsH3tJOm3q05ID6xnse64AXE7f_3 | 23.9 MB | 1 page, A1 |
| 5 Open space | 1PL0Txrkn_Gx8Z0CkeUeUSqK4UoH7VeI7 | 16.7 MB | 1 page, A1 |
| 6 Transport | 1EEq2HtCx1JDmLOPrgpFK8SF8FAEIOWV- | 15.7 MB | 1 page, A1 |

- `pdfinfo`: PDF 1.4, page 1684 x 2384 pt (A1, rotated 90), created 2026-07-21 with Acrobat Distiller 11 (Author field "peerapong.h"). `pdfimages -list` shows hundreds of 1472 x ~178 px image strips at 400 ppi (raster, no vector layers, no text layer, no `/VP`, `/LGIDict`, `/Measure` geo-reference keys). So these are print rasters, not GeoPDF — [probe check in this note; files are not stored because of the size limit].
- A rendered view of the land-use PDF shows title "แผนผังกำหนดการใช้ประโยชน์ที่ดินตามที่ได้จำแนกประเภท", "มาตราส่วน 1:75,000" with a 0–6 km scale bar, a coloured legend, a zoom inset of the city centre, a frame with UTM grid numbers (642, 46, 48, 50 ... km, 2 km interval) and geographic ticks such as 100°20', 100°25', 100°35', 100°40', 100°45'. The grid datum is not printed in the part I read.
- Each polygon in the ArcGIS layer carries a link (`ข้อกำหนด` / `LINK` / `LAW_URL`) to a per-zone PDF on Google Drive (rule sheet) — see Q2 samples.
- The BMA 90-day page also embeds Google My Maps (display locations), not zoning geometry — [plan4bangkok.com/process](https://plan4bangkok.com/process/).

### Inferences
- With 400 ppi and 1:75,000, one pixel is about 4.8 m on the ground, so the PDFs are only good as a visual check or a fallback. The vector ArcGIS layers are far better for geometry.
- The PDFs would be useful to verify the layer (draw the grid, compare block shapes).

### Gaps
- Official 2013 plan map sheets (ระวาง) or district maps: not found as downloads. The 2013 maps were published as annex to the Ministerial Regulation in the Royal Gazette (see `notes/research/01-bangkok-city-plan.md`); the gazette page scans were not probed here.
- Datum of the printed UTM grid not confirmed (WGS 84 vs Indian 1975 / EPSG:24047). The only EPSG:24047 resource seen is the `BMAIndexIndian1975Map` index service.
- No per-district 1:25,000 PDFs found for the draft. The district-meeting zips on Drive (50 districts) were listed but not opened.
- Whether the Google Drive links will stay open after the BMA project ends is unknown.

## Q5. Licence and terms for reuse

### Takeaway
No licence or terms are written in any of the BMA ArcGIS services or on the plan4bangkok pages I read. Thai government open-data portals use the DGA "Open Government License - Thailand"/"Open Data Common" labels, but the BMA zoning layers are not in those catalogues, so those labels do not clearly cover them. I could not read the licence text itself (blocked).

### Cited Findings
- ArcGIS services: `copyrightText` empty, `description` empty, `documentInfo` empty on `BMAGI_Planing` — [service JSON](https://cpudgiapp.bangkok.go.th/arcgis/rest/services/GI_Platform/BMAGI_Planing/MapServer?f=json). `plan4bangkok.com` footer states "Copyright 2024, All Right Reserved Chotichinda Consultants Co., Ltd." (the BMA consultant) — [plan4bangkok.com](https://plan4bangkok.com/process/).
- The data.go.th dataset "BDCTL_POLYGON" (building-control polygon layer on the same server) has "no licence specified" per the search listing — [dev.data.go.th](https://dev.data.go.th/en/dataset/bdctl_polygon) (could not open page; listing was read through a search tool).
- DGA's published guideline for data.go.th contains a licence section and an appendix named "Open Government License - Thailand"; DGA "Conditions for Use of the Open Government Data Portal" (April 2021) governs use of portal data — [DGA guideline (PDF)](https://www.dga.or.th/wp-content/uploads/2021/02/แนวปฏิบัติและมาตรฐานเชิงเทคนิค.pdf), [Conditions for Use (PDF)](https://data.go.th/uploads/page_images/2021-04-30-061647.317473Conditions-for-Use-of--Open-Government-Data-PortalEN28042021.pdf). Both URLs returned HTTP 403 to curl and WebFetch, so I did not read the clauses. Existence only comes from search-result summaries.
- Licence labels seen in gdcatalog metadata: "Open Data Common" (DPT list of enforced plans, many provincial sets), "Creative Commons Attributions", "License not specified" — [probe file](../../pocs/zoning-probe/official/b_gdcat_q1.json), `gdpublish-dpt-01-01` record.
- The legal side of the plan itself (zone rules are law) is in `E:/Projects/generalistMachines/notes/research/01-bangkok-city-plan.md`; Thai government works of law (regulations) are generally not subject to copyright under the Copyright Act (not verified here).

### Inferences
- Safe reading today: the geometry is public by BMA's own choice (published for the 90-day display and open to anonymous queries), but no licence grants reuse rights. A tool should show attribution to "สำนักการวางผังและพัฒนาเมือง กรุงเทพมหานคร" and the plan version, store data as a static copy only if BMA agrees, and keep a link to the source.
- Because Google Drive and a bot-protected viewer host the "official" files, BMA seems to treat them as display, not as a formal dataset.

### Gaps
- Actual text of the DGA Open Government License - Thailand and of BMA's data terms (blocked, 403). Needs a manual read from a browser or a Thai IP.
- Whether BMA allows bulk copy or redistribution of the ArcGIS layers: no statement found. The earlier note says bulk requests go to `cpudgis@bangkok.go.th` (secondary, from `basemap_and_search.md`, not re-verified).
- Terms of use for `plan4bangkok.com` content: no terms page found.

## Appendix. Re-run recipes (no key, no login)

Base: `https://cpudgiapp.bangkok.go.th/arcgis/rest/services`. URL-encode Thai folder names.
- 2013 land use full: `GI_Platform/BMAGI_Planing/MapServer/1/query?where=OBJECTID>=0 AND OBJECTID<1000&outFields=*&f=geojson&outSR=4326` (607 features, one call is enough).
- 2013 open space: `.../MapServer/7` (areas) and `/8` (lines). 2013 transport: `/4` (lines), `/5` (areas).
- 90-day draft land use: `Plan4BKK/ร่างผังเมืองรวมกรุงเทพมหานคร_ปิดประกาศ90วัน_20260818/MapServer/7/query?where=FID>=0 AND FID<2000&outFields=*&f=geojson&outSR=4326`, repeat with FID slices (4,653 features; no `resultRecordCount`).
- 15-day draft land use: `Plan4BKK/Comprehensiveplan4_15day/MapServer/1` (9,635 features, slice by OBJECTID, 1000 per call).
- Image: `.../MapServer/export?bbox=...&bboxSR=32647&imageSR=32647&size=512,512&layers=show:1&format=png32&transparent=true&f=image`.
