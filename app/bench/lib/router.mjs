// Serves dist/ from disk and serves remote files (OpenFreeMap) from a local cache.
// All of it runs inside page.route(). No server is started.
import crypto from 'node:crypto';
import fs from 'node:fs/promises';
import path from 'node:path';
import zlib from 'node:zlib';

export const ORIGIN = 'http://localhost:4173';

const TYPES = {
  '.html': 'text/html; charset=utf-8', '.js': 'text/javascript', '.mjs': 'text/javascript',
  '.css': 'text/css', '.json': 'application/json', '.woff2': 'font/woff2', '.txt': 'text/plain',
  '.bin': 'application/octet-stream', '.pmtiles': 'application/octet-stream', '.svg': 'image/svg+xml',
};
const COMPRESS = new Set(['.html', '.js', '.mjs', '.css', '.json', '.svg', '.txt']);

// Network profiles. Latency in ms, bandwidth in bytes per ms.
export const NETWORKS = {
  none: null,
  fast4g: { rttMs: 60, bytesPerMs: 1125 }, // 9 Mbit/s
};

// One shared pipe: a response cannot finish before the earlier ones on the pipe.
class Pipe {
  constructor(profile) { this.profile = profile; this.freeAt = 0; }
  async delay(bytes) {
    if (!this.profile) return;
    const now = performance.now();
    const start = Math.max(now + this.profile.rttMs, this.freeAt);
    const end = start + bytes / this.profile.bytesPerMs;
    this.freeAt = end;
    await new Promise(resolve => setTimeout(resolve, Math.max(0, end - now)));
  }
}

const fileCache = new Map(); // dist files, kept in memory so disk speed does not matter

async function readDistFile(file) {
  let entry = fileCache.get(file);
  if (!entry) {
    const body = await fs.readFile(file);
    const ext = path.extname(file);
    // Fetch.fulfillRequest does not decode Content-Encoding. So we send plain bytes.
    // The gzip size is what a real host would send. We use it for the network profile.
    const wireBytes = COMPRESS.has(ext) ? zlib.gzipSync(body, { level: 6 }).length : body.length;
    entry = { body, wireBytes, type: TYPES[ext] ?? 'application/octet-stream' };
    fileCache.set(file, entry);
  }
  return entry;
}

function cacheKey(url) {
  return crypto.createHash('sha1').update(url).digest('hex');
}

async function fetchRemote(url) {
  let lastError;
  for (let attempt = 0; attempt < 3; attempt++) {
    try {
      const response = await fetch(url, { signal: AbortSignal.timeout(20000) });
      const body = Buffer.from(await response.arrayBuffer());
      if (response.status >= 500) throw new Error(`HTTP ${response.status}`);
      const encoded = response.headers.get('content-encoding');
      const length = Number(response.headers.get('content-length'));
      // Wire size is what the network would carry. fetch() already unpacked the body.
      const wireBytes = encoded && length ? length : (encoded ? zlib.gzipSync(body).length : body.length);
      return {
        status: response.status,
        type: response.headers.get('content-type') ?? 'application/octet-stream',
        wireBytes,
        body,
      };
    } catch (error) {
      lastError = error;
      console.log(`  fetch retry ${attempt + 1}: ${url} ${error.message}`);
    }
  }
  throw lastError;
}

