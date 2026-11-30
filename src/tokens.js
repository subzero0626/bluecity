/**
 * From docs/design-tokens.md (read-only).
 * Hex → Three.js 0xRRGGBB.
 */
export const tokens = {
  bg: 0xffffff,
  ground: 0xffffff,
  road: 0xeef3f8,
  roadEdge: 0xa8c0d8,
  building: 0x5b8def,
  car: 0x2b5ea8,
  carWhite: 0xffffff,
  accent: 0x1e6fff,
  ink: 0x1a2b3c,
  /** Soft shadow approx of rgba(26,43,60,0.12) on white */
  shadow: 0xe3e5e8,
};

/**
 * Orthogonal cell L ≈ house width (play-tuned; was 1.6 and felt huge).
 * Diagonal cell = L * √2 (1:1:√2).
 */
export const CELL_L = 1.0;
export const CELL_DIAG = CELL_L * Math.SQRT2;

export const ROAD_WIDTH = 0.72;
export const ANGLE_STEP_DEG = 45;
export const MIN_CELLS = 1;
/** One stroke max: cells counted per step (ortho L / diag L√2). */
export const MAX_CELLS = 12;
/** Grab radius for attaching to existing road ends / edge cell points. */
export const CONNECT_RADIUS = CELL_L * 0.7;

/** Motion from design-tokens.md — short, no bounce/glow. */
export const motion = {
  roadPreviewMs: 140,
  snapAttachMs: 200,
  buttonMs: 90,
  buttonReleaseMs: 120,
  easeOut: (t) => {
    const u = Math.min(1, Math.max(0, t));
    return 1 - Math.pow(1 - u, 2.6);
  },
  carSpeed: 1.35,
};
