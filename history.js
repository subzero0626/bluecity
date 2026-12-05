import { fadeOpacity, setOpacity } from "./fade.js";
import { motionMs } from "./motion.js";
import { motion } from "./tokens.js";

/**
 * Stroke undo/redo — opacity fade only (design B tokens).
 * No toast/panel. Ctrl/Cmd+Z · Shift+Z/Y.
 *
 * R1 B1:
 *  - Every request is queued (never dropped). If more requests are waiting
 *    when a step starts, that step skips its fade and applies instantly, so
 *    rapid Z / Shift+Z mashing stays in order and catches up immediately.
 *  - undo = road detach + the stroke's props + every car spawned on / driving
 *    on the road + restore props the stroke displaced. redo = exact reverse.
 *  - A step that throws is logged and the queue keeps going (no stuck lock).
 *  - After a fade-in, materials go back to fully opaque (no pale leftovers).
 */
export class StrokeHistory {
  constructor({ roads, cars, propsGroup, placer, onEmptyChange, onUndone, onRedone, canRedo, canUndo }) {
    this.canUndo = canUndo || (() => true);
    /** R4: 도로 칸 환원/재소비·저장 훅 */
    this.onUndone = onUndone || (() => {});
    this.onRedone = onRedone || (() => {});
    this.canRedo = canRedo || (() => true);
    this.roads = roads;
    this.cars = cars;
    this.propsGroup = propsGroup;
    this.placer = placer;
    this.onEmptyChange = onEmptyChange || (() => {});
    /** @type {StrokeEntry[]} */
    this.undoStack = [];
    /** @type {StrokeEntry[]} */
    this.redoStack = [];
    /** @type {("undo" | "redo")[]} */
    this._queue = [];
    this.busy = false;
  }

  pushStroke(seg, propObjects = [], carRecords = [], displaced = []) {
    this.undoStack.push({
      seg,
      props: (propObjects || []).slice(),
      cars: (carRecords || []).slice(),
      displaced: (displaced || []).slice(),
      removedCars: null,
    });
    this.redoStack.length = 0;
    this.onEmptyChange(false);
  }

  undo() {
    return this._enqueue("undo");
  }

  redo() {
    return this._enqueue("redo");
  }

  _enqueue(op) {
    this._queue.push(op);
    if (!this.busy) this._pump();
  }

  async _pump() {
    this.busy = true;
    while (this._queue.length) {
      const op = this._queue.shift();
      const instant = this._queue.length > 0;
      try {
        if (op === "undo") await this._undoStep(instant);
        else await this._redoStep(instant);
      } catch (err) {
        console.error("[history]", op, err);
      }
    }
    this.busy = false;
  }

  /**
   * 수정 모드 지우기 (2026-12-05): 고른 획들을 떼고, 그 자체를 한 칸의 기록으로 쌓는다.
   * Z = 지운 획을 원래 자리(스택 순서)로 되살림, Shift+Z = 다시 지움.
   * @returns {number} 돌려받을 도로 칸 수
   */
  async eraseEntries(entries, instant = false) {
    const items = [];
    for (let i = 0; i < this.undoStack.length; i++) {
      if (entries.includes(this.undoStack[i])) items.push({ entry: this.undoStack[i], index: i });
    }
    if (!items.length) return 0;
    const rec = { seg: null, erase: { items, trimmed: [], cells: 0 }, props: [], cars: [], displaced: [] };
    await this._applyErase(rec, instant);
    this.undoStack.push(rec);
    this.redoStack.length = 0;
    return rec.erase.cells;
  }

  async _applyErase(rec, instant) {
    // 자리는 지금 스택 기준으로 다시 잰다 (다시 실행 사이에 순서가 바뀌었을 수 있음)
    const items = rec.erase.items
      .map(({ entry }) => ({ entry, index: this.undoStack.indexOf(entry) }))
      .filter((it) => it.index >= 0)
      .sort((a, b) => a.index - b.index);
    rec.erase.items = items;
    const dur = instant ? 0 : motionMs(motion.undoFadeMs);
    if (dur > 0) {
      const meshes = [];
      for (const { entry } of items) {
        meshes.push(this.roads.ensureFadeMesh(entry.seg), ...entry.props);
        for (const c of this._carsFor(entry)) meshes.push(c.mesh);
      }
      await fadeOpacity(meshes.filter(Boolean), 1, 0, dur);
    }
    const removed = new Set(items.flatMap(({ entry }) => entry.props));
    let cells = 0;
    // 나중에 생긴 것부터 떼어야, 앞 도로가 밀어낸 건물이 되살아났다가 남는 일이 없다
    for (let k = items.length - 1; k >= 0; k--) {
      const { entry, index } = items[k];
      this._detach(entry);
      cells += entry.seg?.cells || 0;
      this.undoStack.splice(index, 1);
    }
    rec.erase.trimmed = [];
    for (const en of this.undoStack) {
      if (!en.displaced?.some((o) => removed.has(o))) continue;
      rec.erase.trimmed.push({ en, before: en.displaced });
      en.displaced = en.displaced.filter((o) => !removed.has(o));
    }
    rec.erase.cells = cells;
    this.onEmptyChange(this.roads.segments.length === 0);
  }

