// Build BMA deed parcels per 0.01-degree cell. Each cell gets the complete
// geometry of every parcel whose bounding box touches it.
// Usage: node scripts/build-parcels.mjs [--source path/to/extracted/BMA_PARCEL-01]
// Without --source, the .shp and .dbf are extracted from the downloaded ZIP.
import { execFileSync } from 'node:child_process';
import { closeSync, openSync, readFileSync, readSync } from 'node:fs';
import { mkdir, mkdtemp, readdir, rm, writeFile } from 'node:fs/promises';
import { join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const build = fileURLToPath(new URL('../build/', import.meta.url));
const output = join(build, 'parcels');
const archive = fileURLToPath(new URL('../../pocs/poc-parcels/data/bangkok-parcels/bma_parcel_01_partial_bangkok.zip', import.meta.url));
const args = process.argv.slice(2);
const sourceArg = args.indexOf('--source');
if (sourceArg !== -1 && !args[sourceArg + 1]) throw new Error('--source needs a shapefile path without the extension');
await mkdir(build, { recursive: true });
let temporary;
let source = sourceArg === -1 ? undefined : resolve(args[sourceArg + 1]);
if (!source) {
  temporary = await mkdtemp(join(build, 'parcel-source-'));
  try {
    execFileSync('tar', ['-xf', archive, '-C', temporary, 'BMA_PARCEL-01/BMA_PARCEL-01.shp', 'BMA_PARCEL-01/BMA_PARCEL-01.dbf'], { stdio: 'inherit' });
    source = join(temporary, 'BMA_PARCEL-01', 'BMA_PARCEL-01');
  } catch (error) {
    await rm(temporary, { recursive: true, force: true });
    throw error;
  }
}

// WGS84 UTM zone 47N to longitude and latitude (degrees).
const a = 6378137, f = 1 / 298.257223563, k0 = 0.9996;
const n = f / (2 - f), A = a / (1 + n) * (1 + n ** 2 / 4 + n ** 4 / 64);
const beta = [n / 2 - 2 * n ** 2 / 3 + 37 * n ** 3 / 96, n ** 2 / 48 + n ** 3 / 15, 17 * n ** 3 / 480];
const delta = [2 * n - 2 * n ** 2 / 3 - 2 * n ** 3, 7 * n ** 2 / 3 - 8 * n ** 3 / 5, 56 * n ** 3 / 15];
function toLngLat(easting, northing) {
  const xi = northing / (k0 * A), eta = (easting - 500000) / (k0 * A);
  let xp = xi, ep = eta;
  for (let j = 1; j <= 3; j++) {
    xp -= beta[j - 1] * Math.sin(2 * j * xi) * Math.cosh(2 * j * eta);
    ep -= beta[j - 1] * Math.cos(2 * j * xi) * Math.sinh(2 * j * eta);
  }
  const chi = Math.asin(Math.sin(xp) / Math.cosh(ep));
  let lat = chi;
  for (let j = 1; j <= 3; j++) lat += delta[j - 1] * Math.sin(2 * j * chi);
  const lon = 99 * Math.PI / 180 + Math.atan2(Math.sinh(ep), Math.cos(xp));
  return [Math.round(lon * 180 / Math.PI * 1e7) / 1e7, Math.round(lat * 180 / Math.PI * 1e7) / 1e7];
}

function signedArea(ring) {
  const [ox, oy] = ring[0];
  let area = 0;
  for (let i = 1; i < ring.length; i++) {
    area += (ring[i - 1][0] - ox) * (ring[i][1] - oy) - (ring[i][0] - ox) * (ring[i - 1][1] - oy);
  }
  return area / 2;
}
function inside([x, y], ring) {
  let hit = false;
  for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
    const [xi, yi] = ring[i], [xj, yj] = ring[j];
    if ((yi > y) !== (yj > y) && x < xi + (xj - xi) * (y - yi) / (yj - yi)) hit = !hit;
  }
  return hit;
}
function boxOf(ring) {
  const box = [Infinity, Infinity, -Infinity, -Infinity];
  for (const [x, y] of ring) {
    box[0] = Math.min(box[0], x); box[1] = Math.min(box[1], y);
    box[2] = Math.max(box[2], x); box[3] = Math.max(box[3], y);
  }
  return box;
}

