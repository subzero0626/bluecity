import * as THREE from "three";
import { mapMat } from "./materials.js";
import { damp, dampAngle, motionMs, prefersReducedMotion } from "./motion.js";
import { RoadBatch } from "./road-batch.js";
import { alignShadow, makeRoadShadow } from "./shadow.js";
import { midpoint } from "./snap.js";
import { budget, motion, ROAD_WIDTH, shadow as shadowTok, tokens } from "./tokens.js";

const ROAD_Y = 0.03;
const EDGE_PAD = 0.1;
const HALF = ROAD_WIDTH / 2;
const EDGE_HALF = HALF + EDGE_PAD / 2;

/**
 * Rect segments + deduped round joints.
 * Settled ribbons live in InstancedMesh batches (backlog 13).
 * Preview stays separate; undo demotes a ribbon back to a fadeable mesh.
 */
export class RoadNetwork {
  constructor(scene) {
    this.scene = scene;
    this.segments = [];
    this.group = new THREE.Group();
    scene.add(this.group);

    this.preview = new THREE.Group();
    this.preview.visible = false;
    this.group.add(this.preview);
    this._previewRibbon = new THREE.Group();
    this.preview.add(this._previewRibbon);
    this._previewJointA = makeJointDisk({ x: 0, z: 0 }, true);
    this._previewJointB = makeJointDisk({ x: 0, z: 0 }, true);
    this.preview.add(this._previewJointA);
    this.preview.add(this._previewJointB);

    this.joints = new THREE.Group();
    this.group.add(this.joints);
    this._jointByKey = new Map();

    // Soft caps from design-tokens perf budget (grow on demand).
    this.batch = new RoadBatch(this.group, {
      ribbonCap: Math.max(64, Math.ceil(budget.houseSoft * 0.5)),
      jointCap: Math.max(80, Math.ceil(budget.houseSoft * 0.6)),
    });

    this._pops = [];
    this._jointPops = [];
    this._previewTarget = null;
    this._previewState = {
      x: 0,
      z: 0,
      length: 1,
      angle: 0,
      ax: 0,
      az: 0,
      bx: 0,
      bz: 0,
    };
    this._denyMul = 1;
    this._denyNudge = 0;
    this._denyNudgeDir = 1;
    this._snapDenyT = -1;
    this._lastSnapDenyAt = 0;
    this._overLimit = false;
    this._pxToWorld = 0.04;
  }

  setPixelScale(pxToWorld) {
    this._pxToWorld = Math.max(0.01, pxToWorld);
  }

  setPreview(start, snapped, { overLimit = false } = {}) {
    if (!snapped || snapped.cells < 1) {
      this._previewTarget = null;
      this.preview.visible = false;
      return;
    }
    const mid = midpoint(start, snapped.end);
    this._previewTarget = {
      x: mid.x,
      z: mid.z,
      length: snapped.length,
      angle: -snapped.angle,
      ax: start.x,
      az: start.z,
      bx: snapped.end.x,
      bz: snapped.end.z,
    };
    if (!this.preview.visible) {
      Object.assign(this._previewState, this._previewTarget);
      this._applyPreviewState();
    }
    this.preview.visible = true;
    if (overLimit && !this._overLimit) this.triggerSnapDeny();
    this._overLimit = overLimit;
    if (!overLimit && this._denyMul < 0.99 && this._snapDenyT < 0) {
      this._denyMul = 1;
    }
  }

  clearPreview() {
    this._previewTarget = null;
    this.preview.visible = false;
    this._overLimit = false;
    this._denyMul = 1;
    this._denyNudge = 0;
    this._snapDenyT = -1;
  }

  commit(start, snapped) {
    if (!snapped || snapped.cells < 1) return null;

    const mid = midpoint(start, snapped.end);
    const angleY = -snapped.angle;
    const ids = this.batch.allocRibbon(snapped.length, mid.x, mid.z, angleY, 0.92);

    // Proxy mesh for pop scale + undo fade demotion target.
    const mesh = new THREE.Group();
    mesh.position.set(mid.x, ROAD_Y, mid.z);
    mesh.rotation.y = angleY;
    mesh.userData.batched = true;
    this.group.add(mesh);

    const seg = {
      start: { ...start },
      end: { ...snapped.end },
      angle: snapped.angle,
      length: snapped.length,
      cells: snapped.cells,
      diagonal: snapped.diagonal,
      mesh,
      batchIds: ids,
      mid,
      angleY,
    };
    this.segments.push(seg);
    this._ensureJoint(start);
    this._ensureJoint(snapped.end);
    this._pops.push({ seg, t: 0 });
    this.clearPreview();
    return seg;
  }

