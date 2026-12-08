import fs from 'node:fs/promises';
import path from 'node:path';
import {fileURLToPath} from 'node:url';
import {gzipSync} from 'node:zlib';
import {chromium} from '../data/tools/node_modules/playwright-core/index.mjs';

const root = fileURLToPath(new URL('../', import.meta.url));
const browser = await chromium.launch({
  executablePath: process.env.POC_CHROMIUM || 'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe',
  args: ['--no-proxy-server', '--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader',
    '--disable-gpu-shader-disk-cache', `--disk-cache-dir=${path.join(root, 'data/browser/cache')}`]
});
const page = await browser.newPage({viewport: {width: 1440, height: 900}, deviceScaleFactor: 1});
const tileCache = new Map();
const tileCacheDir = path.join(root, 'data/reference/ofm-cache');
if (!process.argv.includes('--smoke')) {
  await fs.mkdir(tileCacheDir, {recursive: true});
  await page.route(/https:\/\/tiles\.openfreemap\.org\/planet\/[^/]+\/\d+\/\d+\/\d+\.pbf$/, async route => {
    const url = route.request().url();
    if (!tileCache.has(url)) {
      tileCache.set(url, (async () => {
        const filename = path.join(tileCacheDir, new URL(url).pathname.split('/').slice(-4).join('-'));
        try {
          return await fs.readFile(filename);
        } catch (error) {
          if (error.code !== 'ENOENT') throw error;
          const response = await fetch(url, {signal: AbortSignal.timeout(20000)});
          if (!response.ok) throw new Error(`${response.status} ${url}`);
          const bytes = Buffer.from(await response.arrayBuffer());
          await fs.writeFile(filename, bytes);
          return bytes;
        }
      })().catch(error => { tileCache.delete(url); throw error; }));
    }
    try {
      await route.fulfill({body: await tileCache.get(url), headers: {
        'content-type': 'application/x-protobuf', 'access-control-allow-origin': '*'
      }});
    } catch (error) {
      if (!/Target closed|already handled|Invalid InterceptionId/.test(error.message)) {
        console.log(`Tile cache miss: ${error.message}`);
        await route.continue().catch(() => {});
      }
    }
  });
}
const errors = [];
const pending = new Set();
let stage = 'startup';
page.on('pageerror', error => errors.push({stage, type: 'pageerror', message: error.message}));
page.on('console', message => {
  if (['error', 'warning'].includes(message.type())) errors.push({stage, type: message.type(), message: message.text()});
});
page.on('requestfailed', request => {
  if (request.failure()?.errorText !== 'net::ERR_ABORTED') {
    errors.push({stage, type: 'request', message: `${request.failure()?.errorText} ${request.url()}`});
  }
});
page.on('request', request => { if (request.url().startsWith('https://')) pending.add(request); });
page.on('requestfinished', request => pending.delete(request));
page.on('requestfailed', request => pending.delete(request));
const tileReadiness = [];
const settle = async (buildings = false) => {
  try {
    await page.waitForFunction(requireBuildings => {
      const map = window.bangkok?.map;
      return map?.loaded() && map.areTilesLoaded() && (!requireBuildings ||
        map.queryRenderedFeatures({layers: ['building-3d']}).length >= 30);
    }, buildings, {timeout: 28000, polling: 250});
  } catch {
    const info = await page.evaluate(() => {
      const {map} = window.bangkok;
      return {loaded: map.loaded(), tilesLoaded: map.areTilesLoaded(), openmaptiles: map.isSourceLoaded('openmaptiles'),
        activeTiles: Object.values(map.style.tileManagers || map.style.sourceCaches || {}).map(manager =>
          Object.values(manager._tiles || {}).reduce((counts, tile) => ({...counts, [tile.state]: (counts[tile.state] || 0) + 1}), {})),
        roads: map.querySourceFeatures('openmaptiles', {sourceLayer: 'transportation'}).length,
        buildings: map.queryRenderedFeatures({layers: ['building-3d']}).length};
    });
    tileReadiness.push({stage, ...info, pending: [...pending].map(request => request.url())});
    if (!info.roads || (buildings && info.buildings < 30)) throw new Error(`OpenFreeMap failed to load the required tiles during ${stage}`);
  }
};
const snap = async (name, buildings = true) => {
  await settle(buildings);
  await page.waitForTimeout(350);
  await page.screenshot({path: path.join(root, 'screenshots', name)});
  console.log(name);
};
const camera = async (settings) => {
  await page.evaluate(camera => window.bangkok.map.jumpTo(camera), settings);
  await settle(true);
};
const metrics = {browser: browser.version(), viewport: [1440, 900]};
try {
  await page.goto(new URL('../index.html', import.meta.url).href, {waitUntil: 'load', timeout: 45000});
  await page.waitForFunction(() => window.bangkok, undefined, {timeout: 45000});
  metrics.maplibre = await page.evaluate(() => window.bangkok.version);
  metrics.renderer = await page.evaluate(() => {
    const gl = window.bangkok.map.getCanvas().getContext('webgl2');
    const info = gl.getExtension('WEBGL_debug_renderer_info');
    return gl.getParameter(info ? info.UNMASKED_RENDERER_WEBGL : gl.RENDERER);
  });
  if (process.argv.includes('--smoke')) {
    console.log(JSON.stringify(metrics));
    await snap('01-bangkok-overview.png', false);
  } else {
    await snap('01-bangkok-overview.png', false);
    stage = 'silom';
    await page.locator('#silom').click();
    await page.waitForFunction(() => window.bangkok.map.getZoom() > 16.5 && !window.bangkok.map.isMoving());
    await snap('02-silom-basemap.png');
    const bearingBefore = await page.evaluate(() => window.bangkok.map.getBearing());
    await page.mouse.move(1150, 700);
    await page.mouse.down({button: 'right'});
    await page.mouse.move(1190, 700, {steps: 4});
    await page.mouse.up({button: 'right'});
    metrics.rightDrag = await page.evaluate(bearing => window.bangkok.map.getBearing() !== bearing, bearingBefore);
    if (!metrics.rightDrag) throw new Error('Right drag did not rotate the map');
    await camera({center: [100.5308, 13.7227], zoom: 16.6, pitch: 60, bearing: -26});
    await page.locator('#overture').check();
    await snap('03-silom-overture.png');
    metrics.visibleOverture = await page.evaluate(() => {
      const features = window.bangkok.map.queryRenderedFeatures({layers: ['overture-3d']});
      return {known: features.filter(f => f.properties.height > 0).length,
        estimated: features.filter(f => !(f.properties.height > 0)).length};
    });
    await page.locator('#overture').uncheck();

    stage = 'thai';
    const thaiCamera = {center: [100.5358, 13.72965], zoom: 17.25, pitch: 0, bearing: 0};
    await camera(thaiCamera);
    await page.locator('#labels-en').click();
    await settle();
    await page.locator('#labels-th').click();
    await snap('04-thai-road-labels.png');
    metrics.thaiRoads = await page.evaluate(() => {
      const {map} = window.bangkok;
      return Array.from(new Set(map.queryRenderedFeatures({layers: ['highway-name-major', 'highway-name-minor']})
        .map(f => f.properties['name:th'] || f.properties.name).filter(name => /[\u0e00-\u0e7f]/.test(name)))).slice(0, 20);
    });

    stage = 'search';
    const queries = ['Siam Paragon', 'สยามพารากอน', 'Wat Arun', 'วัดอรุณ', 'Silom', 'สีลม', 'MahaNakhon',
      'Chatuchak', 'จตุจักร', 'Sukhumvit Soi 11'];
    const result = await page.evaluate(queries => {
      const {search, serialize, buildMs, documents, terms} = window.bangkok.search;
      const runs = queries.map(query => {
        const top = search(query, 3);
        const ms = [];
        for (let i = 0; i < 20; i++) {
          const start = performance.now();
          search(query);
          ms.push(performance.now() - start);
        }
        ms.sort((a, b) => a - b);
        return {query, top, medianMs: (ms[9] + ms[10]) / 2, p95Ms: ms[18]};
      });
      return {buildMs, documents, terms, runs, serialized: serialize()};
    }, queries);
    const payload = await fs.readFile(path.join(root, 'data/search-data.js'));
    const {serialized, ...search} = result;
    metrics.search = {...search, rawPayloadBytes: payload.length, gzipPayloadBytes: gzipSync(payload).length,
      rawIndexBytes: Buffer.byteLength(serialized), gzipIndexBytes: gzipSync(serialized).length};
    await page.locator('#query').fill('Sukhumvit Soi 11');
    await page.locator('#results button').first().click();
    await page.waitForFunction(() => document.querySelector('.result-pin') && !window.bangkok.map.isMoving());
    await snap('05-search-sukhumvit-soi-11.png');
    await page.locator('#query').fill('zzzzqvvzzzz');
    await page.locator('#photon').waitFor();
    await page.locator('#query').fill('');

    stage = 'plot';
    const plotCamera = {center: [100.53065, 13.7252], zoom: 17.65, pitch: 60, bearing: -35};
    await camera(plotCamera);
    const corners = [[100.53045, 13.72493], [100.53107, 13.72493], [100.53107, 13.7255], [100.53045, 13.7255]];
    const pixels = await page.evaluate(points => points.map(p => {
      const point = window.bangkok.map.project(p);
      return [point.x, point.y];
    }), corners);
    await page.locator('#draw').click();
    for (const [x, y] of pixels) await page.mouse.click(x, y);
    await page.locator('#finish').click();
    const snapshot = () => page.evaluate(() => window.bangkok.plot.snapshot());
    const before = await snapshot();
    if (before.vertices.length !== 4 || !before.proposed || !before.hidden.length) throw new Error('Plot did not mask buildings and create a proposal');
    const marker = await page.locator('button.plot-vertex').first().boundingBox();
    const x = marker.x + marker.width / 2, y = marker.y + marker.height / 2;
    await page.mouse.move(x, y);
    await page.mouse.down();
    await page.mouse.move(x - 25, y + 15, {steps: 6});
    const during = await snapshot();
    await page.mouse.up();
    if (JSON.stringify(before.proposed) === JSON.stringify(during.proposed)) throw new Error('Proposal did not change during drag');
    metrics.plot = {beforeHidden: before.hidden.length, duringHidden: during.hidden.length,
      overtureDuringHidden: during.hiddenOverture.length, corners: during.vertices};
    await snap('06-plot-and-proposal.png');
    metrics.plot.hiddenRendered = await page.evaluate(() => {
      const {plot, map} = window.bangkok;
      const masked = new Set(plot.snapshot().hidden);
      return map.queryRenderedFeatures({layers: ['building-3d']}).filter(feature => masked.has(feature.id)).length;
    });
    if (metrics.plot.hiddenRendered) throw new Error('A masked building still renders');
    await page.locator('#clear').click();
    if ((await snapshot()).hidden.length) throw new Error('Clearing did not restore buildings');

    stage = 'rotation';
    await camera({center: [100.5308, 13.7227], zoom: 16.6, pitch: 60, bearing: -26});
    metrics.rotation = await page.evaluate(async () => {
      const {map} = window.bangkok;
      const bearing = map.getBearing();
      const duration = 10000;
      let renders = 0;
      const count = () => renders++;
      map.on('render', count);
      const start = performance.now();
      await new Promise(resolve => {
        function turn(now) {
          const elapsed = Math.max(0, now - start);
          map.setBearing(bearing + 360 * Math.min(elapsed / duration, 1));
          if (elapsed < duration) requestAnimationFrame(turn);
          else resolve();
        }
        requestAnimationFrame(turn);
      });
      const elapsedMs = performance.now() - start;
      map.off('render', count);
      return {renders, elapsedMs, fps: renders / (elapsedMs / 1000)};
    });

    stage = 'pmtiles-file';
    metrics.fileRangeFetch = await page.evaluate(async url => {
      try {
        const response = await fetch(url, {headers: {Range: 'bytes=0-15'}});
        return {status: response.status};
      } catch (error) {
        return {message: error.message};
      }
    }, new URL('../../data-probe/data/tiles/bma/bma.pmtiles', import.meta.url).href);
  }
} catch (error) {
  metrics.failure = {stage, message: error.message};
  await page.screenshot({path: path.join(root, 'data/reference/failure.png')}).catch(() => {});
  throw error;
} finally {
  metrics.errors = errors;
  metrics.tileReadiness = tileReadiness;
  metrics.cachedTileUrls = tileCache.size;
  if (process.argv.includes('--smoke')) console.log(JSON.stringify(errors));
  await fs.writeFile(path.join(root, 'data', process.argv.includes('--smoke') ? 'smoke.json' : 'validation.json'), JSON.stringify(metrics, null, 2));
  await browser.close();
}
