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
  constructor({ roads, cars, propsGroup, placer, onEmptyChange, onUndone, onRedone, canRedo }) {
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

  async _undoStep(instant) {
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
