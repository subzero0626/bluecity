import assert from "node:assert/strict";
import { createRequire } from "node:module";

// Minimal localStorage for Node.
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

const {
  loadState,
  pushHistory,
  resetState,
  restoreSnapshot,
  saveState,
  snapshotState,
  state,
  undo,
} = await import("../src/state.js");
const { addRoad } = await import("../src/city.js");

function clearAll() {
  store.clear();
  resetState();
}

clearAll();

// 1) empty save must not overwrite existing save
{
  addRoad({ x: 0, y: 0 }, { x: 40, y: 0 });
  const first = saveState();
  assert.equal(first.ok, true);

  resetState();
  const blocked = saveState();
  assert.equal(blocked.ok, false);
  assert.equal(blocked.reason, "empty_overwrite");

  const stillThere = loadState();
  assert.equal(stillThere.ok, true);
  assert.ok(state.roads.length > 0, "existing save must remain");
}

clearAll();

// empty save is allowed when no prior save exists
{
  const result = saveState();
  assert.equal(result.ok, true);
}

clearAll();

// 2) road create returns buildingsAdded and places buildings
{
  const result = addRoad({ x: 0, y: 0 }, { x: 80, y: 0 });
  assert.equal(result.ok, true);
  assert.ok(result.buildingsAdded > 0, "buildings should spawn along long road");
  assert.equal(state.buildings.length, result.buildingsAdded);
}

clearAll();

// short but valid road still tries midpoint building
{
  const result = addRoad({ x: 0, y: 0 }, { x: 16, y: 0 });
  assert.equal(result.ok, true);
  assert.ok(result.buildingsAdded >= 1, "midpoint fallback should place at least 1 building");
}

clearAll();

// 3) undo restores previous snapshot
{
  pushHistory();
  addRoad({ x: 0, y: 0 }, { x: 50, y: 0 });
  assert.ok(state.roads.length > 0);
  const ok = undo();
  assert.equal(ok, true);
  assert.equal(state.roads.length, 0);
  assert.equal(state.buildings.length, 0);
}

clearAll();

// snapshot helpers round-trip
{
  addRoad({ x: 0, y: 0 }, { x: 60, y: 20 });
  const snap = snapshotState();
  resetState();
  restoreSnapshot(snap);
  assert.ok(state.roads.length > 0);
  assert.ok(state.buildings.length > 0);
}

console.log("All MVP play-fix tests passed");

// silence unused require lint in some tooling
createRequire(import.meta.url);
