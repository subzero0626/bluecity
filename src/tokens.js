/**
 * From docs/design-tokens.md (read-only store copy).
 * Hex → Three.js 0xRRGGBB.
 * Size ratios: road / house / car vs cell L (B #33).
 * Density / point colors / park·water (A density).
 * Road edge·cap·seam (design A); pan clamp (B).
 * Note: --pan-inertia token is false; #32 coast inertia stays by product choice.
 */
export const tokens = {
  bg: 0xffffff,
  ground: 0xffffff,
  road: 0xeef3f8,
  roadEdge: 0xa8c0d8,
  building: 0x5b8def,
  buildingPointA: 0x3d6fd4,
  buildingPointB: 0x7aa8f5,
  car: 0x2b5ea8,
  carWhite: 0xffffff,
  accent: 0x1e6fff,
  ink: 0x1a2b3c,
  /** --color-shadow rgb (opacity in shadow.opacity) */
  shadow: 0x1a2b3c,
  /** --color-tree: blue-gray solid (stick + crown) */
  tree: 0x6b8fb5,
  water: 0xc5d9e8,
  park: 0xd8e4f0,
};

/** Mix weights for building face colors (design A). */
export const buildingMix = {
  base: 0.7,
  pointA: 0.18,
  pointB: 0.12,
};

/** Orthogonal cell L — house reads clearly shorter than one cell. */
export const CELL_L = 4.375;
export const CELL_DIAG = CELL_L * Math.SQRT2;

/**
 * design-tokens.md «크기 비율» / «도로 폭 vs L» (B #33)
 * --size-house-footprint 0.45L
 * --size-road-width      0.55L
 * --size-car             0.12L
 */
export const HOUSE_FOOTPRINT = CELL_L * 0.45;
export const ROAD_WIDTH = CELL_L * 0.55;
export const SIZE_CAR = CELL_L * 0.12;
export const SIZE_CAR_VS_ROAD = 0.22;
/** --size-tree-height / --size-tree-crown */
export const SIZE_TREE_HEIGHT = CELL_L * 0.4;
export const SIZE_TREE_CROWN = CELL_L * 0.18;

export const ANGLE_STEP_DEG = 45;
export const MIN_CELLS = 1;
export const MAX_CELLS = 3;
export const CONNECT_RADIUS = CELL_L * 0.55;

/**
 * Road edge / cap / seam (design-tokens «edge · 캡 이음매»).
 * Read-only mirror — roads.js already fill-only joints / outer edge.
 */
export const roadEdge = {
  /** --road-edge-width: screen px (not world); zoom-invariant tone */
  widthPx: 1,
  /** --road-edge-on-cap */
  onCap: "continuous",
  /** --road-seam */
  seam: "none",
  /** --road-edge-at-merge */
  atMerge: "outer-only",
  /** --road-cap */
  cap: "round",
  /** --road-cap-radius = 0.5 × road width */
  capRadius: ROAD_WIDTH * 0.5,
  /** --road-join */
  join: "round",
};

/** Density (× L or rates) from design A + backlog 10 surface tune. */
export const density = {
  houseGapMin: 0.75 * CELL_L,
  houseRoadClear: 0.25 * CELL_L,
  housePerEmpty: 0.35,
  treeGapMin: 0.5 * CELL_L,
  treePerEmpty: 0.2,
  treeNearPark: 0.45,
  /** Soft auto park/water (1종 each) — only in wide lots, never picker. */
  surfaceClearMin: 1.05 * CELL_L,
  surfaceClearMax: 2.4 * CELL_L,
  surfaceChance: 0.34,
  surfaceParkShare: 0.58,
  surfaceGapMin: 1.05 * CELL_L,
  /** Cap surfaces per stroke fill so white map stays dominant. */
  surfacePerStrokeMax: 1,
};

export const CAMERA_FRUSTUM = 11;
export const ZOOM_MIN = 5.5;
export const ZOOM_MAX = 22;
export const ZOOM_WHEEL_STEP = 0.0018;

/**
 * Pan clamp (tester #35 FAIL fix): keep view overlapping content.
 * lookAt range = content ± (viewHalf − keep). keep = KEEP_FRAC × viewHalf.
 * Old pad 6L / minHalf 8L were wider than the ortho frustum → empty white.
 */
export const PAN_CLAMP_KEEP_FRAC = 0.5;
/** When no roads yet — small seed neighborhood only. */
export const PAN_CLAMP_EMPTY_HALF = CELL_L * 2;

