import * as T from "./tokens.js";

/**
 * R2 road rule (user-confirmed):
 *  - 8 directions (45 deg), 1-cell steps, max 6 cells per stroke (always cut at 6)
 *  - grid origin = start of the first road; later strokes start only on a cell
 *    point of an existing road; diagonal x diagonal crossings off-grid are denied
 */
const CELL_L = T.CELL_L;
const ROAD_WIDTH = T.ROAD_WIDTH;
export const RD = {
  maxCells: 6,
  minCells: 1,
  startSnapRadius: 0.45 * CELL_L,
  hoverDotRange: 1.5 * CELL_L,
  parallelRejectDeg: 8,
  ...(T.roadDraw || {}),
};
// R1 tokens may still say 3 cells; the rule is 6 cells.
RD.maxCells = Math.max(6, RD.maxCells || 6);
export const MAX_CELLS = RD.maxCells;

const DEG = Math.PI / 180;
const EPS = 1e-4;

/** Grid origin: start of the first road (null = no road yet). */
export function gridOrigin(segments) {
  return segments && segments.length
    ? { x: segments[0].start.x, z: segments[0].start.z }
    : null;
}

function snapToGrid(p, o) {
  return {
    x: o.x + Math.round((p.x - o.x) / CELL_L) * CELL_L,
    z: o.z + Math.round((p.z - o.z) / CELL_L) * CELL_L,
  };
}

/** Round to the nearest 45 deg step. */
export function snapAngleRad(radians) {
  const step = 45 * DEG;
  return Math.round(radians / step) * step;
}

/** True when angle is an odd multiple of 45 deg (+-0.5). */
export function isDiagonalAngle(angleRad) {
  const deg = ((angleRad / DEG) % 180 + 180) % 180;
  return Math.abs(deg - 45) < 0.5 || Math.abs(deg - 135) < 0.5;
}

/** Closest point on segment centerline. */
export function closestOnSegment(p, seg) {
  const ax = seg.start.x;
  const az = seg.start.z;
  const abx = seg.end.x - ax;
  const abz = seg.end.z - az;
  const len2 = abx * abx + abz * abz;
  let t = 0;
  if (len2 > 1e-12) {
    t = ((p.x - ax) * abx + (p.z - az) * abz) / len2;
    t = Math.max(0, Math.min(1, t));
  }
  const x = ax + abx * t;
  const z = az + abz * t;
  return { x, z, t, dist: Math.hypot(p.x - x, p.z - z) };
}

/** Cell points (every whole cell from start to end) of a segment. */
export function segmentCellPoints(seg) {
  const cellLen = seg.diagonal ? CELL_L * Math.SQRT2 : CELL_L;
  const n = Math.max(1, Math.round(seg.cells || seg.length / cellLen));
  const pts = [];
  for (let i = 0; i <= n; i++) {
    const t = i / n;
    pts.push({
      x: seg.start.x + (seg.end.x - seg.start.x) * t,
      z: seg.start.z + (seg.end.z - seg.start.z) * t,
    });
  }
  return pts;
}

/** Hover / pick: closest centerline point within road half width + pad. */
export function nearestRoadHit(pointer, segments, maxDist = T.ROAD_HIT_RADIUS) {
  if (!segments || !segments.length) return null;
  let best = null;
  let bestD = maxDist;
  for (const seg of segments) {
    const c = closestOnSegment(pointer, seg);
    if (c.dist <= bestD) {
      bestD = c.dist;
      best = { ...c, segment: seg };
    }
  }
  return best;
}

/** Nearest cell point to p (all roads, or only `onlySeg`). */
function nearestCellPoint(p, segments, onlySeg) {
  let best = null;
  for (const seg of onlySeg ? [onlySeg] : segments) {
    for (const q of segmentCellPoints(seg)) {
      const d = Math.hypot(q.x - p.x, q.z - p.z);
      if (!best || d < best.dist) best = { x: q.x, z: q.z, dist: d, segment: seg };
    }
  }
  return best;
}

