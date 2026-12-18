import { chromium } from "@playwright/test";
import assert from "node:assert/strict";
const browser = await chromium.launch({
  channel: "chrome",
  headless: true,
  args: ["--enable-unsafe-swiftshader"],
});
const page = await browser.newPage({ viewport: { width: 1400, height: 910 } });
page.setDefaultTimeout(20000);
const errors = [];
page.on("pageerror", (e) => {
  console.log("error", e.message);
  errors.push(e.message);
});
page.on("console", (m) => {
  if (m.type() === "error") console.log("browser", m.text().slice(0, 250));
});
const snap = (name) => page.screenshot({ path: "../.run/" + name + ".png" });
const nav = async (name) =>
  page.locator("nav").getByText(name, { exact: true }).click();
const select = (name, value) =>
  page.getByLabel(name, { exact: true }).selectOption(value);
const loadMap = () => page.waitForSelector(".map[data-ms]", { timeout: 35000 });
try {
  await page.goto("http://localhost:3000");
  await page.locator("h1").waitFor();
  await page.waitForLoadState("networkidle");
  await snap("home");
  console.log("initial", await page.locator("h1").innerText());
  await nav("Map Explorer");
  await loadMap();
  console.log(
    "map to idle ms",
    await page.locator(".map").getAttribute("data-ms"),
  );
  await snap("map");
  for (const layer of [
    "rgb",
    "NDVI",
    "NDRE",
    "EVI",
    "SAVI",
    "NDMI",
    "MSI",
    "persistent",
    "stress",
  ]) {
    const response = page.waitForResponse(
      (r) => r.url().includes("/" + layer + "/1/") && r.status() === 200,
    );
    await select("Map layer", layer);
    await response;
    await page.waitForFunction(() => !document.querySelector(".mapmsg"));
  }
  await page.locator('input[aria-label="Layer opacity"]').press("ArrowLeft");
  await page.getByRole("button", { name: "Zoom in" }).click();
  await page.getByLabel("Fit study area", { exact: true }).click();
  await select("Map layer", "NDRE");
  await select("Map date", "0");
  await page.waitForLoadState("networkidle");
  await page.locator(".maplibregl-canvas").click();
  await page.waitForLoadState("networkidle");
  await page.getByText("Inspect spectrum", { exact: true }).click();
  await page.locator("#spectrum canvas").waitFor();
  await loadMap();
  await page.waitForLoadState("networkidle");
  await snap("lab");
  await select("Wavelength", "7");
  await page.getByLabel("Other date").uncheck();
  await page.getByLabel("Other date").check();
  await page.getByLabel("High-vigor reference").uncheck();
  await page.getByLabel("High-vigor reference").check();
  await page.locator("#spectrum canvas").hover();
  await page.mouse.wheel(0, -160);
  const times = await page.evaluate(async () => {
    const map = document.querySelector(".maplibregl-canvas");
    const graph = document.querySelector("#spectrum");
    const samples = [];
    map.scrollIntoView({ block: "center" });
    await new Promise((r) => setTimeout(r, 300));
    for (let i = 0; i < 9; i++) {
      const b = map.getBoundingClientRect(),
        x = b.left + b.width / 2 + 10 * i,
        y = b.top + b.height / 2;
      const start = performance.now();
      const done = new Promise((resolve) => {
        const obs = new MutationObserver(() => {
          if (!document.querySelector(".mapmsg")) {
            obs.disconnect();
            requestAnimationFrame(() =>
              requestAnimationFrame(() => resolve(performance.now() - start)),
            );
          }
        });
        obs.observe(graph, {
          attributes: true,
          attributeFilter: ["data-draw"],
        });
      });
      for (const type of ["mousedown", "mouseup", "click"])
        map.dispatchEvent(
          new MouseEvent(type, {
            bubbles: true,
            view: window,
            clientX: x,
            clientY: y,
            button: 0,
          }),
        );
      samples.push([
        Math.round(
          await Promise.race([
            done,
            new Promise((r) => setTimeout(() => r(-1), 3000)),
          ]),
        ),
        Number(graph.dataset.draw).toFixed(1),
      ]);
    }
    return samples;
  });
  console.log("click through paint and chart setOption (ms)", times);
  assert(times.every(([n]) => n > 0));
  const download = page.waitForEvent("download");
  await page.getByText("CSV", { exact: true }).click();
  await (await download).saveAs("../.run/curves.csv");
  await nav("Temporal Intelligence");
  await page.locator("#history canvas").waitFor();
  await page.getByText("Δ NDVI", { exact: true }).click();
  await loadMap();
  await nav("Field Reports");
  await select("Report date", "0");
  await page.getByText("Generate PDF").click();
  const pdf = page.waitForEvent("download");
  await page.locator(".file").first().click();
  await (await pdf).saveAs("../.run/report.pdf");
  await nav("Data Observatory");
  await page.getByText("NASA EMIT · EMITL2ARFL V001").waitFor();
  await select("Region", "r_25.318_82.974");
  await page.locator(".warning").waitFor();
  await page.setViewportSize({ width: 390, height: 844 });
  await page.getByLabel("Navigation", { exact: true }).click();
  await nav("Mission Control");
  await select("Region", "kalmeshwar");
  await page
    .getByText("Kalmeshwar", { exact: true })
    .filter({ visible: true })
    .first()
    .waitFor();
  await page.waitForLoadState("networkidle");
  await snap("mobile");
  assert(
    await page.evaluate(
      () => document.documentElement.scrollWidth <= innerWidth,
    ),
  );
  await page.getByLabel("Navigation", { exact: true }).click();
  await nav("Map Explorer");
  await loadMap();
  await snap("mobilemap");
  assert(
    await page.evaluate(
      () => document.documentElement.scrollWidth <= innerWidth,
    ),
  );
  await page.route("**/api/regions", (r) =>
    r.fulfill({ status: 503, body: "Offline" }),
  );
  await page.reload();
  await page.getByText("Data unavailable").waitFor();
  assert.equal(errors.length, 0);
  await page.goto("http://localhost:8000/docs");
  await page
    .getByText("ORBITAL AGRI INTELLIGENCE", { exact: false })
    .first()
    .waitFor();
  await page.locator('.opblock').first().waitFor()
  await snap("docs")
  console.log("UI checks passed");
} catch (e) {
  await snap("error");
  throw e;
} finally {
  await browser.close();
}