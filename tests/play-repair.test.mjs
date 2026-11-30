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

const { getProgress, resetState, state } = await import("../src/state.js");
const { acceptOffer, dismissOffer } = await import("../src/collect.js");
const { addRoad, commitRoadDrag, previewRoadPoints } = await import("../src/city.js");
const { beginPlacement, commitPlacement, getDecorationSpec, placementBlockReason } = await import(
  "../src/decorations.js"
);
const { createRoadDrag, updateRoadDrag } = await import("../src/road-drag.js");
const { boxesOverlap, buildingBox, layoutTrees, roadTooClose, treeBox } = await import(
  "../src/placement.js"
);
const { crosswalksFor } = await import("../src/markings.js");
const { carPoint, createLife, stepLife } = await import("../src/life.js");

function clearAll() {
  store.clear();
  resetState();
}

function assertCityClear(label, zoom) {
  for (const building of state.buildings) {
    assert.equal(
      roadTooClose(buildingBox(building.center, building.w, building.h, zoom), state.roads, zoom),
      false,
      `${label}: ${building.type} sits on a road`
    );
  }
  for (let i = 0; i < state.buildings.length; i += 1) {
    for (let j = i + 1; j < state.buildings.length; j += 1) {
      const a = state.buildings[i];
      const b = state.buildings[j];
      assert.equal(
        boxesOverlap(
          buildingBox(a.center, a.w, a.h, zoom),
          buildingBox(b.center, b.w, b.h, zoom),
          2
        ),
        false,
        `${label}: buildings overlap`
      );
    }
  }
  const trees = layoutTrees(state.buildings, state.roads, zoom);
  for (const tree of trees) {
    const box = treeBox(tree.center, zoom);
    assert.equal(roadTooClose(box, state.roads, zoom), false, `${label}: tree sits on a road`);
    for (const building of state.buildings) {
      assert.equal(
        boxesOverlap(box, buildingBox(building.center, building.w, building.h, zoom), 1),
        false,
        `${label}: tree overlaps a building`
      );
    }
  }
  for (let i = 0; i < trees.length; i += 1) {
    for (let j = i + 1; j < trees.length; j += 1) {
      assert.equal(
        boxesOverlap(treeBox(trees[i].center, zoom), treeBox(trees[j].center, zoom), 1),
        false,
        `${label}: trees overlap`
      );
    }
  }
}

clearAll();

{
  let drag = createRoadDrag({ x: 0, y: 0 });
  for (let i = 1; i <= 24; i += 1) {
    drag = updateRoadDrag(drag, { x: i * 6, y: i * 2.4 });
  }
  assert.equal(drag.points.length, 1, "a straight diagonal drag stays one segment");
  const result = commitRoadDrag(drag);
  assert.equal(result.ok, true);
  assert.equal(state.roads.length, 1, "committing that drag does not leave alternating stubs");
}

clearAll();

{
  addRoad({ x: 0, y: 0 }, { x: 80, y: 0 });
  addRoad({ x: 80, y: 0 }, { x: 160, y: 3 });
  assert.equal(crosswalksFor(state.intersections, state.roads).length, 0, "a slight kink is not a crosswalk");
  addRoad({ x: 40, y: -40 }, { x: 40, y: 40 });
  assert.ok(crosswalksFor(state.intersections, state.roads).length >= 4, "a real crossing still gets crosswalks");
  assertCityClear("crossing", 1);
  assertCityClear("crossing-play", 1.8);
}

clearAll();

{
  let drag = createRoadDrag({ x: 0, y: 0 });
  drag = updateRoadDrag(drag, { x: 70, y: 0 });
  drag = updateRoadDrag(drag, { x: 70, y: 70 });
  commitRoadDrag(drag);
  assert.ok(state.roads.length >= 2);
  assert.equal(state.intersections.length, 0, "one stroke's corner is not a pile of intersections");
  assertCityClear("corner", 1);
  assertCityClear("corner-play", 1.8);
}

clearAll();

{
  addRoad({ x: 0, y: 0 }, { x: 120, y: 0 });
  state.roadStrokes = 3;
  assert.equal(acceptOffer("bridge").ok, true);
  const spec = getDecorationSpec("bridge");
  assert.ok(spec.radius * (spec.drawScale || 1) > 20, "the bridge should draw larger than a house");
  assert.equal(beginPlacement("bridge").ok, true);
  assert.equal(placementBlockReason("bridge", { x: 0, y: 80 }), "needs_road");
  const placed = commitPlacement({ x: 8, y: 0 });
  assert.equal(placed.ok, true, "a bridge can sit across a road");
}

clearAll();

