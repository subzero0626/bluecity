import {
  ANGLE_STEP_DEG,
  CELL_DIAG,
  CELL_L,
  CONNECT_RADIUS,
  MAX_CELLS,
  MIN_CELLS,
  ROAD_HIT_RADIUS,
} from "./tokens.js";

const DEG = Math.PI / 180;

export function snapAngleRad(radians) {
  const deg = (radians * 180) / Math.PI;
  const snapped = Math.round(deg / ANGLE_STEP_DEG) * ANGLE_STEP_DEG;
  return snapped * DEG;
}

/** True when snapped angle is 45°/135°/… (diagonal). */
export function isDiagonalAngle(angleRad) {
  const deg = ((Math.round((angleRad * 180) / Math.PI) % 180) + 180) % 180;
  return deg === 45 || deg === 135;
}

export function cellLengthForAngle(angleRad) {
  return isDiagonalAngle(angleRad) ? CELL_DIAG : CELL_L;
}

export function snapLength(distance, angleRad) {
  const cell = cellLengthForAngle(angleRad);
  const cells = Math.min(
    MAX_CELLS,
    Math.max(MIN_CELLS, Math.round(distance / cell))
  );
  return { length: cells * cell, cells, cell };
}

/**
 * From start → pointer: 45° angle + integer cells, capped at MAX_CELLS
 * (ortho cell = L, diagonal cell = L√2 → 1:1:√2).
 */
export function snapSegment(start, pointer) {
  const dx = pointer.x - start.x;
  const dz = pointer.z - start.z;
  const rawLen = Math.hypot(dx, dz);
  if (rawLen < 1e-6) {
    return {
      end: { x: start.x, z: start.z },
      angle: 0,
      length: 0,
      cells: 0,
      cell: CELL_L,
      diagonal: false,
    };
  }
  const angle = snapAngleRad(Math.atan2(dz, dx));
  // Project onto snapped heading so cell count grows with drag along the ray.
  const projected = Math.max(0, dx * Math.cos(angle) + dz * Math.sin(angle));
  const { length, cells, cell } = snapLength(projected, angle);
  const diagonal = isDiagonalAngle(angle);
  return {
    end: {
      x: start.x + Math.cos(angle) * length,
      z: start.z + Math.sin(angle) * length,
    },
    angle,
    length,
    cells,
    cell,
    diagonal,
  };
}

/**
 * Integer-cell points along existing roads: ends + edge vertices.
 * Edge points sit at k·cell along each segment (k = 1..cells-1).
 */
export function attachmentPoints(segments) {
  const out = [];
  const seen = new Set();
  for (const seg of segments) {
    const cell = seg.diagonal ? CELL_DIAG : cellLengthForAngle(seg.angle);
    const n =
      typeof seg.cells === "number" && seg.cells > 0
        ? seg.cells
        : Math.max(1, Math.round(seg.length / cell));
    for (let i = 0; i <= n; i++) {
      const t = i / n;
      const x = seg.start.x + (seg.end.x - seg.start.x) * t;
      const z = seg.start.z + (seg.end.z - seg.start.z) * t;
      const key = `${x.toFixed(4)},${z.toFixed(4)}`;
      if (seen.has(key)) continue;
      seen.add(key);
      out.push({
        x,
        z,
        kind: i === 0 || i === n ? "end" : "edge",
      });
    }
  }
  return out;
}

export function nearestAttachment(pointer, segments, maxDist = CONNECT_RADIUS) {
  let best = null;
  let bestD = maxDist;
  for (const p of attachmentPoints(segments)) {
    const d = Math.hypot(p.x - pointer.x, p.z - pointer.z);
    if (d <= bestD) {
      bestD = d;
      best = p;
    }
  }
  return best;
}

/**
 * Closest point on any road centerline within --hit-road-pad (+ half width).
 * Used for hover / pick; attach still uses CONNECT_RADIUS (--attach-hit-pad).
 */
export function nearestRoadHit(pointer, segments, maxDist = ROAD_HIT_RADIUS) {
  if (!segments || !segments.length) return null;
  let best = null;
  let bestD = maxDist;
  for (const seg of segments) {
    const ax = seg.start.x;
    const az = seg.start.z;
    const bx = seg.end.x;
    const bz = seg.end.z;
    const abx = bx - ax;
    const abz = bz - az;
    const len2 = abx * abx + abz * abz;
    let t = 0;
    if (len2 > 1e-12) {
      t = ((pointer.x - ax) * abx + (pointer.z - az) * abz) / len2;
      t = Math.max(0, Math.min(1, t));
    }
    const x = ax + abx * t;
    const z = az + abz * t;
    const d = Math.hypot(pointer.x - x, pointer.z - z);
    if (d <= bestD) {
      bestD = d;
      best = { x, z, t, segment: seg, dist: d };
    }
  }
  return best;
}

/**
 * First stroke: free start. Later strokes: must grab an end or edge cell.
 * Returns null when a network exists but the pointer is too far to attach.
 */
export function resolveStrokeStart(pointer, segments) {
  if (!segments || segments.length === 0) {
    return { start: { x: pointer.x, z: pointer.z }, attached: false };
  }
  const hit = nearestAttachment(pointer, segments);
  if (!hit) return null;
  return { start: { x: hit.x, z: hit.z }, attached: true, kind: hit.kind };
}

/**
 * Prefer joining another attachment when pointer/end is near and the
 * join is a valid 45° integer-cell stroke within MAX_CELLS.
 */
export function snapSegmentWithConnect(start, pointer, segments) {
  const base = snapSegment(start, pointer);
  if (!segments || segments.length === 0) return base;

  let best = null;
  let bestScore = Infinity;
  for (const p of attachmentPoints(segments)) {
    if (Math.hypot(p.x - start.x, p.z - start.z) < 1e-4) continue;
    const joined = tryJoinAttachment(start, p);
    if (!joined) continue;
    const toPointer = Math.hypot(p.x - pointer.x, p.z - pointer.z);
    const toEnd = Math.hypot(p.x - base.end.x, p.z - base.end.z);
    const score = Math.min(toPointer, toEnd);
    if (score <= CONNECT_RADIUS && score < bestScore) {
      bestScore = score;
      best = joined;
    }
  }
  return best || base;
}

function tryJoinAttachment(start, target) {
  const dx = target.x - start.x;
  const dz = target.z - start.z;
  const rawLen = Math.hypot(dx, dz);
  if (rawLen < 1e-6) return null;
  const angle = snapAngleRad(Math.atan2(dz, dx));
  const cell = cellLengthForAngle(angle);
  const cells = Math.round(rawLen / cell);
  if (cells < MIN_CELLS || cells > MAX_CELLS) return null;
  const length = cells * cell;
  const end = {
    x: start.x + Math.cos(angle) * length,
    z: start.z + Math.sin(angle) * length,
  };
  // Must land on the attachment (integer-cell + 45° alignment).
  if (Math.hypot(end.x - target.x, end.z - target.z) > 0.12) return null;
  return {
    end: { x: target.x, z: target.z },
    angle,
    length: Math.hypot(target.x - start.x, target.z - start.z),
    cells,
    cell,
    diagonal: isDiagonalAngle(angle),
  };
}

export function midpoint(a, b) {
  return { x: (a.x + b.x) / 2, z: (a.z + b.z) / 2 };
}
