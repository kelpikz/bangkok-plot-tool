import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import {createRequire} from 'node:module';
import {fileURLToPath} from 'node:url';
import {gunzipSync} from 'node:zlib';
import {isExpected, queries} from './queries.mjs';

const require = createRequire(import.meta.url);
const root = new URL('../', import.meta.url);
const reference = new URL('../../poc-a-maplibre-open/data/', import.meta.url);
const playwrightPath = fileURLToPath(new URL('tools/node_modules/playwright-core', reference));
const {chromium} = require(playwrightPath);
assert.equal(require(playwrightPath + '/package.json').version, '1.65.2');

const browser = await chromium.launch({
  executablePath: process.env.POC_CHROMIUM || 'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe',
  args: ['--no-proxy-server', '--use-gl=angle', '--use-angle=swiftshader',
    '--enable-unsafe-swiftshader', '--disable-gpu-shader-disk-cache']
});
const viewport = {width: 1440, height: 900};
const plans = ['2556', '2568-draft'];
const output = new URL('data/validation.json', root);
const gapCheck = process.argv.includes('--district-gaps');
const searchCheck = process.argv.includes('--search-only');
const previous = gapCheck || searchCheck ? JSON.parse(await fs.readFile(output, 'utf8')) : undefined;
const metrics = gapCheck ? previous : {browser: browser.version(), viewport, cold: {}, errors: {}, queries: [], orbit: {}};
if (searchCheck) metrics.coverage = previous.coverage;
const tilePattern = /^https:\/\/tiles\.openfreemap\.org\/planet\/[^/]+\/\d+\/\d+\/\d+\.pbf$/;

async function open(plan) {
  const context = await browser.newContext({viewport, deviceScaleFactor: 1});
  const page = await context.newPage();
  const client = await context.newCDPSession(page);
  await client.send('Network.enable');
  await client.send('Network.setCacheDisabled', {cacheDisabled: true});
  const files = new Set();
  const requests = new Map();
  const replayedURLs = new Set();
  const errors = {console: [], page: [], http: [], request: [], map: []};
  let networkBytes = 0;
  let replayedBytes = 0;
  let replayedTiles = 0;

  client.on('Network.requestWillBeSent', event => requests.set(event.requestId, event.request.url));
  client.on('Network.loadingFinished', event => {
    const url = requests.get(event.requestId);
    if (url?.startsWith('https:') && !replayedURLs.has(url)) networkBytes += event.encodedDataLength;
    requests.delete(event.requestId);
  });
  page.on('requestfinished', request => {
    if (request.url().startsWith('file:')) files.add(request.url());
  });
  page.on('response', response => {
    if (response.status() >= 400) errors.http.push({status: response.status(), url: response.url()});
  });
  page.on('console', message => {
    if (message.type() === 'error') errors.console.push(message.text());
  });
  page.on('pageerror', error => errors.page.push(error.message));
  page.on('requestfailed', request => {
    const failure = request.failure()?.errorText;
    if (failure !== 'net::ERR_ABORTED') errors.request.push(failure + ' ' + request.url());
  });

  // Match Z4's disk replay where its snapshot matches. Other tiles load from OpenFreeMap.
  await page.route(tilePattern, async route => {
    const filename = new URL(route.request().url()).pathname.split('/').slice(-4).join('-');
    const body = await fs.readFile(new URL('reference/ofm-cache/' + filename, reference)).catch(error => {
      if (error.code !== 'ENOENT') throw error;
    });
    if (page.isClosed()) return;
    if (body) {
      replayedURLs.add(route.request().url());
      await route.fulfill({body, headers: {'content-type': 'application/x-protobuf', 'access-control-allow-origin': '*'}});
      replayedBytes += body.length;
      replayedTiles++;
    } else await route.continue();
  });

  const url = new URL('index.html', root);
  url.searchParams.set('plan', plan);
  await page.goto(url.href, {timeout: 60000});
  await page.waitForFunction(value => window.bangkok?.zoning?.metrics[value]?.readyMs > 0, plan, {timeout: 60000});
  const app = await page.evaluate(async plan => {
    const {zoning, search, version} = window.bangkok;
    const {loadMs: coreMs, readyAt} = await search.ready;
    const timing = zoning.metrics[plan];
    return {...timing, coreMs, coldMs: Math.max(timing.readyMs, readyAt), version};
  }, plan);
  assert.ok(app.coreMs > 0);
  const localBytes = (await Promise.all([...files].map(path => fs.stat(fileURLToPath(path)))))
    .reduce((sum, file) => sum + file.size, 0);
  if (gapCheck) metrics.coverage.followupErrors = errors;
  else {
    metrics.errors[plan] = errors;
    metrics.cold[plan] = {...app, localBytes, networkBytes, replayedBytes, replayedTiles,
      bytes: localBytes + networkBytes + replayedBytes};
  }
  console.log(plan + ' ready in ' + app.coldMs.toFixed(1) + ' ms');
  return {page, context, errors};
}

