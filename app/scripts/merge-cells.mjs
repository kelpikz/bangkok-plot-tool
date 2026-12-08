// Joins the cell outputs of build-cells.mjs into one set of plot files in app/build/merged/.
// Usage: node scripts/merge-cells.mjs
import { existsSync } from 'node:fs';
import { mkdir, readdir, readFile, writeFile } from 'node:fs/promises';
import { gzipSync } from 'node:zlib';
import { fileURLToPath } from 'node:url';

const cellsDir = fileURLToPath(new URL('../build/cells/', import.meta.url));
const outDir = fileURLToPath(new URL('../build/merged/', import.meta.url));
const keys = (await readdir(cellsDir, { withFileTypes: true }))
  .filter(row => row.isDirectory() && existsSync(`${cellsDir}${row.name}/done.json`)).map(row => row.name).sort();
const readCell = async (key, name) => JSON.parse(await readFile(`${cellsDir}${key}/${name}`, 'utf8'));
const collection = features => ({ type: 'FeatureCollection', features });

// Cell files are cut at the cell edge. Pieces with the same key join into one feature; the first properties win.
function join(features, keyOf) {
  const byKey = new Map();
  for (const feature of features) {
    const key = keyOf(feature);
    const old = byKey.get(key);
    if (!old) { byKey.set(key, structuredClone(feature)); continue; }
    const more = feature.geometry.type.startsWith('Multi') ? feature.geometry.coordinates : [feature.geometry.coordinates];
    old.geometry.coordinates.push(...more);
  }
  return [...byKey.values()];
}
const multi = type => feature => {
  if (feature.geometry.type === type) return feature;
  return { ...feature, geometry: { type, coordinates: [feature.geometry.coordinates] } };
};

async function save(name, payload) {
  const json = JSON.stringify(payload);
  await writeFile(outDir + name, json);
  const sizes = { name, bytes: Buffer.byteLength(json), gzip: gzipSync(json).length };
  console.log(name, sizes.bytes, 'bytes;', sizes.gzip, 'gzip');
  return sizes;
}

const all = async name => (await Promise.all(keys.map(key => readCell(key, name)))).map(file => file.features);
await mkdir(outDir, { recursive: true });
const sizes = [];

const blocks = new Map((await all('blocks.geojson')).flat().map(feature => [feature.properties.id, feature]));
sizes.push(await save('blocks.geojson', collection([...blocks.values()])));

const joined = async (name, type, keyOf) => sizes.push(await save(name,
  collection(join((await all(name)).flat().map(multi(type)), keyOf))));
await joined('public-ways.geojson', 'MultiPolygon', feature => feature.properties.id);
// OSM ids are not unique across cells (one id can be two different roads), so the name is part of the key.
const roadKey = feature => `${feature.properties.id}|${feature.properties.name}`;
await joined('roads.geojson', 'MultiLineString', roadKey);
await joined('fallback-roads.geojson', 'MultiLineString', roadKey);
await joined('height-control.geojson', 'MultiPolygon', feature => JSON.stringify(feature.properties));
// Zones have no id. Cell pieces do not overlap, so they stay as they are.
for (const name of ['zones-2556.geojson', 'zones-2568-draft.geojson']) {
  sizes.push(await save(name, collection((await all(name)).flat())));
}
// Stations are the same in every cell that sees them.
sizes.push(await save('stations.geojson',
  collection([...new Map((await all('stations.geojson')).flat().map(feature => [JSON.stringify(feature), feature])).values()])));
// Lots: each cell holds the lots of its own blocks (run build-cell-lots.mjs first). Joined by block id.
const lotKeys = keys.filter(key => existsSync(`${cellsDir}${key}/lots-done.json`));
if (lotKeys.length) {
  const lots = new Map();
  for (const key of lotKeys) for (const row of (await readCell(key, 'lots.json')).lots) {
    if (!lots.has(row[0])) lots.set(row[0], []);
    lots.get(row[0]).push(row);
  }
  const format = (await readCell(lotKeys[0], 'lots.json')).format;
  sizes.push(await save('lots.json', { format, lots: [...lots.keys()].sort((x, y) => x - y).flatMap(id => lots.get(id)) }));
  if (lotKeys.length < keys.length) console.log(`WARNING: lots for ${lotKeys.length} of ${keys.length} cells only`);
}
// Building sites: one MultiPoint. A cell holds only its own points.
const sites = await Promise.all(keys.map(key => readCell(key, 'building-sites.geojson')));
const siteFeature = structuredClone(sites[0].features[0]);
siteFeature.geometry.coordinates = sites.flatMap(file => file.features[0].geometry.coordinates);
sizes.push(await save('building-sites.geojson', collection([siteFeature])));
// Rules stub: all zone codes from every cell.
const stubs = await Promise.all(keys.map(key => readCell(key, 'rules-silom.stub.json')));
const stub = structuredClone(stubs[0]);
stub.zones = Object.assign({}, ...stubs.map(row => row.zones));
const cx = keys.map(key => Number(key.split('_')[0]));
const cy = keys.map(key => Number(key.split('_')[1]));
const bbox = [Math.min(...cx) / 100, Math.min(...cy) / 100, (Math.max(...cx) + 1) / 100, (Math.max(...cy) + 1) / 100];
sizes.push(await save('rules-silom.stub.json', { ...stub, meta: { ...stub.meta, area: 'Inner Bangkok', bbox } }));

const total = key => sizes.reduce((sum, row) => sum + row[key], 0);
console.log(`cells merged: ${keys.length}; blocks: ${blocks.size}; total ${total('bytes')} bytes, ${total('gzip')} gzip`);
