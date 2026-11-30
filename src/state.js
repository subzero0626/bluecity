const LEGACY_STORAGE_KEY = "bluecity-mvp-save-v1";
const SLOTS_STORAGE_KEY = "bluecity-mvp-saves-v2";
const HISTORY_LIMIT = 40;
const MAX_SLOTS = 3;

export const GOAL_STAGES = [
  { roads: 5, buildings: 10, intersections: 2, label: "1단계 · 골격" },
  { roads: 10, buildings: 20, intersections: 5, label: "2단계 · 확장" },
  { roads: 20, buildings: 40, intersections: 10, label: "3단계 · 대도시" },
];

export const state = {
  roads: [],
  intersections: [],
  buildings: [],
  decorations: [],
  ownedKinds: [],
  offeredAtStroke: 0,
  // Lifetime drag count for offers. The HUD road number counts strokes the player drew.
  roadStrokes: 0,
  roadMeter: 0,
  goalStage: 0,
};

let idSeed = 1;
const history = [];

export function nextId(prefix) {
  const id = `${prefix}-${idSeed}`;
  idSeed += 1;
  return id;
}

export function isWorldEmpty() {
  return (
    state.roads.length === 0 &&
    state.intersections.length === 0 &&
    state.buildings.length === 0 &&
    state.decorations.length === 0 &&
    state.ownedKinds.length === 0 &&
    state.roadStrokes === 0 &&
    state.roadMeter === 0
  );
}

export function resetState() {
  state.roads.length = 0;
  state.intersections.length = 0;
  state.buildings.length = 0;
  state.decorations.length = 0;
  state.ownedKinds.length = 0;
  state.offeredAtStroke = 0;
  state.roadStrokes = 0;
  state.roadMeter = 0;
  state.goalStage = 0;
}

export function recordRoadStroke() {
  state.roadStrokes += 1;
}

export function noteRoadsDrawn(count = 1) {
  state.roadMeter += count;
}

export function noteRoadErased() {
  state.roadMeter = Math.max(0, state.roadMeter - 1);
}

export function snapshotState() {
  return {
    roads: structuredClone(state.roads),
    intersections: structuredClone(state.intersections),
    buildings: structuredClone(state.buildings),
    decorations: structuredClone(state.decorations),
    ownedKinds: structuredClone(state.ownedKinds),
    offeredAtStroke: state.offeredAtStroke,
    roadStrokes: state.roadStrokes,
    roadMeter: state.roadMeter,
    goalStage: state.goalStage,
    idSeed,
  };
}

export function restoreSnapshot(snapshot) {
  resetState();
  state.roads.push(...(snapshot.roads ?? []));
  state.intersections.push(...(snapshot.intersections ?? []));
  state.buildings.push(...(snapshot.buildings ?? []));
  state.decorations.push(...(snapshot.decorations ?? []));
  state.ownedKinds.push(...(snapshot.ownedKinds ?? []));
  state.offeredAtStroke = snapshot.offeredAtStroke ?? 0;
  state.roadStrokes = snapshot.roadStrokes ?? snapshot.roads?.length ?? 0;
  state.roadMeter = snapshot.roadMeter ?? snapshot.roadStrokes ?? snapshot.roads?.length ?? 0;
  state.goalStage = snapshot.goalStage ?? 0;
  idSeed = snapshot.idSeed ?? 1;
}

export function pushHistory() {
  history.push(snapshotState());
  if (history.length > HISTORY_LIMIT) {
    history.shift();
  }
}

export function canUndo() {
  return history.length > 0;
}

export function clearHistory() {
  history.length = 0;
}

export function dropLastHistory() {
  if (!canUndo()) {
    return false;
  }
  history.pop();
  return true;
}

export function undo() {
  if (!canUndo()) {
    return false;
  }
  const previous = history.pop();
  restoreSnapshot(previous);
  return true;
}

