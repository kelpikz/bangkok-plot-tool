// Packs the complete cells of app/build/cells/ for the browser (the app loads one cell at a time).
// Writes app/public/plot/cells/: {key}.bin (core layers, lots and parcels) and index.json (the manifest).
// A cell needs done.json and either lots-done.json or a parcel file.
// Usage: node scripts/pack-cells.mjs [outDir] [--merge]
// --merge updates these cells without removing other already packed cells.
//
// File format (read by decodeCell in src/plot/data.ts). All numbers are LEB128 varints. A signed number is zigzag coded.
//   strings: the count, then for each string its byte length and its UTF-8 bytes. Properties point into this table.
//   layers, in this order: blocks, roads, fallback, publicWays, zones2556, zonesDraft, height, stations, sites, lots, parcels.
//   Geographic layers: a grid (0 or 1, see GRIDS), the feature count, then the features.
// Coordinates are whole steps on a fixed grid of longitude and latitude, counted from the SW corner of the cell.
// Grid 0 has GRID_X steps in 0.01° of longitude and GRID_Y steps in 0.01° of latitude (about 10 cm each).
// Grid 1 has 100000 steps in 0.01° (1e-7°, about 1 cm): the same rounding as the first cell files.
// Cell edges lie exactly on both grids, so data cut at a cell edge stays on that edge.
// A ring is: the point count, then the step from each point to the next. The first step is from the first point
// of the last ring written in the layer (from the cell corner for the first ring).
// A closed ring leaves out its last point. Lots and parcels are rings in decimetres of the metre plane.
// The parcel layer is optional so files written before parcels were added remain readable.
import { existsSync } from 'node:fs';
import { mkdir, readdir, readFile, rm, writeFile } from 'node:fs/promises';
import { join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { gzipSync } from 'node:zlib';
import { GRID_X, GRID_Y } from '../src/plot/data.ts';
import { toMetres } from '../src/plot/geometry.ts';

// PACK_CELLS_DIR=<dir> reads the cells from another folder (default: app/build/cells).
const cellsDir = process.env.PACK_CELLS_DIR ? `${resolve(process.env.PACK_CELLS_DIR)}/` : fileURLToPath(new URL('../build/cells/', import.meta.url));
const parcelsDir = fileURLToPath(new URL('../build/parcels/', import.meta.url));
const outDir = process.argv.slice(2).find(arg => arg !== '--merge') ?? fileURLToPath(new URL('../public/plot/cells/', import.meta.url));
const merge = process.argv.includes('--merge');
const keys = (await readdir(cellsDir, { withFileTypes: true }))
  .filter(row => row.isDirectory() && existsSync(`${cellsDir}${row.name}/done.json`)
    && (existsSync(`${cellsDir}${row.name}/lots-done.json`) || existsSync(join(parcelsDir, `${row.name}.json`))))
  .map(row => row.name).sort();
const readCell = async (key, name) => JSON.parse(await readFile(`${cellsDir}${key}/${name}`, 'utf8'));

// One grid step is one decimetre of the app's metre plane (see toMetres).
const dm = ([lng, lat], [lng2, lat2]) => [(toMetres([lng2, lat])[0] - toMetres([lng, lat])[0]) * 10, (toMetres([lng, lat2])[1] - toMetres([lng, lat])[1]) * 10];
const [stepsX, stepsY] = dm([100.5, 13.7], [100.51, 13.71]);
if (Math.round(stepsX) !== GRID_X || Math.round(stepsY) !== GRID_Y) throw new Error('GRID_X and GRID_Y in src/plot/data.ts do not match toMetres');

// The grid of each layer: 0 is about 10 cm, 1 is about 1 cm. PACK_GRID='{"roads":0}' changes it.
const GRIDS = [[GRID_X, GRID_Y], [100000, 100000]];
// Zones, roads, blocks, public ways and sites need the fine grid: with the coarse grid, zone shares, road widths and plot areas changed.
// Height control (shown as text only) does not.
const GRID = { blocks: 1, roads: 1, fallback: 1, publicWays: 1, zones2556: 1, zonesDraft: 1, height: 0, stations: 1, sites: 1 };
if (process.env.PACK_GRID) Object.assign(GRID, JSON.parse(process.env.PACK_GRID));

class Bytes {
  data = [];
  uint(value) {
    if (!Number.isInteger(value) || value < 0) throw new Error(`not an unsigned integer: ${value}`);
    while (value >= 128) { this.data.push(value % 128 + 128); value = Math.floor(value / 128); }
    this.data.push(value);
  }
  int(value) { this.uint(value < 0 ? -2 * value - 1 : 2 * value); }
  append(other) { for (const byte of other.data) this.data.push(byte); }
}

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

// Whole steps from the cell corner to a longitude or latitude. `cell` is the cell index in 0.01°.
// Grid 1 rounds as the first cell files did (at 7 decimals), so ties round the same way.
const snap = (value, cell, steps) => steps === 100000 ? Math.round(value * 1e7) - cell * 100000 : Math.round((value * 100 - cell) * steps);

// Quantised points of one ring or line, without repeats. A closed ring leaves out its closing point.
// Returns undefined when too few points are left.
function quantise(coordinates, closed, cx, cy, grid) {
  const out = [];
  const [stepsX, stepsY] = GRIDS[grid];
  for (const [lng, lat] of coordinates) {
    const x = snap(lng, cx, stepsX);
    const y = snap(lat, cy, stepsY);
    const last = out[out.length - 1];
    if (!last || last[0] !== x || last[1] !== y) out.push([x, y]);
  }
  if (closed) while (out.length > 1 && out[0][0] === out[out.length - 1][0] && out[0][1] === out[out.length - 1][1]) out.pop();
  return out.length >= (closed ? 3 : 2) ? out : undefined;
}

// Parcel rings use the same decimetre steps as prebuilt lots.
function parcelRing(coordinates) {
  const points = [];
  for (const point of coordinates) {
    const xy = toMetres(point).map(value => Math.round(value * 10));
    const last = points.at(-1);
    if (!last || last[0] !== xy[0] || last[1] !== xy[1]) points.push(xy);
  }
  while (points.length > 1 && points[0][0] === points.at(-1)[0] && points[0][1] === points.at(-1)[1]) points.pop();
  if (points.length < 3) return undefined;
  let x = 0, y = 0;
  return points.flatMap(point => { const step = [point[0] - x, point[1] - y]; [x, y] = point; return step; });
}

function writePieces(bytes, pieces, cursor) {
  for (const piece of pieces) {
    bytes.uint(piece.length);
    for (const flat of piece) {
      bytes.uint(flat.length / 2);
      let [x, y] = [0, 0];
      for (let i = 0; i < flat.length; i += 2) {
        x += flat[i]; y += flat[i + 1];
        if (i === 0) { bytes.int(x - cursor[0]); bytes.int(y - cursor[1]); cursor = [x, y]; }
        else { bytes.int(flat[i]); bytes.int(flat[i + 1]); }
      }
    }
  }
  return cursor;
}

const dropped = {};
const drop = what => { dropped[what] = (dropped[what] ?? 0) + 1; };

// One cell to bytes.
function encodeCell(key, source) {
  const [cx, cy] = key.split('_').map(Number);
  const table = [];
  const index = new Map();
  const string = text => {
    let at = index.get(text);
    if (at === undefined) { at = table.length; table.push(text); index.set(text, at); }
    return at;
  };
  const optionalString = text => text === null || text === undefined ? 0 : string(text) + 1;
  const sizes = {};
  const out = new Bytes();
  const layers = new Bytes();

  // One layer: `convert` turns a feature into { geometry, write(bytes) } or nothing. Feature bytes follow the count.
  function layer(name, features, convert) {
    const grid = GRID[name];
    const bytes = new Bytes();
    let cursor = [0, 0];
    const ring = list => {
      bytes.uint(list.length);
      let [x, y] = cursor;
      for (const point of list) { bytes.int(point[0] - x); bytes.int(point[1] - y); [x, y] = point; }
      cursor = list[0];
    };
    const q = (coordinates, closed) => quantise(coordinates, closed, cx, cy, grid);
    const tools = {
      ring, bytes, q,
      number: value => {
        if (value === null || value === undefined) return bytes.uint(0);
        const hundredths = Math.round(value * 100);
        if (Math.abs(hundredths / 100 - value) > 1e-6 || hundredths < 0) throw new Error(`cannot store ${value}`);
        bytes.uint(hundredths + 1);
      },
      rings: list => { bytes.uint(list.length); list.forEach(ring); },
      polygons: list => { bytes.uint(list.length); for (const polygon of list) { bytes.uint(polygon.length); polygon.forEach(ring); } },
      lines: list => { bytes.uint(list.length); list.forEach(ring); },
      // GeoJSON geometry to quantised parts. Parts that collapse are dropped.
      polygonsOf: geometry => (geometry.type === 'Polygon' ? [geometry.coordinates] : geometry.coordinates)
        .map(polygon => { const rings = polygon.map(line => q(line, true)); return rings[0] ? rings.filter(Boolean) : undefined; }).filter(Boolean),
      linesOf: geometry => (geometry.type === 'LineString' ? [geometry.coordinates] : geometry.coordinates).map(line => q(line, false)).filter(Boolean),
    };
    let count = 0;
    for (const feature of features) {
      const written = convert(feature, tools);
      if (written === false) drop(name); else count++;
    }
    layers.uint(grid);
    layers.uint(count);
    layers.append(bytes);
    sizes[name] = bytes.data.length;
  }

  const read = async name => (await source(name)).features;
  return (async () => {
    // Blocks: the id is a step from the last id.
    let lastId = 0;
    layer('blocks', await read('blocks.geojson'), ({ geometry, properties }, t) => {
      const polygon = t.polygonsOf(geometry)[0];
      if (!polygon) return false;
      t.bytes.int(properties.id - lastId);
      lastId = properties.id;
      t.rings(polygon);
    });

    // A fallback road that is the same as a road is stored as a pointer to it.
    const roadAt = new Map();
    const roadFile = async (name, canRefer) => {
      let written = 0;
      return layer(name, await read(name === 'roads' ? 'roads.geojson' : 'fallback-roads.geojson'), ({ geometry, properties: p }, t) => {
        const lines = t.linesOf(geometry);
        if (!lines.length) return false;
        const text = JSON.stringify([p.id, p.name, p.layer, p.en, p.width, lines]);
        if (canRefer) {
          const same = roadAt.get(text);
          if (same !== undefined) { t.bytes.uint(same + 1); return; }
          t.bytes.uint(0);
        } else roadAt.set(text, written);
        written++;
        t.bytes.uint(string(p.id));
        t.number(p.layer);
        t.bytes.uint(string(p.name));
        t.bytes.uint(string(p.en));
        t.number(p.width);
        t.lines(lines);
      });
    };
    await roadFile('roads', false);
    await roadFile('fallback', true);

    layer('publicWays', await read('public-ways.geojson'), ({ geometry, properties: p }, t) => {
      // The app uses only kind 1 (makePlotData).
      if (p.kind !== 1) return false;
      const polygons = t.polygonsOf(geometry);
      if (!polygons.length) return false;
      t.bytes.uint(p.id);
      t.bytes.uint(string(p.name));
      t.polygons(polygons);
    });

    for (const [name, file] of [['zones2556', 'zones-2556.geojson'], ['zonesDraft', 'zones-2568-draft.geojson']]) {
      layer(name, await read(file), ({ geometry, properties: p }, t) => {
        const polygons = t.polygonsOf(geometry);
        if (!polygons.length) return false;
        t.bytes.uint(string(p.code));
        t.bytes.uint(optionalString(p.subzone));
        t.number(p.layerFar);
        t.number(p.layerOsr);
        t.polygons(polygons);
      });
    }

    layer('height', await read('height-control.geojson'), ({ geometry, properties: p }, t) => {
      const polygons = t.polygonsOf(geometry);
      if (!polygons.length) return false;
      t.bytes.uint(string(p.code));
      t.bytes.uint(p.type);
      t.bytes.uint(string(p.name));
      t.bytes.uint(string(p.site));
      t.bytes.uint(p.urls.length);
      p.urls.forEach(url => t.bytes.uint(string(url)));
      t.polygons(polygons);
    });

    layer('stations', await read('stations.geojson'), ({ geometry, properties: p }, t) => {
      let kind;
      let write;
      if (geometry.type === 'Point') {
        const [stepsX, stepsY] = GRIDS[GRID.stations];
        const [x, y] = [snap(geometry.coordinates[0], cx, stepsX), snap(geometry.coordinates[1], cy, stepsY)];
        kind = 0;
        write = () => t.ring([[x, y]]);
      } else if (geometry.type === 'Polygon' || geometry.type === 'MultiPolygon') {
        const polygons = t.polygonsOf(geometry);
        if (!polygons.length) return false;
        kind = geometry.type === 'Polygon' ? 1 : 2;
        write = kind === 1 ? () => t.rings(polygons[0]) : () => t.polygons(polygons);
      } else throw new Error(`station geometry ${geometry.type}`);
      t.bytes.uint(string(p.name));
      t.bytes.uint(p.kind === 'platform' ? 0 : 1);
      t.bytes.uint(kind);
      write();
    });

    // Building sites: one list of points.
    {
      const points = (await read('building-sites.geojson')).flatMap(feature => feature.geometry.coordinates);
      const grid = GRID.sites;
      const [stepsX, stepsY] = GRIDS[grid];
      const list = [];
      for (const [lng, lat] of points) {
        const point = [snap(lng, cx, stepsX), snap(lat, cy, stepsY)];
        const last = list[list.length - 1];
        if (!last || last[0] !== point[0] || last[1] !== point[1]) list.push(point);
      }
      const bytes = new Bytes();
      bytes.uint(list.length);
      let [x, y] = [0, 0];
      for (const point of list) { bytes.int(point[0] - x); bytes.int(point[1] - y); [x, y] = point; }
      layers.uint(grid);
      layers.append(bytes);
      sizes.sites = bytes.data.length;
    }

    // Lots: [block id, pieces, 1 for a parcel]. A piece is a list of rings, a ring is a flat list of steps in decimetres.
    {
      const { lots } = await source('lots.json');
      const bytes = new Bytes();
      let lastId = 0;
      let cursor = [0, 0];
      bytes.uint(lots.length);
      for (const [block, pieces, parcel] of lots) {
        bytes.int(block - lastId);
        lastId = block;
        bytes.uint(pieces.length * 2 + (parcel === 1 ? 1 : 0));
        cursor = writePieces(bytes, pieces, cursor);
      }
      layers.append(bytes);
      sizes.lots = bytes.data.length;
    }

    // Parcels: id and complete polygon pieces, with the same ring encoding as lots.
    {
      const { parcels } = await source('parcels.json');
      const encoded = parcels.map(([id, polygons]) => [id, polygons.map(polygon => {
        const rings = polygon.map(parcelRing);
        return rings[0] ? rings.filter(Boolean) : undefined;
      }).filter(Boolean)]).filter(([, pieces]) => pieces.length);
      if (encoded.length) {
        const bytes = new Bytes();
        let lastId = 0;
        let cursor = [0, 0];
        bytes.uint(encoded.length);
        for (const [id, pieces] of encoded) {
          bytes.int(id - lastId);
          lastId = id;
          bytes.uint(pieces.length);
          cursor = writePieces(bytes, pieces, cursor);
        }
        layers.append(bytes);
        sizes.parcels = bytes.data.length;
      }
      if (encoded.length !== parcels.length) dropped.parcels = (dropped.parcels ?? 0) + parcels.length - encoded.length;
    }

    out.uint(table.length);
    for (const text of table) { const utf8 = Buffer.from(text, 'utf8'); out.uint(utf8.length); for (const byte of utf8) out.data.push(byte); }
    sizes.strings = out.data.length;
    out.append(layers);
    return { bytes: Buffer.from(out.data), sizes };
  })();
}

const kb = bytes => `${(bytes / 1024).toFixed(0)} KB`;
const rows = [];
const indexFile = join(outDir, 'index.json');
const cells = merge && existsSync(indexFile) ? JSON.parse(await readFile(indexFile, 'utf8')).cells : {};
const layerTotals = {};
if (!merge) await rm(outDir, { recursive: true, force: true });
await mkdir(outDir, { recursive: true });

for (const key of keys) {
  const source = async name => {
    if (name === 'parcels.json') {
      const file = join(parcelsDir, `${key}.json`);
      return existsSync(file) ? JSON.parse(await readFile(file, 'utf8')) : { parcels: [] };
    }
    if (name === 'lots.json' && !existsSync(`${cellsDir}${key}/lots-done.json`)) return { lots: [] };
    return readCell(key, name);
  };
  const { bytes, sizes } = await encodeCell(key, source);
  const blocks = (await readCell(key, 'blocks.geojson')).features;
  const [x, y] = key.split('_').map(Number);
  cells[key] = blocks.length ? outward(extent(blocks)) : [x / 100, y / 100, (x + 1) / 100, (y + 1) / 100];
  await writeFile(join(outDir, `${key}.bin`), bytes);
  rows.push({ key, bytes: bytes.length, gzip: gzipSync(bytes).length, parcels: sizes.parcels ?? 0 });
  for (const [name, size] of Object.entries(sizes)) layerTotals[name] = (layerTotals[name] ?? 0) + size;
}
const index = JSON.stringify({ cells });
await writeFile(indexFile, index);
const sum = pick => rows.reduce((total, row) => total + pick(row), 0);
rows.sort((a, b) => b.bytes - a.bytes);
console.log('largest cells:');
for (const row of rows.slice(0, 5)) console.log(`${row.key}  ${kb(row.bytes).padStart(8)} raw / ${kb(row.gzip).padStart(7)} gzip`);
for (const row of rows.filter(row => row.parcels)) console.log(`${row.key}  parcel layer ${row.parcels} bytes raw`);
console.log('bytes per layer, all cells:', Object.entries(layerTotals).map(([name, size]) => `${name} ${kb(size)}`).join(', '));
if (Object.keys(dropped).length) console.log('features dropped:', dropped);
const raw = sum(row => row.bytes) + index.length;
const gzip = sum(row => row.gzip) + gzipSync(index).length;
console.log(`cells: ${rows.length}; index ${kb(index.length)}`);
console.log(`total: ${(raw / 1e6).toFixed(2)} MB raw, ${(gzip / 1e6).toFixed(2)} MB gzip; mean per cell ${kb(raw / rows.length)} raw, ${kb(gzip / rows.length)} gzip`);
