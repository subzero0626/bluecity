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

const { loadState, resetState, saveState, state } = await import("../src/state.js");
const { beginPlacement, commitPlacement } = await import("../src/decorations.js");
const { acceptOffer, offerChoices, UNLOCKABLES } = await import("../src/collect.js");
const { createLife, stepLife } = await import("../src/life.js");

const UI_BLUES = new Set(["#2d6bff", "#0d2a66", "#1c4dc0", "#7ea9ff"]);

function clearAll() {
  store.clear();
  resetState();
}

clearAll();

{
  assert.equal(offerChoices(0, []).length, 0);
  assert.equal(offerChoices(2, []).length, 0);
  const choices = offerChoices(3, []);
  assert.equal(choices.length, 3);
  const kinds = new Set(choices.map((spec) => spec.kind));
  assert.equal(kinds.size, 3);
  for (const spec of choices) {
    assert.equal(UNLOCKABLES.some((item) => item.kind === spec.kind), true);
    assert.equal(["tree", "park", "fountain"].includes(spec.kind), false);
    for (const value of Object.values(spec)) {
      if (typeof value === "string" && value.startsWith("#")) {
        assert.equal(UI_BLUES.has(value.toLowerCase()), false);
      }
    }
  }
}

clearAll();

{
  state.roadStrokes = 3;
  const kind = offerChoices(3, [])[0].kind;
  const accepted = acceptOffer(kind);
  assert.equal(accepted.ok, true);
  assert.equal(state.ownedKinds.includes(kind), true);
  assert.equal(offerChoices(3, state.ownedKinds).some((spec) => spec.kind === kind), false);

  beginPlacement(kind);
  const placed = commitPlacement({ x: 80, y: 80 });
  assert.equal(placed.ok, true);
  assert.equal(placed.decoration.kind, kind);
  assert.equal("power" in placed.decoration, false);

  const saved = saveState({ name: "수집" });
  assert.equal(saved.ok, true);
  resetState();
  assert.equal(loadState(saved.entry.id).ok, true);
  assert.equal(state.ownedKinds.includes(kind), true);
  assert.equal(state.decorations[0].kind, kind);
}

clearAll();

{
  const locked = beginPlacement("bench");
  assert.equal(locked.ok, false);
  assert.equal(locked.reason, "locked");
  assert.equal(state.decorations.length, 0);
}

clearAll();

{
  const life = createLife();
  const roads = [{ id: "r1", start: { x: 0, y: 0 }, end: { x: 40, y: 0 } }];
  stepLife(life, roads, [], 0);
  assert.equal(life.cars.length, 1);
  assert.equal(life.signals, undefined);
  life.cars[0].distance = 36;
  life.cars[0].dir = 1;
  stepLife(life, roads, [], 1);
  assert.equal(life.cars[0].dir, -1);
  assert.ok(life.cars[0].distance <= 40);
  assert.ok(life.cars[0].distance >= 32);
  assert.equal(UI_BLUES.has(life.cars[0].color.toLowerCase()), false);

  const buildings = [{ id: "b1", type: "house", center: { x: 10, y: 12 }, w: 12, h: 10 }];
  stepLife(life, roads, buildings, 0);
  assert.equal(life.people.length, 1);
  for (let i = 0; i < 40; i += 1) {
    stepLife(life, roads, buildings, 0.5);
  }
  const person = life.people[0];
  assert.ok(Math.abs(person.along) <= person.span / 2 + 0.001);
}

console.log("All collect and traffic tests passed");
