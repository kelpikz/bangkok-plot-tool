import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import os from 'node:os';
import {gzipSync} from 'node:zlib';
import {chromium} from '../../poc-a-maplibre-open/data/tools/node_modules/playwright-core/index.mjs';

const queries = ['Siam Paragon', 'สยามพารากอน', 'Wat Arun', 'วัดอรุณ', 'Silom', 'สีลม', 'MahaNakhon',
  'Chatuchak', 'จตุจักร', 'Sukhumvit Soi 11', 'Lumphini Park', 'สวนลุมพินี', 'BTS Asok', 'ICONSIAM',
  'Central World', 'Chulalongkorn University', 'Khao San Road', 'ถนนข้าวสาร', 'Grand Palace', 'Suvarnabhumi'];
const output = new URL('../data/', import.meta.url);
const browser = await chromium.launch({
  executablePath: process.env.POC_CHROMIUM || 'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe',
  args: ['--no-proxy-server', '--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader',
    '--disable-gpu-shader-disk-cache']
});
const benchURL = new URL('bench.html', import.meta.url).href;
const oldData = new URL('../../poc-a-maplibre-open/data/search-data.js', import.meta.url);
const fileBytes = await fs.readFile(oldData);
const measurements = {browser: browser.version(), cpu: os.cpus()[0].model, platform: os.platform(), warmRuns: 20};

async function benchmark(page, engine) {
  return page.evaluate(({engine, queries}) => {
    const run = engine === 'old' ? query => oldIndex.search(query, 3) :
      query => BangkokSearch.merge(coreIndex, engine === 'full' ? poiIndex : null, query, 3);
    const percentile = (sorted, p) => sorted[Math.ceil(sorted.length * p) - 1];
    const summary = times => {
      const sorted = times.toSorted((a, b) => a - b);
      return {median: (sorted[Math.floor((sorted.length - 1) / 2)] + sorted[Math.ceil((sorted.length - 1) / 2)]) / 2,
        p95: percentile(sorted, 0.95)};
    };
    for (let i = 0; i < 3; i++) queries.forEach(run);
    const samples = queries.map(() => []);
    for (let i = 0; i < 20; i++) {
      queries.forEach((query, index) => {
        const start = performance.now();
        run(query);
        samples[index].push(performance.now() - start);
      });
    }
    return {overallMs: summary(samples.flat()), queries: queries.map((query, i) => ({
      query, results: run(query), samplesMs: samples[i], ...summary(samples[i])
    }))};
  }, {engine, queries});
}

try {
  const old = await browser.newPage();
  await old.goto(benchURL);
  const baseline = await old.evaluate(async urls => {
    const script = url => new Promise((resolve, reject) => {
      const node = document.createElement('script');
      node.src = url;
      node.onload = resolve;
      node.onerror = reject;
      document.head.append(node);
    });
    await script(urls.mini);
    await script(urls.search);
    const started = performance.now();
    await script(urls.data);
    const readMs = performance.now() - started;
    globalThis.oldIndex = await startBangkokSearch(() => {});
    const readyMs = performance.now() - started;
    return {readMs, readyMs, buildMs: oldIndex.buildMs, documents: oldIndex.documents,
      terms: oldIndex.terms, serialized: oldIndex.serialize()};
  }, {mini: new URL('../../poc-a-maplibre-open/data/tools/node_modules/minisearch/dist/umd/index.js', import.meta.url).href,
    search: new URL('../../poc-a-maplibre-open/search.js', import.meta.url).href, data: oldData.href});
  const {serialized, ...oldBuild} = baseline;
  measurements.old = {...oldBuild, sourceBytes: fileBytes.length, sourceGzipped: gzipSync(fileBytes).length,
    serializedBytes: Buffer.byteLength(serialized), serializedGzipped: gzipSync(serialized).length,
    ...await benchmark(old, 'old')};
  await old.close();

  const page = await browser.newPage();
  await page.goto(benchURL);
  const core = await page.evaluate(async () => {
    const {index, loadMs} = await loadBangkokIndex('core');
    globalThis.coreIndex = index;
    return {loadMs, documents: index.records, terms: index.terms};
  });
  measurements.core = {...core, ...await benchmark(page, 'core')};
  const poi = await page.evaluate(async () => {
    const {index, loadMs} = await loadBangkokIndex('pois');
    globalThis.poiIndex = index;
    return {loadMs, documents: index.records, terms: index.terms};
  });
  measurements.full = {...poi, ...await benchmark(page, 'full')};
  await page.close();
  await fs.writeFile(new URL('measurements.json', output), JSON.stringify(measurements, null, 2) + '\n');
  console.log(JSON.stringify({browser: measurements.browser, old: measurements.old.overallMs,
    core: core.loadMs, poi: poi.loadMs, full: measurements.full.overallMs}));

  if (process.argv.includes('--map')) {
    const ui = await browser.newPage({viewport: {width: 1280, height: 800}});
    const errors = [];
    const failedRequests = [];
    const loadedTiles = new Set();
    ui.on('pageerror', error => errors.push(error.message));
    ui.on('requestfailed', request => failedRequests.push([request.url(), request.failure()?.errorText]));
    const isTile = response => response.ok() &&
      response.url().startsWith('https://tiles.openfreemap.org/') && response.url().endsWith('.pbf');
    ui.on('response', response => { if (isTile(response)) loadedTiles.add(response.url()); });
    await ui.goto(new URL('../index.html', import.meta.url).href, {waitUntil: 'domcontentloaded', timeout: 45000});
    await ui.waitForFunction(() => !document.querySelector('#query').disabled);
    const input = ui.locator('#query');
    await input.fill('วัดอรุณ');
    const first = ui.locator('#results button').first();
    await first.waitFor();
    assert.match(await first.textContent(), /วัดอรุณ/);
    await ui.waitForFunction(() => document.querySelector('#status').textContent.startsWith('Local matches'), undefined, {timeout: 35000});
    await input.press('Enter');
    try {
      await ui.locator('.maplibregl-marker').waitFor();
    } catch (error) {
      console.error({status: await ui.locator('#status').textContent(), errors, failedRequests});
      throw error;
    }
    await ui.waitForFunction(() => {
      const marker = document.querySelector('.maplibregl-marker')?.getBoundingClientRect();
      return marker && Math.abs(marker.x + marker.width / 2 - innerWidth / 2) < 5;
    });
    const status = await ui.locator('#status').textContent();
    assert.match(status, /13\.74\d+, 100\.48\d+/);
    if (!loadedTiles.size) await ui.waitForResponse(isTile, {timeout: 30000});
    const attribution = await ui.locator('.maplibregl-ctrl-attrib-inner').textContent();
    assert.match(attribution, /OpenFreeMap.*OpenMapTiles.*OpenStreetMap/);
    assert.equal(errors.length, 0, errors.join('\n'));
    await fs.writeFile(new URL('map-smoke.json', output), JSON.stringify({status, fileOrigin: ui.url(), marker: true,
      webgl2: await ui.locator('.maplibregl-canvas').evaluate(canvas => Boolean(canvas.getContext('webgl2'))),
      errors, attribution, successfulTileRequests: loadedTiles.size}, null, 2) + '\n');
    console.log(`Map selected ${status}`);
  }
} finally {
  await browser.close();
}
