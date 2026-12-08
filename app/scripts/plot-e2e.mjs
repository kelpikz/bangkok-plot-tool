import assert from 'node:assert/strict';
import { access, mkdir } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import { chromium } from 'playwright-core';
import { installRouter, ORIGIN } from '../bench/lib/router.mjs';
import { EDGE, VIEWPORT } from '../bench/lib/session.mjs';
import { toMetres, validPlot } from '../src/plot/geometry.ts';
import { points } from './plot-test.mjs';

const dist = fileURLToPath(new URL('../dist', import.meta.url));
const cache = fileURLToPath(new URL('../bench/cache', import.meta.url));
const screenshots = new URL('../../pocs/poc-p2-plot-inspector/screenshots/', import.meta.url);
await mkdir(screenshots, { recursive: true });
const finalRules = await access(`${dist}/plot/rules-silom.json`).then(() => true, () => false);
const browser = await chromium.launch({
  executablePath: EDGE, headless: true,
  args: ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader'],
});

async function openMap(query = '', { stub = false, failOpenFreeMap = false } = {}) {
  const context = await browser.newContext({ viewport: VIEWPORT, serviceWorkers: 'block', locale: 'en-US' });
  const router = await installRouter(context, { distDir: dist, cacheDir: cache, mode: 'replay', strict: true });
  const page = await context.newPage();
  page.setDefaultTimeout(12_000);
  if (stub) await page.route('**/plot/rules-silom.json', route => route.fulfill({ status: 404, body: '' }));
  if (failOpenFreeMap) await page.route('https://tiles.openfreemap.org/styles/**', route => route.abort());
  const errors = [];
  page.on('pageerror', error => errors.push(error.message));
  await page.goto(`${ORIGIN}/?perf=1&hud=0&${query}`, { waitUntil: 'domcontentloaded' });
  await page.waitForFunction(() => window.__perf?.map?.getLayer('plot-study-outline'), null, { timeout: 25_000 });
  return { page, context, router, errors };
}

async function frame(page) {
  await page.evaluate(() => new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve))));
}

async function center(page, point, zoom = 17.5) {
  await page.evaluate(({ point, zoom }) => {
    window.__perf.map.jumpTo({ center: point, zoom, padding: { left: 0, top: 0, right: 350, bottom: 0 } });
  }, { point, zoom });
  await frame(page);
}

async function clickMap(page, point) {
  const { x, y } = await page.evaluate(point => window.__perf.map.project(point), point);
  await page.mouse.click(x, y);
}

async function screenshot(page, name) {
  const path = fileURLToPath(new URL(name, screenshots));
  await page.waitForFunction(() => window.__perf.map.areTilesLoaded(), null, { timeout: 12_000 });
  await frame(page);
  await page.screenshot({ path });
  console.log(path);
}

async function checkPanel(page) {
  const panel = page.getByRole('complementary', { name: 'Plot inspector' });
  const tab = name => panel.getByRole('tab', { name, exact: true }).click();
  const area = panel.getByTestId('plot-area');
  await area.waitFor();
  assert.match(await area.textContent(), /[\d,.]+ m²/);
  await tab('Plot');
  await panel.getByRole('heading', { name: 'Plot outline and dimensions', exact: true }).waitFor();
  const plotTab = panel.getByRole('tabpanel', { name: 'Plot', exact: true });
  assert.match(await plotTab.locator('.plot-metrics').textContent(), /Perimeter[\d,.]+ m/);
  await tab('Road');
  await panel.getByRole('heading', { name: 'Road', exact: true }).waitFor();
  const road = panel.locator('.plot-road').first();
  if (await road.count()) assert.match(await road.textContent(), /Frontage[\d,.]+ m/);
  await tab('Zoning');
  await panel.getByRole('heading', { name: 'Zoning rules', exact: true }).waitFor();
  assert.match(await panel.locator('.plot-plan').first().textContent(), /FAR\d+(\.\d+)?OSR\d+(\.\d+)?%/);
  assert.match(await panel.locator('.plot-compare').textContent(), /2568 draft/);
  assert.match(await panel.locator('.plot-station').textContent(), /[\d,.]+ m straight-line/);
  await page.waitForFunction(async () => (await window.__perf.map.getSource('plot-outline').getData()).features[0]?.geometry.type === 'Polygon');
  return { panel, area, tab };
}

async function findDrag(page) {
  const { rings, choices } = await page.evaluate(async () => {
    const map = window.__perf.map;
    const data = await map.getSource('plot-outline').getData();
    const choices = [];
    for (const marker of document.querySelectorAll('.plot-corner')) {
      const label = marker.getAttribute('aria-label');
      if (!label.startsWith('Plot corner ')) continue;
      const rect = marker.getBoundingClientRect();
      const x = rect.x + rect.width / 2;
      const y = rect.y + rect.height / 2;
      if (document.elementFromPoint(x, y) !== marker) continue;
      for (const [dx, dy] of [[18, 0], [-18, 0], [0, 18], [0, -18]]) {
        if (document.elementFromPoint(x + dx, y + dy)?.closest('.plot-panel, .search-panel')) continue;
        const point = map.unproject([x + dx, y + dy]);
        choices.push({ label, x, y, dx, dy, point: [point.lng, point.lat] });
      }
    }
    return { choices, rings: data.features[0].geometry.coordinates };
  });
  return choices.find(({ label, point }) => {
    const i = Number(label.split(' ').at(-1)) - 1;
    const next = rings.map((ring, index) => index !== 0 ? ring : ring.map(
      (vertex, j) => i === j || (i === 0 && j === ring.length - 1) ? point : vertex,
    ));
    return validPlot(next.map(ring => ring.map(toMetres)));
  });
}

