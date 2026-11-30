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
  await page.mouse.move(x2, y2, { steps: 18 });
  await page.mouse.up({ button: "left" });
  await sleep(200);
}

await drag(520, 240, 1180, 760);
const crowded = await page.evaluate(() => ({
  buildings: document.getElementById("metricBuildings").textContent,
  banned: /전력|인구|세금|신호등/.test(document.body.innerText),
}));
assert.equal(crowded.banned, false);
assert.match(crowded.buildings, /^[1-3] \/ 10$/, crowded.buildings);
await sleep(600);
await page.screenshot({ path: "/opt/cursor/artifacts/play-crowd-actors.png" });

await page.click("#clearBtn");
await sleep(120);
await drag(640, 400, 1100, 400);
await drag(860, 180, 860, 372);
const joined = await page.$eval("#metricIntersections", (node) => node.textContent);
assert.match(joined, /^[1-9]/, joined);

await drag(700, 560, 1080, 620);
const offerOpen = await page.$eval("#offerModal", (node) => !node.hidden);
assert.equal(offerOpen, true);
await page.keyboard.press("Escape");
await sleep(80);
const offerClosed = await page.$eval("#offerModal", (node) => node.hidden);
assert.equal(offerClosed, true, "Esc should close the decoration offer");

await page.mouse.click(760, 250);
await sleep(120);
const status = await page.$eval("#status", (node) => node.textContent);
assert.doesNotMatch(status, /너무 짧/, status);

await browser.close();
console.log("Browser crowd, join, and offer checks passed");
console.log(JSON.stringify({ crowded, joined, status }));
