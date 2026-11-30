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

const spec = UNLOCKABLES.find((item) => item.kind === "tunnel");
assert.ok(spec, "tunnel should be a collectible decoration");
assert.equal(spec.label, "터널");
assert.equal(DECORATIONS.some((item) => item.kind === "tunnel"), false);
for (const value of Object.values(spec)) {
  if (typeof value === "string" && value.startsWith("#")) {
    assert.equal(UI_BLUES.has(value.toLowerCase()), false, value);
  }
}

assert.equal(beginPlacement("tunnel").reason, "locked");
state.roadStrokes = 12;
state.ownedKinds = ["statue", "bench"];
assert.equal(offerChoices(12, state.ownedKinds).some((item) => item.kind === "tunnel"), true);
assert.equal(acceptOffer("tunnel").ok, true);
assert.equal(beginPlacement("tunnel").ok, true);
const placed = commitPlacement({ x: 160, y: 240 });
assert.equal(placed.ok, true);
assert.equal(placed.decoration.kind, "tunnel");
assert.equal("power" in placed.decoration, false);

const saved = saveState({ name: "터널" });
resetState();
assert.equal(loadState(saved.entry.id).ok, true);
assert.equal(state.ownedKinds.includes("tunnel"), true);
assert.equal(state.decorations[0].kind, "tunnel");
assert.equal(state.decorations[0].center.x, 160);

const main = readFileSync(new URL("../src/main.js", import.meta.url), "utf8");
assert.match(main, /kind === "tunnel"/);
assert.doesNotMatch(readFileSync(new URL("../src/collect.js", import.meta.url), "utf8"), /신호등|전력|인구|세금/);

console.log("All tunnel tests passed");
