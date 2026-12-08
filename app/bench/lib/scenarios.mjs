// The three scenario groups: load, movement, search.
// Each one returns { <scenario name>: { metrics: {name: number}, raw: {...} } } for one repetition.
import { quantile } from './stats.mjs';
import {
  collectGarbage, diffSnap, openPage, PAGE_URL, readHeaps, readProcessMemory, sleep, waitInteractive,
} from './session.mjs';

// The 20 queries from pocs/poc-a2-search/REPORT.md, "Search comparison".
export const QUERIES = [
  'Siam Paragon', 'สยามพารากอน', 'Wat Arun', 'วัดอรุณ', 'Silom', 'สีลม', 'MahaNakhon', 'Chatuchak',
  'จตุจักร', 'Sukhumvit Soi 11', 'Lumphini Park', 'สวนลุมพินี', 'BTS Asok', 'ICONSIAM', 'Central World',
  'Chulalongkorn University', 'Khao San Road', 'ถนนข้าวสาร', 'Grand Palace', 'Suvarnabhumi',
];

const VSYNC = 1000 / 60;
const VIEWS = {
  z12: { center: [100.516, 13.746], zoom: 12 },
  z16: { center: [100.5605, 13.737], zoom: 16 }, // Asok / Sukhumvit: dense buildings
};
const FLY_TO = { z12: { center: [100.5605, 13.737], zoom: 16 }, z16: { center: [100.4889, 13.7436], zoom: 16 } };

const inWindow = (list, t0, t1) => list.filter(([start, dur]) => start + dur > t0 && start < t1);

// ---------------------------------------------------------------- load

export async function loadScenario(launched, profile, { deep }) {
  const p = await openPage(launched, profile);
  try {
    const before = await p.snap();
    await p.page.goto(PAGE_URL, { waitUntil: 'commit' });
    await waitInteractive(p);
    const data = await p.page.evaluate(() => {
      const perf = window.__perf;
      const nav = performance.getEntriesByType('navigation')[0];
      return {
        marks: perf.marks, paint: perf.paint, longTasks: perf.longTasks, loaf: perf.loaf, cls: perf.cls,
        errors: perf.errors, status: perf.status, tti: perf.tti(1000).tti,
        nav: { ttfb: nav.responseStart, dcl: nav.domContentLoadedEventEnd, load: nav.loadEventEnd },
      };
    });
    const after = await p.snap();
    const cost = diffSnap(before, after);
    const { marks, paint, tti } = data;
    const early = data.longTasks.filter(([start]) => start < tti);
    const metrics = {
      ttfb: data.nav.ttfb, fcp: paint.fcp, lcp: paint.lcp, domLoaded: data.nav.dcl, windowLoad: data.nav.load,
      styleFetched: marks['style:fetched'], styleLoad: marks['map:style-load'],
      mapFirstTile: marks['map:first-tile'], mapFirstTileFrame: marks['map:first-tile-frame'],
      mapLoad: marks['map:load'], mapIdle: marks['map:idle-first'], coreReady: marks['core:ready'], tti,
      tbt: early.filter(([start]) => start >= (paint.fcp ?? 0)).reduce((a, [, dur]) => a + Math.max(0, dur - 50), 0),
      longTasks: early.length, longTaskMax: Math.max(0, ...early.map(t => t[1])),
      cls: data.cls,
      cpuMain: cost.taskMs, cpuScript: cost.scriptMs, cpuLayout: cost.layoutMs,
      cpuRenderer: cost.rendererMs, cpuGpu: cost.gpuMs, cpuBrowser: cost.browserMs,
      netRequests: p.router.stats.requests, netTransfer: p.router.stats.wireBytes / 1048576, netTiles: p.router.stats.tiles,
      netMisses: p.router.stats.misses, pageErrors: p.errors.length + data.errors.length,
    };
    Object.assign(metrics, await readHeaps(p));
    if (deep) Object.assign(metrics, await readProcessMemory(p));
    return {
      load: {
        metrics,
        raw: {
          marks, paint, status: data.status, longTasks: early.slice(0, 30),
          loaf: [...data.loaf].sort((a, b) => b.dur - a.dur).slice(0, 5),
          errors: [...p.errors, ...data.errors].slice(0, 10), missUrls: p.router.stats.missUrls.slice(0, 10),
        },
      },
    };
  } finally {
    await p.close();
  }
}

