import { mkdir, writeFile } from 'node:fs/promises';
import { gzipSync } from 'node:zlib';
import { toLngLat } from '../src/plot/geometry.ts';
import { OUT, inKeep } from './plot-env.mjs';
import { MIN_AREA_M2, readBuildings } from './plot-buildings.mjs';

const buildings = await readBuildings();
const sites = buildings.filter(building => building.area >= MIN_AREA_M2)
  .map(({ point }) => toLngLat(point).map(value => Number(value.toFixed(7)))).filter(inKeep);
const json = JSON.stringify({ type: 'FeatureCollection', features: [
  { type: 'Feature', geometry: { type: 'MultiPoint', coordinates: sites }, properties: { minAreaM2: MIN_AREA_M2, source: 'bma.pmtiles buildings layer' } },
] });
await mkdir(OUT, { recursive: true });
await writeFile(new URL('building-sites.geojson', OUT), json);
console.log(`building-sites.geojson: ${sites.length} buildings, ${json.length} bytes, ${gzipSync(json).length} gzip`);
