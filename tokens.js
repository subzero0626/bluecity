/**
 * From docs/design-tokens.md (read-only store copy).
 * Hex → Three.js 0xRRGGBB.
 * Size ratios: road / house / car vs cell L (B #33).
 * Density / point colors / park·water (A density).
 * Road edge·cap·seam (design A); pan clamp (B).
 * Note: --pan-inertia token is false; #32 coast inertia stays by product choice.
 */
/*
 * R1 palette (design-a) — BRIEF 6장 색 체계.
 * 명도 계층(밝은 → 어두운): road > ground > park > water/건물 > tree > roadEdge > roof/car/ink.
 * 파랑은 UI(accent·ink)와 건물 포인트 1색에만. 빨강 계열 경고(deny)는 불가 표시 전용.
 */
export const tokens = {
  /** 땅: 채도 낮은 따뜻한 모래 회녹 — 순백(빈 문서) 대신 "흙바닥" */
  bg: 0xe4dfcf,
  ground: 0xe4dfcf,
  /** 도로: 땅보다 확실히 밝은 따뜻한 회백 + 진한 웜그레이 테두리 */
  road: 0xfaf7f0,
  roadEdge: 0x8f8676,
  /** = buildingPalette 파랑 (cars.js 두 번째 차색으로도 쓰임) */
  building: 0x4a7bd6,
  /** 레거시 이름 유지 — 팔레트의 코랄 / 노랑 */
  buildingPointA: 0xef8466,
  buildingPointB: 0xf2be45,
  /** 집 지붕: 짙은 중립 1색 (몸체 색과 경쟁하지 않게) */
  roof: 0x4b4a52,
  car: 0x233a6e,
  carAlt: 0xe3a83a,
  carWhite: 0xffffff,
  /** UI 전용 파랑 / 남색 */
  accent: 0x1e6fff,
  ink: 0x14284b,
  shadow: 0xc9c1ad,
  /** 녹지: 짙은 녹 / 연둣빛 녹 2종 + 갈색 줄기 */
  tree: 0x4f8f55,
  treeAlt: 0x79a95a,
  trunk: 0x7d5f45,
  /** 물: 청록~하늘 */
  water: 0x6fc0cc,
  park: 0xb5d08f,
  /** 경고: 불가 미리보기·이유 표시 전용. 건물 벽돌 빨강(#c24a3a)보다 밝고 선명 */
  deny: 0xf0243f,
};

/**
 * 건물 몸체 팔레트 (BRIEF 6장: 노랑·코랄·빨강·파랑 + 크림).
 * 순서 = 노랑, 코랄, 벽돌 빨강, 파랑, 크림.
 */
export const buildingPalette = [
  0xf2be45, // yellow
  0xef8466, // coral
  0xc24a3a, // brick red
  0x4a7bd6, // blue (= tokens.building)
  0xf3eddd, // cream
];

/**
 * Mix for building face colors (design A).
 * weights: buildingPalette 순서와 1:1 (합 1). 빨강·파랑은 조금 적게 — 한 화면 경쟁 방지.
 * runMax: 같은 색 연속 ≤ 2. base/pointA/pointB는 레거시 키(호환용, 미사용).
 */
export const buildingMix = {
  weights: [0.24, 0.24, 0.14, 0.16, 0.22],
  base: 0.7,
  pointA: 0.18,
  pointB: 0.12,
  runMax: 2,
};

/** Streak state for adjacent re-roll (same palette index ≤ runMax). */
let _mixLastKey = -1;
let _mixRun = 0;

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
/** --attach-hit-pad 0.2L — end/edge join snap radius */
export const ATTACH_HIT_PAD = CELL_L * 0.2;
export const CONNECT_RADIUS = ATTACH_HIT_PAD;

/**
 * Hit pads (design-tokens «히트 영역 · 패딩»).
 * Road/building pads are world units; HUD pad is CSS px.
 */
export const hit = {
  roadPad: CELL_L * 0.15,
  buildingPad: CELL_L * 0.08,
  hudPaddingPx: 10,
  gapMinPx: 8,
};
/** Visual half-width + --hit-road-pad — pick radius to ribbon centerline. */
export const ROAD_HIT_RADIUS = ROAD_WIDTH * 0.5 + hit.roadPad;
/** Footprint half + --hit-building-pad. */
export const BUILDING_HIT_RADIUS = HOUSE_FOOTPRINT * 0.5 + hit.buildingPad;

/** Cursor CSS names (values live in styles.css). */
export const cursors = {
  draw: "crosshair",
  drawActive: "crosshair",
  pan: "grab",
  panActive: "grabbing",
  deny: "not-allowed",
  erase: "not-allowed",
  select: "default",
  hud: "pointer",
};

