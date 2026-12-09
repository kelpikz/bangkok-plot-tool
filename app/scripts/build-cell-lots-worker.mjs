// Persistent worker process for build-cell-lots.mjs.
// Keeps the PMTiles handle + 16-tile decoded building cache + BMA parcels in memory across cells.
import { readFile, rm, writeFile } from 'node:fs/promises';
import { pathToFileURL } from 'node:url';
import { buildLots, loadLotsShared } from './build-lots.mjs';

const MARGIN = 0.001;
const r6 = value => Number(value.toFixed(6));
const boxOf = features => features.flatMap(f => f.geometry.coordinates[0]).reduce(([w, s, e, n], [x, y]) =>
  [Math.min(w, x), Math.min(s, y), Math.max(e, x), Math.max(n, y)], [Infinity, Infinity, -Infinity, -Infinity]);

async function buildCell(shared, root, key) {
  const dir = root + key;
  const start = Date.now();
  await rm(`${dir}/lots-done.json`, { force: true });
  const { features } = JSON.parse(await readFile(`${dir}/blocks.geojson`, 'utf8'));
  let stats = { blocks: 0, lots: 0, failed: 0, centreFallback: 0 };
  if (features.length) {
    const [w, s, e, n] = boxOf(features);
    const box = [w - MARGIN, s - MARGIN, e + MARGIN, n + MARGIN].map(r6);
    stats = await buildLots({ box, out: pathToFileURL(dir + '/'), only: null, shared, logGzip: false });
  } else {
    await writeFile(`${dir}/lots.json`, JSON.stringify({ lots: [] }));
  }
  const result = { key, ok: true, ...stats, seconds: Math.round((Date.now() - start) / 1000) };
  await writeFile(`${dir}/lots-done.json`, JSON.stringify(result));
  return result;
}

const shared = await loadLotsShared();
process.send({ type: 'ready' });

process.on('message', async msg => {
  if (msg.type === 'shutdown') {
    await shared.close();
    process.exit(0);
  }
  if (msg.type === 'cell') {
    try {
      const result = await buildCell(shared, msg.root, msg.key);
      process.send({ type: 'result', result });
    } catch (error) {
      process.send({ type: 'result', result: { key: msg.key, ok: false, reason: String(error) } });
    }
  }
});
