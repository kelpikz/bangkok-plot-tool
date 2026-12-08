(() => {
  const cache = new Map();
  const pending = new Map();
  const reads = [];

  window.receiveBangkokData = (key, payload) => pending.get(key)?.(payload);

  function load(key) {
    if (cache.has(key)) return cache.get(key);
    const request = new Promise((resolve, reject) => {
      const script = document.createElement('script');
      const cleanup = () => {
        pending.delete(key);
        script.remove();
      };
      pending.set(key, payload => {
        cleanup();
        const bytes = Uint8Array.fromBase64(payload);
        reads.push({key, gzipBytes: bytes.length});
        const stream = new Blob([bytes]).stream().pipeThrough(new DecompressionStream('gzip'));
        resolve(new Response(stream).json());
      });
      script.src = `data/${key}.js`;
      script.onload = script.onerror = () => {
        if (!pending.has(key)) return;
        cleanup();
        reject(new Error(`Could not read ${key}.`));
      };
      document.head.append(script);
    }).catch(error => {
      cache.delete(key);
      throw error;
    });
    cache.set(key, request);
    return request;
  }

  window.bangkokData = {load, reads};
})();
