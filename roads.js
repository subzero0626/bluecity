import * as THREE from "three";
import { mapMat } from "./materials.js";
import { damp, dampAngle, motionMs, prefersReducedMotion } from "./motion.js";
import { RoadBatch } from "./road-batch.js";
import { midpoint, segmentCrossings } from "./snap.js";
import * as T from "./tokens.js";
import { orderPreview, orderRoad } from "./z-order.js";

const { budget, motion, ROAD_WIDTH, tokens } = T;
const ROAD_Y = 0.03;
const EDGE_PAD = 0.1;
const HALF = ROAD_WIDTH / 2;
const EDGE_HALF = HALF + EDGE_PAD / 2;
/** Preview floats above settled roads so it never z-fights them. */
const PREVIEW_Y = ROAD_Y + 0.05;
const MARK_Y = ROAD_Y + 0.09;
const ACCENT = tokens.accent;
const DENY = tokens.deny ?? 0xe5484d;
/** 도로 미리보기 진하기 (2026-12-03 사용자: 너무 진함 → 연하게. 이전 0.9 / 0.5) */
const PV_EDGE_OP = 0.42;
const PV_FILL_OP = 0.22;
const SNAP_DOT = tokens.snapDot ?? ACCENT;
const TICK_R = T.roadDraw?.tickRadius ?? T.CELL_L * 0.06;
const OVER_FLASH_MS = T.roadDraw?.overFlashMs ?? 600;

/**
 * Rect segments + ref-counted round joints (ends · links · crossings).
 * Settled ribbons live in InstancedMesh batches (backlog 13).
 * Preview stays separate; undo demotes a ribbon back to a fadeable mesh.
 */
