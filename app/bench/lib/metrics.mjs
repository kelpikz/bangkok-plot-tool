// Names, units and the headline list for each metric. "head" metrics go in the short table.
// Unknown metrics default to ms, lower is better.
const m = (label, unit = 'ms', head = false, higher = false) => ({ label, unit, head, higher });

export const METRICS = {
  // load
  ttfb: m('Time to first byte'), fcp: m('First contentful paint', 'ms', true), lcp: m('Largest contentful paint', 'ms', true),
  domLoaded: m('DOMContentLoaded'), windowLoad: m('Window load'),
  styleFetched: m('Style fetched'), styleLoad: m('Map style loaded'),
  mapFirstTile: m('Map first tile data'), mapFirstTileFrame: m('Map first frame with tiles', 'ms', true),
  mapLoad: m('Map load event', 'ms', true), mapIdle: m('Map first idle', 'ms', true), coreReady: m('Core index ready', 'ms', true),
  tti: m('Time to interactive', 'ms', true), tbt: m('Total blocking time (to TTI)', 'ms', true),
  longTasks: m('Long tasks', 'n', true), longTaskMax: m('Longest task', 'ms', true), cls: m('Layout shift', ''),
  cpuMain: m('CPU main thread', 'ms', true), cpuScript: m('CPU script'), cpuLayout: m('CPU layout+style'),
  cpuRenderer: m('CPU renderer process', 'ms', true), cpuGpu: m('CPU GPU process', 'ms', true), cpuBrowser: m('CPU browser process'),
  netRequests: m('Requests', 'n'), netTransfer: m('Transfer', 'MB', true), netTiles: m('Tiles requested', 'n'),
  netMisses: m('Cache misses', 'n'), pageErrors: m('Page errors', 'n'),
  heapPage: m('JS heap, page', 'MB', true), heapSearchWorker: m('JS heap, search worker', 'MB', true),
  heapMapWorkers: m('JS heap, map workers', 'MB', true),
  memRenderer: m('Memory, renderer', 'MB', true), memGpuProcess: m('Memory, GPU process', 'MB'),
  memBrowser: m('Memory, browser', 'MB'), memTotal: m('Memory, all processes', 'MB', true), gpuVram: m('GPU memory (dedicated)', 'MB', true),
  // movement
  frameP50: m('Frame p50'), frameP95: m('Frame p95', 'ms', true), frameP99: m('Frame p99', 'ms', true),
  frameMax: m('Frame max', 'ms', true), dropPct: m('Dropped frames', '%', true), fps: m('Frames per second', 'fps', true, true),
  longTaskMs: m('Long task total'), loafCount: m('Slow animation frames', 'n'), loafMax: m('Slowest animation frame'),
  loafBlockMax: m('Max blocking time in a frame'),
  mapRenders: m('Map renders', 'n'), mapFps: m('Map renders per second', 'fps', true, true), mapRenderGapMax: m('Longest gap between map renders'),
  moveMs: m('Movement time'), idleAfterMove: m('Idle after move end', 'ms', true), longTaskAfterMs: m('Long task time after move'),
  busyPct: m('Main thread busy', '%', true), rendererCores: m('Renderer CPU', 'cores', true), gpuCores: m('GPU process CPU', 'cores', true),
  inputP50: m('Input to frame p50'), inputP95: m('Input to frame p95', 'ms', true), inputMax: m('Input to frame max', 'ms', true),
  // search
  lazyLoad: m('Lazy index load (main thread view)', 'ms', true), lazyWorker: m('Lazy index load (worker)'),
  lazyFetch: m('Lazy index fetch+unpack'), lazyBuild: m('Lazy index build'),
  duringLazyKeyToRender: m('Typed during lazy load: key to render', 'ms', true), duringLazyWorkerWait: m('Typed during lazy load: worker round trip'),
};
for (const prefix of ['core', 'lazy']) {
  const who = prefix === 'core' ? 'core only' : 'lazy ready';
  Object.assign(METRICS, {
    [`${prefix}KeyToRenderP50`]: m(`Key to render p50, ${who}`, 'ms', true),
    [`${prefix}KeyToRenderP95`]: m(`Key to render p95, ${who}`, 'ms', true),
    [`${prefix}KeyToRenderMax`]: m(`Key to render max, ${who}`, 'ms', true),
    [`${prefix}RoundtripP50`]: m(`Worker round trip p50, ${who}`),
    [`${prefix}WorkerP50`]: m(`Worker query p50, ${who}`, 'ms', true),
    [`${prefix}WorkerMax`]: m(`Worker query max, ${who}`, 'ms', true),
    [`${prefix}RenderP50`]: m(`Render after response p50, ${who}`),
    [`${prefix}Empty`]: m(`Queries with no result, ${who}`, 'n'),
  });
}

export const info = name => METRICS[name] ?? { label: name, unit: 'ms', head: false, higher: false };

// Smallest change that can count as real, by unit.
export const FLOOR = { ms: 1, MB: 1, '%': 0.5, fps: 0.5, cores: 0.02, n: 0.5, '': 0.01 };

export function fmt(value, unit) {
  if (!Number.isFinite(value)) return '-';
  const abs = Math.abs(value);
  const digits = abs >= 100 ? 0 : abs >= 10 ? 1 : 2;
  return value.toFixed(digits);
}
