import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import {createRequire} from 'node:module';
import {fileURLToPath} from 'node:url';

const require = createRequire(import.meta.url);
const root = new URL('../', import.meta.url);
const sibling = new URL('../../poc-a-maplibre-open/data/', import.meta.url);
let playwright;
try {
  playwright = require('playwright-core');
} catch (error) {
  if (error.code !== 'MODULE_NOT_FOUND') throw error;
  playwright = require(fileURLToPath(new URL('tools/node_modules/playwright-core', sibling)));
}
const browser = await playwright.chromium.launch({
  executablePath: process.env.POC_CHROMIUM || 'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe',
  args: ['--no-proxy-server', '--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader',
    '--disable-gpu-shader-disk-cache']
});
const viewport = {width: 1440, height: 900};
const tiles = new Map();
const points = [
  ['Silom', [100.52945, 13.72904], ['พ.5', 'พ.5-6', 10, 3], ['พ.8', 'พ.8-11', 10, 3.5]],
  ['Sathorn', [100.52570, 13.72259], ['พ.5', 'พ.5-6', 10, 3], ['พ.8', 'พ.8-11', 10, 3.5]],
  ['Asok', [100.55983, 13.73790], ['พ.5', 'พ.5-3', 10, 3], ['พ.8', 'พ.8-8', 10, 3.5]],
  ['Bang Na', [100.60870, 13.66935], ['พ.3', 'พ.3-41', 7, 4.5], ['พ.5', 'พ.5-48', 7, 5.5]],
  ['Min Buri', [100.72170, 13.81367], ['พ.3', 'พ.3-5', 7, 4.5], ['พ.5', 'พ.5-7', 7, 5.5]]
];
const plans = ['2556', '2568-draft'];
const metrics = {browser: browser.version(), viewport, cold: {}, orbit: {}, errors: {}};

