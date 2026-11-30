import * as THREE from "three";
import { mapMat } from "./materials.js";
import {
  ROAD_SHADOW_W,
  shadowMaterial,
  shadowWorldOffset,
} from "./shadow.js";
import { ROAD_WIDTH, shadow as shadowTok, tokens } from "./tokens.js";

const ROAD_Y = 0.03;
const EDGE_PAD = 0.1;
const HALF = ROAD_WIDTH / 2;
/** Shadow sits under edge (--shadow-under-edge). */
const SHADOW_Y = ROAD_Y - 0.01;

/**
 * Backlog 13: InstancedMesh batch for committed roads.
 * Capacity sized from design-tokens perf budget (many ribbons/joints).
 * Soft shadow: one layer per ribbon blob (not per joint).
 */
export class RoadBatch {
  constructor(parent, { ribbonCap = 256, jointCap = 320 } = {}) {
    this.parent = parent;
    this.fillMat = mapMat(tokens.road);
    this.edgeMat = mapMat(tokens.roadEdge);
    this.jointMat = mapMat(tokens.road);
    this.shadowMat = shadowMaterial();

    this.fillGeo = new THREE.BoxGeometry(1, 0.034, ROAD_WIDTH);
    this.edgeGeo = new THREE.BoxGeometry(1, 0.028, ROAD_WIDTH + EDGE_PAD);
    this.shadowGeo = new THREE.BoxGeometry(1, 0.01, ROAD_SHADOW_W);
    this.jointGeo = new THREE.CylinderGeometry(
      HALF * 0.98,
      HALF * 0.98,
      0.032,
      16
    );

    this._ribbonCap = ribbonCap;
    this._jointCap = jointCap;
    this._fills = makeInstanced(this.fillGeo, this.fillMat, ribbonCap);
    this._edges = makeInstanced(this.edgeGeo, this.edgeMat, ribbonCap);
    this._shadows = shadowTok.underEdge
      ? makeInstanced(this.shadowGeo, this.shadowMat, ribbonCap)
      : null;
    this._joints = makeInstanced(this.jointGeo, this.jointMat, jointCap);
    const meshes = [this._fills, this._edges, this._joints];
    if (this._shadows) meshes.push(this._shadows);
    for (const m of meshes) {
      m.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
      parent.add(m);
    }
    if (this._shadows) this._shadows.renderOrder = -2;

    this._ribbonFree = [];
    this._jointFree = [];
    this._ribbonUsed = 0;
    this._jointUsed = 0;
    this._tmp = new THREE.Object3D();
    this._hide = new THREE.Matrix4().makeScale(0, 0, 0);
  }

  /** @returns {{ fill: number, edge: number, shadow: number|null }} */
  allocRibbon(length, x, z, angleY, scale = 1) {
    // One instance index per ribbon blob (fill + edge + shadow share it).
    const id = this._allocRibbonIndex();
    const ids = {
      fill: id,
      edge: id,
      shadow: this._shadows ? id : null,
    };
    this.setRibbonPair(ids, length, x, z, angleY, scale);
    return ids;
  }

  setRibbonPair(ids, length, x, z, angleY, scale = 1) {
    this._writeRibbon(this._fills, ids.fill, length, x, z, angleY, scale, 0.004);
    this._writeRibbon(this._edges, ids.edge, length, x, z, angleY, scale, 0);
    if (this._shadows && ids.shadow != null) {
      const o = shadowWorldOffset();
      this._writeRibbon(
        this._shadows,
        ids.shadow,
        length,
        x + o.x,
        z + o.z,
        angleY,
        scale,
        SHADOW_Y - ROAD_Y
      );
    }
  }

  freeRibbon(ids) {
    if (!ids) return;
    this._fills.setMatrixAt(ids.fill, this._hide);
    this._edges.setMatrixAt(ids.edge, this._hide);
    this._fills.instanceMatrix.needsUpdate = true;
    this._edges.instanceMatrix.needsUpdate = true;
    if (this._shadows && ids.shadow != null) {
      this._shadows.setMatrixAt(ids.shadow, this._hide);
      this._shadows.instanceMatrix.needsUpdate = true;
    }
    this._ribbonFree.push(ids.fill);
  }

