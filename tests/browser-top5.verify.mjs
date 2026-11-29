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
await page.goto("http://127.0.0.1:8080/", { waitUntil: "networkidle0" });

const hud = await page.evaluate(() => ({
  snap: document.body.innerText.includes("15°"),
  minLen: document.body.innerText.includes("12"),
  metrics: Boolean(
    document.getElementById("metricRoads") &&
      document.getElementById("metricBuildings") &&
      document.getElementById("metricIntersections")
  ),
  undo: Boolean(document.getElementById("undoBtn")),
  status: document.getElementById("status")?.textContent || "",
}));

assert.equal(hud.snap, true);
assert.equal(hud.minLen, true);
assert.equal(hud.metrics, true);
assert.equal(hud.undo, true);

async function dragRoad(x1, y1, x2, y2) {
  await page.mouse.move(x1, y1);
  await page.mouse.down({ button: "left" });
  await page.mouse.move(x2, y2, { steps: 12 });
  await page.mouse.up({ button: "left" });
  await sleep(150);
}

await dragRoad(500, 450, 900, 450);
const afterRoad = await page.evaluate(() => ({
  status: document.getElementById("status").textContent,
  roads: document.getElementById("metricRoads").textContent,
  buildings: document.getElementById("metricBuildings").textContent,
  state: {
    roads: window.__DEBUG ? null : null,
  },
}));

// Access app state through button side effects / HUD text.
assert.match(afterRoad.status, /도로 생성/);
assert.match(afterRoad.buildings, /건물 [1-9]/);

await page.click("#undoBtn");
await sleep(100);
const afterUndo = await page.evaluate(() => ({
  status: document.getElementById("status").textContent,
  roads: document.getElementById("metricRoads").textContent,
  buildings: document.getElementById("metricBuildings").textContent,
}));
assert.match(afterUndo.status, /되돌렸/);
assert.match(afterUndo.roads, /도로 0 \/ 5/);
assert.match(afterUndo.buildings, /건물 0 \/ 10/);

await dragRoad(520, 430, 880, 470);
await page.click("#saveBtn");
await sleep(80);
await page.click("#clearBtn");
await sleep(80);
await page.click("#saveBtn");
const emptySave = await page.evaluate(() => document.getElementById("status").textContent);
assert.match(emptySave, /빈 월드/);

await page.click("#loadBtn");
await sleep(80);
const afterLoad = await page.evaluate(() => ({
  status: document.getElementById("status").textContent,
  roads: document.getElementById("metricRoads").textContent,
}));
assert.match(afterLoad.status, /불러오기 완료/);
assert.equal(/^도로 0 \/.*/.test(afterLoad.roads), false, `expected restored roads, got ${afterLoad.roads}`);

await page.screenshot({ path: "/tmp/bluecity-top5-verify.png", fullPage: true });
await browser.close();
console.log("Browser Top5 verification passed");
console.log("Screenshot: /tmp/bluecity-top5-verify.png");
