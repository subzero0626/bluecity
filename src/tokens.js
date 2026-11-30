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
  shadow: 0xe3e5e8,
};

export const HOUSE_FOOTPRINT = 1.75;
export const CELL_L = HOUSE_FOOTPRINT * 2.5;
export const CELL_DIAG = CELL_L * Math.SQRT2;
export const ROAD_WIDTH = HOUSE_FOOTPRINT * 0.58;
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
