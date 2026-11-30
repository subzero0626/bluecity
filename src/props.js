import {
  makeHouse,
  makePark,
  makeTree,
  makeWater,
  houseClearRadius,
} from "./shapes.js";
import { motionMs, placeScale } from "./motion.js";
import { alignGroupShadow } from "./shadow.js";
import {
  CELL_L,
  HOUSE_FOOTPRINT,
  ROAD_WIDTH,
  budget,
  density,
  motion,
} from "./tokens.js";

/**
 * Density from design-tokens.md:
 * house-gap 0.75L · tree-gap 0.5L · per-empty rates · park/water patches.
 * Surfaces: auto only in wide lots (backlog 10 tune). No picker.
 * Returns Object3D[] for stroke undo history.
 */
export class PropPlacer {
  constructor(group, getSegments) {
    this.group = group;
    this.getSegments = getSegments;
    /** @type {{ x: number, z: number, r: number, kind: string }[]} */
    this.occupied = [];
  }

  /** After a stroke: densify that segment, then fill gaps + soft surfaces. */
  fillBesideSegment(seg) {
    const cells = Math.max(1, seg.cells || 1);
    const houseLeft = Math.max(0, budget.houseSoft - this._countOccupied("house"));
    const treeLeft = Math.max(0, budget.treeSoft - this._countOccupied("tree"));
    const houseTarget = Math.min(
      houseLeft,
      Math.max(houseLeft ? 1 : 0, Math.round(cells * density.housePerEmpty * 3))
    );
    const treeTarget = Math.min(
      treeLeft,
      Math.max(treeLeft ? 1 : 0, Math.round(cells * density.treePerEmpty * 3))
    );
    const placed = [];
    const rNeed = houseClearRadius();

    for (let i = 0; i < houseTarget * 5 && countKind(placed, "house") < houseTarget; i++) {
      const spot = this._sampleBeside(seg, "house");
      const obj = this._tryPlace(spot.x, spot.z, yawFor(seg, spot.side), "house", rNeed);
      if (obj) placed.push(obj);
    }
    for (let i = 0; i < treeTarget * 5 && countKind(placed, "tree") < treeTarget; i++) {
      const spot = this._sampleBeside(seg, "tree");
      const obj = this._tryPlace(spot.x, spot.z, yawFor(seg, spot.side), "tree", rNeed);
      if (obj) placed.push(obj);
    }

    placed.push(...this._fillGapsNear(seg, Math.max(2, houseTarget)));
    placed.push(...this._fillSurfacesNear(seg, density.surfacePerStrokeMax));
    return placed;
  }

  densifyNetwork(budget = 10) {
    const placed = [];
    const segs = this.getSegments() || [];
    for (const seg of segs) {
      if (placed.length >= budget) break;
      const batch = this.fillBesideSegment(seg);
      for (const o of batch) {
        placed.push(o);
        if (placed.length >= budget) break;
      }
    }
    return placed;
  }

  _countOccupied(kind) {
    let n = 0;
    for (const o of this.occupied) if (o.kind === kind) n++;
    return n;
  }

  release(obj) {
    const i = this.occupied.findIndex(
      (o) => Math.hypot(o.x - obj.position.x, o.z - obj.position.z) < 0.05
    );
    if (i >= 0) this.occupied.splice(i, 1);
  }

  reoccupy(obj) {
    const r = obj.userData.radius || houseClearRadius();
    this.occupied.push({
      x: obj.position.x,
      z: obj.position.z,
      r,
      kind: obj.userData.kind || "house",
    });
  }

  _fillGapsNear(seg, budget) {
    const placed = [];
    const segs = this.getSegments() || [];
    const rNeed = houseClearRadius();
    for (let i = 0; i < budget * 6 && placed.length < budget; i++) {
      const other = segs[(Math.random() * segs.length) | 0];
      if (!other || other === seg) continue;
      const lot = this._sampleLotBetween(seg, other, "building");
      if (!lot) continue;
      const kind = this._pickBuildingLotKind();
      const obj = this._tryPlace(lot.x, lot.z, lot.yaw, kind, rNeed);
      if (obj) placed.push(obj);
    }
    return placed;
  }