// options: { distDir, cacheDir, mode: 'replay' | 'live', strict, network }
// The result has setGate(promise): pois.bin waits for the promise. It keeps the lazy index from loading.
export async function installRouter(context, options) {
  const pipe = new Pipe(NETWORKS[options.network ?? 'none']);
  let gate;
  const stats = { requests: 0, wireBytes: 0, tiles: 0, misses: 0, missUrls: [], failures: [] };
  await fs.mkdir(options.cacheDir, { recursive: true });

  async function fulfill(route, { status, type, body, headers = {}, wireBytes }) {
    await pipe.delay(wireBytes ?? body.length);
    stats.requests++;
    stats.wireBytes += wireBytes ?? body.length;
    await route.fulfill({
      status, body, contentType: type,
      headers: { 'access-control-allow-origin': '*', 'access-control-allow-headers': '*', ...headers },
    }).catch(() => {}); // the page can close first
  }

  async function serveLocal(route, request, url) {
    let pathname = decodeURIComponent(url.pathname);
    if (pathname.endsWith('/')) pathname += 'index.html';
    const file = path.join(options.distDir, pathname);
    if (!file.startsWith(options.distDir)) return fulfill(route, { status: 403, type: 'text/plain', body: Buffer.from('no') });
    let stat;
    try { stat = await fs.stat(file); } catch { return fulfill(route, { status: 404, type: 'text/plain', body: Buffer.from('not found') }); }

    if (pathname.endsWith('/search/pois.bin') && gate) await gate;

    const range = request.headers().range;
    if (range) { // pmtiles needs HTTP 206
      const match = /bytes=(\d*)-(\d*)/.exec(range);
      const start = match[1] === '' ? Math.max(0, stat.size - Number(match[2])) : Number(match[1]);
      const end = match[1] === '' || match[2] === '' ? stat.size - 1 : Math.min(Number(match[2]), stat.size - 1);
      const handle = await fs.open(file, 'r');
      const body = Buffer.alloc(end - start + 1);
      await handle.read(body, 0, body.length, start);
      await handle.close();
      return fulfill(route, {
        status: 206, body, type: TYPES[path.extname(file)] ?? 'application/octet-stream',
        headers: { 'content-range': `bytes ${start}-${end}/${stat.size}`, 'accept-ranges': 'bytes' },
      });
    }
    const entry = await readDistFile(file);
    await fulfill(route, {
      status: 200, body: entry.body, type: entry.type,
      wireBytes: entry.wireBytes, headers: { 'accept-ranges': 'bytes' },
    });
  }

  async function serveRemote(route, request, url) {
    if (request.method() === 'OPTIONS') return fulfill(route, { status: 204, type: 'text/plain', body: Buffer.alloc(0) });
    if (request.method() !== 'GET') return route.abort().catch(() => {});
    const key = path.join(options.cacheDir, cacheKey(url.href));
    let entry;
    try {
      const meta = JSON.parse(await fs.readFile(`${key}.json`, 'utf8'));
      entry = { ...meta, body: await fs.readFile(`${key}.body`) };
    } catch (error) {
      if (error.code !== 'ENOENT') throw error;
    }
    if (!entry) {
      stats.misses++;
      stats.missUrls.push(url.href);
      if (options.strict) {
        stats.failures.push(url.href);
        return route.abort().catch(() => {});
      }
      try {
        entry = await fetchRemote(url.href);
      } catch (error) {
        stats.failures.push(`${url.href} ${error.message}`);
        return route.abort().catch(() => {});
      }
      const { body, ...meta } = entry;
      await fs.writeFile(`${key}.body`, body);
      await fs.writeFile(`${key}.json`, JSON.stringify({ url: url.href, ...meta }));
    }
    if (/\/\d+\/\d+\/\d+\.pbf$/.test(url.pathname)) stats.tiles++;
    await fulfill(route, entry);
  }

  await context.route(() => true, async route => {
    const request = route.request();
    const url = new URL(request.url());
    try {
      if (url.origin === ORIGIN) await serveLocal(route, request, url);
      else if (options.mode === 'live') { stats.requests++; await route.continue().catch(() => {}); }
      else if (url.protocol === 'http:' || url.protocol === 'https:') await serveRemote(route, request, url);
      else await route.continue().catch(() => {});
    } catch (error) {
      stats.failures.push(`${url.href} ${error.message}`);
      await route.abort().catch(() => {});
    }
  });
  return { stats, setGate: promise => { gate = promise; } };
}
