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
await sleep(250);

async function drag(x1, y1, x2, y2) {
  await page.mouse.move(x1, y1);
  await page.mouse.down({ button: "left" });
  await page.mouse.move(x2, y2, { steps: 14 });
  await page.mouse.up({ button: "left" });
  await sleep(160);
}

function sampleStrip() {
  return page.evaluate(() => {
    const canvas = document.getElementById("cityCanvas");
    const ctx = canvas.getContext("2d");
    const data = ctx.getImageData(680, 260, 280, 90).data;
    let hash = 0;
    for (let i = 0; i < data.length; i += 16) {
      hash = (hash + data[i] * 3 + data[i + 1] * 5 + data[i + 2]) % 100000;
    }
    return hash;
  });
}

await drag(640, 320, 1080, 320);
await drag(640, 470, 1080, 520);
await drag(620, 680, 1100, 740);
await page.screenshot({ path: "/opt/cursor/artifacts/collect-offer.png" });

const offer = await page.evaluate(() => ({
  hidden: document.getElementById("offerModal").hidden,
  choices: [...document.querySelectorAll("#offerChoices button")].map((button) => button.textContent),
  roads: document.getElementById("metricRoads").textContent,
  banned: /전력|인구|세금|신호등/.test(document.body.innerText),
}));
assert.equal(offer.hidden, false, JSON.stringify(offer));
assert.equal(offer.choices.length, 3, JSON.stringify(offer));
assert.match(offer.roads, /^3 \/ 5$/);
assert.equal(offer.banned, false);

const picked = offer.choices[0];
await page.click("#offerChoices button");
await sleep(120);
const owned = await page.$eval("#ownedList", (el) => el.textContent);
assert.match(owned, new RegExp(picked));
assert.equal(await page.$eval("#offerModal", (el) => el.hidden), true);

const before = await sampleStrip();
await sleep(700);
const after = await sampleStrip();
assert.notEqual(before, after, "a car or walker should move along the city");

await page.screenshot({ path: "/opt/cursor/artifacts/collect-city.png" });
await browser.close();
console.log("Browser collect verification passed");
console.log(JSON.stringify(offer));
