import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

const store = new Map();
globalThis.localStorage = {
  getItem(key) {
    return store.has(key) ? store.get(key) : null;
  },
  setItem(key, value) {
    store.set(key, String(value));
  },
  removeItem(key) {
    store.delete(key);
  },
  clear() {
    store.clear();
  },
};

const { loadState, resetState, saveState, state } = await import("../src/state.js");
const { beginPlacement, commitPlacement, DECORATIONS } = await import("../src/decorations.js");
const { acceptOffer, offerChoices, UNLOCKABLES } = await import("../src/collect.js");

const UI_BLUES = new Set(["#2d6bff", "#0d2a66", "#1c4dc0", "#7ea9ff"]);

function clearAll() {
  store.clear();
  resetState();
}

clearAll();

for (const kind of ["bench", "plaza", "lake", "statue"]) {
  assert.equal(UNLOCKABLES.some((item) => item.kind === kind), true, kind);
}

const spec = UNLOCKABLES.find((item) => item.kind === "hall");
assert.ok(spec, "large facility should be a collectible decoration");
assert.equal(spec.label, "대형 시설");
assert.ok(spec.radius > 16, "a large facility should read bigger than a plaza");
assert.equal(DECORATIONS.some((item) => item.kind === "hall"), false);
for (const value of Object.values(spec)) {
  if (typeof value === "string" && value.startsWith("#")) {
    assert.equal(UI_BLUES.has(value.toLowerCase()), false, value);
  }
}

assert.equal(beginPlacement("hall").reason, "locked");
state.roadStrokes = 9;
state.ownedKinds = ["statue"];
assert.equal(offerChoices(9, state.ownedKinds).some((item) => item.kind === "hall"), true);
assert.equal(acceptOffer("hall").ok, true);
assert.equal(beginPlacement("hall").ok, true);
const placed = commitPlacement({ x: 120, y: 280 });
assert.equal(placed.ok, true);
assert.equal(placed.decoration.kind, "hall");
assert.equal("power" in placed.decoration, false);

const saved = saveState({ name: "대형 시설" });
resetState();
assert.equal(loadState(saved.entry.id).ok, true);
assert.equal(state.ownedKinds.includes("hall"), true);
assert.equal(state.decorations[0].kind, "hall");
assert.equal(state.decorations[0].center.x, 120);

const main = readFileSync(new URL("../src/main.js", import.meta.url), "utf8");
assert.match(main, /kind === "hall"/);
assert.match(main, /input\.hoverWorld = null/);
assert.doesNotMatch(readFileSync(new URL("../src/collect.js", import.meta.url), "utf8"), /신호등|전력|인구|세금/);

console.log("All large facility tests passed");