// Union coverage is sampled at the centres of a 200 x 200 grid per cell.
// The denominator is the full cell, including any roads, waterways or land
// outside Bangkok. This is a conservative proxy for the share of land covered.
const samples = 200;
const cells = new Map();
function cellAt(x, y) {
  const key = `${x}_${y}`;
  if (!cells.has(key)) cells.set(key, { x, y, rows: [], mask: new Uint8Array(samples * samples), covered: 0 });
  return cells.get(key);
}
function cover(cell, polygon, box) {
  const west = cell.x / 100, south = cell.y / 100, scale = samples * 100;
  const x0 = Math.max(0, Math.ceil((box[0] - west) * scale - 0.5));
  const x1 = Math.min(samples - 1, Math.floor((box[2] - west) * scale - 0.5));
  const y0 = Math.max(0, Math.ceil((box[1] - south) * scale - 0.5));
  const y1 = Math.min(samples - 1, Math.floor((box[3] - south) * scale - 0.5));
  for (let y = y0; y <= y1; y++) for (let x = x0; x <= x1; x++) {
    const at = y * samples + x;
    if (cell.mask[at]) continue;
    const point = [west + (x + 0.5) / scale, south + (y + 0.5) / scale];
    if (inside(point, polygon[0]) && !polygon.slice(1).some(ring => inside(point, ring))) {
      cell.mask[at] = 1;
      cell.covered++;
    }
  }
}

