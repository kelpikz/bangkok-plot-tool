# GISTDA 3D buildings for Bangkok

Checked 2026-12-07.

## Verdict

Leave GISTDA buildings out of the public Bangkok map for now. The nationwide LoD1 tiles require an API key, and GISTDA's catalog lists the licence as unspecified. Ask GISTDA for written permission to display the tiles on a public third-party map, including any attribution requirements and an approved access method. If GISTDA grants permission, test that access method from the map's origin and check Bangkok's building heights before launch.

## Endpoints and access

| Endpoint | Finding |
| --- | --- |
| [Nationwide LoD1 tileset](https://api-gateway.gistda.or.th/api/2.0/resources/3d-tiles/thailand-lod/tileset.json) | GISTDA documents OGC 3D Tiles for building models across Thailand. The catalog requires an API key. |
| [Khon Kaen LoD2 tileset](https://api-gateway.gistda.or.th/api/2.0/resources/3d-tiles/khon-kaen-lod2/tileset.json) | A separately documented 3D Tiles resource for Khon Kaen. It uses the same API gateway. |
| [Thailand building footprints](https://api-gateway.gistda.or.th/api/2.0/resources/features/thailand-buildings-footprint/items) | The docs show GeoJSON and a `globalId` lookup. An API key is required. |
| [Vallaris viewer tileset path](https://vallaris.dragonfly.gistda.or.th/core/api/3d/1.0/collections/67e22a70f6e39c2682101700/3dTiles/tileset.json) | Chromium saw HTTP 200 with an API key in the official viewer's initial view near Pattaya. The collection's extent and relationship to the nationwide LoD1 resource are unverified. |

GISTDA documents HTTP 407 for an omitted key and 401 for an invalid key on the LoD1 and footprint endpoints. These are documented responses. No direct request was made after the key requirement was confirmed. The vector tile operation in the same docs is for urban heat islands. I found no I3S or building vector tile endpoint in the viewer startup or service docs. [GISTDA API documentation](https://3d.gistda.or.th/services) · [GISTDA 3D catalog](https://opendata.gistda.or.th/en/dataset/gistda-3d-tiles)

The landing page loaded in the T3 Chromium browser. Its Open 3D Map button started anonymous sign-in and opened the viewer, which sent the keyed Vallaris request. I closed the viewer after seeing that request. I did not register an account, supply a key, or replay a keyed URL. The viewer's public terrain worker identifies CesiumJS 1.135.0. Startup also requested quantized terrain and token-bearing basemap PNGs. The request log contains parameter names only. [Viewer](https://3d.gistda.or.th/app) · [Cesium worker](https://3d.gistda.or.th/cesium/Workers/createVerticesFromQuantizedTerrainMesh.js) · [Redacted network log](data/viewer/network.json)

## Format, CORS and building heights

| Check | Result |
| --- | --- |
| Live LoD1 JSON and child tiles | Access stopped at the API key requirement. No manifest or child tile was downloaded. |
| `Access-Control-Allow-Origin` | Unmeasured. The official viewer's keyed HTTP 200 does not establish access from the map's origin. |
| Bounding volume and `geometricError` | The API docs show a 3D Tiles 1.1 example. Its root has a `region` of about 99° E, 14° N to 102.34° E, 20° N, with heights of 0 to 500 m. The example uses a root `geometricError` of 500 and `ADD` refinement. The example starts north of Bangkok. Live values are unknown. |
| Tile payload | The example child URI ends in `.b3dm`. The deployed child format and 3D tile feature properties remain unverified. |
| Footprint properties | The distinct GeoJSON example shows a feature `id`, plus `globalId`, `height` and `buildingType` in `properties`. It gives a sample height of 24.5. It does not specify the height units or show a `source` field. |
| Silom and Sathorn | No counts or heights measured inside 100.525 to 100.540° E, 13.718 to 13.728° N. |
| Tower checks | No GISTDA height was available for MahaNakhon, whose supplied reference height is about 314 m. State Tower's supplied point falls west of the sample box and would need a separate check. Its supplied reference height is about 247 m. |

The 2025 FOSS4G slides list GISTDA, Google Open Buildings and Microsoft as footprint sources. They report about 41 million features nationally and about 950,000 in a single S2 level-9 cell covering Bangkok and Nonthaburi. The 950,000 figure is far broader than the Silom sample box. The slides describe extruding footprints and using a DEM to place buildings on the ground. They give no method for assigning building heights. [FOSS4G slides](https://speakerdeck.com/prasong/from-thousands-to-seamless-the-power-of-virtual-tilesets-in-thailands-3d-landscape) · [FOSS4G session](https://talks.osgeo.org/foss4g-2025/talk/CPM8TS/)

## File test and screenshots

Playwright opened [index.html](index.html) from `file://` in Chromium 151.0.7922.34. It loaded CesiumJS 1.135.0 from jsDelivr. The page labels both views and accepts a future public HTTPS tileset via its `tileset` query parameter. I left that parameter empty because no keyless GISTDA building URL was verified. The screenshots show the camera targets with no buildings. No console warnings, errors or failed requests appeared in the final runs. They do not test GISTDA's CORS policy. [Console log](data/file-preview/console.json) · [Capture script](scripts/capture.cjs)

- [Silom and Sathorn, 100.5325° E, 13.7230° N](data/file-preview/silom.png)
- [Bang Na, 100.6050° E, 13.6680° N](data/file-preview/bang-na.png)

## Licence and attribution

- The catalog classifies the dataset as “public data” (`ข้อมูลสาธารณะ`). Its licence field reads “License not specified.” The nationwide LoD1 resource repeats that licence status and says users can apply for an API key at the GISTDA gateway. [Dataset record](https://opendata.gistda.or.th/en/dataset/gistda-3d-tiles) · [LoD1 resource record](https://opendata.gistda.or.th/en/dataset/gistda-3d-tiles/resource/f0b0d3d8-c870-4c33-978c-c1551433aed1)
- The Thai product terms page is headed “Terms and conditions” (`ข้อกำหนดและเงื่อนไข`). The body is a “Draft cookie policy” (`ร่างนโยบายคุกกี้`) about how GISTDA uses site cookies. The product footer reserves rights. I found no grant covering third-party public display or a dataset attribution rule on those pages. [Product terms](https://3d.gistda.or.th/term) · [Product site](https://3d.gistda.or.th/)
- Permission for third-party public display and the required attribution remain unconfirmed. The catalog lists the GISTDA geoinformatics innovation office and its mapping and survey division as contacts at `info@gistda.or.th`. [Dataset contact](https://opendata.gistda.or.th/en/dataset/gistda-3d-tiles)
