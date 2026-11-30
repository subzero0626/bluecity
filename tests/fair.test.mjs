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

const spec = UNLOCKABLES.find((item) => item.kind === "fair");
assert.ok(spec, "amusement park should be a collectible decoration");
assert.equal(spec.label, "놀이공원");
assert.equal(DECORATIONS.some((item) => item.kind === "fair"), false);
for (const value of Object.values(spec)) {
  if (typeof value === "string" && value.startsWith("#")) {
    assert.equal(UI_BLUES.has(value.toLowerCase()), false, value);
  }
}

assert.equal(beginPlacement("fair").reason, "locked");
state.roadStrokes = 6;
state.ownedKinds = ["statue"];
assert.equal(offerChoices(6, state.ownedKinds).some((item) => item.kind === "fair"), true);
assert.equal(acceptOffer("fair").ok, true);
assert.equal(beginPlacement("fair").ok, true);
const placed = commitPlacement({ x: 130, y: 270 });
assert.equal(placed.ok, true);
assert.equal(placed.decoration.kind, "fair");
assert.equal("power" in placed.decoration, false);

const saved = saveState({ name: "놀이공원" });
resetState();
assert.equal(loadState(saved.entry.id).ok, true);
assert.equal(state.ownedKinds.includes("fair"), true);
assert.equal(state.decorations[0].kind, "fair");
assert.equal(state.decorations[0].center.y, 270);

const main = readFileSync(new URL("../src/main.js", import.meta.url), "utf8");
assert.match(main, /kind === "fair"/);
assert.doesNotMatch(readFileSync(new URL("../src/collect.js", import.meta.url), "utf8"), /신호등|전력|인구|세금/);

console.log("All amusement park tests passed");
