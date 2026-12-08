# Bangkok search and 3D zoning

Open [index.html](index.html) in Edge with internet access. Search in Thai or English. Choose a result to fly to its pin and see its zone in both plans.

## Search results

29 of 30 queries ranked the intended result first. 30 of 30 returned it in the top five. 30 selected pins returned a zone code in both plans.

The test used 10 landmarks, 10 streets, 5 stations, and 5 districts. A match had to pass checks for its name, feature type, and location. Station matches also had to match the rail network. The test selected the first correct hit in the top five. A miss used rank 1 if available. [Query checks](tools/queries.mjs)

Search time measures the engine. Result time runs from input to the completed list and includes the 120 ms debounce. The first query also loaded the POI index. The zone codes come from the displayed panel.

| Query | Top 1 | Top 5 | Selected rank | Search ms | Result ms | 2013 zone | Draft zone |
| --- | --- | --- | ---: | ---: | ---: | --- | --- |
| Grand Palace | Yes | Yes | 1 | 1.9 | 1579.3 | ขาว · ขาว1 | ทห. |
| สยามพารากอน | Yes | Yes | 1 | 0.8 | 126.3 | พ.5 · พ.5-2 | พ.8 · พ.8-6 |
| Wat Arun | Yes | Yes | 1 | 0.3 | 121.1 | ศ.1 · ศ.1-4 | ส. · ส.-87 |
| ตลาดนัดจตุจักร | Yes | Yes | 1 | 0.6 | 131.6 | พ.4 · พ.4-1 | ขก. |
| MahaNakhon | Yes | Yes | 1 | 0.3 | 120.7 | พ.5 · พ.5-6 | พ.8 · พ.8-11 |
| Don Mueang Airport | Yes | Yes | 1 | 0.5 | 134.0 | ส. · ส.-1 | ส. · ส.-4 |
| Bang Khun Thian seaside | Yes | Yes | 1 | 0.2 | 127.0 | ก.3 · ก.3-2 | ถนนโครงการ |
| Min Buri Market | No | Yes | 2 | 0.6 | 121.3 | พ.3 · พ.3-5 | พ.5 · พ.5-7 |
| Lat Krabang KMITL | Yes | Yes | 1 | 0.4 | 125.2 | ส. · ส.-51 | ส. · ส.-99 |
| วัดปากน้ำภาษีเจริญ | Yes | Yes | 1 | 0.3 | 127.8 | ย.9 · ย.9-21 | ย.13 · ย.13-22 |
| Sukhumvit Soi 11 | Yes | Yes | 1 | 1.7 | 127.1 | พ.5 · พ.5-3 | พ.8 · พ.8-8 |
| ถนนพระราม 4 | Yes | Yes | 1 | 1.1 | 127.4 | พ.3 · พ.3-26 | ถนน |
| Ratchadaphisek | Yes | Yes | 1 | 0.6 | 126.2 | ย.7 · ย.7-4 | ถนน |
| Ramkhamhaeng | Yes | Yes | 1 | 1.1 | 125.3 | พ.3 · พ.3-15 | ถนน |
| Phetkasem | Yes | Yes | 1 | 0.2 | 126.4 | ย.6 · ย.6-31 | ถนน |
| Bang Na-Trat | Yes | Yes | 1 | 0.2 | 120.7 | ย.7 · ย.7-25 | ถนน |
| Charan Sanitwong | Yes | Yes | 1 | 0.3 | 124.1 | ย.9 · ย.9-15 | ถนน |
| Vibhavadi Rangsit | Yes | Yes | 1 | 0.3 | 131.3 | ย.4 · ย.4-1 | ถนน |
| Suwinthawong | Yes | Yes | 1 | 0.2 | 120.3 | ย.6 · ย.6-11 | ถนน |
| Kanchanaphisek | Yes | Yes | 1 | 0.3 | 130.0 | ย.2 · ย.2-15 | ถนน |
| BTS Asok | Yes | Yes | 1 | 0.3 | 129.6 | พ.5 · พ.5-4 | ถนน |
| MRT หลักสอง | Yes | Yes | 1 | 0.4 | 122.7 | พ.3 · พ.3-34 | ถนน |
| Min Buri MRT | Yes | Yes | 1 | 0.4 | 121.2 | พ.2 · พ.2-2 | ส. · ส.-31 |
| Lat Krabang Airport Rail Link | Yes | Yes | 1 | 0.8 | 131.8 | ก.1 · ก.1-16 | ขก. |
| SRT ดอนเมือง | Yes | Yes | 1 | 0.3 | 122.9 | ย.4 · ย.4-6 | ขก. |
| เขตทวีวัฒนา | Yes | Yes | 1 | 0.6 | 121.7 | ก.4 · ก.4-21 | ก.2 · ก.2-26 |
| Nong Chok district | Yes | Yes | 1 | 0.2 | 126.6 | ย.5 · ย.5-8 | ย.7 · ย.7-7 |
| เขตคลองสามวา | Yes | Yes | 1 | 0.9 | 134.6 | ก.1 · ก.1-6 | ก.2 · ก.2-8 |
| Bang Khun Thian district | Yes | Yes | 1 | 0.2 | 121.3 | ก.4 · ก.4-36 | ก.2 · ก.2-46 |
| เขตหนองแขม | Yes | Yes | 1 | 0.5 | 122.9 | ย.3 · ย.3-60 | ย.4 · ย.4-51 |

