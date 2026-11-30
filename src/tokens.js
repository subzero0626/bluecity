/**
 * From docs/design-tokens.md (read-only).
 * Hex → Three.js 0xRRGGBB.
 * Size ratios: road / house / car vs cell L.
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
  shadow: 0xe3e5e8,
};

/** Orthogonal cell L — house reads clearly shorter than one cell. */
export const CELL_L = 4.375;
export const CELL_DIAG = CELL_L * Math.SQRT2;

/**
 * design-tokens.md «크기 비율» / «도로 폭 vs L»
 * --size-house-footprint 0.45L
 * --size-road-width      0.55L  (≥ house, ribbon reads as map element)
 * --size-car             0.12L  (≤ ~0.22 × road-width)
 */
export const HOUSE_FOOTPRINT = CELL_L * 0.45;
export const ROAD_WIDTH = CELL_L * 0.55;
export const SIZE_CAR = CELL_L * 0.12;
/** --size-car-vs-road upper bound */
export const SIZE_CAR_VS_ROAD = 0.22;

export const ANGLE_STEP_DEG = 45;
export const MIN_CELLS = 1;
export const MAX_CELLS = 3;
export const CONNECT_RADIUS = CELL_L * 0.55;

export const CAMERA_FRUSTUM = 11;
export const ZOOM_MIN = 5.5;
export const ZOOM_MAX = 22;
export const ZOOM_WHEEL_STEP = 0.0018;

/**
 * Motion from design-tokens.md (incl. HUD micro: hover 100 / select 120).
 * External feel refs: easings.net (MIT), Material 3 Motion — see MOTION.md.
 * bounce / elastic / glow 없음.
 */
export const motion = {
  roadPreviewMs: 140,
  snapAttachMs: 200,
  buttonMs: 90,
  buttonReleaseMs: 120,
  hudHoverMs: 100,
  hudSelectMs: 120,
  zoomHalfLifeMs: 110,
  carFollowHalfLifeMs: 90,
  previewHalfLifeMs: 70,
  easeOut: (t) => {
    const u = Math.min(1, Math.max(0, t));
    return 1 - Math.pow(1 - u, 2.7);
  },
  carSpeed: 0.48,
};
