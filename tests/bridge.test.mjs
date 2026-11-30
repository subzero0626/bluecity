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
const { addRoad } = await import("../src/city.js");
const { beginPlacement, commitPlacement, DECORATIONS } = await import("../src/decorations.js");
const { acceptOffer, offerChoices, UNLOCKABLES } = await import("../src/collect.js");
const { bridgeFootprints, bridgeLocal } = await import("../src/bridge-visual.js");
const { boxesOverlap, buildingBox } = await import("../src/placement.js");
const { roadLineWidth } = await import("../src/road-drag.js");

const UI_BLUES = new Set(["#2d6bff", "#0d2a66", "#1c4dc0", "#7ea9ff"]);

function clearAll() {
  store.clear();
  resetState();
}

clearAll();

const spec = UNLOCKABLES.find((item) => item.kind === "bridge");
assert.ok(spec, "suspension bridge should be a collectible decoration");
assert.equal(spec.label, "현수교");
assert.equal(DECORATIONS.some((item) => item.kind === "bridge"), false);
for (const value of Object.values(spec)) {
  if (typeof value === "string" && value.startsWith("#")) {
    assert.equal(UI_BLUES.has(value.toLowerCase()), false, value);
  }
}

assert.equal(beginPlacement("bridge").reason, "locked");
state.roadStrokes = 3;
assert.equal(offerChoices(3, []).some((item) => item.kind === "bridge"), true);
assert.equal(acceptOffer("bridge").ok, true);
addRoad({ x: 0, y: 0 }, { x: 100, y: 0 });
assert.equal(beginPlacement("bridge").ok, true);
state.buildings.push({
  id: "house-on-span",
  type: "house",
  center: { x: 40, y: 0 },
  w: 12,
  h: 10,
  color: "#ef8a5a",
});
const placed = commitPlacement({ x: 40, y: 0 });
assert.equal(placed.ok, true);
const layout = bridgeLocal(spec, 1.8, 0);
const houseHeight = 10 * 0.45 * 2 * 1.8 + 12 * 0.9 * 1.8;
const officeHeight = 16 * 0.45 * 2 * 1.8 + 16 * 0.9 * 1.8;
const houseWidth = 12 * 0.55 * 2 * 1.8;
assert.ok(layout.towerTop + layout.towerBelow > houseHeight * 2, "bridge towers should stand much taller than a house");
assert.ok(layout.towerTop > officeHeight, "bridge towers should rise above the tallest building");
assert.ok(layout.halfSpan * 2 > houseWidth * 4, "the deck should be much wider than a house");
const houseRoof = 10 * 0.45 * 1.8 + Math.max(12, 10) * 0.9 * 1.8;
const officeRoof = 16 * 0.45 * 1.8 + 16 * 0.9 * 1.8;
assert.ok(-layout.deckBottom > houseRoof, "the deck should sit above a neighboring house roof");
assert.ok(-layout.deckBottom > officeRoof, "the deck should sit above the tallest neighboring roof");
assert.ok(layout.deckThick > roadLineWidth(1.8) * 3, "the deck should be clearly thicker than the road");
assert.equal(layout.towerTop, spec.radius * spec.drawScale * 1.8 * 1.9);
for (const zoom of [1, 1.8]) {
  const feet = bridgeFootprints(placed.decoration.center, spec, state.roads, zoom);
  for (const building of state.buildings) {
    const box = buildingBox(building.center, building.w, building.h, zoom);
    assert.equal(
      feet.some((foot) => boxesOverlap(box, foot, 2)),
      false,
      `${building.type} overlaps the bridge at zoom ${zoom}`
    );
  }
}
assert.equal(placed.decoration.kind, "bridge");
assert.equal("power" in placed.decoration, false);

const saved = saveState({ name: "현수교" });
resetState();
assert.equal(loadState(saved.entry.id).ok, true);
assert.equal(state.ownedKinds.includes("bridge"), true);
assert.equal(state.decorations[0].kind, "bridge");
assert.equal(state.decorations[0].center.y, 0);

const main = readFileSync(new URL("../src/main.js", import.meta.url), "utf8");
assert.match(main, /paintBridge\(/);
assert.doesNotMatch(readFileSync(new URL("../src/collect.js", import.meta.url), "utf8"), /신호등|전력|인구|세금/);

console.log("All suspension bridge tests passed");
