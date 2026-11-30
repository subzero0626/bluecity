/**
 * From docs/design-tokens.md (read-only).
 * Hex → Three.js 0xRRGGBB.
 *
 * Map surfaces use unlit materials so #FFFFFF / #EEF3F8 stay true
 * (Lambert+sun was washing the playfield to ~mid-gray).
 */
export const tokens = {
  bg: 0xffffff,
  ground: 0xffffff,
  /** Cool near-white ribbon — readable on pure white with edge. */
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
 * House footprint (independent of road cell).
 * Orthogonal cell L must read clearly longer than this (~2.5×).
 */
export const HOUSE_FOOTPRINT = 1.75;

/** Orthogonal road cell length — clearly longer than house footprint. */
export const CELL_L = HOUSE_FOOTPRINT * 2.5; // 4.375
export const CELL_DIAG = CELL_L * Math.SQRT2;

/** Road ribbon width — between car and house scale. */
export const ROAD_WIDTH = HOUSE_FOOTPRINT * 0.58;
export const ANGLE_STEP_DEG = 45;
export const MIN_CELLS = 1;
/** One stroke max length in cells (ortho or diagonal steps). */
export const MAX_CELLS = 3;
export const CONNECT_RADIUS = CELL_L * 0.55;

/** Orthographic half-extent (smaller = zoomed in). */
export const CAMERA_FRUSTUM = 11;
export const ZOOM_MIN = 5.5;
export const ZOOM_MAX = 22;
/** Wheel: positive deltaY → zoom out (larger frustum). */
export const ZOOM_WHEEL_STEP = 0.0018;

/** Motion from design-tokens.md */
export const motion = {
  roadPreviewMs: 140,
  snapAttachMs: 200,
  buttonMs: 90,
  buttonReleaseMs: 120,
  easeOut: (t) => {
    const u = Math.min(1, Math.max(0, t));
    return 1 - Math.pow(1 - u, 2.6);
  },
  /** World units / sec along path — Mini Metro crawl, not race. */
  carSpeed: 0.48,
};
