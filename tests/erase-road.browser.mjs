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

async function drag(x1, y1, x2, y2) {
  await page.mouse.move(x1, y1);
  await page.mouse.down({ button: "left" });
  await page.mouse.move(x2, y2, { steps: 12 });
  await page.mouse.up({ button: "left" });
  await sleep(200);
}

function readHud() {
  return page.evaluate(() => ({
    roads: document.getElementById("metricRoads").textContent,
    buildings: document.getElementById("metricBuildings").textContent,
    mode: document.getElementById("modeChip").textContent,
    banned: /전력|인구|세금|신호등/.test(document.body.innerText),
  }));
}

await drag(700, 360, 1100, 360);
const drawn = await readHud();
assert.match(drawn.roads, /^1 \/ 5$/, JSON.stringify(drawn));
assert.match(drawn.buildings, /^[1-9]/, JSON.stringify(drawn));

await page.click("#eraseRoadBtn");
await sleep(100);
await page.mouse.move(900, 360);
await page.screenshot({ path: "/opt/cursor/artifacts/erase-road-hover.png" });
await page.mouse.click(900, 360);
await sleep(200);
await page.screenshot({ path: "/opt/cursor/artifacts/erase-road-gone.png" });

const erased = await readHud();
assert.equal(erased.banned, false, JSON.stringify(erased));
assert.match(erased.roads, /^0 \/ 5$/, JSON.stringify(erased));
assert.equal(erased.buildings, drawn.buildings, JSON.stringify({ drawn, erased }));
assert.match(erased.mode, /도로 지우기/, JSON.stringify(erased));

await page.keyboard.press("Escape");
await sleep(100);
await drag(760, 250, 760, 620);
const redrawn = await readHud();
assert.match(redrawn.roads, /^1 \/ 5$/, JSON.stringify(redrawn));
assert.match(redrawn.mode, /도로 그리기/, JSON.stringify(redrawn));
await page.click("#eraseRoadBtn");
await sleep(80);
const erasing = await page.$eval("#modeChip", (node) => node.textContent);
assert.match(erasing, /도로 지우기/);
await page.click("#eraseRoadBtn");
await sleep(80);
const drawing = await page.$eval("#modeChip", (node) => node.textContent);
assert.match(drawing, /도로 그리기/);
await page.screenshot({ path: "/opt/cursor/artifacts/erase-road-redraw.png" });

await browser.close();
console.log("Browser road erase verification passed");
console.log(JSON.stringify({ drawn, erased, redrawn }, null, 2));
