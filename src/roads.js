import * as THREE from "three";
import { mapMat } from "./materials.js";
import { midpoint } from "./snap.js";
import { motion, ROAD_WIDTH, tokens } from "./tokens.js";

const ROAD_Y = 0.03;
const EDGE_PAD = 0.1;
const HALF = ROAD_WIDTH / 2;
const EDGE_HALF = HALF + EDGE_PAD / 2;

/**
 * Roads as one visual ribbon network:
 * - each segment = flat rectangle (no end caps)
 * - each vertex = one round joint disk (fills V-gaps at bends)
 * Disks are deduped by position so joins read as a single continuous ribbon.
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

    this.joints = new THREE.Group();
    this.group.add(this.joints);
    /** @type {Map<string, THREE.Group>} */
    this._jointByKey = new Map();

    this._pops = [];
  }

  setPreview(start, snapped) {
    if (!snapped || snapped.cells < 1) {
      this.preview.visible = false;
      return;
    }
    // Preview lives at origin; place ribbon + end disks in world via children.
    clearGroup(this.preview);
    const ribbon = new THREE.Group();
    rebuildRectRibbon(ribbon, snapped.length, true);
    const mid = midpoint(start, snapped.end);
    ribbon.position.set(mid.x, ROAD_Y, mid.z);
    ribbon.rotation.y = -snapped.angle;
    this.preview.add(ribbon);
    this.preview.add(makeJointDisk(start, true));
    this.preview.add(makeJointDisk(snapped.end, true));
    this.preview.position.set(0, 0, 0);
    this.preview.rotation.set(0, 0, 0);
    this.preview.scale.setScalar(1);
    this.preview.visible = true;
  }

  clearPreview() {
    this.preview.visible = false;
  }

  commit(start, snapped) {
    if (!snapped || snapped.cells < 1) return null;

    const mesh = new THREE.Group();
    rebuildRectRibbon(mesh, snapped.length, false);
    const mid = midpoint(start, snapped.end);
    mesh.position.set(mid.x, ROAD_Y, mid.z);
    mesh.rotation.y = -snapped.angle;
    mesh.scale.setScalar(0.96);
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
    const duration = motion.snapAttachMs / 1000;
    for (let i = this._pops.length - 1; i >= 0; i--) {
      const pop = this._pops[i];
      pop.t += dt;
      const u = Math.min(1, pop.t / duration);
      pop.mesh.scale.setScalar(0.96 + 0.04 * motion.easeOut(u));
      if (u >= 1) this._pops.splice(i, 1);
    }
  }

  _ensureJoint(point) {
    const key = `${point.x.toFixed(3)},${point.z.toFixed(3)}`;
    if (this._jointByKey.has(key)) return;
    const joint = makeJointDisk(point);
    this.joints.add(joint);
    this._jointByKey.set(key, joint);
  }
}

/** Flat rectangle ribbon (edge + fill). Ends are open — joints cover corners. */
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
  group.userData.length = len;
}

function makeJointDisk(point, preview = false) {
  const g = new THREE.Group();
  const edge = new THREE.Mesh(
    new THREE.CylinderGeometry(EDGE_HALF, EDGE_HALF, 0.028, 28),
    mapMat(preview ? tokens.accent : tokens.roadEdge, {
      transparent: preview,
      opacity: preview ? 0.45 : 1,
    })
  );
  edge.position.set(point.x, ROAD_Y, point.z);
  const fill = new THREE.Mesh(
    new THREE.CylinderGeometry(HALF, HALF, 0.034, 28),
    mapMat(preview ? tokens.accent : tokens.road, {
      transparent: preview,
      opacity: preview ? 0.32 : 1,
    })
  );
  fill.position.set(point.x, ROAD_Y + 0.004, point.z);
  g.add(edge);
  g.add(fill);
  return g;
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
