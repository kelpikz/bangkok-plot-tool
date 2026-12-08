# Chennai Central 3D proof of concept

Open `index.html` in a current WebGL 2 browser. The viewer embeds the model and all three exports for offline use. It has 3D and plan views, layer controls, and building selection.

## How I built the model

I started with Urban Export's published method. It extrudes OpenStreetMap building outlines, fills gaps with Overture Maps footprints, and places the result on an elevation model. It also uses mapped roof shapes and building parts where available. For the POC I chose a 2.82 km² area around Chennai Central, southern George Town, and the Cooum. That gave me buildings, rail, roads, and water to test together. [Urban Export FAQ](https://urban-export.ildar.space/)

### 1. Download the source data

I requested an OpenStreetMap XML extract for the bounding box `80.2702,13.0762,80.2862,13.0910` in west, south, east, north order. The XML includes the coordinates, way references, multipolygon relations, and tags used to reconstruct the map features. The saved response is `data/osm.xml`. [OpenStreetMap extract](https://api.openstreetmap.org/api/0.6/map?bbox=80.2702,13.0762,80.2862,13.0910)

[`fetch_overture.py`](fetch_overture.py) used Overture's catalog to find the GeoParquet shard that intersects the same box. DuckDB selected 4,014 candidate buildings using their bounding boxes and saved the geometries and attributes to `data/overture.geojson`. The later geometry checks reduced that set to 1,554 added features. [Overture building theme](https://docs.overturemaps.org/guides/buildings/)

I tested Mapterhorn's terrain endpoint. The global zoom-12 tile was available, and the two zoom-14 requests returned HTTP 404. I downloaded the public Copernicus GLO-30 GeoTIFF for this area and saved it as `data/copernicus-N13-E080.tif`. [Mapterhorn tile access](https://mapterhorn.com/data-access/) · [Copernicus DEM](https://registry.opendata.aws/copernicus-dem/)

### 2. Prepare the footprints and terrain

[`build.py`](build.py) converts longitude and latitude into UTM zone 44N coordinates with pyproj. It centers the coordinates on the model rectangle so the exports use local metres. Shapely assembles available OpenStreetMap multipolygons with their courtyard holes, clips features to the rectangle, and subtracts mapped building parts from parent footprints where they overlap. Each building part gets its own volume.

To fill gaps, the script uses a Shapely spatial index to find OpenStreetMap outlines near each Overture candidate. It drops a candidate when OpenStreetMap covers at least 35% of the candidate's clipped area. The threshold is a POC choice, so close matches can still need manual review.

The terrain builder reads elevation pixels from the Copernicus tile and samples them on a 59 × 56 grid. It splits each grid cell into two triangles and sets model zero to the lowest sampled value. Roads and rail become buffered surfaces. Green areas and water come from mapped polygons. The script drapes each layer over the mesh with a small offset and places the bridge layer 5.8 m above the sampled surface.

### 3. Turn each footprint into a 3D building

The script uses an explicit height when the source provides one. Otherwise it multiplies the published floor count by 3.2 m. When both inputs are missing, it assigns a typical height by building class or footprint area. The `height_method` field records which rule produced each feature's height.

To make a building mesh, the script samples ground elevation at an interior point, triangulates the footprint, and places those triangles at the roof and base elevations. It joins the rings with wall triangles, including the walls around courtyards. The POC uses flat roofs. Grounded walls extend down to the lower edge of the sampled footprint so they meet the terrain.

Ripon Building is a traceable example. Its OpenStreetMap multipolygon lists three floors, so the model uses `3 × 3.2 m = 9.6 m` for the height attribute. The viewer and GeoJSON both record the floor count as the basis of the estimate. [Ripon Building in OpenStreetMap](https://www.openstreetmap.org/relation/60184)

### 4. Export the geometry and build the viewer

[`export.py`](export.py) writes the same mesh layers to GLB and DXF. It also writes the building footprints in WGS 84 GeoJSON with properties such as `height_m`, `height_method`, and `source`. The GLB groups building triangles by height method. A separate index maps each triangle range back to its building record, so the viewer can identify the building you click.

[`viewer.js`](viewer.js) loads the GLB with Three.js and uses a raycast to select a building. esbuild bundles the viewer code. [`pack_viewer.py`](pack_viewer.py) embeds the bundle, building index, and three export files into `index.html`. The browser recreates the download files from the embedded bytes, so the viewer works offline without a local server.

## Sample coverage

| Measure | Building features |
| --- | ---: |
| OpenStreetMap outlines and parts | 2,435 |
| Overture gap fill | 1,554 |
| Total | 3,989 |
| Published height | 0 (0%) |
| Height from published floor count | 831 (20.8%) |
| Height estimated from type or size | 3,158 (79.2%) |

The count includes 10 building parts. The Copernicus raster describes the surface and can include buildings and vegetation. The model supports neighborhood massing and site context. Individual heights, roof shapes, road widths, bridge clearance, and ground elevations need independent data for detailed design.

## How I checked the result

I opened `index.html` in Chromium with the network disabled and checked both desktop and mobile layouts. I switched to plan view, selected Ripon Building, and confirmed that the viewer showed 9.6 m from an OpenStreetMap floor count. I also exercised the layer toggles and checked that each downloaded file matched its standalone export byte for byte.

I checked every GeoJSON footprint for geometry validity, audited the DXF with ezdxf, and verified that the GLB and DXF contained the same nine layers.

## Export coordinates

| File | Contents |
| --- | --- |
| `chennai-central.glb` | Layered meshes in metres. X is east, Y is up, and −Z is north. |
| `chennai-central.dxf` | Layered CAD meshes in metres. X is east, Y is north, and Z is up. |
| `chennai-buildings.geojson` | WGS 84 footprints and per-feature height attributes, including source and height method. |

The meshes use the same local origin at Easting 421751.463 m and Northing 1446492.352 m in EPSG:32644. Model zero elevation is the lowest sampled terrain value, −1.744 m in the source raster. The GLB scene, DXF metadata, and GeoJSON collection carry the coordinate reference and origin.

## Rebuild the sample

Run these commands from `pocs/chennai-3d` with Python 3.12 and Node.js. The saved OpenStreetMap XML, Overture extract, and Copernicus GeoTIFF in `data` keep the model build independent of live data APIs.

```powershell
python -m pip install -r requirements.txt
npm install
python build.py
npm run bundle
python pack_viewer.py
```

`fetch_overture.py` refreshes the Overture extract for the pinned `2026-11-18.0` release. It requires network access and DuckDB's `httpfs` and `spatial` extensions. The OpenStreetMap extract and the terrain raster can be refreshed from the source links. A rebuild from refreshed inputs can change coverage counts.

[OpenStreetMap and ODbL](https://www.openstreetmap.org/copyright) · [Overture attribution and licensing](https://docs.overturemaps.org/attribution/) · [Chennai Copernicus raster](https://copernicus-dem-30m.s3.eu-central-1.amazonaws.com/Copernicus_DSM_COG_10_N13_00_E080_00_DEM/Copernicus_DSM_COG_10_N13_00_E080_00_DEM.tif) · [Copernicus terms](https://dataspace.copernicus.eu/explore-data/data-collections/copernicus-contributing-missions/collections-description/COP-DEM)

Produced using Copernicus WorldDEM-30 © DLR e.V. 2010-2014 and © Airbus Defence and Space GmbH 2014-2018 provided under COPERNICUS by the European Union and ESA; all rights reserved. The organisations in charge of the Copernicus programme by law or by delegation do not incur any liability for any use of the Copernicus WorldDEM-30.
