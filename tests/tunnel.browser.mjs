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

async function drag(index) {
  const y = 260 + (index % 8) * 60;
  const x = 700 + (index % 3) * 12;
  await page.mouse.move(x, y);
  await page.mouse.down({ button: "left" });
  await page.mouse.move(x + 400, y, { steps: 8 });
  await page.mouse.up({ button: "left" });
  await sleep(120);
}

async function offerLabels() {
  return page.evaluate(() => {
    const modal = document.getElementById("offerModal");
    if (!modal || modal.hidden) {
      return [];
    }
    return [...document.querySelectorAll("#offerChoices button")].map((button) => button.textContent);
  });
}

async function clickOffer(label) {
  await page.evaluate((name) => {
    const button = [...document.querySelectorAll("#offerChoices button")].find(
      (item) => item.textContent === name
    );
    (button || document.querySelector("#offerChoices button")).click();
  }, label);
  await sleep(100);
}

for (let i = 0; i < 21; i += 1) {
  await drag(i);
  const labels = await offerLabels();
  if (labels.includes("터널")) {
    await clickOffer("터널");
    break;
  }
  if (labels.length > 0) {
    await clickOffer(labels[0]);
  }
}

const owned = await page.$eval("#ownedList", (el) => el.textContent);
assert.match(owned, /터널/, owned);
await page.evaluate(() => {
  [...document.querySelectorAll("#ownedList button")].find((item) => item.textContent === "터널").click();
});
await sleep(80);
await page.mouse.click(430, 160);
await sleep(150);
await page.mouse.move(760, 200);
await sleep(80);
await page.screenshot({ path: "/opt/cursor/artifacts/tunnel-placed.png" });

const placed = await page.evaluate(() => ({
  status: document.getElementById("status").textContent,
  decorations: document.getElementById("metricDecorations").textContent,
  owned: document.getElementById("ownedList").textContent,
  banned: /전력|인구|세금|신호등/.test(document.body.innerText),
}));
assert.equal(placed.banned, false, JSON.stringify(placed));
assert.match(placed.decorations, /장식 1/, JSON.stringify(placed));
assert.match(placed.status, /터널 배치/, JSON.stringify(placed));

await page.click("#saveName", { clickCount: 3 });
await page.type("#saveName", "터널 도시");
await page.click("#saveBtn");
await sleep(80);
await page.click("#clearBtn");
await sleep(80);
await page.click("#saveList .btn");
await sleep(150);
const loaded = await page.evaluate(() => ({
  status: document.getElementById("status").textContent,
  decorations: document.getElementById("metricDecorations").textContent,
  owned: document.getElementById("ownedList").textContent,
}));
assert.match(loaded.status, /불러오기 완료/, JSON.stringify(loaded));
assert.match(loaded.decorations, /장식 1/, JSON.stringify(loaded));
assert.match(loaded.owned, /터널/, JSON.stringify(loaded));
await page.screenshot({ path: "/opt/cursor/artifacts/tunnel-loaded.png" });

await browser.close();
console.log("Browser tunnel verification passed");
console.log(JSON.stringify({ placed, loaded }, null, 2));