async function open(plan) {
  const context = await browser.newContext({viewport, deviceScaleFactor: 1});
  const page = await context.newPage();
  const cdp = await context.newCDPSession(page);
  await cdp.send('Network.enable');
  await cdp.send('Network.setCacheDisabled', {cacheDisabled: true});
  const files = new Set();
  const requests = new Map();
  const errors = metrics.errors[plan] = {console: [], page: [], request: [], map: []};
  let httpBytes = 0;
  let cachedTileBytes = 0;
  let liveTileBytes = 0;
  let cachedTileCount = 0;
  const tilePattern = /^https:\/\/tiles\.openfreemap\.org\/planet\/[^/]+\/\d+\/\d+\/\d+\.pbf$/;
  cdp.on('Network.requestWillBeSent', event => requests.set(event.requestId, event.request.url));
  cdp.on('Network.loadingFinished', event => {
    const url = requests.get(event.requestId);
    if (url?.startsWith('http') && !tilePattern.test(url)) httpBytes += event.encodedDataLength;
  });
  page.on('requestfinished', request => {
    if (request.url().startsWith('file:')) files.add(request.url());
  });
  page.on('console', message => {
    if (message.type() === 'error') errors.console.push(message.text());
  });
  page.on('pageerror', error => errors.page.push(error.message));
  page.on('requestfailed', request => {
    const failure = request.failure()?.errorText;
    if (failure !== 'net::ERR_ABORTED') errors.request.push(`${failure} ${request.url()}`);
  });
  await page.route(tilePattern, async route => {
    const url = route.request().url();
    if (!tiles.has(url)) {
      const filename = new URL(url).pathname.split('/').slice(-4).join('-');
      tiles.set(url, fs.readFile(new URL(`reference/ofm-cache/${filename}`, sibling))
        .then(body => ({body, cached: true}))
        .catch(async error => {
          if (error.code !== 'ENOENT') throw error;
          const response = await fetch(url, {signal: AbortSignal.timeout(25000)});
          if (!response.ok) throw new Error(`${response.status} ${url}`);
          return {body: Buffer.from(await response.arrayBuffer()), cached: false};
        }));
    }
    try {
      const {body, cached} = await tiles.get(url);
      await route.fulfill({body, headers: {'content-type': 'application/x-protobuf', 'access-control-allow-origin': '*'}});
      if (cached) {
        cachedTileBytes += body.length;
        cachedTileCount++;
      } else liveTileBytes += body.length;
    } catch (error) {
      tiles.delete(url);
      if (!page.isClosed()) await route.continue().catch(() => {});
    }
  });
  const url = new URL('index.html', root);
  url.searchParams.set('plan', plan);
  try {
    await page.goto(url.href, {waitUntil: 'load', timeout: 60000});
    await page.waitForFunction(target => window.bangkok?.zoning?.metrics[target]?.readyMs > 0, plan, {timeout: 60000});
    const app = await page.evaluate(plan => {
      const {map, zoning, version} = window.bangkok;
      const order = map.getLayersOrder();
      const first = map.getStyle().layers.find(layer => layer.type === 'fill-extrusion').id;
      const beforeBuildings = ['zone-fill', 'zone-hatch', 'zone-outline'].every(id => order.indexOf(id) < order.indexOf(first));
      return {...zoning.metrics[plan], version, beforeBuildings, first3d: first, reads: window.bangkokData.reads,
        buildings: map.queryRenderedFeatures({layers: [first]}).length,
        zones: map.queryRenderedFeatures({layers: ['zone-fill', 'zone-hatch']}).length};
    }, plan);
    const localFiles = {};
    for (const url of files) {
      const pathname = fileURLToPath(new URL(url));
      localFiles[pathname.split('poc-z4-real-zoning-map')[1]?.replaceAll('\\', '/')] = (await fs.stat(pathname)).size;
    }
    const localBytes = Object.values(localFiles).reduce((a, b) => a + b, 0);
    const zoningFileBytes = Object.entries(localFiles).filter(([name]) =>
      /^\/data\/(plans|zones-|overlays-|roadside-|transit)/.test(name)).reduce((sum, [, size]) => sum + size, 0);
    metrics.cold[plan] = {...app, localBytes, zoningFileBytes, httpBytes, cachedTileBytes, liveTileBytes, cachedTileCount,
      bytes: localBytes + httpBytes + cachedTileBytes + liveTileBytes, localFiles};
    assert.ok(app.beforeBuildings && app.buildings > 30 && app.zones > 0);
    assert.ok(app.reads.every(({key}) => !key.startsWith('lookup')));
    const expected = [`overlays-${plan}`, 'transit', `zones-${plan}`];
    if (plan === '2568-draft') expected.push('roadside-2568-draft');
    assert.deepEqual(app.reads.map(row => row.key).sort(), expected.sort());
    return {page, context, errors};
  } catch (error) {
    console.error(await page.locator('#zone-notice').innerText().catch(() => ''), errors);
    throw error;
  }
}

async function idle(page) {
  await page.waitForFunction(() => {
    const {map} = window.bangkok;
    return map.loaded() && map.areTilesLoaded() && !map.isMoving();
  }, undefined, {timeout: 40000, polling: 300});
}

async function photo(page, name) {
  await idle(page);
  await page.screenshot({path: fileURLToPath(new URL(`screenshots/${name}.png`, root))});
}

async function orbit(page) {
  return page.evaluate(() => new Promise(resolve => {
    const {map} = window.bangkok;
    const gl = map.getCanvas().getContext('webgl2');
    const debug = gl.getExtension('WEBGL_debug_renderer_info');
    const renderer = debug ? gl.getParameter(debug.UNMASKED_RENDERER_WEBGL) : gl.getParameter(gl.RENDERER);
    const start = performance.now();
    let frames = 0;
    const count = () => frames++;
    const bearing = map.getBearing();
    map.on('render', count);
    function step(now) {
      const elapsed = now - start;
      if (elapsed < 5000) {
        map.jumpTo({bearing: bearing + 360 * elapsed / 5000, pitch: 60});
        requestAnimationFrame(step);
        return;
      }
      map.off('render', count);
      resolve({renderer, pitch: map.getPitch(), frames, elapsed, fps: frames * 1000 / elapsed});
    }
    requestAnimationFrame(step);
  }));
}