try {
  const shp = readFileSync(`${source}.shp`);
  const dbf = openSync(`${source}.dbf`, 'r');
  try {
    const header = Buffer.alloc(32);
    readSync(dbf, header, 0, header.length, 0);
    const count = header.readUInt32LE(4), headerLength = header.readUInt16LE(8), recordLength = header.readUInt16LE(10);
    const fields = Buffer.alloc(headerLength - 32);
    readSync(dbf, fields, 0, fields.length, 32);
    let fieldOffset = 1;
    const offsets = {};
    for (let at = 0; at + 32 <= fields.length && fields[at] !== 13; at += 32) {
      const name = fields.subarray(at, at + 11).toString('ascii').replace(/\0.*$/, '');
      offsets[name] = [fieldOffset, fields[at + 16]];
      fieldOffset += fields[at + 16];
    }
    if (!offsets.OBJECTID || !offsets.PARCEL_TYP) throw new Error('Missing OBJECTID or PARCEL_TYP in DBF');
    const chunkSize = 5000;
    let chunk, chunkStart = -chunkSize;
    const attr = (i, name) => {
      if (i < chunkStart || i >= chunkStart + chunkSize) {
        chunkStart = Math.floor(i / chunkSize) * chunkSize;
        chunk = Buffer.alloc(Math.min(chunkSize, count - chunkStart) * recordLength);
        readSync(dbf, chunk, 0, chunk.length, headerLength + chunkStart * recordLength);
      }
      const [offset, length] = offsets[name];
      const start = (i - chunkStart) * recordLength + offset;
      return Number(chunk.toString('ascii', start, start + length).trim());
    };

    let at = 100, records = 0, deeds = 0, invalid = 0, orphanHoles = 0;
    while (at + 8 <= shp.length) {
      const size = shp.readInt32BE(at + 4) * 2, record = at + 8;
      at = record + size;
      if (at > shp.length || records >= count) throw new Error('Shapefile and DBF records do not match');
      const index = records++;
      const type = shp.readInt32LE(record);
      if (type === 0 || attr(index, 'PARCEL_TYP') !== 1) continue;
      if (type !== 5) throw new Error(`Unsupported shape type ${type} at record ${index + 1}`);
      const id = attr(index, 'OBJECTID');
      if (!Number.isSafeInteger(id) || id <= 0) throw new Error(`Invalid OBJECTID at record ${index + 1}`);
      const parts = shp.readInt32LE(record + 36), points = shp.readInt32LE(record + 40);
      const start = record + 44 + parts * 4;
      if (parts < 1 || points < 3 || start + points * 16 > at) { invalid++; continue; }
      const rings = [];
      for (let p = 0; p < parts; p++) {
        const first = shp.readInt32LE(record + 44 + p * 4);
        const end = p + 1 < parts ? shp.readInt32LE(record + 48 + p * 4) : points;
        if (first < 0 || end > points || end - first < 4) continue;
        const ring = [];
        for (let i = first; i < end; i++) ring.push(toLngLat(shp.readDoubleLE(start + i * 16), shp.readDoubleLE(start + i * 16 + 8)));
        if (ring[0][0] !== ring.at(-1)[0] || ring[0][1] !== ring.at(-1)[1]) ring.push(ring[0]);
        const area = signedArea(ring);
        if (area) rings.push({ ring, area });
      }
      // Shapefile outer rings are clockwise; holes are counterclockwise.
      const polygons = rings.filter(ring => ring.area < 0).map(({ ring }) => [ring]);
      let orphan = false;
      for (const hole of rings.filter(ring => ring.area > 0)) {
        const parent = polygons.filter(polygon => inside(hole.ring[0], polygon[0]))
          .sort((p, q) => Math.abs(signedArea(p[0])) - Math.abs(signedArea(q[0])))[0];
        if (parent) parent.push(hole.ring);
        else { orphanHoles++; orphan = true; }
      }
      if (!polygons.length || orphan) { invalid++; continue; }
      deeds++;
      const boxes = polygons.map(polygon => boxOf(polygon[0]));
      const box = boxes.reduce((a, b) => [Math.min(a[0], b[0]), Math.min(a[1], b[1]), Math.max(a[2], b[2]), Math.max(a[3], b[3])]);
      const row = JSON.stringify([id, polygons]);
      for (let x = Math.ceil(box[0] * 100) - 1; x <= Math.floor(box[2] * 100); x++) {
        for (let y = Math.ceil(box[1] * 100) - 1; y <= Math.floor(box[3] * 100); y++) {
          const cell = cellAt(x, y);
          cell.rows.push(row);
          polygons.forEach((polygon, i) => cover(cell, polygon, boxes[i]));
        }
      }
      if (deeds % 100000 === 0) console.log(`Read ${deeds} deed parcels`);
    }
    if (records !== count) throw new Error(`Shapefile has ${records} records; DBF has ${count}`);
    await mkdir(output, { recursive: true });
    const existing = await readdir(output);
    const coverage = {};
    for (const [key, cell] of [...cells.entries()].sort(([a], [b]) => a.localeCompare(b))) {
      await writeFile(join(output, `${key}.json`), `{"parcels":[${cell.rows.join(',')}]}`);
      coverage[key] = { share: cell.covered / (samples * samples), parcels: cell.rows.length };
    }
    for (const name of existing) {
      if (/^\d+_\d+\.json$/.test(name) && !cells.has(name.slice(0, -5))) await rm(join(output, name));
    }
    const majority = Object.keys(coverage).filter(key => coverage[key].share >= 0.5);
    await writeFile(join(output, 'coverage.json'), JSON.stringify({ method: 'Deed-parcel union sampled over the full cell, including roads and water', samplesPerSide: samples, cells: coverage }));
    await writeFile(join(output, 'coverage-50.json'), JSON.stringify(majority));
    console.log(`Records ${records}; deed parcels ${deeds}; invalid ${invalid}; orphan holes ${orphanHoles}`);
    console.log(`Cells ${cells.size}; cells at least 50% covered ${majority.length}`);
  } finally {
    closeSync(dbf);
  }
} finally {
  if (temporary) await rm(temporary, { recursive: true, force: true });
}
