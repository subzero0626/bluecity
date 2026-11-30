import * as THREE from "three";
import { mapMat } from "./materials.js";
import { midpoint } from "./snap.js";
import { motion, ROAD_WIDTH, tokens } from "./tokens.js";

const ROAD_Y = 0.03;
const EDGE_PAD = 0.1;

export class RoadNetwork {
  constructor(scene) {
    this.scene = scene;
    this.segments = [];
    this.group = new THREE.Group();
    scene.add(this.group);

    this.preview = new THREE.Group();
    this.preview.visible = false;
    this.group.add(this.preview);

    this._pops = [];
  }

  /** Live snap preview: already locked to 45° + integer cells while dragging. */
  setPreview(start, snapped) {
    if (!snapped || snapped.cells < 1) {
      this.preview.visible = false;
      return;
    }
    rebuildRibbon(this.preview, snapped.length, true);
    const mid = midpoint(start, snapped.end);
    this.preview.position.set(mid.x, ROAD_Y, mid.z);
    this.preview.rotation.y = -snapped.angle;
    this.preview.scale.setScalar(1);
    this.preview.visible = true;
  }

  clearPreview() {
    this.preview.visible = false;
  }

  commit(start, snapped) {
    if (!snapped || snapped.cells < 1) return null;

    const mesh = new THREE.Group();
    rebuildRibbon(mesh, snapped.length, false);
    const mid = midpoint(start, snapped.end);
    mesh.position.set(mid.x, ROAD_Y, mid.z);
    mesh.rotation.y = -snapped.angle;
    mesh.scale.setScalar(0.94);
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
      pop.mesh.scale.setScalar(0.94 + 0.06 * motion.easeOut(u));
      if (u >= 1) this._pops.splice(i, 1);
    }
  }
}

/**
 * One continuous stadium Shape (edge + fill) — no separate join disks/caps
 * that stack into bumpy circles at ends and bends.
 */
function rebuildRibbon(group, length, preview) {
  clearGroup(group);
  const bodyLen = Math.max(ROAD_WIDTH, length);
  const halfW = ROAD_WIDTH / 2;

  const edge = new THREE.Mesh(
    stadiumGeometry(bodyLen, halfW + EDGE_PAD / 2),
    mapMat(preview ? tokens.accent : tokens.roadEdge, {
      transparent: preview,
      opacity: preview ? 0.45 : 1,
    })
  );
  edge.rotation.x = -Math.PI / 2;
  edge.position.y = 0;
  group.add(edge);

  const fill = new THREE.Mesh(
    stadiumGeometry(bodyLen, halfW),
    mapMat(preview ? tokens.accent : tokens.road, {
      transparent: preview,
      opacity: preview ? 0.32 : 1,
    })
  );
  fill.rotation.x = -Math.PI / 2;
  fill.position.y = 0.004;
  group.add(fill);

  group.userData.length = bodyLen;
}

/** Stadium in XY (length along X); rotate -X→floor for XZ ribbon. */
function stadiumGeometry(length, radius) {
  const shape = new THREE.Shape();
  const l = Math.max(length, radius * 2 + 0.001);
  const r = radius;
  const x0 = -l / 2 + r;
  const x1 = l / 2 - r;
  shape.moveTo(x0, -r);
  shape.lineTo(x1, -r);
  shape.absarc(x1, 0, r, -Math.PI / 2, Math.PI / 2, false);
  shape.lineTo(x0, r);
  shape.absarc(x0, 0, r, Math.PI / 2, (3 * Math.PI) / 2, false);
  return new THREE.ShapeGeometry(shape, 20);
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
