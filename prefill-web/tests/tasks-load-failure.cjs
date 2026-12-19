// Build @prefill/web first. Set PLAYWRIGHT_MODULE and CHROMIUM_BIN if needed.
const assert = require("node:assert/strict");
const { readFile } = require("node:fs/promises");
const { join } = require("node:path");
const { chromium } = require(process.env.PLAYWRIGHT_MODULE || "playwright");

const root = join(__dirname, "..", "dist");
const types = { html: "text/html", js: "text/javascript", css: "text/css", woff2: "font/woff2" };
const origin = "http://prefill.test";

async function serveBuild(context) {
  // Intercept requests locally so the test needs no listening port or network.
  await context.route("**/*", async (route) => {
    const url = new URL(route.request().url());
    const path = url.pathname;
    if (path.includes("/bugs/")) return route.fulfill({ status: 200, json: {} });
    if (url.origin !== origin) return route.abort();
    if (path.includes("/api/")) return route.fulfill({ status: 401, json: {} });
    const asset = path.startsWith("/notes/assets/") && !path.includes("..") ? path.slice("/notes/".length) : null;
    const file = asset || "index.html";
    try {
      const body = await readFile(join(root, file));
      return route.fulfill({ body, contentType: types[file.split(".").at(-1)] || "application/octet-stream" });
    } catch {
      return route.fulfill({ status: 404 });
    }
  });
}

(async () => {
  let browser;
  try {
    browser = await chromium.launch({ executablePath: process.env.CHROMIUM_BIN || undefined });
    for (const pattern of ["**/notes/assets/tasks-*.js", "**/notes/assets/geist-mono-*.css"]) {
      const context = await browser.newContext({ serviceWorkers: "block" });
      await serveBuild(context);
      const page = await context.newPage();
      const logged = [];
      page.on("console", (message) => logged.push(message.text()));
      let attempts = 0;
      let navigations = 0;
      let fail = true;
      page.on("framenavigated", (frame) => { if (frame === page.mainFrame()) navigations++; });
      await page.route(pattern, (route) => { attempts++; return fail ? route.abort() : route.fallback(); });
      await page.goto(origin + "/tasks/login");
      await page.getByRole("heading", { name: "Tasks couldn’t load" }).waitFor();
      assert.ok(attempts >= 1);
      assert.equal(navigations, 1, "Recovery must wait for a click");
      assert.ok(logged.some((text) => /Failed to fetch dynamically imported module|Unable to preload CSS/.test(text)), "Original error was logged");
      fail = false;
      await Promise.all([
        page.waitForNavigation(),
        page.getByRole("button", { name: "Reload Tasks" }).click(),
      ]);
      await page.getByRole("heading", { name: "Sign in to prefill Tasks" }).waitFor();
      assert.equal(navigations, 2);
      await context.close();
      console.log(pattern + " recovered after click");
    }

    const context = await browser.newContext({ serviceWorkers: "block" });
    await serveBuild(context);
    const page = await context.newPage();
    await page.route("**/notes/assets/tasks-*.js", (route) => route.fulfill({
      contentType: "text/javascript", body: 'throw new Error("Unrelated Tasks failure")',
    }));
    const error = page.waitForEvent("console", { predicate: (message) => message.text().includes("Unrelated Tasks failure") });
    await page.goto(origin + "/tasks/login");
    await error;
    assert.equal(await page.getByRole("button", { name: "Reload Tasks" }).count(), 0);
    await context.close();
    console.log("Unrelated Tasks errors retain normal handling");
  } finally {
    if (browser) await browser.close();
  }
})().catch((error) => {
  console.error(error);
  process.exitCode = 1;
});