async function idle(page) {
  await page.waitForFunction(() => {
    const {map} = window.bangkok;
    return map.loaded() && map.areTilesLoaded() && !map.isMoving();
  }, undefined, {polling: 150, timeout: 40000});
}

async function photo(page, file) {
  await idle(page);
  await page.screenshot({path: fileURLToPath(new URL('screenshots/' + file + '.png', root))});
}

async function orbit(page, center, zoom) {
  await page.evaluate(({center, zoom}) => window.bangkok.map.jumpTo({center, zoom, pitch: 60, bearing: -26,
    padding: {left: 0, right: 0, top: 0, bottom: 0}}), {center, zoom});
  await idle(page);
  return page.evaluate(() => new Promise(resolve => {
    const {map} = window.bangkok;
    const gl = map.getCanvas().getContext('webgl2');
    const debug = gl.getExtension('WEBGL_debug_renderer_info');
    const renderer = debug ? gl.getParameter(debug.UNMASKED_RENDERER_WEBGL) : gl.getParameter(gl.RENDERER);
    const start = performance.now();
    let frames = 0;
    const count = () => frames++;
    const bearing = map.getBearing();
    const buildings = map.queryRenderedFeatures({layers: ['building-3d']}).length;
    map.on('render', count);
    function step(now) {
      const elapsed = now - start;
      if (elapsed >= 5000) {
        map.off('render', count);
        resolve({renderer, pitch: map.getPitch(), zoom: map.getZoom(), buildings, frames, elapsed,
          fps: frames * 1000 / elapsed});
        return;
      }
      map.jumpTo({bearing: bearing + 360 * elapsed / 5000, pitch: 60});
      requestAnimationFrame(step);
    }
    requestAnimationFrame(step);
  }));
}

async function coverageAt(page, center, zoom) {
  await page.evaluate(({center, zoom}) => window.bangkok.map.jumpTo({center, zoom, pitch: 0, bearing: 0,
    padding: {left: 0, right: 0, top: 0, bottom: 0}}), {center, zoom});
  await idle(page);
  return page.evaluate(async center => {
    const {map, zoning} = window.bangkok;
    const layers = map.getStyle().layers;
    const roads = layers.filter(layer => layer['source-layer'] === 'transportation' && layer.type === 'line' &&
      /^(road|tunnel|bridge)_/.test(layer.id) && !/casing|rail/.test(layer.id)).map(layer => layer.id);
    const labels = layers.filter(layer => layer.source === 'openmaptiles' && layer.type === 'symbol' &&
      layer.layout?.['text-field']).map(layer => layer.id);
    const count = ids => map.queryRenderedFeatures({layers: ids}).length;
    const zones = await Promise.all(['2556', '2568-draft'].map(plan => zoning.lookupPoint(plan, center)));
    return {roads: count(roads), labels: count(labels), buildings: count(['building-3d']),
      zones: zones.map(rows => rows.map(row => row.code))};
  }, center);
}