{
  const result = addRoad({ x: 0, y: 0 }, { x: 420, y: 0 });
  assert.equal(result.ok, true);
  assert.ok(result.buildingsAdded >= 1);
  assert.ok(result.buildingsAdded <= 3, "one stroke must not fill the 10-building goal");
  assertCityClear("long-road", 1);
  assertCityClear("long-road-play", 1.8);
}

clearAll();

{
  addRoad({ x: 0, y: 0 }, { x: 120, y: 0 });
  const before = state.intersections.length;
  let drag = createRoadDrag({ x: 50, y: 48 });
  drag = updateRoadDrag(drag, { x: 50, y: 12 });
  const joined = commitRoadDrag(drag);
  assert.equal(joined.ok, true);
  assert.equal(state.intersections.length, before + 1, "a road that meets another counts as one intersection");
}

clearAll();

{
  addRoad({ x: 0, y: 0 }, { x: 0, y: 80 });
  let drag = createRoadDrag({ x: 40, y: 78 });
  drag = updateRoadDrag(drag, { x: 6, y: 78 });
  const extended = commitRoadDrag(drag);
  assert.equal(extended.ok, true);
  const attached = state.roads.some(
    (road) =>
      (road.start.x === 0 && road.start.y === 80) || (road.end.x === 0 && road.end.y === 80)
  );
  assert.equal(attached, true, "a continuation snaps onto the existing endpoint");
  assert.equal(state.intersections.length, 1);
}

clearAll();

{
  state.roadStrokes = 6;
  dismissOffer();
  assert.equal(state.offeredAtStroke, 6);
}

{
  const life = createLife();
  const homes = [
    { id: "h", type: "house", center: { x: 0, y: 0 }, w: 12, h: 10 },
    { id: "h2", type: "house", center: { x: 30, y: 0 }, w: 12, h: 10 },
  ];
  stepLife(life, [], homes, 0);
  assert.equal(life.people.length, 1, "one person walks beside the houses");
  const person = life.people[0];
  assert.ok(person.span >= 40, "the walk beside a house is long enough to see");
  stepLife(life, [], homes, 0.5);
  assert.ok(Math.abs(person.along) >= 6, "the person moves along the path, not only their legs");
  assert.ok(Math.abs(person.along) <= person.span / 2 + 0.001);
}

clearAll();

{
  addRoad({ x: 0, y: 0 }, { x: 200, y: 0 });
  addRoad({ x: 100, y: -80 }, { x: 100, y: 80 });
  const life = createLife();
  let nearest = Infinity;
  for (let frame = 0; frame < 400; frame += 1) {
    stepLife(life, state.roads, state.buildings, 0.16);
    for (const car of life.cars) {
      const road = state.roads.find((item) => item.id === car.roadId);
      const point = carPoint(road, car);
      for (const intersection of state.intersections) {
        nearest = Math.min(
          nearest,
          Math.hypot(point.x - intersection.point.x, point.y - intersection.point.y)
        );
      }
    }
  }
  assert.ok(life.cars.length > 0, "a long arm still has a car");
  assert.ok(nearest >= 48, `a car stopped ${nearest} from the crossing`);
}

