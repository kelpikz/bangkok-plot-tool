// Compare two bench results. Usage: npm run bench:compare -- [baseline.json new.json] [--all]
// With no files it compares the last two results in bench/results/.
import fs from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { FLOOR, fmt, info } from './lib/metrics.mjs';
import { cellTitle } from './lib/report.mjs';

const here = path.dirname(fileURLToPath(import.meta.url));
const resultsDir = path.join(here, 'results');
const args = process.argv.slice(2);
const showAll = args.includes('--all');
let files = args.filter(a => !a.startsWith('--'));

if (files.length === 0) {
  const names = (await fs.readdir(resultsDir)).filter(f => f.endsWith('.json') && !f.includes('.trace.')).sort();
  if (names.length < 2) { console.error('Need at least two results in bench/results/.'); process.exit(1); }
  files = names.slice(-2).map(f => path.join(resultsDir, f));
} else if (files.length !== 2) {
  console.error('Give two files: baseline first, new second.');
  process.exit(1);
}
const load = async f => JSON.parse(await fs.readFile(await fs.access(f).then(() => f, () => path.join(resultsDir, f)), 'utf8'));
const [base, next] = await Promise.all(files.map(load));

const color = process.stdout.isTTY ? { red: s => `\x1b[31m${s}\x1b[0m`, green: s => `\x1b[32m${s}\x1b[0m`, dim: s => `\x1b[2m${s}\x1b[0m` }
  : { red: s => s, green: s => s, dim: s => s };
const pad = (text, width, right = true) => (right ? String(text).padStart(width) : String(text).padEnd(width));

const describe = r => `${r.meta.id}${r.meta.label ? ` "${r.meta.label}"` : ''} build ${r.meta.build.id}, ${r.meta.mode}, n=${r.meta.repetitions}`;
console.log(`Baseline: ${describe(base)}`);
console.log(`New:      ${describe(next)}`);
const warnings = [];
if (base.meta.build.id === next.meta.build.id) warnings.push('Both runs use the same build. Differences are noise or machine load.');
if (base.meta.mode !== next.meta.mode) warnings.push(`Modes differ (${base.meta.mode} / ${next.meta.mode}). Do not compare them.`);
if (base.meta.browser !== next.meta.browser) warnings.push(`Browsers differ (${base.meta.browser} / ${next.meta.browser}).`);
if (base.meta.renderer !== next.meta.renderer) warnings.push('GPU renderers differ.');
const loadOf = r => r.env.during.cpuAvg;
console.log(`Machine CPU during run: ${loadOf(base).toFixed(0)}% / ${loadOf(next).toFixed(0)}%   before run: ${base.env.before.cpuAvg.toFixed(0)}% / ${next.env.before.cpuAvg.toFixed(0)}%`);
if (Math.abs(loadOf(base) - loadOf(next)) > 15) warnings.push('Machine load differs by more than 15 points between the runs. Treat small changes as noise.');
if (base.meta.cacheMisses || next.meta.cacheMisses) warnings.push(`Cache misses: ${base.meta.cacheMisses} / ${next.meta.cacheMisses}. Run "npm run bench:record".`);
for (const w of warnings) console.log(`WARNING: ${w}`);
console.log('Noise = the larger IQR of the two runs (at least 3% of the baseline, and a small floor).');
console.log('  better / worse (!) = beyond noise AND the min-max ranges do not overlap. This is a real change.');
console.log('  maybe (?) = beyond noise, but the ranges overlap. Run again before you trust it.\n');

const higherBetter = name => info(name).higher;
const counts = { better: 0, worse: 0, maybe: 0, same: 0 };
const nextCells = new Map(next.cells.map(c => [c.key, c]));

for (const a of base.cells) {
  const b = nextCells.get(a.key);
  if (!b) continue;
  const rows = [];
  for (const [name, sa] of Object.entries(a.summary)) {
    const sb = b.summary[name];
    if (!sb) continue;
    const meta = info(name);
    if (!showAll && !meta.head) continue;
    const delta = sb.median - sa.median;
    const noise = Math.max(sa.iqr, sb.iqr, 0.03 * Math.abs(sa.median), FLOOR[meta.unit] ?? 1);
    const beyond = Math.abs(delta) > noise;
    const disjoint = sb.min > sa.max || sb.max < sa.min;
    const good = higherBetter(name) ? delta > 0 : delta < 0;
    let verdict = 'same';
    if (beyond && disjoint) verdict = good ? 'better' : 'worse';
    else if (beyond) verdict = 'maybe';
    counts[verdict]++;
    if (!showAll && verdict === 'same') continue;
    rows.push({ name, meta, sa, sb, delta, noise, verdict, mark: verdict === 'maybe' ? '?' : verdict === 'same' ? '' : '!' });
  }
  if (!rows.length) continue;
  console.log(`${cellTitle(a)}   machine CPU ${Math.min(...a.reps.map(r => r.env.cpuAvg)).toFixed(0)}-${Math.max(...a.reps.map(r => r.env.cpuAvg)).toFixed(0)}% / `
    + `${Math.min(...b.reps.map(r => r.env.cpuAvg)).toFixed(0)}-${Math.max(...b.reps.map(r => r.env.cpuAvg)).toFixed(0)}%`);
  const w = Math.max(...rows.map(r => r.meta.label.length));
  console.log(`  ${pad('metric', w, false)}  ${pad('base', 8)} ${pad('new', 8)} ${pad('change', 9)} ${pad('%', 7)} ${pad('noise', 7)}  verdict`);
  for (const r of rows) {
    const pct = r.sa.median ? `${(100 * r.delta / Math.abs(r.sa.median)).toFixed(0)}%` : '-';
    const sign = r.delta > 0 ? '+' : '';
    const text = `  ${pad(r.meta.label, w, false)}  ${pad(fmt(r.sa.median), 8)} ${pad(fmt(r.sb.median), 8)} ${pad(sign + fmt(r.delta), 9)} ${pad(pct, 7)} ${pad(fmt(r.noise), 7)}  ${r.verdict} ${r.mark}`;
    console.log(r.verdict === 'better' ? color.green(text) : r.verdict === 'worse' ? color.red(text) : color.dim(text));
  }
  console.log('');
}
console.log(`Summary over ${counts.better + counts.worse + counts.maybe + counts.same} metrics: ${counts.better} better, ${counts.worse} worse, ${counts.maybe} maybe, ${counts.same} within noise.`);
if (!showAll) console.log('Only changes beyond noise are listed. Add --all to see every metric.');
