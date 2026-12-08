// Headless benchmark runner. See "Performance" in README.md.
import crypto from 'node:crypto';
import fs from 'node:fs/promises';
import { createReadStream } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import zlib from 'node:zlib';
import { preflight, startSampler } from './lib/env.mjs';
import { printResult } from './lib/report.mjs';
import { GROUPS, recordSweep, rendererInfo } from './lib/scenarios.mjs';
import { launch } from './lib/session.mjs';
import { summarizeReps } from './lib/stats.mjs';

const here = path.dirname(fileURLToPath(import.meta.url));

// ------------------------------------------------------------ options

function parseArgs(argv) {
  const o = {
    n: 5, only: ['load', 'movement', 'search'], live: false, quick: false, trace: false, headed: false, strict: false,
    warmup: true, record: false, gpu: 'default', dpr: 1, label: '', full: false, waitQuiet: 0,
    dist: path.join(here, '..', 'dist'), cache: path.join(here, 'cache'), out: path.join(here, 'results'),
    net: null, cpu: null,
  };
  const take = () => argv[++i];
  let i = 0;
  for (; i < argv.length; i++) {
    const a = argv[i];
    if (a === '--n') { o.n = Number(take()); o.nGiven = true; }
    else if (a === '--only') o.only = take().split(',');
    else if (a === '--net') o.net = take().split(',');
    else if (a === '--cpu') o.cpu = take().split(',').map(Number);
    else if (a === '--label') o.label = take();
    else if (a === '--out') o.out = path.resolve(take());
    else if (a === '--dist') o.dist = path.resolve(take());
    else if (a === '--gpu') o.gpu = take();
    else if (a === '--dpr') o.dpr = Number(take());
    else if (a === '--wait-quiet') o.waitQuiet = Number(take());
    else if (a === '--live') o.live = true;
    else if (a === '--quick') o.quick = true;
    else if (a === '--trace') o.trace = true;
    else if (a === '--headed') o.headed = true;
    else if (a === '--strict') o.strict = true;
    else if (a === '--no-warmup') o.warmup = false;
    else if (a === '--record') o.record = true;
    else if (a === '--full') o.full = true;
    else throw new Error(`Unknown option ${a}`);
  }
  return o;
}

// The default matrix. Network profiles only change the load numbers. CPU 4x only slows the main thread.
// The 4x cells are slow, so they use 3 repetitions and no warm-up (n: 3, warmup: false).
const MATRIX = [
  { group: 'load', net: 'none', cpu: 1 }, { group: 'load', net: 'fast4g', cpu: 1 }, { group: 'load', net: 'none', cpu: 4, n: 3, warmup: false },
  { group: 'movement', net: 'none', cpu: 1 }, { group: 'movement', net: 'none', cpu: 4, n: 3, warmup: false },
  { group: 'search', net: 'none', cpu: 1 },
];

// ------------------------------------------------------------ build info

async function sha1File(file) {
  const hash = crypto.createHash('sha1');
  for await (const chunk of createReadStream(file)) hash.update(chunk);
  return hash.digest('hex');
}

async function* walk(dir) {
  for (const entry of await fs.readdir(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) yield* walk(full);
    else yield full;
  }
}

// Build id: a hash of every file in dist/. The same source gives the same id.
async function buildInfo(dist) {
  const lines = [];
  const sizes = { jsKB: 0, jsGzipKB: 0, cssKB: 0, coreBinMB: 0, poisBinMB: 0 };
  for await (const file of walk(dist)) {
    const rel = path.relative(dist, file).replaceAll('\\', '/');
    lines.push(`${rel}:${await sha1File(file)}`);
    const stat = await fs.stat(file);
    if (/\.js$/.test(rel)) {
      sizes.jsKB += stat.size / 1024;
      sizes.jsGzipKB += zlib.gzipSync(await fs.readFile(file)).length / 1024;
    } else if (/\.css$/.test(rel)) sizes.cssKB += stat.size / 1024;
    else if (rel === 'search/core.bin') sizes.coreBinMB = stat.size / 1048576;
    else if (rel === 'search/pois.bin') sizes.poisBinMB = stat.size / 1048576;
  }
  lines.sort();
  return { id: crypto.createHash('sha1').update(lines.join('\n')).digest('hex').slice(0, 10), files: lines.length, ...sizes };
}

