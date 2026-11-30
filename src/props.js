import { makeHouse, makeTree, houseClearRadius } from "./shapes.js";
import {
  CELL_L,
  HOUSE_FOOTPRINT,
  ROAD_WIDTH,
  motion,
} from "./tokens.js";

/**
 * Place houses/trees in empty pockets beside roads — no fixed seed coords,
 * no overlap with roads or other props.
 */
export class PropPlacer {
  constructor(group, getSegments) {
    this.group = group;
    this.getSegments = getSegments;
    /** @type {{ x: number, z: number, r: number }[]} */
    this.occupied = [];
  }

  fillBesideSegment(seg, attempts = 8) {
    const placed = [];
    const rNeed = houseClearRadius();
    for (let i = 0; i < attempts; i++) {
      const spot = this._sampleBeside(seg);
      if (!this._isClear(spot.x, spot.z, rNeed)) continue;
      const obj = Math.random() < 0.72 ? makeHouse() : makeTree();
      const r = obj.userData.radius || rNeed;
      if (!this._isClear(spot.x, spot.z, r)) continue;
      obj.position.set(spot.x, 0, spot.z);
      obj.rotation.y = -seg.angle + (spot.side < 0 ? Math.PI : 0);
      obj.scale.setScalar(0.9);
      this.group.add(obj);
      this.occupied.push({ x: spot.x, z: spot.z, r });
      this._popIn(obj);
      placed.push(obj);
      if (placed.length >= 2) break;
    }
    return placed;
  }

  _sampleBeside(seg) {
    const side = Math.random() < 0.5 ? 1 : -1;
    const along = 0.18 + Math.random() * 0.64;
    const nx = -Math.sin(seg.angle);
    const nz = Math.cos(seg.angle);
    const offset =
      ROAD_WIDTH * 0.5 +
      HOUSE_FOOTPRINT * (0.68 + Math.random() * 0.4) +
      Math.random() * (CELL_L * 0.12);
    return {
      x: seg.start.x + (seg.end.x - seg.start.x) * along + nx * side * offset,
      z: seg.start.z + (seg.end.z - seg.start.z) * along + nz * side * offset,
      side,
    };
  }

  _isClear(x, z, radius) {
    for (const o of this.occupied) {
      if (Math.hypot(o.x - x, o.z - z) < o.r + radius + 0.2) return false;
    }
    const segs = this.getSegments() || [];
    const minDist = ROAD_WIDTH * 0.5 + radius * 0.9;
    for (const seg of segs) {
      if (distToSegment(x, z, seg) < minDist) return false;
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

function distToSegment(x, z, seg) {
  const ax = seg.start.x;
  const az = seg.start.z;
  const bx = seg.end.x;
  const bz = seg.end.z;
  const abx = bx - ax;
  const abz = bz - az;
  const len2 = abx * abx + abz * abz || 1e-8;
  let t = ((x - ax) * abx + (z - az) * abz) / len2;
  t = Math.max(0, Math.min(1, t));
  return Math.hypot(x - (ax + abx * t), z - (az + abz * t));
}
