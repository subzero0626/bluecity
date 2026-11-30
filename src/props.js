import {
  makeHouse,
  makePark,
  makeTree,
  makeWater,
  houseClearRadius,
} from "./shapes.js";
import {
  CELL_L,
  HOUSE_FOOTPRINT,
  ROAD_WIDTH,
  density,
  motion,
} from "./tokens.js";

/**
 * Density from design-tokens.md:
 * house-gap 0.75L · tree-gap 0.5L · per-empty rates · park/water patches.
 * No fixed seed coords; no overlap with roads or other props.
 */
export class PropPlacer {
  constructor(group, getSegments) {
    this.group = group;
    this.getSegments = getSegments;
    /** @type {{ x: number, z: number, r: number, kind: string }[]} */
    this.occupied = [];
  }

  /** After a stroke: densify that segment, then fill gaps in the network. */
  fillBesideSegment(seg) {
    const cells = Math.max(1, seg.cells || 1);
    const houseTarget = Math.max(1, Math.round(cells * density.housePerEmpty * 3));
    const treeTarget = Math.max(1, Math.round(cells * density.treePerEmpty * 3));
    const placed = [];
    const rNeed = houseClearRadius();

    for (let i = 0; i < houseTarget * 5 && countKind(placed, "house") < houseTarget; i++) {
      const spot = this._sampleBeside(seg, "house");
      if (this._tryPlace(spot.x, spot.z, yawFor(seg, spot.side), "house", rNeed)) {
        placed.push("house");
      }
    }
    for (let i = 0; i < treeTarget * 5 && countKind(placed, "tree") < treeTarget; i++) {
      const spot = this._sampleBeside(seg, "tree");
      if (this._tryPlace(spot.x, spot.z, yawFor(seg, spot.side), "tree", rNeed)) {
        placed.push("tree");
      }
    }

    placed.push(...this._fillGapsNear(seg, Math.max(2, houseTarget)));
    return placed;
  }

  densifyNetwork(budget = 10) {
    let n = 0;
    const segs = this.getSegments() || [];
    for (const seg of segs) {
      if (n >= budget) break;
      const before = this.occupied.length;
      this.fillBesideSegment(seg);
      n += this.occupied.length - before;
    }
    return n;
  }

  _fillGapsNear(seg, budget) {
    const placed = [];
    const segs = this.getSegments() || [];
    const rNeed = houseClearRadius();
    for (let i = 0; i < budget * 6 && placed.length < budget; i++) {
      const other = segs[(Math.random() * segs.length) | 0];
      if (!other || other === seg) continue;
      const lot = this._sampleLotBetween(seg, other);
      if (!lot) continue;
      const kind = this._pickLotKind(lot.clear);
      if (
        this._tryPlace(lot.x, lot.z, lot.yaw, kind, rNeed, {
          nearPark: kind === "park",
        })
      ) {
        placed.push(kind);
        if (kind === "park" && Math.random() < density.treeNearPark) {
          const ox = lot.x + (Math.random() - 0.5) * HOUSE_FOOTPRINT;
          const oz = lot.z + (Math.random() - 0.5) * HOUSE_FOOTPRINT;
          this._tryPlace(ox, oz, lot.yaw, "tree", rNeed, { nearPark: true });
        }
      }
    }
    return placed;
  }

  _pickLotKind(clear) {
    if (clear > CELL_L * 1.05 && Math.random() < 0.22) {
      return Math.random() < 0.45 ? "water" : "park";
    }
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

  _sampleLotBetween(a, b) {
    const along = 0.2 + Math.random() * 0.6;
    const ax = a.start.x + (a.end.x - a.start.x) * along;
    const az = a.start.z + (a.end.z - a.start.z) * along;
    const t = closestT(ax, az, b);
    const bx = b.start.x + (b.end.x - b.start.x) * t;
    const bz = b.start.z + (b.end.z - b.start.z) * t;
    const gap = Math.hypot(bx - ax, bz - az);
    const clear = gap - ROAD_WIDTH;
    const lotMin = HOUSE_FOOTPRINT * 1.2;
    const lotMax = CELL_L * 1.45;
    if (clear < lotMin || clear > lotMax) return null;
    const mx = (ax + bx) * 0.5;
    const mz = (az + bz) * 0.5;
    const jx = (Math.random() - 0.5) * HOUSE_FOOTPRINT * 0.3;
    const jz = (Math.random() - 0.5) * HOUSE_FOOTPRINT * 0.3;
    return { x: mx + jx, z: mz + jz, yaw: -a.angle, clear };
  }

  _tryPlace(x, z, yaw, kind, rNeed) {
    const factory =
      kind === "tree"
        ? makeTree
        : kind === "park"
          ? makePark
          : kind === "water"
            ? makeWater
            : makeHouse;
    const probeR =
      kind === "tree"
        ? rNeed * 0.65
        : kind === "park" || kind === "water"
          ? HOUSE_FOOTPRINT * 0.7
          : rNeed;
    if (!this._isClear(x, z, probeR, kind)) return false;
    const obj = factory();
    const r = obj.userData.radius || probeR;
    if (!this._isClear(x, z, r, kind)) return false;
    obj.position.set(x, obj.position.y || 0, z);
    if (kind === "house" || kind === "tree") obj.rotation.y = yaw;
    else obj.rotation.y = yaw + (Math.random() - 0.5) * 0.4;
    if (kind === "house" || kind === "tree") obj.scale.setScalar(0.9);
    this.group.add(obj);
    this.occupied.push({ x, z, r, kind });
    if (kind === "house" || kind === "tree") this._popIn(obj);
    return true;
  }

  _isClear(x, z, radius, kind = "house") {
    const gapMin =
      kind === "tree"
        ? density.treeGapMin
        : kind === "park" || kind === "water"
          ? density.houseGapMin * 0.85
          : density.houseGapMin;
    for (const o of this.occupied) {
      const minDist = Math.max(o.r + radius + 0.12, gapMin * 0.55);
      // Same-kind packing uses the token gap more strictly.
      const need =
        o.kind === kind || (isBuilding(o.kind) && isBuilding(kind))
          ? Math.max(minDist, gapMin * 0.65)
          : minDist;
      if (Math.hypot(o.x - x, o.z - z) < need) return false;
    }
    const segs = this.getSegments() || [];
    const minRoad =
      ROAD_WIDTH * 0.5 +
      (kind === "park" || kind === "water"
        ? density.houseRoadClear * 0.6
        : density.houseRoadClear * 0.85);
    for (const seg of segs) {
      if (distToSegment(x, z, seg) < minRoad + radius * 0.35) return false;
    }
    return true;
  }

  _popIn(obj) {
    const t0 = performance.now();
    const animate = (now) => {
      const u = Math.min(1, (now - t0) / motion.snapAttachMs);
      obj.scale.setScalar(0.9 * (0.88 + 0.12 * motion.easeOut(u)));
      if (u < 1) requestAnimationFrame(animate);
    };
    requestAnimationFrame(animate);
  }
}

function isBuilding(kind) {
  return kind === "house" || kind === "tree";
}

function countKind(list, kind) {
  let n = 0;
  for (const k of list) if (k === kind) n++;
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
