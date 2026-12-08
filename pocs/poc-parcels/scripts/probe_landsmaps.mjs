/**
 * Probe the anonymous public behavior of DOL LandsMaps (https://landsmaps.dol.go.th/)
 * using headless Microsoft Edge via the repo's playwright-core installation.
 *
 * Hard limits enforced:
 * - Anonymous visitor only (no sign-in, no ThaiID, no SmartLands Plus).
 * - Does not bypass CAPTCHAs, login tokens, rate limits, or IP blocks.
 * - Normal browser User-Agent with no personal identifying details.
 */

import { chromium } from '../../../app/node_modules/playwright-core/index.mjs';

const TARGET_URL = 'https://landsmaps.dol.go.th/';
const EDGE_PATH = process.env.BENCH_EDGE || 'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe';
const USER_AGENT =
  'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36';

async function main() {
  const browser = await chromium.launch({
    executablePath: EDGE_PATH,
    headless: true,
    args: ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader'],
  });

  const requests = [];
  const responses = [];
  const failures = [];

  try {
    const context = await browser.newContext({
      viewport: { width: 1440, height: 900 },
      userAgent: USER_AGENT,
      locale: 'th-TH',
    });
    const page = await context.newPage();

    page.on('request', req => {
      requests.push({ url: req.url(), method: req.method(), resourceType: req.resourceType() });
    });
    page.on('response', res => {
      responses.push({ url: res.url(), status: res.status(), contentType: res.headers()['content-type'] || '' });
    });
    page.on('requestfailed', req => {
      failures.push({ url: req.url(), errorText: req.failure()?.errorText || 'unknown' });
    });

    let navStatus = null;
    let navError = null;
    try {
      const resp = await page.goto(TARGET_URL, { waitUntil: 'domcontentloaded', timeout: 25_000 });
      navStatus = resp ? resp.status() : null;
      await page.waitForTimeout(5_000);
    } catch (err) {
      navError = err instanceof Error ? err.message : String(err);
    }

    const title = await page.title().catch(() => '');
    const bodyPreview = await page
      .evaluate(() => document.body?.innerText?.slice(0, 500) || '')
      .catch(() => '');

    console.log(
      JSON.stringify(
        {
          targetUrl: TARGET_URL,
          navStatus,
          navError,
          title,
          bodyPreview,
          requestCount: requests.length,
          requests: requests.slice(0, 50),
          responses: responses.slice(0, 50),
          failures,
        },
        null,
        2,
      ),
    );
  } finally {
    await browser.close();
  }
}

main().catch(err => {
  console.error(err);
  process.exitCode = 1;
});
