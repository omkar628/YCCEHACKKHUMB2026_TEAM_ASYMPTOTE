// Run against the prepared Nagpur demo. Makes two real Groq calls (English and Marathi).
import { chromium } from "@playwright/test";
import assert from "node:assert/strict";

const browser = await chromium.launch({
  channel: "chrome",
  headless: true,
  args: ["--enable-unsafe-swiftshader"],
});
const page = await browser.newPage({ viewport: { width: 1400, height: 910 } });
page.setDefaultTimeout(30000);
const panel = page.locator(".advice");
const url = "/api/spectral/farmer-advice";
let sent = 0;
const errors = [];
page.on("pageerror", (e) => errors.push(e.message));
page.on("request", (req) => {
  if (req.url().endsWith(url)) sent++;
});
async function verify(action, lang, source) {
  const received = page.waitForResponse((r) => r.url().endsWith(url));
  await action();
  const response = await received;
  assert.equal(response.status(), 200);
  const data = await response.json();
  const { region, lat, lon, language, ...extras } = response
    .request()
    .postDataJSON();
  assert.deepEqual(extras, {});
  assert.equal(language, lang);
  assert.equal(data.language, lang);
  assert.equal(data.source, source);
  const pixel = await (
    await page.request.get("http://localhost:3000/api/spectral/pixel", {
      params: { region, lat, lon },
    })
  ).json();
  assert.equal(data.lat, pixel.lat);
  assert.equal(data.lon, pixel.lon);
  for (const name of ["NDVI", "NDRE", "EVI", "SAVI", "MSI", "NDMI"]) {
    assert.deepEqual(data.indices[name], {
      t1: pixel.dates[0].indices[name],
      t2: pixel.dates[1].indices[name],
      delta: pixel.delta[name],
    });
  }
  await panel.getByText(data.summary, { exact: true }).waitFor();
  assert.equal(await panel.locator(".advice-part").count(), 3);
  if (lang === "mr") assert.match(data.next_step, /[ऀ-ॿ]/);
  if (source === "local")
    assert.ok(!data.is_valid_farmland && data.rejection_reason);
  else assert.ok(data.is_valid_farmland);
  console.log(
    language,
    source,
    lat,
    lon,
    data.stress_class,
    data.summary,
    data.signals,
    data.next_step,
  );
  await panel.screenshot({
    path: "../.run/advice-" + source + "-" + lang + ".png",
  });
}
try {
  await page.goto("http://localhost:3000");
  await page.locator(".site").first().waitFor();
  await page.waitForLoadState("networkidle");
  assert.equal(sent, 0);
  await verify(() => page.locator(".site").first().click(), "en", "groq");
  await verify(
    () => panel.getByText("मराठी", { exact: true }).click(),
    "mr",
    "groq",
  );
  await panel.getByText("English", { exact: true }).click();
  await page.locator(".map[data-ms]").waitFor();
  await verify(() => page.locator(".maplibregl-canvas").click(), "en", "local");
  assert.equal(sent, 3);
  let status = 429;
  await page.route("**" + url, (route) =>
    route.fulfill({ status, json: { detail: "test" } }),
  );
  await panel.getByText("मराठी", { exact: true }).click();
  await panel
    .getByRole("alert")
    .getByText(/मर्यादा/)
    .waitFor();
  status = 503;
  await panel.getByRole("button", { name: "पुन्हा प्रयत्न करा" }).click();
  await panel
    .getByRole("alert")
    .getByText(/सर्व्हरवर/)
    .waitFor();
  // A new click must immediately replace a pending result. Hold the first
  // advisory while both the spectrum and the next selection finish.
  await page.getByText("Inspect spectrum", { exact: true }).click();
  await page.locator("#spectrum canvas").waitFor();
  await page.locator(".map[data-ms]").waitFor();
  assert.equal(
    await panel
      .getByText("मराठी", { exact: true })
      .getAttribute("aria-pressed"),
    "true",
  );
  await page.unroute("**" + url);
  let release;
  const pending = new Promise((resolve) => {
    release = resolve;
  });
  let attempts = 0;
  await page.route("**" + url, async (route) => {
    const first = ++attempts === 1;
    if (first) await pending;
    await route.fulfill({
      json: {
        source: "local",
        summary: first ? "Old selection" : "Latest selection",
        signals: "Test signal",
        next_step: "Test check",
      },
    });
  });
  const click = async (offset) => {
    const canvas = page.locator(".maplibregl-canvas");
    await canvas.scrollIntoViewIfNeeded();
    const box = await canvas.boundingBox();
    const sent = page.waitForRequest((req) => req.url().endsWith(url));
    await canvas.click({
      position: { x: box.width / 2 + offset, y: box.height / 2 },
    });
    return (await sent).postDataJSON();
  };
  const first = await click(12);
  await panel.locator(".advice-loading").waitFor();
  assert.ok(
    (await page.locator("#spectrum").locator("..").innerText()).includes(
      first.lon.toFixed(5),
    ),
  );
  const last = await click(24);
  assert.notEqual(first.lon, last.lon);
  await panel.getByText("Latest selection").waitFor();
  release();
  await page.waitForLoadState("networkidle");
  assert.equal(await panel.getByText("Old selection").count(), 0);
  await page.setViewportSize({ width: 390, height: 844 });
  assert.ok(
    await page.evaluate(
      () => document.documentElement.scrollWidth <= innerWidth,
    ),
  );
  assert.deepEqual(errors, []);
  console.log("Fallback, stale response and mobile checks passed");
} finally {
  await browser.close();
}
