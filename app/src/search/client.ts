import { perfOn, perfSearchRequest, perfSearchResponse, perfStatus } from '../perf';
import type { QueryReply, WorkerReply, WorkerRequest } from './protocol';

export type SearchResult = {
  id: string;
  name: string;
  altName?: string;
  kindLabel: string;
  lon: number;
  lat: number;
  bbox?: [number, number, number, number];
};

export type SearchStatus = {
  core: 'loading' | 'ready' | 'error';
  lazy: 'idle' | 'loading' | 'ready' | 'error';
  coreMs?: number;
  lazyMs?: number;
  // Only set with ?perf=1: time to fetch and unpack the file, and time to build the index.
  coreSplitMs?: [number, number];
  lazySplitMs?: [number, number];
  error?: string;
};

export class SearchClient {
  private worker?: Worker;
  private status: SearchStatus = { core: 'loading', lazy: 'idle' };
  private listeners = new Set<(status: SearchStatus) => void>();
  private lazyRequested = false;
  private nextRequestId = 0;
  private pending?: { id: number; q: string; resolve: (reply: QueryReply) => void };

  constructor() {
    try {
      this.worker = new Worker(new URL('./worker.ts', import.meta.url), { type: 'module' });
      this.worker.onmessage = (event: MessageEvent<WorkerReply>) => {
        const message = event.data;
        if (message.type === 'status') {
          this.setStatus(message.status);
        } else if (this.pending?.id === message.id) {
          const { resolve } = this.pending;
          perfSearchResponse(message.id, message.reply.workerMs, message.reply.lazyIncluded);
          this.pending = undefined;
          resolve(message.reply);
        }
      };
      this.worker.onerror = event => this.failWorker(event.message || 'Search worker failed');
      this.worker.onmessageerror = () => this.failWorker('Cannot read the search worker response');
      this.worker.postMessage({ type: 'init', baseURL: import.meta.env.BASE_URL, perf: perfOn } satisfies WorkerRequest);
    } catch (error) {
      this.failWorker(error instanceof Error ? error.message : String(error));
    }
  }

  loadLazy(): void {
    if (this.lazyRequested || !this.worker) return;
    this.lazyRequested = true;
    this.worker.postMessage({ type: 'loadLazy' } satisfies WorkerRequest);
  }

  query(q: string, limit = 8): Promise<QueryReply> {
    this.resolvePendingEmpty();
    if (!this.worker) return Promise.resolve({ q, results: [], lazyIncluded: false });

    const id = ++this.nextRequestId;
    const { promise, resolve } = Promise.withResolvers<QueryReply>();
    this.pending = { id, q, resolve };
    perfSearchRequest(id, q);
    this.worker.postMessage({ type: 'query', id, q, limit } satisfies WorkerRequest);
    return promise;
  }

  onStatus(cb: (status: SearchStatus) => void): () => void {
    this.listeners.add(cb);
    cb(this.status);
    return () => { this.listeners.delete(cb); };
  }

  private setStatus(status: SearchStatus) {
    this.status = status;
    perfStatus(status);
    for (const listener of this.listeners) listener(status);
  }

  private resolvePendingEmpty() {
    if (!this.pending) return;
    const { q, resolve } = this.pending;
    this.pending = undefined;
    resolve({ q, results: [], lazyIncluded: false });
  }

  private failWorker(error: string) {
    this.worker?.terminate();
    this.worker = undefined;
    this.resolvePendingEmpty();
    this.setStatus({
      ...this.status,
      core: 'error',
      lazy: this.lazyRequested ? 'error' : 'idle',
      error,
    });
  }
}
