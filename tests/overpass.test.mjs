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

const spec = UNLOCKABLES.find((item) => item.kind === "overpass");
assert.ok(spec, "elevated road should be a collectible decoration");
assert.equal(spec.label, "고가도로");
assert.equal(DECORATIONS.some((item) => item.kind === "overpass"), false);
for (const value of Object.values(spec)) {
  if (typeof value === "string" && value.startsWith("#")) {
    assert.equal(UI_BLUES.has(value.toLowerCase()), false, value);
  }
}

assert.equal(beginPlacement("overpass").reason, "locked");
state.roadStrokes = 6;
state.ownedKinds = ["statue"];
assert.equal(offerChoices(6, state.ownedKinds).some((item) => item.kind === "overpass"), true);
assert.equal(acceptOffer("overpass").ok, true);
assert.equal(beginPlacement("overpass").ok, true);
const placed = commitPlacement({ x: 150, y: 260 });
assert.equal(placed.ok, true);
assert.equal(placed.decoration.kind, "overpass");
assert.equal("power" in placed.decoration, false);

const saved = saveState({ name: "고가도로" });
resetState();
assert.equal(loadState(saved.entry.id).ok, true);
assert.equal(state.ownedKinds.includes("overpass"), true);
assert.equal(state.decorations[0].kind, "overpass");
assert.equal(state.decorations[0].center.y, 260);

const main = readFileSync(new URL("../src/main.js", import.meta.url), "utf8");
assert.match(main, /kind === "overpass"/);
assert.doesNotMatch(readFileSync(new URL("../src/collect.js", import.meta.url), "utf8"), /신호등|전력|인구|세금/);

console.log("All elevated road tests passed");
