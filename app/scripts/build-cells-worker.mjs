// Persistent worker process for build-cells.mjs.
// Loads the city-wide GeoJSON layers and PMTiles handle once, then builds cells in-process.
import { appendFile, mkdir, rm, writeFile } from 'node:fs/promises';
import { pathToFileURL } from 'node:url';
import { buildPlotData, loadSharedData } from './build-plot-data.mjs';

const MARGINS = [0.003, 0.0035, 0.004];
const PADS = [0.003, 0.0035, 0.004];
const MAX_BLOCK = 0.02;
const r6 = value => Number(value.toFixed(6));
const grow = ([w, s, e, n], by) => [w - by, s - by, e + by, n + by].map(r6);

const outer = feature => feature.geometry.coordinates[0];
const boxOf = ring => ring.reduce(([w, s, e, n], [x, y]) => [Math.min(w, x), Math.min(s, y), Math.max(e, x), Math.max(n, y)],
  [Infinity, Infinity, -Infinity, -Infinity]);
const anchor = ring => ring.reduce((a, p) => p[0] < a[0] || (p[0] === a[0] && p[1] < a[1]) ? p : a);
const inCell = ([x, y], [w, s, e, n]) => x >= w && x < e && y >= s && y < n;
const reaches = ([w, s, e, n], box) => w <= box[2] && e >= box[0] && s <= box[3] && n >= box[1];

function contains(polygon, [x, y]) {
  let hit = false;
  for (const ring of polygon) for (let i = 1; i < ring.length; i++) {
    const [x0, y0] = ring[i - 1];
    const [x1, y1] = ring[i];
    if ((y0 > y) !== (y1 > y) && x < x0 + (y - y0) / (y1 - y0) * (x1 - x0)) hit = !hit;
  }
  return hit;
}

function edgePoints(ring, window) {
  const sides = [];
  for (let i = 1; i < ring.length; i++) {
    const [a, b] = [ring[i - 1], ring[i]];
    for (const axis of [0, 1]) for (const side of [window[axis], window[axis + 2]]) {
      if (Math.abs(a[axis] - side) < 3e-7 && Math.abs(b[axis] - side) < 3e-7) {
        sides.push({ size: Math.hypot(a[0] - b[0], a[1] - b[1]), point: [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2] });
      }
    }
  }
  return sides.sort((a, b) => b.size - a.size).slice(0, 4).map(side => side.point);
}

async function wholeBlock(shared, log, piece, points, cellWest) {
  let box = boxOf(outer(piece));
  if (box[0] < cellWest - 1e-6) return null;
  let last;
  for (let round = 0; round < 6; round++) {
    let blocks;
    const size = Math.max(box[2] - box[0], box[3] - box[1]);
    if (size > MAX_BLOCK) return last ?? piece;
    const quarter = size / 4;
    for (const pad of PADS) {
      const window = grow(box, Math.max(pad, quarter));
      try {
        const res = await buildPlotData({ box: window, keep: window, out: null, onlyBlocks: true, shared });
        blocks = res.blockFeatures;
        break;
      } catch (error) {
        await appendFile(log, `--- pass 2 pad ${pad} failed: ${error?.message ?? error}\n`);
      }
    }
    const hit = blocks && points.map(point => blocks.find(feature => contains(feature.geometry.coordinates, point))).find(Boolean);
    if (!hit) return last;
    box = boxOf(outer(hit));
    if (box[0] < cellWest - 1e-6) return null;
    if (!hit.properties.edge) return hit;
    last = hit;
  }
  return last;
}

async function buildCell(shared, root, cell) {
  const dir = root + cell.key;
  const start = Date.now();
  await rm(dir, { recursive: true, force: true });
  await mkdir(dir, { recursive: true });
  const log = `${dir}/log.txt`;
  const outUrl = pathToFileURL(dir + '/');
  let window, used, blockFeatures;
  for (const margin of MARGINS) {
    const win = grow(cell.box, margin);
    try {
      const res = await buildPlotData({ box: win, keep: cell.box, out: outUrl, onlyBlocks: false, shared, writeSites: true, logGzip: false });
      window = win;
      used = margin;
      blockFeatures = res.blockFeatures;
      break;
    } catch (error) {
      await appendFile(log, `--- margin ${margin} failed: ${error?.message ?? error}\n`);
    }
  }
  if (!window) return { key: cell.key, ok: false, reason: 'build failed at every margin' };

  const kept = [];
  const whole = [];
  const dropped = [];
  for (const feature of blockFeatures) {
    const ring = outer(feature);
    if (!feature.properties.edge) {
      if (inCell(anchor(ring), cell.box)) kept.push(feature.geometry);
      continue;
    }
    const ringBox = boxOf(ring);
    if (!reaches(ringBox, cell.box)) continue;
    // A block belongs to the cell holding its west-most vertex. If it already extends west of this cell, it can never belong here.
    if (ringBox[0] < cell.box[0] - 1e-6) continue;
    const points = edgePoints(ring, window);
    if (!points.length || whole.some(({ geometry }) => points.some(point => contains(geometry.coordinates, point)))) continue;
    const full = await wholeBlock(shared, log, feature, points, cell.box[0]);
    if (!full) continue;
    whole.push(full);
    if (full.properties.edge) dropped.push(boxOf(outer(full)).map(r6));
    else if (inCell(anchor(outer(full)), cell.box)) kept.push(full.geometry);
  }
  if (kept.length >= 10000) return { key: cell.key, ok: false, reason: 'more than 9999 blocks' };
  const features = kept.map((geometry, i) => ({ type: 'Feature', geometry, properties: { id: cell.number * 10000 + i + 1 } }));
  await writeFile(`${dir}/blocks.geojson`, JSON.stringify({ type: 'FeatureCollection', features }));
  const result = { key: cell.key, ok: true, margin: used, blocks: kept.length, wholeBlocks: whole.length, dropped, seconds: Math.round((Date.now() - start) / 1000) };
  await writeFile(`${dir}/done.json`, JSON.stringify(result));
  return result;
}

const shared = await loadSharedData({ onlyBlocks: false });
process.send({ type: 'ready' });

process.on('message', async msg => {
  if (msg.type === 'shutdown') {
    await shared.close();
    process.exit(0);
  }
  if (msg.type === 'cell') {
    try {
      const result = await buildCell(shared, msg.root, msg.cell);
      process.send({ type: 'result', result });
    } catch (error) {
      process.send({ type: 'result', result: { key: msg.cell.key, ok: false, reason: String(error) } });
    }
  }
});
