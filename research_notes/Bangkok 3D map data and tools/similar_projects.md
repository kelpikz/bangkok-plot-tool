# Similar open-source projects: city-scale and planet-scale 3D web maps (state as of 2026-12-07)

Method notes. GitHub stars, licence and last-push dates come from the GitHub REST API, read through the `gh` CLI that was already logged in on this machine (WebFetch got HTTP 403 from api.github.com). No API key was created or typed in. "Last push" is the repo `pushed_at` date. Internals come from DeepWiki answers (streets-gl, headway, 3DTilesRendererJS), READMEs and official docs. Some DeepWiki repos were not indexed (reearth/plateauview, laem/cartes). Items marked "Inference" are my own reasoning, not cited facts.

---

## Q1. Which project is closest to a "3D Google Maps for one city" that we could fork or copy for Bangkok? What does it take to point it at Bangkok?

### Takeaway
No single repo is a ready-made 3D Google Maps for one city. The closest 3D viewer is streets-gl (OSM buildings with roofs, on-the-fly meshes), but it is tied to a hosted planet tile server and has had no commits since 2025-08-21. The closest "self-hosted Google Maps" stack is Headway (map, search, routing for any extract, including Bangkok through BBBike), but it is 2D and only confirmed on Linux and macOS. The fastest 40-hour path is MapLibre + PMTiles + fill-extrusion, using the pieces that these projects share (Planetiler, PMTiles, pelias/photon-style search).

