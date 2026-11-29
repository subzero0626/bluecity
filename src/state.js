const STORAGE_KEY = "bluecity-mvp-save-v1";

export const state = {
  roads: [],
  intersections: [],
  buildings: [],
};

let idSeed = 1;

export function nextId(prefix) {
  const id = `${prefix}-${idSeed}`;
  idSeed += 1;
  return id;
}

export function resetState() {
  state.roads.length = 0;
  state.intersections.length = 0;
  state.buildings.length = 0;
}

export function saveState() {
  const payload = {
    roads: state.roads,
    intersections: state.intersections,
    buildings: state.buildings,
    idSeed,
  };
  localStorage.setItem(STORAGE_KEY, JSON.stringify(payload));
}

export function loadState() {
  const raw = localStorage.getItem(STORAGE_KEY);
  if (!raw) {
    return false;
  }

  const payload = JSON.parse(raw);
  resetState();
  state.roads.push(...(payload.roads ?? []));
  state.intersections.push(...(payload.intersections ?? []));
  state.buildings.push(...(payload.buildings ?? []));
  idSeed = payload.idSeed ?? 1;
  return true;
}