  allocJoint(x, z, scale = 1) {
    const id = this._allocJointIndex();
    this.setJoint(id, x, z, scale);
    return id;
  }

  setJoint(id, x, z, scale = 1) {
    const o = this._tmp;
    o.position.set(x, ROAD_Y - 0.002, z);
    o.rotation.set(0, 0, 0);
    o.scale.setScalar(scale);
    o.updateMatrix();
    this._joints.setMatrixAt(id, o.matrix);
    this._joints.instanceMatrix.needsUpdate = true;
  }

  freeJoint(id) {
    if (id == null || id < 0) return;
    this._joints.setMatrixAt(id, this._hide);
    this._joints.instanceMatrix.needsUpdate = true;
    this._jointFree.push(id);
  }

  _writeRibbon(mesh, id, length, x, z, angleY, scale, yOff) {
    const o = this._tmp;
    const len = Math.max(0.05, length);
    o.position.set(x, ROAD_Y + yOff, z);
    o.rotation.set(0, angleY, 0);
    o.scale.set(len * scale, scale, scale);
    o.updateMatrix();
    mesh.setMatrixAt(id, o.matrix);
    mesh.instanceMatrix.needsUpdate = true;
  }

  _allocRibbonIndex() {
    if (this._ribbonFree.length) return this._ribbonFree.pop();
    if (this._ribbonUsed >= this._ribbonCap) this._growRibbons();
    const id = this._ribbonUsed++;
    this._fills.count = Math.max(this._fills.count, this._ribbonUsed);
    this._edges.count = Math.max(this._edges.count, this._ribbonUsed);
    if (this._shadows) {
      this._shadows.count = Math.max(this._shadows.count, this._ribbonUsed);
    }
    return id;
  }

  _allocJointIndex() {
    if (this._jointFree.length) return this._jointFree.pop();
    if (this._jointUsed >= this._jointCap) this._growJoints();
    const id = this._jointUsed++;
    this._joints.count = Math.max(this._joints.count, this._jointUsed);
    return id;
  }

  _growRibbons() {
    const next = this._ribbonCap * 2;
    this._fills = replaceInstanced(
      this.parent,
      this._fills,
      this.fillGeo,
      this.fillMat,
      next,
      this._ribbonUsed
    );
    this._edges = replaceInstanced(
      this.parent,
      this._edges,
      this.edgeGeo,
      this.edgeMat,
      next,
      this._ribbonUsed
    );
    if (this._shadows) {
      this._shadows = replaceInstanced(
        this.parent,
        this._shadows,
        this.shadowGeo,
        this.shadowMat,
        next,
        this._ribbonUsed
      );
      this._shadows.renderOrder = -2;
    }
    this._ribbonCap = next;
  }

  _growJoints() {
    const next = this._jointCap * 2;
    this._joints = replaceInstanced(
      this.parent,
      this._joints,
      this.jointGeo,
      this.jointMat,
      next,
      this._jointUsed
    );
    this._jointCap = next;
  }
}

function makeInstanced(geo, mat, cap) {
  const mesh = new THREE.InstancedMesh(geo, mat, cap);
  mesh.count = 0;
  mesh.frustumCulled = false;
  const hide = new THREE.Matrix4().makeScale(0, 0, 0);
  for (let i = 0; i < cap; i++) mesh.setMatrixAt(i, hide);
  mesh.instanceMatrix.needsUpdate = true;
  return mesh;
}

function replaceInstanced(parent, old, geo, mat, cap, liveCount) {
  const next = makeInstanced(geo, mat, cap);
  const m = new THREE.Matrix4();
  for (let i = 0; i < liveCount; i++) {
    old.getMatrixAt(i, m);
    next.setMatrixAt(i, m);
  }
  next.count = liveCount;
  next.instanceMatrix.needsUpdate = true;
  parent.remove(old);
  parent.add(next);
  return next;
}
