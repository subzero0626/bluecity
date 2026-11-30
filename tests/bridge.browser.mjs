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
  await sleep(180);
}

function readHud() {
  return page.evaluate(() => ({
    status: document.getElementById("status").textContent,
    decorations: document.getElementById("metricDecorations").textContent,
    owned: document.getElementById("ownedList").textContent,
    banned: /전력|인구|세금|신호등/.test(document.body.innerText),
  }));
}

await drag(640, 320, 1080, 320);
await drag(640, 470, 1080, 520);
await drag(620, 680, 1100, 740);

const choices = await page.$$eval("#offerChoices button", (buttons) =>
  buttons.map((button) => ({
    text: button.textContent,
    icon: Boolean(button.querySelector("canvas.offer-icon")),
  }))
);
assert.ok(
  choices.some((choice) => choice.text.includes("현수교") && choice.icon),
  JSON.stringify(choices)
);
await page.screenshot({ path: "/opt/cursor/artifacts/bridge-offer.png" });
await page.evaluate(() => {
  [...document.querySelectorAll("#offerChoices button")]
    .find((item) => item.textContent === "현수교")
    .click();
});
await sleep(120);
await page.evaluate(() => {
  [...document.querySelectorAll("#ownedList button")]
    .find((item) => item.textContent === "현수교")
    .click();
});
await sleep(80);
await page.mouse.click(900, 320);
await sleep(150);
await page.mouse.move(700, 240);
await sleep(80);
await page.screenshot({ path: "/opt/cursor/artifacts/bridge-placed.png" });

const placed = await readHud();
const mode = await page.$eval("#modeChip", (node) => node.textContent);
assert.equal(placed.banned, false, JSON.stringify(placed));
assert.match(placed.decorations, /장식 1/, JSON.stringify(placed));
assert.match(placed.owned, /현수교/, JSON.stringify(placed));
assert.match(placed.status, /현수교 배치/, JSON.stringify(placed));
assert.equal(mode, "도로 그리기", mode);

await page.click("#saveName", { clickCount: 3 });
await page.type("#saveName", "현수교 도시");
await page.click("#saveBtn");
await sleep(80);
await page.click("#clearBtn");
await sleep(80);
await page.click("#saveList .btn");
await sleep(150);
const loaded = await readHud();
assert.match(loaded.status, /불러오기 완료/, JSON.stringify(loaded));
assert.match(loaded.decorations, /장식 1/, JSON.stringify(loaded));
assert.match(loaded.owned, /현수교/, JSON.stringify(loaded));
await page.screenshot({ path: "/opt/cursor/artifacts/bridge-loaded.png" });

await browser.close();
console.log("Browser suspension bridge verification passed");
console.log(JSON.stringify({ choices, placed, loaded }, null, 2));
