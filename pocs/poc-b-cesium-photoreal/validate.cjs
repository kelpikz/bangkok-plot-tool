const assert = require('node:assert/strict');
const { mkdir, writeFile } = require('node:fs/promises');
const path = require('node:path');
const { pathToFileURL } = require('node:url');
const playwrightPackage = process.env.PLAYWRIGHT_MODULE || 'playwright';
const { chromium } = require(playwrightPackage);

const folder = path.join(__dirname, 'screenshots');
const mode = process.env.CESIUM_CHECK ?? 'main';
const log = { console: [], failures: [], badResponses: [], google: [], osm: [], edits: [] };
const transferredTiles = [];
const measuredResponses = new Set();
const osmSpots = ['silom', 'bang-na', 'min-buri'];
let stage = 'startup';

function redact(text) {
  return text.replace(/([?&](?:key|access_token|session|token)=)[^\s&#"']+/gi, '$1[redacted]')
    .replace(/eyJ[A-Za-z0-9_.-]{30,}/g, '[ion token]').replace(/AIza[A-Za-z0-9_-]{30,}/g, '[Google key]');
}

function printableUrl(raw) {
  const url = new URL(raw);
  return url.protocol === 'file:' ? path.basename(url.pathname) : `${url.origin}${url.pathname}`;
}

function isGoogleTile(raw) {
  const url = new URL(raw);
  return url.hostname === 'tile.googleapis.com' && url.pathname.startsWith('/v1/3dtiles/');
}

function watch(page) {
  page.on('console', message => {
    if (message.type() === 'error' || message.type() === 'warning') {
      log.console.push({ stage, type: message.type(), message: redact(message.text()) });
    }
  });
  page.on('pageerror', error => log.console.push({ stage, type: 'pageerror', message: redact(error.message) }));
  page.on('requestfailed', request => {
    log.failures.push({ stage, target: printableUrl(request.url()), error: request.failure().errorText });
  });
  page.on('response', response => {
    const status = response.status();
    const target = printableUrl(response.url());
    if (status >= 400) log.badResponses.push({ stage, status, target });
    if ((stage !== 'startup' && stage !== 'google/silom') || !isGoogleTile(response.url())) return;
    const pending = response.request().sizes().then(sizes => {
      transferredTiles.push({ root: target.endsWith('/root.json'), status, ...sizes });
    }).catch(error => log.failures.push({ stage: 'google/silom', target, error: redact(error.message) }));
    measuredResponses.add(pending);
  });
}

async function screenshot(page, name) {
  await page.screenshot({ path: path.join(folder, `${name}.png`), timeout: 30000 });
  return `screenshots/${name}.png`;
}

async function recordView(page, layer, id, fly = true) {
  stage = `${layer}/${id}`;
  await page.evaluate(([id, fly]) => bangkok.go(id, fly), [id, fly]);
  const state = await page.evaluate(() => bangkok.waitForTiles());
  state.screenshot = await screenshot(page, `${layer}-${id}`);
  if (layer === 'osm' && state.visibleTiles) state.features = await page.evaluate(() => bangkok.sampleOsmFeatures());
  log[layer].push(state);
  console.log(stage, JSON.stringify({ visibleTiles: state.visibleTiles, waitedMs: Math.round(state.waitedMs), settled: state.settled, error: state.error }));
}

async function recordPlot(page) {
  stage = 'google/silom plot';
  const pageStartedAt = await page.evaluate(() => performance.timeOrigin);
  await page.evaluate(async () => {
    await bangkok.showPlot(true, false);
    await bangkok.showPlot(false);
    await bangkok.waitForTiles();
  });
  log.plot = { uncut: await screenshot(page, 'plot-uncut') };
  await page.getByRole('button', { name: 'Show plot' }).click();
  log.plot.before = await page.evaluate(() => bangkok.waitForTiles());
  log.plot.before.screenshot = await screenshot(page, 'plot-before-move');
  await page.getByRole('button', { name: 'Move vertex' }).click();
  await page.waitForFunction(() => bangkok.snapshot().lastEdit?.moved === true);
  log.plot.after = await page.evaluate(() => bangkok.waitForTiles());
  log.plot.after.screenshot = await screenshot(page, 'plot-after-move');
  assert.ok(log.plot.before.massingReady && log.plot.after.massingReady, 'Massing primitives should be ready');
  assert.notDeepEqual(log.plot.before.massingPositions, log.plot.after.massingPositions);
  if (log.plot.before.ready) {
    assert.ok(log.plot.before.clipEnabled && log.plot.after.clipEnabled, 'WebGL 2 clipping should be active');
    assert.notDeepEqual(log.plot.before.clipPositions, log.plot.after.clipPositions);
  }
  log.edits.push(log.plot.after.lastEdit);
  for (let i = 0; i < 9; i++) log.edits.push(await page.evaluate(() => bangkok.moveVertex()));
  assert.equal(await page.evaluate(() => performance.timeOrigin), pageStartedAt);
  console.log(stage, JSON.stringify({ massingReady: log.plot.after.massingReady, edits: log.edits.length }));
}

async function recordDetail(page) {
  log.alternateViews = [];
  const bookmarks = await page.evaluate(() => bangkok.bookmarks);
  for (const { id } of bookmarks) {
    stage = `google/${id} heading 180`;
    await page.evaluate(id => bangkok.go(id, false, 180), id);
    const state = await page.evaluate(() => bangkok.waitForTiles());
    log.alternateViews.push({ ...state, screenshot: await screenshot(page, `google-${id}-south`) });
    console.log(stage, JSON.stringify({ settled: state.settled, visibleTiles: state.visibleTiles }));
  }
  stage = 'google/san-francisco control';
  await page.evaluate(() => {
    const spot = { id: 'san-francisco', name: 'San Francisco (control)', longitude: -122.4030, latitude: 37.7932 };
    bangkok.bookmarks.push(spot);
    document.getElementById('bookmark').add(new Option(spot.name, spot.id));
    return bangkok.go(spot.id, false);
  });
  log.control = await page.evaluate(() => bangkok.waitForTiles(45000));
  log.control.screenshot = await screenshot(page, 'google-san-francisco-control');
  console.log(stage, JSON.stringify({ settled: log.control.settled, visibleTiles: log.control.visibleTiles }));
}

async function checkCredentialRouting(browser, localEntry) {
  stage = 'credential routing (mocked responses)';
  const page = await browser.newPage();
  const checks = { googleQuery: false, ionForm: false };
  const deny = route => route.fulfill({
    status: 403,
    contentType: 'application/json',
    headers: { 'access-control-allow-origin': '*' },
    body: JSON.stringify({ message: 'Validation stub. No real credential was used.' }),
  });
  await page.route('https://tile.googleapis.com/v1/3dtiles/root.json*', async route => {
    checks.googleQuery = new URL(route.request().url()).searchParams.get('key') === 'poc-google-placeholder';
    await deny(route);
  });
  await page.route('https://api.cesium.com/v1/assets/2275207/endpoint*', async route => {
    checks.ionForm = new URL(route.request().url()).searchParams.get('access_token') === 'poc-ion-placeholder';
    await deny(route);
  });
  const url = new URL(localEntry.href);
  url.search = '?key=poc-google-placeholder&keyType=google';
  await page.goto(url.href);
  await page.waitForFunction(() => window.bangkok?.snapshot().error?.code === 403);
  await page.getByText('Tile credentials', { exact: true }).click();
  await page.getByLabel('Credential type').selectOption('ion');
  await page.getByLabel('Key or token').fill('poc-ion-placeholder');
  await page.getByRole('button', { name: 'Apply credential' }).click();
  await page.waitForFunction(() => window.bangkok?.snapshot().error?.code === 403);
  assert.deepEqual(checks, { googleQuery: true, ionForm: true });
  log.credentialRouting = checks;
  await page.close();
  console.log(stage, JSON.stringify(checks));
}

async function run() {
  await mkdir(folder, { recursive: true });
  const args = ['--enable-unsafe-swiftshader', '--use-angle=swiftshader'];
  if (process.env.CESIUM_ALLOW_FILE_ACCESS === '1') args.push('--allow-file-access-from-files');
  const browser = await chromium.launch({ executablePath: process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE, args });
  try {
    const page = await browser.newPage({ viewport: { width: 1360, height: 850 }, deviceScaleFactor: 1 });
    watch(page);
    const entry = pathToFileURL(path.join(__dirname, 'index.html'));
    if (process.env.CESIUM_TEST_KEY) entry.searchParams.set('key', process.env.CESIUM_TEST_KEY);
    if (process.env.CESIUM_TEST_KEY_TYPE) entry.searchParams.set('keyType', process.env.CESIUM_TEST_KEY_TYPE);
    await page.goto(entry.href);
    await page.waitForFunction(() => Boolean(window.bangkok));
    await page.evaluate(() => bangkok.ready);
    log.environment = await page.evaluate(() => {
      const gl = document.querySelector('#viewer canvas').getContext('webgl2');
      const info = gl.getExtension('WEBGL_debug_renderer_info');
      return { cesium: Cesium.VERSION, renderer: info && gl.getParameter(info.UNMASKED_RENDERER_WEBGL), userAgent: navigator.userAgent };
    });
    log.environment.browser = browser.version();
    log.environment.playwright = require(`${playwrightPackage}/package.json`).version;
    log.environment.viewport = page.viewportSize();
    log.environment.args = args;
    if (mode === 'detail') {
      await recordDetail(page);
      return;
    }
    if (mode === 'plot') {
      await recordPlot(page);
      await checkCredentialRouting(browser, entry);
      return;
    }
    const bookmarks = await page.evaluate(() => bangkok.bookmarks);
    await recordView(page, 'google', 'silom', false);
    stage = 'google/silom transfer complete';
    await Promise.all(measuredResponses);
    const successful = transferredTiles.filter(response => response.status >= 200 && response.status < 300);
    log.silomTransfer = {
      responses: successful.length,
      rootResponses: successful.filter(response => response.root).length,
      responseBodyBytes: successful.reduce((sum, response) => sum + response.responseBodySize, 0),
      responseBytesWithHeaders: successful.reduce((sum, response) => sum + response.responseBodySize + response.responseHeadersSize, 0),
      unsuccessfulResponses: transferredTiles.length - successful.length,
    };
    stage = 'google/silom orbit';
    log.orbit = await page.evaluate(() => bangkok.orbit());
    console.log(stage, JSON.stringify(log.orbit));
    for (const { id } of bookmarks.slice(1)) await recordView(page, 'google', id);

    await recordPlot(page);

    stage = 'osm/startup';
    await page.evaluate(async () => {
      await bangkok.go('silom', false);
      await bangkok.switchLayer('osm');
    });
    for (const id of osmSpots) await recordView(page, 'osm', id, id !== 'silom');
  } finally {
    await browser.close();
  }
}

run().catch(error => {
  log.validationError = redact(error.stack);
  console.error(log.validationError);
  process.exitCode = 1;
}).finally(() => {
  const logFile = { detail: 'validation-detail.json', plot: 'validation-plot.json' }[mode] ?? 'validation.json';
  return writeFile(path.join(__dirname, logFile), `${JSON.stringify(log, null, 2)}\n`);
});