function isSegEnd(p, seg) {
  return (
    Math.hypot(p.x - seg.start.x, p.z - seg.start.z) < 1e-3 ||
    Math.hypot(p.x - seg.end.x, p.z - seg.end.z) < 1e-3
  );
}

/** Cell points of roads within hoverDotRange of the pointer (deduped). */
export function cellPointsNear(pointer, segments, range = RD.hoverDotRange) {
  const out = [];
  const seen = new Set();
  for (const seg of segments || []) {
    for (const q of segmentCellPoints(seg)) {
      if (Math.hypot(q.x - pointer.x, q.z - pointer.z) > range) continue;
      const key = `${q.x.toFixed(2)},${q.z.toFixed(2)}`;
      if (seen.has(key)) continue;
      seen.add(key);
      out.push(q);
    }
  }
  return out;
}

/**
 * Stroke start. No roads: free (pointer itself becomes the grid origin).
 * Roads exist: pointer on a road (ROAD_HIT_RADIUS) -> nearest cell point of that
 * road; else a cell point within startSnapRadius; else start = null (startOffRoad).
 */
export function resolveStrokeStart(pointer, segments) {
  if (!segments || !segments.length) {
    return { start: { x: pointer.x, z: pointer.z }, attach: null, attached: false };
  }
  const hit = nearestRoadHit(pointer, segments);
  let cp = hit ? nearestCellPoint(pointer, segments, hit.segment) : null;
  if (!cp) {
    const near = nearestCellPoint(pointer, segments);
    if (near && near.dist <= RD.startSnapRadius) cp = near;
  }
  if (!cp) return { start: null, attach: null, attached: false, status: "startOffRoad" };
  return {
    start: { x: cp.x, z: cp.z },
    attach: isSegEnd(cp, cp.segment) ? "end" : "body",
    attached: true,
    segment: cp.segment,
  };
}

function pointOnSeg(p, seg) {
  return closestOnSegment(p, seg).dist < 1e-3;
}

/**
 * Start -> pointer stroke under the R2 rule (8 dir, whole cells, max 6).
 * @returns {{ end, angle, length, cells, cell, diagonal, status, overLimit,
 *   attach, attachSegment }}
 *   status: "ok" | "tooShort" | "overLimit" | "overlap" | "offGrid"
 */
export function snapStroke(start, pointer, segments, stockCells = Infinity) {
  const segs = segments || [];
  const o = gridOrigin(segs) || { x: start.x, z: start.z };
  const dx = pointer.x - start.x;
  const dz = pointer.z - start.z;
  const raw = Math.hypot(dx, dz);
  const angle = raw > 1e-6 ? snapAngleRad(Math.atan2(dz, dx)) : 0;
  const diagonal = isDiagonalAngle(angle);
  const ux = Math.round(Math.cos(angle));
  const uz = Math.round(Math.sin(angle));
  const cellLen = diagonal ? CELL_L * Math.SQRT2 : CELL_L;
  const proj = Math.max(0, dx * Math.cos(angle) + dz * Math.sin(angle));
  let cells = Math.round(proj / cellLen);
  let overLimit = false;
  let stockLimited = false;
  // R4: 남은 도로 칸수(stock)도 한도. 규칙 한도(6칸)와 구분해 stockLimited 로 알린다.
  const limit = Math.min(RD.maxCells, Math.max(0, Math.floor(stockCells)));
  if (cells > limit) {
    stockLimited = limit < RD.maxCells;
    cells = limit;
    overLimit = true;
  }
  const s = snapToGrid(start, o);
  const end = { x: s.x + ux * cells * CELL_L, z: s.z + uz * cells * CELL_L };
  const length = cells * cellLen;

  let status = "ok";
  let attach = null;
  let attachSegment = null;
  if (cells < RD.minCells) status = "tooShort";
  else if (overlapsExisting(s, end, segs)) status = "overlap";
  else if (hasOffGridCrossing(s, end, segs)) status = "offGrid";
  else if (overLimit) status = "overLimit";

  if (cells >= 1) {
    for (const seg of segs) {
      if (pointOnSeg(end, seg) && !pointOnSeg(s, seg)) {
        attach = isSegEnd(end, seg) ? "end" : "body";
        attachSegment = seg;
        break;
      }
    }
  }

  return {
    start: s,
    end,
    angle,
    length,
    cells,
    cell: CELL_L,
    diagonal,
    status,
    overLimit,
    stockLimited,
    attach,
    attachSegment,
  };
}

