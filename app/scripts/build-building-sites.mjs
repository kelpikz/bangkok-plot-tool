// Writes one point per building (footprint centroid) in the Silom study area.
// The app splits large city blocks into estimated lots around these points.
import { open, writeFile } from 'node:fs/promises';
import { gzipSync } from 'node:zlib';
import { VectorTile } from '@mapbox/vector-tile';
import { PbfReader } from 'pbf';
import { PMTiles } from 'pmtiles';
import { DATA_BOUNDS, inBounds } from '../src/plot/extent.ts';
import { signedArea, toLngLat, toMetres } from '../src/plot/geometry.ts';

const root = new URL('../../', import.meta.url);
const MIN_AREA_M2 = 40; // Skip sheds, kiosks and roof parts.

function centroid(ring) {
  let a = 0, cx = 0, cy = 0;
  for (let i = 1; i < ring.length; i++) {
    const [x0, y0] = ring[i - 1];
    const [x1, y1] = ring[i];
    const f = x0 * y1 - x1 * y0;
    a += f; cx += (x0 + x1) * f; cy += (y0 + y1) * f;
  }
  return a ? [cx / (3 * a), cy / (3 * a)] : ring[0];
}

const archive = await open(new URL('pocs/data-probe/data/tiles/bma/bma.pmtiles', root));
const tiles = new PMTiles({
  getKey: () => 'local-bma',
  getBytes: async (offset, length) => {
    const bytes = new Uint8Array(length);
    const { bytesRead } = await archive.read(bytes, 0, length, offset);
    return { data: bytes.slice(0, bytesRead).buffer };
  },
});
const z = (await tiles.getHeader()).maxZoom;
const size = 2 ** z;
const tileX = x => Math.floor((x + 180) / 360 * size);
const tileY = y => Math.floor((1 - Math.asinh(Math.tan(y * Math.PI / 180)) / Math.PI) / 2 * size);
const [w, s, e, n] = DATA_BOUNDS;
const seen = new Set();
const sites = [];
for (let x = tileX(w); x <= tileX(e); x++) for (let y = tileY(n); y <= tileY(s); y++) {
  const tile = await tiles.getZxy(z, x, y);
  if (!tile) continue;
  const layer = new VectorTile(new PbfReader(tile.data)).layers.buildings;
  if (!layer) continue;
  for (let i = 0; i < layer.length; i++) {
    const geometry = layer.feature(i).toGeoJSON(x, y, z).geometry;
    const parts = geometry.type === 'Polygon' ? [geometry.coordinates] : geometry.type === 'MultiPolygon' ? geometry.coordinates : [];
    for (const [outer] of parts) {
      const ring = outer.map(toMetres);
      const area = Math.abs(signedArea(ring));
      if (area < MIN_AREA_M2) continue;
      const point = toLngLat(centroid(ring)).map(value => Number(value.toFixed(7)));
      // Buildings cut at tile edges appear twice; keep one point per ~1 m.
      const key = point.map(value => value.toFixed(5)).join();
      if (!inBounds(point, DATA_BOUNDS) || seen.has(key)) continue;
      seen.add(key);
      sites.push(point);
    }
  }
}
await archive.close();

const json = JSON.stringify({ type: 'FeatureCollection', features: [
  { type: 'Feature', geometry: { type: 'MultiPoint', coordinates: sites }, properties: { minAreaM2: MIN_AREA_M2, source: 'bma.pmtiles buildings layer' } },
] });
await writeFile(new URL('app/public/plot/building-sites.geojson', root), json);
console.log(`building-sites.geojson: ${sites.length} buildings, ${json.length} bytes, ${gzipSync(json).length} gzip, z${z}`);