  /**
   * Soft park/water only in wide inter-road lots (1종 each, auto).
   * Separate from house fill so surfaces are not starved by building rolls.
   */
  _fillSurfacesNear(seg, maxN) {
    const placed = [];
    const segs = this.getSegments() || [];
    if (segs.length < 2) return placed;
    const rNeed = houseClearRadius();
    for (let i = 0; i < maxN * 10 && placed.length < maxN; i++) {
      if (Math.random() > density.surfaceChance) continue;
      const other = segs[(Math.random() * segs.length) | 0];
      if (!other || other === seg) continue;
      const lot = this._sampleLotBetween(seg, other, "surface");
      if (!lot) continue;
      const kind = Math.random() < density.surfaceParkShare ? "park" : "water";
      const size = surfaceSizeForClear(lot.clear, kind);
      const obj = this._tryPlace(lot.x, lot.z, lot.yaw, kind, rNeed, { size });
      if (!obj) continue;
      placed.push(obj);
      if (kind === "park" && Math.random() < density.treeNearPark) {
        const edge = HOUSE_FOOTPRINT * (0.55 + Math.random() * 0.35);
        const ang = Math.random() * Math.PI * 2;
        const ox = lot.x + Math.cos(ang) * edge;
        const oz = lot.z + Math.sin(ang) * edge;
        const tree = this._tryPlace(ox, oz, lot.yaw, "tree", rNeed);
        if (tree) placed.push(tree);
      }
    }
    return placed;
  }

  _pickBuildingLotKind() {
    const h = density.housePerEmpty;
    const t = density.treePerEmpty;
    const r = Math.random() * (h + t);
    return r < h ? "house" : "tree";
  }

  _sampleBeside(seg, kind) {
    const side = Math.random() < 0.5 ? 1 : -1;
    const cells = Math.max(1, seg.cells || 1);
    const cellIndex = (Math.random() * cells) | 0;
    const along = (cellIndex + 0.22 + Math.random() * 0.56) / cells;
    const nx = -Math.sin(seg.angle);
    const nz = Math.cos(seg.angle);
    const deep = kind === "tree" ? Math.random() < 0.55 : Math.random() < 0.3;
    const offset =
      ROAD_WIDTH * 0.5 +
      density.houseRoadClear +
      HOUSE_FOOTPRINT * (deep ? 0.55 + Math.random() * 0.7 : 0.15 + Math.random() * 0.35);
    return {
      x: seg.start.x + (seg.end.x - seg.start.x) * along + nx * side * offset,
      z: seg.start.z + (seg.end.z - seg.start.z) * along + nz * side * offset,
      side,
    };
  }

  /**
   * @param {"building" | "surface"} mode
   */
  _sampleLotBetween(a, b, mode = "building") {
    const along = 0.18 + Math.random() * 0.64;
    const ax = a.start.x + (a.end.x - a.start.x) * along;
    const az = a.start.z + (a.end.z - a.start.z) * along;
    const t = closestT(ax, az, b);
    const bx = b.start.x + (b.end.x - b.start.x) * t;
    const bz = b.start.z + (b.end.z - b.start.z) * t;
    const gap = Math.hypot(bx - ax, bz - az);
    const clear = gap - ROAD_WIDTH;
    const lotMin =
      mode === "surface" ? density.surfaceClearMin : HOUSE_FOOTPRINT * 1.2;
    const lotMax =
      mode === "surface" ? density.surfaceClearMax : CELL_L * 1.45;
    if (clear < lotMin || clear > lotMax) return null;
    const mx = (ax + bx) * 0.5;
    const mz = (az + bz) * 0.5;
    const jitter =
      mode === "surface" ? HOUSE_FOOTPRINT * 0.18 : HOUSE_FOOTPRINT * 0.3;
    const jx = (Math.random() - 0.5) * jitter;
    const jz = (Math.random() - 0.5) * jitter;
    return { x: mx + jx, z: mz + jz, yaw: -a.angle, clear };
  }

  _tryPlace(x, z, yaw, kind, rNeed, opts = {}) {
    if (kind === "house" && this._countOccupied("house") >= budget.houseSoft)
      return null;
    if (kind === "tree" && this._countOccupied("tree") >= budget.treeSoft)
      return null;
    const factory =
      kind === "tree"
        ? makeTree
        : kind === "park"
          ? () => makePark(opts.size)
          : kind === "water"
            ? () => makeWater(opts.size)
            : makeHouse;
    const probeR =
      kind === "tree"
        ? rNeed * 0.65
        : kind === "park" || kind === "water"
          ? (opts.size || HOUSE_FOOTPRINT * 1.4) * 0.55
          : rNeed;
    if (!this._isClear(x, z, probeR, kind)) return null;
    const obj = factory();
    const r = obj.userData.radius || probeR;
    if (!this._isClear(x, z, r, kind)) return null;
    obj.position.set(x, obj.position.y || 0, z);
    if (kind === "house" || kind === "tree") obj.rotation.y = yaw;
    else obj.rotation.y = yaw + (Math.random() - 0.5) * 0.35;
    if (kind === "house" || kind === "tree") alignGroupShadow(obj, obj.rotation.y);
    this.group.add(obj);
    this.occupied.push({ x, z, r, kind });
    this._placeIn(obj, kind);
    return obj;
  }