/** True when stroke can be committed (overLimit commits cut at max cells). */
export function isCommittable(snapped) {
  return !!snapped && (snapped.status === "ok" || snapped.status === "overLimit");
}

/** A crossing that is not on a cell point (diagonal x diagonal at half cells). */
export function hasOffGridCrossing(a, b, segments) {
  const o = gridOrigin(segments) || a;
  for (const c of segmentCrossings(a, b, segments)) {
    const gx = (c.x - o.x) / CELL_L;
    const gz = (c.z - o.z) / CELL_L;
    if (Math.abs(gx - Math.round(gx)) > 0.02 || Math.abs(gz - Math.round(gz)) > 0.02) {
      return true;
    }
  }
  return false;
}

/**
 * Near-parallel overlap: angle diff < parallelRejectDeg and the stroke runs
 * within one road width of an existing centerline for more than half a width.
 */
export function overlapsExisting(a, b, segments) {
  const len = Math.hypot(b.x - a.x, b.z - a.z);
  if (len < 1e-6) return false;
  const ang = Math.atan2(b.z - a.z, b.x - a.x);
  const limit = RD.parallelRejectDeg * DEG;
  const samples = Math.max(8, Math.ceil(len / (ROAD_WIDTH * 0.25)));
  const stepLen = len / samples;
  for (const seg of segments) {
    let d = Math.abs(ang - seg.angle) % Math.PI;
    if (d > Math.PI / 2) d = Math.PI - d;
    if (d >= limit) continue;
    let run = 0;
    for (let i = 0; i <= samples; i++) {
      const t = i / samples;
      const p = { x: a.x + (b.x - a.x) * t, z: a.z + (b.z - a.z) * t };
      const c = closestOnSegment(p, seg);
      // Interior of seg only — touching its end cap is a continuation, not overlap.
      const interior = c.t > EPS && c.t < 1 - EPS;
      if (interior && c.dist < ROAD_WIDTH * 0.9) {
        run += stepLen;
        if (run > ROAD_WIDTH * 0.5) return true;
      }
    }
  }
  return false;
}

/**
 * Points where a->b crosses existing centerlines (strictly inside a->b).
 * Ends of a->b are not crossings (they get end joints).
 */
export function segmentCrossings(a, b, segments) {
  const out = [];
  const rx = b.x - a.x;
  const rz = b.z - a.z;
  const len = Math.hypot(rx, rz);
  if (len < 1e-6) return out;
  const tEps = 0.05 / len;
  for (const seg of segments) {
    const sx = seg.end.x - seg.start.x;
    const sz = seg.end.z - seg.start.z;
    const denom = rx * sz - rz * sx;
    if (Math.abs(denom) < 1e-9) continue;
    const qx = seg.start.x - a.x;
    const qz = seg.start.z - a.z;
    const t = (qx * sz - qz * sx) / denom;
    const u = (qx * rz - qz * rx) / denom;
    if (t <= tEps || t >= 1 - tEps) continue;
    if (u < -1e-6 || u > 1 + 1e-6) continue;
    out.push({ x: a.x + rx * t, z: a.z + rz * t });
  }
  return out;
}

export function midpoint(a, b) {
  return { x: (a.x + b.x) / 2, z: (a.z + b.z) / 2 };
}