const main = readFileSync(new URL("../src/main.js", import.meta.url), "utf8");
const placeFn = main.slice(main.indexOf("function placeAt"), main.indexOf("function moveAt"));
assert.match(placeFn, /resetDecorateTool\(false\)/);
assert.match(main, /function roadChains/);
assert.match(main, /function carAlong/);
assert.match(main, /panelHintEl\.textContent = hint/);
assert.match(main, /outsideBoard\(world\)/);
assert.match(main, /beginRoadDrag\(screenToWorld\(decorate\.pointerStart, camera\)\)/);
assert.match(main, /function drawVehicle/);
assert.match(main, /sx \* axle, sy \* track, wheelR/);
assert.match(main, /shade\(color, 0\.55\)/);
assert.match(main, /fillRect\(-r \* 0\.7, r \* 0\.22, r \* 1\.4, r \* 0\.28\)/);
assert.ok((getDecorationSpec("statue").drawScale || 1) >= 2);
assert.match(main, /function drawHouse/);
assert.match(main, /const peak = \[0, -wall - roof\]/);
assert.match(main, /function drawPine/);
assert.match(main, /b\.type === "tower"[\s\S]{0,80}drawPine\(/);
assert.match(main, /Math\.max\(52, 34 \* camera\.zoom\)/);
assert.match(main, /function drawWalker/);
assert.match(main, /arc\(0, -16, 4\.4, 0, Math\.PI \* 2\)/);
assert.match(main, /person\.along \* camera\.zoom/);
assert.match(main, /person\.along \* 1\.4/);
assert.match(main, /base\.y \+ 18/);
assert.doesNotMatch(main, /sideY \* step/);
assert.match(main, /previewRoadPoints\(input\.drag, state\.roads\)/);
assert.match(main, /function drawParkTrees/);
assert.doesNotMatch(main, /arc\(-r \* 0\.32/);

clearAll();

{
  addRoad({ x: 0, y: 0 }, { x: 160, y: 0 });
  const before = state.roads.map((road) => ({
    x1: road.start.x,
    y1: road.start.y,
    x2: road.end.x,
    y2: road.end.y,
  }));
  let drag = createRoadDrag({ x: 40, y: 22 });
  drag = updateRoadDrag(drag, { x: 50, y: 24 });
  assert.equal(previewRoadPoints(drag, state.roads).length, 0);
  const missed = commitRoadDrag(drag);
  assert.equal(missed.ok, false);
  assert.equal(missed.reason, "short");
  assert.equal(state.roads.length, before.length, "a short bar must not become another road");

  drag = createRoadDrag({ x: 30, y: 36 });
  drag = updateRoadDrag(drag, { x: 90, y: 36 });
  assert.equal(previewRoadPoints(drag, state.roads).length, 0);
  const island = commitRoadDrag(drag);
  assert.equal(island.ok, false);
  assert.equal(island.reason, "detached");
  assert.equal(state.roads.length, before.length, "a stroke off the main road is not placed");
  assert.deepEqual(
    state.roads.map((road) => ({
      x1: road.start.x,
      y1: road.start.y,
      x2: road.end.x,
      y2: road.end.y,
    })),
    before
  );
}

clearAll();

{
  addRoad({ x: 0, y: 0 }, { x: 120, y: 0 });
  let drag = createRoadDrag({ x: 50, y: 48 });
  drag = updateRoadDrag(drag, { x: 50, y: 12 });
  const preview = previewRoadPoints(drag, state.roads);
  const strokeBefore = state.roadStrokes;
  const joined = commitRoadDrag(drag);
  assert.equal(joined.ok, true);
  const created = state.roads.filter((road) => road.strokeId === strokeBefore + 1);
  assert.equal(created.length, preview.length - 1);
  created.forEach((road, index) => {
    assert.equal(road.start.x, preview[index].x);
    assert.equal(road.start.y, preview[index].y);
    assert.equal(road.end.x, preview[index + 1].x);
    assert.equal(road.end.y, preview[index + 1].y);
  });
}
assert.match(main, /input\.drawingRoad && input\.drag && screenDistance\(decorate\.pointerStart, screen\) < 14/);
assert.match(main, /dismissOffer\(\)/);
assert.match(main, /offer-icon/);
assert.doesNotMatch(main, /전력|인구|세금|신호등/);
assert.match(main, /progress\.goalDone\}\/\$\{progress\.goalTotal\}/);
assert.doesNotMatch(main, /doneCount/);

clearAll();

{
  for (let n = 1; n <= 3; n += 1) {
    state.roads.push({
      id: `r${n}`,
      start: { x: 0, y: n * 20 },
      end: { x: 40, y: n * 20 },
      strokeId: n,
    });
  }
  for (let n = 0; n < 3; n += 1) {
    state.buildings.push({ id: `b${n}`, type: "house", center: { x: n, y: 0 }, w: 12, h: 10 });
  }
  state.intersections.push({ id: "i1", point: { x: 0, y: 0 }, roadIds: [] });
  state.roadMeter = 3;
  const progress = getProgress();
  assert.equal(progress.roads, 3);
  assert.equal(progress.buildings, 3);
  assert.equal(progress.intersections, 1);
  assert.equal(progress.goalDone, 7, "3/5, 3/10, and 1/2 count as 7 toward the stage");
  assert.equal(progress.goalTotal, 17);
  state.roads.shift();
  state.roadMeter = 2;
  const after = getProgress();
  assert.equal(after.roads, 2);
  assert.equal(after.goalDone, 6);
}

clearAll();

{
  addRoad({ x: 0, y: 0 }, { x: 180, y: 0 });
  addRoad({ x: 40, y: -70 }, { x: 40, y: 70 });
  const shown = getProgress().roads;
  const pieces = state.roads.length;
  assert.equal(shown, 2);
  assert.ok(pieces > shown);
  let drag = createRoadDrag({ x: 120, y: -60 });
  drag = updateRoadDrag(drag, { x: 120, y: 60 }, 15);
  const drawn = commitRoadDrag(drag);
  assert.equal(drawn.ok, true);
  assert.equal(getProgress().roads, shown + 1, "one stroke raises the road count by one");
  assert.ok(state.roads.length > pieces, "the crossing still splits the roads");
}

console.log("All play repair tests passed");
