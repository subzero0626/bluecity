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
await page.waitForSelector("#placeTreeBtn");
await sleep(300);

async function dragRoad(x1, y1, x2, y2) {
  await page.mouse.move(x1, y1);
  await page.mouse.down({ button: "left" });
  await page.mouse.move(x2, y2, { steps: 12 });
  await page.mouse.up({ button: "left" });
  await sleep(150);
}

async function readHud() {
  return page.evaluate(() => ({
    status: document.getElementById("status").textContent,
    mode: document.getElementById("modeChip").textContent,
    roads: document.getElementById("metricRoads").textContent,
    buildings: document.getElementById("metricBuildings").textContent,
    decorations: document.getElementById("metricDecorations").textContent,
    toast: document.getElementById("toast").textContent,
  }));
}

function sampleAround(cssX, cssY) {
  return page.evaluate(({ cssX, cssY }) => {
    const canvas = document.getElementById("cityCanvas");
    const rect = canvas.getBoundingClientRect();
    const x = Math.floor((cssX - rect.left) * window.devicePixelRatio);
    const y = Math.floor((cssY - rect.top) * window.devicePixelRatio);
    const ctx = canvas.getContext("2d");
    const size = 48;
    const data = ctx.getImageData(Math.max(0, x - size / 2), Math.max(0, y - size / 2), size, size).data;
    let green = 0;
    let teal = 0;
    let uiBlue = 0;
    for (let i = 0; i < data.length; i += 4) {
      const r = data[i];
      const g = data[i + 1];
      const b = data[i + 2];
      if (g > r + 20 && g > b + 10 && g > 80) {
        green += 1;
      }
      if (g > 120 && b > 140 && r < 140 && b > r) {
        teal += 1;
      }
      if (Math.abs(r - 45) < 30 && Math.abs(g - 107) < 30 && Math.abs(b - 255) < 25) {
        uiBlue += 1;
      }
    }
    return { green, teal, uiBlue };
  }, { cssX, cssY });
}

await dragRoad(500, 450, 900, 450);
const afterRoad = await readHud();
assert.match(afterRoad.status, /도로 생성/, JSON.stringify(afterRoad));
assert.match(afterRoad.roads, /^1 \/ 5$/);
assert.match(afterRoad.buildings, /^[1-9]\d* \/ 10$/);
assert.match(afterRoad.decorations, /장식 0/);

await page.click("#placeTreeBtn");
await page.mouse.click(1100, 200);
await sleep(80);
await page.click("#placeParkBtn");
await page.mouse.click(1100, 620);
await sleep(80);
await page.click("#placeFountainBtn");
await page.mouse.click(860, 180);
await sleep(120);

const placed = await readHud();
assert.match(placed.decorations, /장식 3/, JSON.stringify(placed));
assert.match(placed.status, /분수 배치/);
assert.match(placed.mode, /도로 그리기/);

const treePixels = await sampleAround(1100, 180);
const parkPixels = await sampleAround(1100, 620);
const fountainPixels = await sampleAround(860, 170);
assert.ok(treePixels.green > 5, `tree should be green ${JSON.stringify(treePixels)}`);
assert.ok(parkPixels.green > 5, `park should be green ${JSON.stringify(parkPixels)}`);
assert.ok(fountainPixels.teal > 5, `fountain should be teal ${JSON.stringify(fountainPixels)}`);
assert.equal(treePixels.uiBlue, 0);
assert.equal(parkPixels.uiBlue, 0);
assert.equal(fountainPixels.uiBlue, 0);

await page.screenshot({ path: "/opt/cursor/artifacts/decorate-placed.png" });

await page.click("#moveDecoBtn");
await page.mouse.move(1100, 200);
await page.mouse.down({ button: "left" });
await page.mouse.move(1240, 220, { steps: 8 });
await page.mouse.up({ button: "left" });
await sleep(100);
const moved = await readHud();
assert.match(moved.status, /옮겼/, JSON.stringify(moved));
assert.match(moved.decorations, /장식 3/);
assert.match(moved.mode, /이동/);

await page.screenshot({ path: "/opt/cursor/artifacts/decorate-moved.png" });

await page.click("#deleteDecoBtn");
await page.mouse.click(1240, 220);
await sleep(100);
const deleted = await readHud();
assert.match(deleted.status, /삭제/, JSON.stringify(deleted));
assert.match(deleted.decorations, /장식 2/, JSON.stringify(deleted));

await page.click("#placeTreeBtn");
await page.click("#cancelPlaceBtn");
const cancelled = await readHud();
assert.match(cancelled.status, /취소/);
assert.match(cancelled.mode, /도로/);
await page.mouse.click(1240, 220);
await sleep(80);
const afterCancel = await readHud();
assert.match(afterCancel.decorations, /장식 2/, JSON.stringify(afterCancel));
assert.match(afterCancel.mode, /도로/);

await dragRoad(480, 560, 980, 620);
const secondRoad = await readHud();
assert.match(secondRoad.status, /도로 생성/, JSON.stringify(secondRoad));
assert.match(secondRoad.roads, /^2 \/ 5$/);
assert.match(secondRoad.buildings, /^[1-9]\d* \/ 10$/);
assert.match(secondRoad.decorations, /장식 2/);

await page.click("#saveName", { clickCount: 3 });
await page.type("#saveName", "장식 검증");
await page.click("#saveBtn");
await sleep(80);
await page.click("#clearBtn");
await sleep(80);
const cleared = await readHud();
assert.match(cleared.decorations, /장식 0/);
assert.match(cleared.roads, /^0 \/ 5$/);
await page.click("#saveList .btn");
await sleep(120);
const loaded = await readHud();
assert.match(loaded.status, /불러오기 완료/);
assert.match(loaded.roads, /^2 \/ 5$/);
assert.match(loaded.decorations, /장식 2/, JSON.stringify(loaded));
assert.equal(/전력|인구|세금/.test(await page.evaluate(() => document.body.innerText)), false);

await page.screenshot({ path: "/opt/cursor/artifacts/decorate-loaded.png" });
await browser.close();
console.log("Browser decoration verification passed");
