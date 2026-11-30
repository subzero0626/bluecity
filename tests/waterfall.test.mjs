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

const spec = UNLOCKABLES.find((item) => item.kind === "waterfall");
assert.ok(spec, "waterfall should be a collectible decoration");
assert.equal(spec.label, "폭포");
assert.equal(DECORATIONS.some((item) => item.kind === "waterfall"), false);
for (const value of Object.values(spec)) {
  if (typeof value === "string" && value.startsWith("#")) {
    assert.equal(UI_BLUES.has(value.toLowerCase()), false, value);
  }
}

const locked = beginPlacement("waterfall");
assert.equal(locked.ok, false);
assert.equal(locked.reason, "locked");
assert.equal(state.decorations.length, 0);

state.roadStrokes = 3;
assert.equal(offerChoices(3, []).some((item) => item.kind === "waterfall"), true);
assert.equal(acceptOffer("waterfall").ok, true);
assert.equal(beginPlacement("waterfall").ok, true);
const placed = commitPlacement({ x: 200, y: 200 });
assert.equal(placed.ok, true);
assert.equal(placed.decoration.kind, "waterfall");
assert.equal("power" in placed.decoration, false);

const saved = saveState({ name: "폭포" });
assert.equal(saved.ok, true);
resetState();
assert.equal(loadState(saved.entry.id).ok, true);
assert.equal(state.ownedKinds.includes("waterfall"), true);
assert.equal(state.decorations.length, 1);
assert.equal(state.decorations[0].kind, "waterfall");
assert.equal(state.decorations[0].center.x, 200);

const main = readFileSync(new URL("../src/main.js", import.meta.url), "utf8");
assert.match(main, /waterfall/);
assert.doesNotMatch(readFileSync(new URL("../src/collect.js", import.meta.url), "utf8"), /신호등|전력|인구|세금/);

console.log("All waterfall tests passed");
