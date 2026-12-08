import type { SearchResult, SearchStatus } from './client';

export type QueryRequest = { type: 'query'; id: number; q: string; limit: number };

export type QueryReply = { q: string; results: SearchResult[]; lazyIncluded: boolean; workerMs?: number };

export type WorkerRequest =
  | { type: 'init'; baseURL: string; perf?: boolean }
  | { type: 'loadLazy' }
  | QueryRequest;

export type WorkerReply =
  | { type: 'status'; status: SearchStatus }
  | { type: 'result'; id: number; reply: QueryReply };