try {
  const { page, context, router, errors } = await openMap();
  assert.ok(await page.evaluate(() => window.__perf.marks['style:fetched'] !== undefined));
  await page.getByRole('button', { name: 'English labels' }).click();
  assert.equal(await page.getByRole('button', { name: 'English labels' }).getAttribute('aria-pressed'), 'true');
  const search = page.getByRole('combobox', { name: 'Find a place in Thai or English' });
  await search.fill('Silom');
  await page.getByRole('option').first().waitFor();
  await search.fill('');
  await search.press('Escape');
  await search.blur();

  await center(page, [100.505, 13.729]);
  await clickMap(page, [100.505, 13.729]);
  await page.getByText(/Outside the inner Bangkok/).waitFor();

  for (const id of ['silom', 'sathorn-north', 'narrow-soi']) {
    const test = points.find(point => point.id === id);
    await center(page, test.point);
    const previous = await page.getByTestId('plot-area').textContent({ timeout: 400 }).catch(() => null);
    await clickMap(page, test.point);
    if (previous) await page.waitForFunction(prior => document.querySelector('[data-testid=plot-area]')?.textContent !== prior, previous);
    const { panel, tab } = await checkPanel(page);
    if (id === 'sathorn-north') {
      await tab('Road');
      await panel.getByText(/Width class conflict/).first().waitFor();
      if (finalRules) {
        const roadRule = panel.locator('#plot-panel-checks .plot-rule').filter({ hasText: /parking/i }).filter({ hasText: 'Road width ≥ 6 m' }).first();
        await panel.getByLabel('Width to use (m)').fill('4');
        await tab('Checks');
        await roadRule.locator('summary').click();
        await roadRule.getByText('fail', { exact: true }).waitFor();
        await tab('Road');
        await panel.getByLabel('Width to use (m)').fill('20');
        await tab('Checks');
        await roadRule.getByText('pass', { exact: true }).waitFor();
        await tab('Road');
        await panel.getByLabel('Width to use (m)').fill('');
        await tab('Zoning');
        await panel.evaluate(element => { element.querySelector('.plot-body').scrollTop = 0; });
      }
    }
    await screenshot(page, `${id}.png`);
    if (id === 'silom') {
      if (finalRules) {
        await panel.getByRole('button', { name: '2568 draft', exact: true }).click();
        assert.match(await panel.locator('.plot-plan').textContent(), /FAR10OSR3\.5%/);
        await panel.getByRole('button', { name: '2013 plan', exact: true }).click();
        await panel.getByText(/FAR bonuses/).first().click();
        await panel.locator('.plot-bonuses[open] .plot-rule-list li').first().waitFor();
        await panel.getByText(/FAR bonuses/).first().click();
      }
      await panel.evaluate(element => {
        const scroll = element.querySelector('.plot-body');
        const heading = element.querySelector('.plot-tabs');
        scroll.scrollTop += heading.getBoundingClientRect().top - scroll.getBoundingClientRect().top - 10;
      });
      await screenshot(page, 'zoning-rules.png');
    }
  }
  const { panel, area } = await checkPanel(page);
  const beforeDrag = await area.textContent();
  await panel.getByRole('button', { name: 'Edit corners' }).click();
  await page.locator('.plot-corner').first().waitFor();
  const drag = await findDrag(page);
  assert.ok(drag, 'A visible plot corner can be moved without an invalid polygon');
  await page.mouse.move(drag.x, drag.y);
  await page.mouse.down();
  await page.mouse.move(drag.x + drag.dx, drag.y + drag.dy, { steps: 8 });
  await page.mouse.up();
  await page.waitForFunction(prior => document.querySelector('[data-testid=plot-area]')?.textContent !== prior, beforeDrag);
  const afterDrag = await area.textContent();
  await screenshot(page, 'edited-corner.png');
  await panel.getByRole('button', { name: 'Done editing' }).click();

  await panel.getByRole('button', { name: 'Draw a plot' }).click();
  for (const coordinate of [[100.54049, 13.72656], [100.54070, 13.72656], [100.54070, 13.72672], [100.54049, 13.72672]]) {
    await clickMap(page, coordinate);
  }
  await page.getByText('Click at least three corners. 4 added.').waitFor();
  await panel.getByRole('button', { name: 'Finish plot' }).click();
  await panel.getByText(/Custom outline/).waitFor();
  await panel.getByRole('heading', { name: 'Zoning rules' }).waitFor();
  const afterDraw = await area.textContent();
  assert.ok(afterDraw !== afterDrag && afterDraw !== beforeDrag);
  await screenshot(page, 'drawn-plot.png');
  assert.deepEqual(errors, []);
  console.log(`Area changed from ${beforeDrag} to ${afterDrag} after dragging and to ${afterDraw} after drawing.`);
  console.log(`Rules in production: ${finalRules ? 'rules-silom.json' : 'rules-silom.stub.json'}.`);
  console.log(`Local tiles used by default. Remote tile requests: ${router.stats.tiles}.`);
  await context.close();

  const fallback = await openMap('basemap=openfreemap', { stub: true, failOpenFreeMap: true });
  const point = points[0].point;
  await center(fallback.page, point);
  await fallback.page.waitForFunction(() => {
    const map = window.__perf.map;
    return map.getSource('protomaps') && map.querySourceFeatures('protomaps', { sourceLayer: 'roads' }).length > 0;
  });
  await clickMap(fallback.page, point);
  await fallback.page.getByText(/Fallback rule table/).waitFor();
  await checkPanel(fallback.page);
  assert.deepEqual(fallback.errors, []);
  await fallback.context.close();
  console.log('OpenFreeMap failure switched to local Protomaps tiles. The rules stub loaded after a forced 404.');
} finally {
  await browser.close();
}
