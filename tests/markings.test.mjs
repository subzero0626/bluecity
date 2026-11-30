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
const { addRoad } = await import("../src/city.js");
const { distance, pointToSegmentDistance } = await import("../src/geometry.js");
const {
  MARKINGS,
  armsAt,
  centerDashes,
  crosswalkCenters,
  crosswalksFor,
  insetFor,
} = await import("../src/markings.js");

const UI_BLUES = ["#2d6bff", "#0d2a66", "#1c4dc0", "#7ea9ff"];

function clearAll() {
  store.clear();
  resetState();
}

clearAll();

const plain = centerDashes({ x: 0, y: 0 }, { x: 80, y: 0 }, { startInset: 3, endInset: 3 });
assert.ok(plain.length >= 4, `expected several center dashes, got ${plain.length}`);
for (const dash of plain) {
  assert.ok(pointToSegmentDistance(dash.start, { x: 0, y: 0 }, { x: 80, y: 0 }) < 0.01);
  assert.ok(pointToSegmentDistance(dash.end, { x: 0, y: 0 }, { x: 80, y: 0 }) < 0.01);
  assert.ok(distance(dash.start, { x: 0, y: 0 }) >= 3);
  assert.ok(distance(dash.end, { x: 80, y: 0 }) >= 3);
  assert.ok(Math.abs(dash.start.y) < 0.01 && Math.abs(dash.end.y) < 0.01);
}
assert.equal(centerDashes({ x: 0, y: 0 }, { x: 10, y: 0 }).length, 0);

const stopped = centerDashes(
  { x: 0, y: 0 },
  { x: 40, y: 0 },
  { startInset: 3, endInset: MARKINGS.junctionInset }
);
assert.ok(stopped.length >= 1);
for (const dash of stopped) {
  assert.ok(distance(dash.end, { x: 40, y: 0 }) >= MARKINGS.junctionInset - 0.01);
}

clearAll();
addRoad({ x: 0, y: 0 }, { x: 80, y: 0 });
assert.equal(crosswalksFor(state.intersections, state.roads).length, 0);
assert.equal(insetFor({ x: 0, y: 0 }, state.intersections), MARKINGS.freeInset);

clearAll();
addRoad({ x: 0, y: 0 }, { x: 80, y: 0 });
addRoad({ x: 40, y: -40 }, { x: 40, y: 40 });
assert.ok(state.intersections.length >= 1);
const crossing = state.intersections[0];
assert.equal(insetFor(crossing.point, state.intersections), MARKINGS.junctionInset);
const arms = armsAt(crossing.point, state.roads);
assert.ok(arms.length >= 4, `expected four arms, got ${arms.length}`);
const packs = crosswalksFor(state.intersections, state.roads);
assert.equal(packs.length, arms.length);
for (const pack of packs) {
  assert.equal(pack.centers.length, MARKINGS.stripeCount);
  const arm = normalizeArm(crossing.point, pack.tip);
  for (const center of pack.centers) {
    const along = {
      x: center.x - crossing.point.x,
      y: center.y - crossing.point.y,
    };
    const cross = along.x * arm.y - along.y * arm.x;
    assert.ok(Math.abs(cross) < 0.05, `stripe center left the arm: ${cross}`);
    const alongLen = distance(crossing.point, center);
    assert.ok(alongLen >= MARKINGS.crossOffset - 0.01);
    assert.ok(alongLen < distance(crossing.point, pack.tip));
  }
}

const oneArm = crosswalkCenters(crossing.point, arms[0].tip);
assert.equal(oneArm.length, MARKINGS.stripeCount);
assert.equal(crosswalkCenters(crossing.point, {
  x: crossing.point.x + 2,
  y: crossing.point.y,
}).length, 0);

for (const hex of [MARKINGS.lane, MARKINGS.zebra]) {
  assert.ok(!UI_BLUES.includes(hex.toLowerCase()), hex);
}

const source = readFileSync(new URL("../src/main.js", import.meta.url), "utf8");
const markingsSource = readFileSync(new URL("../src/markings.js", import.meta.url), "utf8");
assert.match(source, /centerDashes/);
assert.match(source, /crosswalksFor/);
assert.doesNotMatch(markingsSource, /신호|signal|destination|인구|세금|전력/);
assert.doesNotMatch(source, /신호등/);

function normalizeArm(origin, tip) {
  const len = distance(origin, tip) || 1;
  return { x: (tip.x - origin.x) / len, y: (tip.y - origin.y) / len };
}

console.log("All lane and crosswalk tests passed");