async function clickCoordinate(page, lngLat) {
  const point = await page.evaluate(value => window.bangkok.map.project(value), lngLat);
  await page.mouse.click(point.x, point.y);
}

try {
  await fs.mkdir(new URL('screenshots/', root), {recursive: true});
  const current = await open(plans[0]);
  const page = current.page;
  await photo(page, 'silom-pitch-60');
  metrics.orbit[plans[0]] = await orbit(page);
  await idle(page);

  const draft = await open(plans[1]);
  metrics.orbit[plans[1]] = await orbit(draft.page);
  await idle(draft.page);
  draft.errors.map = await draft.page.evaluate(() => window.bangkok.errors);
  await draft.context.close();

  await page.evaluate(() => window.bangkok.map.jumpTo({center: [100.523675, 13.71825],
    zoom: 17.3, pitch: 0, bearing: 0, padding: {left: 420, top: 0, bottom: 0, right: 0}}));
  await idle(page);
  const corners = [[100.5234, 13.718], [100.52395, 13.718], [100.52395, 13.7185], [100.5234, 13.7185]];
  await page.locator('#draw').click();
  for (const corner of corners) await clickCoordinate(page, corner);
  await page.locator('#finish').click();
  await page.waitForFunction(() => window.bangkok.zoning.snapshot()?.plans.length === 2, undefined, {timeout: 30000});
  assert.equal(await page.locator('#zone-lookup table').count(), 2);
  assert.match(await page.locator('#zone-lookup').innerText(), /Nearest rail.*Surasak/);
  metrics.plot = await page.evaluate(() => window.bangkok.zoning.snapshot());
  assert.deepEqual(metrics.plot.plans.map(plan => plan.rows.filter(row => row.percent > 5).map(row => row.code)),
    [['พ.5', 'ย.10'], ['พ.8', 'ย.15']]);
  assert.ok(metrics.plot.plans.every(plan => plan.uncovered < 1 && plan.overlap < 1));
  assert.ok(metrics.plot.station.within500m);
  assert.ok(metrics.plot.dataReads.some(row => row.key.startsWith('lookup/2556/')));
  assert.ok(metrics.plot.dataReads.some(row => row.key.startsWith('lookup/2568-draft/')));
  await photo(page, 'straddling-plot');
  metrics.warmPlot = await page.evaluate(async () => {
    const {zoning, plot} = window.bangkok;
    const samples = [];
    for (let i = 0; i < 5; i++) samples.push((await zoning.comparePlot(plot.snapshot().plot)).lookupMs);
    return samples.sort((a, b) => a - b);
  });
  await page.locator('#clear').click();

  metrics.points = [];
  for (const [name, coordinate, ...expected] of points) {
    const rows = await page.evaluate(async ({coordinate, plans}) => Promise.all(plans.map(plan =>
      window.bangkok.zoning.lookupPoint(plan, coordinate))), {coordinate, plans});
    const actual = rows.map(plan => plan.map(({code, subzone, far, osr}) => [code, subzone, far, osr]));
    assert.deepEqual(actual, expected.map(row => [row]), name);
    metrics.points.push({name, coordinate, actual: actual.map(([row]) => row)});
  }
  metrics.positiveCases = await page.evaluate(async () => {
    const {zoning} = window.bangkok;
    const platform = zoning.transit.features.find(feature => feature.properties.name === 'Chong Nonsi' &&
      feature.properties.kind === 'platform');
    const [px, py] = turf.getCoords(platform);
    const nearPlatform = await zoning.comparePlot(turf.bboxPolygon([px - .0001, py - .0001, px + .0001, py + .0001]));
    const {features} = await window.bangkokData.load('overlays-2556').then(overlay => overlay.planting);
    const planting = features.find(row => row.properties.kind === 'ล.2');
    const [x, y] = turf.getCoords(turf.pointOnFeature(planting));
    const pose = turf.bboxPolygon([x - .0001, y - .0001, x + .0001, y + .0001]);
    const result = await zoning.comparePlot(pose);
    const index = await window.bangkokData.load('lookup-2556');
    for (const key of new Set(index.map(row => row[4]))) {
      const chunk = await window.bangkokData.load(key);
      const bad = chunk.features.find(f => f.properties.far_law != null &&
        f.properties.far_layer !== f.properties.far_law && f.properties.zone === 'ย.9');
      if (!bad) continue;
      const interior = turf.centerOfMass(bad);
      if (!turf.booleanPointInPolygon(interior, bad)) continue;
      return {planting: result.plans[0].planting.map(f => f.code), mismatchPoint: interior.geometry.coordinates,
        platform: nearPlatform.station};
    }
    return {planting: result.plans[0].planting.map(f => f.code)};
  });
  assert.ok(metrics.positiveCases.planting.length > 0);
  assert.ok(metrics.positiveCases.mismatchPoint);
  assert.deepEqual([metrics.positiveCases.platform.name, metrics.positiveCases.platform.kind,
    metrics.positiveCases.platform.metres], ['Chong Nonsi', 'platform', 0]);
  await page.evaluate(center => window.bangkok.map.jumpTo({center, zoom: 16, pitch: 0,
    padding: {left: 420, right: 0, top: 0, bottom: 0}}), metrics.positiveCases.mismatchPoint);
  await idle(page);
  await clickCoordinate(page, metrics.positiveCases.mismatchPoint);
  await page.getByText(/GIS mismatch · FAR/).waitFor();
  assert.equal(await page.getByRole('link', {name: 'BMA source'}).count(), 1);
  await page.locator('.maplibregl-popup-close-button').click();

  await page.locator('#overview').click();
  await idle(page);
  metrics.overview = await page.evaluate(() => {
    const {map} = window.bangkok;
    const bounds = map.getBounds();
    return {zoom: map.getZoom(), bounds: [bounds.getWest(), bounds.getSouth(), bounds.getEast(), bounds.getNorth()]};
  });
  const [west, south, east, north] = metrics.overview.bounds;
  assert.ok(west < 100.3277 && south < 13.4852 && east > 100.9387 && north > 13.9552);
  await photo(page, 'whole-bma');
  const previous = await page.evaluate(() => window.bangkok.zoning.metrics['2568-draft']?.readyMs ?? 0);
  await page.locator('#zone-plan').selectOption('2568-draft');
  await page.waitForFunction(value => window.bangkok.zoning.metrics['2568-draft']?.readyMs > value, previous);
  metrics.switch = await page.evaluate(() => window.bangkok.zoning.metrics['2568-draft']);
  await photo(page, 'plan-switch-draft');

  metrics.datum = await page.evaluate(() => window.bangkokZoning.silomDatumShift());
  assert.ok(metrics.datum.metres > 180 && metrics.datum.differenceFromThaiCommunity < 1.2);
  metrics.transit = await page.evaluate(() => {
    const {features, ...transit} = window.bangkok.zoning.transit;
    return transit;
  });
  current.errors.map = await page.evaluate(() => window.bangkok.errors);
  await fs.writeFile(new URL('data/validation.json', root), `${JSON.stringify(metrics, null, 2)}\n`);
  assert.deepEqual(Object.values(metrics.errors).flatMap(Object.values).flat(), []);
  console.log(JSON.stringify(metrics, null, 2));
} catch (error) {
  console.error(JSON.stringify(metrics, null, 2));
  throw error;
} finally {
  await browser.close();
}
