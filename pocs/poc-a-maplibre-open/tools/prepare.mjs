import fs from 'node:fs/promises';
import {gzipSync} from 'node:zlib';
import {PMTiles} from '../data/tools/node_modules/pmtiles/dist/esm/index.js';
import {VectorTile} from '../data/tools/node_modules/@mapbox/vector-tile/index.js';
import {PbfReader} from '../data/tools/node_modules/pbf/index.js';

const probe = new URL('../../data-probe/', import.meta.url);
const data = new URL('../data/', import.meta.url);
const readJson = async (name) => JSON.parse(await fs.readFile(new URL(name, probe), 'utf8'));
const write = (name, content) => fs.writeFile(new URL(name, data), content);
const archive = new URL('data/tiles/bma/bma.pmtiles', probe);
const file = await fs.open(archive);
const tiles = new PMTiles({
  getKey: () => archive.href,
  async getBytes(offset, length) {
    const buffer = Buffer.alloc(length);
    const {bytesRead} = await file.read(buffer, 0, length, offset);
    const bytes = buffer.subarray(0, bytesRead);
    return {data: bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.length)};
  }
});

const header = await tiles.getHeader();
const tileXY = (lon, lat, z) => {
  const scale = 2 ** z;
  return [Math.floor((lon + 180) / 360 * scale),
    Math.floor((1 - Math.asinh(Math.tan(lat * Math.PI / 180)) / Math.PI) / 2 * scale)];
};
const z = header.maxZoom;
const decode = bytes => new VectorTile(new PbfReader(new Uint8Array(bytes))).layers;
const [sx, sy] = tileXY(100.533, 13.723, z);
const testTile = await tiles.getZxy(z, sx, sy);
const layers = decode(testTile.data);
const tileReport = {tile: [z, sx, sy], bytes: testTile.data.byteLength,
  layers: Object.fromEntries(Object.entries(layers).map(([k, v]) => [k, v.length]))};
await write('protomaps-tile.json', JSON.stringify(tileReport, null, 2));
console.log(tileReport);

const west = header.minLon, east = header.maxLon, south = header.minLat, north = header.maxLat;
const [xmin, ymin] = tileXY(west, north, z);
const [xmax, ymax] = tileXY(east, south, z);
const streets = new Map();
for (let x = xmin; x <= xmax; x++) {
  for (let y = ymin; y <= ymax; y++) {
    const tile = await tiles.getZxy(z, x, y);
    if (!tile) continue;
    const roads = decode(tile.data).roads;
    for (let i = 0; i < (roads?.length ?? 0); i++) {
      const entry = roads.feature(i);
      const p = entry.properties;
      if (!p.name || entry.type !== 2 || ['path', 'rail', 'ferry', 'other'].includes(p.kind)) continue;
      const f = entry.toGeoJSON(x, y, z);
      const lines = f.geometry.type === 'LineString' ? [f.geometry.coordinates] : f.geometry.coordinates;
      const alias = p['name:en'] || p['name:th-Latn'] || '';
      for (const line of lines) {
        for (let j = 1; j < line.length; j++) {
          const a = line[j - 1], b = line[j];
          const lon = (a[0] + b[0]) / 2, lat = (a[1] + b[1]) / 2;
          if (lon < west || lon > east || lat < south || lat > north) continue;
          const length = Math.hypot(a[0] - b[0], a[1] - b[1]);
          const key = `${p.name}|${alias}|${Math.round(lon / 0.025)}|${Math.round(lat / 0.025)}`;
          if ((streets.get(key)?.length || 0) < length) {
            streets.set(key, {length, row: [p.name, alias, 'street', +lon.toFixed(6), +lat.toFixed(6)]});
          }
        }
      }
    }
  }
}
await file.close();

const places = await readJson('out/bma_places_sample.json');
const rows = places.slice(0, 50000).filter(p => p.primary_name && Number.isFinite(p.lon) && Number.isFinite(p.lat))
  .map(p => [p.primary_name, p.english_name || '', p.category || 'place', p.lon, p.lat]);
const placeCount = rows.length;
rows.push(...Array.from(streets.values(), street => street.row));
const js = `window.BANGKOK_SEARCH_ROWS = ${JSON.stringify(rows)};\n`;
await write('search-data.js', js);
const buildings = await readJson('out/silom_buildings.geojson');
buildings.features.forEach(f => { f.properties = {height: f.properties.height, floors: f.properties.num_floors}; });
await write('silom-buildings.js', `window.SILOM_BUILDINGS = ${JSON.stringify(buildings)};\n`);
console.log({places: placeCount, streets: streets.size, rawBytes: Buffer.byteLength(js), gzipBytes: gzipSync(js).length,
  buildings: buildings.features.length, heights: buildings.features.filter(f => f.properties.height > 0).length});
