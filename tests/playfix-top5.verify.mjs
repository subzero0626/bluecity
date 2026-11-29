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
  canUndo,
  getProgress,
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
  assert.equal(loadState(), true);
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
  assert.ok(progress.roads >= 2);
  assert.ok(progress.buildings >= 1);
  assert.equal(progress.goals.roads, 5);
  assert.equal(progress.goals.buildings, 10);
  assert.equal(progress.goals.intersections, 2);
});

check("5) HUD documents snap/rules and metrics", () => {
  const html = readFileSync(new URL("../index.html", import.meta.url), "utf8");
  assert.match(html, /각도 스냅/);
  assert.match(html, /15°/);
  assert.match(html, /최소 도로 길이/);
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

const failed = results.filter((r) => !r.ok);
for (const r of results) {
  console.log(`${r.ok ? "PASS" : "FAIL"} - ${r.name}${r.error ? `: ${r.error}` : ""}`);
}

if (failed.length) {
  console.error(`\n${failed.length} checks failed`);
  process.exit(1);
}

console.log(`\nAll ${results.length} Top5 play-fix checks passed`);
