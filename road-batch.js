import * as THREE from "three";
import { mapMat } from "./materials.js";
import { ROAD_WIDTH, tokens } from "./tokens.js";
import { orderRoad } from "./z-order.js";

const ROAD_Y = 0.03;
/** 2026-12-03 사용자: 도로 테두리 없앰 → edge 층을 도로와 같은 폭·같은 색으로 */
const EDGE_PAD = 0;
const HALF = ROAD_WIDTH / 2;

/**
 * Backlog 13: InstancedMesh batch for committed roads.
 * Capacity sized from design-tokens perf budget (many ribbons/joints).
 */
export class RoadBatch {
  constructor(parent, { ribbonCap = 256, jointCap = 320 } = {}) {
    this.parent = parent;
    this.fillMat = mapMat(tokens.road);
    this.edgeMat = mapMat(tokens.road);
    this.jointMat = mapMat(tokens.road);
    this.jointEdgeMat = mapMat(tokens.road);

    this.fillGeo = new THREE.BoxGeometry(1, 0.034, ROAD_WIDTH);
    this.edgeGeo = new THREE.BoxGeometry(1, 0.028, ROAD_WIDTH + EDGE_PAD);
    // R1: joint = fill disk (same top as ribbon fill) over an edge disk
    // (same top as ribbon edge) → round caps / L-corners keep the outer edge,
    // and every fill sits above every edge so crossings show no edge lines.
    this.jointGeo = new THREE.CylinderGeometry(HALF, HALF, 0.034, 28);
    this.jointEdgeGeo = new THREE.CylinderGeometry(
      HALF + EDGE_PAD / 2,
      HALF + EDGE_PAD / 2,
      0.028,
      28
    );

    this._ribbonCap = ribbonCap;
    this._jointCap = jointCap;
    this._fills = makeInstanced(this.fillGeo, this.fillMat, ribbonCap);
    this._edges = makeInstanced(this.edgeGeo, this.edgeMat, ribbonCap);
    this._joints = makeInstanced(this.jointGeo, this.jointMat, jointCap);
    this._jointEdges = makeInstanced(
      this.jointEdgeGeo,
      this.jointEdgeMat,
      jointCap
    );
    for (const m of [this._fills, this._edges, this._joints, this._jointEdges]) {
      m.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
      orderRoad(m);
      parent.add(m);
    }

    this._ribbonFree = [];
    this._jointFree = [];
    this._ribbonUsed = 0;
    this._jointUsed = 0;
    this._tmp = new THREE.Object3D();
    this._hide = new THREE.Matrix4().makeScale(0, 0, 0);
  }

  /** @returns {{ fill: number, edge: number }} */
  allocRibbon(length, x, z, angleY, scale = 1) {
    const fill = this._allocRibbonIndex();
    const edge = this._allocRibbonIndex();
    this.setRibbonPair({ fill, edge }, length, x, z, angleY, scale);
    return { fill, edge };
  }

  setRibbonPair(ids, length, x, z, angleY, scale = 1) {
    this._writeRibbon(this._fills, ids.fill, length, x, z, angleY, scale, 0.004);
    this._writeRibbon(this._edges, ids.edge, length, x, z, angleY, scale, 0);
  }

  freeRibbon(ids) {
    if (!ids) return;
    this._fills.setMatrixAt(ids.fill, this._hide);
    this._edges.setMatrixAt(ids.edge, this._hide);
    this._fills.instanceMatrix.needsUpdate = true;
    this._edges.instanceMatrix.needsUpdate = true;
    this._ribbonFree.push(ids.fill, ids.edge);
  }

  allocJoint(x, z, scale = 1) {
    const id = this._allocJointIndex();
    this.setJoint(id, x, z, scale);
    return id;
  }

  setJoint(id, x, z, scale = 1) {
    const o = this._tmp;
    o.rotation.set(0, 0, 0);
    o.scale.setScalar(scale);
    o.position.set(x, ROAD_Y + 0.004, z);
    o.updateMatrix();
    this._joints.setMatrixAt(id, o.matrix);
    o.position.set(x, ROAD_Y, z);
    o.updateMatrix();
    this._jointEdges.setMatrixAt(id, o.matrix);
    this._joints.instanceMatrix.needsUpdate = true;
    this._jointEdges.instanceMatrix.needsUpdate = true;
  }

  freeJoint(id) {
    if (id == null || id < 0) return;
    this._joints.setMatrixAt(id, this._hide);
    this._jointEdges.setMatrixAt(id, this._hide);
    this._joints.instanceMatrix.needsUpdate = true;
    this._jointEdges.instanceMatrix.needsUpdate = true;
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
    return id;
  }

  _allocJointIndex() {
    if (this._jointFree.length) return this._jointFree.pop();
    if (this._jointUsed >= this._jointCap) this._growJoints();
    const id = this._jointUsed++;
    this._joints.count = Math.max(this._joints.count, this._jointUsed);
    this._jointEdges.count = this._joints.count;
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
    this._jointEdges = replaceInstanced(
      this.parent,
      this._jointEdges,
      this.jointEdgeGeo,
      this.jointEdgeMat,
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
  orderRoad(next);
  next.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
  parent.remove(old);
  parent.add(next);
  return next;
}
