# Overlaying Bangkok zoning data on a 3D MapLibre map: technique, failure modes, accuracy

Scope: every step from "zoning data in a government format" to "zones drawn on the 3D map and a plot looked up to its zone". Base stack is fixed (MapLibre GL JS, OpenFreeMap or Protomaps PMTiles, extruded buildings). Where to get the data is out of scope here.

Local proof scripts (all run on 2026-12-08, pyproj 3.7.2 / PROJ 9.5.1, proj4js 2.23.0, Turf 7.5.1, Node 26). GDAL and tippecanoe were NOT installed, so no GDAL or tippecanoe command below was executed. Those commands are built from the official docs.
- `E:/Projects/generalistMachines/pocs/zoning-probe/overlay/datum_shift.py` (shift of Indian 1975 to WGS84 at Bangkok, per EPSG transformation)
- `E:/Projects/generalistMachines/pocs/zoning-probe/overlay/offset_signatures.py` (how each wrong-CRS mistake shows up as an offset)
- `E:/Projects/generalistMachines/pocs/zoning-probe/overlay/proj4js_check.mjs` (proj4js behaviour)
- `E:/Projects/generalistMachines/pocs/zoning-probe/overlay/lookup_probe.mjs` (index, straddle split, buffer, nearest road)
- `E:/Projects/generalistMachines/pocs/zoning-probe/overlay/size_estimate.py` (synthetic GeoJSON size)

---

## 1. Coordinate systems: Indian 1975 vs WGS84 in Bangkok

### Takeaway
The Indian 1975 to WGS84 shift in Bangkok is about 450 m (EPSG:1304 and the Thai-published parameters) or about 624 m (EPSG:1812, which current PROJ picks by default). Reading Indian 1975 numbers as WGS84 puts every zone about 330 m east and 300 m south of the truth. The two EPSG operations disagree with each other by about 190 m, so you must test the result against known ground features and not trust the default.

