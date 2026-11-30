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
  await page.mouse.move(x2, y2, { steps: 16 });
  await page.mouse.up({ button: "left" });
  await sleep(200);
}

await drag(700, 360, 1100, 360);
await drag(760, 250, 760, 620);
await page.screenshot({ path: "/opt/cursor/artifacts/lane-crosswalk.png" });

const seen = await page.evaluate(() => {
  const canvas = document.getElementById("cityCanvas");
  const ctx = canvas.getContext("2d");
  const scale = canvas.width / window.innerWidth;
  function count(cssX, cssY, cssW, cssH) {
    const data = ctx.getImageData(
      Math.floor(cssX * scale),
      Math.floor(cssY * scale),
      Math.floor(cssW * scale),
      Math.floor(cssH * scale)
    ).data;
    let cream = 0;
    for (let i = 0; i < data.length; i += 4) {
      const r = data[i];
      const g = data[i + 1];
      const b = data[i + 2];
      if (r > 235 && g > 228 && b > 210 && r - b < 30) {
        cream += 1;
      }
    }
    return cream;
  }
  return {
    scale,
    lane: count(860, 352, 140, 16),
    zebra: count(748, 376, 24, 36),
    roads: document.getElementById("metricRoads").textContent,
    banned: /전력|인구|세금|신호등/.test(document.body.innerText),
  };
});

assert.equal(seen.banned, false, JSON.stringify(seen));
assert.match(seen.roads, /^2 \/ 5$/, JSON.stringify(seen));
assert.ok(seen.lane >= 8, JSON.stringify(seen));
assert.ok(seen.zebra >= 4, JSON.stringify(seen));

await browser.close();
console.log("Browser lane and crosswalk verification passed");
console.log(JSON.stringify(seen));