// ------------------------------------------------------------ main

const stamp = () => {
  const d = new Date();
  const p = n => String(n).padStart(2, '0');
  return `${d.getFullYear()}${p(d.getMonth() + 1)}${p(d.getDate())}-${p(d.getHours())}${p(d.getMinutes())}${p(d.getSeconds())}`;
};
const log = message => console.log(message);

async function main() {
  const o = parseArgs(process.argv.slice(2));
  if (o.quick) o.n = Math.min(o.n, 3);
  await fs.access(path.join(o.dist, 'index.html')).catch(() => { throw new Error('dist/ is missing. Run "npm run build" first.'); });

  let matrix = MATRIX.filter(e => o.only.includes(e.group));
  if (o.quick) matrix = matrix.filter(e => e.net === 'none' && e.cpu === 1);
  if (o.net) matrix = matrix.filter(e => o.net.includes(e.net));
  if (o.cpu) matrix = matrix.filter(e => o.cpu.includes(e.cpu));
  if (!matrix.length) throw new Error('No profile matches these options.');

  if (o.record) return record(o);

  const build = await buildInfo(o.dist);
  log(`Build ${build.id}. Measuring machine load for 4 s...`);
  let before = await preflight(4);
  for (let waited = 0; waited < o.waitQuiet && before.cpuAvg > 25; waited += 5) {
    log(`  Machine CPU is ${before.cpuAvg.toFixed(0)}%. Waiting for a quiet machine...`);
    before = await preflight(5);
  }
  log(`  CPU ${before.cpuAvg.toFixed(0)}%, free RAM ${(before.freeMB / 1024).toFixed(1)} GB`
    + (before.top.length ? `, busiest: ${before.top.map(t => `${t.name} ${t.cores} cores`).join(', ')}` : ''));
  if (before.cpuAvg > 25) log('  WARNING: the machine is busy. Numbers will be noisy. Check the spread in the table.');

  const sampler = startSampler(1000);
  const startedAt = new Date();
  const cells = new Map();
  const cellFor = (scenario, entry) => {
    const key = `${scenario}|${entry.net}|${entry.cpu}`;
    if (!cells.has(key)) cells.set(key, { key, group: entry.group, scenario, net: entry.net, cpu: entry.cpu, reps: [], failures: [] });
    return cells.get(key);
  };

  let browserVersion = '';
  let renderer = '';
  const traceFile = path.join(o.out, `${stamp()}${o.label ? `-${o.label}` : ''}.movement.trace.json`);
  await fs.mkdir(o.out, { recursive: true });

  for (const entry of matrix) {
    const deep = entry.net === 'none' && entry.cpu === 1;
    const launched = await launch(o);
    browserVersion = launched.version;
    try {
      if (!renderer) renderer = await rendererInfo(launched);
      const n = o.nGiven ? o.n : Math.min(o.n, entry.n ?? o.n);
      const warmup = o.warmup && (entry.warmup ?? true);
      const total = n + (warmup ? 1 : 0);
      for (let i = 0; i < total; i++) {
        const warm = warmup && i === 0;
        const label = `[${entry.group} net=${entry.net} cpu=${entry.cpu}x] ${warm ? 'warm-up' : `rep ${i + (warmup ? 0 : 1)}/${n}`}`;
        const from = Date.now();
        try {
          const result = await GROUPS[entry.group](launched, entry, { deep });
          const env = sampler.window(from, Date.now());
          if (warm) { log(`${label} done (not counted)`); continue; }
          for (const [scenario, data] of Object.entries(result)) cellFor(scenario, entry).reps.push({ metrics: data.metrics, env, raw: data.raw });
          const first = Object.values(result)[0].metrics;
          log(`${label} ok in ${((Date.now() - from) / 1000).toFixed(0)} s, machine CPU ${env.cpuAvg.toFixed(0)}%`
            + (first.tti ? `, tti ${first.tti.toFixed(0)} ms` : ''));
        } catch (error) {
          log(`${label} FAILED: ${error.message.split('\n')[0]}`);
          if (!warm) cellFor(entry.group, entry).failures.push(error.message.split('\n')[0]);
        }
      }
      if (o.trace && entry.group === 'movement' && entry.cpu === 1) {
        log(`[movement] extra rep with a Chrome trace -> ${path.relative(process.cwd(), traceFile)}`);
        await GROUPS.movement(launched, entry, { deep: false, trace: traceFile }).catch(error => log(`  trace failed: ${error.message}`));
      }
    } finally {
      await launched.close();
    }
  }
  sampler.stop();

  const cellList = [...cells.values()].map(c => ({ ...c, summary: summarizeReps(c.reps) }));
  const misses = cellList.reduce((a, c) => a + c.reps.reduce((b, r) => b + (r.metrics.netMisses ?? 0), 0), 0);
  const cpuModel = os.cpus()[0].model.trim();
  const result = {
    meta: {
      id: stamp(), label: o.label, startedAt: startedAt.toISOString(), seconds: Math.round((Date.now() - startedAt) / 1000),
      mode: o.live ? 'live' : 'replay', repetitions: o.n, warmup: o.warmup, browser: `Edge ${browserVersion}`, renderer,
      node: process.version, os: `${os.type()} ${os.release()}`, viewport: '1440x900', dpr: o.dpr, gpuMode: o.gpu,
      args: process.argv.slice(2), build, cacheMisses: misses,
      machine: { cpu: cpuModel, cores: os.cpus().length, totalMB: os.totalmem() / 1048576 },
    },
    env: { before, during: sampler.window(startedAt.getTime(), Date.now()) },
    cells: cellList,
  };
  const file = path.join(o.out, `${result.meta.id}${o.label ? `-${o.label}` : ''}.json`);
  await fs.writeFile(file, JSON.stringify(result, null, 1));
  printResult(result, { full: o.full });
  console.log(`\nLoad during run: CPU ${result.env.during.cpuAvg.toFixed(0)}% avg, ${result.env.during.cpuMax.toFixed(0)}% max (this includes the browser itself)`);
  if (misses) console.log(`WARNING: ${misses} network cache misses. Those requests used the real network. Run "npm run bench:record".`);
  console.log(`Saved ${path.relative(process.cwd(), file)} in ${result.meta.seconds} s`);
}

// Refresh the network cache: sweep the map, then run the scenarios live so all their requests are saved.
async function record(o) {
  if (o.live) throw new Error('--record cannot use --live.');
  await fs.rm(o.cache, { recursive: true, force: true });
  await fs.mkdir(o.cache, { recursive: true });
  log('Recording the network cache (live requests, saved to bench/cache/)...');
  const launched = await launch(o);
  try {
    const stats = await recordSweep(launched, log);
    log(`Sweep done: ${stats.misses} requests saved.`);
    for (const group of ['load', 'search', 'movement', 'movement', 'movement']) {
      const result = await GROUPS[group](launched, { net: 'none', cpu: 1 }, { deep: false });
      log(`  ${group} pass ok (${Object.keys(result).length} scenarios)`);
    }
  } finally {
    await launched.close();
  }
  const files = (await fs.readdir(o.cache)).filter(f => f.endsWith('.json')).length;
  log(`Cache holds ${files} responses. Now run "npm run bench:run" twice; the second run should show no cache misses.`);
}

main().catch(error => { console.error(error); process.exit(1); });
