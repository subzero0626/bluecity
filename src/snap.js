import { ANGLE_STEP_DEG, CELL_DIAG, CELL_L, MIN_CELLS } from "./tokens.js";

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
  const cells = Math.max(MIN_CELLS, Math.round(distance / cell));
  return { length: cells * cell, cells, cell };
}

/**
 * From start → pointer: 45° angle + integer cells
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
  const { length, cells, cell } = snapLength(rawLen, angle);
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

export function midpoint(a, b) {
  return { x: (a.x + b.x) / 2, z: (a.z + b.z) / 2 };
}