async function checkDistrictGaps(page) {
  // Use indexed district offices or landmarks and check each point against the
  // official district boundary.
  const locations = {
    'THAWI WATTHANA District': [100.35334, 13.773014],
    'BANG KHEN District': [100.596073, 13.873438],
    'PRAWET District': [100.648163, 13.694132],
    'BANG KHUN THIAN District': [100.435386, 13.660963],
    'BANG KAPI District': [100.639769, 13.769076],
    'SAI MAI District': [100.683534, 13.91941]
  };
  const {features} = JSON.parse(await fs.readFile(new URL('data/bma-admin-area.geojson', root), 'utf8'));
  const {districts, viewport} = metrics.coverage;
  const followup = metrics.coverage.followup = [];
  await page.setViewportSize(viewport);
  for (const district of districts.filter(row => !row.roads || !row.labels || !row.buildings)) {
    const center = locations[district.english];
    if (!center) continue;
    const bounds = features.filter(f => f.properties.DISTRICT_NAME_E + ' District' === district.english);
    const inside = await page.evaluate(({bounds, center}) => bounds.some(polygon => turf.booleanPointInPolygon(center, polygon)),
      {bounds, center});
    assert.ok(inside, district.english + ' follow-up point outside district');
    const zoom = 16.5;
    const coverage = await coverageAt(page, center, zoom);
    followup.push({name: district.name, english: district.english, center, zoom, ...coverage});
    console.log(district.english + ' ' + [coverage.roads, coverage.labels, coverage.buildings].join('/'));
  }
}

async function auditDivisions(page) {
  let core;
  globalThis.BangkokIndexPayload = (_, encoded) => {
    core = JSON.parse(gunzipSync(Buffer.from(encoded, 'base64')));
  };
  await import('../data/index/core.js');
  delete globalThis.BangkokIndexPayload;
  const {features} = JSON.parse(await fs.readFile(new URL('data/bma-admin-area.geojson', root), 'utf8'));
  const official = new Map();
  for (const {properties: bma} of features) {
    official.set(bma.DISTRICT_CODE, ['เขต' + bma.DISTRICT_NAME_T, bma.DISTRICT_NAME_E + ' District']);
    official.set(bma.SUBDISTRICT_CODE, ['แขวง' + bma.SUBDISTRICT_NAME_T, bma.SUBDISTRICT_NAME_E + ' Subdistrict']);
  }
  const divisions = core.rows.filter(row => row[9]).map(row => {
    const [code] = row[9];
    const [name, english] = official.get(code);
    return {code, name, english, kind: core.kinds[row[2]], center: [row[3] / 1e6, row[4] / 1e6]};
  });
  assert.equal(divisions.filter(row => row.kind === 'district').length, 50);
  assert.equal(divisions.filter(row => row.kind === 'subdistrict').length, 180);
  const search = await page.evaluate(rows => {
    const {find} = window.bangkok.search;
    return rows.map(({name, english, code}) => [name, english].map(query =>
      find(query, 5).some(match => match.divisionCode === code)));
  }, divisions);

  const districts = [];
  metrics.coverage = {search: divisions.map((row, index) => ({...row, thaiHit: search[index][0], englishHit: search[index][1]})),
    districts, viewport: {width: 800, height: 600}, zoom: 15.4};
  await page.setViewportSize(metrics.coverage.viewport);
  for (const {name, english, center} of divisions.filter(row => row.kind === 'district')) {
    const coverage = await coverageAt(page, center, metrics.coverage.zoom);
    districts.push({name, english, center, ...coverage});
    if (districts.length % 5 === 0) console.log('Checked ' + districts.length + ' district views');
  }
}

