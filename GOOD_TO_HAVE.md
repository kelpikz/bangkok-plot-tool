# Good to have

Work that is not necessary now, but makes the app better.

---

## GTH-1: Local copy of the OpenFreeMap map for Bangkok

**Problem**
The app gets the OpenFreeMap map from the internet. The OpenFreeMap server is free, and its speed changes a lot. One test tile took 13 s, and the same tile took 0.1 s a short time later. When the server is slow, the map stays blank and the 3D view shows no buildings.
At the moment, the app uses the local Protomaps tiles (`app/public/tiles/bma.pmtiles`) by default. OpenFreeMap is available only with `?basemap=openfreemap`.

**Goal**
The map looks the same as OpenFreeMap (Liberty style), and all map files come from the project. No map request goes to the OpenFreeMap server.

**Steps**
1. Make the Bangkok tiles with Planetiler in Docker. Docker supplies Java, so you do not install Java on the computer.
   ```sh
   docker run --rm -e JAVA_TOOL_OPTIONS="-Xmx4g" -v "$(pwd)/data":/data \
     ghcr.io/onthegomap/planetiler:latest \
     --download --area=thailand \
     --bounds=99.85,13.40,101.00,14.35 \
     --maxzoom=14 \
     --output=/data/bangkok-omt.pmtiles
   ```
   - `--area=thailand` downloads the OpenStreetMap data for Thailand from Geofabrik (about 300 MB).
   - `--download` also downloads the water and land data (about 1 GB, one time only).
   - `--bounds` uses the same limits as `maxBounds` in `app/src/map/MapController.ts`.
   - `--maxzoom=14` is the same as OpenFreeMap. The map shows more detail at higher zoom from the zoom 14 tiles.
2. Copy `bangkok-omt.pmtiles` to `app/public/tiles/`. Do not keep the downloaded source data in the project.
3. Copy the Liberty style from `https://tiles.openfreemap.org/styles/liberty` to `app/public/styles/liberty.json`. Change the `openmaptiles` source URL to `pmtiles://` with the local file.
4. Download the icons (`sprite`) and the fonts (`glyphs`) that the style uses. Put them in `app/public/`, and change the URLs in the style.
5. In `app/src/map/basemaps.ts`, load the local Liberty style as the default. Keep the Protomaps tiles as the fallback.
6. Make sure that the attribution shows OpenMapTiles and OpenStreetMap.

**Acceptance checks**
- The map loads with no requests to `tiles.openfreemap.org` (look at the browser Network tab).
- In 3D, the buildings show with their correct heights (the `render_height` field).
- The Thai and English labels work.
- `npm run build` passes, and `node scripts/plot-e2e.mjs` passes.
- The new tile file is less than 100 MB.

**Estimate**
About 1 hour. Most of the time is the downloads and the check of the style.

**Licences**
- OpenStreetMap data: ODbL. Show "© OpenStreetMap contributors".
- OpenMapTiles format: show "© OpenMapTiles".
- Liberty style: BSD licence.
