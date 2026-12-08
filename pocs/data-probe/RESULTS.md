# Bangkok open map data probe

Measured on 2026-12-07. Overture release `2026-11-18.0`, schema `v2.0.0`. The two regional boxes include everything within their edges, including areas outside the corresponding administrative boundaries. [Overture release notes](https://docs.overturemaps.org/blog/2026/11/18/release-notes/)

| Area | West | South | East | North |
| --- | ---: | ---: | ---: | ---: |
| Bangkok proper (BMA) | 100.3279 | 13.4939 | 100.9385 | 13.9551 |
| Bangkok metropolitan region (BMR) | 99.85 | 13.40 | 101.00 | 14.35 |
| Silom and Sathorn test area | 100.525 | 13.718 | 100.540 | 13.728 |

## Overture

DuckDB 2.0.1 loaded `httpfs` and `spatial`. STAC partition bounds selected candidate S3 GeoParquet files, and each query filtered the `bbox` column. The test counts features whose bounds overlap the box. A polygon or line can cross a box edge, and its full geometry stays in the export. The BMA and Silom building queries reuse the BMR scan.

### Building footprints and heights

| Area | Buildings | With `height` | With `num_floors` | With both | Median height | 90th percentile | Maximum height |
| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| BMA | 3,019,555 | 1,210 (0.040%) | 24,064 (0.797%) | 1,066 | 7.00 m | 76.00 m | 317.95 m |
| BMR | 5,314,317 | 2,005 (0.038%) | 25,088 (0.472%) | 1,419 | 7.00 m | 28.60 m | 317.95 m |
| Silom and Sathorn | 3,146 | 13 (0.413%) | 871 (27.686%) | 9 | 12.00 m | 141.20 m | 181.00 m |

| `sources[].dataset` | BMA buildings | BMR buildings |
| --- | ---: | ---: |
| Google Open Buildings | 2,041,693 (67.616%) | 3,724,839 (70.091%) |
| Microsoft ML Buildings | 530,599 (17.572%) | 1,050,986 (19.777%) |
| OpenStreetMap | 447,263 (14.812%) | 538,492 (10.133%) |

| Other building metric | Count |
| --- | ---: |
| BMA `building_part` features | 1,298 |

Each source counts a building once. A building with multiple datasets can appear in more than one source row. The height distribution uses only nonnull `height` values. The probe measures whether values are present. Height accuracy would require a separate survey comparison. [Overture buildings guide](https://docs.overturemaps.org/guides/buildings/)

### Places in BMA

| Metric | Rows | Share of all places |
| --- | ---: | ---: |
| Total | 524,062 | 100.00% |
| Has a primary name | 524,062 | 100.00% |
| Primary name contains Thai script | 331,772 | 63.31% |
| Has a tagged English name variant | 2,390 | 0.46% |
| Has Thai in the primary name and a tagged English variant | 2,063 | 0.39% |
| Has a place address entry | 524,062 | 100.00% |
| Has a nonblank freeform place address | 426,242 | 81.33% |
| Has a confidence score | 524,062 | 100.00% |

Of the 331,772 places with Thai in the primary name, 0.62% have a tagged English variant. English coverage counts nonblank names with language `en` or an `en-` variant in `names.common` or `names.rules`. A primary name can itself be English, and this count makes no language inference from primary names. Place address entries are fields on POI records. [Overture places guide](https://docs.overturemaps.org/guides/places/)

| Rank | Primary taxonomy category | Places |
| ---: | --- | ---: |
| 1 | `restaurant` | 42,878 |
| 2 | `thai_restaurant` | 17,918 |
| 3 | `historic_site` | 16,755 |
| 4 | `coffee_shop` | 16,076 |
| 5 | `lodging` | 12,195 |
| 6 | `shopping` | 10,443 |
| 7 | `professional_service` | 10,224 |
| 8 | `party_and_event_planning` | 9,996 |
| 9 | `cafe` | 9,397 |
| 10 | `beauty_salon` | 9,129 |
| 11 | `automotive_repair` | 8,997 |
| 12 | `real_estate_service` | 8,072 |
| 13 | `spa` | 7,504 |
| 14 | `hotel` | 6,549 |
| 15 | `convenience_store` | 6,183 |
| 16 | `auto_dealer` | 5,798 |
| 17 | `hospital` | 5,649 |
| 18 | `ramen_restaurant` | 5,203 |
| 19 | `government_office` | 5,125 |
| 20 | `clothing_store` | 4,632 |

| Confidence range | Places | Share |
| --- | ---: | ---: |
| 0.0 to <0.1 | 9,311 | 1.78% |
| 0.1 to <0.2 | 15,633 | 2.98% |
| 0.2 to <0.3 | 34,397 | 6.56% |
| 0.3 to <0.4 | 39,274 | 7.49% |
| 0.4 to <0.5 | 43,537 | 8.31% |
| 0.5 to <0.6 | 71,650 | 13.67% |
| 0.6 to <0.7 | 63,879 | 12.19% |
| 0.7 to <0.8 | 105,298 | 20.09% |
| 0.8 to <0.9 | 80,246 | 15.31% |
| 0.9 to <1.0 | 60,819 | 11.61% |
| 1.0 | 18 | <0.01% |
| Missing | 0 | 0.00% |

| Minimum | 10th percentile | Median | 90th percentile | Maximum |
| ---: | ---: | ---: | ---: | ---: |
| 0.0129 | 0.2829 | 0.6748 | 0.9122 | 1.0000 |

The confidence score estimates whether the place exists. [Overture places guide](https://docs.overturemaps.org/guides/places/)

### Addresses and transportation in BMA

| Addresses theme metric | Rows |
| --- | ---: |
| Address features in BMA | 0 |
| Address features in the wider Thailand bbox, 97.0, 5.5, 106.0, 21.0 | 0 |

A segment counts as named when it has a nonblank primary name, common name, or naming-rule value.

| Subtype | Class | Segments | Named | Named share |
| --- | --- | ---: | ---: | ---: |
| All | All | 569,443 | 119,994 | 21.07% |
| `road` | `residential` | 347,619 | 72,395 | 20.83% |
| `road` | `service` | 125,225 | 1,227 | 0.98% |
| `road` | `secondary` | 17,778 | 15,687 | 88.24% |
| `road` | `footway` | 16,546 | 890 | 5.38% |
| `road` | `tertiary` | 16,335 | 14,191 | 86.87% |
| `road` | `primary` | 11,804 | 9,830 | 83.28% |
| `road` | `unknown` | 9,933 | 2 | 0.02% |
| `road` | `unclassified` | 6,455 | 2,835 | 43.92% |
| `road` | `track` | 5,006 | 62 | 1.24% |
| `road` | `path` | 4,643 | 624 | 13.44% |
| `road` | `steps` | 3,079 | 51 | 1.66% |
| `road` | `trunk` | 1,593 | 1,166 | 73.20% |
| `road` | `motorway` | 1,385 | 460 | 33.21% |
| `rail` | `standard_gauge` | 619 | 133 | 21.49% |
| `road` | `cycleway` | 473 | 107 | 22.62% |
| `rail` | `subway` | 358 | 36 | 10.06% |
| `road` | `pedestrian` | 307 | 111 | 36.16% |
| `rail` | `unknown` | 102 | 68 | 66.67% |
| `water` | (unset) | 90 | 84 | 93.33% |
| `rail` | `monorail` | 80 | 24 | 30.00% |
| `road` | `living_street` | 9 | 9 | 100.00% |
| `road` | `bridleway` | 2 | 0 | 0.00% |
| `rail` | `light_rail` | 2 | 2 | 100.00% |

The `unknown` class totals 10,035 segments across roads and rail. Of those, 70 have a name (0.70%).

### Query timings and range reads

Times cover query execution and result retrieval, with STAC lookups outside the timer. Local queries read a temporary DuckDB table. Row groups and bytes come from DuckDB's remote query profiles.

| Query | Time | STAC files selected | Parquet row groups read | Bytes read from S3 |
| --- | ---: | ---: | ---: | ---: |
| BMR building scan | 394.0162 s | 3 of 512 | 154 of 384 | 606,637,162 |
| BMA building coverage and height distribution | 0.0170 s |  |  |  |
| BMA building sources | 0.0929 s |  |  |  |
| BMR building coverage and height distribution | 0.0229 s |  |  |  |
| BMR building sources | 0.1479 s |  |  |  |
| Silom building coverage and height distribution | 0.0039 s |  |  |  |
| BMA GeoParquet export | 2.5018 s |  |  |  |
| Silom building scan for export retry | 8.7094 s | 1 of 512 | 1 of 128 | 4,506,169 |
| Silom GeoJSON export | 0.0315 s |  |  |  |
| BMA place scan | 158.1468 s | 1 of 16 | 29 of 256 | 80,691,197 |
| BMA place names and confidence summary | 0.0583 s |  |  |  |
| Top 20 place categories | 0.0137 s |  |  |  |
| Place confidence histogram | 0.0800 s |  |  |  |
| Place sample export | 0.2279 s |  |  |  |
| BMA building parts | 5.1476 s | 1 of 1 | 1 of 256 | 1,761,981 |
| BMA and wider Thailand addresses | 14.9272 s | 1 of 64 | 1 of 256 | 1,031,386 |
| BMA transportation segments | 153.0429 s | 1 of 128 | 38 of 128 | 30,655,221 |

DuckDB reported 725,283,116 bytes read across the six successful remote queries. The Overture tile retry transferred 220 MB across 29 requests, per the PMTiles CLI. [Query profiles](data/overture/queries/) · [Tile extract log](data/tiles/overture/bma-retry/extract.log)

## OpenStreetMap via Overpass

The Asia Overpass endpoint returned the three building counts with an OSM snapshot of 2026-12-06 21:21:20 UTC. Each count includes nodes, ways, and relations. The POI definition requires a `name` tag and at least one of `amenity`, `shop`, `tourism`, or `office`. The query counts each element once. [Public Overpass instances](https://wiki.openstreetmap.org/wiki/Overpass_API#Public_Overpass_API_instances)

| BMA metric | OSM elements | Share |
| --- | ---: | ---: |
| All elements tagged `building` | 472,669 | 100.00% |
| Buildings with `height` | 1,224 | 0.26% of buildings |
| Buildings with `building:levels` | 24,119 | 5.10% of buildings |
| Named POIs | 26,831 | 100.00% |
| Named POIs with `name:en` | 9,801 | 36.53% of named POIs |

These counts use tag presence. They include any value for each selected tag. The first request returned the three building counts and a timeout after 130.18 seconds. The POI-only request returned both POI counts in 37.84 seconds. The two responses report the same OSM snapshot. [Building response](data/overpass/ovp.dresel.systems/indexed/response.txt) · [POI response](data/overpass/ovp.dresel.systems/pois/response.txt)

| Geofabrik file | HEAD content length | MB |
| --- | ---: | ---: |
| Thailand `thailand-latest.osm.pbf`, resolved to `thailand-261206.osm.pbf` | 331,313,667 bytes | 331.31 |

The final HEAD returned HTTP 200 and advertised last modification at 2026-12-07 00:10 UTC. Only headers were retrieved. [Geofabrik Thailand](https://download.geofabrik.de/asia/thailand.html)

## Basemap extracts

| Archive | Bytes | MB | Zoom range | Addressed tiles | Tile entries | Unique tile contents | Extract time |
| --- | ---: | ---: | --- | ---: | ---: | ---: | ---: |
| Protomaps BMA | 43,101,347 | 43.10 | 0 to 15 | 3,376 | 3,343 | 3,317 | 81.91 s |
| Protomaps BMR | 71,478,968 | 71.48 | 0 to 15 | 12,994 | 12,205 | 12,099 | 96.01 s |
| Overture buildings BMA | 210,205,297 | 210.21 | 8 to 14 | 874 | 874 | 874 | 367.42 s |

Both Protomaps extracts passed `pmtiles verify`. They use Protomaps Basemap 4.15.2, with OpenStreetMap data as of 2026-12-07 04:00 UTC. `MB` means 1,000,000 bytes throughout. [Protomaps builds](https://maps.protomaps.com/builds/) · [Overture PMTiles](https://docs.overturemaps.org/examples/overture-tiles/)

The Protomaps logs report 45 MB transferred for BMA and 75 MB for BMR. The successful DuckDB reads and three completed tile extracts account for about 1.07 GB of measured transfers. [BMA extract log](data/tiles/bma/extract.log) · [BMR extract log](data/tiles/bmr/extract.log)

The Overture extract uses the published maximum zoom of 14. The extractor initially wrote a minimum zoom of 0, while the lowest tile was at zoom 8. I set the header's minimum and center zoom to 8. The repaired file passed `pmtiles verify`. All three archives returned a gzip-compressed vector tile with building data at `14/12767/7561` in Silom. [Overture extract](data/tiles/overture/bma-retry/overture-buildings-bma.pmtiles) · [Verification after edit](data/tiles/overture/bma-retry/verify-repaired.txt)

<details>

<summary>pmtiles show for Protomaps BMA</summary>

```text
pmtiles spec version: 3
tile type: mvt
bounds: (long: 100.327900, lat: 13.493900) (long: 100.938500, lat: 13.955100)
min zoom: 0
max zoom: 15
center: (long: 100.633200, lat: 13.724500)
center zoom: 0
addressed tiles count: 3376
tile entries count: 3343
tile contents count: 3317
clustered: true
internal compression: gzip
tile compression: gzip
attribution <a href="https://www.openstreetmap.org/copyright" target="_blank">&copy; OpenStreetMap</a>
planetiler:osm:osmosisreplicationseq 124773
planetiler:osm:osmosisreplicationurl https://planet.osm.org/replication/hour/
planetiler:version 0.10.2
version 4.15.2
description Basemap layers derived from OpenStreetMap and Natural Earth
name Protomaps Basemap
pgf:devanagari:name NotoSansDevanagari-Regular
pgf:devanagari:version 1
planetiler:buildtime 2026-03-28T14:41:39.524Z
planetiler:githash 0e5588c4a6e8c29a270a33afe8df62027d889604
planetiler:osm:osmosisreplicationtime 2026-12-07T04:00:00Z
type baselayer
vector_layers <object, use --metadata to view full JSON metadata>
```

</details>

<details>

<summary>pmtiles show for Protomaps BMR</summary>

```text
pmtiles spec version: 3
tile type: mvt
bounds: (long: 99.850000, lat: 13.400000) (long: 101.000000, lat: 14.350000)
min zoom: 0
max zoom: 15
center: (long: 100.425000, lat: 13.875000)
center zoom: 0
addressed tiles count: 12994
tile entries count: 12205
tile contents count: 12099
clustered: true
internal compression: gzip
tile compression: gzip
attribution <a href="https://www.openstreetmap.org/copyright" target="_blank">&copy; OpenStreetMap</a>
pgf:devanagari:name NotoSansDevanagari-Regular
pgf:devanagari:version 1
planetiler:githash 0e5588c4a6e8c29a270a33afe8df62027d889604
planetiler:osm:osmosisreplicationtime 2026-12-07T04:00:00Z
planetiler:version 0.10.2
description Basemap layers derived from OpenStreetMap and Natural Earth
name Protomaps Basemap
planetiler:buildtime 2026-03-28T14:41:39.524Z
planetiler:osm:osmosisreplicationseq 124773
planetiler:osm:osmosisreplicationurl https://planet.osm.org/replication/hour/
type baselayer
version 4.15.2
vector_layers <object, use --metadata to view full JSON metadata>
```

</details>

<details>

<summary>pmtiles show for Overture buildings BMA after the header edit</summary>

```text
pmtiles spec version: 3
tile type: mvt
bounds: (long: 100.327900, lat: 13.493900) (long: 100.938500, lat: 13.955100)
min zoom: 8
max zoom: 14
center: (long: 100.633200, lat: 13.724500)
center zoom: 8
addressed tiles count: 874
tile entries count: 874
tile contents count: 874
clustered: true
internal compression: gzip
tile compression: gzip
planetiler:version 0.10.2
type overlay
vector_layers <object, use --metadata to view full JSON metadata>
attribution <a href="https://www.openstreetmap.org/copyright" target="_blank">&copy; OpenStreetMap</a> <a href="https://docs.overturemaps.org/attribution" target="_blank">&copy; Overture Maps Foundation</a>
description tiles.version=1.1.4
name Overture buildings
planetiler:buildtime 2026-03-28T14:35:36.815Z
planetiler:githash 0e5588c4a6e8c29a270a33afe8df62027d889604
```

</details>


## Exports

| File | Rows or features | Bytes | Contents |
| --- | ---: | ---: | --- |
| [silom_buildings.geojson](out/silom_buildings.geojson) | 3,146 | 1,448,333 | ID, geometry, height, floors, `names.primary`, class, and source datasets. 13 have height. |
| [bma_places_sample.json](out/bma_places_sample.json) | 50,000 | 10,038,720 | ID, primary name, tagged English name if present, category, longitude, and latitude. 228 have tagged English names. |
| [bma_buildings.parquet](out/bma_buildings.parquet) | 3,019,555 | 239,087,715 | ID, WKB geometry, height, and floors. Zstd-compressed GeoParquet 1.0.0. |

The places sample uses a stable sort by hash of ID before the 50,000-row limit. The BMA GeoParquet contains every matching footprint and preserves null heights and floors. I checked row counts, field names, and height coverage in the exports.

## Geocoders

Scoring required the intended mall, temple, street, or tower as the first result. The adjacent MahaNakhon CUBE shopping center counted as a miss for the tower. [Siam Paragon](https://en.wikipedia.org/wiki/Siam_Paragon) · [Wat Arun](https://en.wikipedia.org/wiki/Wat_Arun) · [Silom Road](https://en.wikipedia.org/wiki/Si_Lom_Road) · [King Power Mahanakhon](https://en.wikipedia.org/wiki/King_Power_Mahanakhon)

| Service | Query | Top result | Latitude | Longitude | Correct? | Time |
| --- | --- | --- | ---: | ---: | --- | ---: |
| Photon | Siam Paragon | Siam Paragon | 13.7467785 | 100.5349540 | Yes | 1.188 s |
| Photon | สยามพารากอน | No result | | | No | 2.312 s |
| Photon | Wat Arun | วัดอรุณ | 13.7438976 | 100.4885137 | Yes | 1.109 s |
| Photon | วัดอรุณ | วัดอรุณ | 13.7438976 | 100.4885137 | Yes | 1.172 s |
| Photon | Silom Road | Mali Cannabis & Cafe Silom | 13.7257326 | 100.5287058 | No | 1.640 s |
| Photon | MahaNakhon | MahaNakhon CUBE | 13.7240158 | 100.5285757 | No | 1.281 s |
| Nominatim | Siam Paragon | Siam Paragon | 13.7467785 | 100.5349540 | Yes | 0.656 s |
| Nominatim | สยามพารากอน | Siam Paragon | 13.7467785 | 100.5349540 | Yes | 0.594 s |
| Nominatim | Wat Arun | Wat Arun | 13.7438976 | 100.4885137 | Yes | 0.219 s |
| Nominatim | วัดอรุณ | Wat Arun | 13.7438976 | 100.4885137 | Yes | 0.687 s |
| Nominatim | Silom Road | Naradhiwas Rajanagarindra Road | 13.7273473 | 100.5276889 | No | 0.578 s |
| Nominatim | MahaNakhon | Bangkok | 13.7524938 | 100.4935089 | No | 0.218 s |

| Service | English or Latin-script queries | Thai-script queries | All queries |
| --- | ---: | ---: | ---: |
| Photon | 2 of 4 | 1 of 2 | 3 of 6 |
| Nominatim | 2 of 4 | 2 of 2 | 4 of 6 |

Both services returned HTTP 200 for all six requests. Times include the HTTP request and response read. Each service ran requests in order with a 1.1-second pause between them. Nominatim used a hard viewbox and requested English display labels for both query scripts. Photon used a hard bbox and its default result language. [Nominatim usage policy](https://operations.osmfoundation.org/policies/nominatim/) · [Photon API](https://photon.komoot.io/)

## Commands and exact queries

Run these PowerShell commands from `pocs/data-probe`. Use the existing Python environment and PMTiles CLI v1.31.2.

```powershell
.\.venv\Scripts\python.exe -I scripts/overture.py buildings
.\.venv\Scripts\python.exe -I scripts/overture.py places
.\.venv\Scripts\python.exe -I scripts/overture.py others
# Resume only transportation if the other two queries have completed.
.\.venv\Scripts\python.exe -I scripts/overture.py segments
# If the Silom export fails, resume with only the small test area.
.\.venv\Scripts\python.exe -I scripts/overture.py silom

.\.venv\Scripts\python.exe -I scripts/public_apis.py photon
.\.venv\Scripts\python.exe -I scripts/public_apis.py nominatim
.\.venv\Scripts\python.exe -I scripts/public_apis.py geofabrik
curl.exe -sS -I 'https://download.geofabrik.de/asia/thailand/thailand-latest.osm.pbf'
curl.exe -sS -I 'https://download.geofabrik.de/asia/thailand/thailand-261206.osm.pbf'

curl.exe -fsS --max-time 30 'https://stac.overturemaps.org/2026-11-18.0/buildings/building/collection.json'

.\data\go-pmtiles\pmtiles.exe extract 'https://build.protomaps.com/20261207.pmtiles' 'data/tiles/bma/bma.pmtiles' --bbox=100.3279,13.4939,100.9385,13.9551 --maxzoom=15
.\data\go-pmtiles\pmtiles.exe extract 'https://build.protomaps.com/20261207.pmtiles' 'data/tiles/bmr/bmr.pmtiles' --bbox=99.85,13.40,101.00,14.35 --maxzoom=15
.\data\go-pmtiles\pmtiles.exe extract 'https://overturemaps-extras-us-west-2.s3.us-west-2.amazonaws.com/tiles/2026-11-18.0/buildings.pmtiles' 'data/tiles/overture/bma-retry/overture-buildings-bma.pmtiles' --bbox=100.3279,13.4939,100.9385,13.9551
.\data\go-pmtiles\pmtiles.exe show 'data/tiles/bma/bma.pmtiles'
.\data\go-pmtiles\pmtiles.exe show 'data/tiles/bmr/bmr.pmtiles'
.\data\go-pmtiles\pmtiles.exe show 'data/tiles/overture/bma-retry/overture-buildings-bma.pmtiles'
.\data\go-pmtiles\pmtiles.exe verify 'data/tiles/bma/bma.pmtiles'
.\data\go-pmtiles\pmtiles.exe verify 'data/tiles/bmr/bmr.pmtiles'
$pmPath = 'data/tiles/overture/bma-retry/overture-buildings-bma.pmtiles'
.\data\go-pmtiles\pmtiles.exe verify $pmPath
$headerPath = 'data/tiles/overture/bma-retry/header-minzoom-8.json'
$pmHeader = .\data\go-pmtiles\pmtiles.exe show $pmPath --header-json | ConvertFrom-Json
$pmHeader.minzoom = 8
$pmHeader.center[2] = 8
$pmHeader | ConvertTo-Json | Set-Content -LiteralPath $headerPath -Encoding ascii
.\data\go-pmtiles\pmtiles.exe edit $pmPath "--header-json=$headerPath"
.\data\go-pmtiles\pmtiles.exe show $pmPath
.\data\go-pmtiles\pmtiles.exe verify $pmPath

.\.venv\Scripts\python.exe -I scripts/public_apis.py overpass 'https://overpass-api.de/api/interpreter'
.\.venv\Scripts\python.exe -I scripts/public_apis.py overpass 'https://overpass.kumi.systems/api/interpreter'
.\.venv\Scripts\python.exe -I scripts/public_apis.py overpass 'https://overpass.private.coffee/api/interpreter'
.\.venv\Scripts\python.exe -I scripts/public_apis.py overpass 'https://lz4.overpass-api.de/api/interpreter' --indexed
.\.venv\Scripts\python.exe -I scripts/public_apis.py overpass 'https://maps.mail.ru/osm/tools/overpass/api/interpreter' --indexed
.\.venv\Scripts\python.exe -I scripts/public_apis.py overpass 'https://ovp.dresel.systems/api-as/interpreter' --indexed
.\.venv\Scripts\python.exe -I scripts/public_apis.py overpass 'https://ovp.dresel.systems/api-as/interpreter' --pois
```

The two `curl.exe -I` commands reproduce the archived HEAD requests. The Python HEAD attempt failed before it received headers. `overture.py` uses the same `curl.exe -fsS --max-time 30` command for each STAC collection and the selected item links. It loads S3 URLs from those item records. [STAC catalog data](data/overture/stac/) · [Overture script](scripts/overture.py)

Each geocoder request was a GET with User-Agent `bkk-map-research/0.1`. The six values of `QUERY` appear in the geocoder table. The per-request logs contain the full URL and raw response for each row. [Geocoder request logs](data/geocoders/) · [Public API script](scripts/public_apis.py)

```text
https://photon.komoot.io/api?q=QUERY&bbox=100.3279%2C13.4939%2C100.9385%2C13.9551&limit=1
https://nominatim.openstreetmap.org/search?q=QUERY&viewbox=100.3279%2C13.9551%2C100.9385%2C13.4939&bounded=1&format=jsonv2&limit=1&accept-language=en
```

The Overpass script sends each saved query with `curl.exe --silent --show-error --max-time 140 --user-agent bkk-map-research/0.1 --get --data-urlencode data@<query-file> --output <response-file> --write-out "%{json}" <endpoint>`. It stores the command and response separately. [Overpass request logs](data/overpass/)

### Overpass QL

<details>

<summary>Original combined query</summary>

```text
[out:json][timeout:120][bbox:13.4939,100.3279,13.9551,100.9385];
nwr[building]->.buildings;
.buildings out count;
nwr.buildings[height]; out count;
nwr.buildings["building:levels"]; out count;
nw[name][~"^(amenity|shop|tourism|office)$"~".*"]->.pois;
.pois out count;
nw.pois["name:en"]; out count;
```

</details>

<details>

<summary>Combined query that returned the building counts</summary>

```text
[out:json][timeout:120][bbox:13.4939,100.3279,13.9551,100.9385];
nwr[building]; out count;
nwr[building][height]; out count;
nwr[building]["building:levels"]; out count;
(
  nwr[amenity][name];
  nwr[shop][name];
  nwr[tourism][name];
  nwr[office][name];
)->.pois;
.pois out count;
nwr.pois["name:en"]; out count;
```

</details>

<details>

<summary>POI-only query</summary>

```text
[out:json][timeout:120];
(
  nwr[amenity](13.4939,100.3279,13.9551,100.9385);
  nwr[shop](13.4939,100.3279,13.9551,100.9385);
  nwr[tourism](13.4939,100.3279,13.9551,100.9385);
  nwr[office](13.4939,100.3279,13.9551,100.9385);
)->.pois;
nwr.pois[name]->.named;
.named out count;
nwr.named["name:en"]; out count;
```

</details>

### DuckDB SQL

These are the executed statements, including the S3 object URLs selected by STAC.

<details>

<summary>Buildings and building exports</summary>

```sql
-- buildings_bmr_scan
CREATE TEMP TABLE buildings AS
        SELECT id, bbox, geometry, height, num_floors, names.primary AS primary_name, class,
               list_distinct(list_transform(sources, lambda source: source.dataset)) AS source_datasets
        FROM read_parquet(['https://overturemaps-us-west-2.s3.us-west-2.amazonaws.com/release/2026-11-18.0/theme=buildings/type=building/part-00353-ed806324-4ab4-534c-8a5c-51012cc9be65-c000.zstd.parquet', 'https://overturemaps-us-west-2.s3.us-west-2.amazonaws.com/release/2026-11-18.0/theme=buildings/type=building/part-00354-d3bd0721-d632-54ee-bcf5-84610d1a4530-c000.zstd.parquet', 'https://overturemaps-us-west-2.s3.us-west-2.amazonaws.com/release/2026-11-18.0/theme=buildings/type=building/part-00355-3b9a87f5-be78-59b9-8cdc-13edfb55c40f-c000.zstd.parquet']) WHERE bbox.xmax >= 99.85 AND bbox.ymax >= 13.4 AND bbox.xmin <= 101.0 AND bbox.ymin <= 14.35;

-- buildings_bma
SELECT count(*) AS buildings, count(height) AS with_height,
                   count(num_floors) AS with_floors, count(height) FILTER (WHERE num_floors IS NOT NULL) AS with_both,
                   median(height) AS median_m, quantile_cont(height, 0.9) AS p90_m, max(height) AS max_m
            FROM buildings WHERE bbox.xmax >= 100.3279 AND bbox.ymax >= 13.4939 AND bbox.xmin <= 100.9385 AND bbox.ymin <= 13.9551;

-- building_sources_bma
WITH candidates AS (SELECT source_datasets FROM buildings WHERE bbox.xmax >= 100.3279 AND bbox.ymax >= 13.4939 AND bbox.xmin <= 100.9385 AND bbox.ymin <= 13.9551),
                datasets AS (
                    SELECT unnest(coalesce(nullif(source_datasets, []), ['(no dataset)'])) AS dataset FROM candidates
                )
                SELECT dataset, count(*) AS buildings FROM datasets GROUP BY dataset ORDER BY buildings DESC, dataset;

-- buildings_bmr
SELECT count(*) AS buildings, count(height) AS with_height,
                   count(num_floors) AS with_floors, count(height) FILTER (WHERE num_floors IS NOT NULL) AS with_both,
                   median(height) AS median_m, quantile_cont(height, 0.9) AS p90_m, max(height) AS max_m
            FROM buildings WHERE bbox.xmax >= 99.85 AND bbox.ymax >= 13.4 AND bbox.xmin <= 101.0 AND bbox.ymin <= 14.35;

-- building_sources_bmr
WITH candidates AS (SELECT source_datasets FROM buildings WHERE bbox.xmax >= 99.85 AND bbox.ymax >= 13.4 AND bbox.xmin <= 101.0 AND bbox.ymin <= 14.35),
                datasets AS (
                    SELECT unnest(coalesce(nullif(source_datasets, []), ['(no dataset)'])) AS dataset FROM candidates
                )
                SELECT dataset, count(*) AS buildings FROM datasets GROUP BY dataset ORDER BY buildings DESC, dataset;

-- buildings_silom
SELECT count(*) AS buildings, count(height) AS with_height,
                   count(num_floors) AS with_floors, count(height) FILTER (WHERE num_floors IS NOT NULL) AS with_both,
                   median(height) AS median_m, quantile_cont(height, 0.9) AS p90_m, max(height) AS max_m
            FROM buildings WHERE bbox.xmax >= 100.525 AND bbox.ymax >= 13.718 AND bbox.xmin <= 100.54 AND bbox.ymin <= 13.728;

-- export_bma_buildings
COPY (SELECT id, geometry, height, num_floors FROM buildings WHERE bbox.xmax >= 100.3279 AND bbox.ymax >= 13.4939 AND bbox.xmin <= 100.9385 AND bbox.ymin <= 13.9551)
        TO 'E:/Projects/generalistMachines/pocs/data-probe/out/bma_buildings.parquet' (FORMAT PARQUET, COMPRESSION ZSTD);

-- buildings_silom_scan
CREATE TEMP TABLE buildings AS
        SELECT id, bbox, geometry, height, num_floors, names.primary AS primary_name, class,
               list_distinct(list_transform(sources, lambda source: source.dataset)) AS source_datasets
        FROM read_parquet(['https://overturemaps-us-west-2.s3.us-west-2.amazonaws.com/release/2026-11-18.0/theme=buildings/type=building/part-00354-d3bd0721-d632-54ee-bcf5-84610d1a4530-c000.zstd.parquet']) WHERE bbox.xmax >= 100.525 AND bbox.ymax >= 13.718 AND bbox.xmin <= 100.54 AND bbox.ymin <= 13.728;

-- export_silom_buildings
COPY (SELECT 'Feature' AS type, id, ST_AsGeoJSON(geometry)::JSON AS geometry,
                     struct_pack(id := id, height := height, num_floors := num_floors,
                                 names := struct_pack("primary" := primary_name), class := class,
                                 source_datasets := list_sort(source_datasets)) AS properties
              FROM buildings WHERE bbox.xmax >= 100.525 AND bbox.ymax >= 13.718 AND bbox.xmin <= 100.54 AND bbox.ymin <= 13.728 ORDER BY id)
        TO 'E:/Projects/generalistMachines/pocs/data-probe/data/overture/queries/buildings/silom_features.json' (FORMAT JSON, ARRAY true);

```

</details>

<details>

<summary>Places and place sample</summary>

```sql
-- places_bma_scan
CREATE TEMP TABLE places AS
        SELECT id, names.primary AS primary_name,
               regexp_matches(names.primary, '\p{Thai}') AS thai_primary,
               coalesce(
                   nullif(trim(names.common['en']), ''),
                   list_transform(list_filter(map_entries(names.common), lambda entry:
                       lower(split_part(entry.key, '-', 1)) = 'en' AND nullif(trim(entry.value), '') IS NOT NULL),
                       lambda entry: entry.value)[1],
                   list_transform(list_filter(names.rules, lambda rule:
                       lower(split_part(rule.language, '-', 1)) = 'en' AND nullif(trim(rule.value), '') IS NOT NULL),
                       lambda rule: rule.value)[1]
               ) AS english_name,
               taxonomy.primary AS category, basic_category, confidence,
               coalesce(len(addresses), 0) > 0 AS has_address,
               coalesce(len(list_filter(addresses, lambda address: nullif(trim(address.freeform), '') IS NOT NULL)), 0) > 0
                   AS has_freeform_address,
               ST_X(geometry) AS lon, ST_Y(geometry) AS lat
        FROM read_parquet(['https://overturemaps-us-west-2.s3.us-west-2.amazonaws.com/release/2026-11-18.0/theme=places/type=place/part-00012-70fa83f2-eb35-577f-aac3-b8fa98a46297-c000.zstd.parquet']) WHERE bbox.xmax >= 100.3279 AND bbox.ymax >= 13.4939 AND bbox.xmin <= 100.9385 AND bbox.ymin <= 13.9551;

-- places_bma
SELECT count(*) AS places, count(primary_name) AS with_primary,
               count(*) FILTER (WHERE thai_primary) AS thai_primary,
               count(english_name) AS with_tagged_english,
               count(english_name) FILTER (WHERE thai_primary) AS thai_with_tagged_english,
               count(*) FILTER (WHERE has_address) AS with_address,
               count(*) FILTER (WHERE has_freeform_address) AS with_freeform_address,
               count(confidence) AS with_confidence, min(confidence) AS confidence_min,
               quantile_cont(confidence, 0.1) AS confidence_p10, median(confidence) AS confidence_median,
               quantile_cont(confidence, 0.9) AS confidence_p90, max(confidence) AS confidence_max
        FROM places;

-- places_top_categories
SELECT category, count(*) AS places FROM places WHERE category IS NOT NULL
        GROUP BY category ORDER BY places DESC, category LIMIT 20;

-- places_confidence
SELECT (CASE WHEN confidence IS NULL THEN 'missing' WHEN confidence = 1 THEN '1.0'
                     ELSE printf('%.1f to <%.1f', floor(confidence::DOUBLE * 10) / 10,
                                                (floor(confidence::DOUBLE * 10) + 1) / 10) END) AS confidence_bin,
               count(*) AS places
        FROM places GROUP BY confidence_bin ORDER BY confidence_bin;

-- export_bma_places
COPY (SELECT id, primary_name, english_name, category, lon, lat FROM places
              ORDER BY md5(id), id LIMIT 50000)
        TO 'E:/Projects/generalistMachines/pocs/data-probe/out/bma_places_sample.json' (FORMAT JSON, ARRAY true);

```

</details>

<details>

<summary>Building parts, addresses, and transportation</summary>

```sql
-- building_parts_bma
SELECT count(*) AS building_parts FROM read_parquet(['https://overturemaps-us-west-2.s3.us-west-2.amazonaws.com/release/2026-11-18.0/theme=buildings/type=building_part/part-00000-74dfba53-4a2a-5d69-a83d-c508588c736e-c000.zstd.parquet']) WHERE bbox.xmax >= 100.3279 AND bbox.ymax >= 13.4939 AND bbox.xmin <= 100.9385 AND bbox.ymin <= 13.9551;

-- addresses_thailand_and_bma
SELECT count(*) AS in_thailand_envelope,
                   count(*) FILTER (WHERE country = 'TH') AS tagged_thailand,
                   count(*) FILTER (WHERE bbox.xmax >= 100.3279 AND bbox.ymax >= 13.4939 AND bbox.xmin <= 100.9385 AND bbox.ymin <= 13.9551) AS in_bma,
                   count(*) FILTER (WHERE bbox.xmax >= 100.3279 AND bbox.ymax >= 13.4939 AND bbox.xmin <= 100.9385 AND bbox.ymin <= 13.9551 AND country = 'TH') AS tagged_thailand_in_bma
            FROM read_parquet(['https://overturemaps-us-west-2.s3.us-west-2.amazonaws.com/release/2026-11-18.0/theme=addresses/type=address/part-00056-854ecc46-ffcc-5939-b04c-c90fcc4bd1cb-c000.zstd.parquet']) WHERE bbox.xmax >= 97.0 AND bbox.ymax >= 5.5 AND bbox.xmin <= 106.0 AND bbox.ymin <= 21.0;

-- segments_bma
SELECT subtype, class, count(*) AS segments,
               count(*) FILTER (WHERE nullif(trim(names.primary), '') IS NOT NULL OR
                   len(list_filter(map_values(names.common), lambda label: nullif(trim(label), '') IS NOT NULL)) > 0 OR
                   len(list_filter(names.rules, lambda rule: nullif(trim(rule.value), '') IS NOT NULL)) > 0) AS named
        FROM read_parquet(['https://overturemaps-us-west-2.s3.us-west-2.amazonaws.com/release/2026-11-18.0/theme=transportation/type=segment/part-00108-88382720-030e-5feb-a6b2-5191a05471bf-c000.zstd.parquet']) WHERE bbox.xmax >= 100.3279 AND bbox.ymax >= 13.4939 AND bbox.xmin <= 100.9385 AND bbox.ymin <= 13.9551
        GROUP BY GROUPING SETS ((subtype, class), ()) ORDER BY GROUPING(subtype) DESC, segments DESC, class;

```

</details>


## Failures and retries

| Attempt | Result and recovery |
| --- | --- |
| DuckDB query profiling setup | DuckDB rejected the JSON profile path until the script selected JSON profiling first. The script now sets the format before the path. |
| Building part STAC selection | The one-file collection listed a single extent. The script now handles that case and verified the selected file's bounds against its STAC item. |
| DuckDB and PMTiles under the default sandbox | The network proxy refused the connection. The public range reads ran in the network-enabled context. |
| DuckDB transportation names | DuckDB rejected `len()` on a map. The retry tests the nonblank values returned by `map_values()` and the values in the naming rules. |
| Geofabrik Python HEAD | Python reported an expired TLS certificate. The archived curl HEAD received the redirect and the final content length. |
| Main Overpass and its LZ4 backend | Both returned HTTP 502 and reported full request queues. |
| Kumi and Private.coffee Overpass | Both returned HTTP 200 with an HTML database socket error. The errors yielded no counts. |
| VK Overpass at `maps.mail.ru` | The connection timed out after 21.28 seconds. |
| Asia Overpass | The combined query timed out after producing all three building counts. A second request limited to POIs returned the remaining counts. |
| Overture PMTiles previous attempt | The run stopped around 68% of tile bytes. The preallocated file failed `pmtiles verify` because it lacked a PMTiles header. The retry uses its own directory. |
| Overture PMTiles completed extract | The header reported minimum zoom 0. Verification found the first tile at zoom 8. I fixed the header and verified the resulting file. |
| Silom GeoJSON export | DuckDB treated `primary` as a reserved word in `struct_pack`. I quoted the field name and retried just the Silom box. |

## What this means

Open data provides enough footprints to render a 3D map of Bangkok. Overture has populated heights for only 0.040% of BMA footprints and 13 of 3,146 in the Silom test area. A citywide 3D view will need estimated heights where values are missing. Only 0.46% of Overture's 524,062 places have an explicitly tagged English variant. Nominatim found both Thai landmark queries and Photon found one. The misses on Silom Road and the MahaNakhon tower show gaps in street and alias search even on this small test.
