import * as THREE from "three";
import { mapMat } from "./materials.js";
import { damp, dampAngle } from "./motion.js";
import { midpoint } from "./snap.js";
import { motion, ROAD_WIDTH, tokens } from "./tokens.js";

const ROAD_Y = 0.03;
const EDGE_PAD = 0.1;
const HALF = ROAD_WIDTH / 2;
const EDGE_HALF = HALF + EDGE_PAD / 2;

/**
 * Rect segments + deduped round joints.
 * Preview / snap-attach use token ease-out damp (no bounce).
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
  }

  setPreview(start, snapped) {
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
  }

  clearPreview() {
    this._previewTarget = null;
    this.preview.visible = false;
  }

  commit(start, snapped) {
    if (!snapped || snapped.cells < 1) return null;

    const mesh = new THREE.Group();
    rebuildRectRibbon(mesh, snapped.length, false);
    const mid = midpoint(start, snapped.end);
    mesh.position.set(mid.x, ROAD_Y, mid.z);
    mesh.rotation.y = -snapped.angle;
    mesh.scale.setScalar(0.92);
    this.group.add(mesh);

    const seg = {
      start: { ...start },
      end: { ...snapped.end },
      angle: snapped.angle,
      length: snapped.length,
      cells: snapped.cells,
      diagonal: snapped.diagonal,
      mesh,
    };
    this.segments.push(seg);
    this._ensureJoint(start);
    this._ensureJoint(snapped.end);
    this._pops.push({ mesh, t: 0 });
    this.clearPreview();
    return seg;
  }

  update(dt) {
    if (this._previewTarget && this.preview.visible) {
      const t = this._previewTarget;
      const s = this._previewState;
      const hl = motion.previewHalfLifeMs;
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
      pop.mesh.scale.setScalar(0.92 + 0.08 * motion.easeOut(u));
      if (u >= 1) this._pops.splice(i, 1);
    }
    for (let i = this._jointPops.length - 1; i >= 0; i--) {
      const pop = this._jointPops[i];
      pop.t += dt;
      const u = Math.min(1, pop.t / duration);
      // Cap at 1 — overshoot made join disks read as thick circle ghosts.
      pop.mesh.scale.setScalar(0.92 + 0.08 * motion.easeOut(u));
      if (u >= 1) this._jointPops.splice(i, 1);
    }
  }

  _applyPreviewState() {
    const s = this._previewState;
    rebuildRectRibbon(this._previewRibbon, s.length, true);
    this._previewRibbon.position.set(s.x, ROAD_Y, s.z);
    this._previewRibbon.rotation.y = s.angle;
    placeJointDisk(this._previewJointA, s.ax, s.az);
    placeJointDisk(this._previewJointB, s.bx, s.bz);
  }

  _ensureJoint(point) {
    const key = `${point.x.toFixed(3)},${point.z.toFixed(3)}`;
    if (this._jointByKey.has(key)) return;
    const joint = makeJointDisk(point, false);
    joint.scale.setScalar(0.92);
    this.joints.add(joint);
    this._jointByKey.set(key, joint);
    this._jointPops.push({ mesh: joint, t: 0 });
  }
}

function rebuildRectRibbon(group, length, preview) {
  clearGroup(group);
  const len = Math.max(0.05, length);
  const edge = new THREE.Mesh(
    new THREE.BoxGeometry(len, 0.028, ROAD_WIDTH + EDGE_PAD),
    mapMat(preview ? tokens.accent : tokens.roadEdge, {
      transparent: preview,
      opacity: preview ? 0.45 : 1,
    })
  );
  const fill = new THREE.Mesh(
    new THREE.BoxGeometry(len, 0.034, ROAD_WIDTH),
    mapMat(preview ? tokens.accent : tokens.road, {
      transparent: preview,
      opacity: preview ? 0.32 : 1,
    })
  );
  fill.position.y = 0.004;
  group.add(edge);
  group.add(fill);
}

/**
 * Fill-only plug (no edge ring). Edge+fill cylinders stacked as a
 * concentric "ghost circle" on corners — tester B 잔영. Ribbon edges
 * already outline the stroke; joint only closes the miter gap.
 */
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
  // Slightly under ribbon fill to avoid z-fight rings.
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
    child.traverse((o) => {
      if (o.geometry) o.geometry.dispose();
      if (o.material) {
        if (Array.isArray(o.material)) o.material.forEach((m) => m.dispose());
        else o.material.dispose();
      }
    });
  }
}
