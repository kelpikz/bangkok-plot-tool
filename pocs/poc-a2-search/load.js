(() => {
  const root = document.currentScript.src;
  const pending = new Map();
  globalThis.BangkokIndexPayload = (name, encoded) => pending.get(name)?.decode(encoded);

  function load(name) {
    if (pending.has(name)) return pending.get(name).promise;
    const script = document.createElement('script');
    const started = performance.now();
    const {promise, resolve, reject} = Promise.withResolvers();
    const fail = error => {
      pending.delete(name);
      script.remove();
      reject(error);
    };
    pending.set(name, {promise, async decode(encoded) {
      try {
        const compressed = Uint8Array.fromBase64(encoded);
        const stream = new Blob([compressed]).stream().pipeThrough(new DecompressionStream('gzip'));
        const text = await new Response(stream).text();
        const index = BangkokSearch.readIndex(JSON.parse(text));
        const loadMs = performance.now() - started;
        script.remove();
        resolve({index, loadMs});
      } catch (error) {
        fail(error);
      }
    }});
    script.src = new URL(`data/index/${name}.js`, root);
    script.onerror = () => fail(new Error(`Cannot read ${name}.js`));
    document.head.append(script);
    return promise;
  }

  globalThis.loadBangkokIndex = load;
})();
