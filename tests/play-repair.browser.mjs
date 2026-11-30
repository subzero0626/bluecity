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
  await page.mouse.move(x2, y2, { steps: 24 });
  await page.mouse.up({ button: "left" });
  await sleep(220);
}

function segments() {
  return page.$eval("#metricSegments", (node) => node.textContent);
}

await drag(520, 220, 1120, 720);
const diagonal = await segments();
assert.match(diagonal, /세그먼트 1 /, diagonal);
await sleep(700);
await page.screenshot({ path: "/opt/cursor/artifacts/play-repair-diagonal.png" });

await page.click("#clearBtn");
await sleep(120);

await page.mouse.move(520, 280);
await page.mouse.down({ button: "left" });
await page.mouse.move(1040, 280, { steps: 16 });
await page.mouse.move(1040, 760, { steps: 16 });
await page.mouse.up({ button: "left" });
await sleep(220);
const corner = await segments();
assert.match(corner, /세그먼트 2 /, corner);

await drag(760, 180, 760, 820);
const crossed = await segments();
assert.match(crossed, /세그먼트 [3-9]/, crossed);
await page.screenshot({ path: "/opt/cursor/artifacts/play-repair-crossing.png" });

const marks = await page.evaluate(() => {
  const canvas = document.getElementById("cityCanvas");
  const ctx = canvas.getContext("2d");
  const scale = canvas.width / window.innerWidth;
  const data = ctx.getImageData(0, 0, canvas.width, canvas.height).data;
  let cream = 0;
  let car = 0;
  for (let i = 0; i < data.length; i += 4) {
    const r = data[i];
    const g = data[i + 1];
    const b = data[i + 2];
    if (r > 235 && g > 228 && b > 210 && r - b < 30) {
      cream += 1;
    }
    if (r > 190 && g < 130 && b < 130 && r - g > 40) {
      car += 1;
    }
  }
  return {
    scale,
    cream,
    car,
    banned: /전력|인구|세금|신호등/.test(document.body.innerText),
    buildings: document.getElementById("metricBuildings").textContent,
  };
});

assert.equal(marks.banned, false, JSON.stringify(marks));
assert.ok(marks.cream >= 12, JSON.stringify(marks));
assert.ok(marks.car >= 40, JSON.stringify(marks));
assert.match(marks.buildings, /[1-9]/, JSON.stringify(marks));

await browser.close();
console.log("Browser play repair verification passed");
console.log(JSON.stringify({ diagonal, corner, crossed, marks }, null, 2));
