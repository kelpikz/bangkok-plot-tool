// Machine load. The owner's PC often runs other agents, so we record load for every repetition.
import { execFileSync } from 'node:child_process';
import os from 'node:os';

function cpuTimes() {
  let idle = 0;
  let total = 0;
  for (const { times } of os.cpus()) {
    idle += times.idle;
    total += times.user + times.nice + times.sys + times.idle + times.irq;
  }
  return { idle, total };
}

export function powershell(script, timeout = 15000) {
  return execFileSync('powershell', ['-NoProfile', '-NonInteractive', '-Command', script],
    { encoding: 'utf8', timeout, windowsHide: true });
}

// Samples whole-machine CPU use and free RAM every second.
export function startSampler(intervalMs = 1000) {
  const samples = [];
  let prev = cpuTimes();
  const timer = setInterval(() => {
    const cur = cpuTimes();
    const total = cur.total - prev.total;
    const cpu = total > 0 ? 100 * (1 - (cur.idle - prev.idle) / total) : 0;
    samples.push({ t: Date.now(), cpu, freeMB: os.freemem() / 1048576 });
    prev = cur;
  }, intervalMs);
  timer.unref();
  return {
    samples,
    stop: () => clearInterval(timer),
    // Stats for the samples taken between two Date.now() values.
    window(from, to) {
      const s = samples.filter(x => x.t >= from && x.t <= to);
      if (!s.length) return { cpuAvg: NaN, cpuMax: NaN, freeMinMB: NaN };
      return {
        cpuAvg: s.reduce((a, x) => a + x.cpu, 0) / s.length,
        cpuMax: Math.max(...s.map(x => x.cpu)),
        freeMinMB: Math.min(...s.map(x => x.freeMB)),
      };
    },
  };
}

// Before the run: measure the load for a few seconds and name the busiest processes.
export async function preflight(seconds = 4) {
  const snapshot = () => JSON.parse(powershell(
    'Get-Process | Where-Object { $_.CPU -gt 0 } | Select-Object Id,ProcessName,CPU | ConvertTo-Json -Compress')) ;
  const before = snapshot();
  const sampler = startSampler(500);
  await new Promise(resolve => setTimeout(resolve, seconds * 1000));
  sampler.stop();
  const after = snapshot();
  const was = new Map(before.map(p => [p.Id, p.CPU]));
  const byName = new Map();
  for (const p of after) {
    const delta = p.CPU - (was.get(p.Id) ?? p.CPU);
    if (delta > 0) byName.set(p.ProcessName, (byName.get(p.ProcessName) ?? 0) + delta);
  }
  // CPU seconds used per second = busy logical cores.
  const top = [...byName].sort((a, b) => b[1] - a[1]).slice(0, 5)
    .map(([name, cpuSec]) => ({ name, cores: +(cpuSec / seconds).toFixed(2) }));
  const s = sampler.samples;
  return {
    cpuAvg: s.reduce((a, x) => a + x.cpu, 0) / (s.length || 1),
    cpuMax: Math.max(0, ...s.map(x => x.cpu)),
    freeMB: os.freemem() / 1048576,
    totalMB: os.totalmem() / 1048576,
    top,
  };
}

// Memory of OS processes, by pid. Private working set is the number Task Manager shows as "Memory".
export function processMemory(pids) {
  if (!pids.length) return {};
  const list = pids.join(',');
  const out = {};
  try {
    const rows = JSON.parse(powershell(
      `$r = Get-CimInstance Win32_PerfFormattedData_PerfProc_Process -Filter "${pids.map(p => `IDProcess=${p}`).join(' OR ')}" | ` +
      'Select-Object IDProcess,WorkingSetPrivate,WorkingSet | ConvertTo-Json -Compress; if ($r) { $r } else { "[]" }'));
    for (const row of [].concat(rows)) out[row.IDProcess] = { privateMB: row.WorkingSetPrivate / 1048576, workingSetMB: row.WorkingSet / 1048576 };
  } catch {
    try {
      const rows = JSON.parse(powershell(`Get-Process -Id ${list} | Select-Object Id,WorkingSet64,PrivateMemorySize64 | ConvertTo-Json -Compress`));
      for (const row of [].concat(rows)) out[row.Id] = { privateMB: row.PrivateMemorySize64 / 1048576, workingSetMB: row.WorkingSet64 / 1048576 };
    } catch { /* memory stays empty */ }
  }
  return out;
}

// Dedicated GPU memory per process (Windows GPU counters). Returns {} when the counters are missing.
export function gpuMemory(pids) {
  try {
    const rows = JSON.parse(powershell(
      "(Get-Counter '\\GPU Process Memory(*)\\Dedicated Usage' -ErrorAction Stop).CounterSamples | " +
      'Select-Object InstanceName,CookedValue | ConvertTo-Json -Compress', 20000));
    const out = {};
    for (const row of [].concat(rows)) {
      const pid = Number(/pid_(\d+)/.exec(row.InstanceName)?.[1]);
      if (pids.includes(pid)) out[pid] = (out[pid] ?? 0) + row.CookedValue / 1048576;
    }
    return out;
  } catch {
    return {};
  }
}