### Cited Findings
- EPSG:24047 is "Indian 1975 / UTM zone 47N". Its base CRS is EPSG:4240. Area of use is Thailand west of 102E plus the Gulf of Thailand west of 102E. — [spatialreference.org EPSG:24047](https://spatialreference.org/ref/epsg/24047/)
- EPSG:4240 uses the ellipsoid "Everest 1830 (1937 Adjustment)". PROJ writes it as `ellps=evrst30`. — verified with pyproj (`CRS.from_epsg(4240).ellipsoid`), script `datum_shift.py`; [epsg.io search listing](https://epsg.io/1154)
- The stock proj4 string for EPSG:24047 on spatialreference.org is `+proj=utm +zone=47 +ellps=evrst30 +units=m +no_defs`. It has NO `+towgs84`. — [spatialreference.org proj4.txt](https://spatialreference.org/ref/epsg/24047/proj4.txt)
- EPSG:1304 "Indian 1975 to WGS 84 (2)": geocentric translations X=210 m, Y=814 m, Z=289 m. Derived at 62 stations. Accuracy listed as 3 m (X), 2 m (Y), 3 m (Z). Area: Thailand onshore and Gulf of Thailand. Source: NIMA TR8350.2 (Oct 1997). It replaces EPSG:1154. — [epsg.io/1304](https://epsg.io/1304)
- EPSG:1812 "Indian 1975 to WGS 84 (4)", version "Auslig-Tha": Position Vector method, translations 293 / 836 / 318 m, rotations 0.5 / 1.6 / -2.8 arc-seconds, scale 2.1 ppm. Accuracy listed 3.0. Area: Thailand onshore. Source: "Auslig via GPS World". — [epsg.io/1812](https://epsg.io/1812)
- EPSG:1537 "Indian 1975 to WGS 84 (3)": X=204.64, Y=834.74, Z=293.8 m. Only for the Bongkot gas field (a small offshore box, lat 6.74-8.16). It is NOT for Bangkok. Derived in 1995 at point RTSD181. Source: Total-Fina. — [epsg.io/1537](https://epsg.io/1537)
- A Thai survey paper (ACRS 2011) reports the two datums differ by "300-400 metres" and gives re-derived shifts X75 = X84 - 204.5, Y75 = Y84 - 837.9, Z75 = Z84 - 294.8 for the Molodensky method. It also shows that ArcGIS offers several parameter sets (for example 209/818/290 and 210/814/289) and says most packages use different values. (Secondhand: taken from a search-tool summary; the PDF itself could not be read.) — [ACRS 2011 paper P_603](https://a-a-r-s.org/proceeding/ACRS2011/Session/Paper/P_603_9-12-09.pdf)
- A forum post attributes ΔX=+204.4, ΔY=+837.7, ΔZ=+294.7 m to Prof. Itthi Trisirisatayawong (Chulalongkorn University, Nov 2010) and says uncorrected Thai data is "nearly a kilometer off". The post gives no EPSG code and no check. — [OSM community thread](https://community.openstreetmap.org/t/thailand-national-parks/67926/11)
- PROJ (pyproj 3.7.2, PROJ 9.5.1) lists two operations for EPSG:24047 to WGS84 and ranks EPSG:1812 first (accuracy 3.0), EPSG:1304 second (accuracy 5.0). The 1812 pipeline is `helmert x=293 y=836 z=318 rx=0.5 ry=1.6 rz=-2.8 s=2.1 convention=position_vector`. — own run, `datum_shift.py`
- GDAL: `ogr2ogr` and `gdalwarp` accept `-s_srs`, `-t_srs`, and `-ct` (a PROJ pipeline, WKT2 operation, or EPSG operation URN) that replaces the default transformation. With `-ct` you must handle axis order yourself (often needs an `axisswap`). — [gdalwarp docs](https://gdal.org/en/stable/programs/gdalwarp.html), [ogr2ogr docs](https://gdal.org/en/stable/programs/ogr2ogr.html)
- `ogr2ogr -makevalid` (GDAL 3.1+, needs GEOS) repairs invalid geometry. `-simplify` runs before reprojection, in source units, and keeps topology per feature only, not across the layer. — [ogr2ogr docs](https://gdal.org/en/stable/programs/ogr2ogr.html)

### Own measurements (verified with scripts, Siam Square, same at Don Mueang and Bang Na to within 1 m)
| Case (file really is Indian 1975 UTM 47N) | Plotted minus truth, E / N (m) |
|---|---|
| Correct transform, EPSG:1304 (taken as truth) | 0 / 0 |
| File read as WGS84 UTM 47N (CRS label ignored) | +334 / -303 (about 450 m, south-east) |
| proj4js stock EPSG:24047 string (no towgs84) | +357 / -182 (about 400 m) |
| EPSG:1812 transform (PROJ default) | -181 / +50 (about 188 m from the 1304 result) |
| File really WGS84 but wrongly "shifted" as Indian 1975 | -334 / +303 |

Other numbers from the same runs:
- Total shift (Indian 1975 numbers to WGS84 position): about 451 m with EPSG:1304, about 624 m with EPSG:1812, about 450 m with the 204.5/837.9/294.8 set, about 451 m with 209/818/290.
- The shift is almost the same all over Bangkok (451 m +/- 1 m at three points 20 km apart). One constant vector is a good first model.
- proj4js 2.23.0 gives the same numbers as PROJ for both the 3-parameter and 7-parameter sets (so proj4js 7-parameter is Position Vector, same as PROJ). Script `proj4js_check.mjs`.

### Inferences
- The Chulalongkorn/Itthi set (204.4, 837.7, 294.7) agrees with EPSG:1304 to about 1 m at Bangkok even though dY differs by 24 m (I checked the near-identical 204.5/837.9/294.8 set). So the Thai-community value and EPSG:1304 agree; EPSG:1812 is the outlier by about 180 m. I suspect 1812 (Auslig) was fitted to a different Indian 1975 realisation. It is not proof. Only a ground check can settle which is right for your file.
- Danger A: PROJ and GDAL 3 choose operations automatically. Today they choose 1812. A different PROJ version could choose differently. A zoning layer converted on two machines may differ by 180 m. Fix: always pin the operation explicitly.
- Danger B: in proj4js there is no EPSG database. If you copy the stock string, you get a silent 400 m error. You must add `+towgs84` yourself.
- Danger C: the Indian-1975 label is often missing. Always read the `.prj`. If the file has no `.prj`, test both hypotheses (WGS84 UTM 47N and Indian 1975 UTM 47N).
- Safest pipeline: do the transformation once, offline, with a pinned transform, and ship only WGS84 lon/lat to the browser. Do not ship Indian 1975 coordinates and do not run proj4js in the page.
- Example pinned commands (not run here; the pipeline text comes from the PROJ pipeline that pyproj printed, the CRS-with-towgs84 form is standard PROJ syntax):
  ```
  # Simple form, pins EPSG:1304 via a custom source CRS
  ogr2ogr -f GeoJSON zones_wgs84.geojson zones_in.shp \
    -s_srs "+proj=utm +zone=47 +a=6377276.345 +rf=300.8017 +towgs84=210,814,289,0,0,0,0 +units=m +no_defs" \
    -t_srs EPSG:4326 -makevalid -lco COORDINATE_PRECISION=6
  # If the file already is WGS84 UTM 47N:  -s_srs EPSG:32647
  ```
  Python alternative (verified): `Transformer.from_pipeline("+proj=pipeline +step +inv +proj=utm +zone=47 +ellps=evrst30 +step +proj=push +v_3 +step +proj=cart +ellps=evrst30 +step +proj=helmert +x=210 +y=814 +z=289 +step +inv +proj=cart +ellps=WGS84 +step +proj=pop +v_3 +step +proj=unitconvert +xy_in=rad +xy_out=deg")` (output order lon, lat).
- How to detect a wrong transform (needed because the numbers look plausible and the error is "only" a few blocks):
  1. Overlay the converted zones on the OSM roads/canals/rail in MapLibre. Zone edges in Thai plans usually follow roads and canals. Look for a constant shift.
  2. Pick 4-6 sharp features (road crossings, railway stations, big canal bends) in both datasets. Compute mean E/N offset. Compare to the signature table above. A vector near (+334, -303) means the CRS label was ignored. A vector near (+357, -182) means the proj4js stock string. A vector near (-181, +50) means 1812 was used where 1304 would be right (or the reverse).
  3. After the right transform, residual offsets should be a few metres to a few tens of metres. A residual that is a constant vector of 10-30 m can be removed with one final translation measured from control points.
- Realistic accuracy: EPSG lists 3-5 m for these operations. Thai papers speak of the transformation as only good to a few metres per axis. Digitising or generalising error from the source map usually dominates (see section 2).

### Gaps
- No primary source tells which operation Thai government agencies (DPT, BMA, RTSD) use for Indian 1975 to WGS84. I could not read the two Chulalongkorn PDFs (one binary, one connection refused), so the Thai parameter sets are only known through secondary summaries.
- I could not confirm whether the DPT/BMA zoning files are Indian 1975, WGS84, or a Thai local grid. This must be read from the real `.prj`. Another researcher covers where the data lives.
- No ground-truth control point set (surveyed point in both datums) was found. So "EPSG:1304 is right and 1812 is wrong at Bangkok" is an inference.
- Not tested: real `ogr2ogr` and `gdalwarp` runs (GDAL was not installed). Their default operation choice should equal PROJ's, but I did not run it.

---

## 2. If zoning exists only as PDF or scanned maps

### Takeaway
It works, but the accuracy is limited by map scale, scan resolution, and colour clean-up, not by GDAL. Georeference against WGS84 landmarks, so the Indian 1975 problem disappears. Expect a few metres to some tens of metres of boundary error and plan a manual clean-up pass. I found no Thai example of this exact workflow.

### Cited Findings
- `gdal_translate -gcp <pixel> <line> <easting> <northing> [elevation]` adds one ground control point per use. `-a_srs` sets the CRS "No reprojection is done." — [gdal_translate docs](https://gdal.org/en/stable/programs/gdal_translate.html)
- `gdalwarp -order 1|2|3` sets polynomial degree (auto if omitted). `-tps` uses thin plate spline. `-refine_gcps` removes outlier GCPs and works only with polynomial. `-r` sets resampling (default `near`; `cubic` for COG). `-dstalpha` makes an alpha band for nodata. `-cutline` cuts to a vector shape. — [gdalwarp docs](https://gdal.org/en/stable/programs/gdalwarp.html)
- QGIS Georeferencer minimum GCPs: Helmert 2, Polynomial 1 3, Projective 4, TPS 10 (theoretical) and more in practice. TPS fits every GCP exactly, so errors in GCPs become local warping. Other methods fit approximately and spread the residual. The manual advises at least four points and "the more the better". — [QGIS 3.28 georeferencer manual](https://docs.qgis.org/3.28/en/docs/user_manual/working_with_raster/georeferencer.html), [QGIS 3.34 manual](https://docs.qgis.org/3.34/en/docs/user_manual/working_with_raster/georeferencer.html)
- `gdal_polygonize.py` makes polygons from connected equal-value pixels. Default is 4-connected; `-8` gives 8-connected. `-mask <file>` marks valid pixels (0 = invalid). `-b <band>`. The attribute field default name is `DN`. — [gdal_polygonize docs](https://gdal.org/en/stable/programs/gdal_polygonize.html)
- A QGIS plugin "Raster Vectorizer" (v0.1.0, experimental, 193 downloads) does median filter, HSV colour classes with k-means, morphological clean-up, then GDAL Polygonize. — [QGIS plugin page](https://plugins.qgis.org/plugins/raster_vectorizer/)
- A Berkeley D-Lab write-up on vectorising historical maps reports that line-to-polygon conversion needed several rounds of manual repair (GRASS `r.to.vect` / QGIS polygonize, then break lines at crossings). — [Berkeley D-Lab](https://dlab.berkeley.edu/news/digitization-historical-maps-age-ai)
- `ogr2ogr -simplify` keeps topology per feature only, so neighbouring zone polygons can open gaps or overlap after simplification. — [ogr2ogr docs](https://gdal.org/en/stable/programs/ogr2ogr.html)

### Inferences
- Recipe (commands not run here):
  1. Rasterise the PDF at 300 dpi or more (`gdal_translate` or `pdftoppm`). Remove the legend and frame by cropping.
  2. Pick 8-15 GCPs spread over the whole sheet. Use road junctions, station buildings, canal and river bends. Read their WGS84 UTM 47N (EPSG:32647) coordinates from OSM. If you use printed grid ticks, they may be Indian 1975: then declare the CRS as EPSG:24047 for those GCPs and transform with the pinned operation from section 1.
  3. `gdal_translate -of VRT -a_srs EPSG:32647 -gcp px ln E N ... in.png in_gcp.vrt`, then `gdalwarp -order 1 -r near -t_srs EPSG:32647 -dstalpha in_gcp.vrt out.tif`. Start with order 1 (or 2). Use `-tps` only if the sheet is clearly warped (old paper) and the GCPs are very good. Use `-r near` so the legend colours stay pure.
  4. Classify colours to the legend palette. Use nearest colour in Lab space with a small distance limit; mark everything else as "other". Thin black roads, labels, and grid lines will split the zones. Fill them with a majority filter or `gdal_sieve` (a standard GDAL tool; its flags were not checked here).
  5. `gdal_polygonize.py -8 -mask valid.tif class.tif zones.shp` then merge by class, simplify with a tool that keeps shared borders (for example mapshaper `-simplify` with shared-border logic; I did not verify this), then reproject to WGS84.
  6. Add the zone code by hand (colour gives only the class group, e.g. yellow = ย.1-ย.4; the exact code needs the printed label).
- The raster has pixel stair-steps. Smooth or simplify by about 1.5 pixels.
- Error budget (arithmetic, not measured): pixel size = (25.4 mm / dpi) x map scale. At 300 dpi, 1 px is 0.085 mm. At 1:10,000 that is 0.85 m. At 1:50,000 it is 4.2 m. A printed zone edge is about 0.3 mm wide, so 3 m at 1:10,000 and 15 m at 1:50,000. Add 1-3 px for GCP picking and 5-20 m for paper or print distortion. Total: about 5-15 m at 1:10,000, 20-50 m at 1:50,000. A plot of 10 m x 20 m can fall on the wrong side of a zone edge.
- Colour classification error: JPEG compression and anti-aliasing blur the edges by 1-2 px. Overlapping hatch (ก.1-ก.3 are green diagonal lines on white) and similar hues (orange vs brown vs light brown) cause wrong classes. Check with a confusion map.
- Straddle logic downstream (section 6) needs clean polygons. Digitised data will have slivers and gaps. Expect to filter parts below 1% of plot area.

### Gaps
- No Thai example of georeferencing and vectorising a Bangkok zoning PDF found. A search for DPT/BMA ArcGIS or WMS services returned nothing usable. The only digitised zoning layer found was a 1992 DTCP layer inside a JICA dataset ([JICA via search](https://openjicareport.jica.go.jp/pdf/11380490_03.pdf), mentioned only in a search summary, not opened).
- No source gives measured accuracy for scanned zoning maps. Figures above are arithmetic.
- `gdal_sieve` flags and mapshaper shared-border behaviour were not verified in this session.

---

## 3. If zoning is an ArcGIS REST service or WMS

### Takeaway
Two modes. Raster tiles from `export` or WMS `GetMap` (quick for display, no lookup, server reprojects). Or pull the features once into GeoJSON with `resultOffset` paging (best for lookup and for styling). A one-time offline export is preferred, because it also lets you control the datum transform.

### Cited Findings
- MapLibre raster sources accept the token `{bbox-epsg-3857}` (tile bbox in EPSG:3857 metres, `minX,minY,maxX,maxY`) for WMS requests. `tileSize` defaults to 512. An experimental `{bbox}` token (map units) is listed for GL JS 6.15.0+. — [MapLibre style spec, sources](https://maplibre.org/maplibre-style-spec/sources/)
- ArcGIS `export` (MapServer): `bbox`, `bboxSR`, `imageSR`, `size` (default 400x400), `format` (png, png32...), `transparent=true` (png and gif only), `layers=show:0,1`, `f=image` streams raw image bytes. If the bbox aspect ratio does not fit `size`, the server adjusts the extent. — [ArcGIS export map](https://developers.arcgis.com/rest/services-reference/enterprise/export-map/)
- ArcGIS `query`: `resultOffset` and `resultRecordCount` work only when the layer has `supportsPagination=true`. `maxRecordCount` is per-response (commonly 1000 or 2000). The response flag `exceededTransferLimit` shows that more pages remain. `f=geojson` is RFC 7946 only if `outSR` is omitted or 4326. `outSR`, `maxAllowableOffset`, `geometryPrecision`, `orderByFields` (needs `supportsAdvancedQueries`), `where=1=1` are available. — [ArcGIS query feature service layer](https://developers.arcgis.com/rest/services-reference/enterprise/query-feature-service-layer/)
- ArcGIS Server allows cross-origin (CORS) requests from any domain by default. An administrator can restrict it with `AllowedOrigins`. Proxies and load balancers in front can add or remove headers. — [Esri: restricting cross domain requests](https://enterprise.arcgis.com/en/server/11.4/administer/windows/restricting-cross-domain-requests-to-arcgis-server.htm), [Esri support 000038664](https://support.esri.com/en-us/knowledge-base/problem-unable-to-access-arcgis-server-map-services-fro-000038664)
- ArcGIS Server publishes WMS under `.../MapServer/WMSServer` and accepts `GetMap` with `REQUEST`, `LAYERS`, `BBOX`. — [Esri WMS in a browser](https://doc.esri.com/en/arcgis-enterprise/latest/administer/communicating-with-a-wms-service-in-a-web-browser.html)
- ZoLa-like precedent: NYC publishes a georeferenced zoning raster as a tile map service next to its vector data. — [NYC georeferenced zoning maps (data.gov)](https://catalog.data.gov/dataset/georeferenced-nyc-zoning-maps)

### Inferences
- Raster source code (pattern; values must be adapted):
  ```js
  map.addSource('zoning-raster', {
    type: 'raster', tileSize: 256,
    tiles: ['https://HOST/arcgis/rest/services/ZONING/MapServer/export?bbox={bbox-epsg-3857}&bboxSR=3857&imageSR=3857&size=256,256&format=png32&transparent=true&f=image']
  });
  // WMS: .../WMSServer?service=WMS&version=1.1.1&request=GetMap&layers=0&styles=&srs=EPSG:3857&bbox={bbox-epsg-3857}&width=256&height=256&format=image/png&transparent=true
  ```
  Use WMS 1.1.1. In WMS 1.3.0 the axis order of some CRSs flips (general WMS knowledge, not re-verified here).
- Raster limits: server does the colour and the reprojection (its own datum choice: could be off by 100s of metres, see section 1), you cannot click-to-zone without a second `identify` call, no 3D drape control, a 256 px tile at zoom 18 is blurry, and each pan is a live server call (government servers can be slow or down). Good only for a quick visual check.
- Feature pull (best): request `f=json` in the layer's native CRS (omit `outSR`) so that you do the datum step yourself, or request `outSR=4326` only if you accept the server's transformation and then test it with section 1. Loop:
  ```
  offset=0
  repeat: GET .../FeatureServer/0/query?where=1%3D1&outFields=*&returnGeometry=true&f=json
          &resultOffset=offset&resultRecordCount=1000&orderByFields=OBJECTID
  until exceededTransferLimit is false (or page is empty)
  ```
  Keep the same `orderByFields` on every page. Convert Esri JSON to GeoJSON offline (GDAL `ESRIJSON` driver, or `@terraformer/arcgis`; both known tools, not tested here). Check the feature count against `returnCountOnly=true`.
- CORS: if the server sends `Access-Control-Allow-Origin`, the browser can load it directly. If it does not (common for government servers, and I could not find a Thai one to test), do a one-time offline export (curl/Python on a laptop), commit the file, host it as static. A proxy (for example a small serverless function) adds an always-on dependency, so use it only if the data must be live. Check the data licence before re-hosting (outside this note's scope).
- If the service is down on demo day, a static copy is the only safe design. Choose offline export.

### Gaps
- I did not find any live Bangkok/DPT ArcGIS REST or WMS endpoint, so there is no tested example against a Thai server, and I could not check whether a Thai server sends CORS headers.
- Whether `supportsPagination` is true on a Thai layer is unknown.

---

## 4. Packaging: GeoJSON vs vector tiles (tippecanoe / PMTiles)

### Takeaway
For a few thousand to about ten thousand zone polygons, plain GeoJSON (gzip, a few MB) is simplest and works. Past roughly 10-15 MB gzipped, or if you also need 3D buildings from tiles, switch the display layer to PMTiles. Keep an unsimplified GeoJSON copy for the plot lookup in either case.

### Cited Findings
- Singapore URA Master Plan 2019 land-use layer on data.gov.sg is one GeoJSON of 166.2 MB. Attributes include `LU_DESC` (land use) and `GPR` (gross plot ratio, stored as text). Licence: Open Data Licence. — [data.gov.sg dataset](https://data.gov.sg/dataset/master-plan-2019-land-use-layer)
- MapLibre GeoJSON source options: `tolerance` (default 0.375, Douglas-Peucker), `buffer` (default 128, range 0-512), `maxzoom` (default 18), `promoteId`, `generateId`. — [MapLibre style spec, sources](https://maplibre.org/maplibre-style-spec/sources/)
- tippecanoe flags: `-o x.pmtiles` writes PMTiles; `-l` layer name; `-zg` guess maxzoom; `-z` / `-Z` max / min zoom (defaults 14 / 0); `-M` tile size cap (default 500K); `-pf` no 200,000-feature limit; `-pk` no tile size limit; `-S` simplification scale (up to about 10 "without too much visible difference"); `-pn` / `--no-simplification-of-shared-nodes` (keeps shared nodes, so shared borders stay joined); `--coalesce-densest-as-needed` (the README says mostly for polygons); `-ae` extend zooms if still dropping; `-E` keeps named attribute when coalescing; `-ai` generate ids (not stable between runs). The cookbook uses `-zg --coalesce-densest-as-needed --extend-zooms-if-still-dropping` for continuous polygons. `--detect-shared-borders` is deprecated. — [tippecanoe README](https://github.com/felt/tippecanoe)
- PMTiles in MapLibre: `import {Protocol} from 'pmtiles'; maplibregl.addProtocol('pmtiles', new Protocol().tile)` (call once), source `{type:'vector', url:'pmtiles://https://host/file.pmtiles'}`; the prefix derives min/max zoom. — [Protomaps docs: MapLibre](https://docs.protomaps.com/pmtiles/maplibre)
- Static hosting of PMTiles needs HTTP Range requests. For a different domain, set CORS: allow GET and HEAD, allow headers `range` and `if-match`, expose `etag`. GitHub Pages works if the repo stays under 1 GB. Cloudflare R2 has no bandwidth fees. — [Protomaps docs: cloud storage](https://docs.protomaps.com/pmtiles/cloud-storage)

### Own measurements (synthetic wavy polygons, script `size_estimate.py`; real data will differ)
| Polygons | Vertices each | Decimals | Raw GeoJSON | gzip |
|---|---|---|---|---|
| 3,000 | 60 | 6 | 4.5 MB | 1.2 MB |
| 10,000 | 60 | 6 | 15.0 MB | 4.2 MB |
| 10,000 | 60 | 5 | 13.8 MB | 3.4 MB |
| 10,000 | 150 | 6 | 35.5 MB | 9.6 MB |
| 30,000 | 60 | 6 | 45.0 MB | 12.5 MB |

### Inferences
- Rule of thumb from the table: each polygon costs about 1.5 KB raw and 0.4 KB gzip at 60 vertices. Six decimals is about 0.1 m; five is about 1 m. Five decimals saves about 20% gzip and is enough for display (0.1 m precision not needed). Keep six for the lookup copy if you split plots on zone borders.
- Real zoning is probably far fewer polygons than parcels. I expect hundreds to a few thousand zone polygons for Bangkok, so GeoJSON of 1-5 MB gzip. Treat as an expectation, not a fact.
- Decision rule: use GeoJSON when gzip < ~10 MB; use PMTiles otherwise. Static hosts (Cloudflare Pages, GitHub Pages) usually gzip JSON for you.
- Example tippecanoe call (not run; flags from the README): `tippecanoe -o zoning.pmtiles -l zoning -Z8 -z15 --coalesce-densest-as-needed --extend-zooms-if-still-dropping --no-simplification-of-shared-nodes zones.geojson`. Use `-pn` so neighbouring zones keep a shared border (no white slits).
- Do not run lookups on vector-tile features. `queryRenderedFeatures` returns tile-clipped and simplified geometry, and a polygon crossing tiles comes back in pieces (general MapLibre behaviour, not re-checked in docs this session). Areas and straddle ratios would be wrong. Load the full GeoJSON for lookup (lazy fetch after first paint), or build a separate flatbush index from it.
- Styling by data: normalise the zone code offline into two properties, `zcls` (Latin key: `Y`, `P`, `I`, `A`, `S`, `E`, `G`) and `zcode` (full Thai code, e.g. `ย.5`). Do not match Thai text in expressions; one extra Latin key avoids Unicode and combining-mark problems.
- Colour table. Official colours as published for the plan (Thai news explainer of the draft 4th revision): yellow ย.1-ย.4; orange ย.5-ย.7; brown ย.8-ย.10; red พ.1-พ.5; purple อ.1-อ.3; green diagonal lines on white ก.1-ก.3; solid green ก.4-ก.5; light brown ศ.1-ศ.2; blue ส. Hex values below are my suggestion, to be matched to the official legend:
  ```js
  const zoneColor = ['match', ['get','zcls'],
    'Y1', '#fff176', 'Y2', '#ffb74d', 'Y3', '#8d6e63',   // ย low / medium / high
    'P',  '#e53935', 'I', '#8e24aa', 'S', '#1e5fbf',     // พ commercial, อ industrial, ส institutional
    'A',  '#7cb342', 'E', '#c8a97a', '#cccccc'];          // ก rural, ศ conservation, fallback
  ```
  Use `fill-pattern` (a sprite image; needs power-of-two size) for the green-on-white hatch of ก.1-ก.3.

### Gaps
- Real polygon counts and sizes of the Bangkok layer are unknown until the data is in hand.
- tippecanoe was not run. File sizes for PMTiles are not measured.
- Conflict on colour of ศ: the research brief says olive; the Thai explainer says light brown (สีน้ำตาลอ่อน) for ศ.1-ศ.2 ([Bangkok Insight](https://www.thebangkokinsight.com/news/business/properties/1269106/)). The same source describes the 4th revision draft, not the 2013 plan. The explainer says ศ.1-ศ.2 are light brown in the 2013 plan too ([search summary of Thansettakij](https://www.thansettakij.com/real-estate/650682)). Use the legend of whichever plan version you ship. Also อ.3 is called "สีเม็ดมะปราง" in the same article; I could not confirm what hue that is.

---

## 5. Rendering in 3D: zone fills, outlines, labels, envelope solids

### Takeaway
Put the zoning fill layer below the building extrusion layer (use `beforeId`). Draw outlines as a separate line layer. Bangkok is flat, so skip terrain. For an allowed-envelope solid, a second `fill-extrusion` layer is enough for prisms; use Three.js only for sloped faces.

### Cited Findings
- Draw order from MapLibre painter source (v5.24.0): the painter runs offscreen, then an opaque pass (top to bottom), then a translucent pass (bottom to top). Fill and fill-extrusion are drawn by layer order with no special case. Fill layers below the first 3D layer get a depth band, so 3D geometry hides them. Fill layers ABOVE the first 3D layer get no depth test and are painted over what is under them (including buildings). 3D layers' depth range sits in front of every 2D band. — [painter.ts, maplibre-gl 5.24.0](https://cdn.jsdelivr.net/npm/maplibre-gl@5.24.0/src/render/painter.ts)
- With terrain on (render-to-texture), no 2D layer gets depth; all layers draw bottom to top, and each layer is first offered to the render-to-texture path. — same source
- Style properties: `fill-opacity` covers the whole layer including the stroke. `fill-outline-color` needs `fill-antialias` and is a 1 px line. `fill-sort-key` orders features inside one layer (higher on top). `line-offset` positive insets polygon outlines, negative outsets. `fill-extrusion-opacity`: overlapping extrusions "don't show through each other", only the nearest surface is drawn. `fill-extrusion-color` ignores alpha. `fill-extrusion-base` must not exceed `-height`. `fill-extrusion-pattern` is projected from above onto roofs. — [MapLibre style spec, layers](https://maplibre.org/maplibre-style-spec/layers/)
- Mapbox docs: fill layers draped over terrain are drawn below symbols whatever their slot. Mapbox issue #3324 traces extrusion z-fighting to overlapping extrusions with different heights and bases. — [Mapbox layer rendering order](https://docs.mapbox.com/help/troubleshooting/layer-rendering-order), [mapbox-gl-js #3324](https://github.com/mapbox/mapbox-gl-js/issues/3324)
- Custom 3D layer with Three.js: a plain object with `type: 'custom'` and `renderingMode: '3d'`; `onAdd` creates camera and scene; the renderer uses the map's own canvas and GL context; position by lng/lat origin with `MercatorCoordinate.meterInMercatorCoordinateUnits()`. The layer must be marked 3D to get a proper depth buffer. Example pages pin different versions (maplibre-gl 6.8.0 with three 0.169.0, and maplibre-gl 5.23.0 with three 0.183.0). — [MapLibre three.js example](https://maplibre.org/maplibre-gl-js/docs/examples/add-a-3d-model-using-threejs/), [shadow variant](https://maplibre.org/maplibre-gl-js/docs/examples/add-a-3d-model-with-shadow-using-threejs/)
- Bangkok is "flat and low-lying, with an average elevation of 1.5 m". — [Wikipedia: Bangkok](https://en.wikipedia.org/wiki/Bangkok)

### Inferences
- Layer order recipe. Find the ids with `map.getStyle().layers` (I did not check OpenFreeMap's ids). Then:
  ```js
  const firstBuilding3d = /* id of the base style's fill-extrusion layer */;
  map.addLayer({id:'zoning-fill', type:'fill', source:'zoning',
    paint:{'fill-color': zoneColor, 'fill-opacity': 0.45}}, firstRoadOrBuildingLayerId);
  map.addLayer({id:'zoning-line', type:'line', source:'zoning',
    paint:{'line-color':'#333','line-width':['interpolate',['linear'],['zoom'],10,0.3,16,1.2]}}, firstBuilding3d);
  map.addLayer({id:'zoning-label', type:'symbol', source:'zoning',
    layout:{'text-field':['get','zcode'],'text-font':[/* a font that has Thai glyphs */],'text-size':12}});
  ```
  Put the fill under roads if you want roads to stay visible, and under the building extrusion so buildings are not tinted flat. If a fill must sit above buildings, expect it to paint over them (no depth test above the first 3D layer).
- Why z-fighting is not a problem for the fill: a 2D fill gets its own depth band that is behind all 3D geometry, so a ground fill under a building footprint cannot flicker with the building base. Z-fighting does appear between two overlapping extrusions with equal or near-equal faces (Mapbox #3324). So: draw the envelope solid 5-10 cm inset from the plot edge, or give it a slightly different height from the building at the same place, or make it a wireframe (line layer on the roof outline).
- Thai text labels need a glyph source with Thai coverage (the OpenFreeMap/Protomaps glyph set was not checked). Test early; fallback is to draw labels as sprite images or as HTML markers.
- Fill transparency: set it in the layer (`fill-opacity`), not in the colour alpha for the stroke; use a line layer for outlines because `fill-outline-color` is 1 px and goes with the layer opacity.
- Terrain: not needed. Bangkok is about 1.5 m average elevation. Adding terrain adds a DEM source, render-to-texture cost, and different draw order rules (all layers bottom to top, no depth for 2D). Skip it. If you must, test that buildings and the draped fills still sit right.
- Envelope solid, simplest path: for a prism (flat roof at one height limit) use one `fill-extrusion` layer from the plot polygon (or the buildable part after setbacks) with `fill-extrusion-height` = allowed height and `fill-extrusion-opacity` about 0.35. A setback-stepped or sloped-plane envelope (for example height limited by angle from road width) cannot be a prism. Options: stack several prisms (layers of steps), or write one Three.js custom layer with an extruded mesh. Use Three.js only if stepped prisms look too crude. This follows the instruction to prefer the simplest solution.
- Use `renderingMode: '3d'` in the custom layer so the depth buffer lets buildings hide parts of the envelope.

### Gaps
- No tested rendering of zoning fill plus extrusions in MapLibre was found in docs, and I did not run a browser. The "fill below first 3D layer" rule comes from reading the painter source, not from a visual test.
- OpenFreeMap layer ids and its glyph coverage for Thai were not checked.
- Version difference: the style spec text references GL JS 6.x features (`{bbox}` token in 6.15.0, data-driven `fill-extrusion-opacity` in 6.20.0), while the prior stack note says v5.24.x. Pin one version and test.

---

## 6. Lookup in the browser: point, plot polygon, straddle, 500 m, road width

### Takeaway
Flatbush for candidates, `booleanIntersects` to filter, `intersect` plus `area` to split a plot by zone. This ran in about 10 ms for 12,000 polygons in Node. The plot-straddling rule (each part follows its own zone) is easy to compute; slivers, gaps and "touching" results need guards.

### Cited Findings
- Turf `booleanIntersects` is the most permissive predicate: true when two geometries share at least one point (so an edge-touch counts). Its `ignoreSelfIntersections` default is reported differently by two sources. — [atlas.co summary](https://atlas.co/functions/turf/turf-boolean-intersects/), [socket.dev](https://socket.dev/npm/package/@turf/boolean-intersects/overview/^7.1.0-alpha.70+948cdafaf)
- Turf `intersect` (v7) takes ONE FeatureCollection of two Polygon/MultiPolygon features, returns a Feature or `null` if no overlap. — [Turf intersect](https://turfjs.org/docs/api/intersect)
- Turf has `booleanPointInPolygon` with an `ignoreBoundary` option. One guide recommends a bbox index (rbush or flatbush) first, then the exact predicate. Flatbush is a fast static 2D index; rbush is dynamic; `geojson-flatbush` wraps it for GeoJSON with bbox and nearest-neighbour queries. — [Turf docs list via tessl](https://tessl.io/registry/tessl/npm-turf--turf/files/docs/boolean-operations.md), [geojson-flatbush](https://www.npmjs.com/package/geojson-flatbush)

### Own measurements (script `lookup_probe.mjs`, Node 26, Turf 7.5.1, flatbush; synthetic 12,000-polygon grid over Bangkok)
- Build flatbush index: 16 ms. First lookup (bbox search, `booleanIntersects`, `intersect`, `area`) for a 40 m x 60 m plot on a corner shared by 4 zones: about 11 ms, including JIT warm-up. The 4 parts were 598.9 m2 each (25% each); sum 2395.8 m2 equals the plot area.
- `turf.area` is geodesic, so it matches metres without reprojection. `turf.buffer(point, 0.5, {units:'kilometers'})` gave a 500 m circle. `turf.pointToLineDistance(..., {units:'meters'})` found the nearest of two test roads (111 m vs 334 m). `turf.pointToPolygonDistance` exists in this version.

### Inferences
- Algorithm (browser):
  1. Load zones GeoJSON; build flatbush from each feature's bbox (`turf.bbox`).
  2. Click point: `idx.search(x,y,x,y)` then `booleanPointInPolygon` on candidates. If a point lies exactly on a border (`ignoreBoundary:false` counts it as inside), both zones can match; pick by a rule and show a warning.
  3. Drawn plot: bbox search, then `booleanIntersects`, then `intersect(featureCollection([zone, plot]))` and `turf.area`. Return a list `{zcode, area, share}`.
  4. Guard rails: drop parts under about 1% of the plot area (digitising noise) or under about 1 m2; show "unzoned %" = 100 - sum of shares (gaps in the data); wrap `intersect` in try/catch (invalid or self-touching polygons can throw; repair offline with `ogr2ogr -makevalid`); `booleanIntersects` returns true for an edge-touch, so do not trust it alone, always check the intersect area.
- Straddle rule: report each part with its own zone, area share, and its own limits (the Thai rule, each part follows its own zone, comes from the brief, not verified here). Pass each part, not one blended number, to the envelope step. Show a "check with the authority" flag when the smaller part is > 5-10% of the plot and the plot is within the data's positional error of a border (section 2 and 1 give that error: 5-50 m).
- 500 m station rule: the buffer is easy. What to measure is a legal question: nearest plot edge to station, plot centroid, or any part inside. Compute all three and show them. Use `pointToPolygonDistance` for edge distance. For walking distance (not straight line) you need a street graph, which is a bigger job and not static-hosting friendly. Treat straight-line 500 m as a first approximation and label it so.
- Nearest road and road width: index road segments with flatbush (bbox of each segment, then `pointToLineDistance` on the nearest 10). Road width comes from tags (OSM `width` or `lanes`), which is sparse in Bangkok; the legal width of public right-of-way is a data issue, not a code issue. Show a "width unknown" state instead of guessing.
- Data to ship for lookup: zones (full precision, GeoJSON), station points, road lines clipped to the area of interest. Total is small (a few MB gzip) and runs fully in the browser on static hosting.

### Gaps
- No browser benchmark for large polygons (complex real zones with thousands of vertices) was measured. `intersect` cost grows with vertex count.
- Turf's `intersect` precision on near-coincident edges (shared borders) was not tested. Real zone data may produce slivers of a few cm2.
- The legal measure for station distance and the road-width rule are Thai-law questions covered by other researchers.

---

## 7. How similar tools do it, and patterns to reuse

### Takeaway
All of them keep the zoning layer as simple vector polygons with a zone code, join rules by code from a separate table, and look up a plot by a parcel ID or a drawn polygon. The reusable pattern is "layers as data, rules as data, lookup by parcel". I found no public interactive plot-level zoning viewer for Bangkok.

### Cited Findings
- NYC ZoLa is an Ember.js single-page app. It asks the Labs Layers API for "layer groups" (bundles of Mapbox GL style layers); the API also returns "sources" with SQL definitions; tile URLs come from the Carto Maps API as anonymous vector-tile maps. Lot lookup is by BBL (a 10-digit borough-block-lot id) through a `/bbl/:bbl` route; a separate search API gives autocomplete. — [labs-zola README](https://github.com/NYCPlanning/labs-zola)
- ZoLa stack (Planning Labs): PostGIS and Leaflet with vector tiles and GL rendering; Carto tables styled in MapboxGL; over 30 layers including zoning districts, flood zones and 3D buildings. — [NYC Planning Labs via search](https://medium.com/nycplanninglabs/our-modern-foss-spatial-stack-9ff2e68a9f8f) (page itself returned 403; claims are from the search-tool summary), [NYC DCP ZoLa page](https://www.nyc.gov/site/planning/data-maps/zola.page)
- Singapore: URA Master Plan 2019 land-use is open data (GeoJSON 166.2 MB, attributes `LU_DESC`, `GPR`), plus separate open layers for SDCP building height control, urban design area and civic district. Later plan data is labelled DMP25. — [data.gov.sg dataset](https://data.gov.sg/dataset/master-plan-2019-land-use-layer), [data.gov.sg listing](https://data.gov.sg/collections/1719/view)
- Japan PLATEAU: CityGML is the base format; 3D Tiles and MVT are converted from it for WebGIS; GeoJSON and FGDB for GIS software. Feature sets include urban planning decisions (prefix `urf`) and land use (`luse`). Not every city has every converted format; attributes vary by city. The spec has a use-district element (`urf:UseDistrict`) — an inference that it equals 用途地域. — [PLATEAU learning page](https://www.mlit.go.jp/plateau/learning/tpc03-1/), [PLATEAU standard spec section](https://www.mlit.go.jp/plateaudocument/toc4/toc4_10/toc4_10_03/toc4_10_03_03)
- Autodesk Forma with Zoneomics: select a parcel by address or by drawing a polygon; zoning-responsive building envelopes are generated and saved in a library. TestFit shows FAR, lot coverage and easements as overlays and the buildable area shrinks as you add limits. A Medium prototype for NYC derives the envelope from lot geometry, finds frontage from the nearest road, then sets setbacks and height. — [Autodesk Forma blog](https://www.autodesk.com/blogs/design-with-forma/autodesk-and-zoneomics-partner-to-bring-zoning-responsive-building-envelopes-to-forma/), [Medium parametric zoning tool](https://medium.com/generative-design-course/parametric-zoning-tool-06b9565e2bca)
- plan4bangkok.com is a Thai WordPress/Elementor site by the BMA City Planning office and consultant Chotichinda for the 4th revision draft: documents, schedule and display locations; the capture showed no interactive map, no plot search; users are told to phone or email for plot questions. — [plan4bangkok.com](https://www.plan4bangkok.com)
- Bangkok plan status: 2013 plan is current; draft 4th revision announced 8 Dec 2023, submitted to DPT June 2025, 90-day public display planned from June 2026, promulgation expected mid-2027. — [Wikipedia: Bangkok Comprehensive Plan](https://en.wikipedia.org/wiki/Bangkok_Comprehensive_Plan). BMA says about 90% of zoning classes stay unchanged. — [Nation Thailand](https://www.nationthailand.com/news/general/40062056) (from a search summary)

### Inferences
- Patterns to reuse:
  1. Layers as data: describe each overlay (zoning, stations, roads) as a small JSON config (source, style, filter, legend) and build MapLibre layers from it (ZoLa Layers API idea, but static JSON files).
  2. Join rules by code: keep zone geometry with only `zcode`, and keep the rules (FAR, height, OSR, use) in a separate JSON table keyed by `zcode`. Then a plan revision changes one file.
  3. Lookup by a stable key plus by drawn polygon. ZoLa uses BBL. Bangkok has no open parcel layer that I found, so a drawn polygon or a clicked point is the entry.
  4. Show attribute `GPR`-like numbers as part of the zone data when a plan states them (Singapore carries plot ratio in the zoning layer).
  5. Keep vector data per feature set and tile it only when large (ZoLa and PLATEAU tile everything because they cover whole cities; Bangkok zoning does not need it).
  6. Show a clear "indicative only" label: Singapore's dataset itself says "indicative land use polygon layer".
  7. Envelope generation (Forma, TestFit, Medium prototype): plot polygon in, road frontage from nearest road, setbacks, then extrude. The same four steps fit section 5 and 6.
- Version risk: the Bangkok plan has a 2013 version and a pending 4th revision. Tag the layer with plan version and date and make the colour/code legend part of the data.

### Gaps
- No technical write-ups of the URA Space / OneMap overlay internals found. Search returned only data.gov.sg listings.
- No source describes how Giraffe or Archistar do zoning lookup; only Forma/Zoneomics and TestFit descriptions from vendor blogs.
- The NYC Planning Labs Medium post could not be read directly (403). Its content here is from a search summary. ZoLa has moved on (the Carto-based tile setup may be outdated; check the repo).
- PLATEAU: I found no page that explains drawing 用途地域 on the web; only formats and feature sets.
- plan4bangkok: no map found. There may be a separate BMA or DPT portal with a lookup that I did not find.

---

## End-to-end checklist (for the report writer)

1. Get the file. Read the `.prj`. If missing, assume nothing.
2. Transform to WGS84 once, offline, with a pinned operation (section 1). Never ship Indian 1975 to the browser.
3. Validate: overlay on OSM roads and canals, measure the offset at 4-6 points, compare with the signature table. Accept only if offset is within about 10-30 m.
4. Repair geometry (`-makevalid`), add `zcls` and `zcode`, keep 6 decimals for the lookup copy, 5 for display.
5. Package: GeoJSON if under about 10 MB gzip; else PMTiles for display plus GeoJSON for lookup.
6. Style: fill below the first 3D layer, line layer for edges, labels with a Thai-capable font; ก hatch via `fill-pattern`.
7. Lookup in browser: flatbush, `booleanIntersects`, `intersect`, `area`; guard slivers, gaps, edge-touch; show per-part results.
8. Show confidence: data vintage (2013 plan vs 4th revision), positional error (5-50 m), and "indicative only".
