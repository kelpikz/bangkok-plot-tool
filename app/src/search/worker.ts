import type { SearchResult, SearchStatus } from './client';
import { loadPayload } from './load';
import type { QueryRequest, WorkerReply, WorkerRequest } from './protocol';
import { merge, readIndex, type IndexName, type SearchIndex } from './search';

let baseURL: string;
let perf = false;
let core: SearchIndex | undefined;
let pois: SearchIndex | undefined;
let pendingQuery: QueryRequest | undefined;
let status: SearchStatus = { core: 'loading', lazy: 'idle' };

function updateStatus(update: Partial<SearchStatus>) {
  status = { ...status, ...update };
  postMessage({ type: 'status', status } satisfies WorkerReply);
}

function respondToQuery({ id, q, limit }: QueryRequest) {
  const started = perf ? performance.now() : 0;
  const results = core ? merge(core, pois, q, Math.trunc(limit)) : [];
  const workerMs = perf ? performance.now() - started : undefined;
  const reply = {
    q,
    results: results.map(({ id, name, alias, kind, network, lon, lat, bbox }): SearchResult => {
      const label = kind.replaceAll('_', ' ');
      return {
        id,
        name,
        ...(alias ? { altName: alias } : {}),
        kindLabel: network ? `${network} station` : label.charAt(0).toUpperCase() + label.slice(1),
        lon,
        lat,
        ...(bbox ? { bbox } : {}),
      };
    }),
    lazyIncluded: core !== undefined && pois !== undefined,
    ...(workerMs === undefined ? {} : { workerMs }),
  };
  postMessage({ type: 'result', id, reply } satisfies WorkerReply);
}

async function loadCore() {
  try {
    const { index, loadMs, split } = await loadIndex('core');
    core = index;
    updateStatus({ core: 'ready', coreMs: loadMs, ...(split ? { coreSplitMs: split } : {}) });
  } catch (error) {
    updateStatus({ core: 'error', error: error instanceof Error ? error.message : String(error) });
  }
  if (pendingQuery) {
    respondToQuery(pendingQuery);
    pendingQuery = undefined;
  }
}

async function loadIndex(name: IndexName) {
  const started = performance.now();
  const payload = await loadPayload(baseURL, name);
  const unpacked = performance.now();
  const index = readIndex(payload, name);
  const done = performance.now();
  const split: [number, number] | undefined = perf ? [unpacked - started, done - unpacked] : undefined;
  return { index, loadMs: done - started, split };
}

async function loadLazy() {
  if (status.lazy !== 'idle') return;
  updateStatus({ lazy: 'loading' });
  try {
    const { index, loadMs, split } = await loadIndex('pois');
    pois = index;
    updateStatus({ lazy: 'ready', lazyMs: loadMs, ...(split ? { lazySplitMs: split } : {}) });
  } catch (error) {
    updateStatus({ lazy: 'error', error: error instanceof Error ? error.message : String(error) });
  }
}

globalThis.onmessage = (event: MessageEvent<WorkerRequest>) => {
  const message = event.data;
  switch (message.type) {
    case 'init':
      baseURL = message.baseURL;
      perf = message.perf === true;
      void loadCore();
      break;
    case 'loadLazy':
      void loadLazy();
      break;
    case 'query':
      if (status.core === 'loading') pendingQuery = message;
      else respondToQuery(message);
      break;
  }
};
