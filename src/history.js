import { fadeOpacity, setOpacity } from "./fade.js";
import { motionMs } from "./motion.js";
import { motion, UNDO_STACK_MAX } from "./tokens.js";

/**
 * Stroke undo/redo — opacity fade only (design B tokens).
 * No toast/panel. Ctrl/Cmd+Z · Shift+Z/Y.
 * --undo-stack-max: 50
 */
export class StrokeHistory {
  constructor({ roads, cars, propsGroup, placer, onEmptyChange }) {
    this.roads = roads;
    this.cars = cars;
    this.propsGroup = propsGroup;
    this.placer = placer;
    this.onEmptyChange = onEmptyChange || (() => {});
    /** @type {StrokeEntry[]} */
    this.undoStack = [];
    /** @type {StrokeEntry[]} */
    this.redoStack = [];
    this.busy = false;
  }

  pushStroke(seg, propObjects, carRecords) {
    this.undoStack.push({
      seg,
      props: propObjects.slice(),
      cars: carRecords.slice(),
    });
    while (this.undoStack.length > UNDO_STACK_MAX) {
      this.undoStack.shift();
    }
    this.redoStack.length = 0;
    this.onEmptyChange(false);
  }

  /** Full map replace (load) — drop undo/redo. */
  clear() {
    this.undoStack.length = 0;
    this.redoStack.length = 0;
    this.busy = false;
  }

  async undo() {
    if (this.busy || this.undoStack.length === 0) return;
    this.busy = true;
    const entry = this.undoStack.pop();
    // Demote batched ribbon → real mesh so opacity fade can run.
    if (entry.seg) this.roads.ensureFadeMesh(entry.seg);
    const roots = collectRoots(entry);
    await fadeOpacity(roots, 1, 0, motionMs(motion.undoFadeMs));
    this._detach(entry);
    this.redoStack.push(entry);
    this.busy = false;
    this.onEmptyChange(this.roads.segments.length === 0);
  }

  async redo() {
    if (this.busy || this.redoStack.length === 0) return;
    this.busy = true;
    const entry = this.redoStack.pop();
    this._attach(entry);
    if (entry.seg) this.roads.ensureFadeMesh(entry.seg);
    const roots = collectRoots(entry);
    setOpacity(roots, 0);
    await fadeOpacity(roots, 0, 1, motionMs(motion.redoFadeMs));
    if (entry.seg) this.roads.promoteToBatch(entry.seg);
    this.undoStack.push(entry);
    this.busy = false;
    this.onEmptyChange(false);
  }

  _detach(entry) {
    this.roads.detachSegment(entry.seg);
    for (const car of entry.cars) {
      this.cars.detachCar(car);
    }
    for (const obj of entry.props) {
      this.propsGroup.remove(obj);
      this.placer.release(obj);
    }
  }

  _attach(entry) {
    this.roads.attachSegment(entry.seg);
    for (const car of entry.cars) {
      this.cars.attachCar(car);
    }
    for (const obj of entry.props) {
      this.propsGroup.add(obj);
      this.placer.reoccupy(obj);
    }
  }
}

function collectRoots(entry) {
  const roots = [];
  if (entry.seg?.mesh) roots.push(entry.seg.mesh);
  for (const p of entry.props) roots.push(p);
  for (const c of entry.cars) if (c.mesh) roots.push(c.mesh);
  return roots;
}

/**
 * @typedef {{ seg: object, props: object[], cars: object[] }} StrokeEntry
 */
