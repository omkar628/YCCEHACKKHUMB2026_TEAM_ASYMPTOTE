import { chromium } from "@playwright/test";
import assert from "node:assert/strict";
const browser = await chromium.launch({
  channel: "chrome",
  headless: true,
  args: ["--enable-unsafe-swiftshader"],
});
try {
  const page = await browser.newPage({
    viewport: { width: 1420, height: 1150 },
  });
  page.setDefaultTimeout(12000);
  const failures = [];
  page.on("pageerror", (e) => failures.push(e.message));
  await page.goto("http://localhost:3000/#pipeline");
  const trace = page.locator(".trace");
  await trace.waitFor();
  await page.waitForLoadState("networkidle");
  const m = await (
    await page.request.get(
      "http://localhost:8000/api/data/status?region=nagpur_same_orbit",
    )
  ).json();
  const point = m.points[0];
  const p = await (
    await page.request.get(
      "http://localhost:8000/api/spectral/pixel?region=" +
        m.key +
        "&lat=" +
        point.lat +
        "&lon=" +
        point.lon,
    )
  ).json();
  const score = Object.entries(p.evidence).reduce(
    (sum, [k, v]) => sum + v * m.weights[k],
    0,
  );
  assert(Math.abs(score - p.score) < 0.001);
  assert((await trace.innerText()).includes(p.score.toFixed(2)));
  await page
    .locator("main")
    .screenshot({
      path: "../assets/result-pipeline.png",
      animations: "disabled",
    });
  for (const k of Object.keys(m.definitions)) {
    await page.getByLabel("Explain index").selectOption(k);
    assert.equal(
      await page.locator(".sum strong").first().innerText(),
      p.delta[k].toFixed(4),
    );
  }
  for (const [i, route] of [
    "spectral/pixel",
    "data/status",
    "tiles/",
    "reports/generate",
  ].entries()) {
    await page.locator(".traceActions button").nth(i).click();
    assert((await page.locator(".tracePath code").innerText()).includes(route));
  }
  await page.locator("nav").getByText("Map Explorer").click();
  await page.waitForSelector(".map[data-ms]");
  await page.locator(".maplibregl-canvas").click();
  await page.waitForLoadState("networkidle");
  const xy = await page.locator(".inspector .mono").innerText();
  await page.getByText("How was this calculated?").click();
  assert((await trace.innerText()).includes(xy));
  await page
    .getByLabel("Region", { exact: true })
    .selectOption("r_25.318_82.974");
  await page.locator(".trace .warning").waitFor();
  assert.equal(await page.locator(".contribution").count(), 0);
  await page.setViewportSize({ width: 390, height: 844 });
  await page
    .getByLabel("Region", { exact: true })
    .selectOption("nagpur_same_orbit");
  await page.locator(".contribution").first().waitFor();
  assert(
    await page.evaluate(
      () => document.documentElement.scrollWidth <= innerWidth,
    ),
  );
  assert.deepEqual(failures, []);
  console.log(
    "Validated pixel, six calculations, score, four actions, map navigation, exclusions and mobile layout.",
  );
} finally {
  await browser.close();
}