// ---------------------------------------------------------------- movement

function frameMetrics(stamps, t0, t1) {
  const f = stamps.filter(t => t >= t0 && t <= t1);
  const d = f.slice(1).map((t, i) => t - f[i]);
  if (d.length < 5) return {};
  const vsyncs = d.map(x => Math.max(1, Math.round(x / VSYNC)));
  const total = vsyncs.reduce((a, b) => a + b, 0);
  return {
    frameP50: quantile(d, 0.5), frameP95: quantile(d, 0.95), frameP99: quantile(d, 0.99), frameMax: Math.max(...d),
    dropPct: 100 * (total - vsyncs.length) / total, fps: 1000 * d.length / (f.at(-1) - f[0]),
  };
}

const sleepUntil = t => sleep(Math.max(0, t - performance.now()));

// Mouse drag: the path goes at 1000 px/s, with pointer moves at 60 Hz. Then it holds still, so no inertia.
const DRAG_PATH = [[-600, 0, 600], [0, -300, 300], [-600, 0, 600], [0, 300, 300]]; // dx, dy, ms
async function dragAction(page) {
  const start = { x: 1300, y: 650 };
  const total = DRAG_PATH.reduce((a, s) => a + s[2], 0);
  const at = elapsed => {
    let x = start.x;
    let y = start.y;
    let left = elapsed;
    for (const [dx, dy, ms] of DRAG_PATH) {
      const part = Math.min(1, left / ms);
      x += dx * part;
      y += dy * part;
      left -= ms;
      if (left <= 0) break;
    }
    return { x, y };
  };
  await page.mouse.move(start.x, start.y);
  await page.mouse.down();
  const sent = [];
  const t0 = performance.now();
  for (let i = 1; ; i++) {
    const elapsed = Math.min(i * VSYNC, total);
    await sleepUntil(t0 + i * VSYNC);
    const { x, y } = at(elapsed);
    sent.push(page.mouse.move(x, y)); // not awaited: input queues like real hardware input
    if (elapsed >= total) break;
  }
  await sleep(200);
  sent.push(page.mouse.up());
  await Promise.all(sent);
  return { inputs: sent.length };
}

// Wheel: 10 notches in, a pause, 10 notches out. About 25 notches per second.
async function wheelAction(page) {
  await page.mouse.move(720, 450);
  const sent = [];
  for (const direction of [-1, 1]) {
    const t0 = performance.now();
    for (let i = 0; i < 10; i++) {
      await sleepUntil(t0 + i * 40);
      sent.push(page.mouse.wheel(0, direction * 100));
    }
    await Promise.all(sent);
    await sleep(400);
  }
  return { inputs: sent.length };
}

async function settle(p) {
  await p.page.evaluate(() => window.__perf.waitIdle(30000));
  await sleep(400);
  await p.page.evaluate(() => window.__perf.waitIdle(30000));
}

