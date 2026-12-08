# Non-official digital copies of Bangkok Comprehensive Plan zoning geometry

Scope: community, academic, commercial and NGO copies of ผังเมืองรวมกรุงเทพมหานคร zoning polygons (2013 plan, 2026 4th-revision draft). Date of research: 2026-12-08. Saved samples: `E:/Projects/generalistMachines/pocs/zoning-probe/community/data/`. Scripts: `E:/Projects/generalistMachines/pocs/zoning-probe/community/scripts/`.

Labels used: **official** = published by BMA/DPT on a government domain. **secondary** = a copy or re-publication that names the official source. **unofficial** = no link to an official source, or unrelated to zoning.

Headline result: I found **no independent community vector dataset** of Bangkok zoning polygons (no Kaggle, HDX, Open Development Mekong, Felt, uMap, My Maps, or university data release). Every vector copy I found is a re-download of the BMA ArcGIS service. The only non-BMA "digital copy" that covers the whole city is a **raster picture** of the plan on ArcGIS Online.

## 1. Which non-official datasets exist (GitHub, ArcGIS Online, HDX, Kaggle, theses, Felt/uMap/My Maps)?

### Takeaway
No standalone community or academic zoning-polygon dataset exists that I could find. The usable "community" sources are (a) a whole-city raster of the 2013 plan and of the 4th-revision draft on ArcGIS Online, and (b) small GeoJSON extracts that people pulled from the BMA ArcGIS REST service. Both are secondary copies of official data, not independent digitisations.

### Cited Findings