## Cold load and rendering

Headless Edge 158.0.4370.61 ran at 1440 × 900. Each cold run used a fresh browser context. Cold load ends when the map is idle and the search core is ready. Byte totals include local files, HTTPS transfer, and replayed OpenFreeMap tiles.

| Initial plan | Cold load ms | Local bytes | HTTPS bytes | Replayed tile bytes | Total bytes |
| --- | ---: | ---: | ---: | ---: | ---: |
| 2013 | 3562.0 | 4,835,380 | 953,331 | 10,607,372 | 16,396,083 |
| Draft | 5089.3 | 6,375,837 | 953,857 | 10,607,372 | 17,937,066 |

Grand Palace showed core results in 144.1 ms and finished in 1579.3 ms. It read a 42,853,136-byte POI file. Median result time for the other 29 queries was 126.2 ms.

| Orbit at 60° pitch, zoom 16.6 | FPS | Rendered building features at start |
| --- | ---: | ---: |
| Silom | 8.33 | 479 |
| Min Buri | 10.64 | 16 |

Each orbit ran for five seconds. SwiftShader gives a software-rendering lower bound. The runs logged 0 console errors, 0 uncaught page errors, 0 map errors, 0 HTTP error responses, and 0 failed requests. The failed-request count excludes canceled requests. [Raw measurements](data/validation.json)

## Citywide coverage

The BMA source supplied 50 district names and 180 subdistrict names. The index merges those names with A2 points. Thai queries returned 230 of 230 official divisions in the top five. English queries returned 230 of 230. [BMA boundary snapshot](data/bma-admin-area.geojson)

At zoom 15.4, roads rendered in 50 of 50 district views, labels in 47, and 3D buildings in 47. Each view used the district search point and an 800 × 600 viewport. Exact lookup returned a 2013 zone at 50 points and a draft zone at 50.

Six follow-up views at zoom 16.5 checked three district offices, Seacon Square in Prawet, Bang Kapi MRT, and Wongsakorn Market in Sai Mai. Roads, labels, and 3D buildings rendered together in at least one view in 50 of 50 districts.

Z2 measured zoning coverage at 99.30% of BMA for 2013 and 99.63% for the draft. Z6 uses the same lookup polygons. [Z2 coverage](../poc-z2-bma-zoning-data/REPORT.md#coverage-and-geometry)

- [MahaNakhon search and both zones](screenshots/mahanakhon-search.png)
- [Min Buri in 3D](screenshots/min-buri-3d.png)
- [Whole BMA with 2013 zoning](screenshots/whole-bma.png)
- [Whole BMA with draft zoning](screenshots/whole-bma-draft.png)

## Remaining gaps

- Min Buri Market MRT ranks ahead of the market for the shared name.
- The index has no house-number search. Nearby duplicates, missing aliases, and incorrect POI pins can still appear.
- The search snapshot covers a bounding box around BMA. Some results fall outside the administrative boundary. Roads and districts use representative points.
- OpenFreeMap extrudes mapped OpenStreetMap footprints and can show estimated heights. Missing footprints leave gaps, especially outside central Bangkok. [Basemap and building coverage](../../reports/Bangkok%203D%20map%20data%20and%20tools.md)
- Plan gaps can return “No mapped zone.” The draft source has 29 records with null geometry. [Z2 geometry checks](../poc-z2-bma-zoning-data/REPORT.md#coverage-and-geometry)

## Data sources

The search index combines OpenStreetMap, Protomaps, Overture Places, and Overture Divisions. Z6 adds official BMA division names, five sets of aliases, and in-BMA points on Highway 34 and Charan Sanitwong Road. The seaside query points to the Bang Khun Thian Mangrove Learning Center. [A2 data licences](../poc-a2-search/REPORT.md#data-licences), [BMA boundaries](https://cpudgiapp.bangkok.go.th/arcgis/rest/services/EXTERNAL/Basemap_2564_Public/MapServer/19), [Thailand tourism portal](https://thailand.go.th/public/useful-information-detail/009_045), [Local licence texts](data/licences/)

Run `node tools/validate.mjs` from this folder. The validator uses Playwright Core 1.65.2. The page uses MapLibre GL JS 6.21.0, Turf 7.5.1, RBush 3.0.1, Proj4js 2.20.9, and Noto Sans Thai 5.3.1. Run `node tools/extend-index.mjs` to regenerate the core from A2 and the copied BMA file.
