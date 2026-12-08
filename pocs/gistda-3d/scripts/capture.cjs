const fs = require("node:fs/promises");
const path = require("node:path");
const { pathToFileURL } = require("node:url");
const { chromium } = require(process.env.GISTDA_PLAYWRIGHT_MODULE || "playwright");

const root = path.resolve(__dirname, "..");
const output = path.join(root, "data", "file-preview");

async function capture() {
  await fs.mkdir(output, { recursive: true });
  const browser = await chromium.launch({
    args: ["--use-gl=angle", "--use-angle=swiftshader", "--enable-unsafe-swiftshader"],
  });
  try {
    const page = await browser.newPage({ viewport: { width: 1280, height: 800 } });
    const results = [];
    for (const view of ["silom", "bang-na"]) {
      const errors = [];
      const onConsole = (message) => {
        if (message.type() === "error" || message.type() === "warning") {
          errors.push(`${message.type()}: ${message.text()}`);
        }
      };
      const onPageError = (error) => errors.push(`pageerror: ${error.stack || error.message}`);
      const onRequestFailed = (request) => {
        const url = new URL(request.url());
        errors.push(`requestfailed: ${url.origin}${url.pathname} ${request.failure()?.errorText}`);
      };
      page.on("console", onConsole);
      page.on("pageerror", onPageError);
      page.on("requestfailed", onRequestFailed);
      const url = pathToFileURL(path.join(root, "index.html"));
      url.searchParams.set("view", view);
      await page.goto(url.href, { waitUntil: "load", timeout: 30000 });
      await page.locator("html[data-ready=true]").waitFor({ timeout: 10000 });
      await page.locator("#status").evaluate(() => new Promise((resolve) => {
        requestAnimationFrame(() => requestAnimationFrame(resolve));
      }));
      await page.screenshot({ path: path.join(output, `${view}.png`) });
      results.push({
        view,
        protocol: new URL(page.url()).protocol,
        renderer: await page.locator("#renderer").textContent(),
        status: await page.locator("#status").textContent(),
        errors,
      });
      page.off("console", onConsole);
      page.off("pageerror", onPageError);
      page.off("requestfailed", onRequestFailed);
    }
    await fs.writeFile(path.join(output, "console.json"),
      JSON.stringify({ chromium: browser.version(), results }, null, 2) + "\n");
  } finally {
    await browser.close();
  }
}

capture().catch((error) => {
  console.error(error);
  process.exitCode = 1;
});
