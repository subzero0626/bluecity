import assert from "node:assert/strict";
import { existsSync, readFileSync } from "node:fs";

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
  advanceGoalStage,
  canUndo,
  getProgress,
  listSaves,
  loadState,
  pushHistory,
  resetState,
  saveState,
  state,
  undo,
} = await import("../src/state.js");
const { addRoad, ROAD_RULES } = await import("../src/city.js");

function clearAll() {
  store.clear();
  resetState();
}

const results = [];

function check(name, fn) {
  try {
    fn();
    results.push({ name, ok: true });
  } catch (error) {
    results.push({ name, ok: false, error: String(error.message || error) });
  }
}

clearAll();
check("1) empty world does not overwrite existing save", () => {
  assert.equal(addRoad({ x: 0, y: 0 }, { x: 50, y: 0 }).ok, true);
  assert.equal(saveState().ok, true);
  resetState();
  const blocked = saveState();
  assert.equal(blocked.ok, false);
  assert.equal(blocked.reason, "empty_overwrite");
  assert.equal(loadState().ok, true);
  assert.ok(state.roads.length > 0);
});

clearAll();
check("2) building auto-spawn reports countable feedback", () => {
  const result = addRoad({ x: 0, y: 0 }, { x: 90, y: 10 });
  assert.equal(result.ok, true);
  assert.ok(result.buildingsAdded > 0);
  assert.ok(state.buildings.every((b) => typeof b.spawnedAt === "number"));
});

clearAll();
check("3) undo restores previous city state", () => {
  pushHistory();
  addRoad({ x: 0, y: 0 }, { x: 70, y: 0 });
  assert.ok(canUndo());
  assert.equal(undo(), true);
  assert.equal(state.roads.length, 0);
  assert.equal(state.buildings.length, 0);
});

clearAll();
check("4) progress metrics expose goals", () => {
  addRoad({ x: 0, y: 0 }, { x: 80, y: 0 });
  addRoad({ x: 20, y: -40 }, { x: 20, y: 40 });
  const progress = getProgress();
  assert.equal(progress.roads, 2, "two strokes count as two roads even after a crossing splits them");
  assert.ok(progress.segments > progress.roads, "the crossing still splits the geometry");
  assert.equal(progress.goalTotal, 17);
  assert.equal(
    progress.goalDone,
    Math.min(progress.roads, 5) +
      Math.min(progress.buildings, 10) +
      Math.min(progress.intersections, 2)
  );
  assert.ok(progress.goalDone > 0, "partial roads, buildings, and crossings raise the goal");
  assert.ok(progress.buildings >= 1);
  assert.equal(progress.goals.roads, 5);
  assert.equal(progress.goals.buildings, 10);
  assert.equal(progress.goals.intersections, 2);
});

check("5) HUD documents snap/rules and metrics", () => {
  const html = readFileSync(new URL("../index.html", import.meta.url), "utf8");
  assert.match(html, /휠로 도시를 더 가까이/);
  assert.doesNotMatch(html, /세그먼트|각도 스냅|최소 도로 길이/);
  assert.match(html, /metricRoads/);
  assert.match(html, /metricBuildings/);
  assert.match(html, /metricIntersections/);
  assert.match(html, /undoBtn/);
  assert.equal(ROAD_RULES.snapDeg, 15);
  assert.equal(ROAD_RULES.minLength, 12);
});

