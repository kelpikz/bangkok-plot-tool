// Performance tools. They are off unless the URL has ?perf=1. See "Performance" in README.md.
// Add &hud=0 to hide the overlay (the bench runner does this).
import type { Map as MapLibreMap } from 'maplibre-gl';
import type { SearchStatus } from '../search/client';
import { startHud } from './hud';

const params = new URLSearchParams(location.search);
export const perfOn = params.has('perf');

export type LoafEntry = { start: number; dur: number; block: number; render: number; script: string };
export type SearchRecord = {
  id: number; q: string; keyAt: number; requestAt: number;
  responseAt?: number; renderAt?: number; paintedAt?: number;
  workerMs?: number; count?: number; lazy?: boolean;
};
type Recording = {
  frames: number[]; renders: number[]; latencies: number[];
  pending: number[]; batches: number[][]; on: boolean;
};

export type PerfApi = {
  marks: Record<string, number>;
  log: Array<[number, string]>;
  paint: { fcp?: number; lcp?: number; lcpTag?: string };
  longTasks: Array<[number, number]>;
  loaf: LoafEntry[];
  cls: number;
  errors: string[];
  searches: SearchRecord[];
  status?: SearchStatus;
  map?: MapLibreMap;
  tti(quietMs: number): { tti: number; settled: boolean } | null;
  startFrames(): void;
  stopFrames(): { frames: number[]; renders: number[]; latencies: number[] };
  waitIdle(timeoutMs: number): Promise<number>;
  hud: { fps: number; p95: number };
};

declare global {
  interface Window { __perf?: PerfApi }
}

// A mark with a start mark here also gets a performance.measure.
const spans: Record<string, string> = {
  'style:fetched': 'app:start',
  'map:style-load': 'style:fetched',
  'map:first-tile': 'map:style-load',
  'map:first-tile-frame': 'map:first-tile',
  'map:load': 'app:start',
  'map:idle-first': 'app:start',
  'core:ready': 'app:start',
  'lazy:ready': 'lazy:start',
};

const LOG_LIMIT = 5000;
const LIST_LIMIT = 2000;
const api: PerfApi | undefined = perfOn ? create() : undefined;
let recording: Recording | undefined;
let keyDown = 0;
let lastKeyAt = 0;
let lastStatus: SearchStatus | undefined;

function create(): PerfApi {
  const state: PerfApi = {
    marks: {}, log: [], paint: {}, longTasks: [], loaf: [], cls: 0, errors: [], searches: [],
    hud: { fps: 0, p95: 0 },
    tti: quietMs => {
      const ready = [state.marks['map:idle-first'], state.marks['core:ready']];
      if (ready[0] === undefined || ready[1] === undefined) return null;
      let t = Math.max(ready[0], ready[1]);
      for (const [start, dur] of state.longTasks) {
        if (start + dur <= t) continue;
        if (start > t + quietMs) break;
        t = start + dur;
      }
      return { tti: t, settled: performance.now() >= t + quietMs };
    },
    startFrames,
    stopFrames: () => {
      const r = recording;
      recording = undefined;
      if (!r) return { frames: [], renders: [], latencies: [] };
      r.on = false;
      return { frames: r.frames, renders: r.renders, latencies: r.latencies };
    },
    waitIdle: timeoutMs => new Promise(resolve => {
      const map = state.map;
      const start = performance.now();
      let quiet = 0;
      const check = () => {
        const now = performance.now();
        const idle = map && !map.isMoving() && map.loaded() && map.areTilesLoaded();
        quiet = idle ? quiet + 1 : 0;
        if (quiet >= 2 || now - start > timeoutMs) resolve(now - start);
        else requestAnimationFrame(check);
      };
      requestAnimationFrame(check);
    }),
  };
  window.__perf = state;
  perfMark('app:start');
  observe('paint', entries => {
    for (const e of entries) if (e.name === 'first-contentful-paint') state.paint.fcp = e.startTime;
  });
  observe('largest-contentful-paint', entries => {
    for (const e of entries) {
      state.paint.lcp = e.startTime;
      state.paint.lcpTag = (e as unknown as { element?: Element }).element?.tagName;
    }
  });
  observe('longtask', entries => {
    for (const e of entries) if (state.longTasks.length < LIST_LIMIT) state.longTasks.push([e.startTime, e.duration]);
  });
  observe('long-animation-frame', entries => {
    for (const e of entries) {
      if (state.loaf.length >= LIST_LIMIT) break;
      const frame = e as unknown as {
        blockingDuration: number; renderStart: number;
        scripts: Array<{ duration: number; invoker: string; invokerType: string; sourceURL: string; sourceFunctionName: string }>;
      };
      const top = frame.scripts.reduce((a, b) => (b.duration > (a?.duration ?? 0) ? b : a), undefined as (typeof frame.scripts)[number] | undefined);
      const file = top?.sourceURL.split('/').pop() ?? '';
      state.loaf.push({
        start: e.startTime, dur: e.duration, block: frame.blockingDuration, render: frame.renderStart,
        script: top ? `${top.invokerType} ${top.invoker} ${top.sourceFunctionName} ${file} ${Math.round(top.duration)}ms` : '',
      });
    }
  });
  observe('layout-shift', entries => {
    for (const e of entries) {
      const shift = e as unknown as { hadRecentInput: boolean; value: number };
      if (!shift.hadRecentInput) state.cls += shift.value;
    }
  });
  window.addEventListener('error', e => state.errors.push(`error: ${e.message}`));
  window.addEventListener('unhandledrejection', e => state.errors.push(`rejection: ${String(e.reason)}`));
  // Keystroke start for search timing. Thai text can arrive with no keydown, so use the input time too.
  addEventListener('keydown', e => { keyDown = e.timeStamp; }, true);
  addEventListener('input', e => {
    lastKeyAt = keyDown && e.timeStamp - keyDown < 200 ? keyDown : e.timeStamp;
    keyDown = 0;
  }, true);
  for (const type of ['pointermove', 'wheel']) {
    addEventListener(type, e => { if (recording?.on) recording.pending.push(e.timeStamp); }, { capture: true, passive: true });
  }
  if (params.get('hud') !== '0') addEventListener('DOMContentLoaded', () => startHud(state));
  return state;
}

