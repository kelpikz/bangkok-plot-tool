// Builds lots per 0.01 degree cell, after build-cells.mjs, using persistent worker processes.
// Output: app/build/cells/<key>/lots.json and lots-done.json (the resume marker).
// Usage: node scripts/build-cell-lots.mjs [--mask boundary.geojson] [--jobs 8] [--force] [--only key,key]
// --mask takes only the cells that overlap the boundary file, in rings outward from the inner box.
// Then run merge-cells.mjs.
import { fork } from 'node:child_process';
import { existsSync } from 'node:fs';
import { readdir, readFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import { maskCells } from './cell-mask.mjs';

const args = process.argv.slice(2);
const flag = (name, fallback) => args.includes(name) ? args[args.indexOf(name) + 1] : fallback;
const MASK = flag('--mask', '');
const JOBS = Number(flag('--jobs', 8));
const FORCE = args.includes('--force');
const ONLY = flag('--only', '').split(',').filter(Boolean);
const ROOT = fileURLToPath(new URL('../build/cells/', import.meta.url));
const workerPath = fileURLToPath(new URL('./build-cell-lots-worker.mjs', import.meta.url));

const t0 = Date.now();
let selected = (await readdir(ROOT, { withFileTypes: true }))
  .filter(row => row.isDirectory() && existsSync(`${ROOT}${row.name}/done.json`) && (!ONLY.length || ONLY.includes(row.name)))
  .map(row => row.name).sort();
if (MASK) {
  const order = new Map(maskCells(MASK).map(({ key }, i) => [key, i]));
  selected = selected.filter(key => order.has(key)).sort((a, b) => order.get(a) - order.get(b));
}

const total = selected.length;
const results = [];
const queue = [];

// Serve cached cells immediately before spawning any workers.
for (const key of selected) {
  const doneFile = `${ROOT}${key}/lots-done.json`;
  if (!FORCE && existsSync(doneFile)) {
    const result = { ...JSON.parse(await readFile(doneFile, 'utf8')), cached: true };
    results.push(result);
    console.log(`${results.length}/${total}`, JSON.stringify(result));
  } else {
    queue.push(key);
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
      child.send({ type: 'cell', root: ROOT, key: current });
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
        const failedKey = current;
        current = null;
        const result = { key: failedKey, ok: false, reason: `worker exited with code ${code}` };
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
const sum = name => results.reduce((count, row) => count + (row[name] ?? 0), 0);
console.log(`done in ${Math.round((Date.now() - t0) / 1000)} s; ${total - failed.length}/${total} cells ok; blocks ${sum('blocks')}, lots ${sum('lots')}, failed blocks ${sum('failed')}, centre fallback ${sum('centreFallback')}`);
for (const row of failed) console.log('FAILED', row.key, row.reason);
process.exitCode = failed.length ? 1 : 0;
