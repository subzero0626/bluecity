import * as THREE from "three";
import { midpoint } from "./snap.js";
import { motion, ROAD_WIDTH, tokens } from "./tokens.js";

export class RoadNetwork {
  constructor(scene) {
    this.scene = scene;
    this.segments = [];
    this.group = new THREE.Group();
    scene.add(this.group);

    this.preview = makeRoadMesh(1, true);
    this.preview.visible = false;
    this.group.add(this.preview);

    this._previewTarget = { x: 0, z: 0, length: 1, angle: 0, visible: false };
    this._previewState = { x: 0, z: 0, length: 1, angle: 0 };
    this._pops = [];
  }

  setPreview(start, snapped) {
    if (!snapped || snapped.cells < 1) {
      this._previewTarget.visible = false;
      return;
    }
    const mid = midpoint(start, snapped.end);
    this._previewTarget = {
      x: mid.x,
      z: mid.z,
      length: snapped.length,
      angle: -snapped.angle,
      visible: true,
    };
  }

  clearPreview() {
    this._previewTarget.visible = false;
    this.preview.visible = false;
  }

  commit(start, snapped) {
    if (!snapped || snapped.cells < 1) return null;
    const mid = midpoint(start, snapped.end);
    const mesh = makeRoadMesh(snapped.length, false);
    mesh.position.set(mid.x, 0.02, mid.z);
    mesh.rotation.y = -snapped.angle;
    mesh.scale.set(0.88, 1, 0.88);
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
    const t = this._previewTarget;
    const s = this._previewState;
    // Reach target in ~roadPreviewMs with strong ease-out feel
    const k = 1 - Math.exp((-dt * 1000) / motion.roadPreviewMs);

    if (t.visible) {
      this.preview.visible = true;
      s.x += (t.x - s.x) * k;
      s.z += (t.z - s.z) * k;
      s.length += (t.length - s.length) * k;
      s.angle += shortestAngle(t.angle - s.angle) * k;
      applyRoadTransform(this.preview, s.x, s.z, s.length, s.angle);
    } else if (this.preview.visible) {
      this.preview.visible = false;
    }

    const duration = motion.snapAttachMs / 1000;
    for (let i = this._pops.length - 1; i >= 0; i--) {
      const pop = this._pops[i];
      pop.t += dt;
      const u = Math.min(1, pop.t / duration);
      const eased = motion.easeOut(u);
      const scale = 0.88 + 0.12 * eased;
      pop.mesh.scale.set(scale, 1, scale);
      if (u >= 1) this._pops.splice(i, 1);
    }
  }
}

function makeRoadMesh(length, preview) {
  const group = new THREE.Group();
  const edge = new THREE.Mesh(
    new THREE.BoxGeometry(1, 0.03, ROAD_WIDTH + 0.1),
    new THREE.MeshLambertMaterial({
      color: preview ? tokens.accent : tokens.roadEdge,
      flatShading: true,
      transparent: preview,
      opacity: preview ? 0.5 : 1,
    })
  );
  const fill = new THREE.Mesh(
    new THREE.BoxGeometry(1, 0.035, ROAD_WIDTH),
    new THREE.MeshLambertMaterial({
      color: preview ? tokens.accent : tokens.road,
      flatShading: true,
      transparent: preview,
      opacity: preview ? 0.35 : 1,
    })
  );
  fill.position.y = 0.01;
  group.add(edge);
  group.add(fill);
  applyRoadTransform(group, 0, 0, length, 0);
  return group;
}

function applyRoadTransform(mesh, x, z, length, angle) {
  mesh.position.set(x, 0.02, z);
  mesh.rotation.y = angle;
  mesh.scale.x = Math.max(0.01, length);
}

function shortestAngle(delta) {
  while (delta > Math.PI) delta -= Math.PI * 2;
  while (delta < -Math.PI) delta += Math.PI * 2;
  return delta;
}