async function measureMovement(p, kind, level) {
  const view = VIEWS[level];
  await p.page.evaluate(v => window.__perf.map.jumpTo({ center: v.center, zoom: v.zoom }), view);
  await settle(p);
  await collectGarbage(p);
  await sleep(300);

  // Track the zoom range and start centre, to check that the input really moved the map.
  await p.page.evaluate(() => {
    const map = window.__perf.map;
    const track = { min: map.getZoom(), max: map.getZoom(), start: map.getCenter().toArray() };
    track.handler = () => { track.min = Math.min(track.min, map.getZoom()); track.max = Math.max(track.max, map.getZoom()); };
    map.on('move', track.handler);
    window.__track = track;
  });
  const a = await p.snap();
  await p.page.evaluate(() => window.__perf.startFrames());
  const t0 = await p.page.evaluate(() => performance.now());
  let inputs = 0;
  let tEnd;
  if (kind === 'fly') {
    tEnd = await p.page.evaluate(async ({ to, duration }) => {
      const map = window.__perf.map;
      const done = new Promise(resolve => map.once('moveend', resolve));
      map.flyTo({ center: to.center, zoom: to.zoom, duration, essential: true });
      await done;
      return performance.now();
    }, { to: FLY_TO[level], duration: 3000 });
  } else {
    ({ inputs } = await (kind === 'drag' ? dragAction(p.page) : wheelAction(p.page)));
    tEnd = await p.page.evaluate(async () => {
      const map = window.__perf.map;
      await new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve)));
      while (map.isMoving()) await new Promise(resolve => requestAnimationFrame(resolve));
      return performance.now();
    });
  }
  const b = await p.snap();
  const idleMs = await p.page.evaluate(() => window.__perf.waitIdle(30000));
  await sleep(100);
  const rec = await p.page.evaluate(() => {
    const r = window.__perf.stopFrames();
    const track = window.__track;
    window.__perf.map.off('move', track.handler);
    const end = window.__perf.map.getCenter().toArray();
    return { ...r, zoomMin: track.min, zoomMax: track.max, shift: Math.hypot(end[0] - track.start[0], end[1] - track.start[1]), longTasks: window.__perf.longTasks, loaf: window.__perf.loaf, zoom: window.__perf.map.getZoom(), errors: window.__perf.errors };
  });

  if (kind === 'drag' && rec.shift < 1e-5) throw new Error(`drag-${level}: the mouse drag did not move the map`);
  if (kind === 'wheel' && rec.zoomMax - rec.zoomMin < 0.5) throw new Error(`wheel-${level}: the wheel did not zoom the map`);
  const cost = diffSnap(a, b);
  const tasks = inWindow(rec.longTasks, t0, tEnd);
  const after = inWindow(rec.longTasks, tEnd, tEnd + idleMs);
  const loaf = rec.loaf.filter(e => e.start + e.dur > t0 && e.start < tEnd);
  const renders = rec.renders.filter(t => t >= t0 && t <= tEnd);
  const gaps = renders.slice(1).map((t, i) => t - renders[i]);
  const metrics = {
    ...frameMetrics(rec.frames, t0, tEnd),
    longTasks: tasks.length, longTaskMs: tasks.reduce((s, t) => s + t[1], 0), longTaskMax: Math.max(0, ...tasks.map(t => t[1])),
    loafCount: loaf.length, loafMax: Math.max(0, ...loaf.map(e => e.dur)), loafBlockMax: Math.max(0, ...loaf.map(e => e.block)),
    mapRenders: renders.length, mapFps: renders.length ? 1000 * renders.length / (tEnd - t0) : 0,
    mapRenderGapMax: gaps.length ? Math.max(...gaps) : undefined,
    moveMs: tEnd - t0, idleAfterMove: idleMs, longTaskAfterMs: after.reduce((s, t) => s + t[1], 0),
    busyPct: cost.busyPct, cpuMain: cost.taskMs, cpuScript: cost.scriptMs, cpuLayout: cost.layoutMs,
    rendererCores: cost.rendererCores, gpuCores: cost.gpuCores, netMisses: p.router.stats.misses,
  };
  if (rec.latencies.length) {
    Object.assign(metrics, {
      inputP50: quantile(rec.latencies, 0.5), inputP95: quantile(rec.latencies, 0.95), inputMax: Math.max(...rec.latencies),
    });
  }
  return {
    metrics,
    raw: {
      inputs, inputsMeasured: rec.latencies.length, zoomAfter: rec.zoom, zoomRange: [rec.zoomMin, rec.zoomMax], centerShiftDeg: rec.shift, errors: rec.errors.slice(0, 5),
      slowFrames: loaf.sort((x, y) => y.dur - x.dur).slice(0, 5), longTasks: tasks.slice(0, 20),
    },
  };
}

