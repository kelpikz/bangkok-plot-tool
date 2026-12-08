import { writeFile } from 'node:fs/promises';
import { gzipSync } from 'node:zlib';
import { toLngLat } from '../src/plot/geometry.ts';
import { MIN_AREA_M2, readBuildings } from './plot-buildings.mjs';

const buildings = await readBuildings();
const sites = buildings.filter(building => building.area >= MIN_AREA_M2)
  .map(({ point }) => toLngLat(point).map(value => Number(value.toFixed(7))));
const json = JSON.stringify({ type: 'FeatureCollection', features: [
  { type: 'Feature', geometry: { type: 'MultiPoint', coordinates: sites }, properties: { minAreaM2: MIN_AREA_M2, source: 'bma.pmtiles buildings layer' } },
] });
await writeFile(new URL('../public/plot/building-sites.geojson', import.meta.url), json);
console.log(`building-sites.geojson: ${sites.length} buildings, ${json.length} bytes, ${gzipSync(json).length} gzip`);