check("6) UI feedback/progress/mode from PR#1 are present", () => {
  const html = readFileSync(new URL("../index.html", import.meta.url), "utf8");
  const css = readFileSync(new URL("../styles.css", import.meta.url), "utf8");
  assert.match(html, /id="toast"/);
  assert.match(html, /id="modeChip"/);
  assert.match(html, /id="barRoads"/);
  assert.match(html, /id="barBuildings"/);
  assert.match(html, /id="barIntersections"/);
  assert.match(html, /id="saveStatus"/);
  assert.match(html, /BLUE CITY/);
  assert.match(css, /--ui-blue-500:\s*#2d6bff/);
  assert.match(css, /\.toast/);
  assert.match(css, /\.progress__bar/);
});

check("7) asset license policy docs exist", () => {
  const policy = readFileSync(new URL("../docs/assets-license.md", import.meta.url), "utf8");
  const licenses = readFileSync(new URL("../docs/assets-licenses.md", import.meta.url), "utf8");
  const registry = JSON.parse(
    readFileSync(new URL("../assets/registry.json", import.meta.url), "utf8")
  );
  assert.match(policy, /복제/);
  assert.match(policy, /registry\.json/);
  assert.match(licenses, /Kenney/);
  assert.match(licenses, /Lucide/);
  assert.match(licenses, /CC0/);
  assert.ok(Array.isArray(registry.assets));
  assert.ok(registry.assets.length >= 4);
});

check("8) Kenney/Lucide assets are vendored", () => {
  const required = [
    "../assets/models/house/building-house.glb",
    "../assets/models/shop/building-shop.glb",
    "../assets/models/tower/building-tower.glb",
    "../assets/models/tree-small/tree-small.glb",
    "../assets/models/tree-large/tree-large.glb",
    "../assets/models/car/car-sedan.glb",
    "../assets/icons/undo.svg",
    "../assets/icons/save.svg",
    "../assets/icons/load.svg",
    "../assets/icons/clear.svg",
    "../assets/textures/flat-house.png",
    "../assets/textures/kenney-colormap.png",
    "../assets/licenses/lucide-ISC.txt",
    "../assets/licenses/CC0-1.0-legalcode.txt",
  ];
  for (const rel of required) {
    assert.equal(existsSync(new URL(rel, import.meta.url)), true, `missing ${rel}`);
  }
  const html = readFileSync(new URL("../index.html", import.meta.url), "utf8");
  assert.match(html, /model-viewer/);
  assert.match(html, /assets\/icons\/undo\.svg/);
  assert.match(html, /building-house\.glb/);
});

check("9) Top5: next stage, labels, saves, stroke count", () => {
  const html = readFileSync(new URL("../index.html", import.meta.url), "utf8");
  const css = readFileSync(new URL("../styles.css", import.meta.url), "utf8");
  assert.match(html, /chip--label/);
  assert.match(html, /role="note"/);
  assert.match(html, /hudToggleBtn/);
  assert.match(html, /id="saveName"/);
  assert.match(html, /id="saveList"/);
  assert.match(html, /id="stageLabel"/);
  assert.match(css, /pointer-events:\s*none/);
  assert.match(css, /\.hud\.panel\.is-collapsed/);

  clearAll();
  addRoad({ x: 0, y: 0 }, { x: 100, y: 0 });
  addRoad({ x: 40, y: -50 }, { x: 40, y: 50 });
  assert.equal(getProgress().roads, 2);
  assert.ok(state.roads.length > 2, "crossing should leave more than two pieces");
  state.roadMeter = 5;

  for (let n = 3; n <= 5; n += 1) {
    state.roads.push({
      id: `pad-${n}`,
      start: { x: n * 40, y: 200 },
      end: { x: n * 40 + 30, y: 200 },
      strokeId: n,
    });
  }
  while (state.buildings.length < 10) {
    state.buildings.push({
      id: `t-${state.buildings.length}`,
      type: "house",
      center: { x: state.buildings.length, y: 0 },
      w: 4,
      h: 4,
      color: "#ef8a5a",
      spawnedAt: Date.now(),
    });
  }
  while (state.intersections.length < 2) {
    state.intersections.push({
      id: `ix-${state.intersections.length}`,
      point: { x: state.intersections.length, y: 0 },
      roadIds: [],
    });
  }
  assert.equal(getProgress().stageComplete, true);
  const next = advanceGoalStage();
  assert.ok(next);
  assert.match(next.label, /2단계/);
  assert.equal(getProgress().goals.roads, 10);

  clearAll();
  addRoad({ x: 0, y: 0 }, { x: 60, y: 0 });
  const saved = saveState({ name: "테스트 마을" });
  assert.equal(saved.ok, true);
  assert.equal(listSaves()[0].name, "테스트 마을");
  resetState();
  assert.equal(loadState(saved.entry.id).ok, true);
  assert.equal(state.roadStrokes, 1);
});

const failed = results.filter((r) => !r.ok);
for (const r of results) {
  console.log(`${r.ok ? "PASS" : "FAIL"} - ${r.name}${r.error ? `: ${r.error}` : ""}`);
}

if (failed.length) {
  console.error(`\n${failed.length} checks failed`);
  process.exit(1);
}

console.log(`\nAll ${results.length} Top5 play-fix checks passed`);
