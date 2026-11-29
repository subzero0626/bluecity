import assert from "node:assert/strict";
import puppeteer from "puppeteer-core";

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

const browser = await puppeteer.launch({
  executablePath: "/usr/bin/google-chrome-stable",
  headless: true,
  args: ["--no-sandbox", "--disable-gpu", "--window-size=1400,900"],
  defaultViewport: { width: 1400, height: 900 },
});

const page = await browser.newPage();
await page.goto("http://127.0.0.1:8080/", { waitUntil: "domcontentloaded" });
await page.evaluate(() => localStorage.clear());
await page.reload({ waitUntil: "domcontentloaded" });
await sleep(300);

async function readHud() {
  return page.evaluate(() => ({
    status: document.getElementById("status").textContent,
    roads: document.getElementById("metricRoads").textContent,
    buildings: document.getElementById("metricBuildings").textContent,
    segments: document.getElementById("metricSegments").textContent,
  }));
}

await page.mouse.move(700, 360);
await page.mouse.down({ button: "left" });
await page.mouse.move(1100, 360, { steps: 16 });
await page.mouse.move(1100, 680, { steps: 16 });
await page.screenshot({ path: "/opt/cursor/artifacts/road-feel-preview.png" });
await page.mouse.up({ button: "left" });
await sleep(200);

const bent = await readHud();
assert.match(bent.status, /도로 생성/, JSON.stringify(bent));
assert.match(bent.roads, /^1 \/ 5$/, JSON.stringify(bent));
assert.match(bent.segments, /세그먼트 [2-9]/, JSON.stringify(bent));
assert.match(bent.buildings, /^[1-9]\d* \/ 10$/, JSON.stringify(bent));

await page.mouse.move(760, 250);
await page.mouse.down({ button: "left" });
await page.mouse.move(760, 620, { steps: 18 });
await page.screenshot({ path: "/opt/cursor/artifacts/road-feel-junction.png" });
await page.mouse.up({ button: "left" });
await sleep(200);

const crossed = await readHud();
assert.match(crossed.roads, /^2 \/ 5$/, JSON.stringify(crossed));
assert.match(crossed.segments, /세그먼트 [3-9]/, JSON.stringify(crossed));
assert.match(crossed.status, /도로 생성|교차/, JSON.stringify(crossed));

await page.screenshot({ path: "/opt/cursor/artifacts/road-feel-result.png" });
await browser.close();
console.log("Browser road-feel verification passed");
console.log(JSON.stringify({ bent, crossed }, null, 2));
