# Bangkok client-side place search

Data retrieved on 7 December 2026. The final benchmark ran on 8 December 2026.

| Index | Top 1 | Top 3 | Median query | p95 query | Ready from disk |
| --- | ---: | ---: | ---: | ---: | ---: |
| Original POC A | 3 of 20 (15%) | 5 of 20 (25%) | 0.40 ms | 2.80 ms | 1,951 ms |
| New core and lazy POIs | 18 of 20 (90%) | 20 of 20 (100%) | 0.10 ms | 0.20 ms | 121 ms for the core, plus 1,090 ms on the first search |

Open [index.html](index.html) from disk in a recent WebGL 2 browser. Search in Thai or English. Select a result to place a marker and fly to it. Edge opened the page as `file://` and flew to Wat Arun at 13.74390° N, 100.48851° E. Search reads local files. The basemap and MapLibre 6.21.0 come from public URLs. The page uses no server, key, or paid service. [Map test result](data/map-smoke.json), [OpenFreeMap](https://openfreemap.org/quick_start/)

## What changed

- Protomaps supplied 40,726 named point features before filtering and merging. The point records retain the POI kind and `min_zoom`. The builder joined 7,226 named OSM features to building footprints by ID and measured the polygon area in the tiles. It merged named road segments into 25,414 street names. Each road has a bounding box and a point halfway along its longest extracted segment. [Protomaps layers](https://docs.protomaps.com/basemaps/layers)
- OSM supplied Thai, English, and alternate names, Wikidata IDs, and rail operators. The first Overpass endpoint returned a database error. The second response ended early. The builder recovered 19,358 complete records and used Protomaps for broader coverage. For an OSM area with a matching tile, the builder used the tile's label point. Other areas from Overpass use the center of their bounds. Two small OSM API downloads supplied the Siam Paragon object and the MahaNakhon block. The builder calculated polygon centroids for named buildings in those downloads. It indexed MahaNakhon's former name as an alias. These two additions target known gaps, so the 20 queries are a regression set. [Overpass query](data/source/bangkok.overpassql), [Siam Paragon OSM object](https://www.openstreetmap.org/way/781138575), [MahaNakhon OSM object](https://www.openstreetmap.org/way/444651219), [MahaNakhon former name](https://en.wikipedia.org/wiki/King_Power_Mahanakhon)
- The core contains 61 BTS, 108 MRT, eight Airport Rail Link, and 57 SRT station records. Five station records have no network label. These counts describe the index. Stations use available OSM Thai and English names. Network labels come from operator tags or station codes. The index adds queries such as `BTS Asok`. Overture Divisions supplied 50 khet and 180 khwaeng. The builder used the Bangkok division hierarchy and matched county records to their Thai-named district records. [Overture Divisions schema](https://docs.overturemaps.org/schema/reference/divisions/division/)
- Overture Places release `2026-11-18.0` supplied 524,055 rows with point coordinates inside the box. POC A counted 524,062 rows with a bounding box overlap filter. The new export considered every in-box row and kept all confidence levels. The builder merged 13,444 same-name records and 653 close spelling matches across its inputs. It compares normalized names within 150 m and keeps the stronger record's location. It keeps clear category conflicts and distinct rail networks apart. [Places schema](https://docs.overturemaps.org/schema/reference/places/place/), [Build counts](data/index/build.json)

Exact names and aliases come first. Street aliases handle Thai digits and changes such as `Soi Sukhumvit 11` to `Sukhumvit Soi 11`. `Intl.Segmenter` breaks Thai names into words. The index also searches name prefixes and queries with multiple words. Within each match tier, category, OSM source, Wikidata, low `min_zoom`, building area, and Overture confidence affect order. A partial match loses points when a shop name contains the name of a nearby landmark.

## Size and speed

The core has 30,368 entries. It contains streets, divisions, stations, and prominent places. The lazy index has another 545,851 entries. The page shows core matches while the lazy index loads on the first query. Both indexes come as local JavaScript files with gzip-compressed data encoded in base64. The browser unpacks the sorted terms and postings. It has no client-side index construction step.

| File or payload | Raw bytes | Gzip bytes |
| --- | ---: | ---: |
| POC A startup script with search rows | 7,747,152 | 2,186,358 |
| POC A serialized MiniSearch index, measured separately | 7,329,539 | 1,978,360 |
| New core index payload | 9,213,700 | 2,357,384 |
| New lazy POI index payload | 92,259,525 | 32,139,769 |
| New payloads combined | 101,473,225 | 34,497,153 |
| New core file read from disk | 3,143,288 | 2,333,298 |
| New lazy POI file read from disk | 42,853,136 | 32,171,229 |

The startup search file meets the 3 MB gzip target. Both files use 45,996,424 bytes on disk. Packing the new index from prepared inputs took 39.05 seconds. The Overture Places scan took 157.00 seconds and the Divisions scan took 10.07 seconds. For POC A, Edge read the input script in 157 ms and built MiniSearch in 1,761 ms. Old ready time includes both steps. New load time includes reading, unpacking, and parsing each file. Loading the core and lazy index back to back took about 1.21 seconds. The 43 MB lazy file remains the main cost of a first search for a small business.

Both indexes ran in headless Edge 158.0.4370.61 on a Windows laptop with an Intel Core i7-10750H. I ran each query three times before timing it, then took 20 samples per query. The summary pools all 400 samples per engine. The timings exclude the 120 ms UI delay, rendering, basemap requests, and the first lazy load. The timer can round very short queries to zero. The core alone had a median below 0.10 ms and a p95 of 0.10 ms. [Timings and result coordinates](data/measurements.json), [Benchmark script](tools/measure.mjs)

## Search comparison

**Yes** means the result identifies the intended feature and lands on it. **Near** means the result is a nearby related tenant, component, or named alternative. **No** means the result points to a different feature or the pin is out of place. Only **yes** counts toward accuracy. The original POC's meanings of Silom as the road and Chatuchak as the weekend market also apply here. Suvarnabhumi means the airport. The scores include all 20 queries, including both languages for the same place.

| Query | Original top three, in order | New top three, in order | Original median / p95 ms | New median / p95 ms |
| --- | --- | --- | ---: | ---: |
| Siam Paragon | Apex Siam Paragon (near); YOLK Siam Paragon (near); Amici Siam Paragon (near) | Siam Paragon (yes); Siam Paragon at 100.74608° E (no); Siam Paragon at 100.75093° E (no) | 0.30 / 0.60 | 0.10 / 0.20 |
| สยามพารากอน | ซเวนเซ่น สยามพารากอน (near); KKC Clinic สยามพารากอน (near); แมคโดนัลด์@สยามพารากอน (near) | Siam Paragon (yes); อุโมงปลาสยามพารากอน (near); ตู้ ATM ยูโอบี เวลท์แบงก์กิ้ง - สยามพารากอน (ATM-3in1) (no) | 0.40 / 0.80 | 0.10 / 0.20 |
| Wat Arun | Sunset Yoga at Wat Arun (no); none; none | วัดอรุณ (yes); แขวงวัดอรุณ (near); Wat Arun Bangkok, Thailand - วัดอรุณราชวราราม กรุงเทพมหานคร (no) | 0.20 / 0.20 | 0.10 / 0.10 |
| วัดอรุณ | วัดอรุณราชวราราม (no); วัดอรุณวนารามวรมหาวิหาร (no); ท่าเรือข้ามฟากวัดอรุณ (near) | วัดอรุณ (yes); แขวงวัดอรุณ (near); วัดอรุณราชวรารามราชวรมหาวิหาร (no) | 0.40 / 0.50 | 0.10 / 0.20 |
| Silom | ถนนสีลม (yes); Silom Tomb (no); silom complex (no) | สีลม MRT (near); ถนนสีลม (yes); แขวงสีลม (near) | 0.70 / 1.00 | 0.15 / 0.20 |
| สีลม | ถนนสีลม (yes); สีลม (no); สีลม สวีท (no) | สีลม MRT (near); ถนนสีลม (yes); แขวงสีลม (near) | 0.60 / 1.00 | 0.10 / 0.30 |
| MahaNakhon | Mahanakhon Eatery (near); Mahanakhon Blend and Brew (no); Club Hopper - Auto Tennis Mahanakhon (no) | คิง เพาเวอร์ มหานคร (yes); ถนนมหานคร (no); Mahanakhon (no) | 1.40 / 2.30 | 0.05 / 0.10 |
| Chatuchak | Chatuchak Market Plant (no); Chatuchak Market, Bangkok (no); Chatuchak Market Section 7 Art Zone (near) | ตลาดนัดจตุจักร (yes); จตุจักร SRT (no); เขตจตุจักร (no) | 0.20 / 0.50 | 0.05 / 0.10 |
| จตุจักร | จตุจักร (no); จตุจักร ขายส่งกลางคืน (no); ณิชา จตุจักร (no) | ตลาดนัดจตุจักร (yes); จตุจักร SRT (no); เขตจตุจักร (no) | 0.20 / 0.30 | 0.10 / 0.20 |
| Sukhumvit Soi 11 | ซอยสุขุมวิท 11 (yes); สุขุมวิท 11 (no); ซอยสุขุมวิท 11/1 (no) | ซอยสุขุมวิท 11 (yes); สุขุมวิท 11 (no); ซอยสุขุมวิท 49/11 (no) | 6.10 / 11.30 | 0.20 / 0.30 |
| Lumphini Park | Lumpini Park, Krung Thep (no); Lumpini Bangkok City Park (yes); Lumpini Park Vibhavadi Chatuchak (no) | สวนลุมพินี (yes); สวนลุมพินี (ประตู 1) (near); สวนลุมพินี (ประตู 3) (near) | 0.35 / 0.50 | 0.10 / 0.20 |
| สวนลุมพินี | ห้องสมุดเพื่อการเรียนรู้สวนลุมพินี (near); none; none | สวนลุมพินี (yes); สวนลุมพินี at 13.73945° N (no); สวนลุมพินี-ประตู 1 (near) | 0.00 / 0.10 | 0.00 / 0.10 |
| BTS Asok | Lek Massage Bangkok - BTS Asok (no); none; none | อโศก (yes); สถานีอโศก (yes); Lek Massage Bangkok - BTS Asok (no) | 0.10 / 0.20 | 0.10 / 0.20 |
| ICONSIAM | ICONSIAM Playground (near); Kpn Iconsiam (near); Prada ICONSIAM (no) | ICONSIAM (yes); Icon Siam ริมแม่น้ำเจ้าพระยา (near); ICONSIAM Park (near) | 0.20 / 0.40 | 0.10 / 0.10 |
| Central World | Central World Live at Central World (no); Central World Store (no); Tu'i Central World (no) | centralwOrld (yes); Centralworld (no); Central World (no) | 0.40 / 0.60 | 0.20 / 0.40 |
| Chulalongkorn University | Chulalongkorn University Rowing Crew (near); Chulalongkorn University Systems Biology - CUSB Center (near); Financial Engineering Chulalongkorn University (near) | จุฬาลงกรณ์มหาวิทยาลัย (yes); Chulalongkorn University, college (yes); Chulalongkorn University, information (near) | 2.10 / 2.30 | 0.10 / 0.20 |
| Khao San Road | Luggage Storage Khao San Road - Radical Storage (near); none; none | ถนนข้าวสาร (yes); Khao San Road, restaurant (no); Khao San Road, nightclub (near) | 1.00 / 1.20 | 0.10 / 0.20 |
| ถนนข้าวสาร | ร้าน ถนนข้าวสาร (no); none; none | ถนนข้าวสาร (yes); ถนน ข้าวสาร Thanon Khao San (near); ถนนข้าวสาร KhaoSanRoad (near) | 0.80 / 0.90 | 0.10 / 0.10 |
| Grand Palace | The Grand Place Apartment (no); Young Place Grand Le Jardin (no); ซอยแกรนด์บริทาเนีย (no) | พระบรมมหาราชวัง (yes); grand palace, place of worship (no); Grand Palace, restaurant (no) | 0.40 / 0.50 | 0.10 / 0.10 |
| Suvarnabhumi | Suvarnabhumi Resort (no); Suvarnabhumi Airport (yes); SUVARNABHUMI 4.55 TW13 (near) | ท่าอากาศยานสุวรรณภูมิ (yes); สุวรรณภูมิ Airport Rail Link (near); Suvarnabhumi Airport (yes) | 1.50 / 2.30 | 0.10 / 0.20 |

I checked the point targets against the references below. Coordinates are latitude, then longitude. The OSM road and area checks use the downloaded geometries. Broad features can have several valid points inside their boundary. [Geometry checks](tools/check-locations.py), [Full result records](data/measurements.json)

| Target | Reference |
| --- | --- |
| Siam Paragon | 13.74639, 100.53500. [Wikipedia](https://en.wikipedia.org/wiki/Siam_Paragon) |
| Wat Arun | 13.74361, 100.48889. [Wikipedia](https://en.wikipedia.org/wiki/Wat_Arun) |
| Si Lom Road | Both road results lie on the OSM road between Charoen Krung and Rama IV. [OSM data for the tested segment](data/reference/silom.osm), [Si Lom Road](https://en.wikipedia.org/wiki/Si_Lom_Road) |
| King Power MahaNakhon | 13.72361, 100.52833. [Wikipedia](https://en.wikipedia.org/wiki/King_Power_Mahanakhon) |
| Chatuchak Weekend Market | 13.80083, 100.55139. [Wikipedia](https://en.wikipedia.org/wiki/Chatuchak_Weekend_Market) |
| Sukhumvit Soi 11 | Both road results lie on the OSM way near 13.7462, 100.5562. [OSM way](https://www.openstreetmap.org/way/25655853) |
| Lumphini Park | 13.73056, 100.54167. The old English result at rank 2 is inside the park. [Wikipedia](https://en.wikipedia.org/wiki/Lumphini_Park), [OSM park boundary](https://www.openstreetmap.org/way/23483299) |
| Asok BTS | 13.73703, 100.56042. [Wikipedia](https://en.wikipedia.org/wiki/Asok_BTS_station), [OSM station](https://www.openstreetmap.org/node/5391625873) |
| ICONSIAM | 13.72669, 100.51050. [Wikipedia](https://en.wikipedia.org/wiki/Iconsiam) |
| CentralWorld | 13.74694, 100.53972. [Wikipedia](https://en.wikipedia.org/wiki/CentralWorld) |
| Chulalongkorn University | 13.73836, 100.53210. Both university results are inside the OSM campus. [Wikipedia](https://en.wikipedia.org/wiki/Chulalongkorn_University), [OSM campus](https://www.openstreetmap.org/relation/90337) |
| Khao San Road | 13.75889, 100.49722. The new point lies on the OSM way. [Wikipedia](https://en.wikipedia.org/wiki/Khaosan_Road), [OSM way](https://www.openstreetmap.org/way/23610119) |
| Grand Palace | 13.75010, 100.49200. [Wikipedia](https://en.wikipedia.org/wiki/Grand_Palace) |
| Suvarnabhumi Airport | 13.69250, 100.75000. Both airport pins in the new results and the old airport pin are inside the OSM airport boundary. [Wikipedia](https://en.wikipedia.org/wiki/Suvarnabhumi_Airport), [OSM airport](https://www.openstreetmap.org/relation/6641648) |

## Where it still fails

The new index puts the MRT station first for `Silom` and `สีลม`. The road is second in both languages. Same-name pins several kilometres away survive the 150 m merge rule. The second and third English results for Siam Paragon are examples. Large sites such as Suvarnabhumi can also have several valid points farther apart than 150 m. Address numbers, business hours, and entrances were outside this test. A larger test should include independent queries for ordinary businesses, ambiguous sois, and transliterations.

## Data licences

- Protomaps roads, POIs, and buildings, plus the Overpass and OSM API records, derive from OpenStreetMap under ODbL 1.0. The map displays `© OpenStreetMap contributors` and links to the licence and credits. Preserve ODbL attribution and share-alike for redistribution of the derived search database. [OpenStreetMap copyright](https://www.openstreetmap.org/copyright), [ODbL 1.0](https://opendatacommons.org/licenses/odbl/1-0/)
- Overture Divisions uses ODbL. The Bangkok district and subdistrict inputs use OpenStreetMap and geoBoundaries. GeoBoundaries data is CC BY 4.0. The map credits both sources and Overture Maps Foundation. [Overture Divisions attribution](https://docs.overturemaps.org/attribution/#divisions), [CC BY 4.0](https://creativecommons.org/licenses/by/4.0/)
- Overture Places keeps source-specific terms. Meta, Microsoft, PinMeTo, DAC, Uberall, and OpenTravel Alliance use CDLA Permissive 2.0. AllThePlaces uses CC0 1.0. Foursquare uses Apache 2.0. Copyright 2024 Foursquare Labs, Inc. The builder changed the source records into search rows. Copies of the licence texts and Foursquare notice accompany the data. [Overture Places attribution](https://docs.overturemaps.org/attribution/#places), [Foursquare notice](https://opensource.foursquare.com/places-notice-txt/), [Local notice](data/licences/NOTICE-Foursquare.html), [Apache 2.0](data/licences/Apache-2.0.txt), [CDLA Permissive 2.0](data/licences/CDLA-Permissive-2.0.txt), [CC0 1.0](https://creativecommons.org/publicdomain/zero/1.0/)
- The basemap displays the credits supplied by OpenFreeMap for OpenFreeMap, OpenMapTiles, and OpenStreetMap. Wikipedia is a reference for the grading. The MahaNakhon alias comes from the OSM object's Commons category and also appears as the former name in Wikipedia. [OpenFreeMap attribution example](https://openfreemap.org/quick_start/), [MahaNakhon source](https://www.openstreetmap.org/way/444651219)

## Reproduce the benchmark

Run these commands from the project root. The build reads the cached Overture and OSM files and the existing BMA PMTiles extract. The benchmark reads POC A's original JavaScript and data. The `--map` switch also checks the live basemap and marker from `file://`.

```powershell
pocs/data-probe/.venv/Scripts/python.exe -I pocs/poc-a2-search/tools/osm-xml.py
node pocs/poc-a2-search/tools/tiles.mjs
node --max-old-space-size=4096 pocs/poc-a2-search/tools/build.mjs
node pocs/poc-a2-search/tools/measure.mjs --map
pocs/data-probe/.venv/Scripts/python.exe -I -X utf8 pocs/poc-a2-search/tools/check-locations.py
```

## Verdict

Static client-side search is good enough for finding Bangkok landmarks, stations, and named streets in a first version. It put the intended feature first on 18 of 20 queries and in the top three on all 20. A Bangkok Google Maps clone still needs house-number addresses, better coverage of local businesses, and better handling of ambiguous names. It also needs current business information and reranking based on where the user is searching.
