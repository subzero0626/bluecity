import * as THREE from "three";
import { midpoint } from "./snap.js";
import { motion, ROAD_WIDTH, tokens } from "./tokens.js";

const ROAD_Y = 0.03;
const EDGE_PAD = 0.08;

export class RoadNetwork {
  constructor(scene) {
    this.scene = scene;
    this.segments = [];
    this.group = new THREE.Group();
    scene.add(this.group);

    this.preview = new THREE.Group();
    this.preview.visible = false;
    this.group.add(this.preview);
    this._previewLen = -1;

    this._pops = [];
  }

  /**
   * Live snap preview: already locked to 45° + integer cells while dragging.
   */
  setPreview(start, snapped) {
    if (!snapped || snapped.cells < 1) {
      this.preview.visible = false;
      return;
    }
    rebuildStadium(this.preview, snapped.length, true);
    this._previewLen = snapped.length;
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
    rebuildStadium(mesh, snapped.length, false);
    const mid = midpoint(start, snapped.end);
    mesh.position.set(mid.x, ROAD_Y, mid.z);
    mesh.rotation.y = -snapped.angle;
    mesh.scale.setScalar(0.92);
    this.group.add(mesh);

    // Round joints at ends — overlapping disks soften bends.
    this.group.add(makeJoinDisk(start));
    this.group.add(makeJoinDisk(snapped.end));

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
      pop.mesh.scale.setScalar(0.92 + 0.08 * motion.easeOut(u));
      if (u >= 1) this._pops.splice(i, 1);
    }
  }
}

/** Flat stadium (rounded-end ribbon) along local +X. Length baked in geometry. */
function rebuildStadium(group, length, preview) {
  clearGroup(group);
  const radius = ROAD_WIDTH / 2;
  const edgeR = radius + EDGE_PAD / 2;
  const bodyLen = Math.max(0.01, length);

  group.add(
    stadiumPart(bodyLen, edgeR, 0.028, preview ? tokens.accent : tokens.roadEdge, preview, preview ? 0.45 : 1)
  );
  const fill = stadiumPart(
    bodyLen,
    radius,
    0.034,
    preview ? tokens.accent : tokens.road,
    preview,
    preview ? 0.32 : 1
  );
  fill.position.y = 0.006;
  group.add(fill);
  group.userData.length = bodyLen;
}

function stadiumPart(length, radius, height, color, preview, opacity) {
  const g = new THREE.Group();
  const cylLen = Math.max(0.001, length - 2 * radius);
  const mat = new THREE.MeshLambertMaterial({
    color,
    flatShading: true,
    transparent: preview || opacity < 1,
    opacity,
  });

  g.add(new THREE.Mesh(new THREE.BoxGeometry(cylLen, height, radius * 2), mat));

  const capGeo = new THREE.CylinderGeometry(radius, radius, height, 18);
  const capA = new THREE.Mesh(capGeo, mat);
  capA.position.x = -cylLen / 2;
  g.add(capA);
  const capB = new THREE.Mesh(capGeo, mat);
  capB.position.x = cylLen / 2;
  g.add(capB);
  return g;
}

function makeJoinDisk(point) {
  const group = new THREE.Group();
  const edgeR = ROAD_WIDTH / 2 + EDGE_PAD / 2;
  const edge = new THREE.Mesh(
    new THREE.CylinderGeometry(edgeR, edgeR, 0.026, 20),
    new THREE.MeshLambertMaterial({ color: tokens.roadEdge, flatShading: true })
  );
  edge.position.set(point.x, ROAD_Y, point.z);
  const fill = new THREE.Mesh(
    new THREE.CylinderGeometry(ROAD_WIDTH / 2, ROAD_WIDTH / 2, 0.032, 20),
    new THREE.MeshLambertMaterial({ color: tokens.road, flatShading: true })
  );
  fill.position.set(point.x, ROAD_Y + 0.004, point.z);
  group.add(edge);
  group.add(fill);
  return group;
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
