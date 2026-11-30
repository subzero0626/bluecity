import assert from "node:assert/strict";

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
  getProgress,
  isWorldEmpty,
  loadState,
  pushHistory,
  resetState,
  saveState,
  state,
  undo,
} = await import("../src/state.js");
const { addRoad } = await import("../src/city.js");
const {
  DECORATIONS,
  beginPlacement,
  cancelPlacement,
  commitPlacement,
  decorationAt,
  deleteDecoration,
  getPlacement,
  moveDecoration,
} = await import("../src/decorations.js");

const UI_BLUES = new Set(["#2d6bff", "#0d2a66", "#1c4dc0", "#7ea9ff"]);

function clearAll() {
  store.clear();
  resetState();
  cancelPlacement();
}

clearAll();

{
  const kinds = DECORATIONS.map((spec) => spec.kind);
  assert.deepEqual(kinds, ["tree", "park", "fountain"]);
  for (const spec of DECORATIONS) {
    for (const value of Object.values(spec)) {
      if (typeof value === "string" && value.startsWith("#")) {
        assert.equal(UI_BLUES.has(value.toLowerCase()), false, `${spec.kind} uses UI blue ${value}`);
      }
    }
  }
}

clearAll();

{
  assert.equal(getPlacement(), null);
  const started = beginPlacement("tree");
  assert.equal(started.ok, true);
  assert.deepEqual(getPlacement(), { kind: "tree" });

  const beforeBuildings = state.buildings.length;
  const placed = commitPlacement({ x: 100, y: 100 });
  assert.equal(placed.ok, true);
  assert.equal(placed.decoration.kind, "tree");
  assert.deepEqual(placed.decoration.center, { x: 100, y: 100 });
  assert.equal(state.decorations.length, 1);
  assert.equal(state.roads.length, 0);
  assert.equal(state.buildings.length, beforeBuildings);
  assert.equal(getProgress().roads, 0);
  assert.equal("power" in placed.decoration, false);
  assert.equal("population" in placed.decoration, false);
  assert.equal("tax" in placed.decoration, false);

  const again = commitPlacement({ x: 140, y: 100 });
  assert.equal(again.ok, true);
  assert.equal(state.decorations.length, 2);
}

clearAll();

{
  beginPlacement("park");
  assert.equal(cancelPlacement(), true);
  assert.equal(getPlacement(), null);
  const missed = commitPlacement({ x: 40, y: 40 });
  assert.equal(missed.ok, false);
  assert.equal(missed.reason, "no_draft");
  assert.equal(state.decorations.length, 0);
}

clearAll();

{
  const unknown = beginPlacement("car");
  assert.equal(unknown.ok, false);
  assert.equal(unknown.reason, "unknown_kind");
  assert.equal(getPlacement(), null);
  assert.equal(state.decorations.length, 0);
}

clearAll();

{
  const road = addRoad({ x: 0, y: 0 }, { x: 80, y: 0 });
  assert.equal(road.ok, true);
  const building = state.buildings[0];
  assert.ok(building, "road should spawn a building to collide with");

  beginPlacement("fountain");
  const onRoad = commitPlacement({ x: 40, y: 0 });
  assert.equal(onRoad.ok, false);
  assert.equal(onRoad.reason, "road");

  beginPlacement("tree");
  const onBuilding = commitPlacement({ ...building.center });
  assert.equal(onBuilding.ok, false);
  assert.equal(onBuilding.reason, "building");
  assert.equal(state.decorations.length, 0);
}

clearAll();

{
  beginPlacement("tree");
  const first = commitPlacement({ x: 100, y: 100 });
  assert.equal(first.ok, true);
  const overlap = commitPlacement({ x: 103, y: 101 });
  assert.equal(overlap.ok, false);
  assert.equal(overlap.reason, "overlap");
  assert.equal(state.decorations.length, 1);

  beginPlacement("park");
  const park = commitPlacement({ x: 100, y: 150 });
  assert.equal(park.ok, true);
  beginPlacement("fountain");
  const fountain = commitPlacement({ x: 170, y: 100 });
  assert.equal(fountain.ok, true);
  assert.deepEqual(
    state.decorations.map((d) => d.kind),
    ["tree", "park", "fountain"]
  );
}

clearAll();

{
  beginPlacement("tree");
  const placed = commitPlacement({ x: 100, y: 80 });
  const id = placed.decoration.id;
  const moved = moveDecoration(id, { x: 145, y: 90 });
  assert.equal(moved.ok, true);
  assert.equal(moved.decoration.id, id);
  assert.equal(moved.decoration.kind, "tree");
  assert.deepEqual(state.decorations[0].center, { x: 145, y: 90 });

  addRoad({ x: 0, y: 0 }, { x: 80, y: 0 });
  const blocked = moveDecoration(id, { x: 40, y: 0 });
  assert.equal(blocked.ok, false);
  assert.equal(blocked.reason, "road");
  assert.deepEqual(state.decorations[0].center, { x: 145, y: 90 });

  assert.equal(deleteDecoration(id), true);
  assert.equal(state.decorations.find((d) => d.id === id), undefined);
  assert.equal(deleteDecoration(id), false);
  assert.equal(decorationAt({ x: 145, y: 90 }), null);
}

clearAll();

{
  beginPlacement("fountain");
  commitPlacement({ x: 30, y: 70 });
  const hit = decorationAt({ x: 31, y: 71 });
  assert.equal(hit?.kind, "fountain");
  const missed = decorationAt({ x: 80, y: 70 });
  assert.equal(missed, null);
}

clearAll();

{
  beginPlacement("park");
  commitPlacement({ x: 20, y: 60 });
  const saved = saveState({ name: "장식 도시" });
  assert.equal(saved.ok, true);
  resetState();
  assert.equal(state.decorations.length, 0);
  const loaded = loadState(saved.entry.id);
  assert.equal(loaded.ok, true);
  assert.equal(state.decorations.length, 1);
  assert.equal(state.decorations[0].kind, "park");
  assert.deepEqual(state.decorations[0].center, { x: 20, y: 60 });
}

clearAll();

{
  addRoad({ x: 0, y: 0 }, { x: 40, y: 0 });
  saveState({ name: "기존" });
  resetState();
  beginPlacement("tree");
  commitPlacement({ x: 50, y: 50 });
  assert.equal(isWorldEmpty(), false);
  const saved = saveState({ name: "나무만" });
  assert.equal(saved.ok, true);
  resetState();
  assert.equal(isWorldEmpty(), true);
  const blocked = saveState({ name: "빈칸" });
  assert.equal(blocked.ok, false);
  assert.equal(blocked.reason, "empty_overwrite");
}

clearAll();

{
  pushHistory();
  beginPlacement("tree");
  commitPlacement({ x: 12, y: 70 });
  assert.equal(state.decorations.length, 1);
  assert.equal(undo(), true);
  assert.equal(state.decorations.length, 0);
}

console.log("All decoration placement tests passed");
