# Bangkok photorealistic 3D tiles

7 December 2026

## Run the proof of concept

Open [index.html](index.html) from disk in a browser with WebGL 2 and internet access. Select a bookmark to fly to its coordinates. Switch to **Cesium OSM Buildings** to see the alternative building layer. Select **Show plot** to open the Silom edit view. **Move vertex** moves the yellow corner east or resets it.

The page pins CesiumJS 1.148.1 and Turf 7.2.0 on jsDelivr. CesiumJS 1.148.1 was the latest stable release on the test date. The Google view hides the globe and keeps Google and data-provider credits visible. The OSM view uses an untextured ellipsoid so you can see building shapes. [CesiumJS release](https://github.com/CesiumGS/cesium/releases/tag/1.148.1) · [CesiumJS Google tiles guide](https://cesium.com/learn/cesiumjs-learn/cesiumjs-photorealistic-3d-tiles/)

The bundled Cesium ion token loads Google asset `2275207` and OSM asset `96188`. To change credentials, use **Tile credentials** or append `?key=YOUR_KEY_OR_TOKEN` to the file URL. Use `&keyType=google` or `&keyType=ion` to override detection. A Google key changes the Google layer to direct API access. OSM still uses the ion token.

## Google coverage

All 11 views loaded with the bundled token. At each bookmark the camera was 400.03 m above the WGS84 ellipsoid with a pitch of −35.01°. I checked north and south headings. The captures followed at least 700 ms with no queued or processing tiles. I marked buildings as mesh coverage when distinct roofs and walls rose above the surrounding terrain. A baked shadow or a warped patch of aerial imagery did not meet that test.

| Spot (longitude, latitude) | Building mesh | Quality note | Capture |
| --- | --- | --- | --- |
| MahaNakhon / Silom (100.5283, 13.7234) | No | Some coarse relief and dark tower shadows. The view lacks a standing MahaNakhon skyline. | [North](screenshots/google-silom.png) · [South](screenshots/google-silom-south.png) |
| Siam Paragon (100.5348, 13.7462) | Yes, partial | The mall has raised, textured walls in the opposite view. They are warped, and nearby structures are mostly flat or distorted. | [North](screenshots/google-siam-paragon.png) · [South](screenshots/google-siam-paragon-south.png) |
| Wat Arun (100.4889, 13.7437) | No | Temple roofs and river edges are distinct. The prang does not stand out as a textured 3D structure. | [North](screenshots/google-wat-arun.png) · [South](screenshots/google-wat-arun-south.png) |
| Grand Palace (100.4913, 13.7500) | No | Roof patterns and courtyards are visible. No distinct building volumes around them. | [North](screenshots/google-grand-palace.png) · [South](screenshots/google-grand-palace-south.png) |
| Chatuchak Market (100.5503, 13.7999) | No | The market's repeated roof strips lie on a mostly flat surface. | [North](screenshots/google-chatuchak.png) · [South](screenshots/google-chatuchak-south.png) |
| Bang Na (100.6050, 13.6680) | No | The exhibition roofs and road junction read as aerial imagery. Much of the surrounding area is flat. | [North](screenshots/google-bang-na.png) · [South](screenshots/google-bang-na-south.png) |
| Lat Krabang (100.7520, 13.7270) | No | Soft aerial textures show roofs and fields on a flat surface. | [North](screenshots/google-lat-krabang.png) · [South](screenshots/google-lat-krabang-south.png) |
| Min Buri (100.7480, 13.8130) | No | Housing blocks, sheds, and fields are visible. Roof and ground heights look alike. | [North](screenshots/google-min-buri.png) · [South](screenshots/google-min-buri-south.png) |
| Don Mueang (100.6040, 13.9130) | No | Runways and aircraft are visible. Terminal roofs show no clear raised facades. | [North](screenshots/google-don-mueang.png) · [South](screenshots/google-don-mueang-south.png) |
| Nonthaburi center (100.5140, 13.8620) | No | Roads, ponds, and roof textures are clear. Surrounding blocks lack distinct height. | [North](screenshots/google-nonthaburi.png) · [South](screenshots/google-nonthaburi-south.png) |
| Samut Prakan center (100.5970, 13.5990) | No | The river edge and streets are legible. A sharp tone seam crosses the river. Buildings read as flat imagery. | [North](screenshots/google-samut-prakan.png) · [South](screenshots/google-samut-prakan-south.png) |

The same renderer showed tall textured facades in San Francisco as a control. The Bangkok samples support the research note's coverage concern. Siam Paragon shows that coverage can include pockets of building relief. The results apply to the tested views on the test date. [San Francisco control](screenshots/google-san-francisco-control.png)

## Cesium OSM Buildings

All three OSM views contain 3D buildings. I picked features on a 30-point screen grid and counted height tags, level tags, and missing tags. A building part can count as a separate feature. Cesium estimates heights from `building:levels` at 3 m per level and assumes at least one level. Explicit heights are OSM tags with no survey check in this POC. [Cesium OSM Buildings metadata](https://cesium.com/platform/cesium-ion/content/cesium-osm-buildings/)

| Spot | Buildings present | Height findings | Capture |
| --- | --- | --- | --- |
| Silom | Yes | Dense skyline. Of 15 picks, 9 have height tags, 3 have level tags only, and 3 have neither. Silom Suite has a 125 m building-part tag. | [PNG](screenshots/osm-silom.png) |
| Bang Na | Yes | A few tall towers and many low blocks. Of 9 picks, 1 has an explicit height, 2 have level tags only, and 6 have neither. Building C has a 98 m tag. | [PNG](screenshots/osm-bang-na.png) |
| Min Buri | Yes | Large gaps and low, uniform housing clusters. The one feature hit on the grid has no height or level tag and looks like a default low extrusion. | [PNG](screenshots/osm-min-buri.png) |

## Silom plot

The demo uses a six-vertex boundary around MahaNakhon CUBE near 100.52854° E, 13.72404° N. It spans about 59 by 82 m before the edit. I used the project's Overture footprints to place the test boundary west of the Chong Nonsi station. The boundary is approximate. Turf insets the ring by 6 m. Cesium draws a 60 m extrusion with a translucent cyan fill and white edges. The proposal starts at an assumed −18 m relative to the WGS84 ellipsoid. [Local Overture extract](../data-probe/out/silom_buildings.geojson)

**Move vertex** shifts one corner about 14 m east and updates both surfaces in the same page. The mask uses `ClippingPolygonCollection` on the streamed tileset. It removes terrain and imagery inside the plot as well as any geometry there, so the bare cut shows the scene background.

Ten moves and resets took a median of 2.0 ms of JavaScript work, with a range of 1.3 to 34.9 ms. The median time from the edit handler to Cesium's next post-render callback was 111.4 ms, with a range of 21.4 to 136.1 ms. The first button click reached that callback in 21.4 ms. Playwright saw both sets of vertices change and the captures show both shapes change. The timing ends at Cesium's callback before browser presentation.

[Uncut site](screenshots/plot-uncut.png) · [Initial cut and massing](screenshots/plot-before-move.png) · [After the vertex move](screenshots/plot-after-move.png)

## Performance and validation

Playwright 1.62.1 opened `file://` in Chromium 151.0.7922.34 at 1360 × 850 with device pixel ratio 1. Chrome used ANGLE and SwiftShader. No server, account, personal credential, or file-access flag was needed.

| Silom measurement | Result |
| --- | --- |
| Cold bookmark tile transfer | 13,056,258 response-body bytes (12.45 MiB) across 437 successful Google tile responses, including one root. |
| Time for cold view to settle | 10.05 s after the Google tileset was created. Includes the stability wait. |
| Orbit | 97 frames over 10.35 s, or 9.38 FPS. Headless software GL is a lower bound for this workload. |
| Cesium tileset memory estimate | 99,487,417 bytes (94.88 MiB) at first settle. Peak 152,438,035 bytes (145.38 MiB) during the orbit. |

The transfer is the sum of Playwright `responseBodySize` values for Google `/v1/3dtiles/` responses through the first capture. It excludes CDN downloads, the ion endpoint, and transport overhead. Memory comes from `tileset.totalMemoryUsageInBytes`. It estimates loaded tile geometry and textures and accumulates as views enter the cache. [Cesium tileset API](https://cesium.com/learn/cesiumjs/ref-doc/Cesium3DTileset.html#totalMemoryUsageInBytes)

Run `node validate.cjs` with Playwright and Chromium installed to repeat the checks. `PLAYWRIGHT_MODULE` and `PLAYWRIGHT_CHROMIUM_EXECUTABLE` can point to existing installations. Set `CESIUM_CHECK` to `detail` for the opposite headings and control view, or `plot` for the focused plot and credential checks. The raw artifacts record the camera, stream, console, and request results. [Main run](validation.json) · [Coverage cross-check](validation-detail.json) · [Final plot run](validation-plot.json)

## Failures and fixes

The sandbox proxy refused the initial CDN check with `curl: (7) Failed to connect to cdn.jsdelivr.net:443 over proxy 127.0.0.1 after 0 ms: Could not connect to server`. An approved network run reached the CDN and the two ion endpoints. Google returned HTTP 200 for the root. The main browser run recorded zero HTTP responses at 400 or above, zero page errors, and zero Cesium tile failures. Chromium canceled 48 in-flight requests with `net::ERR_ABORTED`, mostly during the orbit. Each bookmark still settled. The console also logged SwiftShader `ReadPixels` stalls and a Cesium geocoder warning. I corrected the helper's geocoder option for the detail run. The app uses fixed bookmarks and has no geocoder.

The first cut showed a hole and the moving corner. The entity-based cyan massing was invisible in its captures. I rebuilt the proposal and outline with synchronous Cesium primitives. The final plot run verifies both. Mock responses confirmed that a `?key=` Google key goes to Google and an ion token entered in the form goes to Cesium ion. Live service access used the bundled token.

## Google Map Tiles API terms and pricing

- **Price.** Direct API use has a global free cap of 1,000 root requests per month. The first paid tier is US$6 per 1,000 root requests through 100,000 total monthly requests. For example, 10,000 monthly roots cost US$54 at that rate. Accounts eligible for India pricing have 7,000 free and pay US$3.30 per 1,000 at the first paid tier. [Global pricing](https://developers.google.com/maps/billing-and-pricing/pricing#maps-3d-tiles) · [India pricing](https://developers.google.com/maps/billing-and-pricing/pricing-india#maps-3d-tiles)
- **Session.** One root request starts a session of about three hours. You can pan, orbit, and move to new sites within that session. Google identifies root requests as the billing unit. Google describes the window as at least three hours in its guide and up to three hours on its billing page. Budget for a new root at three hours. [3D Tiles guide](https://developers.google.com/maps/documentation/tile/3d-tiles#getting_tiles) · [Usage and billing](https://developers.google.com/maps/documentation/tile/usage-and-billing#photorealistic-3d-tiles) · [Google's root billing announcement](https://mapsplatform.google.com/resources/blog/photorealistic-3d-tiles-now-preview-updated-daily-quotas/)
- **Attribution.** Show the Google Maps logo and aggregate the copyright credits from all displayed tiles. Keep the logo clear of renderer logos and other credits. Identify any proposed model as your own layer. With CesiumJS, enable `showCreditsOnScreen`. [Map Tiles API policies](https://developers.google.com/maps/documentation/tile/policies#photorealistic_3d_tiles)
- **Caching.** Follow response `Cache-Control` and `ETag` headers within the agreement's limited permissions. Google prohibits prefetching, bulk download, extraction, and offline use. Cesium ion also restricts inclusion of Google content in electronic or printed documents. The PNGs in this POC are separate local validation captures. [Map Tiles API policies](https://developers.google.com/maps/documentation/tile/policies#pre-fetching_caching_or_storage_of_content) · [Google Maps Platform Terms §3.2.3](https://cloud.google.com/maps-platform/terms) · [Service Specific Terms](https://cloud.google.com/maps-platform/terms/maps-service-terms) · [Cesium ion Appendix B-2](https://cesium.com/legal/terms-for-google/)
- **Clipping.** Cesium documents runtime masking of streamed Google tiles to display an independent design. Google expressly allows independent overlays. Its public Map Tiles terms give no express grant for cutting and exporting the source mesh or making new geometry from it. This POC masks pixels at render time and uses an independently specified plot and massing. Confirm the product's specific use under the applicable agreement before launch. [Cesium clipping example](https://cesium.com/learn/cesiumjs-learn/cesiumjs-clipping-polygons/) · [Map Tiles API policies](https://developers.google.com/maps/documentation/tile/policies#geodata_overlays_with_photorealistic_3d_tiles) · [Google Maps Platform Terms §3.2.3](https://cloud.google.com/maps-platform/terms)
- **Renderer.** Google permits compatible third-party renderers including CesiumJS when they show the required attribution. The app displays one basemap at a time. The Google terms restrict using Google content with a separate non-Google map. [3D Tiles guide](https://developers.google.com/maps/documentation/tile/3d-tiles) · [Google Maps Platform Terms §3.2.3(e)](https://cloud.google.com/maps-platform/terms)

CesiumJS ships its token for trying the library. Cesium asks users to replace it with an account token when they start development. It is distinct from the default token in your own ion account. [Cesium ion access tokens](https://cesium.com/learn/ion/cesium-ion-access-tokens/)

Cesium ion Community is free for individual use and evaluation. It includes 10 GB storage and quotas of 15 GB streamed, 1,000 Google 3D roots, 1,000 global imagery sessions, 50,000 geocodes, and 10 eligible asset clips per month. Preview quotas include 20 gigapixels per month for reality modeling and five hours per month for reality analysis. The BIM/CAD preview counts against regular storage and streaming quotas. Commercial plans start at US$149 per month for an individual. External integrations may require a separate license. The research note's 10,000 Google root quota belongs to Premium. [Cesium ion plans and FAQ](https://cesium.com/platform/cesium-ion/pricing/) · [Cesium ion Terms of Service](https://cesium.com/legal/terms-of-service/)

## Verdict

Google Photorealistic 3D Tiles are unsuitable as the sole base for a Bangkok plot tool. Siam Paragon showed partial, distorted building relief, and the other ten views lacked clear building volumes at the tested spots. Cesium cut the Silom surface and reshaped the proposal live, but the scene lacked the standing buildings the tool needs. OSM supplied 3D context at all three tested sites, with gaps and default heights outside the center. Direct Google access costs US$6 per 1,000 roots at the first global paid tier after 1,000 free roots each month.