function observe(type: string, handle: (entries: PerformanceEntryList) => void) {
  try {
    new PerformanceObserver(list => handle(list.getEntries())).observe({ type, buffered: true });
  } catch {
    // This browser does not know the entry type.
  }
}

function startFrames() {
  const r: Recording = { frames: [], renders: [], latencies: [], pending: [], batches: [], on: true };
  recording = r;
  const channel = new MessageChannel();
  // This message runs after the frame work ends. It is our "next frame" time for input.
  channel.port1.onmessage = () => {
    const end = performance.now();
    for (const t of r.batches.shift() ?? []) r.latencies.push(end - t);
  };
  const loop = (ts: number) => {
    if (!r.on) return;
    r.frames.push(ts);
    if (r.pending.length) {
      r.batches.push(r.pending);
      r.pending = [];
      channel.port2.postMessage(0);
    }
    requestAnimationFrame(loop);
  };
  requestAnimationFrame(loop);
}

export function perfMark(name: string, detail?: string) {
  if (!api) return;
  const t = performance.now();
  performance.mark(name, { startTime: t, detail });
  if (!(name in api.marks)) {
    api.marks[name] = t;
    const from = spans[name];
    if (from && from in api.marks) performance.measure(`perf:${name}`, from, name);
  }
  if (api.log.length < LOG_LIMIT) api.log.push([t, name]);
}

export function perfAttachMap(map: MapLibreMap) {
  if (!api) return;
  api.map = map;
  map.on('style.load', () => perfMark('map:style-load'));
  map.on('load', () => perfMark('map:load'));
  map.on('idle', () => perfMark(api.marks['map:idle-first'] === undefined ? 'map:idle-first' : 'map:idle'));
  map.on('movestart', () => perfMark('map:movestart'));
  map.on('moveend', () => perfMark('map:moveend'));
  map.on('error', e => api.errors.push(`map: ${e.error?.message ?? String(e.error)}`));
  let firstTile = false;
  map.on('sourcedata', e => {
    if (!firstTile && e.sourceDataType === 'content' && (e as { tile?: unknown }).tile) {
      firstTile = true;
      perfMark('map:first-tile');
    }
  });
  map.on('render', () => {
    if (firstTile && !api.marks['map:first-tile-frame']) perfMark('map:first-tile-frame');
    if (recording?.on) recording.renders.push(performance.now());
  });
}

export function perfStatus(status: SearchStatus) {
  if (!api) return;
  api.status = status;
  if (status.core === 'ready' && lastStatus?.core !== 'ready') perfMark('core:ready');
  if (status.lazy === 'loading' && lastStatus?.lazy !== 'loading') perfMark('lazy:start');
  if (status.lazy === 'ready' && lastStatus?.lazy !== 'ready') perfMark('lazy:ready');
  lastStatus = status;
}

export function perfSearchRequest(id: number, q: string) {
  if (!api) return;
  perfMark('search:request', q);
  if (api.searches.length < LIST_LIMIT) {
    api.searches.push({ id, q, keyAt: lastKeyAt, requestAt: performance.now() });
  }
}

export function perfSearchResponse(id: number, workerMs: number | undefined, lazy: boolean) {
  if (!api) return;
  perfMark('search:response');
  const record = api.searches.find(s => s.id === id);
  if (record) Object.assign(record, { responseAt: performance.now(), workerMs, lazy });
}

export function perfSearchRender(q: string, count: number) {
  if (!api) return;
  const record = api.searches.findLast(s => s.q === q && s.responseAt !== undefined && s.renderAt === undefined);
  if (!record) return;
  perfMark('search:render', q);
  record.renderAt = performance.now();
  record.count = count;
  // Paint time: after the next frame work ends.
  const channel = new MessageChannel();
  channel.port1.onmessage = () => { record.paintedAt = performance.now(); };
  requestAnimationFrame(() => channel.port2.postMessage(0));
}