function readSlotsRaw() {
  const raw = localStorage.getItem(SLOTS_STORAGE_KEY);
  if (raw) {
    try {
      const parsed = JSON.parse(raw);
      if (Array.isArray(parsed)) {
        return parsed;
      }
    } catch {
      /* fall through */
    }
  }

  const legacy = localStorage.getItem(LEGACY_STORAGE_KEY);
  if (!legacy) {
    return [];
  }
  try {
    const payload = JSON.parse(legacy);
    return [
      {
        id: "legacy",
        name: "이전 세이브",
        time: "",
        snapshot: payload,
      },
    ];
  } catch {
    return [];
  }
}

function writeSlots(slots) {
  localStorage.setItem(SLOTS_STORAGE_KEY, JSON.stringify(slots.slice(0, MAX_SLOTS)));
}

export function listSaves() {
  return readSlotsRaw().map(({ id, name, time }) => ({ id, name, time }));
}

export function saveState({ name = "이름 없는 도시", slotId = null } = {}) {
  const slots = readSlotsRaw();
  const trimmed = String(name || "").trim() || "이름 없는 도시";

  if (isWorldEmpty() && slots.length > 0) {
    return { ok: false, reason: "empty_overwrite" };
  }

  const snapshot = snapshotState();
  const time = new Date().toLocaleTimeString("ko-KR", {
    hour: "2-digit",
    minute: "2-digit",
    second: "2-digit",
  });

  let next = [...slots];
  const existingIdx = slotId
    ? next.findIndex((s) => s.id === slotId)
    : next.findIndex((s) => s.name === trimmed);

  const entry = {
    id: existingIdx >= 0 ? next[existingIdx].id : `${Date.now()}`,
    name: trimmed,
    time,
    snapshot,
  };

  if (existingIdx >= 0) {
    next[existingIdx] = entry;
  } else {
    next.unshift(entry);
  }
  next = next.slice(0, MAX_SLOTS);
  writeSlots(next);

  return { ok: true, entry: { id: entry.id, name: entry.name, time: entry.time } };
}

export function loadState(slotId = null) {
  const slots = readSlotsRaw();
  if (slots.length === 0) {
    return false;
  }

  const entry = slotId ? slots.find((s) => s.id === slotId) : slots[0];
  if (!entry?.snapshot) {
    return false;
  }

  restoreSnapshot(entry.snapshot);
  clearHistory();
  return { ok: true, name: entry.name, id: entry.id };
}

export function getProgress() {
  const stageIndex = Math.min(state.goalStage, GOAL_STAGES.length - 1);
  const goals = GOAL_STAGES[stageIndex];
  const roads = state.roadMeter;
  const buildings = state.buildings.length;
  const intersections = state.intersections.length;

  const roadGoalMet = roads >= goals.roads;
  const buildingGoalMet = buildings >= goals.buildings;
  const intersectionGoalMet = intersections >= goals.intersections;
  const stageComplete = roadGoalMet && buildingGoalMet && intersectionGoalMet;
  const isFinalStage = stageIndex >= GOAL_STAGES.length - 1;
  const goalDone =
    Math.min(roads, goals.roads) +
    Math.min(buildings, goals.buildings) +
    Math.min(intersections, goals.intersections);
  const goalTotal = goals.roads + goals.buildings + goals.intersections;

  return {
    roads,
    buildings,
    intersections,
    segments: state.roads.length,
    goals,
    goalDone,
    goalTotal,
    stageIndex,
    stageLabel: goals.label,
    stageComplete,
    isFinalStage,
    roadGoalMet,
    buildingGoalMet,
    intersectionGoalMet,
    nextStage: !isFinalStage && stageComplete ? GOAL_STAGES[stageIndex + 1] : null,
  };
}

export function advanceGoalStage() {
  const progress = getProgress();
  if (!progress.stageComplete || progress.isFinalStage) {
    return null;
  }
  state.goalStage += 1;
  return GOAL_STAGES[state.goalStage];
}