  _isClear(x, z, radius, kind = "house") {
    const gapMin =
      kind === "tree"
        ? density.treeGapMin
        : isSurface(kind)
          ? density.surfaceGapMin
          : density.houseGapMin;
    for (const o of this.occupied) {
      const dist = Math.hypot(o.x - x, o.z - z);
      if (kind === "house" && isSurface(o.kind) && dist < o.r + radius + 0.15)
        return false;
      if (kind === "tree" && o.kind === "water" && dist < o.r + radius)
        return false;
      if (kind === "tree" && o.kind === "park" && dist < o.r * 0.45) return false;
      if (isSurface(kind) && o.kind === "house" && dist < o.r + radius + 0.15)
        return false;
      if (isSurface(kind) && o.kind === "water" && kind === "park" && dist < gapMin)
        return false;
      if (isSurface(kind) && o.kind === "park" && kind === "water" && dist < gapMin)
        return false;
      if (isSurface(kind) && o.kind === kind && dist < gapMin) return false;

      if (isSurface(kind) || isSurface(o.kind)) continue;

      const minDist = Math.max(o.r + radius + 0.12, gapMin * 0.55);
      const need =
        o.kind === kind || (isBuilding(o.kind) && isBuilding(kind))
          ? Math.max(minDist, gapMin * 0.65)
          : minDist;
      if (dist < need) return false;
    }
    const segs = this.getSegments() || [];
    const minRoad =
      ROAD_WIDTH * 0.5 +
      (isSurface(kind) ? density.houseRoadClear : density.houseRoadClear * 0.85);
    for (const seg of segs) {
      if (distToSegment(x, z, seg) < minRoad + radius * 0.4) return false;
    }
    return true;
  }

  /**
   * --motion-place-*: house/tree scale chewy; surface opacity only.
   * Respects prefers-reduced-motion via motionMs.
   */
  _placeIn(obj, kind) {
    if (isSurface(kind)) {
      const dur = motionMs(motion.placeSurfaceMs);
      setOpacity(obj, 0, true);
      if (dur <= 0) {
        setOpacity(obj, 1, false);
        return;
      }
      const t0 = performance.now();
      const animate = (now) => {
        const u = Math.min(1, (now - t0) / dur);
        setOpacity(obj, motion.easeOut(u), u < 1);
        if (u < 1) requestAnimationFrame(animate);
        else setOpacity(obj, 1, false);
      };
      requestAnimationFrame(animate);
      return;
    }

    const from = kind === "tree" ? motion.placeTreeFrom : motion.placeHouseFrom;
    const peak = kind === "tree" ? motion.placeTreePeak : motion.placeHousePeak;
    const dur = motionMs(
      kind === "tree" ? motion.placeTreeMs : motion.placeHouseMs
    );
    if (dur <= 0) {
      obj.scale.setScalar(1);
      return;
    }
    obj.scale.setScalar(from);
    const t0 = performance.now();
    const animate = (now) => {
      const u = Math.min(1, (now - t0) / dur);
      obj.scale.setScalar(placeScale(u, from, peak, 1));
      if (u < 1) requestAnimationFrame(animate);
      else obj.scale.setScalar(1);
    };
    requestAnimationFrame(animate);
  }
}

function setOpacity(root, opacity, transparent) {
  root.traverse((o) => {
    if (!o.material) return;
    const mats = Array.isArray(o.material) ? o.material : [o.material];
    for (const m of mats) {
      m.transparent = transparent || opacity < 1;
      m.opacity = opacity;
      m.depthWrite = opacity >= 1;
      m.needsUpdate = true;
    }
  });
}

function isBuilding(kind) {
  return kind === "house" || kind === "tree";
}

function isSurface(kind) {
  return kind === "park" || kind === "water";
}

function surfaceSizeForClear(clear, kind) {
  const base = HOUSE_FOOTPRINT * (kind === "water" ? 1.55 : 1.35);
  const grow = Math.min(clear * 0.55, CELL_L * 1.15);
  return Math.max(base, grow * (0.85 + Math.random() * 0.2));
}

function countKind(list, kind) {
  let n = 0;
  for (const o of list) if (o.userData?.kind === kind) n++;
  return n;
}

function yawFor(seg, side) {
  return -seg.angle + (side < 0 ? Math.PI : 0);
}

function closestT(x, z, seg) {
  const ax = seg.start.x;
  const az = seg.start.z;
  const bx = seg.end.x;
  const bz = seg.end.z;
  const abx = bx - ax;
  const abz = bz - az;
  const len2 = abx * abx + abz * abz || 1e-8;
  let t = ((x - ax) * abx + (z - az) * abz) / len2;
  return Math.max(0, Math.min(1, t));
}

function distToSegment(x, z, seg) {
  const t = closestT(x, z, seg);
  const px = seg.start.x + (seg.end.x - seg.start.x) * t;
  const pz = seg.start.z + (seg.end.z - seg.start.z) * t;
  return Math.hypot(x - px, z - pz);
}
