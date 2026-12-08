# Supporting map layers for Bangkok building rules: sources and quality

Test date: 2026-12-08. Scope: BMA area. All tests used small queries. Scripts are in `E:/Projects/generalistMachines/pocs/zoning-probe/layers/scripts/`. Samples and result files are in `E:/Projects/generalistMachines/pocs/zoning-probe/layers/data/`. Local file names below are relative to those two folders.

Short names used for the main source:
- **BMA GIS server** = `https://cpudgiapp.bangkok.go.th/arcgis/rest/services` (ArcGIS Server 11.5, public, no token). The older host `bmagis.bangkok.go.th` reset the TLS connection from my network, so I could not test it.

## 1. Which layers come from government, which are crowd-sourced, and how current are they?

### Takeaway
Five of the six layers have a government source that a browser can query now. The BMA GIS server is the best find. It has road reserve width, rail stations, canals, local height-control ordinance areas and subdistrict boundaries. It does not publish land parcels or legal water boundaries. The BMA base layers are dated 2564 BE (2021). Crowd-sourced OSM and Overture data are newer but have almost no road width.

### Cited Findings

#### Catalogue of services found (government)
- The BMA GIS server lists 25 folders and 100 services. It sends CORS headers that echo the request origin (tested with `https://example.com` and `http://localhost:5173`). It answers `f=geojson`. Page size is 1000 records. — [BMA GIS root](https://cpudgiapp.bangkok.go.th/arcgis/rest/services?f=pjson); full layer and field list saved in `data/bma_arcgis_catalog.json`
- The folders `DOL`, `BMA_Parcel` and `Taxmap` exist but list no services. They are probably secured. — [DOL folder](https://cpudgiapp.bangkok.go.th/arcgis/rest/services/DOL?f=pjson), [BMA_Parcel](https://cpudgiapp.bangkok.go.th/arcgis/rest/services/BMA_Parcel?f=pjson)
- No licence text or copyright text is set on the layers I read (`copyrightText` empty). data.go.th shows "License not specified" for the BMA planning-law layer BDCTL_POLYGON, per a search snippet only. data.go.th returned HTTP 403 to my automated requests, so I could not read dataset pages. — [BMA ROAD_BMA layer 0](https://cpudgiapp.bangkok.go.th/arcgis/rest/services/ROAD/ROAD_BMA/MapServer/0?f=pjson), [data.go.th BDCTL_POLYGON](https://dev.data.go.th/en/dataset/bdctl_polygon)

#### Layer 1: road right-of-way width (ROW)
| Source | Gov? | Format | Coverage and accuracy | Licence | Browser use |
|---|---|---|---|---|---|
| BMA `ROAD/ROAD_BMA` (3 layers: Public Works roads, district-office roads, other-agency roads) | Yes (BMA) | ArcGIS REST, GeoJSON, polylines | 834 + 10,195 + 71 road records, field `ROAD_WIDTH` has alias "road reserve width (m)" | Not stated | Yes (CORS) |
| BMA draft 4th Comprehensive Plan road layers (`Plan4BKK/...20260818`, layers 23, 24, 6) | Yes (BMA) | ArcGIS REST | 242 plan road lines and 96 road polygons with planned ROW `RideofWay` | Not stated | Yes |
| BMA `EXTERNAL/Basemap_2564_Public` road centreline, road edge, road area | Yes (BMA) | ArcGIS REST | 243,159 centrelines, 23,270 road-area polygons. No width field. Base year 2564 BE. | Not stated | Yes |
| BMA `BMA_Property2566` layer 7, "public-way boundaries on DOL map sheets" | Yes (BMA, from DOL sheets) | ArcGIS REST polygons | 17,267 polygons (12,399 type 1 "public way", 4,127 type 2 "public ditch") | Not stated | Yes |
| OSM `width=` / `lanes=` | No (crowd) | Overpass JSON, PBF | See Question 2 | ODbL | Yes via Overpass (CORS `*`) |
| Overture `transportation/segment.width_rules` | No (mix of OSM and TomTom) | GeoParquet on S3 | See Question 2 | Per source (ODbL for OSM) | Not directly (needs DuckDB-WASM or offline step) |
| DRR / DOH road data | Yes | Not found | I found no open machine-readable feed. | Unknown | Unknown |

- `ROAD_WIDTH` in the BMA registry has alias "ความกว้างเขตถนน (ม.)". That means road-reserve width in metres. `SURFACE_WIDTH` is carriageway width. Pavement widths are separate fields. A sample row (Soi Ladprao 71) has road width 19, surface 15, pavements 2.5 + 2.5. — [ROAD_BMA layer 0 definition](https://cpudgiapp.bangkok.go.th/arcgis/rest/services/ROAD/ROAD_BMA/MapServer/0?f=pjson); sample in `data/bma_road_0_sample.geojson`
- Layer 0 (Public Works): 834 records, 1,151 km. 793 records (95%) have width above 0. They cover 1,107 km (96% of length). — [ROAD_BMA/0](https://cpudgiapp.bangkok.go.th/arcgis/rest/services/ROAD/ROAD_BMA/MapServer/0); results in `data/bma_probe_results.json`, `data/bma_probe2_results.json`
- Layer 1 (district offices): 10,195 records, 2,990 km. 6,927 records (68%) have width above 0. They cover 2,171 km (73% of length). 72 records have a bad value (negative, for example -6.0, or above 100, for example 240 and 1625). The alias of `ROAD_LENGTH` on this layer is wrongly "lanes". — [ROAD_BMA/1](https://cpudgiapp.bangkok.go.th/arcgis/rest/services/ROAD/ROAD_BMA/MapServer/1)
- Layer 2 (other agencies): 71 records, 40 with width. — [ROAD_BMA/2](https://cpudgiapp.bangkok.go.th/arcgis/rest/services/ROAD/ROAD_BMA/MapServer/2)
- Length by width class, layers 0 and 1 together (km): no width 863; under 6 m 401; 6–8 m 900; 8–10 m 469; 10–12 m 186; 12–18 m 366; 18–30 m 389; 30 m and above 567. Layer 0 alone has 489 km at 30 m or more. Layer 1 holds most of the narrow roads (6–8 m: 887 km). — computed by `scripts/bma_probe2.py` from [ROAD_BMA](https://cpudgiapp.bangkok.go.th/arcgis/rest/services/ROAD/ROAD_BMA/MapServer)
- Spot checks of named roads: Silom (from Charoen Krung) 33 m road width, 22 m surface; Phetchaburi 32–36 m; Sukhumvit 30–31 m; Soi Sukhumvit 24 is 11 m. The values change per segment. — [ROAD_BMA/0 query](https://cpudgiapp.bangkok.go.th/arcgis/rest/services/ROAD/ROAD_BMA/MapServer/0/query?f=json&where=ROAD_NAME%20LIKE%20%27%E0%B8%96%E0%B8%99%E0%B8%99%E0%B8%AA%E0%B8%B5%E0%B8%A5%E0%B8%A1%25%27&outFields=*&returnGeometry=false)
- The registry has no date field. The BMA basemap road layers have `UPDATE_DATA = 2564` (BE, 2021 CE) on 243,153 of 243,159 centrelines. — [Basemap_2564_Public layer 12](https://cpudgiapp.bangkok.go.th/arcgis/rest/services/EXTERNAL/Basemap_2564_Public/MapServer/12)
- The draft 4th Comprehensive Plan service has ROW values for planned and widened roads: layer 24 has 96 polygons (16 m: 43, 12 m: 23, 30 m: 14, 40 m: 7, 20 m: 4, 50 m: 3, 60 m: 2). Layer 23 has 242 lines (16 m: 122, 12 m: 69, 30 m: 26). The service name ends in "ปิดประกาศ90วัน_20260818", which suggests a 90-day public notice from 18 Aug 2026. I could not confirm the plan status from a primary document. — [Draft plan MapServer](https://cpudgiapp.bangkok.go.th/arcgis/rest/services/Plan4BKK/%E0%B8%A3%E0%B9%88%E0%B8%B2%E0%B8%87%E0%B8%9C%E0%B8%B1%E0%B8%87%E0%B9%80%E0%B8%A1%E0%B8%B7%E0%B8%AD%E0%B8%87%E0%B8%A3%E0%B8%A7%E0%B8%A1%E0%B8%81%E0%B8%A3%E0%B8%B8%E0%B8%87%E0%B9%80%E0%B8%97%E0%B8%9E%E0%B8%A1%E0%B8%AB%E0%B8%B2%E0%B8%99%E0%B8%84%E0%B8%A3_%E0%B8%9B%E0%B8%B4%E0%B8%94%E0%B8%9B%E0%B8%A3%E0%B8%B0%E0%B8%81%E0%B8%B2%E0%B8%A890%E0%B8%A7%E0%B8%B1%E0%B8%99_20260818/MapServer); results in `data/bma_probe2_results.json`

#### Layer 2: mass-transit stations
| Source | Gov? | Format | Coverage | Licence | Browser use |
|---|---|---|---|---|---|
| BMA `Basemap_2564_Public` layer 1 "rail stations" | Yes (BMA) | ArcGIS REST points | 211 stations: 194 open, 17 under construction. Owner field: MRTA 193, SRT 18. | Not stated | Yes (CORS) |
| OTP "Namtang" GTFS | Yes (Ministry of Transport policy office) | GTFS zip, 41.3 MB | Operating service only | CC BY 4.0 (per Mobility Database) | Yes (CORS echoes origin), but zip is large |
| OSM `railway=station/halt` | No (crowd) | Overpass | 189 in BMA | ODbL | Yes |
| MRTA, SRT, BTSC own feeds | Yes / company | Not found | I found no official GTFS or GeoJSON from MRTA, SRT or BTS. | Unknown | n/a |

- BMA station layer: open stations cover BTS, MRT Blue and Purple, Pink, Yellow, Gold, ARL and SRT Red lines. The 17 stations under construction are all on the Orange line (Thailand Cultural Centre to Min Buri). The layer has no per-feature date. — [Basemap_2564_Public layer 1](https://cpudgiapp.bangkok.go.th/arcgis/rest/services/EXTERNAL/Basemap_2564_Public/MapServer/1); sample in `data/bma_stations.geojson`
- BMA also has rail lines (17 features: 16 open, 1 under construction) and 33 SRT stations (layer 3). — [layer 4](https://cpudgiapp.bangkok.go.th/arcgis/rest/services/EXTERNAL/Basemap_2564_Public/MapServer/4), [layer 3](https://cpudgiapp.bangkok.go.th/arcgis/rest/services/EXTERNAL/Basemap_2564_Public/MapServer/3)
- OTP Namtang GTFS: publisher OTP (Ministry of Transport), `feed_version` 20261207, valid 2026-01-01 to 2026-12-31, file last modified 2026-12-07. It has 126 agencies, 17,134 stops and 2,065 routes. Rail routes include BTSC Sukhumvit, Silom and Gold; BEM Blue and Purple; MRTA Pink and Yellow; SRTET ARL and Red; and many SRT intercity trains. In the BMA bounding box there are 188 distinct non-intercity rail stop names (the box also includes parts of Nonthaburi and Samut Prakan). It has no Orange line or other line under construction. — [Namtang GTFS](https://namtang-api.otp.go.th/download/namtang-gtfs.zip); derived list in `data/namtang_rail_stops_bma.csv`
- Mobility Database lists only 11 Thai feeds. Nine are deprecated (2018 Chiang Mai and Chiang Rai). The active official Bangkok-relevant feed is Namtang, licence CC BY 4.0. The other active Thai feed is for Nakhon Ratchasima. — [Mobility Database catalogue](https://files.mobilitydatabase.org/feeds_v2.csv); filtered copy in `data/mobilitydb_thailand_feeds.csv`
- OSM (snapshot 2026-12-08, Overpass area for Bangkok relation 92277): 189 `railway=station` or `halt` features (subway 90, monorail 38, untagged 40, halt 21). It also has 450 `railway=stop` nodes and 200 `railway=platform` features. For future lines: 4 features with `railway=construction` + `construction=station`, 39 with `construction:railway=station/halt`, 70 with `proposed:railway=station/halt`, 87 `railway=construction` objects and 107 `railway=proposed` objects. 188 of 189 stations have `name:en`. — [Overpass lz4](https://lz4.overpass-api.de/api/interpreter); results in `data/osm_stations_bma.csv`, `data/osm_other_layers_counts.json`

#### Layer 3: canals, waterways and the Chao Phraya
| Source | Gov? | Format | Coverage and accuracy | Licence | Browser use |
|---|---|---|---|---|---|
| BMA `Thematic/Drainage` layer 6 (Drainage and Sewerage Department canals) | Yes | ArcGIS REST polylines | 3,496 canal segments. Fields: name, `WIDTH_M` (as text range), `DEEP_M`, type | Not stated | Yes |
| BMA `Basemap_2564_Public` water polygons and edges | Yes | ArcGIS REST | 13,004 water polygons (9,649 named); 23,803 water-edge lines (5,099 named; 151 with "Chao Phraya" in the name). Base year 2564 BE. | Not stated | Yes |
| BMA ordinance polygon "Chao Phraya both banks B.E. 2542" (code 2.6) | Yes | ArcGIS REST | 1 polygon in `BMAGI_Planing` layer 2 | Not stated | Yes |
| BMA draft plan canal layers (`คน.1`–`คน.3`, `ลม.` riverside open space) | Yes | ArcGIS REST | Planned widening and open-space strips | Not stated | Yes |
| OSM `waterway=*` | No | Overpass | See below | ODbL | Yes |

- DDS canal layer: `WIDTH_M` is text in class ranges, for example "4 - 6" (131), "2 - 4" (94), "10 - 15" (94). 3,407 of 3,496 records are non-blank. `TYPE` codes are 1 (565), 2 (2,915) and 3 (16). — [Drainage layer 6](https://cpudgiapp.bangkok.go.th/arcgis/rest/services/Thematic/Drainage/MapServer/6); sample in `data/bma_canals_dds_sample.geojson`
- Other Drainage layers: 9 flood-wall lines, 11 layers in all (pump stations, gates, tunnels, flood risk, Waterbank, levee line). — [Drainage MapServer](https://cpudgiapp.bangkok.go.th/arcgis/rest/services/Thematic/Drainage/MapServer)
- OSM in BMA: `waterway=river` 267 ways (5 with `width`), `canal` 2,988 (76 with `width`, 1,432 named), `drain` 393, `ditch` 851, `stream` 67. 5,909 `natural=water` areas (240 `water=canal`, 40 `water=river`). — [Overpass](https://lz4.overpass-api.de/api/interpreter); `data/osm_other_layers_counts.json`
- The legal rule (MR 55 cl. 42) uses the "public water boundary" (legal boundary), see prior note. I found no open layer of that legal boundary. The BMA water edge is a survey base-map line (2564 BE). — [prior note 02-building-control.md](E:/Projects/generalistMachines/notes/research/02-building-control.md)

#### Layer 4: height-restricted areas
- The BMA GIS server has the local building-control ordinances as polygons: `GI_Platform/BMAGI_Planing` layer 2, 147 polygons in 59 ordinance groups. Fields: `BD_SHORTNAME`, `BD_CODE`, `BD_SITE` (sub-area, for example "บริเวณที่ 3"), `BD_DETAIL` (Royal Gazette citation), `BD_URL1` (Gazette PDF), `UPDATE_YEAR`. All 147 polygons have `UPDATE_YEAR` 2564. There is no height field. The user must read each Gazette PDF for the limit. — [BMAGI_Planing layer 2](https://cpudgiapp.bangkok.go.th/arcgis/rest/services/GI_Platform/BMAGI_Planing/MapServer/2); simplified copy in `data/bma_building_control_ordinance_zones.geojson` (267 KB)
- Groups in that layer relevant to height: 1.1 inner Rattanakosin (B.E. 2528, 5 polygons); 1.2 outer Rattanakosin (10); 1.3 Thonburi opposite Rattanakosin (6, with amendment No. 2 B.E. 2563); 1.4 around Wat Arun (4); 1.5 area adjacent to Rattanakosin (32); 1.6 around Rama VIII Bridge (3); 2.1 Victory Monument (2); 2.2 Suan Chitralada palace (4); 2.3 Cultural Centre (3); 2.4 Suan Luang Rama IX (5); 2.6 Chao Phraya both banks (1); 2.7 Thawi Watthana palace (3); 2.8 Benchakitti Park (1); 6.1–6.37 roadside ordinances (37 groups); plus green-area, signboard and retail ordinances. — same layer
- Airports: CAAT publishes the Thai eAIP. The Don Mueang page (VTBD AD 2) lists two ICAO Type A obstacle charts (RWY 21R/03L and RWY 21L/03R) as PDF files. Aerodrome elevation is 2.65 m. Section AD 2.10 lists single obstacles (for example a radio mast HGT 70 m and a building HGT 78 m). The page has no OLS surface grid or GIS file. — [VTBD eAIP 2026-05-14](https://aip.caat.or.th/2026-05-14-AIRAC/html/eAIP/VT-AD-2.VTBD-en-GB.html)
- Legal basis (from search snippets, not read in full): CAAT sets obstacle limitation surfaces and issues height approvals to local authorities and developers. CAAT "safety zone" notices come under Air Navigation Act s.58 and the permit form dates from 2021. CAAT also lists an "Aeronautical Study" guidance (Rev 02, Nov 2025). — [CAAT obstacle guidance](https://www.caat.or.th/wp-content/uploads/2022/08/Guidance-Material-for-Control-of-Obstacle.pdf) (HTTP 403 to my fetch; snippet only), [CAAT aeronautical study](https://www.caat.or.th/wp-content/uploads/2025/11/Guidance-Material-on-Aeronautical-Study.pdf), [CAAT notice list](https://www.caat.or.th/wp-content/uploads/2016/04/%E0%B8%A3%E0%B8%B2%E0%B8%A2%E0%B8%8A%E0%B8%B7%E0%B9%88%E0%B8%AD%E0%B8%AA%E0%B8%96%E0%B8%B2%E0%B8%99%E0%B8%97%E0%B8%B5%E0%B9%88%E0%B8%95%E0%B8%B1%E0%B9%89%E0%B8%87%E0%B9%80%E0%B8%84%E0%B8%A3%E0%B8%B7%E0%B9%88%E0%B8%AD%E0%B8%87%E0%B8%AD%E0%B8%B3%E0%B8%99%E0%B8%A7%E0%B8%A2%E0%B8%84%E0%B8%A7%E0%B8%B2%E0%B8%A1%E0%B8%AA%E0%B8%B0%E0%B8%94%E0%B8%A7%E0%B8%81%E0%B9%83%E0%B8%99%E0%B8%81%E0%B8%B2%E0%B8%A3%E0%B9%80%E0%B8%94%E0%B8%B4%E0%B8%99%E0%B8%AD%E0%B8%B2%E0%B8%81%E0%B8%B2%E0%B8%A8%E0%B9%81%E0%B8%A5%E0%B8%B0%E0%B8%81%E0%B8%B2%E0%B8%A3%E0%B8%9B%E0%B8%A3%E0%B8%B0%E0%B8%81%E0%B8%B2%E0%B8%A8%E0%B9%80%E0%B8%82%E0%B8%95%E0%B8%9B%E0%B8%A5%E0%B8%AD%E0%B8%94%E0%B8%A0%E0%B8%B1%E0%B8%A2%E0%B9%83%E0%B8%99%E0%B8%81%E0%B8%B2%E0%B8%A3%E0%B9%80%E0%B8%94%E0%B8%B4.pdf)
- Suvarnabhumi (VTBS) is in Samut Prakan, outside BMA. Its eAIP lists single obstacles only (tower antenna 144.9 m). — [VTBS eAIP](https://aip.caat.or.th/2026-05-14-AIRAC/html/eAIP/VT-AD-2.VTBS-en-GB.html)

#### Layer 5: land parcels
| Source | Gov? | Format | Coverage | Licence | Browser use |
|---|---|---|---|---|---|
| DOL GeoServer `portal.dol.go.th/geoserver` | Yes | WMS 1.3.0, WFS, GeoJSON | Only 5 layers: public land (น.ส.ล., `DOLNSL`), DOL office areas, amphoe, province, tambol. No plot parcels. | CC BY (data.go.th listing, per snippet); capabilities say fees NONE | Yes (CORS `*`) |
| LandsMaps `landsmaps.dol.go.th` | Yes | Web app | Parcels, appraisal price | Terms not found | Not tested: connection timed out from my network |
| BMA `BMA_Property2566` | Yes | ArcGIS REST | Only BMA-owned and special-class land (see below) | Not stated | Yes |
| BMA `BMA_Parcel`, `DOL`, `Taxmap` folders | Yes | Hidden | Empty listing | Unknown | No |
| Open parcel data (OSM, Overture) | No | – | Overture has no parcel theme. OSM has no plot data. | – | – |

- DOL GeoServer WMS lists only these layers: `LPCPUBLIC:DOLNSL`, `DOL_Bound`, `amphoe`, `province`, `tambol`. `DOLNSL` has 32 features in Bangkok (fields include `nsl_name`, `area` in rai-ngan-wah, `utmmap`). — [WMS GetCapabilities](https://portal.dol.go.th/geoserver/ows?service=WMS&request=GetCapabilities); `data/dol_wms_caps.xml`, `data/dol_nsl_bkk_sample.geojson`
- LandsMaps: since 1 June 2023 deed number, survey page and land number show only after ThaiD identity check, per press reports. The data.go.th WMS dataset of public-use land (น.ส.ล.) covers 77 provinces, licence CC BY, last updated 5 Mar 2024 (snippet). — [Prachachat](https://www.prachachat.net/property/news-1311312), [THAI PR](https://www.thaipr.net/?p=3343176), [data.go.th nsl-dol](https://data.go.th/en/dataset/nsl-dol)
- `BMA_Property2566` layers: 0 BMA-owned parcels (1,148), 3 and 4 public land (30 polygons from DOL), 5 Treasury land, 7 public-way polygons from DOL map sheets (17,267), 8–9 residual expropriation land. These are not all plots. — [BMA_Property2566](https://cpudgiapp.bangkok.go.th/arcgis/rest/services/BMA_Property/BMA_Property2566/MapServer); `data/bma_owned_parcels_sample.geojson`, `data/bma_public_way_sample.geojson`
- The prior base-map note already says no open cadastral parcels with permissive CORS or redistribution rights were found. This test agrees. — [basemap_and_search.md](E:/Projects/generalistMachines/research_notes/Bangkok%203D%20map%20data%20and%20tools/basemap_and_search.md)

#### Layer 6: district and subdistrict boundaries
| Source | Gov? | Format | Coverage | Licence | Browser use |
|---|---|---|---|---|---|
| BMA `Basemap_2564_Public` layer 19 | Yes (BMA) | ArcGIS REST polygons | 180 subdistricts, 50 districts, with codes and Thai and English names. Year 2564 BE. | Not stated | Yes (167 KB simplified) |
| DOL GeoServer `amphoe`, `tambol` | Yes (DOL) | WFS GeoJSON | `amphoe`: 49 of 50 districts (Phra Khanong, code 1015, is missing). `tambol`: Bangkok has 1 feature with null codes, so no subdistricts. | CC BY (listing) | Yes (CORS `*`) |
| HDX COD-AB-THA (OCHA, from Royal Thai Survey Department) | Yes (RTSD via OCHA) | SHP 377 MB, GeoJSON 437 MB, GDB 175 MB, national | Levels 0–3 for all Thailand. Dataset date 2022-01-22 to 2026-09-30. Last file update 2026-01-26. | CC BY-IGO | API has CORS `*`; files do not (302 to S3 with signed URL, 377 MB) |
| OSM | No | Overpass | 50 `admin_level=6` and 180 `admin_level=8` relations | ODbL | Yes |

- BMA layer 19: 180 records; sample row: Chakkrawat, Samphanthawong, code 101301. — [Basemap_2564_Public layer 19](https://cpudgiapp.bangkok.go.th/arcgis/rest/services/EXTERNAL/Basemap_2564_Public/MapServer/19); `data/bma_admin_area.geojson`
- DOL amphoe layer: 49 features, district codes 1001–1050 except 1015. — [DOL WFS](https://portal.dol.go.th/geoserver/LPCPUBLIC/ows?service=WFS&version=1.1.0&request=GetFeature&typeName=LPCPUBLIC:amphoe&outputFormat=application/json&CQL_FILTER=prov_code%3D%2710%27); `data/dol_amphoe_bkk.geojson`, `data/dol_tambol_bkk.geojson`
- HDX COD-AB-THA: source "Royal Thai Survey Department", licence CC BY-IGO, update frequency 365 days. Caveat on the page: the Thai name for Pom Prap Sattru Phai (TH1008) is wrong. — [HDX API](https://data.humdata.org/api/3/action/package_show?id=cod-ab-tha)
- OSM counts: 50 and 180 relations at levels 6 and 8. — [Overpass](https://lz4.overpass-api.de/api/interpreter); `data/osm_other_layers_counts.json`
- Overpass mirror warning: `ovp.dresel.systems` (used by the earlier data-probe) returned zero relations for Bangkok admin queries, while `lz4.overpass-api.de` returned relation 92277. The earlier POI and building counts from that mirror used only nodes and ways queries, but check the mirror before trusting relation counts. — [dresel mirror](https://ovp.dresel.systems/api/interpreter); [lz4 mirror](https://lz4.overpass-api.de/api/interpreter); earlier note `E:/Projects/generalistMachines/pocs/data-probe/RESULTS.md`

### Inferences
- Government versus crowd: roads (width), canals (width class), stations, ordinance areas, admin boundaries: government. OSM and Overture: crowd or mixed, and only useful as a fallback or for geometry.
- Currency: BMA base layers say 2564 BE (2021 CE). Stations and the draft plan carry newer content (Orange line works, the 2026 draft plan), so BMA edits some layers after 2021. The registry `ROAD_BMA` has no date. OSM snapshot is 2026-12-08.
- `ROAD_WIDTH` (BMA) is the best machine-readable proxy for legal road width. It is a BMA inventory value, not a Department of Lands legal boundary. Treat it as "recorded road-reserve width" in the app.
- The BMA layer 7 "public-way polygons from DOL map sheets" could give legal ROW from polygon geometry. Not tested for coverage or accuracy.

### Gaps
- No licence or terms of use found for any BMA ArcGIS layer. Reuse and redistribution rights are unknown. The app should fetch live from BMA and show attribution, and ask BMA for terms.
- `bmagis.bangkok.go.th` and `landsmaps.dol.go.th` could not be reached from my network (TLS reset and timeout). Could be geo-blocking. Not tested from a Thai IP.
- data.go.th, `www.transit.land` and the CAAT PDF blocked my fetch (HTTP 403). Dataset metadata there is unverified.
- I did not read CAAT or Royal Gazette texts for airport height limits. The numeric OLS limits for Don Mueang and Suvarnabhumi are not confirmed in this note. Rattanakosin heights per sub-area are not extracted (they are in the Gazette PDFs linked from `BD_URL1`).
- I did not check whether `ROAD_WIDTH` equals the legal Department of Lands ROW, or compare it with `PBW` polygons.
- No source found for under-construction lines other than BMA's Orange line stations and OSM tags. MRTA and SRT sites were not tested.

## 2. What share of Bangkok roads has a usable width value in OSM?

### Takeaway
Almost none. In OSM, 0.25% of drivable roads in the BMA (motorway to residential) have a `width` tag. None of the motorway, trunk or primary ways has it. Overture is the same (0.34% of segments). OSM `lanes` is more common (5.5%, but 58% on primary roads). Width in OSM is also the physical carriageway in most cases, not the legal ROW.

### Cited Findings
- Overpass query on Bangkok relation 92277 (area id 3600092277), snapshot 2026-12-08T01:3x UTC, counts of `highway` ways: motorway 716 (0 with width, 528 with lanes); trunk 573 (0; 218); primary 4,319 (0; 2,522); secondary 4,417 (2; 1,307); tertiary 2,584 (53; 596); unclassified 1,251 (8; 86); residential 117,924 (272; 1,945); service 72,178 (73; 435); footway 17,535 (244; 8). `maxwidth` appears on 1 service way only. — [Overpass](https://lz4.overpass-api.de/api/interpreter); script `scripts/osm_road_width.py`, result `data/osm_road_width_counts.json`
- Sum over motorway to residential: 131,784 ways, 335 with `width` (0.25%), 7,202 with `lanes` (5.5%), 40,308 named (30.6%). The sum over all highway classes tested: 228,245 ways, 791 with `width`. — computed from `data/osm_road_width_counts.json`
- Overture release 2026-11-18.0, BMA bounding box (includes some land outside BMA): 568,192 road segments, 53,428 km. 1,943 segments (0.34%) have `width_rules`. They cover 447.9 km (0.84% of length). For motorway to residential: primary 2 of 11,804, secondary 74 of 17,778, tertiary 329 of 16,335, trunk 15 of 1,593, residential 821 of 347,619. The values come from OSM (631,693 source entries) and TomTom (9,963 source entries). Most common widths: 3 m (364 segments), 5 m (324), 4 m. — [Overture segment partition](https://overturemaps-us-west-2.s3.us-west-2.amazonaws.com/release/2026-11-18.0/theme=transportation/type=segment/part-00108-88382720-030e-5feb-a6b2-5191a05471bf-c000.zstd.parquet); script `scripts/overture_width.py`, result `data/overture_width.json`, sample `data/overture_width.sample.csv`
- For comparison, the BMA registry has a width above 0 on 70% of its road records (7,760 of 11,100) and 79% of its 4,141 km (layers 0 and 1). — see Question 1

### Inferences
- OSM and Overture cannot supply ROW for the rules that need 10 m, 12 m or 30 m thresholds. Even where `width` exists, the common values (3–5 m) are carriageway or lane widths.
- `lanes` could give a rough width guess for primary roads, but it is a poor legal proxy.
- Counts are by way, not by length, for OSM. Overture counts by segment and also by length. The two agree on the order of size (under 1%).

### Gaps
- OSM tag semantics (`width` as carriageway) is general OSM practice from my knowledge. I did not fetch the OSM wiki page to cite it.
- I did not measure OSM length share (Overpass `out count` has no length). The Overture length share is the proxy.
- The Overture BMA bounding box includes areas outside BMA, so counts are slightly high. A polygon filter was not applied.

## 3. Is there an open, machine-readable source for legal ROW widths, or must the user enter road width by hand?

### Takeaway
There is a government source that is open (no token) and machine-readable: the BMA `ROAD_BMA` registry with `ROAD_WIDTH`. It covers most main roads but only 73% of district-road length. It is not a legal ROW survey and has bad values. The app should use it as a default, show its source, and let the user override the value. No national open dataset exists for legal ROW.

### Cited Findings
- BMA registry coverage and gaps: see Question 1 (layer 0: 96% of length has width; layer 1: 73%; 72 bad values on layer 1). — [ROAD_BMA](https://cpudgiapp.bangkok.go.th/arcgis/rest/services/ROAD/ROAD_BMA/MapServer)
- The BMA draft comprehensive plan has planned ROW per road (96 polygons and 242 lines) with values 12, 16, 20, 30, 40, 50, 60 m. — [Draft plan](https://cpudgiapp.bangkok.go.th/arcgis/rest/services/Plan4BKK/%E0%B8%A3%E0%B9%88%E0%B8%B2%E0%B8%87%E0%B8%9C%E0%B8%B1%E0%B8%87%E0%B9%80%E0%B8%A1%E0%B8%B7%E0%B8%AD%E0%B8%87%E0%B8%A3%E0%B8%A7%E0%B8%A1%E0%B8%81%E0%B8%A3%E0%B8%B8%E0%B8%87%E0%B9%80%E0%B8%97%E0%B8%9E%E0%B8%A1%E0%B8%AB%E0%B8%B2%E0%B8%99%E0%B8%84%E0%B8%A3_%E0%B8%9B%E0%B8%B4%E0%B8%94%E0%B8%9B%E0%B8%A3%E0%B8%B0%E0%B8%81%E0%B8%B2%E0%B8%A890%E0%B8%A7%E0%B8%B1%E0%B8%99_20260818/MapServer)
- The legal rules measure the legal ROW "between the two land boundaries" (Bangkok cl. 5(4)) and use a binding road widening line if one exists (MR 33 cl. 3). — [prior note 02-building-control.md](E:/Projects/generalistMachines/notes/research/02-building-control.md)
- DRR and DOH road data: I found no open ROW dataset. Searches gave only a data.go.th CSV "road data" at district level with no width field known. — [data.go.th road data 9.2.1](https://data.go.th/en/dataset/9-2-1) (HTTP 403 to fetch; snippet only)
- Check: no road-width field exists in Overture or OSM at useful coverage (Question 2).

### Inferences
- Plan: (1) default from BMA `ROAD_WIDTH` by nearest road polyline plus name match; (2) flag segments with width 0, null, negative or above 100 m as "unknown"; (3) user can type the width; (4) show "recorded by BMA, year unknown" next to the value; (5) for roads in the draft plan list, show the planned ROW as a second value, because widening lines can change setbacks.
- Road widths vary by segment on the same road (Sukhumvit 30 and 31 m in different rows). The app needs a per-plot choice of segment, not one value per road name.

### Gaps
- Legal accuracy of `ROAD_WIDTH` is not verified against Department of Lands records or Royal Gazette widening decrees.
- Whether the draft plan is in force, withdrawn or still in comment is not confirmed.
- Coverage test against all BMA roads (including soi under 6 m that are not in the registry) was not done.

## 4. Which layers can a browser fetch directly (CORS) and which need a one-time offline download?

### Takeaway
All BMA ArcGIS layers, the DOL GeoServer, the HDX API, Overpass and the Namtang GTFS file send CORS headers, so a browser can fetch them. Heavy files (HDX boundaries 377 MB, Namtang 41 MB, Overture GeoParquet) need an offline step. Small layers should be converted once to GeoJSON or PMTiles and shipped with the app, to avoid dependence on live government servers.

### Cited Findings
| Endpoint | CORS result (my curl test with an `Origin` header) | Practical use |
|---|---|---|
| `cpudgiapp.bangkok.go.th/arcgis/rest/services/...` | `Access-Control-Allow-Origin` echoes the origin; `Allow-Credentials: true` | Live query, or paged download (1000 per page). `f=geojson` works. Sizes: admin 167 KB, ordinance zones 267 KB (simplified). Full roads layers need 1–11 pages. |
| `portal.dol.go.th/geoserver/ows` | `*` | Live WFS GeoJSON; amphoe 338 KB |
| `data.humdata.org/api/3/action/...` | `*` | Metadata only. Files: 302 redirect to S3 (signed URL), 377 MB |
| `lz4.overpass-api.de`, `overpass-api.de` | `*` (but busy: 502 on my last tests) | Small live queries; use one-time extract for stable data |
| `ovp.dresel.systems` | `*` | Do not use for relations (see Question 1) |
| `namtang-api.otp.go.th/download/namtang-gtfs.zip` | echoes the origin | 41.3 MB zip; convert offline to a small stops file |
| `aip.caat.or.th` (eAIP HTML) | not tested | PDFs; manual |
| `data.go.th` | HTTP 403 to automated requests | Not usable |
| `landsmaps.dol.go.th`, `bmagis.bangkok.go.th` | Not reachable from my network | Not tested |
| Overture S3 GeoParquet | Not tested for CORS | Offline extract (DuckDB) as in data-probe |

- Test results are in `data/bma_probe_results.json` and the shell tests described above. Tested origins: `https://example.com`, `http://localhost:5173`. — [BMA GIS](https://cpudgiapp.bangkok.go.th/arcgis/rest/services), [DOL WMS](https://portal.dol.go.th/geoserver/ows?service=WMS&request=GetCapabilities), [HDX API](https://data.humdata.org/api/3/action/package_show?id=cod-ab-tha), [Namtang](https://namtang-api.otp.go.th/download/namtang-gtfs.zip)
- Query speed: BMA REST answers in about 0.3 s for metadata. A DOL WFS GeoJSON call returned 42 KB in 0.95 s. — measured in the tests above

### Inferences
- Offline conversion once (recommended): rail stations (BMA 211 points plus GTFS or OSM check), canals, ordinance polygons, admin boundaries, road registry. All are small (under 5 MB each) after simplification. This gives stable files and removes live-server risk.
- Live fetch is only needed if freshness matters (BMA edits). The BMA server has no stated service level, and BMA could change CORS or add a token at any time.
- For the 500 m transit radius use station points (BMA or OSM), not platform polygons. The BMA layer includes under-construction stations with a status flag. OSM and BMA both flag Orange line works; GTFS does not.

### Gaps
- No stress or rate-limit test on the BMA server. Bulk use may be unwelcome.
- CORS was tested with `curl` and an `Origin` header, not from a real browser page.
- The status and opening dates of under-construction stations were not checked against MRTA releases.