export class RoadNetwork {
  constructor(scene) {
    this.scene = scene;
    this.segments = [];
    this.group = new THREE.Group();
    scene.add(this.group);

    // Preview: persistent unit meshes, recolored / rescaled per frame.
    this.preview = new THREE.Group();
    this.preview.visible = false;
    this.group.add(this.preview);
    this._pvEdgeMat = previewMat(ACCENT, PV_EDGE_OP, 1);
    this._pvFillMat = previewMat(ACCENT, PV_FILL_OP, 2);
    this._pvEndEdgeMat = previewMat(ACCENT, PV_EDGE_OP, 1);
    this._pvEndFillMat = previewMat(ACCENT, PV_FILL_OP, 2);
    this._previewRibbon = new THREE.Group();
    const unitEdge = new THREE.Mesh(
      new THREE.BoxGeometry(1, 0.01, ROAD_WIDTH + EDGE_PAD * 2),
      this._pvEdgeMat
    );
    const unitFill = new THREE.Mesh(
      new THREE.BoxGeometry(1, 0.01, ROAD_WIDTH - EDGE_PAD),
      this._pvFillMat
    );
    unitFill.position.y = 0.006;
    this._previewRibbon.add(unitEdge, unitFill);
    this.preview.add(this._previewRibbon);
    this._previewJointA = makePreviewDisk(this._pvEdgeMat, this._pvFillMat);
    this._previewJointB = makePreviewDisk(this._pvEndEdgeMat, this._pvEndFillMat);
    this.preview.add(this._previewJointA, this._previewJointB);
    orderPreview(this.preview);

    // Attach highlight (start / end / hover) — small accent ring + dot.
    this._markers = [makeMarker(), makeMarker()];
    for (const m of this._markers) this.group.add(m);
    // Cell dots (hover start points / ruler ticks) — pooled.
    this._dots = [];
    this._dotGeo = new THREE.CircleGeometry(TICK_R, 14);
    this._dotMat = mapMat(SNAP_DOT, { transparent: true, opacity: 0.9, depthTest: false, depthWrite: false });
    this._dotDenyMat = mapMat(DENY, { transparent: true, opacity: 0.95, depthTest: false, depthWrite: false });
    // Red ring that lingers where an over-limit stroke was cut.
    this._flash = makeMarker(DENY);
    this._flash.children[1].visible = false;
    this.group.add(this._flash);
    this._flashT = -1;

    this._jointByKey = new Map();

    // Soft caps from design-tokens perf budget (grow on demand).
    this.batch = new RoadBatch(this.group, {
      ribbonCap: Math.max(64, Math.ceil(budget.houseSoft * 0.5)),
      jointCap: Math.max(80, Math.ceil(budget.houseSoft * 0.6)),
    });

    this._pops = [];
    this._jointPops = [];
    this._previewTarget = null;
    this._previewState = { x: 0, z: 0, length: 1, angle: 0, ax: 0, az: 0, bx: 0, bz: 0 };
    this._previewStatus = "ok";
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

  /**
   * @param {{x,z}} start
   * @param {object} snapped snapStroke() result (status drives color)
   */
  setPreview(start, snapped) {
    if (!snapped || snapped.length < 0.05) {
      this._previewTarget = null;
      this.preview.visible = false;
      return;
    }
    const wasVisible = this.preview.visible && this._previewTarget;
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
    // R3: 처음 나타날 때만 즉시, 이후엔 끝점이 다음 칸으로 부드럽게 미끄러진다 (update()).
    if (!wasVisible) Object.assign(this._previewState, this._previewTarget);
    this.preview.visible = true;
    const status = snapped.status || "ok";
    const overLimit = status === "overLimit";
    if (
      (overLimit && !this._overLimit) ||
      ((status === "overlap" || status === "offGrid") && this._previewStatus !== status)
    ) {
      this.triggerSnapDeny();
    }
    this._overLimit = overLimit;
    this._previewStatus = status;
    this._applyPreviewState();
  }

  /**
   * R4: 꺾거나 되돌아갈 때 미리보기 끝점을 지정한 곳(꺾인 지점)에서 다시 출발시킨다.
   * 이후 update() 의 damp 로 새 끝점까지 부드럽게 늘어나거나 줄어든다.
   */
  restartPreviewFrom(a, b) {
    const s = this._previewState;
    s.ax = a.x;
    s.az = a.z;
    s.bx = b.x;
    s.bz = b.z;
  }

  /**
   * R4: 꺾인 획에서 이미 정해진 앞 조각들 미리보기 (손을 떼면 한꺼번에 지어짐).
   * pieces: [{ start:{x,z}, end:{x,z} }]
   */
  setLockedPreview(pieces = []) {
    if (!this._locked) {
      this._locked = [];
      this._lockedGroup = new THREE.Group();
      this.group.add(this._lockedGroup);
    }
    while (this._locked.length < pieces.length) {
      const g = new THREE.Group();
      const ribbon = new THREE.Group();
      const e = new THREE.Mesh(new THREE.BoxGeometry(1, 0.01, ROAD_WIDTH + EDGE_PAD * 2), this._pvEdgeMat);
      const f = new THREE.Mesh(new THREE.BoxGeometry(1, 0.01, ROAD_WIDTH - EDGE_PAD), this._pvFillMat);
      f.position.y = 0.006;
      ribbon.add(e, f);
      const jA = makePreviewDisk(this._pvEdgeMat, this._pvFillMat);
      const jB = makePreviewDisk(this._pvEdgeMat, this._pvFillMat);
      g.add(ribbon, jA, jB);
      g.userData = { ribbon, jA, jB };
      orderPreview(g);
      this._lockedGroup.add(g);
      this._locked.push(g);
    }
    this._locked.forEach((g, i) => {
      const p = pieces[i];
      g.visible = !!p;
      if (!p) return;
      const { ribbon, jA, jB } = g.userData;
      const dx = p.end.x - p.start.x;
      const dz = p.end.z - p.start.z;
      ribbon.position.set((p.start.x + p.end.x) / 2, PREVIEW_Y, (p.start.z + p.end.z) / 2);
      ribbon.rotation.y = -Math.atan2(dz, dx);
      ribbon.scale.set(Math.max(0.05, Math.hypot(dx, dz)), 1, 1);
      jA.position.set(p.start.x, PREVIEW_Y - 0.001, p.start.z);
      jB.position.set(p.end.x, PREVIEW_Y + 0.001, p.end.z);
    });
  }

  clearPreview() {
    this._previewTarget = null;
    this.preview.visible = false;
    this._overLimit = false;
    this._previewStatus = "ok";
    this._denyMul = 1;
    this._denyNudge = 0;
    this._snapDenyT = -1;
  }

  /**
   * Attach highlight. points: up to 2 {x,z} (null hides).
   * Used for hover (not drawing) and for attached start / end while drawing.
   */
  setAttachMarkers(points = [], { denyEnd = false } = {}) {
    for (let i = 0; i < this._markers.length; i++) {
      const m = this._markers[i];
      const u = m.userData;
      const p = points[i];
      if (p) {
        // 막 나타나는 중이면 그 자리에서 피어나고, 이미 떠 있으면 새 칸으로 미끄러진다 (update()).
        if (!m.visible || (u.k ?? 0) < 0.05) m.position.set(p.x, MARK_Y, p.z);
        u.tx = p.x;
        u.tz = p.z;
        u.want = true;
        m.visible = true;
        u.mat.color.setHex(i === 1 && denyEnd ? DENY : ACCENT);
      } else {
        u.want = false;
      }
    }
  }

  /** R3: 연결 원 등장(스케일·투명도)과 이동을 부드럽게. */
  _updateMarkers(dt) {
    const reduced = prefersReducedMotion();
    for (const m of this._markers) {
      if (!m.visible) continue;
      const u = m.userData;
      u.k = u.k ?? 0;
      u.k = reduced ? (u.want ? 1 : 0) : damp(u.k, u.want ? 1 : 0, u.want ? 55 : 40, dt);
      if (u.tx != null) {
        m.position.x = reduced ? u.tx : damp(m.position.x, u.tx, 40, dt);
        m.position.z = reduced ? u.tz : damp(m.position.z, u.tz, 40, dt);
      }
      const e = 1 - Math.pow(1 - Math.min(1, u.k), 2.7);
      const sc = 0.55 + 0.45 * e;
      m.scale.set(sc, 1, sc);
      u.mat.opacity = 0.95 * Math.min(1, u.k * 1.15);
      if (!u.want && u.k < 0.02) {
        m.visible = false;
        u.k = 0;
      }
    }
  }

  /** Small dots on cell points. deny=true colors them with tokens.deny. */
  setDots(points = [], deny = false) {
    while (this._dots.length < points.length) {
      const d = new THREE.Mesh(this._dotGeo, this._dotMat);
      d.rotation.x = -Math.PI / 2;
      d.renderOrder = T.zWorld?.overlay ?? 7;
      this.group.add(d);
      this._dots.push(d);
    }
    for (let i = 0; i < this._dots.length; i++) {
      const d = this._dots[i];
      const p = points[i];
      if (p) {
        d.position.set(p.x, MARK_Y - 0.01, p.z);
        d.material = deny ? this._dotDenyMat : this._dotMat;
        d.visible = true;
      } else {
        d.visible = false;
      }
    }
  }

  /** Red ring at a cut end for overFlashMs. */
  flashOver(p) {
    this._flash.position.set(p.x, MARK_Y + 0.01, p.z);
    this._flash.visible = true;
    this._flashT = 0;
  }

  commit(start, snapped) {
    if (!snapped || snapped.length < 1e-3) return null;
    const end = { ...snapped.end };
    const length = Math.hypot(end.x - start.x, end.z - start.z);
    const angle = Math.atan2(end.z - start.z, end.x - start.x);
    const diagonal = !!snapped.diagonal;
    const mid = midpoint(start, end);
    const angleY = -angle;
    const crossings = segmentCrossings(start, end, this.segments);
    const ids = this.batch.allocRibbon(length, mid.x, mid.z, angleY, 0.92);

    // Proxy mesh for pop scale + undo fade demotion target.
    const mesh = new THREE.Group();
    mesh.position.set(mid.x, ROAD_Y, mid.z);
    mesh.rotation.y = angleY;
    mesh.userData.batched = true;
    orderRoad(mesh);
    this.group.add(mesh);

    const seg = {
      start: { ...start },
      end,
      angle,
      length,
      cells: snapped.cells || Math.max(1, Math.round(length / (diagonal ? T.CELL_L * Math.SQRT2 : T.CELL_L))),
      diagonal,
      crossings,
      mesh,
      batchIds: ids,
      mid,
      angleY,
      _jointKeys: [],
    };
    this.segments.push(seg);
    this._retainJoints(seg, true);
    this._pops.push({ seg, t: 0 });
    this.clearPreview();
    return seg;
  }

  update(dt) {
    this._updateMarkers(dt);
    if (this._flashT >= 0) {
      this._flashT += dt;
      const u = this._flashT / (OVER_FLASH_MS / 1000);
      if (u >= 1) {
        this._flashT = -1;
        this._flash.visible = false;
      } else {
        this._flash.userData.mat.opacity = 0.95 * (1 - u * u);
      }
    }
    if (this._snapDenyT >= 0) {
      const dur = motionMs(motion.snapDenyMs, { off: true }) / 1000;
      if (dur <= 0) {
        this._denyMul = 1;
        this._denyNudge = 0;
        this._snapDenyT = -1;
      } else {
        this._snapDenyT += dt;
        const u = Math.min(1, this._snapDenyT / dur);
        this._denyMul =
          u < 0.5 ? 1 - 0.65 * (u * 2) : 0.35 + 0.65 * ((u - 0.5) * 2);
        const nudgePx = motion.snapDenyNudgePx * this._pxToWorld;
        this._denyNudge =
          Math.sin(u * Math.PI) * nudgePx * this._denyNudgeDir;
        if (u >= 1) {
          this._snapDenyT = -1;
          this._denyNudge = 0;
          this._denyMul = 1;
        }
      }
    }

    if (this._previewTarget && this.preview.visible) {
      const t = this._previewTarget;
      const s = this._previewState;
      const hl = prefersReducedMotion() ? 1 : motion.previewHalfLifeMs > 0 ? motion.previewHalfLifeMs : 1;
      // 시작점 고정, 끝점만 damp → 리본 중심·길이·각도는 끝점에서 유도 (리본과 끝 원이 항상 일치)
      s.ax = t.ax;
      s.az = t.az;
      s.bx = damp(s.bx, t.bx, hl, dt);
      s.bz = damp(s.bz, t.bz, hl, dt);
      const dx = s.bx - s.ax;
      const dz = s.bz - s.az;
      s.x = (s.ax + s.bx) / 2;
      s.z = (s.az + s.bz) / 2;
      s.length = Math.hypot(dx, dz);
      if (s.length > 1e-4) s.angle = -Math.atan2(dz, dx);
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
      this.batch.setJoint(pop.batchId, pop.x, pop.z, scale);
      if (u >= 1) this._jointPops.splice(i, 1);
    }
  }

  _applyPreviewState() {
    const s = this._previewState;
    const status = this._previewStatus;
    const mul = this._denyMul;
    const bodyColor = status === "overlap" || status === "offGrid" ? DENY : ACCENT;
    // 3칸 한도에 닿아도 끝은 회색으로 바꾸지 않는다 (2026-12-03 사용자)
    const endColor = status === "overlap" || status === "offGrid" ? DENY : ACCENT;
    this._pvEdgeMat.color.setHex(bodyColor);
    this._pvFillMat.color.setHex(bodyColor);
    this._pvEndEdgeMat.color.setHex(endColor);
    this._pvEndFillMat.color.setHex(endColor);
    this._pvEdgeMat.opacity = PV_EDGE_OP * mul;
    this._pvFillMat.opacity = PV_FILL_OP * mul;
    this._pvEndEdgeMat.opacity = PV_EDGE_OP * mul;
    this._pvEndFillMat.opacity = PV_FILL_OP * mul;

    const nx = -Math.sin(-s.angle) * this._denyNudge;
    const nz = Math.cos(-s.angle) * this._denyNudge;
    this._previewRibbon.position.set(s.x + nx, PREVIEW_Y, s.z + nz);
    this._previewRibbon.rotation.y = s.angle;
    this._previewRibbon.scale.set(Math.max(0.05, s.length), 1, 1);
    this._previewJointA.position.set(s.ax + nx, PREVIEW_Y - 0.001, s.az + nz);
    this._previewJointB.position.set(s.bx + nx, PREVIEW_Y + 0.001, s.bz + nz);
  }

  triggerSnapDeny() {
    // 2026-12-03 사용자: 흔들림·깜빡임 없앰 — 불가는 색(흐린 회청)으로만 보여 준다.
    return;
    // eslint-disable-next-line no-unreachable
    const now = performance.now();
    if (now - this._lastSnapDenyAt < motion.snapDenyMs) return;
    this._lastSnapDenyAt = now;
    if (prefersReducedMotion()) {
      this._denyMul = 1;
      this._denyNudge = 0;
      this._snapDenyT = -1;
      return;
    }
    this._snapDenyT = 0;
    this._denyNudgeDir = Math.random() < 0.5 ? 1 : -1;
  }

  // ── Joints: ref-counted by key (segments sharing an end / link / crossing).

  _jointPointsFor(seg) {
    const pts = [seg.start, seg.end];
    for (const c of seg.crossings || []) pts.push(c);
    return pts;
  }

  _retainJoints(seg, pop) {
    const keys = [];
    for (const p of this._jointPointsFor(seg)) {
      const key = jointKey(p);
      if (keys.includes(key)) continue;
      keys.push(key);
      let rec = this._jointByKey.get(key);
      if (!rec) {
        const id = this.batch.allocJoint(p.x, p.z, pop ? 0.92 : 1);
        rec = { batchId: id, x: p.x, z: p.z, refs: 0 };
        this._jointByKey.set(key, rec);
        if (pop) this._jointPops.push({ batchId: id, x: p.x, z: p.z, t: 0 });
      }
      rec.refs++;
    }
    seg._jointKeys = keys;
  }

  _releaseJoints(seg) {
    for (const key of seg._jointKeys || []) {
      const rec = this._jointByKey.get(key);
      if (!rec) continue;
      rec.refs--;
      if (rec.refs <= 0) {
        this._jointByKey.delete(key);
        for (let i = this._jointPops.length - 1; i >= 0; i--) {
          if (this._jointPops[i].batchId === rec.batchId) {
            this._jointPops.splice(i, 1);
          }
        }
        this.batch.freeJoint(rec.batchId);
      }
    }
    seg._jointKeys = [];
  }

  /**
   * Before opacity fade: pull ribbon out of the instance batch into a real mesh.
   */
  ensureFadeMesh(seg) {
    if (!seg?.batchIds) return seg?.mesh;
    this.batch.freeRibbon(seg.batchIds);
    seg.batchIds = null;
    clearGroup(seg.mesh);
    rebuildRectRibbon(seg.mesh, seg.length, false, 1);
    seg.mesh.position.set(seg.mid.x, ROAD_Y, seg.mid.z);
    seg.mesh.rotation.y = seg.angleY;
    seg.mesh.scale.setScalar(1);
    seg.mesh.userData.batched = false;
    return seg.mesh;
  }

  /** After redo fade-in: put ribbon back into the instance batch. */
  promoteToBatch(seg) {
    if (!seg || seg.batchIds) return;
    if (!this.segments.includes(seg)) return;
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

  /** Full removal: list entry, ribbon, joints it holds (ref-count), proxy mesh. */
  detachSegment(seg) {
    const i = this.segments.indexOf(seg);
    if (i < 0) return;
    this.segments.splice(i, 1);
    for (let k = this._pops.length - 1; k >= 0; k--) {
      if (this._pops[k].seg === seg) this._pops.splice(k, 1);
    }
    if (seg.batchIds) {
      this.batch.freeRibbon(seg.batchIds);
      seg.batchIds = null;
    }
    this._releaseJoints(seg);
    clearGroup(seg.mesh);
    seg.mesh.userData.batched = false;
    this.group.remove(seg.mesh);
  }

  /** Exact inverse of detachSegment (ribbon goes back into the batch). */
  attachSegment(seg) {
    if (this.segments.includes(seg)) return;
    this.group.add(seg.mesh);
    this.segments.push(seg);
    if (!seg.batchIds) {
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
    this._retainJoints(seg, false);
  }

  pulseDenyPreview() {
    this.triggerSnapDeny();
  }
}

function jointKey(p) {
  return `${p.x.toFixed(3)},${p.z.toFixed(3)}`;
}

/**
 * 미리보기 재질. 반투명 조각(직선·꺾임 원·앞 조각)이 겹쳐도 진해지지 않도록 스텐실로
 * 픽셀마다 '층'당 한 번만 칠한다: 테두리층(1) → 채움층(2). 채움은 테두리 위에 덮이고,
 * 같은 층끼리는 두 번 칠해지지 않는다. (renderer 에 stencil: true 필요)
 */
function previewMat(color, opacity, layer = 1) {
  const m = mapMat(color, { transparent: true, opacity, depthWrite: false });
  m.stencilWrite = true;
  m.stencilRef = layer;
  m.stencilFunc = THREE.GreaterStencilFunc; // ref > 지금 값일 때만 칠함
  m.stencilZPass = THREE.ReplaceStencilOp;
  m.stencilFail = THREE.KeepStencilOp;
  m.stencilZFail = THREE.KeepStencilOp;
  return m;
}

function makePreviewDisk(edgeMat, fillMat) {
  const g = new THREE.Group();
  const er = EDGE_HALF + EDGE_PAD / 2;
  const fr = HALF - EDGE_PAD / 2;
  const edge = new THREE.Mesh(new THREE.CylinderGeometry(er, er, 0.01, 28), edgeMat);
  const fill = new THREE.Mesh(new THREE.CylinderGeometry(fr, fr, 0.01, 28), fillMat);
  fill.position.y = 0.006;
  g.add(edge, fill);
  return g;
}

function makeMarker(color = ACCENT) {
  const g = new THREE.Group();
  const mat = mapMat(color, {
    transparent: true,
    opacity: 0.95,
    depthTest: false,
    depthWrite: false,
  });
  const ring = new THREE.Mesh(new THREE.RingGeometry(HALF * 0.42, HALF * 0.58, 28), mat);
  ring.rotation.x = -Math.PI / 2;
  const dot = new THREE.Mesh(new THREE.CircleGeometry(HALF * 0.2, 20), mat);
  dot.rotation.x = -Math.PI / 2;
  g.add(ring, dot);
  g.visible = false;
  g.userData.mat = mat;
  const order = T.zWorld?.overlay ?? 7;
  g.traverse((o) => {
    o.renderOrder = order;
  });
  return g;
}

function rebuildRectRibbon(group, length, preview, opacityMul = 1) {
  clearGroup(group);
  const len = Math.max(0.05, length);
  const edgeOp = preview ? 0.45 * opacityMul : 1;
  const fillOp = preview ? 0.32 * opacityMul : 1;
  const edge = new THREE.Mesh(
    new THREE.BoxGeometry(len, 0.028, ROAD_WIDTH + (preview ? EDGE_PAD : 0)),
    mapMat(preview ? tokens.accent : tokens.road, {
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
  if (preview) orderPreview(group);
  else orderRoad(group);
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
