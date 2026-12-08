import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import {createRequire} from 'node:module';
import {fileURLToPath} from 'node:url';

const require = createRequire(import.meta.url);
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
const page = await browser.newPage({viewport, deviceScaleFactor: 1});
const consoleErrors = [];
const pageErrors = [];
const failedRequests = [];
const tiles = new Map();
let cachedTiles = 0;
page.on('console', message => {
  if (message.type() === 'error') consoleErrors.push(message.text());
});
page.on('pageerror', error => pageErrors.push(error.message));
page.on('requestfailed', request => {
  const failure = request.failure()?.errorText;
  if (failure !== 'net::ERR_ABORTED') failedRequests.push(`${failure} ${request.url()}`);
});

await page.route(/https:\/\/tiles\.openfreemap\.org\/planet\/[^/]+\/\d+\/\d+\/\d+\.pbf$/, async route => {
  const url = route.request().url();
  if (!tiles.has(url)) {
    const filename = new URL(url).pathname.split('/').slice(-4).join('-');
    tiles.set(url, fs.readFile(new URL(`reference/ofm-cache/${filename}`, sibling))
      .then(bytes => { cachedTiles++; return bytes; })
      .catch(async error => {
        if (error.code !== 'ENOENT') throw error;
        const response = await fetch(url, {signal: AbortSignal.timeout(20000)});
        if (!response.ok) throw new Error(`${response.status} ${url}`);
        return Buffer.from(await response.arrayBuffer());
      }));
  }
  try {
    await route.fulfill({body: await tiles.get(url), headers: {
      'content-type': 'application/x-protobuf', 'access-control-allow-origin': '*'
    }});
  } catch (error) {
    tiles.delete(url);
    if (!page.isClosed()) await route.continue().catch(() => {});
  }
});

async function settle(pitch = 0) {
  await page.waitForFunction(target => {
    const {map, zoning} = window.bangkok || {};
    return zoning?.metrics.loadMs > 0 && map?.getPitch() === target && map.loaded() && map.areTilesLoaded() &&
      map.queryRenderedFeatures({layers: ['building-3d']}).length > 30 &&
      map.queryRenderedFeatures({layers: ['zone-fill']}).length > 0 &&
      map.queryRenderedFeatures({layers: ['zone-label']}).length > 0;
  }, pitch, {timeout: 30000, polling: 250});
}

async function camera(pitch) {
  await page.evaluate(value => window.bangkok.map.jumpTo({center: [100.5298, 13.7248], zoom: 16.35,
    bearing: value ? -25 : 0, pitch: value}), pitch);
  await settle(pitch);
}

async function photograph(pitch) {
  const filename = `pitch-${String(pitch).padStart(2, '0')}.png`;
  await page.screenshot({path: fileURLToPath(new URL(`../screenshots/${filename}`, import.meta.url))});
  return page.evaluate(() => {
    const {map} = window.bangkok;
    return {pitch: map.getPitch(), buildings: map.queryRenderedFeatures({layers: ['building-3d']}).length,
      zoneLabels: [...new Set(map.queryRenderedFeatures({layers: ['zone-label']}).map(feature => feature.properties.zone))]};
  });
}