  update(dt) {
    if (this._snapDenyT >= 0) {
      const dur = motionMs(motion.snapDenyMs, { off: true }) / 1000;
      if (dur <= 0) {
        this._denyMul = this._overLimit ? 0.5 : 1;
        this._denyNudge = 0;
        this._snapDenyT = -1;
      } else {
        this._snapDenyT += dt;
        const u = Math.min(1, this._snapDenyT / dur);
        this._denyMul =
          u < 0.5 ? 1 - 0.65 * (u * 2) : 0.35 + 0.5 * ((u - 0.5) * 2);
        const nudgePx = motion.snapDenyNudgePx * this._pxToWorld;
        this._denyNudge =
          Math.sin(u * Math.PI) * nudgePx * this._denyNudgeDir;
        if (u >= 1) {
          this._snapDenyT = -1;
          this._denyNudge = 0;
          this._denyMul = this._overLimit ? 0.5 : 0.85;
        }
      }
    }

    if (this._previewTarget && this.preview.visible) {
      const t = this._previewTarget;
      const s = this._previewState;
      const settle =
        this._overLimit || this._snapDenyT >= 0
          ? motionMs(motion.snapDenySettleMs, { off: true })
          : motion.previewHalfLifeMs;
      const hl = settle > 0 ? settle : 1;
      s.x = damp(s.x, t.x, hl, dt);
      s.z = damp(s.z, t.z, hl, dt);
      s.length = damp(s.length, t.length, hl, dt);
      s.angle = dampAngle(s.angle, t.angle, hl, dt);
      s.ax = damp(s.ax, t.ax, hl, dt);
      s.az = damp(s.az, t.az, hl, dt);
      s.bx = damp(s.bx, t.bx, hl, dt);
      s.bz = damp(s.bz, t.bz, hl, dt);
      this._applyPreviewState();
    }

    const duration = motion.snapAttachMs / 1000;
    for (let i = this._pops.length - 1; i >= 0; i--) {
      const pop = this._pops[i];
      pop.t += dt;
      const u = Math.min(1, pop.t / duration);
      const scale = 0.92 + 0.08 * motion.easeOut(u);
      const seg = pop.seg;
      if (seg.batchIds) {
        this.batch.setRibbonPair(
          seg.batchIds,
          seg.length,
          seg.mid.x,
          seg.mid.z,
          seg.angleY,
          scale
        );
      }
      if (u >= 1) this._pops.splice(i, 1);
    }
    for (let i = this._jointPops.length - 1; i >= 0; i--) {
      const pop = this._jointPops[i];
      pop.t += dt;
      const u = Math.min(1, pop.t / duration);
      const scale = 0.92 + 0.08 * motion.easeOut(u);
      if (pop.batchId != null) {
        this.batch.setJoint(pop.batchId, pop.x, pop.z, scale);
      } else if (pop.mesh) {
        pop.mesh.scale.setScalar(scale);
      }
      if (u >= 1) this._jointPops.splice(i, 1);
    }
  }

  _applyPreviewState() {
    const s = this._previewState;
    const mul = this._denyMul;
    rebuildRectRibbon(this._previewRibbon, s.length, true, mul);
    const nx = -Math.sin(-s.angle) * this._denyNudge;
    const nz = Math.cos(-s.angle) * this._denyNudge;
    this._previewRibbon.position.set(s.x + nx, ROAD_Y, s.z + nz);
    this._previewRibbon.rotation.y = s.angle;
    placeJointDisk(this._previewJointA, s.ax + nx, s.az + nz);
    placeJointDisk(this._previewJointB, s.bx + nx, s.bz + nz);
    applyPreviewOpacity(this._previewJointA, 0.32 * mul);
    applyPreviewOpacity(this._previewJointB, 0.32 * mul);
  }

  triggerSnapDeny() {
    const now = performance.now();
    if (now - this._lastSnapDenyAt < motion.snapDenyMs) return;
    this._lastSnapDenyAt = now;
    if (prefersReducedMotion()) {
      this._denyMul = 0.5;
      this._denyNudge = 0;
      this._snapDenyT = -1;
      return;
    }
    this._snapDenyT = 0;
    this._denyNudgeDir = Math.random() < 0.5 ? 1 : -1;
  }

  _ensureJoint(point) {
    const key = `${point.x.toFixed(3)},${point.z.toFixed(3)}`;
    if (this._jointByKey.has(key)) return;
    const id = this.batch.allocJoint(point.x, point.z, 0.92);
    this._jointByKey.set(key, { batchId: id, x: point.x, z: point.z });
    this._jointPops.push({ batchId: id, x: point.x, z: point.z, t: 0 });
  }

  /**
   * Before opacity fade: pull ribbon out of the instance batch into a real mesh.
   */
  ensureFadeMesh(seg) {
    if (!seg?.batchIds) return seg?.mesh;
    this.batch.freeRibbon(seg.batchIds);
    seg.batchIds = null;
    clearGroup(seg.mesh);
    rebuildRectRibbon(seg.mesh, seg.length, false, 1, seg.angleY);
    seg.mesh.position.set(seg.mid.x, ROAD_Y, seg.mid.z);
    seg.mesh.rotation.y = seg.angleY;
    seg.mesh.scale.setScalar(1);
    seg.mesh.userData.batched = false;
    return seg.mesh;
  }

