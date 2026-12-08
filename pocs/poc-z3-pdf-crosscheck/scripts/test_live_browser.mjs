/**
 * Headless Playwright/Chromium test for Task B (live browser access to BMA ArcGIS).
 *
 * 1. Tests live-check.html via file:// URL (origin "null") to verify CORS behavior.
 * 2. Tests live-check.html via a temporary inline Node http static server (closed right after),
 *    recording GeoJSON query latencies (median of 5), feature count, MapServer/export tile
 *    latencies, CORS headers, and saving live-screenshot.png.
 */
import fs from 'node:fs/promises';
import http from 'node:http';
import { createRequire } from 'node:module';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const require = createRequire(import.meta.url);
const __dirname = path.dirname(fileURLToPath(import.meta.url));
const POC_DIR = path.resolve(__dirname, '..');
const DATA_DIR = path.join(POC_DIR, 'data');

const playwrightCorePath = path.resolve(
  POC_DIR,
  '../poc-a-maplibre-open/data/tools/node_modules/playwright-core'
);
const playwright = require(playwrightCorePath);

const CHROMIUM_PATH =
  process.env.POC_CHROMIUM ||
  'C:/Users/ajith/AppData/Local/ms-playwright/chromium-1234/chrome-win64/chrome.exe';

function median(nums) {
  if (!nums.length) return null;
  const s = [...nums].sort((a, b) => a - b);
  const m = Math.floor(s.length / 2);
  return s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2;
}

async function runMode(browser, targetUrl, screenshotPath) {
  const context = await browser.newContext({ viewport: { width: 1280, height: 860 }, deviceScaleFactor: 1 });
  const page = await context.newPage();

  const consoleErrors = [];
  const pageErrors = [];
  const failedRequests = [];
  const exportTiles = [];
  const queryResponses = [];
  const reqStart = new Map();

  page.on('console', (msg) => {
    if (msg.type() === 'error') consoleErrors.push(msg.text());
  });
  page.on('pageerror', (err) => pageErrors.push(err.message));
  page.on('request', (req) => {
    reqStart.set(req, performance.now());
  });
  page.on('requestfailed', (req) => {
    const errText = req.failure()?.errorText || 'unknown';
    if (errText !== 'net::ERR_ABORTED') {
      failedRequests.push({ url: req.url(), errorText: errText });
    }
  });
  page.on('response', async (resp) => {
    const url = resp.url();
    const t0 = reqStart.get(resp.request());
    const headers = resp.headers();
    if (url.includes('/MapServer/export')) {
      let bodyLen = null;
      try {
        const buf = await resp.body();
        bodyLen = buf.length;
      } catch {}
      const dt = t0 != null ? Number((performance.now() - t0).toFixed(1)) : null;
      exportTiles.push({
        status: resp.status(),
        latencyMs: dt,
        contentType: headers['content-type'] || '',
        acao: headers['access-control-allow-origin'] ?? null,
        bytes: bodyLen,
      });
    } else if (url.includes('/MapServer/7/query')) {
      const dt = t0 != null ? Number((performance.now() - t0).toFixed(1)) : null;
      queryResponses.push({
        status: resp.status(),
        latencyMs: dt,
        acao: headers['access-control-allow-origin'] ?? null,
        acac: headers['access-control-allow-credentials'] ?? null,
      });
    }
  });

  await page.goto(targetUrl, { waitUntil: 'domcontentloaded', timeout: 60000 });
  await page.waitForFunction(() => window.LIVE_CHECK?.done === true, null, { timeout: 60000 });

  // Wait for MapLibre raster tiles and vector overlay to finish rendering
  try {
    await page.waitForFunction(
      () => {
        const lc = window.LIVE_CHECK;
        return lc?.map && lc.map.loaded() && lc.map.areTilesLoaded();
      },
      null,
      { timeout: 30000, polling: 250 }
    );
  } catch {
    // Capture state even if tiles fail or time out (e.g. CORS block on file://)
  }
  await page.waitForTimeout(500);

  if (screenshotPath) {
    await page.screenshot({ path: screenshotPath });
  }

  const pageResult = await page.evaluate(() => {
    const { map, ...rest } = window.LIVE_CHECK;
    return rest;
  });

  await context.close();

  const okTiles = exportTiles.filter((t) => t.status === 200 && t.latencyMs != null);
  return {
    targetUrl,
    ...pageResult,
    consoleErrors,
    pageErrors,
    failedRequests,
    queryCorsHeaders: queryResponses,
    exportTileSummary: {
      totalResponses: exportTiles.length,
      okCount: okTiles.length,
      medianLatencyMs: okTiles.length ? Number(median(okTiles.map((t) => t.latencyMs)).toFixed(1)) : null,
      minLatencyMs: okTiles.length ? Math.min(...okTiles.map((t) => t.latencyMs)) : null,
      maxLatencyMs: okTiles.length ? Math.max(...okTiles.map((t) => t.latencyMs)) : null,
      acaoSeen: [...new Set(exportTiles.map((t) => t.acao))],
      sampleBytes: okTiles.slice(0, 5).map((t) => t.bytes),
    },
  };
}

async function main() {
  await fs.mkdir(DATA_DIR, { recursive: true });
  const htmlPath = path.join(POC_DIR, 'live-check.html');
  const htmlBytes = await fs.readFile(htmlPath);

  const browser = await playwright.chromium.launch({
    executablePath: CHROMIUM_PATH,
    args: [
      '--no-proxy-server',
      '--use-gl=angle',
      '--use-angle=swiftshader',
      '--enable-unsafe-swiftshader',
      '--disable-gpu-shader-disk-cache',
    ],
  });

  let server = null;
  try {
    const fileUrl = new URL('../live-check.html', import.meta.url).href;
    const fileResult = await runMode(browser, fileUrl, path.join(POC_DIR, 'live-screenshot.png'));

    // Also test over http://127.0.0.1 using an inline temporary static server closed right after
    server = http.createServer((req, res) => {
      res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' });
      res.end(htmlBytes);
    });
    await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
    const { port } = server.address();
    const httpUrl = `http://127.0.0.1:${port}/live-check.html`;
    const httpResult = await runMode(browser, httpUrl, path.join(DATA_DIR, 'live_http_check.png'));

    // If file:// succeeded cleanly too, copy or keep live-screenshot from http (or note both)
    const report = {
      browserVersion: browser.version(),
      fileMode: fileResult,
      httpMode: httpResult,
    };
    const outPath = path.join(DATA_DIR, 'live_browser_metrics.json');
    await fs.writeFile(outPath, JSON.stringify(report, null, 2) + '\n', 'utf-8');
    console.log(JSON.stringify(report, null, 2));
  } finally {
    if (server) {
      await new Promise((resolve) => server.close(resolve));
    }
    await browser.close();
  }
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
