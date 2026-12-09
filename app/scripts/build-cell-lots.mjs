// Builds lots per 0.01 degree cell, after build-cells.mjs. Each cell builds lots only for its own blocks.
// Output: app/build/cells/<key>/lots.json and lots-done.json (the resume marker).
// Usage: node scripts/build-cell-lots.mjs [--mask boundary.geojson] [--jobs 8] [--force] [--only key,key]
// --mask takes only the cells that overlap the boundary file, in rings outward from the inner box.
// Then run merge-cells.mjs.
import { spawn } from 'node:child_process';
import { closeSync, existsSync, openSync } from 'node:fs';
import { readdir, readFile, rm, writeFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import { maskCells } from './cell-mask.mjs';

const args = process.argv.slice(2);
const flag = (name, fallback) => args.includes(name) ? args[args.indexOf(name) + 1] : fallback;
const MASK = flag('--mask', '');
const JOBS = Number(flag('--jobs', 8));
const FORCE = args.includes('--force');
const ONLY = flag('--only', '').split(',').filter(Boolean);
const MARGIN = 0.001; // buildings are read for the box of the cell's blocks plus this (about 110 m)
const ROOT = fileURLToPath(new URL('../build/cells/', import.meta.url));
const script = fileURLToPath(new URL('build-lots.mjs', import.meta.url));
const r6 = value => Number(value.toFixed(6));

const boxOf = features => features.flatMap(f => f.geometry.coordinates[0]).reduce(([w, s, e, n], [x, y]) =>
  [Math.min(w, x), Math.min(s, y), Math.max(e, x), Math.max(n, y)], [Infinity, Infinity, -Infinity, -Infinity]);

function run(env, logPath) {
  return new Promise(resolve => {
    const log = openSync(logPath, 'w');
    const child = spawn(process.execPath, ['--max-old-space-size=4096', script], { env: { ...process.env, ...env }, stdio: ['ignore', log, log] });
    child.on('error', () => { closeSync(log); resolve(false); });
    child.on('exit', code => { closeSync(log); resolve(code === 0); });
  });
}

async function buildCell(key) {
  const dir = ROOT + key;
  if (!FORCE && existsSync(`${dir}/lots-done.json`)) return { ...JSON.parse(await readFile(`${dir}/lots-done.json`, 'utf8')), cached: true };
  const start = Date.now();
  await rm(`${dir}/lots-done.json`, { force: true });
  const { features } = JSON.parse(await readFile(`${dir}/blocks.geojson`, 'utf8'));
  let stats = { blocks: 0, lots: 0, failed: 0, centreFallback: 0 };
  if (features.length) {
    const [w, s, e, n] = boxOf(features);
    const env = { PLOT_BOX: [w - MARGIN, s - MARGIN, e + MARGIN, n + MARGIN].map(r6).join(','), PLOT_OUT: dir };
    if (!await run(env, `${dir}/lots-log.txt`)) return { key, ok: false, reason: 'build-lots failed' };
    const line = (await readFile(`${dir}/lots-log.txt`, 'utf8')).split('\n').find(row => row.startsWith('STATS '));
    stats = line ? JSON.parse(line.slice(6)) : stats;
  } else {
    await writeFile(`${dir}/lots.json`, JSON.stringify({ lots: [] }));
  }
  const result = { key, ok: true, ...stats, seconds: Math.round((Date.now() - start) / 1000) };
  await writeFile(`${dir}/lots-done.json`, JSON.stringify(result));
  return result;
}

const t0 = Date.now();
let queue = (await readdir(ROOT, { withFileTypes: true }))
  .filter(row => row.isDirectory() && existsSync(`${ROOT}${row.name}/done.json`) && (!ONLY.length || ONLY.includes(row.name)))
  .map(row => row.name).sort();
if (MASK) {
  const order = new Map(maskCells(MASK).map(({ key }, i) => [key, i]));
  queue = queue.filter(key => order.has(key)).sort((a, b) => order.get(a) - order.get(b));
}
const total = queue.length;
const results = [];
await Promise.all(Array.from({ length: JOBS }, async () => {
  while (queue.length) {
    const key = queue.shift();
    const result = await buildCell(key).catch(error => ({ key, ok: false, reason: String(error) }));
    results.push(result);
    console.log(`${results.length}/${total}`, JSON.stringify(result));
  }
}));
const failed = results.filter(row => !row.ok);
const sum = name => results.reduce((count, row) => count + (row[name] ?? 0), 0);
console.log(`done in ${Math.round((Date.now() - t0) / 1000)} s; ${total - failed.length}/${total} cells ok; blocks ${sum('blocks')}, lots ${sum('lots')}, failed blocks ${sum('failed')}, centre fallback ${sum('centreFallback')}`);
for (const row of failed) console.log('FAILED', row.key, row.reason);
process.exitCode = failed.length ? 1 : 0;
