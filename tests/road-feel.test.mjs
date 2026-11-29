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

const { resetState, state } = await import("../src/state.js");
const { addRoad, commitRoadDrag } = await import("../src/city.js");
const {
  createRoadDrag,
  previewJunctions,
  roadLineWidth,
  updateRoadDrag,
} = await import("../src/road-drag.js");
const {
  boxesOverlap,
  buildingBox,
  layoutTrees,
  roadTooClose,
  treeBox,
} = await import("../src/placement.js");

function clearAll() {
  store.clear();
  resetState();
}

function near(point, x, y, slack = 1.5) {
  assert.ok(Math.abs(point.x - x) <= slack, `x ${point.x} expected ${x}`);
  assert.ok(Math.abs(point.y - y) <= slack, `y ${point.y} expected ${y}`);
}

clearAll();

{
  let drag = createRoadDrag({ x: 0, y: 0 });
  drag = updateRoadDrag(drag, { x: 48, y: 0.4 });
  assert.equal(drag.points.length, 1);
  near(drag.previewEnd, 48, 0);

  drag = updateRoadDrag(drag, { x: 48, y: 46 });
  assert.equal(drag.points.length, 2, "a turn should keep the first straight segment");
  near(drag.points[1], 48, 0);
  near(drag.previewEnd, 48, 46);

  const result = commitRoadDrag(drag);
  assert.equal(result.ok, true);
  assert.equal(state.roadStrokes, 1, "one drag is one road stroke");
  const horizontal = state.roads.some(
    (road) => Math.abs(road.start.y - road.end.y) < 2 && Math.abs(road.end.x - road.start.x) > 20
  );
  const vertical = state.roads.some(
    (road) => Math.abs(road.start.x - road.end.x) < 2 && Math.abs(road.end.y - road.start.y) > 20
  );
  assert.equal(horizontal, true);
  assert.equal(vertical, true);
}

clearAll();

{
  let drag = createRoadDrag({ x: 0, y: 0 });
  drag = updateRoadDrag(drag, { x: 30, y: 0 });
  drag = updateRoadDrag(drag, { x: 70, y: 1 });
  assert.equal(drag.points.length, 1, "a small wobble stays one straight segment");
  const result = commitRoadDrag(drag);
  assert.equal(result.ok, true);
  assert.equal(state.roadStrokes, 1);
  assert.equal(state.roads.length, 1);
}

clearAll();

{
  addRoad({ x: 0, y: 0 }, { x: 80, y: 0 });
  let drag = createRoadDrag({ x: 40, y: -40 });
  drag = updateRoadDrag(drag, { x: 40, y: 40 });
  const joints = previewJunctions(drag, state.roads);
  assert.ok(joints.length >= 1, "preview should show the crossing before release");
  near(joints[0], 40, 0);
  assert.equal(roadLineWidth(1.8), 10 * 1.8 * 0.55);
  assert.equal(roadLineWidth(1.8), roadLineWidth(1.8));
  const main = readFileSync(new URL("../src/main.js", import.meta.url), "utf8");
  assert.match(main, /roadLineWidth\(camera\.zoom\)/);
  assert.doesNotMatch(main, /COLOR_ROAD_PREVIEW,\s*6/);
}

clearAll();

{
  addRoad({ x: 0, y: 0 }, { x: 90, y: 0 });
  assert.ok(state.buildings.length >= 1);
  for (const building of state.buildings) {
    const box = buildingBox(building.center, building.w, building.h, 1);
    assert.equal(
      roadTooClose(box, state.roads, 1),
      false,
      `${building.type} footprint intersects a road`
    );
  }
  for (let i = 0; i < state.buildings.length; i += 1) {
    for (let j = i + 1; j < state.buildings.length; j += 1) {
      const a = state.buildings[i];
      const b = state.buildings[j];
      assert.equal(
        boxesOverlap(buildingBox(a.center, a.w, a.h, 1), buildingBox(b.center, b.w, b.h, 1), 2),
        false,
        "buildings overlap"
      );
    }
  }

  const trees = layoutTrees(state.buildings, state.roads, 1);
  assert.ok(trees.length >= 1, "houses should get a tree on empty ground");
  for (const tree of trees) {
    const box = treeBox(tree.center, 1);
    assert.equal(roadTooClose(box, state.roads, 1), false, "tree sits on a road");
    for (const building of state.buildings) {
      assert.equal(
        boxesOverlap(box, buildingBox(building.center, building.w, building.h, 1), 1),
        false,
        "tree overlaps a building"
      );
    }
  }
  for (let i = 0; i < trees.length; i += 1) {
    for (let j = i + 1; j < trees.length; j += 1) {
      assert.equal(
        boxesOverlap(treeBox(trees[i].center, 1), treeBox(trees[j].center, 1), 1),
        false,
        "trees overlap"
      );
    }
  }
}

console.log("All road-feel tests passed");
