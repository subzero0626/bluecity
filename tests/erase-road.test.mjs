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

const { getProgress, pushHistory, resetState, state, undo } = await import("../src/state.js");
const { addRoad, eraseRoad, roadAt } = await import("../src/city.js");
const { crosswalksFor } = await import("../src/markings.js");

function clearAll() {
  store.clear();
  resetState();
}

clearAll();
const placed = addRoad({ x: 0, y: 0 }, { x: 80, y: 0 });
assert.equal(placed.ok, true);
const hit = roadAt({ x: 40, y: 1 });
assert.ok(hit, "click on the road should find the segment");
const buildings = state.buildings.length;
const strokes = state.roadStrokes;
pushHistory();
const erased = eraseRoad(hit.id);
assert.equal(erased.ok, true);
assert.equal(state.roads.length, 0);
assert.equal(state.intersections.length, 0);
assert.equal(state.roadStrokes, strokes);
assert.equal(getProgress().roads, 0, "a road that left the screen is no longer counted");
assert.equal(state.buildings.length, buildings);
assert.equal(roadAt({ x: 40, y: 1 }), null);
assert.equal(eraseRoad("missing").ok, false);
undo();
assert.equal(state.roads.length, 1);

clearAll();
addRoad({ x: 0, y: 0 }, { x: 80, y: 0 });
addRoad({ x: 40, y: -40 }, { x: 40, y: 40 });
assert.ok(state.intersections.length >= 1);
assert.ok(crosswalksFor(state.intersections, state.roads).length >= 4);
const beforeShown = getProgress().roads;
const beforePieces = state.roads.length;
const horizontal = state.roads.filter((road) => Math.abs(road.start.y - road.end.y) < 0.01);
assert.ok(horizontal.length >= 2);
const onePiece = horizontal[0].id;
assert.equal(eraseRoad(onePiece).ok, true);
assert.equal(getProgress().roads, beforeShown - 1, "removing one piece lowers the road count");
assert.equal(state.roads.length, beforePieces - 1);
for (const road of state.roads.filter((item) => Math.abs(item.start.y - item.end.y) < 0.01)) {
  assert.equal(eraseRoad(road.id).ok, true);
}
assert.equal(state.intersections.length, 0);
assert.equal(crosswalksFor(state.intersections, state.roads).length, 0);
assert.ok(state.roads.length >= 2);
assert.equal(state.roadStrokes, 2);
assert.ok(getProgress().roads < beforeShown, "the removed trunk is not still counted");
assert.equal(roadAt({ x: 400, y: 400 }), null);

const main = readFileSync(new URL("../src/main.js", import.meta.url), "utf8");
const html = readFileSync(new URL("../index.html", import.meta.url), "utf8");
assert.match(html, /id="eraseRoadBtn"/);
assert.match(main, /eraseRoad/);
assert.match(main, /decorate\.tool === "erase"\) \{\s*resetDecorateTool\(true\)/);
assert.match(main, /Math\.min\(8,/);
assert.doesNotMatch(html, /세그먼트|각도 스냅|최소 도로 길이/);
assert.doesNotMatch(main, /세그먼트|스냅 \$\{|최소길이/);
assert.doesNotMatch(main, /전력|인구|세금|신호등/);

console.log("All road erase tests passed");
