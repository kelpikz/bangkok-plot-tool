# 3D building, landmark and terrain data sources for Bangkok (browser use) - research notes, 2026-12-07

Scope: Bangkok Metropolitan Area (BMA) first. All facts are from pages fetched on 2026-12-07 unless marked "stale". No API key, no dev server and no data download was used. Some pages blocked the fetch tool (403/404/ECONNRESET). These are listed under Gaps.

## 1. Google Photorealistic 3D Tiles (Map Tiles API): coverage of Bangkok, price, terms

### Takeaway
Google's own coverage table shows Thailand with "Maps 3D = not available" and only one symbol in the "Map Tiles 2D / 3D" column (Japan, Singapore, Malaysia have two). This strongly suggests Bangkok has NO photorealistic 3D mesh. This is not proven for Bangkok itself, so test it first (about 5 minutes). If it is covered: price is USD 6.00 per 1,000 root-tile events after 1,000 free per month, and the terms allow your own 3D objects on top of the tiles.

### Cited Findings
- Coverage table row for Thailand: `TH | Thailand | ⬤ | --- | ⬤ ...` where the columns are "Map Tiles 2D / 3D" then "Maps 3D (JavaScript, Android, iOS)". Japan, Singapore and Malaysia rows show `⬤ / ⬤` and Maps 3D `⬤`. Vietnam also shows a single `⬤` and `---`. Legend: `---` means "not available in the area, or with low data quality or availability". The page does not define the slash notation. — [Google Maps coverage (text)](https://developers.google.com/maps/coverage.md.txt)
- 3D terrain is available worldwide, but "3D surface data" (buildings, trees) is limited to blue areas of an interactive map; the text version does not list countries. — [Maps 3D coverage](https://developers.google.com/maps/documentation/javascript/3d/coverage)
- Google says tiles cover more than 2,500 cities in 49 countries (Esri press release, March 2025). Cesium says "over 2,500 cities". Neither names Thai cities. — [Esri/Google release](https://markets.financialcontent.com/lightport.lightport1/article/bizwire-2025-3-10-esri-collaborates-with-google-maps-platform-to-offer-high-quality-photorealistic-3d-tiles); [Cesium](https://cesium.com/learn/photorealistic-3d-tiles-learn/)
- Pricing SKU "Map Tiles API: Photorealistic 3D Tiles" (Enterprise, SKU C6E1-98B2-DBD0): 1,000 free billable events per month. Then per 1,000 events: USD 6.00 (to 100k), 5.10 (100k-500k), 4.20 (500k-1M), 3.30 (1M-5M), 2.40 (5M+). The page has no date. — [Google pricing list](https://developers.google.com/maps/billing-and-pricing/pricing)
- Billing unit is the root tileset request. Only root tile requests count against the daily fee threshold. Session-token and renderer tile requests do not. Limits per project: 10,000 root tileset queries/day, unlimited renderer tile requests, 12,000 tile queries/min. One root request supports at least 3 hours of tile requests. — [Usage and billing](https://developers.google.com/maps/documentation/tile/usage-and-billing); [3D tiles overview](https://developers.google.com/maps/documentation/tile/3d-tiles)
- Renderer: you may use "a 3D Tiles renderer of your choice" if it can show copyright attribution (CesiumJS 1.91+, Cesium for Unreal 1.12+ are named). In CesiumJS set `showCreditsOnScreen: true`. The sample hides the Cesium globe, but the page states no rule to show a Google basemap. — [3D tiles overview](https://developers.google.com/maps/documentation/tile/3d-tiles)
- Attribution rule: show the Google Maps logo (16-19 dp high) and the full `copyright` text from the tiles, aggregated in one line. Keep third-party logos separate and not overlapping. In "hybrid visualizations" make clear which parts come from Google. — [Map Tiles policies](https://developers.google.com/maps/documentation/tile/policies)
- Caching rule: do not prefetch, index, store or bulk download tiles. Honor `Cache-Control` and ETag. — [Map Tiles policies](https://developers.google.com/maps/documentation/tile/policies)
- Prohibited: use other than visualization, machine analysis, extraction, offline use, "build 3D or terrain models" from the content. Allowed: "You may overlay your own 3D objects on Photorealistic 3D Tiles", but those objects must not be traced or derived from the tiles. — [Map Tiles policies](https://developers.google.com/maps/documentation/tile/policies)
- Modifying or clipping the mesh: the policies page does not address it. The Google Maps service-specific terms page does not list Map Tiles at all (first 100k characters read). — [Policies](https://developers.google.com/maps/documentation/tile/policies); [Service specific terms](https://cloud.google.com/maps-platform/terms/maps-service-terms)
- Other Google services state "Customer must not use Google Maps Content ... in conjunction with a non-Google map". For Map Tiles this exact clause was not found on the pages read. The Agreement text was not read. — [Service specific terms](https://cloud.google.com/maps-platform/terms/maps-service-terms)
- Cesium has a CesiumJS tutorial that loads Google tiles with `createGooglePhotorealistic3DTileset()` and hides a region with `ClippingPolygon` (with `inverse = true` to isolate an area). A Cesium staff reply says Cesium ion itself cannot clip the Google tiles. Forum threads report clipping problems on Google tiles (dates not checked, possibly stale, 2023-2024). — [Cesium clipping polygons](https://cesium.com/learn/cesiumjs-learn/cesiumjs-clipping-polygons/); [forum](https://community.cesium.com/t/is-there-a-requirement-and-tutorial-for-clipping-a-google-3d-tile-in-cecium-ion/35217); [forum](https://community.cesium.com/t/clipping-google-photorealistic-tiles-doesnt-work/24929)
- A developer who studied Bangkok data rejected Google tiles because they are a mesh, not data, cannot be cached or extracted, and cost money after 1,000 events/month. — [situational-globe issue 5](https://github.com/Thrivbe/situational-globe/issues/5)

### Inferences
- Bangkok is probably not in the photorealistic mesh. The Thailand row matches Vietnam, which has no 3D, and differs from Japan, Singapore and Malaysia. Confidence: medium-high. Bangkok may still have partial or coarse coverage; the table is country level.
- If covered, clipping a plot out of the mesh in CesiumJS looks possible technically. Terms do not forbid it in the text read, but they do not allow it explicitly. Treat as a legal grey area.
- "Visualization only" plus "no caching" fit a live web viewer. They do not fit pre-downloading Bangkok tiles to self-host.

### Gaps
- No official statement or city list names Bangkok. Quick test: open Google Earth on the web, switch on the "3D coverage" layer and pan to Bangkok (a third-party source describes this layer; not verified). Or request the root tileset with a key and look for tiles at Bangkok (not done, no key allowed).
- Full Google Maps Platform Terms of Service text (clauses on "No Use with Non-Google Maps", modification) was not read.
- Free 2D Map Tiles price was not captured.

## 2. Google Maps JavaScript API "3D Maps" (Map3DElement)

### Takeaway
Thailand is "not available" for Maps 3D in Google's coverage table, so this product is probably not usable for Bangkok buildings. The documentation read does not describe extruded custom polygons or hiding buildings.

### Cited Findings
- Maps 3D column for Thailand is `---` (not available or low quality). — [Google Maps coverage](https://developers.google.com/maps/coverage.md.txt)
- Map3DElement renders 3D imagery in SATELLITE or HYBRID mode, and a styled 3D basemap in roadmap mode. It supports markers, polylines, polygons (`Polygon3DElement`), glTF models (`Model3DElement`), and camera flights. Where there is no 3D mesh it shows imagery "without extruded 3D buildings". The quick-start loads `v=beta&libraries=maps3d`, and the page does not state general availability. — [3D Maps overview](https://developers.google.com/maps/documentation/javascript/3d/overview)
- Basemap control covers only the visibility and style of POIs and roads. No option to hide buildings was found. — [3D Maps overview](https://developers.google.com/maps/documentation/javascript/3d/overview)
- Best-practices page mentions extruded polygons creating "a 3D volume from the path data". — [Best practices](https://developers.google.com/maps/documentation/javascript/3d/best-practices)
- Price: no SKU named "3D Maps" was found. Nearest listings under "Maps - loads": "Immersive Maps" (4816-83A2-9059) 5,000 free then USD 7.00 per 1,000; "Immersive Maps - Per User" (0DD1-CAD3-606B) 5,000 free then USD 7.00 per 1,000. The page does not say which SKU Map3DElement uses. — [Google pricing list](https://developers.google.com/maps/billing-and-pricing/pricing)

### Inferences
- Even where covered, no documented way to cut a hole in the Google mesh with Map3DElement. Cesium (section 1) is the more flexible path.

### Gaps
- Exact SKU for Map3DElement, and extrusion on `Polygon3DElement`, were not confirmed.

## 3. Cesium ion: OSM Buildings, Google tiles via ion, free tier

### Takeaway
Cesium OSM Buildings covers the world, from OSM only (heights from OSM tags, or levels x 3 m). It is a free-account asset, but Bangkok quality equals OSM quality. The ion Community plan is for non-commercial use only. Google tiles on ion give 1,000 root tiles/month free.

### Cited Findings
- Cesium OSM Buildings: global, over 350 million buildings, updated quarterly. `height` holds the recorded height. Where missing, `cesium#estimatedHeight` is computed from building levels at about 3 m per level, minimum one level. Attribution "© OpenStreetMap contributors" is required. A free ion account is needed. The page lists no usage quotas. — [Cesium OSM Buildings](https://cesium.com/platform/cesium-ion/content/cesium-osm-buildings/)
- Asset ID 96188: `Cesium3DTileset.fromIonAssetId(96188)`. — [CesiumJS source (createOsmBuildingsAsync)](https://app.unpkg.com/@cesium/engine@26.1.0/files/Source/Scene/createOsmBuildingsAsync.js)
- ion pricing: Community (free): 10 GB storage, 15 GB/month streaming, 1,000 root tiles/month of Google Photorealistic 3D Tiles, 1,000 sessions/month Global Imagery, 50,000 geocodes/month. Community is for personal, non-business projects, exploratory evaluation and unfunded education. A paid commercial licence is needed above USD 50K revenue or funding, for government work, or when limits are exceeded. Commercial USD 149/month individual (5,000 Google root tiles), Premium USD 499/month (10,000). — [Cesium ion pricing](https://cesium.com/platform/cesium-ion/pricing/)
- ClippingPolygon can hide regions of any 3D tileset or the terrain. — [Cesium clipping polygons](https://cesium.com/learn/cesiumjs-learn/cesiumjs-clipping-polygons/)

### Inferences
- A public, hosted demo made for a job application is probably "exploratory evaluation", but this is a judgment call. A company product needs Commercial ($149/month).
- Hiding one OSM building is simple in Cesium: use a 3D Tiles style `show` condition on the feature, or a clipping polygon.

### Gaps
- Whether OSM Buildings streaming counts against the 15 GB/month Community limit was not stated.
- No Bangkok-specific check of OSM Buildings height coverage was possible without loading data.

## 4. Building footprints with heights (OSM, Overture, Google, Microsoft, GHSL)

### Takeaway
Bangkok has footprints but very few real heights. Global OSM data has height tags on under 5% of buildings. Overture merges OSM, Esri, Microsoft and Google footprints, but names no height source. Google Open Buildings 2.5D Temporal is a 4 m effective raster, not per-building data. Plan on assumed heights (levels x 3 m or a default).

### Cited Findings
- OSM: "height-related attributes are available for fewer than 5% of structures" (global figure cited in a Bangkok study). No Bangkok-specific tag count was found. — [Remote Sensing 17(7):1204](https://www.mdpi.com/2072-4292/17/7/1204)
- A hobby project reports OSM had outlines for only about one sixth of Bangkok's buildings versus Google's building presence (low-quality blog source, snippet only). — [Towards AI article](https://pub.towardsai.net/i-drew-bangkok-in-pixels-and-my-laptop-painted-it-overnight-fc450f2f2404?gi=575d945b041d)
- TomTom mappers started two OSM Tasking Manager projects in March 2024 to add missing buildings and roads in Bangkok (projects 521 and 510). Building heights are not mentioned. — [OSM community post](https://community.openstreetmap.org/t/on-behalf-of-kiran-tomtom-mapping-missing-roads-and-buildings-in-bangkok/110136)
- A 2020 study of 11 Southeast Asian countries: authoritative data for 3D building models is "almost non-existent"; OSM building completeness is "highly heterogeneous". — [ISPRS Annals VI-4-W1-2020](https://isprs-annals.copernicus.org/articles/VI-4-W1-2020/37/2020/); [UAL summary](https://ual.sg/post/2020/09/12/new-paper-exploration-of-open-data-in-southeast-asia-to-generate-3d-building-models/)
- Srinoi et al. 2024 (Int. J. Geoinformatics): "In Bangkok, there is open building footprint polygon layer, but it still lacks building height data." — [IJG article](https://ijg.journals.publicknowledgeproject.org/index.php/journal/article/view/3543) (via search snippet)
- Overture buildings guide: sources are OSM (highest conflation priority), Esri Community Maps, local authoritative data (Spain IGN, Vancouver), and ML roofprints from Microsoft, Google Open Buildings and an East Asia dataset. `height` is merged between matched buildings (IoU above 0.5); features 900 m or taller are excluded; the page names no height source. `building_part` comes only from OSM. License ODbL. Release 2026-11-18.0 is on S3 and Azure. — [Overture buildings guide](https://docs.overturemaps.org/guides/buildings/)
- Overture earlier height release: over 6 million buildings with heights from USGS 3DEP lidar (US only); about 10% of US OSM buildings have height or level tags. — search summary of [Overture whitepaper](https://project.linuxfoundation.org/hubfs/Overture%20Maps/Building%20Heights%20Whitepaper_041423.pdf) (PDF not opened; possibly stale, 2023)
- Google Open Buildings v3 (polygons): 58M km2 inference area; Thailand is in the country list; license CC BY-4.0 or ODbL. Download: Earth Engine, or `gsutil cp -R gs://open-buildings-data/v3/polygons_s2_level_4_gzip` (178 GB for all), Colab per-region script, or HDX country files. — [Open Buildings](https://sites.research.google/gr/open-buildings/)
- Google Open Buildings 2.5D Temporal: annual 2016-2023, rasters at 0.5 m pixel but about 4 m effective resolution, band `building_height` in metres relative to terrain, clipped to 0-100 m, built from Sentinel-2. Coverage listed as Africa, South Asia, Southeast Asia, Latin America and Caribbean (no country list on the page; Thailand not explicitly named). License CC BY 4.0 or ODbL. No height error figure on the page. Earth Engine ID `GOOGLE/Research/open-buildings-temporal/v1`; also on Google Cloud Storage. — [Earth Engine catalog](https://developers.google.com/earth-engine/datasets/catalog/GOOGLE_Research_open-buildings-temporal_v1); [Open Buildings](https://sites.research.google/gr/open-buildings/)
- Microsoft Global ML Building Footprints: about 999M footprints (FAQ) from Bing imagery 2014-2024 (about 1.4B detected). License CDLA Permissive 2.0. GeoJSON-lines in `.csv.gz`. Heights are neural-network estimates averaged per polygon; since the 2026-11-12 update missing height and confidence are `null` (older files use -1). Index: `https://bfppub.blob.core.windows.net/%24web/2026-11-12/dataset-links.csv`. Thailand coverage is not stated in text (see `buildings-coverage.geojson`). — [GlobalMLBuildingFootprints](https://github.com/microsoft/GlobalMLBuildingFootprints)
- GHS-OBAT (JRC): adds height, epoch, function and compactness to 2.3 billion Overture footprints; reference year 2020; per-country GeoPackages on the Earth Engine community catalog. Bangkok coverage and height accuracy not checked. — [GEE community catalog](https://gee-community-catalog.org/projects/ghs_obat/); [JRC report](https://publications.jrc.ec.europa.eu/repository/handle/JRC140737)
- GHS-BUILT-H raster (gridded height), GHSL data under CC BY 4.0, on AWS Open Data. — [AWS registry](https://registry.opendata.aws/ghs-built-h/)
- Bangkok height study (Remote Sensing 2025): heights from ALOS AW3D30 DSM minus eroded terrain gave building height MAE 3.91 m, RMSE 9.34 m. Reference sets: about 110,000 buildings (Vadhana, Saphan Sung districts) and 2,864 field-surveyed buildings. Missing floors use 3.0 m/floor. Output data release and licence not stated. — [Remote Sensing 17(7):1204](https://www.mdpi.com/2072-4292/17/7/1204)
- Chulalongkorn 2023 thesis trained gradient boosting on UAV-derived DSM heights for Bangkok. — [Chula ETD](https://digital.car.chula.ac.th/chulaetd/11982) (via search snippet)

### Inferences
- Any Bangkok LoD1 result will show assumed heights for most buildings. The honest UI needs a "height estimated" flag.
- Overture is the best single open footprint source because it already de-duplicates OSM, Microsoft and Google. Its Bangkok height fill rate is unknown here (another researcher measures it).
- Open Buildings 2.5D Temporal at 4 m effective resolution is too coarse for single buildings. It could give a block-level fallback height at best.
- Microsoft heights: unknown quality in Bangkok; treat as optional.

### Gaps
- World Settlement Footprint 3D: not researched (time).
- No Bangkok count of OSM `height` or `building:levels` tags was found. Taginfo or an Overpass count for the Bangkok bbox would give it.
- Open Buildings 2.5D height accuracy: only the paper (arXiv 2310.11622) is cited by the page; not read.
- GHS-OBAT Bangkok coverage and licence: JRC page blocked the fetch.

## 5. Thai government and academic data, Bangkok digital twin

### Takeaway
No public, downloadable LoD1/LoD2 or height-attributed building dataset for Bangkok was found. GISTDA runs a national 3D building viewer (3d.gistda.or.th) built on footprints from GISTDA, Google and Microsoft, but its heights, licence and tile URLs are unknown.

### Cited Findings
- GISTDA 3D service at https://3d.gistda.or.th: about 41 million building footprint features (GISTDA, Google Open Buildings, Microsoft), extruded and clamped to a GeoTIFF DEM, output as OGC 3D Tiles (`tileset.json`) made with mago 3DTiler (Gaia3D) and merged with Cesium 3D Tiles Tools. Thailand split into 1,535 Google S2 level-9 cells. The densest cell, Bangkok-Nonthaburi, has about 950K features; its tile build took about 15 minutes. Licence "not stated". Heights: how derived is not explained. By Vallaris Maps / i-bitz, FOSS4G 2025 (Nov 2025). — [Speaker Deck](https://speakerdeck.com/prasong/from-thousands-to-seamless-the-power-of-virtual-tilesets-in-thailands-3d-landscape); [FOSS4G talk](https://talks.osgeo.org/foss4g-2025/speaker/P7BRUZ/)
- GISTDA open data portal has a single-building earthquake-damage point cloud in 3D Tiles (Open Data Common licence). No general building footprint or height product found there. — [GISTDA open data](https://opendata.gistda.or.th/en/dataset/point-cloud-irap-robot)
- BMA 2023 annual report says BMA developed a digital twin of Bangkok. No format, LoD or public access found. The governor planned a virtual Bangkok from aerial photos, LiDAR and utility maps. BMA City Planning Department produced a "3D city planning map". — [BMA annual report 2023 p143](https://pr-bangkok.com/insite/07-PRFLIP/files/basic-html/page143.html); [Thai PBS World](https://www.thaipbsworld.com/?p=291599)
- A METI (Japan) study dated February 2026 covers a master plan for developing and open-publishing 3D urban models in Thailand. — [METI PDF](https://www.meti.go.jp/policy/external_economy/cooperation/oda/eukarya_pasco.pdf) (page blocked; known only from search snippet)
- GISTDA proposed a basemap and digital twin for Pattaya (Jan 2026 news); no data sources named. — [Nation Thailand](https://www.nationthailand.com/news/general/40061345)
- A 2019 ACRS paper says GISTDA examined whether existing LiDAR could support a 3D city model. — [ACRS 2019 ThB1-1](https://acrs-aars.org/proceeding/ACRS2019/ThB1-1.pdf) (search snippet only)
- A developer researching Bangkok wrote "No Thai government dataset with heights was found." — [situational-globe issue 5](https://github.com/Thrivbe/situational-globe/issues/5) (secondary)

### Inferences
- GISTDA's 3D Tiles may be directly loadable in Cesium, but with no licence stated, reuse in a public product is risky. Ask GISTDA or Vallaris. Their heights are likely assumed as well (inference).
- A government digital twin exists in some form, but is not open.

### Gaps
- Could not load 3d.gistda.or.th (connection reset). Tileset URL, terms and height field unknown.
- BMA building permit GIS, Department of Public Works and Town & Country Planning, cpd.bangkok.go.th, data.go.th: no building dataset found via search; sites themselves were not fetched.
- AIT and Chulalongkorn open datasets: none found.

## 6. Commercial 3D city data (Mapbox, MapTiler, Esri, others)

### Takeaway
Mapbox Standard is the only commercial option found that confirms Bangkok landmark models, and it has a documented "clip" feature to remove buildings. MapTiler and Esri offer extruded OSM-derived buildings. Photoreal meshes for Bangkok are only available as costly custom products (Maxar/Vricon), with no public price found.

### Cited Findings
- Mapbox Standard: June 2025 post says over 10,000 custom models in 370 cities, and lists Bangkok among recent additions ("plus Taipei, Bangkok, Jakarta, and Kuala Lumpur"). No full city list on the page. — [Mapbox blog](https://mapbox.com/blog/global-cities-3d-landmarks)
- Standard config toggles: `show3dObjects`, `show3dBuildings`, `show3dTrees`, `show3dLandmarks`, `show3dFacades`. A clip layer "can remove a Mapbox 3D building model and replace it with a custom model". Customization is limited to what the style exposes. The docs do not name the building data source or height derivation. — [Standard style guide](https://docs.mapbox.com/map-styles/standard/guides/)
- Mapbox price (Web, GL JS): first 50,000 map loads/month free; USD 5.00 per 1,000 (50k-100k), 4.00 (100k-200k), 3.00 (200k-1M), 2.50 (1M-5M). A load includes unlimited vector and raster tile requests. Whether Standard is billed differently is not stated. — [Mapbox pricing](https://www.mapbox.com/pricing)
- MapTiler Cloud: Free USD 0 (5k sessions, 2k 3D sessions, 100k API requests; described as for "testing, PoC, prototyping, personal, or non-commercial use"; service pauses at limit). Flex USD 30/month (10k 3D sessions; logo required for 3D sessions on paid plans). 3D terrain tilt limited to 65 degrees. — [MapTiler pricing](https://www.maptiler.com/cloud/pricing/)
- MapTiler "Buildings" tileset (Jan 2026): attributes `height` (1-850 m, derived from levels or height tags, including parts), `height_min`, `roof_shape`, `roof_color`, `facade_color`; footprints zoom 12-15, overzoom to 22. Data source and coverage not stated; credits MapTiler and OSM contributors. — [MapTiler news](https://www.maptiler.com/news/2026/01/style-individual-buildings-with-our-new-tileset/); [schema](https://docs.maptiler.com/schema/buildings/)
- Esri: ArcGIS Living Atlas hosts a global "OSM 3D Buildings" I3S scene layer; a separate "Esri 3D Buildings" layer uses Maxar and TomTom data plus Community Maps contributors (coverage list not seen). Location Platform has a free tier; pay-as-you-go is off by default, so access stops at the limit. JavaScript SDK needs no extra purchase when used with an API key. — [Esri blog](https://www.esri.com/arcgis-blog/products/arcgis-living-atlas/mapping/new-osm-3d-scene-layers); [Esri licensing](https://developers.arcgis.com/javascript/latest/licensing/)
- Esri offers Google Photorealistic 3D Tiles to its customers (March 2025 release). — [Esri/Google release](https://markets.financialcontent.com/lightport.lightport1/article/bizwire-2025-3-10-esri-collaborates-with-google-maps-platform-to-offer-high-quality-photorealistic-3d-tiles)
- Vricon (now Maxar) sells a 3D elevation model of Bangkok from archive imagery photogrammetry (date unclear, possibly stale; no price found). — [Apollo Mapping](https://apollomapping.com/blog/vricon-bringing-height-to-bangkok) (search snippet only)

### Inferences
- Mapbox's Bangkok 3D buildings are very likely OSM/Overture-class footprints with the same height gaps (not verified).
- Mapbox Standard "clip" plus a custom fill-extrusion/model layer is the closest ready-made match to "hide existing building, show proposed massing".

### Gaps
- Apple, HERE, TomTom (3D building products): not researched or no public web 3D data found.
- Maxar Precision3D Bangkok availability and price: not found.
- Mapbox clip-layer example page returned 404; mechanics are known only from the style guide sentence.
- Esri 3D Buildings layer coverage in Thailand: not confirmed.

## 7. Landmark 3D models (Grand Palace, Wat Arun, MahaNakhon, Baiyoke II, Iconsiam)

### Takeaway
No ready, license-clean set of Bangkok landmark models was confirmed. Sketchfab has many CC BY models, but a clean one for each named landmark was not verified. Mapbox Standard already includes custom landmarks for Bangkok.

### Cited Findings
- Sketchfab: most downloadable models are CC BY; some are CC0. Free models need credit to the creator except CC0. — [Sketchfab blog](https://sketchfab.com/blogs/community/600000-free-3d-models-on-sketchfab)
- A Sketchfab creator profile lists a "Wat Arun 3D Model" (license not visible in snippet). — [sukritact on Sketchfab](https://sketchfab.com/sukritact)
- CGTrader lists a Wat Arun model under a royalty-free (paid) licence, not Creative Commons. — [CGTrader](https://www.cgtrader.com/3d-models/exterior/historic-exterior/wat-arun)
- Overture `building_part` features come only from OSM, so tall towers with OSM parts get shaped roofs in 3D. — [Overture buildings guide](https://docs.overturemaps.org/guides/buildings/)

### Inferences
- With 40 hours, hand-placing 5 landmark glTF models is a "nice to have", not core.

### Gaps
- License and quality for Grand Palace, MahaNakhon, Baiyoke Tower II and Iconsiam on Sketchfab/3D Warehouse: not checked.
- OSM `building:part` completeness for these towers: not checked.

## 8. Terrain and elevation

### Takeaway
Bangkok is flat, so terrain matters little. Copernicus GLO-30 is free and sits on AWS as cloud-optimized GeoTIFF. Global terrain tiles from Cesium, Mapbox or MapTiler are enough.

### Cited Findings
- Copernicus DEM GLO-30: free for the public under the Copernicus licence; S3 bucket `copernicus-dem-30m` (eu-central-1), anonymous access, Cloud Optimized GeoTIFF; vertical datum EGM2008 (per a provider forum reply). — [AWS registry](https://registry.opendata.aws/copernicus-dem/)
- Bangkok study notes: AW3D30 (photogrammetry, vertical accuracy under 5 m) and NASADEM (InSAR, 3.5 m vertical accuracy); NASADEM contains surface objects, so it is not pure terrain. — [Remote Sensing 17(7):1204](https://www.mdpi.com/2072-4292/17/7/1204)
- MapTiler map sessions include 3D terrain. — [MapTiler pricing](https://www.maptiler.com/cloud/pricing/)
- Google 3D terrain is available worldwide in Maps 3D. — [Maps 3D coverage](https://developers.google.com/maps/documentation/javascript/3d/coverage)

### Inferences
- Bangkok is flat (general knowledge, not sourced here). DEM errors of 3-5 m are larger than relief. A flat ground plane or free terrain from your viewer is fine.
- GISTDA also clamps building extrusions to a GeoTIFF DEM, which suggests even they use a DEM for ground height.

### Gaps
- Thai LiDAR/DEM public availability: not found. Terrain tile service prices (Mapbox raster-DEM, Cesium World Terrain limits): not found.

## 9. Imagery for a realistic ground

### Takeaway
Free imagery with clean commercial terms is limited. Esri World Imagery is easiest for a public demo but has terms to read. EOX Sentinel-2 cloudless is non-commercial for recent years. Google 2D satellite tiles cover Thailand.

### Cited Findings
- Esri: attribution to Esri is required; basemap styles need "Powered by Esri" plus data credits. World Imagery has item-level Terms of Use. Esri may change or stop free services at any time. The OSM wiki (secondary) quotes limits for the free developer tier: no revenue, under 1M tiles/month. — [Esri basemap attribution](https://developers.arcgis.com/documentation/mapping-apis-and-services/deployment/basemap-attribution/); [OSM wiki on Esri](https://wiki.openstreetmap.org/wiki/Esri)
- EOX Sentinel-2 cloudless: the 2016 layer is CC BY 4.0; later years (2018 on) are CC BY-NC-SA 4.0 (non-commercial). Commercial use needs an EOX licence; store listed 5,000 EUR to 6,000 EUR for GeoTIFF files (may be outdated). — [EOX license page](https://cloudless.eox.at/documentation/license); [EOX 2024 release](https://eox.at/2025/03/sentinel-2-cloudless-2024/)
- Google Map Tiles 2D: Thailand has good (`⬤`) 2D coverage. Quota 15,000 2D tile requests/day per project by default. — [Google coverage](https://developers.google.com/maps/coverage.md.txt); [Usage and billing](https://developers.google.com/maps/documentation/tile/usage-and-billing)
- Cesium ion Community: 1,000 Global Imagery sessions/month. — [Cesium ion pricing](https://cesium.com/platform/cesium-ion/pricing/)

### Inferences
- Resolution of Sentinel-2 (about 10 m, general knowledge) is too coarse for a plot view. Use high-resolution imagery (Esri or Google 2D) only if terms fit. Google 2D tiles must be used with Google's terms (likely "no non-Google map" clause; not verified).

### Gaps
- Mapbox satellite terms and price: not found. Esri World Imagery exact current terms text: not read (search only).
- Google 2D tile price per 1,000: not captured.

## 10. Practical: size and pipelines for LoD1 across BMA

### Takeaway
BMA LoD1 is a small data set by web standards (about 1 million footprints in Bangkok-Nonthaburi per GISTDA). Two proven routes: vector tiles (PMTiles/MapLibre fill-extrusion) or 3D Tiles (pg2b3dm, mago).

### Cited Findings
- Bangkok-Nonthaburi cell has about 950K building features; 3D Tiles for it took about 15 minutes with 3 CPU cores and 20 GB RAM. — [Speaker Deck](https://speakerdeck.com/prasong/from-thousands-to-seamless-the-power-of-virtual-tilesets-in-thailands-3d-landscape)
- Overture publishes ready PMTiles per theme: `https://overturemaps-extras-us-west-2.s3.us-west-2.amazonaws.com/tiles/<RELEASE>/buildings.pmtiles` (release 2026-11-18.0 in examples). They are built for inspection, not as a production basemap; full properties only at one zoom (docs say 12, 13 and 14 in different places). Use `pmtiles extract --bbox=...` to cut a city. Built with Planetiler (buildings), tippecanoe and DuckDB. — [Overture + PMTiles](https://docs.overturemaps.org/examples/overture-tiles/)
- Overture PMTiles full-planet size: a Planetiler issue says about 50 GB (area not stated). No BMA size found. — search summary of [Planetiler issue 636](https://www.github.com/onthegomap/planetiler/issues/636)
- MapLibre has a 3D buildings example using a `fill-extrusion` layer with `render_height`; a leafmap notebook shows Overture PMTiles in 3D. — [MapLibre example](https://maplibre.org/maplibre-gl-js/docs/examples/3d-buildings/); [leafmap notebook](https://nbviewer.org/github/opengeos/leafmap/blob/master/docs/maplibre/3d_pmtiles.ipynb)
- pg2b3dm (MIT): PostGIS to 3D Tiles; geometry needs Z (extruded solids); implicit quadtree tiling; Dutch 3D BAG (9.7M features) took 1h54m, 29,098 tiles; output compresses well (French IGN 46.3M features: 92 GB uncompressed, 11 GB compressed). — [pg2b3dm](https://github.com/Geodan/pg2b3dm)
- mago 3DTiler (Gaia3D, open source) turns GeoJSON footprints into 3D Tiles with DEM clamping (as used by GISTDA). — [Speaker Deck](https://speakerdeck.com/prasong/from-thousands-to-seamless-the-power-of-virtual-tilesets-in-thailands-3d-landscape)
- Planetiler OpenMapTiles profile needs Java 21+ or Docker. — search summary of [Planetiler releases](https://www.github.com/onthegomap/planetiler/releases)

### Inferences
- About 1M footprints with a few attributes should fit in tens to low hundreds of MB as PMTiles (estimate, not measured). Static hosting (any CDN or object storage with HTTP range requests) is enough; no server is needed.
- If footprints are loaded as vector tiles, "hide the building on the drawn plot" is client-side: filter features that intersect the plot polygon (or drop them from a GeoJSON layer). With 3D Tiles use a style `show` rule or a clipping polygon.

### Gaps
- No measured BMA file size or building count. Another researcher is measuring Overture/OSM counts.
- Overture PMTiles attribute list (is `height` kept at the zoom you need) was not confirmed.

## 11. Ranked recommendation for a 40-hour build

### Takeaway
Do NOT plan on Google photoreal tiles for Bangkok until a 5-minute check proves coverage. The safest build is open LoD1 extrusions (Overture footprints as PMTiles) with MapLibre, plus a flat or free terrain. Mapbox Standard is the best "looks good fast" fallback and supports clipping.

### Cited Findings
- (Evidence is in sections 1-10. No new facts here.)

### Inferences
1. Best photorealistic option: Google Photorealistic 3D Tiles in CesiumJS, but only if Bangkok has surface data. Evidence says it likely does not (Thailand row: Maps 3D "---"). Key risks: no coverage; USD 6.00 per 1,000 root tiles after 1,000 free (Cesium ion Community has 1,000 root tiles/month free but is non-commercial); attribution/logo rules; no caching or offline; clipping and "visualization only" terms are not explicit. If not covered, no free or cheap photoreal source for Bangkok was found. The nearest ready alternative is Mapbox Standard (stylized, with Bangkok landmark models; 50,000 free map loads/month).
2. Best open/cheap extruded option: Overture buildings (OSM + Esri + Microsoft + Google footprints, ODbL) cut to the BMA bbox, served as static PMTiles, drawn with MapLibre `fill-extrusion`. Heights: use `height`, else `num_floors` x 3 m, else a default (about 3 m per level as Cesium does), and mark them as estimates. Cost near zero. Key risks: most heights are missing; footprint gaps and errors in OSM-based data; ODbL share-alike and attribution; PMTiles from Overture are not production-tuned, so extract and re-tile yourself. Alternative with less work: Cesium OSM Buildings (asset 96188, free account, OSM-only, 3 m per level estimate).
3. Hybrid (context, drawn plot cut out, editable massing): feasible in two ways. (a) Open stack: filter existing buildings by the drawn polygon, add a plot-based extrusion. Low risk. (b) Google photoreal mesh plus ClippingPolygon (CesiumJS) plus own massing: technically documented by Cesium, but only if Bangkok is covered; risks are the unaddressed policy on clipping, trees/ground sticking through the hole (forum reports), the must-show-attribution rule, and per-session billing. Mapbox Standard route: `clip` layer removes a building and a custom layer adds the massing; risk is limited style control and unknown building height quality in Bangkok.

### Gaps
- Final choice depends on the Google coverage test and on the measured height fill rate in Bangkok (other researcher).
