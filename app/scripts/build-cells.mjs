// Builds plot data per 0.01 degree cell, using persistent worker processes that load the city-wide GeoJSON once.
// Usage: node scripts/build-cells.mjs [--box w,s,e,n | --mask boundary.geojson] [--jobs 8] [--force] [--only key,key] [--out dir]
// --mask builds the cells that overlap the boundary file, in rings outward from the inner box. It replaces --box.
// Then run merge-cells.mjs.
import { fork } from 'node:child_process';
import { existsSync } from 'node:fs';
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { maskCells } from './cell-mask.mjs';

const args = process.argv.slice(2);
const flag = (name, fallback) => args.includes(name) ? args[args.indexOf(name) + 1] : fallback;
const BOX = flag('--box', '100.51,13.70,100.56,13.75').split(',').map(Number);
const MASK = flag('--mask', '');
const JOBS = Number(flag('--jobs', 8));
const FORCE = args.includes('--force');
const ONLY = flag('--only', '')?.split(',').filter(Boolean) ?? [];
const OUT_FLAG = flag('--out', '');
const ROOT = OUT_FLAG
  ? resolve(OUT_FLAG).replace(/[\\/]?$/, '/')
  : fileURLToPath(new URL('../build/cells/', import.meta.url));
const workerPath = fileURLToPath(new URL('./build-cells-worker.mjs', import.meta.url));

const cells = [];
const addCell = (cx, cy) => cells.push({ key: `${cx}_${cy}`, number: (cx - 10000) * 100 + (cy - 1300), box: [cx, cy, cx + 1, cy + 1].map(v => v / 100) });
if (MASK) for (const { cx, cy } of maskCells(MASK)) addCell(cx, cy);
else for (let cx = Math.round(BOX[0] * 100); cx < Math.round(BOX[2] * 100); cx++) {
  for (let cy = Math.round(BOX[1] * 100); cy < Math.round(BOX[3] * 100); cy++) addCell(cx, cy);
}

const t0 = Date.now();
const selected = cells.filter(cell => !ONLY.length || ONLY.includes(cell.key));
const total = selected.length;
const results = [];
const queue = [];

// Serve cached cells immediately before spawning any workers.
for (const cell of selected) {
  const doneFile = `${ROOT}${cell.key}/done.json`;
  if (!FORCE && existsSync(doneFile)) {
    const result = { ...JSON.parse(await readFile(doneFile, 'utf8')), cached: true };
    results.push(result);
    console.log(`${results.length}/${total}`, JSON.stringify(result));
  } else {
    queue.push(cell);
  }
}

function runWorker() {
  return new Promise(resolveWorker => {
    let current = null;
    let ready = false;
    const child = fork(workerPath, [], {
      execArgv: ['--max-old-space-size=4096'],
      stdio: ['ignore', 'ignore', 'inherit', 'ipc'],
    });

    const next = () => {
      if (!queue.length) {
        child.send({ type: 'shutdown' });
        return;
      }
      current = queue.shift();
      child.send({ type: 'cell', root: ROOT, cell: current });
    };

    child.on('message', msg => {
      if (msg.type === 'ready') {
        ready = true;
        next();
      } else if (msg.type === 'result') {
        current = null;
        results.push(msg.result);
        console.log(`${results.length}/${total}`, JSON.stringify(msg.result));
        next();
      }
    });

    child.on('exit', code => {
      if (!ready) {
        console.error(`worker failed to start (exit code ${code})`);
        process.exitCode = 1;
        resolveWorker();
        return;
      }
      if (current) {
        const failedCell = current;
        current = null;
        const result = { key: failedCell.key, ok: false, reason: `worker exited with code ${code}` };
        results.push(result);
        console.log(`${results.length}/${total}`, JSON.stringify(result));
      }
      if (queue.length) {
        runWorker().then(resolveWorker);
      } else {
        resolveWorker();
      }
    });
  });
}

const workerCount = Math.min(JOBS, queue.length);
if (workerCount > 0) {
  await Promise.all(Array.from({ length: workerCount }, () => runWorker()));
}

const failed = results.filter(row => !row.ok);
await mkdir(ROOT, { recursive: true });
await writeFile(`${ROOT}summary.json`, JSON.stringify({ seconds: Math.round((Date.now() - t0) / 1000), failed, results }, null, 1));
console.log(`done in ${Math.round((Date.now() - t0) / 1000)} s; ${total - failed.length}/${total} cells ok`);
for (const row of failed) console.log('FAILED', row.key, row.reason);
for (const row of results.filter(row => row.dropped?.length)) console.log('DROPPED giant blocks', row.key, JSON.stringify(row.dropped));
process.exitCode = failed.length ? 1 : 0;
