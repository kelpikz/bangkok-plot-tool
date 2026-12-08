// Builds plot data per 0.01 degree cell, in separate node processes. Output: app/build/cells/<key>/.
// Usage: node scripts/build-cells.mjs [--box w,s,e,n] [--jobs 8] [--force] [--only key,key]
// Then run merge-cells.mjs.
import { spawn } from 'node:child_process';
import { closeSync, existsSync, openSync } from 'node:fs';
import { appendFile, mkdir, readFile, rm, writeFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';

const args = process.argv.slice(2);
const flag = (name, fallback) => args.includes(name) ? args[args.indexOf(name) + 1] : fallback;
const BOX = flag('--box', '100.51,13.70,100.56,13.75').split(',').map(Number);
const JOBS = Number(flag('--jobs', 8));
const FORCE = args.includes('--force');
const ONLY = flag('--only', '')?.split(',').filter(Boolean) ?? [];
const MARGINS = [0.003, 0.0035, 0.004]; // data window = cell + margin; a crashed cell is tried again with the next one
const PADS = [0.003, 0.0035, 0.004]; // second pass window = block box + pad
const MAX_BLOCK = 0.02; // a block wider or taller than this (about 2 km) is not built whole, it is dropped
const ROOT = fileURLToPath(new URL('../build/cells/', import.meta.url));
const path = name => fileURLToPath(new URL(name, import.meta.url));
const r6 = value => Number(value.toFixed(6));
const grow = ([w, s, e, n], by) => [w - by, s - by, e + by, n + by].map(r6);

const cells = [];
for (let cx = Math.round(BOX[0] * 100); cx < Math.round(BOX[2] * 100); cx++) {
  for (let cy = Math.round(BOX[1] * 100); cy < Math.round(BOX[3] * 100); cy++) {
    cells.push({ key: `${cx}_${cy}`, number: (cx - 10000) * 100 + (cy - 1300), box: [cx, cy, cx + 1, cy + 1].map(v => v / 100) });
  }
}

function run(script, env, logPath) {
  return new Promise(resolve => {
    const log = openSync(logPath, 'a');
    const child = spawn(process.execPath, ['--max-old-space-size=4096', path(script)],
      { env: { ...process.env, ...env }, stdio: ['ignore', log, log] });
    child.on('error', () => { closeSync(log); resolve(false); });
    child.on('exit', code => { closeSync(log); resolve(code === 0); });
  });
}

// Shapes below are lon/lat GeoJSON polygons.
const outer = feature => feature.geometry.coordinates[0];
const boxOf = ring => ring.reduce(([w, s, e, n], [x, y]) => [Math.min(w, x), Math.min(s, y), Math.max(e, x), Math.max(n, y)],
  [Infinity, Infinity, -Infinity, -Infinity]);
// A block belongs to the cell that holds its west-most vertex. Every other cell drops it.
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
// Middles of the ring sides that lie on the window edge, longest first. Each one is inside the full block.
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

// A block that touches the window edge may be cut. Build it again in a window around its box, until it is whole.
// Each round adds at least 0.003 degrees, or a quarter of the box size for very large blocks.
// Returns the block feature. If it still has properties.edge, it did not become whole.
async function wholeBlock(dir, log, piece, points) {
  let box = boxOf(outer(piece));
  let last;
  for (let round = 0; round < 6; round++) {
    let blocks;
    const size = Math.max(box[2] - box[0], box[3] - box[1]);
    if (size > MAX_BLOCK) return last ?? piece;
    const quarter = size / 4;
    for (const pad of PADS) {
      const window = grow(box, Math.max(pad, quarter));
      const env = { PLOT_BOX: window.join(','), PLOT_KEEP: window.join(','), PLOT_OUT: `${dir}/pass2`, PLOT_ONLY_BLOCKS: '1' };
      if (!await run('build-plot-data.mjs', env, log)) { await appendFile(log, `--- pass 2 pad ${pad} failed\n`); continue; }
      blocks = JSON.parse(await readFile(`${dir}/pass2/blocks.geojson`, 'utf8')).features;
      break;
    }
    const hit = blocks && points.map(point => blocks.find(feature => contains(feature.geometry.coordinates, point))).find(Boolean);
    if (!hit) return last;
    if (!hit.properties.edge) return hit;
    last = hit;
    box = boxOf(outer(hit));
  }
  return last;
}

async function buildCell(cell) {
  const dir = ROOT + cell.key;
  if (!FORCE && existsSync(`${dir}/done.json`)) return { ...JSON.parse(await readFile(`${dir}/done.json`, 'utf8')), cached: true };
  const start = Date.now();
  await rm(dir, { recursive: true, force: true });
  await mkdir(dir, { recursive: true });
  const log = `${dir}/log.txt`;
  let window, used;
  for (const margin of MARGINS) {
    const env = { PLOT_BOX: grow(cell.box, margin).join(','), PLOT_KEEP: cell.box.join(','), PLOT_OUT: dir };
    if (await run('build-plot-data.mjs', env, log) && await run('build-building-sites.mjs', env, log)) { window = grow(cell.box, margin); used = margin; break; }
    await appendFile(log, `--- margin ${margin} failed\n`);
  }
  if (!window) return { key: cell.key, ok: false, reason: 'build failed at every margin' };

  const kept = [];
  const whole = [];
  const dropped = [];
  for (const feature of JSON.parse(await readFile(`${dir}/blocks.geojson`, 'utf8')).features) {
    const ring = outer(feature);
    if (!feature.properties.edge) {
      if (inCell(anchor(ring), cell.box)) kept.push(feature.geometry);
      continue;
    }
    if (!reaches(boxOf(ring), cell.box)) continue;
    const points = edgePoints(ring, window);
    if (!points.length || whole.some(({ geometry }) => points.some(point => contains(geometry.coordinates, point)))) continue;
    const full = await wholeBlock(dir, log, feature, points) ?? feature;
    whole.push(full);
    // A block that never became whole is dropped: its cut shape would differ from cell to cell.
    if (full.properties.edge) dropped.push(boxOf(outer(full)).map(r6));
    else if (inCell(anchor(outer(full)), cell.box)) kept.push(full.geometry);
  }
  await rm(`${dir}/pass2`, { recursive: true, force: true });
  if (kept.length >= 10000) return { key: cell.key, ok: false, reason: 'more than 9999 blocks' };
  // Global id: cell number * 10000 + position.
  const features = kept.map((geometry, i) => ({ type: 'Feature', geometry, properties: { id: cell.number * 10000 + i + 1 } }));
  await writeFile(`${dir}/blocks.geojson`, JSON.stringify({ type: 'FeatureCollection', features }));
  const result = { key: cell.key, ok: true, margin: used, blocks: kept.length, wholeBlocks: whole.length, dropped, seconds: Math.round((Date.now() - start) / 1000) };
  await writeFile(`${dir}/done.json`, JSON.stringify(result));
  return result;
}

const t0 = Date.now();
const queue = cells.filter(cell => !ONLY.length || ONLY.includes(cell.key));
const total = queue.length;
const results = [];
await Promise.all(Array.from({ length: JOBS }, async () => {
  while (queue.length) {
    const cell = queue.shift();
    const result = await buildCell(cell).catch(error => ({ key: cell.key, ok: false, reason: String(error) }));
    results.push(result);
    console.log(`${results.length}/${total}`, JSON.stringify(result));
  }
}));
const failed = results.filter(row => !row.ok);
await mkdir(ROOT, { recursive: true });
await writeFile(`${ROOT}summary.json`, JSON.stringify({ seconds: Math.round((Date.now() - t0) / 1000), failed, results }, null, 1));
console.log(`done in ${Math.round((Date.now() - t0) / 1000)} s; ${total - failed.length}/${total} cells ok`);
for (const row of failed) console.log('FAILED', row.key, row.reason);
for (const row of results.filter(row => row.dropped?.length)) console.log('DROPPED giant blocks', row.key, JSON.stringify(row.dropped));
process.exitCode = failed.length ? 1 : 0;