async function runQuery(page, query) {
  await page.locator('#query').fill(query[0]);
  const state = await page.waitForFunction(value => {
    const snapshot = window.bangkok.search.snapshot();
    return snapshot?.query === value && snapshot.complete ? snapshot : false;
  }, query[0], {timeout: 30000});
  const {results, engineMs, visibleMs, initialMs} = await state.jsonValue();
  await state.dispose();
  if (!metrics.queries.length) {
    const disk = await fs.stat(new URL('data/index/pois.js', root));
    metrics.firstSearch = {query: query[0], engineMs, initialMs, visibleMs, poiFileBytes: disk.size};
  }

  const correct = results.slice(0, 5).findIndex(result => isExpected(result, query));
  const selectedRank = results.length ? (correct < 0 ? 1 : correct + 1) : null;
  const selected = selectedRank ? results[selectedRank - 1] : null;
  let shownZones = null;
  if (selected) {
    if (query[0] === 'Grand Palace') await page.locator('#query').press('Enter');
    else await page.locator('#results button').nth(selectedRank - 1).click();
    await page.locator('#point-comparison[data-state=ready]').waitFor();
    shownZones = await page.locator('#point-comparison [data-plan]').evaluateAll(panels =>
      Object.fromEntries(panels.map(panel => [panel.dataset.plan,
        [...panel.querySelectorAll('[data-zone]')].map(node => ({code: node.dataset.zone, subzone: node.dataset.subzone}))])));
    const camera = await page.waitForFunction(({lon, lat}) => {
      const {map} = window.bangkok;
      const center = map.getCenter();
      return !map.isMoving() && Math.abs(center.lng - lon) < 1e-5 && Math.abs(center.lat - lat) < 1e-5 &&
        map.getPitch() === 60;
    }, selected, {timeout: 15000});
    await camera.dispose();
    assert.equal(Object.keys(shownZones).length, 2);
    if (query[0] === 'MahaNakhon') await photo(page, 'mahanakhon-search');
    if (query[0] === 'Min Buri MRT') await photo(page, 'min-buri-3d');
  }
  return {query: query[0], top1: correct === 0, top5: correct >= 0, engineMs, visibleMs, selectedRank,
    selected, shownZones, results: results.slice(0, 5)};
}

async function validate() {
  await fs.mkdir(new URL('screenshots/', root), {recursive: true});
  const draft = await open(plans[1]);
  draft.errors.map = await draft.page.evaluate(() => window.bangkok.errors);
  await draft.context.close();
  const current = await open(plans[0]);
  const {page} = current;
  for (const query of queries) {
    const row = await runQuery(page, query);
    metrics.queries.push(row);
    console.log(row.query + ' ' + (row.top1 ? '1' : row.top5 ? row.selectedRank : 'miss'));
  }
  metrics.orbit.silom = await orbit(page, [100.5308, 13.7227], 16.6);
  metrics.orbit.minBuri = await orbit(page, [100.7217, 13.81367], 16.6);

  await page.locator('#overview').click();
  await photo(page, 'whole-bma');
  metrics.overview = await page.evaluate(() => {
    const {map} = window.bangkok;
    const bounds = map.getBounds();
    return [bounds.getWest(), bounds.getSouth(), bounds.getEast(), bounds.getNorth()];
  });
  const [west, south, east, north] = metrics.overview;
  assert.ok(west < 100.3277 && south < 13.4852 && east > 100.9387 && north > 13.9552);

  try {
    await page.locator('#zone-plan').selectOption('2568-draft');
    await page.waitForFunction(() => window.bangkok.zoning.metrics['2568-draft']?.readyMs);
    await photo(page, 'whole-bma-draft');
    if (!searchCheck) {
      await page.locator('#zone-plan').selectOption('2556');
      await page.waitForFunction(() => window.bangkok.zoning.activePlan() === '2556');
      await auditDivisions(page);
      await checkDistrictGaps(page);
    }
  } finally {
    current.errors.map = await page.evaluate(() => window.bangkok.errors);
    await current.context.close();
  }
}

try {
  if (gapCheck) {
    const {page, context, errors} = await open(plans[0]);
    await checkDistrictGaps(page);
    errors.map = await page.evaluate(() => window.bangkok.errors);
    await context.close();
  } else await validate();
} finally {
  await fs.writeFile(output, JSON.stringify(metrics, null, 2) + '\n');
  await browser.close();
}