**ArcGIS Online (AGOL) – searched with English and Thai terms**
- AGOL REST search for "ผังเมืองรวมกรุงเทพมหานคร" returns 5 items; four belong to one user, `newkns`: a Media Layer "ผังเมืองรวมกรุงเทพมหานคร 2556 (ปัจจุบัน)", a Group Layer, a Web Map "ร่างผังเมืองรวมกรุงเทพมหานคร", and a Swipe web app. Search query used: `https://www.arcgis.com/sharing/rest/search?q=ผังเมืองรวมกรุงเทพมหานคร&f=json`. — [AGOL search](https://www.arcgis.com/sharing/rest/search?q=%E0%B8%9C%E0%B8%B1%E0%B8%87%E0%B9%80%E0%B8%A1%E0%B8%B7%E0%B8%AD%E0%B8%87%E0%B8%A3%E0%B8%A7%E0%B8%A1%E0%B8%81%E0%B8%A3%E0%B8%B8%E0%B8%87%E0%B9%80%E0%B8%97%E0%B8%9E%E0%B8%A1%E0%B8%AB%E0%B8%B2%E0%B8%99%E0%B8%84%E0%B8%A3&f=json)
- The `newkns` items are **raster images**, not vectors. The Media Layer item (id d89e41cd01c7417e9add3180b650611a) holds one JPEG of 5617 x 3973 px with a 4-corner affine georeference in Web Mercator (EPSG:3857). Pixel size is 16.28 m x 16.17 m in Web Mercator, about 15.7-15.8 m on the ground at lat 13.75. The layer was created 2023-12 and last modified 2024-05-20. — [Item data](https://www.arcgis.com/sharing/rest/content/items/d89e41cd01c7417e9add3180b650611a/data?f=json)
- The web map (id d364c7cb147c4e30b56899ef1ffc9b0b, 4,658 views) holds two JPEG media layers: the "2556 (ปัจจุบัน)" plan (5617 x 3973 px) and "ร่างผังเมืองรวมกรุงเทพมหานคร (ปรับปรุงครั้งที่ 4)" (3973 x 2806 px, ~23.8 m px in Web Mercator). Created and last modified 2023-12-23. Its description credits the BMA draft-checking site `cpudapp.bangkok.go.th/cityplandraft4` and the BMA CPUD page for the 2556 plan as the map sources. — [Web map item](https://www.arcgis.com/sharing/rest/content/items/d364c7cb147c4e30b56899ef1ffc9b0b?f=json) · [Web map data](https://www.arcgis.com/sharing/rest/content/items/d364c7cb147c4e30b56899ef1ffc9b0b/data?f=json)
- Swipe app (id 52a7f75c756343bb98c47ea46cd8cc60, 5,155 views) compares the 2556 plan and the draft. — [App item](https://www.arcgis.com/sharing/rest/content/items/52a7f75c756343bb98c47ea46cd8cc60?f=json)
- I downloaded both JPEGs (5.4 MB and 3.4 MB). The 2556 image is the printed BMA sheet "แผนผังกำหนดการใช้ประโยชน์ที่ดินตามที่ได้จำแนกประเภทท้ายกฎกระทรวง ... พ.ศ. ๒๕๕๖" with title, legend, signatures and a scale bar, so the 4-corner georeference stretches the whole sheet, not only the map frame. Saved to `data/newkns_raster/`. (My own look at the image.)
- User `HtetS_igc` has items called "BKK_2026_District_5 Zones" and "BKK_district_5 Zones". These group Bangkok's 50 districts into five study groups, using the layer `TH_Bangkok_District`; they are **not** land-use zoning. Created 2026-03-30. — [Web map](https://www.arcgis.com/sharing/rest/content/items/6a19ae5ee749451487f4718364b73d46/data?f=json)
- Other AGOL hits for "bangkok landuse" are land-cover/land-use change studies (user `vrajeshc` "Bangkok Land Classification", `kannika_arts` "Land Use Change in Bangkok", Chula GIS student items). They are remote-sensing classifications, not plan zoning. — [AGOL search "bangkok landuse"](https://www.arcgis.com/sharing/rest/search?q=bangkok%20landuse&f=json)
- Searches for "ผังเมือง" return plan layers for other provinces (Phitsanulok, Chonburi, Songkhla, Ayutthaya etc.), not Bangkok. — [AGOL search "ผังเมือง"](https://www.arcgis.com/sharing/rest/search?q=%E0%B8%9C%E0%B8%B1%E0%B8%87%E0%B9%80%E0%B8%A1%E0%B8%B7%E0%B8%AD%E0%B8%87&f=json)

**GitHub**
- `gh search repos` for "bangkok zoning", "bangkok land use", "thailand zoning", "ผังเมือง" returns only recent (Nov-Dec 2026) repos that look like other candidates' work for the same General Machines take-home (e.g. `ishu86/bangkok-zoning-3d`, `damaru/bangkok-zoning-envelope`, `SparshSunilNaik/general-machines-assignment`). Plus `BumiAtlas/thailand-land-zoning-mcp` (repo has only a `server.json`, no data in the tree). — [ishu86/bangkok-zoning-3d](https://github.com/ishu86/bangkok-zoning-3d) · [BumiAtlas/thailand-land-zoning-mcp](https://github.com/BumiAtlas/thailand-land-zoning-mcp)
- Code search for the BMA field names `LUP_ZONE`, `LUP_SUBZON`, `BMAGI_Planing`, `ข้อมูลผังเมือง_2556` hits about 12 such repos. All of them read the BMA ArcGIS REST services at `cpudgiapp.bangkok.go.th` or `cpudgiportal.bangkok.go.th`. — e.g. [SOURCES.md of ishu86](https://github.com/ishu86/bangkok-zoning-3d/blob/main/docs/SOURCES.md), [zoning-2556.source.json of beastgotfried](https://github.com/beastgotfried/generalbangkok/blob/main/data/sites/bang-rak/zoning-2556.source.json), [manifest.json of SparshSunilNaik](https://github.com/SparshSunilNaik/general-machines-assignment/blob/main/public/data/manifest.json)
- Repos with committed zoning geometry that I checked: `ishu86/bangkok-zoning-3d` (`public/data/y8-zones-2556.geojson`, 197 KB), `SparshSunilNaik/general-machines-assignment` (`public/data/zoning.geojson`, 61 KB), `beastgotfried/generalbangkok` (3 clipped features for Silom), `lokeshrana9999/bkk-feasibility` (ย.9 polygons built by `pipeline/01_zones.py`), `starkAhmed43/bangkok-buildable` (`public/data/cells/*.json`). No repo had a complete whole-city copy that I could confirm.
- Awesome lists: `awesome-thai-gis` lists only land use/land cover rasters (last updated 2017), a Bangkok bus Google My Maps, `bangkokgis.com` (shapefile download page, unreachable from here) and a Plannisa Bangkok page (site deleted, HTTP 410). `OpenGISData-Thailand` has province/district/sub-district boundaries only. — [awesome-thai-gis](https://github.com/pnphannisa/awesome-thai-gis) · [OpenGISData-Thailand](https://github.com/chingchai/OpenGISData-Thailand)

**HDX / Open Development Mekong / data.go.th / Kaggle / Felt / uMap / My Maps**
- HDX CKAN `package_search` for "bangkok zoning" gives 0 results; "bangkok land use" gives national land-use sets of other countries and a Bangkok flood proxy map, no zoning. Thai-language queries give 0. — [HDX API query](https://data.humdata.org/api/3/action/package_search?q=bangkok%20zoning)
- Open Development Mekong (`data.opendevelopmentmekong.net`) for "ผังเมืองรวม" gives 91 hits, but these are laws and documents (Town Planning Acts 2518/2535/2558, essays), not geodata. — [ODM API query](https://data.opendevelopmentmekong.net/api/3/action/package_search?q=%E0%B8%9C%E0%B8%B1%E0%B8%87%E0%B9%80%E0%B8%A1%E0%B8%B7%E0%B8%AD%E0%B8%87%E0%B8%A3%E0%B8%A7%E0%B8%A1)
- data.go.th returns HTTP 403 to my API and fetch calls (and `dev.data.go.th` has a certificate mismatch), so I could not query it directly. A search engine result lists `BDCTL_POLYGON` as a BMA dataset (published 2022-08-31, UTM 47N) that points at `BMAGI_Planing` layer 2; that is the **official** service, not a community copy. — [dev.data.go.th BDCTL_POLYGON (search result only)](https://dev.data.go.th/en/dataset/bdctl_polygon)
- Web searches for Kaggle, Felt, uMap and Google My Maps with Bangkok zoning returned nothing relevant. This is "not found", not proof of absence. — web search, 2026-12-08
- A Mendeley Data set (Mahasarakham University, CC BY 4.0, 2026-07-27) has 4,960 records of Bangkok land-price data with "regulation" attributes. It is tabular, with no confirmed polygons. — [Mendeley Data](https://data.mendeley.com/datasets/5j7ydmv66k/1)
- Historical academic/NGO GIS: a JICA report lists a "Land Use Zoning (designated by DTCP, 1992)" GIS layer; Lincoln Institute/Stanford sets on UT Austin geodata are 1990 boundaries or built-up area, not current zoning. Old and not the 2013 plan. — [JICA report](https://openjicareport.jica.go.jp/pdf/11380490_03.pdf) · [UT geodata](https://geodata.lib.utexas.edu/catalog/stanford-gg563bc8752/metadata)
- Commercial: `vectormap.net` sells Bangkok "city plan" and street-map vectors (PDF/Illustrator, $53-$87). These are street maps; the page names no zoning layer and no source. — [vectormap.net](https://vectormap.net/product-tag/urban-plan-bangkok-thailand/)

### Inferences
- The only whole-city, non-BMA-hosted copy is the `newkns` JPEG pair. It cannot give polygons, zone codes or sub-zone FAR/OSR values without re-digitising (colour classification of a 16 m/px raster would mix sub-zones that share a colour).
- The GitHub GeoJSON files are valid for sampling and for checking the attribute schema, but they add no information that the BMA service lacks.
- Academic Bangkok land-use GIS (Chula, KMITL, Thammasat etc.) is mostly Landsat classification or Land Development Department land use, not plan zoning. I found no thesis dataset that publishes plan polygons.

### Gaps
- Chula ETD, Thammasat, KMUTT and AIT thesis repositories could not be searched deeply; theses may cite BMA data obtained by request, but I did not find a downloadable file.
- Kaggle search needs a login; only web-search evidence is available.
- `bangkokgis.com` shapefile download page was unreachable; its content is unknown.
- I did not query the official BMA service for feature count or coverage (out of scope for this note, and one attempt that skipped TLS verification was blocked, so I did not retry).

## 2. Which Thai real-estate sites show a zoning overlay, and where do they get the data?

### Takeaway
I found no Thai real-estate portal (DDproperty, PropertyHub, Baania, Livinginsider, Nestopa, Terra BKK) that shows a Bangkok zoning-polygon overlay. Portals publish explainer articles on zone colours only. The overlay tools that exist are government ones.

### Cited Findings
- DDproperty has a published explainer on the draft plan's zone colours and land-use meaning, but search results show no map overlay. — [Brand Buffet on DDproperty](https://www.brandbuffet.in.th/2024/01/ddproperty-bangkok-city-plan/)
- Nestopa pages show listings with a map and nearby places; nothing about zoning layers appears in search results. — [Nestopa listing page](https://nestopa.com/th-en/for-sale/nakhon-ratchasima/mueang-nakhon-ratchasima/nong-chabok/land)
- Thai press describes the Department of Lands app **LandsMaps** as linking parcel lookups with city-plan land-use checks nationwide (news from 2020; the app started in 2016). This is government, not community. — [Thansettakij](https://www.thansettakij.com/real-estate/432120)
- The FazWaz, Livinginsider and CondoMaps results are listing/price/condo-register apps. None mentions zoning. — [Bangkok Post](https://www.bangkokpost.com/business/2165847/new-app-an-asset-for-analysis)
- Candidate projects on GitHub that do show zoning layers (e.g. `ishu86/bangkok-zoning-3d`) call the BMA service directly and say so in their docs. — [SOURCES.md](https://github.com/ishu86/bangkok-zoning-3d/blob/main/docs/SOURCES.md)
- One candidate repo mentions a cross-check against "BaanScope", which aggregates off-plan projects by use class, FAR and OSR and publishes no polygons. — [zoning-2556.source.json](https://github.com/beastgotfried/generalbangkok/blob/main/data/sites/bang-rak/zoning-2556.source.json)

### Inferences
- If a portal does have an overlay, it is likely loaded behind a map widget that my searches did not index. I did not inspect page source or network JSON for any portal.
- Given that the BMA REST service sends permissive CORS headers (a candidate repo reports it echoes any Origin; not verified by me), any site can overlay it without a copy.

### Gaps
- No network-level inspection of DDproperty, PropertyHub, Baania, Livinginsider, Terra BKK or Nestopa was done, so I cannot name tile or feature endpoints for them.
- Claim that BMA CORS echoes any Origin comes from [starkAhmed43 note](https://github.com/starkAhmed43/bangkok-buildable/blob/main/research/bma-zoning-service.md); I did not verify it.

## 3. Quality of the downloadable samples (features, fields, zone codes, CRS, bbox, OSM alignment)

### Takeaway
The GeoJSON copies carry the official BMA attribute schema and align with OSM major roads to a median of about 3-8 m where a zone boundary follows a road. They are small extracts (22 and 27 features) and are not a complete 50-district dataset. The `newkns` raster has about 16 m pixels and an unverified, sheet-wide georeference, so it is unfit for parcel-level work.

### Cited Findings

**Sample A: `y8-zones-2556.geojson` (secondary copy; from `ishu86/bangkok-zoning-3d`)** — [file](https://github.com/ishu86/bangkok-zoning-3d/blob/main/public/data/y8-zones-2556.geojson); saved to `data/github_search/ishu86/`
- 27 features (24 Polygon, 3 MultiPolygon). CRS: no `crs` member, so GeoJSON default WGS84 (the source query asked `outSR=4326`). Bbox 100.4712, 13.6705 to 100.5644, 13.8355.
- Fields: LUP_USE, LUP_ZONE, LUP_SUBZON, LUP_FAR, LUP_OSR, LUP_F_SETB, LUP_S_SETB, LUP_R_SETB, LUP_MIN_LO, LUP_MAX_HE, LUP_COLOUR, LUP_DEST, LAW_URL, TABLE_URL, SHAPE.AREA, SHAPE.LEN, OBJECTID, LUP_ID.
- Values: LUP_USE = 1130; LUP_ZONE = `ย.๘` (Thai digit) on all 27; LUP_SUBZON `ย.๘-๒๖` etc. (26 unique); FAR 6; OSR 5; LUP_COLOUR `เขตสีน้ำตาล`; LUP_DEST `ที่ดินประเภทที่อยู่อาศัยหนาแน่นมาก`.
- Setback, minimum-lot and max-height fields (LUP_F_SETB, LUP_S_SETB, LUP_R_SETB, LUP_MIN_LO, LUP_MAX_HE) are `0` on every feature, so they are not populated (as seen in this copy).
- The source query in the repo's SOURCES.md filters only on `LUP_ZONE`, with no geometry filter, so these 27 polygons are the whole-city set for ย.8 at the time of download (inference; the download date is not recorded in the file).
- Note: this file writes the zone code with Thai digits (`ย.๘`) while Sample B writes `ย.10`, `พ.5` with Arabic digits. A parser must normalise both.

**Sample B: `zoning.geojson` (secondary copy; from `SparshSunilNaik/general-machines-assignment`)** — [file](https://github.com/SparshSunilNaik/general-machines-assignment/blob/main/public/data/zoning.geojson); saved to `data/github_search/sparsh/`
- 22 Polygon features, WGS84, bbox 100.5126, 13.7100 to 100.6008, 13.7550 (a clip of central Bangkok: Rama IV to Sukhumvit area). Fetched 2026-12-02 from `BMAGI_Planing/MapServer/1/query` per its manifest.
- Fields were renamed by the author (`plan`, `zone`, `subzone`, `far`, `osrPct`, `colour`), so the BMA schema is not preserved.
- Zone codes seen: พ.3, พ.5, ย.7, ย.9, ย.10, ส. (sub-zones such as พ.3-26, ย.10-4, ส.-48). FAR values 5, 7, 8, 10, 0; OSR 3, 4, 4.5, 6, 0 (the 0 values are the ส. public-use zones).
- Companion `roads.geojson` (152 BMA road lines, 4 sample roads) is also from the BMA road service.

**Alignment against OpenStreetMap (script `scripts/align_check.py`; OSM roads `data/osm/osm_major_roads.json`, 1.7 MB from the Overpass mirror maps.mail.ru, highway=trunk/primary/secondary/tertiary in bbox 13.71-13.76, 100.51-100.61; ODbL)**
Method: project to UTM 47N (EPSG:32647); for every zone-boundary vertex, find the nearest OSM road centreline; also sample each boundary every 5 m and keep points within 40 m of a named road.

| Test | Result |
|---|---|
| Sample B, boundary vertices (1,442 total) within 10 / 25 / 60 m of an OSM major road | 485 / 560 / 666 |
| Sample B, those within 60 m: distance median / mean | 6.9 m / 12.3 m (IQR 3.8-11.9 m) |
| Sample B, boundary near **Rama IV Road** (647 samples within 40 m) | median 3.9 m, p10 1.5 m, p90 24.7 m; vertices (n=30) median 3.0 m |
| Sample B, boundary near **Sukhumvit Road** (2,605 samples) | median 7.9 m, p10 4.9 m, p90 9.2 m |
| Sample B, boundary near **Ratchadaphisek Road** (608 samples) | median 6.1 m, p10 2.7 m, p90 11.9 m |
| Sample B, boundary near Phetchaburi Road (76 samples) | median 15.8 m (loose; few samples) |
| Sample A, vertices within 60 m of a major road (n=126 of 4,482) | median 20.8 m; Rama III Road n=9 median 2.3 m; Charoen Krung Road n=21 median 2.8 m |

- Reading: where the boundary follows a road, it lies a few metres to about 8 m from the OSM centreline. The narrow Sukhumvit spread (p10-p90 4.9-9.2 m) suggests a roughly constant offset, which fits a boundary drawn along a road edge rather than the centreline. I cannot tell from this test whether the BMA boundary or the OSM centreline causes the 8 m; both are plausible.
- Most Sample A (ย.8) boundaries do not follow major roads (only 126 of 4,482 vertices are near one), so that file gives few alignment checks.
- These tests measure the **official BMA geometry** as copied, not an independent digitisation. They say the BMA geometry is well registered to OSM to roughly parcel-scale accuracy on major roads.

**`newkns` raster (secondary; picture of the BMA printed sheet)**
- Georeference corners from the item data: lon 100.2923-101.1137, lat 13.4628-14.0232 (whole sheet incl. margins and legend). 16 m/px. Printed map frame occupies roughly the left 75% of the image. My rough pixel check puts the west tip of Bangkok at about lon 100.33 and the east edge near 100.9, versus the real extent near 100.33-100.96; this suggests a registration error of up to a few km at the east edge, but I only eyeballed it and did not run a control-point check. Not tested against OSM.
- The draft raster in this item is the version from the Dec 2023 BMA draft-checking site (created 2023-12-23). The draft went through a further public hearing in 2026 (see below), so the raster may not match the current draft. Inference from dates.

**Plan versions and status (context for version labels)**
- Sample A and B are the 2013 plan (BMA service layer "แผนผังข้อกำหนดการใช้ประโยชน์ที่ดิน 2556"; zones ย.1-ย.10, พ.1-พ.5; no ย.11). — [starkAhmed43 note](https://github.com/starkAhmed43/bangkok-buildable/blob/main/research/bma-zoning-service.md)
- The 4th revision: BMA City Planning Committee approved the draft on 2026-04-09; 90-day public notice opened in August 2026, about 5,000 petitions were filed, and the revision was reported at stage 11 of 18. Effective date reported as mid-2027 (Sept 2026 report, Wikipedia) or late 2027 (June 2026 report). The 2013 plan stays in force until then. — [Nation Thailand](https://www.nationthailand.com/business/property/40073336) · [Nation Thailand 4th revision](https://www.nationthailand.com/news/general/40062056) · [Wikipedia](https://en.wikipedia.org/wiki/Bangkok_Comprehensive_Plan)
- I found **no community vector copy of the 2026 4th-revision draft**. Only the Dec 2023 draft raster exists on AGOL.

### Inferences
- None of the samples proves "all 50 districts" coverage. Sample A is complete for one zone code only; Sample B is a clip. The `newkns` raster covers all 50 districts visually but is not machine-readable.
- Because Sample B's schema was renamed and Sample A's uses Thai digits, any ingest should read from the BMA service (or save its raw response) and normalise zone strings once.
- Setback/height fields in the BMA layer look empty, so the app needs its own zone-to-rules table (the BMA `TABLE_URL` is a Google Drive PDF).

### Gaps
- Feature count and 50-district coverage of the full official layer were not measured by me.
- No alignment test was done for the raster, or for 4th-revision geometry.
- OSM comparison used centrelines only; I did not compare against OSM road polygons or BMA road right-of-way polygons.
- Sample dates are from repo manifests; sample A has no recorded fetch time.

## 4. Licence and terms: could a public web demo legally use these?

### Takeaway
No source gives a clear open licence for the zoning geometry. The BMA service states none, so copies inherit that uncertainty. The `newkns` items say "information only" and credit BMA CPUD. OSM data in the samples is ODbL and usable with attribution. Treat the zoning polygons as publicly viewable government data with no stated reuse right.

### Cited Findings
- `newkns` web map, group layer and swipe app: `licenseInfo` = "เผยแพร่เพื่อจุดประสงค์ในการให้ข้อมูลเท่านั้น" ("published for information purposes only"); `accessInformation` = สำนักการวางผังและพัฒนาเมือง กรุงเทพมหานคร (CPUD BMA). — [item JSON](https://www.arcgis.com/sharing/rest/content/items/d364c7cb147c4e30b56899ef1ffc9b0b?f=json)
- Candidate repo manifest: BMA zoning and road layers have "no licence stated; reference copy, the gazetted plan prevails." — [manifest.json](https://github.com/SparshSunilNaik/general-machines-assignment/blob/main/public/data/manifest.json)
- Another repo's attribution: BMA zoning "No licence text published; used with credit to BMA"; OSM data ODbL 1.0; Google Open Buildings CC BY 4.0. — [ATTRIBUTION.md](https://github.com/lokeshrana9999/bkk-feasibility/blob/main/public/data/ATTRIBUTION.md)
- `ishu86/bangkok-zoning-3d` is MIT-licensed code; the MIT licence covers the repo's code, not the BMA polygons it contains (GitHub repo licence field: mit). — [repo](https://github.com/ishu86/bangkok-zoning-3d)
- OSM road/building data: ODbL 1.0, attribution "© OpenStreetMap contributors", share-alike applies to derived databases. — [OSM copyright](https://www.openstreetmap.org/copyright)
- `vectormap.net`: "All right reserved except maps marked with Creative Commons Attribution 4.0"; the Bangkok city-plan products are not CC-marked. — [vectormap.net](https://vectormap.net/product-tag/urban-plan-bangkok-thailand/)
- Mendeley Bangkok land-price dataset: CC BY 4.0, but no zoning polygons confirmed. — [Mendeley Data](https://data.mendeley.com/datasets/5j7ydmv66k/1)

### Inferences
- A public demo that queries BMA's own service live, with a credit and a "reference only, the gazetted plan prevails" notice, carries the lowest risk because it adds no copy or re-licence. This is my reading, not legal advice, and I did not find Thai government open-data terms for this layer.
- Re-hosting the `newkns` JPEGs would add a second layer of uncertainty (a private AGOL user's re-publication of a BMA map under "information only").
- Committing a baked GeoJSON of BMA polygons into a public repo is what the candidate repos did; none gives a legal basis beyond "public service, no restriction stated".

### Gaps
- Whether BMA's data falls under a Thai open-government-data licence (data.go.th terms) was not verified (portal returned 403).
- No contact with BMA CPUD was made to ask for reuse terms.

## Source labels

| Source | Label | How I know |
|---|---|---|
| `newkns` AGOL items (raster) | secondary | Descriptions link to BMA CPUD pages and credit CPUD BMA; owner is a private AGOL user |
| `HtetS_igc` AGOL "District 5 Zones" | unofficial (not zoning) | District groupings from a student/analyst study, no zoning attributes |
| GitHub GeoJSON copies (ishu86, SparshSunilNaik, beastgotfried, lokeshrana9999, starkAhmed43) | secondary | Docs name the BMA ArcGIS endpoint; field names (LUP_*) match the BMA layer |
| OSM road extract | unofficial (community, ODbL) | OpenStreetMap contributors |
| vectormap.net | unofficial (commercial), not zoning | Street maps; no source stated |
| Mendeley land-price set | unofficial (academic), not polygons | Mahasarakham University; tabular |
| BDCTL_POLYGON on data.go.th | official | BMA dataset on government portal (seen only via search result) |

## Files saved

- `E:/Projects/generalistMachines/pocs/zoning-probe/community/data/newkns_raster/plan2556.jpeg`, `draft4_via_webmap.jpeg`
- `E:/Projects/generalistMachines/pocs/zoning-probe/community/data/github_search/ishu86/y8-zones-2556.geojson` (+ TERMS.md, SOURCES.md)
- `E:/Projects/generalistMachines/pocs/zoning-probe/community/data/github_search/sparsh/zoning.geojson`, `roads.geojson`, `manifest.json`, `A_city_plan.md`
- `E:/Projects/generalistMachines/pocs/zoning-probe/community/data/github_search/damaru/`, `stark/`, `lokesh/` (source and attribution notes)
- `E:/Projects/generalistMachines/pocs/zoning-probe/community/data/osm/osm_major_roads.json`
- Scripts in `E:/Projects/generalistMachines/pocs/zoning-probe/community/scripts/`: `agol_search.py`, `agol_item.py`, `gh_search.py`, `gh_tree.py`, `ckan_search.py`, `inspect_geojson.py`, `align_check.py`, `raster_info.py`

Note on integrity: the GitHub repos above look like other candidates' take-home work for the same assignment. They are useful as pointers to the BMA endpoints and field schema only. Do not copy their code or processed data into the submission.
