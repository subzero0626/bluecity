const STORAGE_KEY = "bluecity-mvp-save-v1";
const HISTORY_LIMIT = 40;

export const state = {
  roads: [],
  intersections: [],
  buildings: [],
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
    state.buildings.length === 0
  );
}

export function resetState() {
  state.roads.length = 0;
  state.intersections.length = 0;
  state.buildings.length = 0;
}

export function snapshotState() {
  return {
    roads: structuredClone(state.roads),
    intersections: structuredClone(state.intersections),
    buildings: structuredClone(state.buildings),
    idSeed,
  };
}

export function restoreSnapshot(snapshot) {
  resetState();
  state.roads.push(...(snapshot.roads ?? []));
  state.intersections.push(...(snapshot.intersections ?? []));
  state.buildings.push(...(snapshot.buildings ?? []));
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

export function saveState() {
  if (isWorldEmpty() && localStorage.getItem(STORAGE_KEY) != null) {
    return { ok: false, reason: "empty_overwrite" };
  }

  const payload = snapshotState();
  localStorage.setItem(STORAGE_KEY, JSON.stringify(payload));
  return { ok: true };
}

export function loadState() {
  const raw = localStorage.getItem(STORAGE_KEY);
  if (!raw) {
    return false;
  }

  const payload = JSON.parse(raw);
  restoreSnapshot(payload);
  clearHistory();
  return true;
}

export function getProgress() {
  const goals = {
    roads: 5,
    buildings: 10,
    intersections: 2,
  };

  return {
    roads: state.roads.length,
    buildings: state.buildings.length,
    intersections: state.intersections.length,
    goals,
    roadGoalMet: state.roads.length >= goals.roads,
    buildingGoalMet: state.buildings.length >= goals.buildings,
    intersectionGoalMet: state.intersections.length >= goals.intersections,
  };
}