export async function movementScenario(launched, profile, { deep, trace }) {
  const p = await openPage(launched, profile);
  const out = {};
  try {
    await p.page.goto(PAGE_URL, { waitUntil: 'commit' });
    await waitInteractive(p);
    if (trace) {
      await launched.browser.startTracing(p.page, {
        path: trace, screenshots: false,
        categories: ['devtools.timeline', 'disabled-by-default-devtools.timeline', 'v8.execute', 'blink.user_timing', 'loading', 'gpu'],
      });
    }
    for (const level of ['z12', 'z16']) {
      for (const kind of ['drag', 'wheel', 'fly']) {
        out[`${kind}-${level}`] = await measureMovement(p, kind, level);
      }
    }
    if (trace) await launched.browser.stopTracing();
    // Memory after all movement: shows growth.
    const heaps = await readHeaps(p);
    const metrics = { ...heaps, netMisses: p.router.stats.misses, pageErrors: p.errors.length };
    if (deep) Object.assign(metrics, await readProcessMemory(p));
    out['after-movement'] = { metrics, raw: { errors: p.errors.slice(0, 10), missUrls: p.router.stats.missUrls.slice(0, 10) } };
    return out;
  } finally {
    await p.close();
  }
}

// ---------------------------------------------------------------- search

const INPUT = 'input[role="combobox"]';

// Types one query like a fast typist and waits until the results are painted.
async function typeQuery(p, q) {
  const input = p.page.locator(INPUT);
  await input.fill('');
  await sleep(150);
  await input.pressSequentially(q, { delay: 25 });
  await p.page.waitForFunction(text => {
    const record = window.__perf.searches.findLast(s => s.q === text);
    return record?.paintedAt !== undefined;
  }, q, { timeout: 60000, polling: 20 });
  const r = await p.page.evaluate(text => window.__perf.searches.findLast(s => s.q === text), q);
  return {
    q, total: r.paintedAt - r.keyAt, debounce: r.requestAt - r.keyAt, roundtrip: r.responseAt - r.requestAt,
    worker: r.workerMs, render: r.paintedAt - r.responseAt, count: r.count, lazy: r.lazy,
  };
}

function searchMetrics(prefix, runs) {
  const col = name => runs.map(r => r[name]).filter(Number.isFinite);
  return {
    [`${prefix}KeyToRenderP50`]: quantile(col('total'), 0.5),
    [`${prefix}KeyToRenderP95`]: quantile(col('total'), 0.95),
    [`${prefix}KeyToRenderMax`]: Math.max(...col('total')),
    [`${prefix}RoundtripP50`]: quantile(col('roundtrip'), 0.5),
    [`${prefix}WorkerP50`]: quantile(col('worker'), 0.5),
    [`${prefix}WorkerMax`]: Math.max(...col('worker')),
    [`${prefix}RenderP50`]: quantile(col('render'), 0.5),
    [`${prefix}Empty`]: runs.filter(r => !r.count).length,
  };
}

async function searchPage(launched, profile, { gated }) {
  const p = await openPage(launched, profile);
  let release;
  if (gated) {
    const gate = new Promise(resolve => { release = resolve; });
    p.router.setGate(gate);
  }
  await p.page.goto(PAGE_URL, { waitUntil: 'commit' });
  await waitInteractive(p);
  p.release = release;
  return p;
}

