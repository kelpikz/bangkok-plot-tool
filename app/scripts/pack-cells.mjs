// Packs the complete cells of app/build/cells/ for the browser (the app loads one cell at a time).
// Writes app/public/plot/cells/: {key}.json (core layers), {key}-lots.json and index.json (the manifest).
// A cell is complete when it has done.json and lots-done.json. Run build-cells.mjs and build-cell-lots.mjs first.
// Usage: node scripts/pack-cells.mjs [outDir]
import { existsSync } from 'node:fs';
import { mkdir, readdir, readFile, rm, writeFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import { gzipSync } from 'node:zlib';

const cellsDir = fileURLToPath(new URL('../build/cells/', import.meta.url));
const outDir = process.argv[2] ?? fileURLToPath(new URL('../public/plot/cells/', import.meta.url));
const keys = (await readdir(cellsDir, { withFileTypes: true }))
  .filter(row => row.isDirectory() && existsSync(`${cellsDir}${row.name}/done.json`) && existsSync(`${cellsDir}${row.name}/lots-done.json`))
  .map(row => row.name).sort();
const readCell = async (key, name) => JSON.parse(await readFile(`${cellsDir}${key}/${name}`, 'utf8'));

// Coordinates keep 7 decimals (about 1 cm). Repeated points that rounding leaves behind are dropped.
const round = value => Math.round(value * 1e7) / 1e7;
function roundCoordinates(coordinates) {
  if (typeof coordinates[0] === 'number') return coordinates.map(round);
  const rows = coordinates.map(roundCoordinates);
  if (typeof rows[0]?.[0] !== 'number') return rows;
  const out = rows.filter((point, i) => i === 0 || point[0] !== rows[i - 1][0] || point[1] !== rows[i - 1][1]);
  return out.length >= 2 ? out : rows;
}
const compact = ({ geometry, properties }) => ({ geometry: { type: geometry.type, coordinates: roundCoordinates(geometry.coordinates) }, properties });

const layers = {
  blocks: 'blocks.geojson', roads: 'roads.geojson', fallback: 'fallback-roads.geojson', publicWays: 'public-ways.geojson',
  zones2556: 'zones-2556.geojson', zonesDraft: 'zones-2568-draft.geojson', height: 'height-control.geojson', stations: 'stations.geojson',
};

function extent(features) {
  const box = [Infinity, Infinity, -Infinity, -Infinity];
  const walk = value => {
    if (typeof value[0] === 'number') {
      box[0] = Math.min(box[0], value[0]); box[1] = Math.min(box[1], value[1]);
      box[2] = Math.max(box[2], value[0]); box[3] = Math.max(box[3], value[1]);
    } else value.forEach(walk);
  };
  for (const feature of features) walk(feature.geometry.coordinates);
  return box;
}
// Round outwards at 5 decimals (about 1 m) so the extent always holds the blocks.
const outward = ([w, s, e, n]) => [Math.floor(w * 1e5) / 1e5, Math.floor(s * 1e5) / 1e5, Math.ceil(e * 1e5) / 1e5, Math.ceil(n * 1e5) / 1e5];

const kb = bytes => `${(bytes / 1024).toFixed(0)} KB`;
const rows = [];
const cells = {};
await rm(outDir, { recursive: true, force: true });
await mkdir(outDir, { recursive: true });
async function save(name, payload) {
  const json = JSON.stringify(payload);
  await writeFile(outDir + name, json);
  return { bytes: Buffer.byteLength(json), gzip: gzipSync(json).length };
}

for (const key of keys) {
  const core = {};
  for (const [layer, file] of Object.entries(layers)) core[layer] = (await readCell(key, file)).features.map(compact);
  core.sites = (await readCell(key, 'building-sites.geojson')).features.flatMap(feature => roundCoordinates(feature.geometry.coordinates));
  cells[key] = outward(extent(core.blocks));
  const main = await save(`${key}.json`, core);
  const lots = await save(`${key}-lots.json`, { lots: (await readCell(key, 'lots.json')).lots });
  rows.push({ key, main, lots });
}
const index = await save('index.json', { cells });
const sum = pick => rows.reduce((total, row) => total + pick(row), 0);
rows.sort((a, b) => b.main.bytes + b.lots.bytes - a.main.bytes - a.lots.bytes);
console.log('cell        core raw / gzip       lots raw / gzip');
for (const row of rows.slice(0, 5)) {
  console.log(`${row.key}  ${kb(row.main.bytes).padStart(8)} / ${kb(row.main.gzip).padStart(7)}   ${kb(row.lots.bytes).padStart(8)} / ${kb(row.lots.gzip).padStart(7)}`);
}
const raw = sum(row => row.main.bytes + row.lots.bytes) + index.bytes;
const gzip = sum(row => row.main.gzip + row.lots.gzip) + index.gzip;
console.log(`cells: ${rows.length}; index ${kb(index.bytes)} raw, ${kb(index.gzip)} gzip`);
console.log(`total: ${(raw / 1e6).toFixed(2)} MB raw, ${(gzip / 1e6).toFixed(2)} MB gzip; mean per cell ${kb(raw / rows.length)} raw, ${kb(gzip / rows.length)} gzip`);