### Cited Findings
- streets-gl is a real-time 3D OSM renderer written in TypeScript on a custom WebGL2 wrapper, with a render graph. Geometry is generated on the fly, following the OSM "Simple 3D Buildings" schema. Features include global search via Nominatim, terrain LODs and heavy post-processing. The README says a discrete GPU is likely needed for smoothness. — [streets-gl README](https://github.com/StrandedKitty/streets-gl) (MIT, 1,132 stars, last push 2025-08-21, so no commits in the 15 months before today)
- streets-gl reads vector tiles from `https://tiles.streets.gl/vector/{z}/{x}/{y}` (PBF). The README says they are made from OSM planet files with a modified Planetiler (https://github.com/strandedkitty/planetiler), coastline water is filled from osmdata.openstreetmap.de shapefiles, tiles are updated by hand 2 to 4 times a month, and a small Node.js server serves them. Terrain comes from the Esri "Terrain 3D" tileset. — [streets-gl README](https://github.com/StrandedKitty/streets-gl), [DeepWiki answer](https://deepwiki.com/search/bb8af7a9-c56c-42b5-a4de-35ff67e1561a)
- streets-gl also has an `OverpassVectorFeatureProvider` that builds tiles at runtime from Overpass queries (alternate source). — [DeepWiki answer](https://deepwiki.com/search/bb8af7a9-c56c-42b5-a4de-35ff67e1561a)
- Headway is a "maps stack in a box": frontend, basemap, geocoder and routing engine. It accepts one of 200+ predefined cities or your own OSM extract. Needs 8 GB RAM and 50-100 GB disk for the build; about 4 GB RAM to run a medium metro. Confirmed on amd64 Linux and macOS only. Apache-2.0, 3,021 stars, last push 2026-12-07. — [Headway README](https://github.com/headwaymaps/headway)
- Headway build steps: `+extract` takes a local `<area>.osm.pbf` or downloads `https://download.bbbike.org/osm/bbbike/${area}/${area}.osm.pbf`. Then Planetiler 0.7.0 makes `${area}.mbtiles`, Valhalla makes routing tiles, and Pelias imports OSM, Who's On First and OpenAddresses into Elasticsearch (plus Placeholder). Run with `earthly -P +build --area="CityName"`. Transit is not supported for custom extracts. — [DeepWiki answer](https://deepwiki.com/search/1734a981-f3f9-46c6-abde-9f14cf5449b6)
- BBBike lists Bangkok as a city extract (the only Thailand entry). — [BBBike index](https://download.bbbike.org/osm/bbbike/)
- cartes.app (laem/cartes) was a French consumer maps web app. The repo moved to `cartesapp/cartes` and is archived on GitHub with a note that it moved to https://codeberg.org/cartes/web. AGPL-3.0, 290 stars, last push 2026-09-09. I could not read its internals (DeepWiki did not have it). — [GitHub repo](https://github.com/cartesapp/cartes)
- OpenFreeMap: free map hosting from OSM. No tile server. Planetiler makes MBTiles, which are written into Btrfs images (about 300 million hard-linked small files) and served by tuned nginx. Planet builds run weekly. Code is MIT. 6,581 stars, last push 2026-12-07. The README says it is "not something you can install locally". The README does not mention 3D buildings. — [OpenFreeMap README](https://github.com/hyperknot/openfreemap)
- OSM Buildings (OSMBuildings/OSMBuildings): last commit 2020-10-27, last push 2021-04-29, so inactive. The README notes the project name was taken by a company and links a blog post. 1,013 stars. — [GitHub repo](https://github.com/OSMBuildings/OSMBuildings)
- ViziCities (UDST/vizicities): BSD-3-Clause, 2,705 stars, last push 2019-02-02, so abandoned. — [GitHub repo](https://github.com/UDST/vizicities)

### Inferences
- To point streets-gl at Bangkok you would need to (a) run the modified Planetiler fork on a Thailand or Bangkok PBF and (b) host the vector tiles in the same schema, then change the tile URL in its `Config`. Work is likely 1 to 2 days with a risk that the custom tile schema is poorly documented. I did not verify the schema docs. The hosted `tiles.streets.gl` already covers the planet, so you can also use it as-is for a first test (only OSM data, so Bangkok building heights depend on OSM tags).
- Headway is the best base for "search + routing + basemap" only if you accept Docker/Earthly on Linux (WSL2 on Windows is likely the way; not verified). Its map is 2D, so you would add a fill-extrusion layer yourself.

### Gaps
- f4map: I did not research it. It was not in any source I fetched. Treat as closed-source and unverified.
- cartes.app internals (search, vector source) were not retrieved. The repo is archived on GitHub and now lives on Codeberg.
- I did not find a live demo URL for Headway that I could verify. streets-gl demo: https://streets.gl (from README). OSM2World demo: https://osm2world.org/demo/ (from README).
- I found no open-source Bangkok 3D map or digital twin by an established project. See Q5 for the Bangkok repos that exist.

---

## Q2. What are the common pipelines? Which steps run easily on Windows?

### Takeaway
Two pipelines dominate. (A) OSM or Overture -> Planetiler (or tilemaker/tippecanoe) -> PMTiles or MBTiles (MVT) -> MapLibre `fill-extrusion`. (B) footprints or CityGML -> 3D Tiles -> CesiumJS or 3DTilesRendererJS. Pipeline A has a Windows-friendly path (Planetiler single-file `planetiler.exe`, `pmtiles.exe`). Pipeline B needs more custom conversion work.

### Cited Findings
- Planetiler: `planetiler --area=monaco --output=monaco.pmtiles`, `--osm-path` for a local PBF. Needs RAM of about 0.5x the PBF size and 5-10x disk. Output PMTiles or MBTiles, tile format MVT (or MLT with `--tile-format=mlt`). Benchmarks: planet in 19 min on a 192-core machine (v0.10.1). Apache-2.0, 2,276 stars, last push 2026-12-07. — [Planetiler README](https://github.com/onthegomap/planetiler)
- Planetiler on Windows: a single-file launcher `planetiler.exe` exists (SmartScreen may warn); the jar needs Java 25+ and runs with `java -jar planetiler.jar`. Java profiles need Java 22+ per one README line and Java 25+ per another (README is inconsistent). YAML profiles need no Java code. — [Planetiler README](https://github.com/onthegomap/planetiler)
- Planetiler's YAML custom-map module: define layers with `source`, `geometry`, `min_zoom`, `include_when` and `attributes`, then `planetiler roads.yaml --output=roads.pmtiles`. — [Planetiler README](https://github.com/onthegomap/planetiler)
- Protomaps basemaps: its `Buildings.java` profile reads `height`, `min_height` and `building:levels`. If height is missing it uses `max(levels,1) * 3 + 2` metres. It tags `building:part` features as `building_part`, and quantizes height by zoom in a post step. — [Buildings.java](https://github.com/protomaps/basemaps/blob/main/tiles/src/main/java/com/protomaps/basemap/layers/Buildings.java) (repo: ODbL produced-work basemap, 783 stars, last push 2026-09-11)
- Protomaps daily planet builds: https://maps.protomaps.com/builds, about 120 GB, zoom 0-15, ODbL attribution required; copy rather than hotlink. — [Protomaps downloads docs](https://docs.protomaps.com/basemaps/downloads)
- `pmtiles extract INPUT OUTPUT --bbox=MIN_LON,MIN_LAT,MAX_LON,MAX_LAT` cuts a region from a local or remote clustered archive; `pmtiles serve` serves a ZXY endpoint. The docs do not name a Windows binary; the CLI is a single binary from GitHub Releases. Each extra zoom level roughly doubles file size (use `--maxzoom`). — [PMTiles CLI docs](https://docs.protomaps.com/pmtiles/cli), [Protomaps downloads docs](https://docs.protomaps.com/basemaps/downloads)
- go-pmtiles: BSD-3-Clause, 648 stars, last push 2026-12-01. PMTiles spec repo: 3,308 stars, last push 2026-12-01. — [go-pmtiles](https://github.com/protomaps/go-pmtiles), [PMTiles](https://github.com/protomaps/PMTiles)
- Overture tiles: `overture-tiles` runs Planetiler (Java 22+) on Overture GeoParquet per theme (`base`, `transportation`, `buildings`, `addresses`, `places`, `divisions`) with an optional `BBOX` (minLon,minLat,maxLon,maxLat), on AWS Batch or in Docker. Output is one PMTiles per theme, published at `https://overturemaps-extras-us-west-2.s3.us-west-2.amazonaws.com/tiles/<RELEASE>/<THEME>.pmtiles` (release 2026-11-18.0 is shown in the docs). The tiles are meant for "X-ray" inspection, not as a polished basemap. MIT, 178 stars, last push 2026-11-20. — [overture-tiles README](https://github.com/OvertureMaps/overture-tiles), [Overture tiles docs](https://docs.overturemaps.org/examples/overture-tiles/)
- Overture "build a map" example: DuckDB filters release 2026-11-18.0 to a bbox, exports GeoJSON, then `tippecanoe` makes one PMTiles per theme; MapLibre loads them with `maplibregl.addProtocol("pmtiles", protocol.tile)` and `pmtiles://` URLs. The example extracts `height` and `level` but does not show a 3D layer. — [Overture build-a-map](https://docs.overturemaps.org/examples/build-a-map/)
- Overture buildings theme: sources are OSM (highest priority), Esri Community Maps, a few national or city datasets, and ML footprints from Microsoft and Google Open Buildings. Heights are merged between matched footprints. ODbL licence. ML footprints are lower precision, especially in the Global South. `building_part` is OSM-only and linked by `building_id`. — [Overture buildings guide](https://docs.overturemaps.org/guides/buildings/)
- tilemaker: single executable, Lua profile, JSON layer config, default OpenMapTiles schema, MBTiles or PMTiles output, all data in RAM by default (`--store` for SSD). The README does not mention Windows. Licence FTWPL, 1,923 stars, last push 2026-12-05. — [tilemaker README](https://github.com/systemed/tilemaker)
- OpenMapTiles: schema repo, 3,256 stars, last push 2026-12-07 (licence shows as NOASSERTION on GitHub). — [GitHub](https://github.com/openmaptiles/openmaptiles)
- Pipeline B example: PLATEAU GIS Converter (MIERUNE) converts PLATEAU CityGML into 3D Tiles, MVT, GeoPackage, GeoJSON, Shapefile, KML and CZML. Tool has a GUI and CLI. 108 stars, last push 2026-11-25. — [plateau-gis-converter](https://github.com/MIERUNE/plateau-gis-converter)
- PLATEAU VIEW 5.0 is made of PLATEAU CMS, Editor, Flow (data conversion and QA workflows), the VIEW app, a Rust tile server (`tile`: XYZ proxy, COG, MapLibre rendering), and Terraform. Apache-2.0, `Project-PLATEAU/PLATEAU-VIEW-5.0` 8 stars, last push 2026-03-24; the live mirror `eukarya-inc/PLATEAU-VIEW` last push 2026-12-07. — [PLATEAU-VIEW-5.0](https://github.com/Project-PLATEAU/PLATEAU-VIEW-5.0)
- Takram's PLATEAU VIEW 3.0 prototype is a Next.js front end with CesiumJS, a NestJS API, a NestJS server that renders MVT tiles, a `data-converters` Node script, and an extruded-polygon sketch library (`libs/sketch`). 94 stars, last push 2023-09-26 (inactive). Demo: https://plateau.takram.com — [takram-design-engineering/plateau-view](https://github.com/takram-design-engineering/plateau-view)
- Google Photorealistic 3D Tiles: needs an API key and billing account, a renderer that shows copyright attribution (CesiumJS 1.91+), and a new root request after at least 3 hours. The page does not state Bangkok coverage or pricing. — [Google docs](https://developers.google.com/maps/documentation/tile/3d-tiles)

### Inferences
- Windows path for pipeline A (Inference, from the documented single-file launcher): `pmtiles extract` from a Protomaps daily build using a Bangkok bbox needs no Java and no OSM processing. If you need custom building attributes (height defaults, building parts, Overture merge), run `planetiler.exe` on the Thailand Geofabrik PBF or a BBBike Bangkok PBF with a YAML or Java profile.
- Overture + `tippecanoe` is the less certain step on Windows: I found no source that states tippecanoe runs natively on Windows. Use WSL2 or skip tippecanoe by using the `overture-tiles` Planetiler profile or `pmtiles extract` on the published Overture PMTiles (buildings theme, bbox for Bangkok).
- Pipeline B is more work and has no ready converter for OSM or Overture footprints (the cited converters target CityGML).

### Gaps
- Tippecanoe native Windows support: not verified.
- Whether the Overture published `buildings.pmtiles` keeps `height`, `num_floors`, `roof_shape` at the zoom you need: the overture-tiles page was inconsistent (zoom 13 or 14) and gave no property list.
- Height coverage of Bangkok in OSM or Overture: not measured (other researchers cover data sources).
- Planetiler OpenMapTiles `building` layer `render_height` details: I could not retrieve that profile file, so it is not cited here.

---

## Q3. How do these projects keep rendering smooth?

### Takeaway
They use tiles with zoom-dependent detail, build geometry in web workers and transfer typed arrays back, draw repeated objects with instancing, and cull by frustum and screen-space error. 3DTilesRendererJS adds LRU caching and an error-target LoD.

### Cited Findings
- streets-gl: PBF vector tiles are decoded and meshed in Web Workers (`MapWorkerSystem` gives each worker a queue limit, `MaxTilesPerWorker`). Workers return `Tile3DBuffers` as transferable typed arrays. Instanced objects have LOD0 and LOD1 buffers, chosen by frustum test and distance. Building walls and roofs are extruded in `Tile3DExtrudedGeometryBuilder`, with roof builders for flat, skillion, pyramidal, onion, dome, hipped, gabled, gambrel, mansard and saltbox shapes; unknown roofs fall back to flat. Default level height is 4 m. — [DeepWiki answer](https://deepwiki.com/search/bb8af7a9-c56c-42b5-a4de-35ff67e1561a)
- streets-gl also ships separable modules: a WebGL2 renderer, a render graph that reorders and culls passes each frame, a math lib, a scene core and a bitmap-font geometry generator. — [README](https://github.com/StrandedKitty/streets-gl)
- 3DTilesRendererJS: `GoogleCloudAuthPlugin` sets the Google root URL and sets `errorTarget = 20`. Frustum culling removes off-screen tiles by default; `maxDepth` caps traversal; `UnloadTilesPlugin` frees GPU memory for non-visible tiles; `optimizedLoadStrategy` (experimental) and `loadSiblings` trade gaps for memory. `LoadRegionPlugin` (sphere, ray, OBB regions) limits which tiles load but is not a mesh-clipping tool, so it cannot cut a hole in Google's mesh to place a new building. — [DeepWiki answer](https://deepwiki.com/search/90913de1-8431-4691-9867-a30d04b5b1e4)
- 3DTilesRendererJS LRU cache limits are hard caps: when full, loading stops and coarser tiles stay. README suggests watching `lruCache.cachedBytes` and raising `maxBytesSize` or `errorTarget`. Apache-2.0, 2,553 stars, last push 2026-12-07. Demo base: https://nasa-ammos.github.io/3DTilesRendererJS/ (e.g. `three/googleMapsAerial.html`, `three/plateau.html`, `three/pmtiles.html`, `three/loadRegion.html`). — [README](https://github.com/NASA-AMMOS/3DTilesRendererJS)
- Protomaps basemaps quantizes building height by zoom in a post-process step (smaller tiles). — [Buildings.java](https://github.com/protomaps/basemaps/blob/main/tiles/src/main/java/com/protomaps/basemap/layers/Buildings.java)
- OpenFreeMap serves pre-built tiles as static files through nginx instead of a tile server. — [README](https://github.com/hyperknot/openfreemap)
- OSM2World web library (client-side OSM JSON -> meshes): the docs say it is "best used for smaller data sets due to the performance implications" and LOD runs 0-4. — [OSM2World web docs](https://osm2world.org/docs/library-web/)

### Inferences
- For one city (Bangkok), MapLibre with `fill-extrusion` on vector tiles already gets tiling, culling and zoom-dependent detail for free. The worker and instancing tricks matter only if you build your own meshes (roof shapes, many proposed buildings).
- Because Google tiles cannot be cut with `LoadRegionPlugin`, a "proposed building among real buildings" design on Google 3D Tiles needs a different trick (for example hiding Google tiles near the plot is not supported, so you would overlay the model and accept overlap). This is my reasoning from the DeepWiki answer, not a tested result.

### Gaps
- I did not find a published frame-rate benchmark for any of these on a full city.
- streets-gl "general per-building culling": the DeepWiki answer says the excerpts did not establish it.

---

## Q4 (bonus). How do massing and zoning-envelope repos compute allowed envelopes on irregular plots?

### Takeaway
I found no mature, popular open-source "zoning envelope" engine. The building blocks are polygon offset (Clipper2), straight skeleton (CGAL via WASM), and extrusion. Several small Bangkok and NYC zoning repos exist but have almost no stars.

### Cited Findings
- Clipper2 does polygon clipping and offsetting (C++/C#/Delphi), 2,525 stars, last push 2026-10-28. JS ports: `js-angusj-clipper` (177 stars, last push 2026-10-14), `Clipper2-WASM` (112, 2026-05-18), `countertype/clipper2-ts` (44, 2026-12-02), `IRobot1/clipper2-ts` (51, last push 2024-01-01). — [Clipper2](https://github.com/AngusJohnson/Clipper2), [js-angusj-clipper](https://github.com/xaviergonz/js-angusj-clipper), [Clipper2-WASM](https://github.com/ErikSom/Clipper2-WASM), [clipper2-ts](https://github.com/countertype/clipper2-ts)
- `StrandedKitty/straight-skeleton` (the streets-gl author) wraps CGAL's straight skeleton in WASM, supports polygons with holes and GeoJSON input, has a live playground; v1 is a faster but less robust pure-TypeScript version. 92 stars, last push 2026-03-24. Playground: https://strandedkitty.github.io/straight-skeleton/example/ — [README](https://github.com/StrandedKitty/straight-skeleton)
- `YusufEminoglu/planx_urban_procedural_3d` is a QGIS plugin with a Three.js cockpit for setbacks, height, FAR, BCR and GFA with live compliance. GPL-3.0-or-later, 4 stars, last push 2026-11-15. — [README](https://github.com/YusufEminoglu/planx_urban_procedural_3d)
- `charleyferrari/zoning_envelope` (NYC, last push 2015) and `charleyferrari/zoningenvelope_plotly` (2016) are old NYC notebooks. — [GitHub search results](https://github.com/charleyferrari/zoning_envelope)
- Bangkok-specific repos exist with 0-2 stars, all pushed between 2026-02 and 2026-12: `damaru/bangkok-zoning-envelope`, `pscyk/bangkok-zoning-3d`, `gillasg/sightline`, `Adityakk9031/bkk-plot-envelope`, `ishanavasthi/bangkok-envelope`, `MisterClean/building-viz`. Their descriptions match the same task you are doing, so they look like other candidates' submissions. Do not copy them. I did not read their code. — [GitHub search "zoning envelope"](https://github.com/search?q=zoning+envelope&type=repositories)

### Inferences
- A standard method (my reasoning, not from a cited repo): shrink the plot polygon by front/side/rear setbacks using a negative offset (Clipper2 or turf/jsts buffer), extrude to the height limit, and check FAR and open-space ratio on top. Different setbacks per edge need per-edge handling (straight skeleton or edge-by-edge half-plane clipping), which Clipper2's uniform offset does not do. Sloped "sky plane" limits can be done by extruding the offset polygon in stepped slices.
- Clipper2 miter/round joins are the simplest option; a straight skeleton is only needed for hip roofs or per-edge setbacks.

### Gaps
- I did not find any open-source code that does per-edge setbacks plus daylight (angle) planes at production quality.
- jsts and turf buffer were not looked up in this session.

---

## Q5. Repo inventory, teardowns, and ranked build approaches

### Takeaway
Best references to copy are Planetiler/PMTiles/MapLibre for the data path, streets-gl for roof and wall geometry, Headway for search and "own extract" packaging, 3DTilesRendererJS for Google tiles, and PLATEAU for a government-scale 3D Tiles pipeline.

### Cited Findings

#### Repo list (stars, licence, last push as of 2026-12-07)
| Repo | Stars | Licence | Last push | Notes |
|---|---|---|---|---|
| [StrandedKitty/streets-gl](https://github.com/StrandedKitty/streets-gl) | 1,132 | MIT | 2025-08-21 | 3D OSM renderer. No commits in 15 months |
| [headwaymaps/headway](https://github.com/headwaymaps/headway) | 3,021 | Apache-2.0 | 2026-12-07 | Self-hosted stack, active |
| [NASA-AMMOS/3DTilesRendererJS](https://github.com/NASA-AMMOS/3DTilesRendererJS) | 2,553 | Apache-2.0 | 2026-12-07 | 3D Tiles for three.js, Babylon, r3f |
| [onthegomap/planetiler](https://github.com/onthegomap/planetiler) | 2,276 | Apache-2.0 | 2026-12-07 | Tile builder |
| [hyperknot/openfreemap](https://github.com/hyperknot/openfreemap) | 6,581 | MIT (code, per README; GitHub shows NOASSERTION) | 2026-12-07 | Static tile hosting |
| [protomaps/basemaps](https://github.com/protomaps/basemaps) | 783 | GitHub: NOASSERTION | 2026-09-11 | Basemap PMTiles + styles |
| [protomaps/PMTiles](https://github.com/protomaps/PMTiles) | 3,308 | NOASSERTION | 2026-12-01 | Single-file tile format |
| [systemed/tilemaker](https://github.com/systemed/tilemaker) | 1,923 | FTWPL | 2026-12-05 | OSM -> MVT, no stack |
| [openmaptiles/openmaptiles](https://github.com/openmaptiles/openmaptiles) | 3,256 | NOASSERTION | 2026-12-07 | Tile schema |
| [OvertureMaps/overture-tiles](https://github.com/OvertureMaps/overture-tiles) | 178 | MIT | 2026-11-20 | Overture -> PMTiles |
| [tordanik/OSM2World](https://github.com/tordanik/OSM2World) | 901 | MIT | 2026-12-03 | OSM -> glTF/OBJ/3D Tiles, Java, desktop viewer, JS module |
| [OSMBuildings/OSMBuildings](https://github.com/OSMBuildings/OSMBuildings) | 1,013 | NOASSERTION | 2021-04-29 | Inactive |
| [UDST/vizicities](https://github.com/UDST/vizicities) | 2,705 | BSD-3-Clause | 2019-02-02 | Abandoned |
| [cartesapp/cartes](https://github.com/cartesapp/cartes) | 290 | AGPL-3.0 | 2026-09-09 | Archived, moved to Codeberg |
| [eukarya-inc/PLATEAU-VIEW](https://github.com/eukarya-inc/PLATEAU-VIEW) / [Project-PLATEAU/PLATEAU-VIEW-5.0](https://github.com/Project-PLATEAU/PLATEAU-VIEW-5.0) | 11 / 8 | Apache-2.0 | 2026-12-07 / 2026-03-24 | Government 3D city viewer system |
| [takram-design-engineering/plateau-view](https://github.com/takram-design-engineering/plateau-view) | 94 | not checked | 2023-09-26 | CesiumJS prototype, inactive |
| [MIERUNE/plateau-gis-converter](https://github.com/MIERUNE/plateau-gis-converter) | 108 | not checked | 2026-11-25 | CityGML -> 3D Tiles/MVT |
| [CesiumGS/cesium](https://github.com/CesiumGS/cesium) | 16,025 | Apache-2.0 | 2026-12-07 | 3D globe engine |
| [CesiumGS/3d-tiles-samples](https://github.com/CesiumGS/3d-tiles-samples) | 347 | not shown | 2026-10-08 | Sample tilesets |
| [giro3d-org/Giro3D](https://github.com/giro3d-org/Giro3D) | 33 | MIT | 2026-12-07 | three.js geospatial framework |
| [iTowns/itowns](https://github.com/iTowns/itowns) | 1,278 | NOASSERTION | 2026-12-04 | three.js geospatial framework |
| [3dcitydb/3dcitydb-web-map](https://github.com/3dcitydb/3dcitydb-web-map) | 429 | Apache-2.0 | 2026-05-28 | Cesium client for 3DCityDB |
| [visgl/deck.gl](https://github.com/visgl/deck.gl) | 14,872 | MIT | 2026-12-07 | GPU layers |
| [maplibre/maplibre-gl-js](https://github.com/maplibre/maplibre-gl-js) | 12,269 | NOASSERTION (BSD-3 in practice; not verified here) | 2026-12-07 | Map renderer |
| [maplibre/martin](https://github.com/maplibre/martin) | 4,121 | Apache-2.0 | 2026-12-07 | Tile server |
| [osm-americana/openstreetmap-americana](https://github.com/osm-americana/openstreetmap-americana) | 250 | CC0-1.0 | 2026-12-03 | Style only |
| [komoot/photon](https://github.com/komoot/photon) / [pelias/pelias](https://github.com/pelias/pelias) | 3,242 / 3,610 | Apache-2.0 / MIT | 2026-12-07 / 2026-07-24 | Geocoders |
| [StrandedKitty/straight-skeleton](https://github.com/StrandedKitty/straight-skeleton) | 92 | not checked | 2026-03-24 | Roof/setback geometry |

- Not found as repos with these names: `OvertureMaps/overture-maps-explorer` (explorer is a hosted site at https://explore.overturemaps.org per Overture docs), `reearth/plateauview`, `osm2cesium`. I did not search these further.

#### Teardown 1: streets-gl
- Data: OSM planet -> modified Planetiler -> PBF vector tiles at `tiles.streets.gl`; Esri terrain; Nominatim for search. Build: WebGL2, TypeScript, `npm i`, `npm run dev` (Node 14.19.1 known to work).
- 3D buildings: Simple 3D Buildings tags; 4 m per level default; many roof types; walls follow roof skirts. Workers, transferable buffers, instancing with 2 LODs.
- Licence MIT. Activity: last push 2025-08-21.
- Sources: [README](https://github.com/StrandedKitty/streets-gl), [DeepWiki](https://deepwiki.com/search/bb8af7a9-c56c-42b5-a4de-35ff67e1561a).

#### Teardown 2: Headway
- Data: BBBike or own PBF; Planetiler -> MBTiles; Valhalla; Pelias (Elasticsearch, Placeholder). Earthly + docker-compose. Apache-2.0, active.
- Search: Pelias imports OSM, Who's On First, OpenAddresses, Valhalla polylines.
- Sources: [README](https://github.com/headwaymaps/headway), [DeepWiki](https://deepwiki.com/search/1734a981-f3f9-46c6-abde-9f14cf5449b6).

#### Teardown 3: Planetiler + PMTiles + Protomaps basemaps (the reusable data path)
- Planetiler builds PMTiles (MVT) from OSM; the Protomaps `Buildings.java` profile gives `height`, `min_height`, building parts and a levels fallback. PMTiles are static files served from any HTTP range server or object store; `pmtiles extract --bbox` makes a city file.
- Sources: [Planetiler](https://github.com/onthegomap/planetiler), [Buildings.java](https://github.com/protomaps/basemaps/blob/main/tiles/src/main/java/com/protomaps/basemap/layers/Buildings.java), [PMTiles CLI](https://docs.protomaps.com/pmtiles/cli).

#### Teardown 4: Overture tiles
- Overture GeoParquet on S3 -> DuckDB bbox filter -> GeoJSON -> tippecanoe -> PMTiles; or Planetiler profiles in `overture-tiles`. Published per-theme PMTiles on S3 can be cut with `pmtiles extract`. ODbL data. Last push 2026-11-20.
- Sources: [overture-tiles](https://github.com/OvertureMaps/overture-tiles), [build-a-map](https://docs.overturemaps.org/examples/build-a-map/).

#### Teardown 5: 3DTilesRendererJS (Google Photorealistic tiles)
- `TilesRenderer` + `GoogleCloudAuthPlugin({apiToken})` + `TilesAttributionOverlay`; `errorTarget=20`; LRU cache; frustum culling. Cannot clip the Google mesh with `LoadRegionPlugin`. Apache-2.0, active. Needs a Google key (not used in this research).
- Sources: [DeepWiki](https://deepwiki.com/search/90913de1-8431-4691-9867-a30d04b5b1e4), [README](https://github.com/NASA-AMMOS/3DTilesRendererJS).

#### Teardown 6: PLATEAU (Japan) stack
- CMS + Editor + Flow (conversion/QA) + VIEW + Rust tile server on Terraform. Data pipeline: CityGML -> 3D Tiles / MVT via PLATEAU GIS Converter. The Takram prototype uses CesiumJS with a NestJS MVT tile renderer and an extruded-polygon sketch library. I could not get DeepWiki internals on styling and search for PLATEAU VIEW.
- Sources: [PLATEAU-VIEW-5.0](https://github.com/Project-PLATEAU/PLATEAU-VIEW-5.0), [takram plateau-view](https://github.com/takram-design-engineering/plateau-view), [plateau-gis-converter](https://github.com/MIERUNE/plateau-gis-converter).

#### Teardown 7: OSM2World
- Java converter from OSM to glTF/OBJ/POV-Ray and 3D Tiles; also a Java library and a browser JS module (OSM JSON in, meshes out, render with three.js or Babylon). MIT, last push 2026-12-03. Web version suits small data sets only.
- Sources: [README](https://github.com/tordanik/OSM2World), [web docs](https://osm2world.org/docs/library-web/).

### Inferences

#### Ranked build approaches for a 40-hour Bangkok build

1. **MapLibre + PMTiles + fill-extrusion (recommended)**
   - Copy from: Protomaps basemaps (`Buildings.java`), Planetiler YAML/Java profiles, PMTiles CLI, overture-tiles, MapLibre fill-extrusion.
   - Pipeline: Bangkok PBF (BBBike or Geofabrik Thailand) -> `planetiler.exe` with a buildings profile (height, min_height, levels fallback) -> `bangkok.pmtiles` -> static host -> MapLibre `fill-extrusion` and PMTiles protocol. Optional: Overture buildings bbox via DuckDB for footprints where OSM is thin, merged by hand. Search: build a small name index (POIs and roads from the tiles or OSM) with a client-side library or Photon/Pelias if time allows. Plot polygon: draw on the map, offset with Clipper2 and show the proposed block as an extra extrusion source.
   - Cost: roughly 8-12 h for data + map, 8 h for search and landmarks, 12-16 h for plot drawing and massing (my estimate). No cloud bill if hosted on static storage.
   - Main risk: Bangkok building heights are sparse, so most buildings fall back to a default height. Extrusion has no roof shapes. (Height coverage was not measured here.)

2. **Headway-style self-hosted stack with a 3D layer**
   - Copy from: Headway (Earthfile, docker-compose), Planetiler, Pelias, plus approach 1 for 3D.
   - Pipeline: BBBike Bangkok PBF -> `earthly -P +build --area="Bangkok"` -> MBTiles + Pelias + (optional) Valhalla -> Headway frontend, add `fill-extrusion`.
   - Cost: 16-20 h before 3D work (my estimate), plus 50-100 GB disk and 8 GB RAM for the build.
   - Main risk: Headway is confirmed on Linux and macOS only, and the build is heavy (Elasticsearch, Valhalla). Time goes to infrastructure, not to the plot tool. Likely overkill for a 40-hour limit.

3. **Google Photorealistic 3D Tiles with 3DTilesRendererJS (or CesiumJS) plus own building meshes**
   - Copy from: 3DTilesRendererJS Google demo (`three/googleMapsAerial.html`), `straight-skeleton`, Clipper2.
   - Pipeline: Google key -> `TilesRenderer` + `GoogleCloudAuthPlugin` -> add plot polygon and proposed building as three.js meshes on top.
   - Cost: 8-10 h to a good looking 3D city (my estimate), plus Google API billing.
   - Main risk: needs a Google key and billing; Bangkok coverage and licence terms for this use are not verified; you cannot cut Google's mesh to show the proposed building among real ones, and the tiles are not "real surrounding buildings with heights" as data. Not suitable if the assignment bans paid keys.

### Gaps
- PLATEAU VIEW internals (3D Tiles styling by attribute, search): DeepWiki had no index for the repo; only READMEs read.
- 3DCityDB web map, CesiumGS 3d-tiles-samples, iTowns, Giro3D: only GitHub metadata checked, no teardown.
- Helsinki, Rotterdam, NYC 3D city model viewers: not researched in this session.
- deck.gl and kepler.gl 3D building examples: not researched (deck.gl metadata only).
- vizicities, OSMBuildings internals: not researched (both inactive).
- Licences of PLATEAU converter, Takram prototype, `straight-skeleton`: not checked.
- I did not verify that a live demo exists for each repo.
