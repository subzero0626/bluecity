import * as T from "./tokens.js";

/**
 * R1 road rule (plan 결정 1) — one rule everywhere:
 *  - free angle; magnet to 45° multiples within assistMagnetDeg; Shift locks to assistStepDeg
 *  - continuous length (ends where the pointer is), capped at maxLen (overLimit)
 *  - start / end attach to an existing road end → body → else free
 *  - crossing existing roads is allowed (crossings get joints in roads.js)
 *  - deny only: tooShort (quiet) · overlap (near-parallel on top of a road)
 */
const CELL_L = T.CELL_L;
const ROAD_WIDTH = T.ROAD_WIDTH;
export const RD = {
  assistStepDeg: 45,
  assistMagnetDeg: 6,
  minLen: 0.5 * CELL_L,
  maxLen: 10 * CELL_L,
  snapRadius: 0.35 * CELL_L,
  parallelRejectDeg: 8,
  ...(T.roadDraw || {}),
};

const DEG = Math.PI / 180;
const EPS = 1e-4;

/** Round to the nearest assist step (default 45°). */
export function snapAngleRad(radians, stepDeg = RD.assistStepDeg) {
  const step = stepDeg * DEG;
  return Math.round(radians / step) * step;
}

/** Magnet: snap only when within assistMagnetDeg of a step multiple. */
export function assistAngleRad(radians, { shift = false } = {}) {
  const snapped = snapAngleRad(radians);
  if (shift) return snapped;
  return Math.abs(radians - snapped) <= RD.assistMagnetDeg * DEG
    ? snapped
    : radians;
}

/** True when angle is an odd multiple of 45° (±0.5°). */
export function isDiagonalAngle(angleRad) {
  let deg = ((angleRad / DEG) % 180 + 180) % 180;
  return Math.abs(deg - 45) < 0.5 || Math.abs(deg - 135) < 0.5;
}

/** Legacy helper (kept for callers that still size by cell). */
export function cellLengthForAngle() {
  return CELL_L;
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

/**
 * Attach target near pointer: end (preferred) → body → null.
 * @param {(seg: object) => boolean} [skip] segments to ignore
 */
export function findAttach(pointer, segments, radius = RD.snapRadius, skip) {
  if (!segments || !segments.length) return null;
  let bestEnd = null;
  let bestEndD = radius;
  let bestBody = null;
  let bestBodyD = radius;
  for (const seg of segments) {
    if (skip && skip(seg)) continue;
    for (const p of [seg.start, seg.end]) {
      const d = Math.hypot(p.x - pointer.x, p.z - pointer.z);
      if (d <= bestEndD) {
        bestEndD = d;
        bestEnd = { x: p.x, z: p.z, attach: "end", segment: seg, dist: d };
      }
    }
    const c = closestOnSegment(pointer, seg);
    if (c.dist <= bestBodyD) {
      bestBodyD = c.dist;
      bestBody = { x: c.x, z: c.z, attach: "body", segment: seg, dist: c.dist };
    }
  }
  return bestEnd || bestBody;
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

/**
 * Start anywhere: road end → road body → free. Never null.
 * @returns {{ start: {x,z}, attach: "end"|"body"|null, attached: boolean, segment?: object }}
 */
export function resolveStrokeStart(pointer, segments) {
  const hit = findAttach(pointer, segments);
  if (!hit) {
    return { start: { x: pointer.x, z: pointer.z }, attach: null, attached: false };
  }
  return {
    start: { x: hit.x, z: hit.z },
    attach: hit.attach,
    attached: true,
    segment: hit.segment,
  };
}

function pointOnSeg(p, seg) {
  return closestOnSegment(p, seg).dist < 1e-3;
}

/**
 * Start → pointer stroke under the R1 rule.
 * @returns {{ end, angle, length, cells, cell, diagonal, status, overLimit,
 *   attach: "end"|"body"|null, attachSegment: object|null }}
 *   status: "ok" | "tooShort" | "overLimit" | "overlap"
 */
export function snapStroke(start, pointer, segments, { shift = false } = {}) {
  const segs = segments || [];
  let end = null;
  let attach = null;
  let attachSegment = null;
  let overLimit = false;

  // 1. Connection beats angle: end on a road end/body (not the road we start on).
  const hit = findAttach(pointer, segs, RD.snapRadius, (s) => pointOnSeg(start, s));
  if (hit) {
    const d = Math.hypot(hit.x - start.x, hit.z - start.z);
    if (d >= RD.minLen && d <= RD.maxLen) {
      end = { x: hit.x, z: hit.z };
      attach = hit.attach;
      attachSegment = hit.segment;
    }
  }

  // 2. Free end: assisted angle + projected continuous length.
  if (!end) {
    const dx = pointer.x - start.x;
    const dz = pointer.z - start.z;
    const raw = Math.hypot(dx, dz);
    let angle = raw > 1e-6 ? assistAngleRad(Math.atan2(dz, dx), { shift }) : 0;
    let length = Math.max(0, dx * Math.cos(angle) + dz * Math.sin(angle));
    if (length > RD.maxLen) {
      length = RD.maxLen;
      overLimit = true;
    }
    end = {
      x: start.x + Math.cos(angle) * length,
      z: start.z + Math.sin(angle) * length,
    };
  }

  const length = Math.hypot(end.x - start.x, end.z - start.z);
  const angle = length > 1e-6 ? Math.atan2(end.z - start.z, end.x - start.x) : 0;
  let status = "ok";
  if (length < RD.minLen) status = "tooShort";
  else if (overlapsExisting(start, end, segs)) status = "overlap";
  else if (overLimit) status = "overLimit";

  return {
    end,
    angle,
    length,
    cells: Math.max(1, Math.round(length / CELL_L)),
    cell: CELL_L,
    diagonal: isDiagonalAngle(angle),
    status,
    overLimit,
    attach,
    attachSegment,
  };
}

/** True when stroke can be committed (overLimit commits at maxLen). */
export function isCommittable(snapped) {
  return !!snapped && (snapped.status === "ok" || snapped.status === "overLimit");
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
 * Points where a→b crosses existing centerlines (strictly inside a→b).
 * Ends of a→b are not crossings (they get end joints).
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
