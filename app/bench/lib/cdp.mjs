// A small raw CDP client for the browser endpoint. Playwright cannot talk to worker targets,
// so we use this to read heap and CPU numbers from the search worker and the MapLibre workers.
import net from 'node:net';

export async function freePort() {
  return new Promise((resolve, reject) => {
    const server = net.createServer();
    server.once('error', reject);
    server.listen(0, '127.0.0.1', () => {
      const { port } = server.address();
      server.close(() => resolve(port));
    });
  });
}

export async function connectBrowserCdp(port) {
  let version;
  for (let i = 0; i < 50 && !version; i++) {
    try { version = await (await fetch(`http://127.0.0.1:${port}/json/version`)).json(); }
    catch { await new Promise(r => setTimeout(r, 100)); }
  }
  if (!version) throw new Error('Cannot reach the browser debug port');
  const ws = new WebSocket(version.webSocketDebuggerUrl);
  await new Promise((resolve, reject) => { ws.onopen = resolve; ws.onerror = reject; });
  let nextId = 0;
  const pending = new Map();
  ws.onmessage = event => {
    const message = JSON.parse(event.data);
    const waiter = pending.get(message.id);
    if (!waiter) return;
    pending.delete(message.id);
    if (message.error) waiter.reject(new Error(`${waiter.method}: ${message.error.message}`));
    else waiter.resolve(message.result);
  };
  const send = (method, params = {}, sessionId) => new Promise((resolve, reject) => {
    const id = ++nextId;
    pending.set(id, { resolve, reject, method });
    ws.send(JSON.stringify({ id, method, params, ...(sessionId ? { sessionId } : {}) }));
  });

  return {
    send,
    close: () => ws.close(),
    processInfo: async () => (await send('SystemInfo.getProcessInfo')).processInfo,
    // Heap and CPU of every dedicated worker. Name is "search" or "maplibre".
    async workers() {
      const { targetInfos } = await send('Target.getTargets');
      const out = [];
      for (const target of targetInfos.filter(t => t.type === 'worker' && !t.url.startsWith('chrome'))) {
        let sessionId;
        try {
          ({ sessionId } = await send('Target.attachToTarget', { targetId: target.targetId, flatten: true }));
          const heap = await send('Runtime.getHeapUsage', {}, sessionId);
          let taskMs;
          let scriptMs;
          try {
            await send('Performance.enable', {}, sessionId);
            const { metrics } = await send('Performance.getMetrics', {}, sessionId);
            const m = Object.fromEntries(metrics.map(x => [x.name, x.value]));
            taskMs = m.TaskDuration * 1000;
            scriptMs = m.ScriptDuration * 1000;
          } catch { /* this worker has no Performance domain */ }
          out.push({
            name: /maplibre/.test(target.url) ? 'maplibre' : 'search', url: target.url,
            usedMB: heap.usedSize / 1048576, totalMB: heap.totalSize / 1048576, taskMs, scriptMs,
          });
        } catch { /* the worker closed */ }
        finally {
          if (sessionId) await send('Target.detachFromTarget', { sessionId }).catch(() => {});
        }
      }
      return out;
    },
  };
}