  async _unapplyErase(rec, instant) {
    const { items, trimmed } = rec.erase;
    for (const { en, before } of trimmed) en.displaced = before;
    // 앞에 생긴 것부터 원래 자리로
    for (const { entry, index } of items) {
      this._attach(entry);
      this.undoStack.splice(index, 0, entry);
    }
    const all = [];
    for (const { entry } of items) {
      if (entry.seg) this.roads.ensureFadeMesh(entry.seg);
      const carMeshes = (entry.removedCars || entry.cars).map((c) => c.mesh);
      all.push(entry.seg?.mesh, ...entry.props, ...carMeshes);
    }
    const roots = all.filter(Boolean);
    const dur = instant ? 0 : motionMs(motion.redoFadeMs);
    if (dur > 0) {
      setOpacity(roots, 0);
      await fadeOpacity(roots, 0, 1, dur);
    }
    makeOpaque(roots);
    for (const { entry } of items) if (entry.seg) this.roads.promoteToBatch(entry.seg);
    this.onEmptyChange(false);
  }

  /** 2026-12-05 사용자: Z는 지운 것 되살리기에만 쓴다 (그린 도로는 되돌리지 않음). */
  async _undoStep(instant) {
    let at = -1;
    for (let i = this.undoStack.length - 1; i >= 0; i--) {
      if (this.undoStack[i].erase) {
        at = i;
        break;
      }
    }
    if (at < 0) return;
    const rec = this.undoStack[at];
    if (!this.canUndo(rec)) return;
    // 지운 뒤에 새로 그린 도로는 그대로 두고, 지운 기록만 빼서 되살린다
    this.undoStack.splice(at, 1);
    await this._unapplyErase(rec, instant);
    this.redoStack.push(rec);
    this.onUndone(rec);
  }

  /** 예전 획 단위 되돌리기 (지금은 쓰지 않음) */
  async _undoStrokeStep(instant) {
    const entry = this.undoStack.pop();
    if (!entry) return;
    const seg = entry.seg;
    // Demote batched ribbon → real mesh so opacity fade can run.
    if (seg) this.roads.ensureFadeMesh(seg);
    const dur = instant ? 0 : motionMs(motion.undoFadeMs);
    if (dur > 0) {
      const roots = [seg?.mesh, ...entry.props, ...this._carsFor(entry).map((c) => c.mesh)];
      await fadeOpacity(roots, 1, 0, dur);
    }
    this._detach(entry);
    this.redoStack.push(entry);
    this.onEmptyChange(this.roads.segments.length === 0);
    this.onUndone(entry);
  }

  async _redoStep(instant) {
    const top = this.redoStack[this.redoStack.length - 1];
    if (!top) return;
    if (top.erase) {
      this.redoStack.pop();
      await this._applyErase(top, instant);
      this.undoStack.push(top);
      this.onRedone(top);
      return;
    }
    if (!this.canRedo(top)) return;
    const entry = this.redoStack.pop();
    this._attach(entry);
    const seg = entry.seg;
    const carMeshes = (entry.removedCars || entry.cars).map((c) => c.mesh);
    const roots = [...entry.props, ...carMeshes];
    const dur = instant ? 0 : motionMs(motion.redoFadeMs);
    if (dur > 0) {
      if (seg) this.roads.ensureFadeMesh(seg);
      const all = seg?.mesh ? [seg.mesh, ...roots] : roots;
      setOpacity(all, 0);
      await fadeOpacity(all, 0, 1, dur);
    }
    makeOpaque(roots);
    if (seg) this.roads.promoteToBatch(seg);
    this.undoStack.push(entry);
    this.onEmptyChange(false);
    this.onRedone(entry);
  }

  /** Cars that leave with this stroke: its own + any on / spawned on its road. */
  _carsFor(entry) {
    const set = new Set();
    const live = this.cars.cars || [];
    for (const c of entry.cars) if (live.includes(c)) set.add(c);
    if (entry.seg && this.cars.carsAffectedBy) {
      for (const c of this.cars.carsAffectedBy(entry.seg)) set.add(c);
    }
    return [...set];
  }

  _detach(entry) {
    const leaving = this._carsFor(entry);
    if (entry.seg) this.roads.detachSegment(entry.seg);
    for (const car of leaving) this.cars.detachCar(car);
    entry.removedCars = leaving;
    for (const obj of entry.props) {
      this.propsGroup.remove(obj);
      this.placer.release(obj);
    }
    // Props this stroke pushed aside come back as they were.
    for (const obj of entry.displaced) {
      makeOpaque([obj]);
      if (!obj.parent) this.propsGroup.add(obj);
      this.placer.reoccupy(obj);
    }
  }

  _attach(entry) {
    if (entry.seg) this.roads.attachSegment(entry.seg);
    for (const obj of entry.displaced) {
      this.propsGroup.remove(obj);
      this.placer.release(obj);
    }
    for (const car of entry.removedCars || entry.cars) {
      this.cars.attachCar(car);
    }
    for (const obj of entry.props) {
      this.propsGroup.add(obj);
      this.placer.reoccupy(obj);
    }
  }
}

/** Undo fade leaves transparent materials behind — restore solid rendering. */
function makeOpaque(roots) {
  for (const root of roots) {
    if (!root) continue;
    root.traverse((o) => {
      if (!o.isMesh || !o.material) return;
      const mats = Array.isArray(o.material) ? o.material : [o.material];
      if (o.userData.baseOpacity != null) {
        // 원래 반투명(차 밑 그림자): 제 진하기로 되돌리고 반투명 유지
        for (const m of mats) m.opacity = o.userData.baseOpacity;
        return;
      }
      for (const m of mats) {
        m.opacity = 1;
        m.transparent = false;
        m.depthWrite = true;
        m.needsUpdate = true;
      }
    });
  }
}

/**
 * @typedef {{ seg: object, props: object[], cars: object[],
 *   displaced: object[], removedCars: object[] | null }} StrokeEntry
 */