const metrics = {browser: browser.version(), viewport};
try {
  await fs.mkdir(new URL('../screenshots/', import.meta.url), {recursive: true});
  await page.goto(new URL('../index.html', import.meta.url).href, {waitUntil: 'load', timeout: 45000});
  await page.waitForFunction(() => window.bangkok?.zoning, undefined, {timeout: 45000});
  await camera(0);
  metrics.mapLibre = await page.evaluate(() => window.bangkok.version);
  metrics.zones = await page.evaluate(() => {
    const {map, zoning} = window.bangkok;
    const ids = map.getLayersOrder();
    const beforeBuildings = ['zone-fill', 'zone-hatch', 'zone-outline']
      .every(id => ids.includes(id) && ids.indexOf(id) < ids.indexOf('building-3d'));
    return {zoneCount: window.ZONING_DATA.zones.features.length, loadMs: zoning.metrics.loadMs, beforeBuildings};
  });
  assert.ok(metrics.zones.beforeBuildings);
  assert.ok(metrics.zones.loadMs > 0);

  await page.locator('#zones').uncheck();
  assert.deepEqual(await page.evaluate(() => ['zone-fill', 'zone-hatch', 'zone-outline', 'zone-label']
    .map(id => window.bangkok.map.getLayoutProperty(id, 'visibility'))), ['none', 'none', 'none', 'none']);
  await page.locator('#zones').check();
  await page.locator('#zone-opacity').focus();
  await page.keyboard.press('ArrowRight');
  assert.equal(await page.evaluate(() => window.bangkok.map.getPaintProperty('zone-fill', 'fill-opacity')), 0.47);
  await page.keyboard.press('ArrowLeft');

  const corners = [[100.5304, 13.72335], [100.5312, 13.72335], [100.5312, 13.72405], [100.5304, 13.72405]];
  await page.locator('#draw').click();
  for (const corner of corners) {
    const {x, y} = await page.evaluate(point => window.bangkok.map.project(point), corner);
    await page.mouse.click(x, y);
  }
  await page.locator('#finish').click();
  metrics.straddlingPlot = await page.evaluate(() => {
    const {zoning} = window.bangkok;
    const result = zoning.snapshot();
    const sumArea = result.zones.reduce((sum, zone) => sum + zone.squareMetres, 0);
    return {...result, sumArea, relativeErrorPercent: 100 * Math.abs(sumArea - result.area) / result.area};
  });
  assert.deepEqual(metrics.straddlingPlot.zones.map(zone => zone.code).sort(), ['พ.5', 'ย.9']);
  assert.deepEqual(metrics.straddlingPlot.zones.map(zone => zone.rule.far).sort((a, b) => a - b), [7, 10]);
  assert.ok(metrics.straddlingPlot.relativeErrorPercent <= 0.5);
  assert.ok(metrics.straddlingPlot.station.within500m);
  assert.match(await page.locator('#zone-lookup').innerText(), /Chong Nonsi BTS/);
  await settle(0);
  const flat = await photograph(0);

  const corner = await page.getByRole('button', {name: 'Plot corner 2'}).boundingBox();
  await page.mouse.move(corner.x + corner.width / 2, corner.y + corner.height / 2);
  await page.mouse.down();
  await page.mouse.move(corner.x + 30, corner.y + 4, {steps: 5});
  await page.mouse.up();
  const editedArea = await page.evaluate(() => window.bangkok.zoning.snapshot().area);
  assert.ok(Math.abs(editedArea - metrics.straddlingPlot.area) > 10);
  metrics.editedArea = editedArea;
  await camera(60);
  const tilted = await photograph(60);
  metrics.screenshots = [flat, tilted];

  await page.locator('#clear').click();
  assert.ok(await page.locator('#zone-lookup').isHidden());
  metrics.projections = await page.evaluate(() => {
    const wgs84 = [100.5308, 13.7227];
    const projected = proj4('EPSG:4326', '+proj=utm +zone=47 +datum=WGS84 +units=m', wgs84);
    const input = turf.featureCollection([turf.point([...projected, 10], {name: 'Silom'})]);
    const transformed = window.bangkokZoning.reprojectGeoJSON(input, 32647);
    const restored = transformed.features[0].geometry.coordinates;
    const shift = window.bangkokZoning.silomDatumShift();
    return {utm47RoundTripMetres: turf.distance(wgs84, restored, {units: 'meters'}),
      altitude: restored[2], indian1975: shift};
  });
  assert.ok(metrics.projections.utm47RoundTripMetres < 0.01);
  assert.equal(metrics.projections.altitude, 10);
  assert.ok(metrics.projections.indian1975.metres > 300);

  const importCheck = await page.evaluate(() => {
    const {zoning} = window.bangkok;
    const utm = '+proj=utm +zone=47 +datum=WGS84 +units=m';
    const original = window.ZONING_DATA.zones.features[0];
    const draft = {...original, properties: {...original.properties, plan: '2568-draft'}};
    const projected = turf.featureCollection([original, draft].map(feature => turf.polygon(
      feature.geometry.coordinates.map(ring => ring.map(point => proj4('EPSG:4326', utm, point))), feature.properties)));
    const converted = zoning.importZones(projected, 'EPSG:32647');
    const planControl = document.querySelector('#zone-plan');
    planControl.value = '2568-draft';
    planControl.dispatchEvent(new Event('change'));
    const result = zoning.setPlot(turf.bboxPolygon([100.5287, 13.7235, 100.5296, 13.7241]));
    const distant = zoning.setPlot(turf.bboxPolygon([100.57, 13.72, 100.571, 13.721]));
    zoning.setPlot();
    zoning.importZones(window.ZONING_DATA.zones, 'EPSG:4326');
    return {importedCount: converted.features.length, onDraft: result.plan === '2568-draft',
      draftHasNoRatios: result.zones.length === 1 && !result.zones[0].rule,
      insideStationMetres: result.station.metres, distantWithin500m: distant.station.within500m};
  });
  assert.deepEqual(importCheck, {importedCount: 2, onDraft: true, draftHasNoRatios: true,
    insideStationMetres: 0, distantWithin500m: false});
  metrics.importCheck = importCheck;
  metrics.tiles = {uniqueUrls: tiles.size, cachedTiles};
  metrics.consoleErrors = consoleErrors;
  metrics.pageErrors = pageErrors;
  metrics.failedRequests = failedRequests;
  metrics.mapErrors = await page.evaluate(() => window.bangkok.errors);
  await fs.writeFile(new URL('../data/validation.json', import.meta.url), `${JSON.stringify(metrics, null, 2)}\n`);
  assert.deepEqual([...consoleErrors, ...pageErrors, ...failedRequests, ...metrics.mapErrors], []);
  console.log(JSON.stringify(metrics, null, 2));
} catch (error) {
  console.error(JSON.stringify({consoleErrors, pageErrors, failedRequests}, null, 2));
  throw error;
} finally {
  await browser.close();
}
