import { fmt, info } from './metrics.mjs';

const pad = (text, width, right = false) => (right ? String(text).padStart(width) : String(text).padEnd(width));

export function cellTitle(cell) {
  return `${cell.scenario}  [net ${cell.net}, cpu ${cell.cpu}x]`;
}

export function printResult(result, { full = false } = {}) {
  const { meta, env } = result;
  console.log(`\nRun ${meta.id}${meta.label ? ` (${meta.label})` : ''}   build ${meta.build.id}   ${meta.browser}   ${meta.mode}`);
  console.log(`Machine: ${meta.machine.cpu}, ${meta.machine.cores} threads, ${(meta.machine.totalMB / 1024).toFixed(0)} GB RAM`);
  console.log(`GPU renderer: ${meta.renderer}`);
  console.log(`Load before run: CPU ${env.before.cpuAvg.toFixed(0)}% (max ${env.before.cpuMax.toFixed(0)}%), free RAM ${(env.before.freeMB / 1024).toFixed(1)} GB`
    + (env.before.top?.length ? `; busiest: ${env.before.top.map(t => `${t.name} ${t.cores}`).join(', ')}` : ''));
  if (env.before.cpuAvg > 25) console.log('WARNING: the machine was busy before the run. Expect more noise.');

  for (const cell of result.cells) {
    if (!cell.summary || !Object.keys(cell.summary).length) { console.log(`\n${cellTitle(cell)}: no result (${cell.failures?.[0] ?? 'failed'})`); continue; }
    const loads = cell.reps.map(r => r.env.cpuAvg);
    console.log(`\n${cellTitle(cell)}   n=${cell.reps.length}   machine CPU ${Math.min(...loads).toFixed(0)}-${Math.max(...loads).toFixed(0)}%`
      + (cell.failures?.length ? `   FAILED reps: ${cell.failures.length}` : '')
      + (cell.summary.netMisses?.max > 0 ? '   (cache misses!)' : ''));
    const rows = Object.entries(cell.summary).filter(([name]) => full || info(name).head);
    const w = Math.max(...rows.map(([name]) => info(name).label.length));
    console.log(`  ${pad('metric', w)}  ${pad('unit', 5)} ${pad('median', 8, true)} ${pad('min', 8, true)} ${pad('max', 8, true)} ${pad('IQR', 8, true)}`);
    for (const [name, s] of rows) {
      const { label, unit } = info(name);
      console.log(`  ${pad(label, w)}  ${pad(unit, 5)} ${pad(fmt(s.median), 8, true)} ${pad(fmt(s.min), 8, true)} ${pad(fmt(s.max), 8, true)} ${pad(fmt(s.iqr), 8, true)}`);
    }
  }
}