/**
 * Shortcuts / pointer (design-tokens «IME · 단축 · blur»).
 * Values mirrored in styles.css for docs parity.
 */
export const shortcuts = {
  imeBlock: true,
  when: "map-no-text-focus",
  imeKeys: "all-game",
  focusExempt: "none",
  keyRepeat: "ignore",
  ignoreCaps: true,
  help: "off",
  blurClearsSpace: true,
  captureDraw: true,
};

/**
 * World z-order (design-tokens «레이어 z-order» — locked).
 * bg0 · park/water1 · road2 · house/tree3 · car4 · select5 · preview6 · overlay7
 */
export const zWorld = {
  locked: true,
  bg: 0,
  surface: 1,
  park: 1,
  water: 1,
  road: 2,
  building: 3,
  house: 3,
  tree: 3,
  car: 4,
  select: 5,
  preview: 6,
  overlay: 7,
  previewAboveWorld: true,
  previewAboveCars: true,
  previewAboveSelect: true,
  commitReplacesPreview: "instant",
};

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
export const ZOOM_MAX = 32;
export const ZOOM_WHEEL_STEP = 0.0018;
/** --zoom-pivot: cursor — wheel zooms about world under pointer */
export const ZOOM_PIVOT = "cursor";
/** --zoom-multitouch: false — wheel only */
export const ZOOM_MULTITOUCH = false;
/** --zoom-double-click: off — no dblclick/dbltap zoom or reset */
export const ZOOM_DOUBLE_CLICK = "off";
/** --zoom-click: off */
export const ZOOM_CLICK = "off";
/** --draw-input: pointer — roads only via pointer stroke */
export const DRAW_INPUT = "pointer";
/** --draw-keyboard-assist: none */
export const DRAW_KEYBOARD_ASSIST = "none";

/**
 * Esc / focus (design-tokens «Esc 우선순위 · 포커스 트랩»).
 * --esc-order-with-toast: toast > save-menu > selection > tool
 */
export const focusTrap = false;
export const esc = {
  order: ["toast", "save-menu", "selection", "tool"],
  orderWithToast: "toast > save-menu > selection > tool",
  defaultTool: "select",
  bubblesToBrowser: false,
};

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
  buttonReleaseMs: 120,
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
  /** R1: 불가 = 제한된 경고색(tokens.deny). 파랑 펄스 폐지. */
  feedback: "deny-color",
  color: tokens.deny,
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

/** Hint copy (design B) — one line at a time. */
export const copy = {
  emptyHint: "어디서든 드래그해서 도로를 그어요",
  cameraHint: "휠로 확대·축소, 우클릭으로 이동",
  /** 불가 이유 한 줄 (toast-fail) */
  denyOverlap: "기존 도로와 너무 겹쳐요",
  denyTooLong: "한 번에 그을 수 있는 최대 길이예요",
};

/**
 * Road drawing rules (R1 plan 4-2). 각도는 도, 길이는 월드 단위.
 */
export const roadDraw = {
  assistStepDeg: 45,
  assistMagnetDeg: 6,
  minLen: CELL_L * 0.5,
  maxLen: CELL_L * 10,
  snapRadius: CELL_L * 0.35,
  parallelRejectDeg: 8,
};

/** House silhouettes (× CELL_L). gable = 단층 박공, flat = 넓고 낮은 평지붕. */
export const houseVariants = {
  gable: { w: 0.45, d: 0.35, h: 0.35, roofH: 0.15 },
  flat: { w: 0.6, d: 0.42, h: 0.28, roofH: 0.04 },
};

/**
 * Pick building body color from buildingPalette (weighted by buildingMix.weights).
 * Same color may not run longer than buildingMix.runMax (2) in a row.
 * Signature unchanged: () → 0xRRGGBB. Roof uses tokens.roof (R1).
 */
export function pickBuildingColor() {
  const pal = buildingPalette;
  const w = buildingMix.weights;
  let total = 0;
  for (let i = 0; i < pal.length; i++) {
    if (i === _mixLastKey && _mixRun >= buildingMix.runMax) continue;
    total += w[i] ?? 0;
  }
  let r = Math.random() * total;
  let idx = -1;
  for (let i = 0; i < pal.length; i++) {
    if (i === _mixLastKey && _mixRun >= buildingMix.runMax) continue;
    idx = i;
    r -= w[i] ?? 0;
    if (r < 0) break;
  }
  if (idx < 0) idx = 0;
  if (idx === _mixLastKey) _mixRun += 1;
  else {
    _mixLastKey = idx;
    _mixRun = 1;
  }
  return pal[idx];
}

/** Call when wiping the city (load/clear) so streaks don't leak across maps. */
export function resetBuildingMixRun() {
  _mixLastKey = -1;
  _mixRun = 0;
}