/**
 * Motion from design-tokens.md (incl. HUD micro + empty/undo).
 * External feel refs: easings.net (MIT), Material 3 Motion — see MOTION.md.
 * bounce / elastic / glow 없음.
 * Pan: #32 short coast kept (token --pan-inertia false ignored).
 */
export const motion = {
  roadPreviewMs: 140,
  snapAttachMs: 200,
  buttonMs: 90,
  /** --motion-button-release (chewy) */
  buttonReleaseMs: 150,
  hudHoverMs: 100,
  hudSelectMs: 120,
  emptyHintInMs: 320,
  emptyHintPulseMs: 900,
  emptyHintPulsePeriodMs: 1800,
  emptyHintOutMs: 180,
  undoFadeMs: 160,
  redoFadeMs: 160,
  denyPulseMs: 180,
  /** Snap fail (B): shorter than general deny-pulse. */
  snapDenyMs: 140,
  snapDenySettleMs: 120,
  /** ~2px nudge in world units at default frustum (refined in roads). */
  snapDenyNudgePx: 2,
  zoomHalfLifeMs: 110,
  carFollowHalfLifeMs: 90,
  previewHalfLifeMs: 70,
  /** --motion-place-house / tree / surface (design B · B implements). */
  placeHouseMs: 200,
  placeTreeMs: 180,
  placeSurfaceMs: 160,
  placeHouseFrom: 0.85,
  placeHousePeak: 1.05,
  placeTreeFrom: 0.8,
  placeTreePeak: 1.04,
  /** Save slot 1 (design B). */
  saveMenuMs: 120,
  saveFlashMs: 160,
  loadFadeMs: 160,
  toastFailHoldMs: 1800,
  toastFailOutMs: 120,
  reduceCapMs: 80,
  reduceOffMs: 0,
  easeOut: (t) => {
    const u = Math.min(1, Math.max(0, t));
    return 1 - Math.pow(1 - u, 2.7);
  },
  carSpeed: 0.48,
};

/** Focus ring + deny (design-tokens.md) — HUD / invalid stroke. */
export const focus = {
  ringWidth: 1,
  ringOffset: 2,
  ringColor: tokens.accent,
};
export const deny = {
  feedback: "accent-pulse",
  color: null,
};

/**
 * Perf budget (design-tokens.md «성능 예산»).
 * Over soft caps → stop spawning that kind (don't add postfx).
 */
export const budget = {
  carMax: 40,
  houseSoft: 200,
  treeSoft: 120,
  shadowLayers: 1,
  pointLights: 0,
  particles: 0,
  postfx: false,
  targetFps: 60,
};

/**
 * Soft shadows — design-tokens «그림자 · shadow vs edge».
 * --shadow-dir 225deg · --shadow-len 0.08L · under-edge · layers 1 · locked.
 */
export const shadow = {
  dirDeg: 225,
  /** × CELL_L */
  len: 0.08,
  underEdge: true,
  locked: true,
  /** rgba(26, 43, 60, 0.12) */
  color: 0x1a2b3c,
  opacity: 0.12,
  layers: 1,
};

/**
 * Car visibility — design-tokens «차 스폰 가시성 vs 도로 대비».
 * --car-outline off · min/max screen px · occluded-by-building hide-or-despawn.
 */
export const carVis = {
  outline: false,
  minScreenPx: 3,
  maxScreenPx: 12,
  /** hide-or-despawn → despawn when building fully occludes */
  occludedByBuilding: "despawn",
  contrastLocked: true,
  onRoadContrast: "ok-default",
  spawnLayer: "road-only",
};

/** Hint copy (design B) — one line at a time. */
export const copy = {
  emptyHint: "드래그해서 도로를 그어요",
  cameraHint: "휠로 확대·축소, 우클릭으로 이동",
};

/** --undo-stack-max */
export const UNDO_STACK_MAX = 50;

/**
 * Local save slot 1 — design-tokens «로컬 저장 슬롯 1».
 * autosave off · export none · load-unsaved replace.
 */
export const saveSlot = {
  slots: 1,
  key: "bluecity.slot1",
  rowH: 36,
  copySave: "저장",
  copyLoad: "불러오기",
  copyEmpty: "저장된 도시 없음",
  copySaveOk: "저장됨",
  copyLoadOk: "불러옴",
  copyOverwrite: "다시 누르면 덮어씀",
  copySaveFail: "저장하지 못했어요",
  copyLoadFail: "불러오지 못했어요",
};

/** Pick a building face color by mix weights. */
export function pickBuildingColor() {
  const r = Math.random();
  if (r < buildingMix.base) return tokens.building;
  if (r < buildingMix.base + buildingMix.pointA) return tokens.buildingPointA;
  return tokens.buildingPointB;
}
