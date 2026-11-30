import { fadeOpacity, setOpacity } from "./fade.js";
import { motionMs } from "./motion.js";
import { makeHouse, makePark, makeTree, makeWater } from "./shapes.js";
import { motion, saveSlot } from "./tokens.js";

const VERSION = 1;

/**
 * Slot-1 localStorage save/load (design B).
 * Roads + props only; cars respawn. No autosave / export.
 */
export function readSlotMeta() {
  const raw = safeGet();
  if (!raw) return { empty: true, savedAt: null };
  try {
    const data = JSON.parse(raw);
    if (!data || data.v !== VERSION || !Array.isArray(data.segments)) {
      return { empty: true, savedAt: null, corrupt: true };
    }
    return { empty: false, savedAt: data.savedAt || null };
  } catch {
    return { empty: true, savedAt: null, corrupt: true };
  }
}

export function writeSlot(snapshot) {
  const payload = JSON.stringify({
    v: VERSION,
    savedAt: Date.now(),
    segments: snapshot.segments,
    props: snapshot.props,
  });
  localStorage.setItem(saveSlot.key, payload);
  return { savedAt: Date.now() };
}

export function captureSnapshot(roads, propsGroup) {
  const segments = roads.segments.map((s) => ({
    start: { x: s.start.x, z: s.start.z },
    end: { x: s.end.x, z: s.end.z },
    angle: s.angle,
    length: s.length,
    cells: s.cells,
    diagonal: !!s.diagonal,
  }));
  const props = [];
  for (const obj of propsGroup.children) {
    const kind = obj.userData?.kind;
    if (!kind) continue;
    props.push({
      kind,
      x: obj.position.x,
      z: obj.position.z,
      y: obj.position.y || 0,
      yaw: obj.rotation.y || 0,
      treeKind: obj.userData.treeKind || null,
      size: obj.userData.size || null,
      radius: obj.userData.radius || null,
    });
  }
  return { segments, props };
}

/**
 * Replace current map with slot data. Returns { ok, empty, fail }.
 */
export async function loadSlot({
  roads,
  cars,
  propsGroup,
  placer,
  history,
  onEmptyChange,
}) {
  const raw = safeGet();
  if (!raw) return { ok: false, empty: true };
  let data;
  try {
    data = JSON.parse(raw);
  } catch {
    return { ok: false, fail: true };
  }
  if (!data || data.v !== VERSION || !Array.isArray(data.segments)) {
    return { ok: false, fail: true };
  }

  const fadeMs = motionMs(motion.loadFadeMs);
  const roots = collectLiveRoots(roads, cars, propsGroup);
  if (roots.length && fadeMs > 0) {
    await fadeOpacity(roots, 1, 0, fadeMs);
  }

  clearWorld({ roads, cars, propsGroup, placer, history });

  const rebuilt = [];
  for (const s of data.segments) {
    const snapped = {
      end: { ...s.end },
      angle: s.angle,
      length: s.length,
      cells: s.cells,
      diagonal: !!s.diagonal,
    };
    const seg = roads.commit({ ...s.start }, snapped);
    if (seg) {
      // Skip pop scale for load — set to final.
      if (seg.mesh) seg.mesh.scale.setScalar(1);
      rebuilt.push(seg);
    }
  }

  const restoredProps = [];
  for (const p of data.props || []) {
    const obj = restoreProp(p);
    if (!obj) continue;
    obj.position.set(p.x, p.y || 0, p.z);
    obj.rotation.y = p.yaw || 0;
    obj.scale.setScalar(1);
    propsGroup.add(obj);
    placer.reoccupy(obj);
    restoredProps.push(obj);
  }

  for (const seg of rebuilt) {
    cars.onRoadAdded(seg, roads);
  }

  history.clear();
  const empty = roads.segments.length === 0;
  onEmptyChange?.(empty);

  const live = collectLiveRoots(roads, cars, propsGroup);
  if (live.length && fadeMs > 0) {
    setOpacity(live, 0);
    await fadeOpacity(live, 0, 1, fadeMs);
  } else {
    setOpacity(live, 1);
  }

  return { ok: true, empty: false };
}

function restoreProp(p) {
  if (p.kind === "tree") return makeTree(p.treeKind === "prism" ? "prism" : "box");
  if (p.kind === "park") {
    const m = makePark(p.size || undefined);
    if (p.size) m.userData.size = p.size;
    return m;
  }
  if (p.kind === "water") {
    const m = makeWater(p.size || undefined);
    if (p.size) m.userData.size = p.size;
    return m;
  }
  if (p.kind === "house") return makeHouse();
  return null;
}

function clearWorld({ roads, cars, propsGroup, placer, history }) {
  history.clear();
  while (cars.cars.length) {
    cars.detachCar(cars.cars[0]);
  }
  while (propsGroup.children.length) {
    const obj = propsGroup.children[0];
    propsGroup.remove(obj);
    placer.release(obj);
    disposeObject(obj);
  }
  placer.occupied.length = 0;
  roads.clearAll();
}

function collectLiveRoots(roads, cars, propsGroup) {
  const roots = [];
  for (const s of roads.segments) if (s.mesh) roots.push(s.mesh);
  for (const c of cars.cars) if (c.mesh) roots.push(c.mesh);
  for (const p of propsGroup.children) roots.push(p);
  return roots;
}

function disposeObject(obj) {
  obj.traverse((o) => {
    if (o.geometry) o.geometry.dispose();
    if (o.material) {
      if (Array.isArray(o.material)) o.material.forEach((m) => m.dispose());
      else o.material.dispose();
    }
  });
}

function safeGet() {
  try {
    return localStorage.getItem(saveSlot.key);
  } catch {
    return null;
  }
}