  /** After redo fade-in: put ribbon back into the instance batch. */
  promoteToBatch(seg) {
    if (!seg || seg.batchIds) return;
    clearGroup(seg.mesh);
    seg.batchIds = this.batch.allocRibbon(
      seg.length,
      seg.mid.x,
      seg.mid.z,
      seg.angleY,
      1
    );
    seg.mesh.userData.batched = true;
  }

  detachSegment(seg) {
    const i = this.segments.indexOf(seg);
    if (i < 0) return;
    this.segments.splice(i, 1);
    if (seg.batchIds) {
      this.batch.freeRibbon(seg.batchIds);
      seg.batchIds = null;
    }
    this.group.remove(seg.mesh);
    if (this.segments.length === 0) this._clearJoints();
  }

  attachSegment(seg) {
    if (this.segments.includes(seg)) return;
    this.group.add(seg.mesh);
    this.segments.push(seg);
    if (!seg.batchIds) {
      seg.batchIds = this.batch.allocRibbon(
        seg.length,
        seg.mid.x,
        seg.mid.z,
        seg.angleY,
        1
      );
      clearGroup(seg.mesh);
      seg.mesh.userData.batched = true;
    }
    this._ensureJoint(seg.start);
    this._ensureJoint(seg.end);
  }

  _clearJoints() {
    for (const rec of this._jointByKey.values()) {
      this.batch.freeJoint(rec.batchId);
    }
    this._jointByKey.clear();
    this._jointPops.length = 0;
  }

  /** Full clear for load/replace — frees batch ribbons + joints. */
  clearAll() {
    this.clearPreview();
    while (this.segments.length) {
      const seg = this.segments[0];
      this.detachSegment(seg);
      disposeTree(seg.mesh);
    }
    this._pops.length = 0;
  }

  pulseDenyPreview() {
    this.triggerSnapDeny();
  }
}

function rebuildRectRibbon(group, length, preview, opacityMul = 1, angleY = 0) {
  clearGroup(group);
  const len = Math.max(0.05, length);
  const edgeOp = preview ? 0.45 * opacityMul : 1;
  const fillOp = preview ? 0.32 * opacityMul : 1;
  // Settled ribbons: one soft shadow under edge (skip preview).
  if (!preview && shadowTok.underEdge) {
    const shadow = makeRoadShadow(len);
    shadow.position.y = -0.01;
    alignShadow(shadow, angleY);
    if (opacityMul < 1) {
      shadow.material = shadow.material.clone();
      shadow.material.opacity = shadowTok.opacity * opacityMul;
    }
    group.add(shadow);
  }
  const edge = new THREE.Mesh(
    new THREE.BoxGeometry(len, 0.028, ROAD_WIDTH + EDGE_PAD),
    mapMat(preview ? tokens.accent : tokens.roadEdge, {
      transparent: preview || opacityMul < 1,
      opacity: edgeOp,
    })
  );
  const fill = new THREE.Mesh(
    new THREE.BoxGeometry(len, 0.034, ROAD_WIDTH),
    mapMat(preview ? tokens.accent : tokens.road, {
      transparent: preview || opacityMul < 1,
      opacity: fillOp,
    })
  );
  fill.position.y = 0.004;
  group.add(edge);
  group.add(fill);
}

function applyPreviewOpacity(group, opacity) {
  group.traverse((o) => {
    if (!o.isMesh || !o.material) return;
    o.material.transparent = true;
    o.material.opacity = opacity;
  });
}

function makeJointDisk(point, preview = false) {
  const g = new THREE.Group();
  const r = preview ? EDGE_HALF * 0.98 : HALF * 0.98;
  const fill = new THREE.Mesh(
    new THREE.CylinderGeometry(r, r, 0.032, 20),
    mapMat(preview ? tokens.accent : tokens.road, {
      transparent: preview,
      opacity: preview ? 0.32 : 1,
      depthWrite: !preview,
    })
  );
  fill.position.y = 0.001;
  g.add(fill);
  placeJointDisk(g, point.x, point.z);
  return g;
}

function placeJointDisk(group, x, z) {
  group.position.set(x, ROAD_Y - 0.002, z);
}

function clearGroup(group) {
  while (group.children.length) {
    const child = group.children[0];
    group.remove(child);
    disposeTree(child);
  }
}

function disposeTree(root) {
  if (!root) return;
  root.traverse((o) => {
    if (o.geometry) o.geometry.dispose();
    if (o.material) {
      if (Array.isArray(o.material)) o.material.forEach((m) => m.dispose());
      else o.material.dispose();
    }
  });
}
