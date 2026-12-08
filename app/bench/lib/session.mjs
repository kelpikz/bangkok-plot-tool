// Browser launch, page setup, and the CPU / memory snapshots.
import path from 'node:path';
import { chromium } from 'playwright-core';
import { connectBrowserCdp, freePort } from './cdp.mjs';
import { gpuMemory, processMemory } from './env.mjs';
import { installRouter, NETWORKS, ORIGIN } from './router.mjs';

export const EDGE = process.env.BENCH_EDGE || 'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe';
export const PAGE_URL = `${ORIGIN}/?perf=1&hud=0`;
export const VIEWPORT = { width: 1440, height: 900 };
export const sleep = ms => new Promise(resolve => setTimeout(resolve, ms));

export async function launch(options) {
  const port = await freePort();
  const args = [
    `--remote-debugging-port=${port}`,
    '--js-flags=--expose-gc',          // lets us run gc() before a memory reading
    '--renderer-process-limit=1',      // one renderer process, so process numbers are clear
    '--disable-background-timer-throttling', '--disable-renderer-backgrounding',
    '--disable-backgrounding-occluded-windows', '--hide-scrollbars', '--mute-audio',
  ];
  if (options.gpu === 'swiftshader') args.push('--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader');
  const browser = await chromium.launch({ executablePath: EDGE, headless: !options.headed, args });
  const cdp = await connectBrowserCdp(port);
  return {
    browser, cdp, version: browser.version(), options,
    close: async () => { cdp.close(); await browser.close(); },
  };
}

// Opens a clean page (new context: no cache, no storage) with the CPU and network profile.
export async function openPage(launched, { net = 'none', cpu = 1 }) {
  const { options } = launched;
  const context = await launched.browser.newContext({
    viewport: VIEWPORT, deviceScaleFactor: options.dpr ?? 1, serviceWorkers: 'block',
    locale: 'en-US', timezoneId: 'Asia/Bangkok',
  });
  const router = await installRouter(context, {
    distDir: path.resolve(options.dist), cacheDir: path.resolve(options.cache),
    mode: options.live ? 'live' : 'replay', strict: options.strict, network: net,
  });
  const page = await context.newPage();
  const session = await context.newCDPSession(page);
  await session.send('Performance.enable');
  if (cpu > 1) await session.send('Emulation.setCPUThrottlingRate', { rate: cpu });
  if (options.live && NETWORKS[net]) {
    await session.send('Network.enable');
    await session.send('Network.emulateNetworkConditions', {
      offline: false, latency: NETWORKS[net].rttMs,
      downloadThroughput: NETWORKS[net].bytesPerMs * 1000, uploadThroughput: 190000,
    });
  }
  const errors = [];
  page.on('pageerror', error => errors.push(`pageerror: ${error.message}`));
  page.on('console', message => { if (message.type() === 'error') errors.push(`console: ${message.text().slice(0, 200)}`); });

  const p = { page, context, session, router, errors, launched };
  p.snap = () => snap(p);
  p.close = () => context.close().catch(() => {});
  return p;
}

const SECOND = 1000;

// CPU counters now. Page numbers come from Performance.getMetrics (main thread, since the page opened).
// Process numbers come from SystemInfo.getProcessInfo (all threads of the process).
async function snap(p) {
  const [{ metrics }, processes] = await Promise.all([p.session.send('Performance.getMetrics'), p.launched.cdp.processInfo()]);
  const m = Object.fromEntries(metrics.map(x => [x.name, x.value]));
  const cpu = { renderer: 0, gpu: 0, browser: 0 };
  for (const proc of processes) {
    if (proc.type === 'renderer') cpu.renderer += proc.cpuTime;
    else if (proc.type === 'GPU') cpu.gpu += proc.cpuTime;
    else if (proc.type === 'browser') cpu.browser += proc.cpuTime;
  }
  return { wall: m.Timestamp, m, cpu, processes };
}

// Differences between two snapshots. Times in ms, cores = CPU seconds per wall second.
export function diffSnap(a, b) {
  const wall = b.wall - a.wall;
  const d = name => (b.m[name] - a.m[name]) * SECOND;
  return {
    wallMs: wall * SECOND,
    taskMs: d('TaskDuration'),
    scriptMs: d('ScriptDuration'),
    layoutMs: d('LayoutDuration') + d('RecalcStyleDuration'),
    busyPct: 100 * (b.m.TaskDuration - a.m.TaskDuration) / wall,
    rendererMs: (b.cpu.renderer - a.cpu.renderer) * SECOND,
    gpuMs: (b.cpu.gpu - a.cpu.gpu) * SECOND,
    browserMs: (b.cpu.browser - a.cpu.browser) * SECOND,
    rendererCores: (b.cpu.renderer - a.cpu.renderer) / wall,
    gpuCores: (b.cpu.gpu - a.cpu.gpu) / wall,
  };
}

export async function collectGarbage(p) {
  await p.page.evaluate(() => globalThis.gc?.());
  await Promise.all(p.page.workers().map(w => w.evaluate(() => globalThis.gc?.()).catch(() => {})));
  await p.session.send('HeapProfiler.collectGarbage').catch(() => {});
}

// JS heap of the page and of each worker, in MB. Runs gc() first so garbage does not count.
export async function readHeaps(p) {
  await collectGarbage(p);
  const { metrics } = await p.session.send('Performance.getMetrics');
  const page = metrics.find(m => m.name === 'JSHeapUsedSize').value / 1048576;
  const workers = await p.launched.cdp.workers();
  const sum = name => workers.filter(w => w.name === name).reduce((a, w) => a + w.usedMB, 0);
  return { heapPage: page, heapSearchWorker: sum('search'), heapMapWorkers: sum('maplibre') };
}

// Memory of the browser processes (private working set) and GPU memory. Slow: about 5 s.
export async function readProcessMemory(p) {
  const processes = await p.launched.cdp.processInfo();
  const pids = processes.map(x => x.id);
  const mem = processMemory(pids);
  const gpu = gpuMemory(pids);
  const byType = type => processes.filter(x => x.type === type).reduce((a, x) => a + (mem[x.id]?.privateMB ?? 0), 0);
  const out = {
    memRenderer: byType('renderer'),
    memGpuProcess: byType('GPU'),
    memBrowser: byType('browser'),
    memTotal: processes.reduce((a, x) => a + (mem[x.id]?.privateMB ?? 0), 0),
  };
  if (Object.keys(gpu).length) out.gpuVram = Object.values(gpu).reduce((a, x) => a + x, 0);
  return out;
}

export async function waitInteractive(p, timeout = 90000) {
  await p.page.waitForFunction(() => window.__perf?.tti(1000)?.settled, null, { timeout, polling: 200 });
}