// Core index only. pois.bin is held back, so the lazy index never arrives.
export async function searchCoreScenario(launched, profile) {
  const p = await searchPage(launched, profile, { gated: true });
  try {
    await p.page.locator(INPUT).click();
    const runs = [];
    for (const q of QUERIES) runs.push(await typeQuery(p, q));
    return { 'search-core': { metrics: searchMetrics('core', runs), raw: { runs, lazyIncluded: runs.some(r => r.lazy) } } };
  } finally {
    p.release?.();
    await p.close();
  }
}

// Lazy index: type at once after focus, wait for the index, then run the 20 queries.
export async function searchLazyScenario(launched, profile, { deep }) {
  const p = await searchPage(launched, profile, { gated: false });
  try {
    await p.page.locator(INPUT).click(); // focus starts the lazy load
    const during = await typeQuery(p, QUERIES[0]); // this query waits for the worker if it is busy
    await p.page.waitForFunction(() => window.__perf.marks['lazy:ready'] !== undefined, null, { timeout: 120000, polling: 100 });
    const info = await p.page.evaluate(() => ({ marks: window.__perf.marks, status: window.__perf.status }));
    await sleep(1000);
    const runs = [];
    for (const q of QUERIES) runs.push(await typeQuery(p, q));
    const split = info.status.lazySplitMs ?? [];
    const metrics = {
      lazyLoad: info.marks['lazy:ready'] - info.marks['lazy:start'], lazyWorker: info.status.lazyMs,
      lazyFetch: split[0], lazyBuild: split[1],
      duringLazyKeyToRender: during.total, duringLazyWorkerWait: during.roundtrip,
      ...searchMetrics('lazy', runs),
    };
    Object.assign(metrics, await readHeaps(p));
    if (deep) Object.assign(metrics, await readProcessMemory(p));
    return {
      'search-lazy': {
        metrics,
        raw: { during, runs, lazyIncluded: runs.every(r => r.lazy), status: info.status, errors: p.errors.slice(0, 10) },
      },
    };
  } finally {
    await p.close();
  }
}

export const GROUPS = {
  load: (launched, profile, opts) => loadScenario(launched, profile, opts),
  movement: (launched, profile, opts) => movementScenario(launched, profile, opts),
  search: async (launched, profile, opts) => ({
    ...await searchCoreScenario(launched, profile, opts),
    ...await searchLazyScenario(launched, profile, opts),
  }),
};

// ---------------------------------------------------------------- helpers for the runner

export async function rendererInfo(launched) {
  const p = await openPage(launched, {});
  try {
    await p.page.goto(PAGE_URL, { waitUntil: 'commit' });
    await p.page.waitForFunction(() => window.__perf?.map, null, { timeout: 30000 });
    return await p.page.evaluate(() => {
      const gl = window.__perf.map.getCanvas().getContext('webgl2');
      const info = gl.getExtension('WEBGL_debug_renderer_info');
      return gl.getParameter(info ? info.UNMASKED_RENDERER_WEBGL : gl.RENDERER);
    });
  } finally {
    await p.close();
  }
}

// Record mode: visit a grid of views so the cache holds the tiles the scenarios can ask for.
export async function recordSweep(launched, log) {
  const p = await openPage(launched, {});
  try {
    await p.page.goto(PAGE_URL, { waitUntil: 'commit' });
    await waitInteractive(p);
    const centers = [VIEWS.z12.center, VIEWS.z16.center, FLY_TO.z16.center];
    for (const center of centers) {
      for (const zoom of [11, 12, 14, 16]) {
        const span = 360 * 1440 / (512 * 2 ** zoom);
        for (const [dx, dy] of [[0, 0], [-1, 0], [1, 0], [0, -1], [0, 1]]) {
          await p.page.evaluate(v => window.__perf.map.jumpTo(v), { center: [center[0] + dx * span, center[1] + dy * span * 0.65], zoom });
          await p.page.evaluate(() => window.__perf.waitIdle(30000));
        }
      }
      log(`  swept ${center.join(', ')}`);
    }
    return p.router.stats;
  } finally {
    await p.close();
  }
}
