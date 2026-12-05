import * as THREE from "three";
import { setupSoftShadows } from "./shadows.js";
import { CarSystem } from "./cars.js";
import { StrokeHistory } from "./history.js";
import { mapMat } from "./materials.js";
import { damp, motionMs } from "./motion.js";
import { fadeOpacity } from "./fade.js";
import { createCursorController } from "./cursors.js";
import { createPanController } from "./pan-camera.js";
import { PropPlacer } from "./props.js";
import { RoadNetwork } from "./roads.js";
import { createEscController } from "./esc.js";
import { createShortcutGate } from "./shortcuts.js";
import { GridOverlay } from "./grid.js";
import { cellPointsNear, isCommittable, resolveStrokeStart, snapStroke } from "./snap.js";
import * as T from "./tokens.js";
import {
  CAMERA_FRUSTUM,
  CELL_L,
  PAN_CLAMP_EMPTY_HALF,
  PAN_CLAMP_KEEP_FRAC,
  ZOOM_MAX,
  ZOOM_MIN,
  copy,
  esc as escTokens,
  motion,
  resetBuildingMixRun,
  tokens,
} from "./tokens.js";
import { orderBg } from "./z-order.js";
import { RoadEconomy, toast } from "./economy.js";
import { BALANCE } from "./balance.js";

const canvas = document.getElementById("game");
/** 모바일(터치) 여부 — wireHints() 보다 먼저 선언돼야 함 */
const IS_COARSE = window.matchMedia?.("(pointer: coarse)").matches ?? false;
const COPY_CAMERA_TOUCH = "두 손가락으로 확대·축소, 빈 곳을 끌어 이동";
const renderer = new THREE.WebGLRenderer({ canvas, antialias: true, stencil: true }); // stencil: 미리보기 겹침 진해짐 방지
renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
renderer.setClearColor(tokens.bg, 1);
renderer.outputColorSpace = THREE.SRGBColorSpace;

const scene = new THREE.Scene();
scene.background = new THREE.Color(tokens.bg);

let frustum = CAMERA_FRUSTUM;
let frustumTarget = CAMERA_FRUSTUM;
/** --zoom-pivot: cursor — keep this world point under the wheel NDC while frustum damps */
let zoomPivot = null;
const camera = new THREE.OrthographicCamera(
  -frustum,
  frustum,
  frustum,
  -frustum,
  0.1,
  1000
);
const lookAt = new THREE.Vector3(0, 0, 0);
// 직교 카메라라 거리는 화면에 영향 없음. 가까우면 줌아웃 시 화면 아래쪽이 near 평면에 잘려
// 하얗게 비어 보였음 → 충분히 멀리 둔다.
const camOffset = new THREE.Vector3(14, 17, 14).multiplyScalar(5);
camera.position.copy(lookAt).add(camOffset);
camera.lookAt(lookAt);

const ambient = new THREE.AmbientLight(0xffffff, 1.0);
const sun = new THREE.DirectionalLight(0xffffff, 0.22);
sun.position.set(8, 16, 6);
scene.add(ambient, sun);
// 2026-12-03: 부드러운 그림자 (shadows.js)
const updateShadows = setupSoftShadows(renderer, scene, sun);

const ground = new THREE.Mesh(
  new THREE.PlaneGeometry(200, 200),
  mapMat(tokens.ground)
);
ground.rotation.x = -Math.PI / 2;
orderBg(ground);
scene.add(ground);

const roads = new RoadNetwork(scene);
const grid = new GridOverlay(scene);
const ZOOM_FACTOR = T.ZOOM_WHEEL_FACTOR ?? 1.12;
const cars = new CarSystem(scene);
const props = new THREE.Group();
scene.add(props);
const placer = new PropPlacer(props, () => roads.segments);

const emptyHint = document.getElementById("empty-hint");
const cameraHint = document.getElementById("camera-hint");
const denyFlash = document.getElementById("deny-flash");
const CAMERA_HINT_KEY = "bluecity-camera-hint-seen";
let cameraHintArmed = false;
wireHints();
// R1: #hud-menu hidden this round (R2 brings it back with real actions).
wireHistoryKeys();

// R4: 도로 시간 충전·방치 효율·저장
const economy = new RoadEconomy();
const MAP_KEY = "bluecity-map-v1";
let replaying = false;
const copyNoStock = () =>
  `도로가 없어요 · 다음 1칸까지 ${fmtSec(economy.secToNext)}`;
const copyStockLeft = () => `도로가 ${economy.count}칸 남았어요`;
function fmtSec(sec) {
  const m = Math.floor(sec / 60);
  const r = sec % 60;
  return m > 0 ? `${m}분 ${String(r).padStart(2, "0")}초` : `${r}초`;
}

const history = new StrokeHistory({
  roads,
  cars,
  propsGroup: props,
  placer,
  onUndone: (entry) => {
    // 지우기 되돌리기 = 지운 도로가 돌아옴 → 칸을 다시 씀
    if (entry.erase) economy.spend(entry.erase.cells);
    else economy.refund(entry.seg?.cells || 0);
    saveMap();
  },
  onRedone: (entry) => {
    if (entry.erase) economy.refund(entry.erase.cells);
    else economy.spend(entry.seg?.cells || 0);
    saveMap();
  },
  canUndo: (entry) => {
    const n = entry.erase?.cells || 0;
    if (economy.canSpend(n)) return true;
    showFailToast(`되살리려면 도로 ${n}칸이 필요해요`);
    return false;
  },
  canRedo: (entry) => {
    const n = entry.seg?.cells || 0;
    if (economy.canSpend(n)) return true;
    showFailToast(`되돌리려면 도로 ${n}칸이 필요해요`);
    return false;
  },
  onEmptyChange: (empty) => {
    if (empty) {
      resetBuildingMixRun();
      hideCameraHint(true);
      showEmptyHint();
    } else {
      hideEmptyHint();
    }
  },
});

// Backlog 12: start empty — no seed road so hint can show. (R4: 저장된 도시가 있으면 복원)
if (!restoreMap()) showEmptyHint();

const pointer = new THREE.Vector2();
const raycaster = new THREE.Raycaster();
const hitPlane = new THREE.Plane(new THREE.Vector3(0, 1, 0), 0);
const hitPoint = new THREE.Vector3();

let drawing = false;
/** R4: 꺾이는 획 — 한 번 드래그 안에서 방향을 바꾸면 앞 조각을 확정하고 이어 그린다. */
let strokeUsed = 0; // 이번 드래그에서 앞 조각들이 쓴 칸 (아직 안 지어짐)
/** 꺾인 앞 조각들: 손을 뗄 때 한꺼번에 짓는다 */
let lockedPieces = [];
let strokeGroup = 0; // 같은 드래그의 조각들 = 같은 group (되돌리기 한 번에 함께)
let strokeWasEmpty = false;
let groupSeq = Date.now() % 1e9;
/** 이번 조각에 쓸 수 있는 칸: 남은 도로 & 한 획 한도(6칸) 중 작은 쪽 */
function remainingCells() {
  // 2026-12-03 사용자: 한 획 최대 3칸 + 남은 도로 칸 중 작은 쪽
  return Math.max(0, Math.min(STROKE_MAX, economy.count) - strokeUsed);
}
const STROKE_MAX = BALANCE.road.strokeMax ?? 3;
/**
 * 한 획 게이지: 원을 STROKE_MAX 조각으로 나눠, 칸을 그을수록 조각이 차오른다.
 * 숫자·글자·배경 없음 (2026-12-03 사용자). used = 이번 획에 쓴 칸.
 */
const GAUGE_R = 11;
const GAUGE_C = 2 * Math.PI * GAUGE_R;
const GAUGE_GAP = 8; // 조각 사이 틈 (px, 둥근 끝 4.5 포함 → 실제 틈 ≈3.5)
function renderStrokeGauge(used) {
  if (!countEl) return;
  const seg = GAUGE_C / STROKE_MAX - GAUGE_GAP;
  if (!countEl.querySelector("svg")) {
    const NS = "http://www.w3.org/2000/svg";
    const svg = document.createElementNS(NS, "svg");
    svg.setAttribute("viewBox", "0 0 30 30");
    for (let i = 0; i < STROKE_MAX; i++) {
      const rot = -90 + (360 / STROKE_MAX) * i + (GAUGE_GAP / 2 / GAUGE_C) * 360;
      for (const cls of ["track", "fill"]) {
        const c = document.createElementNS(NS, "circle");
        c.setAttribute("cx", "15");
        c.setAttribute("cy", "15");
        c.setAttribute("r", String(GAUGE_R));
        c.setAttribute("class", cls);
        c.setAttribute("transform", `rotate(${rot} 15 15)`);
        c.style.strokeDasharray = `${seg} ${GAUGE_C}`;
        c.dataset.i = String(i);
        svg.appendChild(c);
      }
    }
    countEl.textContent = "";
    countEl.appendChild(svg);
  }
  const usable = Math.min(STROKE_MAX, economy.count);
  for (const c of countEl.querySelectorAll("circle")) {
    const i = +c.dataset.i;
    const off = i >= usable; // 남은 도로가 모자라 못 쓰는 조각은 안 보임
    if (c.classList.contains("track")) {
      c.style.opacity = off ? "0" : "1";
    } else {
      const on = i < used && !off;
      // 차오르기: 빈 조각(길이 0) → 꽉 찬 조각
      c.style.strokeDasharray = `${on ? seg : 0.01} ${GAUGE_C}`;
      c.style.opacity = on ? "1" : "0"; // 길이 0이어도 둥근 끝이 점으로 남지 않게
    }
  }
}

/** 실제 도로 + 이번 획의 앞 조각들 (겹침·교차·격자 판정용) */
function strokeSegs() {
  if (!lockedPieces.length) return roads.segments;
  return roads.segments.concat(
    lockedPieces.map((p) => ({
      start: p.start,
      end: p.end,
      angle: Math.atan2(p.end.z - p.start.z, p.end.x - p.start.x),
      length: Math.hypot(p.end.x - p.start.x, p.end.z - p.start.z),
      cells: p.cells,
    }))
  );
}
/** 한도 초과 이유: 획 한도면 true, 남은 도로 부족이면 false */

let start = null;
/** resolveStrokeStart() result for the active stroke. */
let startInfo = null;
let lastSnapped = null;
/** Last pointer world point while drawing (Shift re-evaluates preview). */
let lastPointerWorld = null;
let lastStatus = "ok";

/** R1 A5: fail reasons (copy tokens, code fallbacks while design lands). */
const COPY_OVERLAP = T.copy?.denyOverlap ?? "기존 도로와 너무 겹쳐요";
const COPY_OFF_GRID = T.copy?.denyOffGrid ?? "칸 점이 아닌 곳에서는 교차할 수 없어요";
const COPY_AFTER_FIRST = T.copy?.hintAfterFirst ?? "이제 도로 위의 점에서 이어 그어요";
const TOAST_MS = 1500;
const TOAST_OUT_MS = T.motion?.toastOutMs ?? 200;
const countEl = document.getElementById("draw-count");
let lastClient = { x: 0, y: 0 };
let wheelAcc = 0;
const toastEl = document.getElementById("toast-fail");
let toastTimer = 0;
let toastHideTimer = 0;
/** Space+drag pan — cursor-space-hides-draw; pan-while-drawing false. */
let spaceDown = false;
let hudHover = false;
/** Active map tool — Esc falls back to --esc-default-tool (select). */
let activeTool = "draw";
/** Selected segment ids/refs (outline). Esc clears before tool step. */
let selection = null;
/** Fail toast / deny flash treated as toast for Esc order. */
let toastUntil = 0;

/** 화면 반폭/반높이(월드). 세로 화면(폰)에서는 짧은 쪽(가로)에 frustum 을 맞춰 너무 확대돼 보이지 않게 */
function viewHalves() {
  const a = window.innerWidth / Math.max(1, window.innerHeight);
  return a >= 1 ? { x: frustum * a, y: frustum } : { x: frustum, y: frustum / a };
}

function applyFrustum() {
  const v = viewHalves();
  camera.left = -v.x;
  camera.right = v.x;
  camera.top = v.y;
  camera.bottom = -v.y;
  camera.updateProjectionMatrix();
  // 2px nudge → world (ortho: worldPerPx = 2*halfHeight / height)
  roads.setPixelScale((2 * v.y) / Math.max(1, window.innerHeight));
}

function resize() {
  renderer.setSize(window.innerWidth, window.innerHeight, false);
  applyFrustum();
}
window.addEventListener("resize", resize);
resize();

canvas.addEventListener(
  "wheel",
  (e) => {
    e.preventDefault();
    // Tick based: mouse notch = 1 tick; trackpad accumulates 100 per tick.
    let ticks;
    if (e.deltaMode === 1 || Math.abs(e.deltaY) >= 50) {
      ticks = Math.sign(e.deltaY);
    } else {
      wheelAcc += e.deltaY;
      ticks = Math.trunc(wheelAcc / 100);
      wheelAcc -= ticks * 100;
    }
    if (!ticks) return;
    const next = Math.min(
      ZOOM_MAX,
      Math.max(ZOOM_MIN, frustumTarget * Math.pow(ZOOM_FACTOR, ticks))
    );
    if (next === frustumTarget) return;
    const under = worldFromEvent(e);
    if (under) {
      const rect = canvas.getBoundingClientRect();
      zoomPivot = {
        x: under.x,
        z: under.z,
        ndcX: ((e.clientX - rect.left) / rect.width) * 2 - 1,
        ndcY: -((e.clientY - rect.top) / rect.height) * 2 + 1,
      };
    } else {
      zoomPivot = null;
    }
    frustumTarget = next;
    dismissCameraHint("wheel");
  },
  { passive: false }
);

function worldFromEvent(e) {
  const rect = canvas.getBoundingClientRect();
  pointer.x = ((e.clientX - rect.left) / rect.width) * 2 - 1;
  pointer.y = -((e.clientY - rect.top) / rect.height) * 2 + 1;
  return worldFromNdc(pointer.x, pointer.y);
}

function worldFromNdc(ndcX, ndcY) {
  pointer.x = ndcX;
  pointer.y = ndcY;
  raycaster.setFromCamera(pointer, camera);
  if (raycaster.ray.intersectPlane(hitPlane, hitPoint)) {
    return { x: hitPoint.x, z: hitPoint.z };
  }
  return null;
}

/** Hold --zoom-pivot world under the same NDC while ortho frustum changes. */
function applyZoomPivot() {
  if (!zoomPivot) return;
  const under = worldFromNdc(zoomPivot.ndcX, zoomPivot.ndcY);
  if (!under) return;
  const dx = zoomPivot.x - under.x;
  const dz = zoomPivot.z - under.z;
  if (Math.abs(dx) < 1e-9 && Math.abs(dz) < 1e-9) return;
  lookAt.x += dx;
  lookAt.z += dz;
  applyLookAt();
  // R1 A6: no hard clamp here — pan.update() eases back into bounds.
}

function applyLookAt() {
  camera.position.set(
    lookAt.x + camOffset.x,
    lookAt.y + camOffset.y,
    lookAt.z + camOffset.z
  );
  camera.lookAt(lookAt);
}

function translateCameraXZ(dx, dz) {
  lookAt.x += dx;
  lookAt.z += dz;
  shiftZoomPivot(dx, dz);
  applyLookAt();
}

/**
 * 화면을 끌어 옮기면 확대 고정점(zoomPivot)도 같이 옮긴다.
 * 안 그러면 확대·축소가 끝나 가는 동안 applyZoomPivot 이 옮긴 화면을 되돌려 '걸리는' 느낌이 났다.
 */
function shiftZoomPivot(dx, dz) {
  if (!zoomPivot) return;
  zoomPivot.x += dx;
  zoomPivot.z += dz;
}

/**
 * Frustum-aware look-at clamp: view must keep overlapping content.
 * Iso lookAt is the ground hit at screen center — pad must stay < viewHalf.
 */
function panBounds() {
  let minX = Infinity;
  let maxX = -Infinity;
  let minZ = Infinity;
  let maxZ = -Infinity;
  let any = false;
  for (const seg of roads.segments) {
    for (const p of [seg.start, seg.end]) {
      any = true;
      minX = Math.min(minX, p.x);
      maxX = Math.max(maxX, p.x);
      minZ = Math.min(minZ, p.z);
      maxZ = Math.max(maxZ, p.z);
    }
  }
  props.traverse((obj) => {
    if (obj === props || obj.parent !== props) return;
    any = true;
    const r = obj.userData?.radius || CELL_L * 0.2;
    minX = Math.min(minX, obj.position.x - r);
    maxX = Math.max(maxX, obj.position.x + r);
    minZ = Math.min(minZ, obj.position.z - r);
    maxZ = Math.max(maxZ, obj.position.z + r);
  });
  if (!any) {
    const h = PAN_CLAMP_EMPTY_HALF;
    return { minX: -h, maxX: h, minZ: -h, maxZ: h };
  }

  const { x: viewHalfX, y: viewHalfZ } = viewHalves();
  const keepX = viewHalfX * PAN_CLAMP_KEEP_FRAC;
  const keepZ = viewHalfZ * PAN_CLAMP_KEEP_FRAC;

  let loX = minX - viewHalfX + keepX;
  let hiX = maxX + viewHalfX - keepX;
  let loZ = minZ - viewHalfZ + keepZ;
  let hiZ = maxZ + viewHalfZ - keepZ;
  // Tiny map: pin lookAt to content center so flick cannot empty the view.
  if (loX > hiX) {
    const cx = (minX + maxX) / 2;
    loX = hiX = cx;
  }
  if (loZ > hiZ) {
    const cz = (minZ + maxZ) / 2;
    loZ = hiZ = cz;
  }
  return { minX: loX, maxX: hiX, minZ: loZ, maxZ: hiZ };
}

/**
 * 화면 기준 경계 (2026-12-05): 카메라가 비스듬해서 월드 X/Z 상자로 막으면
 * 대각선 방향으로는 도시가 화면 밖으로 완전히 나갈 수 있었다(빈 화면 → 설치도 못 함).
 * 화면 가로(u)·깊이(w) 축으로 도시 범위를 재고, 그 안에서만 중심을 움직이게 한다.
 */
/**
 * 화면 가운데에서 이 거리(화면 반폭·반높이 = 1) 안에 도로나 건물이 늘 하나는 있다.
 * 사각형 경계는 L자·대각선 도시에서 빈 곳까지 허용해 화면이 비었다.
 */
const PAN_VIEW_REACH = 0.55;

function screenAxes() {
  const len = Math.hypot(camOffset.x, camOffset.z) || 1;
  const fx = -camOffset.x / len;
  const fz = -camOffset.z / len;
  const sinE = camOffset.y / camOffset.length();
  return { rx: -fz, rz: fx, fx, fz, sinE };
}

function clampToView(x, z) {
  const A = screenAxes();
  const { x: halfU, y: halfV } = viewHalves();
  const halfW = halfV / Math.max(0.2, A.sinE); // 바닥 깊이는 화면에서 sinE 만큼 짧아 보인다
  // 화면 비율로 맞춘 좌표: (a, b) 가 ±1 이면 화면 가장자리
  const toA = (px, pz) => (px * A.rx + pz * A.rz) / halfU;
  const toB = (px, pz) => (px * A.fx + pz * A.fz) / halfW;
  const ca = toA(x, z);
  const cb = toB(x, z);
  let best = Infinity;
  let qa = 0;
  let qb = 0;
  const consider = (pa, pb) => {
    const d = (pa - ca) ** 2 + (pb - cb) ** 2;
    if (d < best) {
      best = d;
      qa = pa;
      qb = pb;
    }
  };
  for (const seg of roads.segments) {
    const a1 = toA(seg.start.x, seg.start.z);
    const b1 = toB(seg.start.x, seg.start.z);
    const a2 = toA(seg.end.x, seg.end.z);
    const b2 = toB(seg.end.x, seg.end.z);
    const da = a2 - a1;
    const db = b2 - b1;
    const L = da * da + db * db;
    const t = L > 0 ? Math.min(1, Math.max(0, ((ca - a1) * da + (cb - b1) * db) / L)) : 0;
    consider(a1 + da * t, b1 + db * t);
  }
  props.traverse((obj) => {
    if (obj === props || obj.parent !== props) return;
    consider(toA(obj.position.x, obj.position.z), toB(obj.position.x, obj.position.z));
  });
  if (best === Infinity) {
    const h = PAN_CLAMP_EMPTY_HALF;
    return { x: Math.min(h, Math.max(-h, x)), z: Math.min(h, Math.max(-h, z)) };
  }
  const d = Math.sqrt(best);
  // 안쪽이면 받은 값을 그대로 (되돌리기 반올림 오차로 '걸림'·관성 끊김이 생기지 않게)
  if (d <= PAN_VIEW_REACH) return { x, z };
  const k = PAN_VIEW_REACH / d;
  const na = (qa + (ca - qa) * k) * halfU;
  const nb = (qb + (cb - qb) * k) * halfW;
  // u·w → x·z (두 축은 서로 수직인 단위 벡터)
  return { x: na * A.rx + nb * A.fx, z: na * A.rz + nb * A.fz };
}

const pan = createPanController({
  worldFromEvent,
  translateXZ: translateCameraXZ,
  getBounds: panBounds,
  clampPoint: clampToView,
  getLookAt: () => ({ x: lookAt.x, z: lookAt.z }),
  setLookAt: (x, z) => {
    shiftZoomPivot(x - lookAt.x, z - lookAt.z);
    lookAt.x = x;
    lookAt.z = z;
    applyLookAt();
  },
  spaceHeld: () => spaceDown && !drawing,
  isSuspended: () => drawing || gesture != null,
});

/* ───── 모바일 터치: 두 손가락 = 확대·축소+이동, 한 손가락(도로 점 밖) = 이동 ───── */
/** pointerId → client 좌표 (touch 만) */
const touches = new Map();
/** { anchor: world, d0, f0, tap, x0, y0 } — 손가락 아래 월드 점을 고정하는 방식 */
let gesture = null;

function worldFromClient(cx, cy) {
  const rect = canvas.getBoundingClientRect();
  return worldFromNdc(
    ((cx - rect.left) / rect.width) * 2 - 1,
    -((cy - rect.top) / rect.height) * 2 + 1
  );
}

function touchCentroid() {
  let x = 0;
  let y = 0;
  for (const p of touches.values()) {
    x += p.x;
    y += p.y;
  }
  const n = Math.max(1, touches.size);
  return { x: x / n, y: y / n };
}

function touchDist() {
  const [a, b] = [...touches.values()];
  return a && b ? Math.hypot(a.x - b.x, a.y - b.y) : 0;
}

function beginGesture(tap = false) {
  const c = touchCentroid();
  gesture = {
    anchor: worldFromClient(c.x, c.y),
    d0: touchDist(),
    f0: frustum,
    tap,
    x0: c.x,
    y0: c.y,
  };
  frustumTarget = frustum;
  zoomPivot = null;
  document.body.classList.add("is-gesture");
}

function updateGesture() {
  if (!gesture || !gesture.anchor) return;
  const c = touchCentroid();
  if (gesture.tap && Math.hypot(c.x - gesture.x0, c.y - gesture.y0) > 8) gesture.tap = false;
  if (touches.size >= 2 && gesture.d0 > 0) {
    const d = touchDist();
    if (d > 0) {
      frustum = frustumTarget = Math.min(ZOOM_MAX, Math.max(ZOOM_MIN, (gesture.f0 * gesture.d0) / d));
      applyFrustum();
    }
  }
  const w = worldFromClient(c.x, c.y);
  if (!w) return;
  lookAt.x += gesture.anchor.x - w.x;
  lookAt.z += gesture.anchor.z - w.z;
  applyLookAt();
  if (!gesture.tap) dismissCameraHint();
}

function endGesture() {
  gesture = null;
  document.body.classList.remove("is-gesture");
}

const cursors = createCursorController({
  target: canvas,
  getState: () => ({
    hud: hudHover,
    deny: false,
    pan: spaceDown && !drawing,
    panActive: pan.active || gesture != null,
    drawing,
    tool: activeTool,
  }),
});
cursors.refresh();

canvas.addEventListener("contextmenu", (e) => e.preventDefault());
// --zoom-double-click: off · --select-double-click: off — no zoom/reset/select special
canvas.addEventListener("dblclick", (e) => {
  e.preventDefault();
});
// --pointer-middle-autoscroll: prevent (middle = pan)
canvas.addEventListener(
  "mousedown",
  (e) => {
    if (e.button === 1) e.preventDefault();
  },
  { capture: true }
);

canvas.addEventListener("pointerdown", (e) => {
  if (e.pointerType === "touch") {
    touches.set(e.pointerId, { x: e.clientX, y: e.clientY });
    try {
      canvas.setPointerCapture(e.pointerId);
    } catch {
      /* 합성 이벤트 등 — 캡처 없이 진행 */
    }
    if (touches.size >= 2) {
      cancelEraseRect();
      // 그리던 획은 취소(커밋 없음) → 핀치로 전환
      if (drawing) {
        drawing = false;
        endStroke();
      }
      beginGesture(false);
      return;
    }
    if (gesture) return;
  }
  if (e.pointerType === "mouse" && (e.button === 1 || e.button === 2)) endMouseGesture(e.pointerId);
  if (pan.onPointerDown(e)) {
    try {
      canvas.setPointerCapture(e.pointerId);
    } catch {
      /* ignore */
    }
    if (e.button === 2) dismissCameraHint("pan-right");
    roads.setAttachMarkers([]);
    cursors.refresh();
    return;
  }
  if (editMode) {
    // 수정 모드: 왼쪽(한 손가락) 드래그 = 지울 영역 사각형. 도로 그리기는 안 함.
    if (e.button === 0) beginEraseRect(e);
    return;
  }
  if (e.button !== 0) return;
  // --draw-input: pointer · only draw tool paints roads
  if (activeTool !== "draw") return;
  const p = worldFromEvent(e);
  if (!p) return;
  // R2: first road free; later roads only from a cell point of an existing road.
  startInfo = resolveStrokeStart(p, roads.segments);
  if (!startInfo.start) {
    startInfo = null;
    // 도로 점 밖을 끌면 화면 이동(마우스·터치 공통). 그냥 클릭/탭이면 이유 안내.
    touches.set(e.pointerId, { x: e.clientX, y: e.clientY });
    try {
      canvas.setPointerCapture(e.pointerId);
    } catch {
      /* ignore */
    }
    beginGesture(true);
    return;
  }
  if (economy.count < 1) {
    // R4: 남은 도로가 없으면 그리기 시작 안 함
    pulseDeny("snap");
    showFailToast(copyNoStock());
    startInfo = null;
    return;
  }
  try {
    canvas.setPointerCapture(e.pointerId);
  } catch {
    /* ignore */
  }
  drawing = true;
  strokeUsed = 0;
  lockedPieces = [];
  strokeGroup = ++groupSeq;
  strokeWasEmpty = roads.segments.length === 0;
  document.body.classList.add("is-drawing");
  start = startInfo.start;
  lastSnapped = null;
  lastPointerWorld = p;
  lastClient = { x: e.clientX, y: e.clientY };
  lastStatus = "ok";
  grid.show(roads.segments.length ? roads.segments[0].start : start, start);
  roads.setAttachMarkers(startInfo.attached ? [start] : []);
  roads.setDots([]);
  cursors.refresh();
});

/** 왼쪽 드래그(도로 밖) 화면 이동을 끝낸다 — 마우스용. */
function endMouseGesture(pointerId) {
  if (!touches.has(pointerId)) return;
  touches.delete(pointerId);
  if (touches.size === 0) endGesture();
}

/** 마우스 버튼 비트: 오른쪽 2 · 가운데 4 */
const PAN_BUTTONS = 2 | 4;

/**
 * 버튼 상태(e.buttons)로 화면 이동을 맞춘다.
 * - 다른 버튼을 누른 채 오른쪽을 누르면 pointerdown 이 안 와서 이동이 시작되지 않던 문제
 * - 창 밖에서 손을 떼 pointerup 을 놓쳐 이동 상태가 남던 문제
 */
function syncPanButtons(e) {
  if (e.pointerType !== "mouse") return;
  if (pan.active) {
    const spaceOk = spaceDown && !drawing && (e.buttons & 1);
    if (!(e.buttons & PAN_BUTTONS) && !spaceOk) {
      pan.onPointerUp(e);
      cursors.refresh();
    }
    return;
  }
  if (drawing || !(e.buttons & PAN_BUTTONS)) return;
  endMouseGesture(e.pointerId);
  if (pan.begin(e)) {
    try {
      canvas.setPointerCapture(e.pointerId);
    } catch {
      /* ignore */
    }
    roads.setAttachMarkers([]);
    cursors.refresh();
  }
}

canvas.addEventListener("pointermove", (e) => {
  syncPanButtons(e);
  if (touches.has(e.pointerId)) {
    touches.set(e.pointerId, { x: e.clientX, y: e.clientY });
    if (gesture) {
      updateGesture();
      return;
    }
  }
  if (pan.onPointerMove(e)) {
    cursors.refresh();
    return;
  }
  if (editMode) {
    if (eraseRect && e.pointerId === eraseRect.id) updateEraseRect(e);
    return;
  }
  const p = worldFromEvent(e);
  if (!drawing || !start) {
    updateHoverMarker(p);
    cursors.refresh();
    return;
  }
  if (!p) return;
  lastPointerWorld = p;
  lastClient = { x: e.clientX, y: e.clientY };
  updateStrokePreview();
  cursors.refresh();
});

canvas.addEventListener("pointerleave", () => {
  if (!drawing) roads.setAttachMarkers([]);
});

canvas.addEventListener("pointerup", (e) => {
  if (touches.has(e.pointerId)) {
    touches.delete(e.pointerId);
    if (gesture) {
      if (touches.size >= 1) {
        beginGesture(false); // 남은 손가락으로 계속 이동
      } else {
        const wasTap = gesture.tap;
        endGesture();
        if (wasTap) {
          // 2026-12-03 사용자: 빈 곳 클릭엔 아무것도 띄우지 않는다 (예전 "도로 위 점에서 시작" 안내 삭제).
          // 빈 화면 클릭은 나중에 다른 기능에 쓸 자리 → onEmptyTap 이벤트만 알린다.
          window.dispatchEvent(new CustomEvent("bc:emptyTap", { detail: { x: e.clientX, y: e.clientY } }));
        }
      }
      return;
    }
  }
  if (pan.active) {
    pan.onPointerUp(e);
    cursors.refresh();
    return;
  }
  if (eraseRect && e.pointerId === eraseRect.id) {
    finishEraseRect();
    return;
  }
  if (!drawing) return;
  drawing = false;
  const p = worldFromEvent(e) || lastPointerWorld;
  if (start && p) {
    const snapped = snapStroke(start, p, strokeSegs(), remainingCells());
    const finalOk = isCommittable(snapped);
    if (snapped.status === "overlap" || snapped.status === "offGrid") {
      // Red preview already showed — say why, commit nothing.
      pulseDeny("snap");
      showFailToast(snapped.status === "overlap" ? COPY_OVERLAP : COPY_OFF_GRID);
    }
    // 손을 뗐을 때 한꺼번에 짓기: 앞 조각들 + (가능하면) 마지막 조각
    const pieces = lockedPieces.map((q) => ({ start: q.start, end: q.end }));
    if (finalOk && snapped.cells >= 1) pieces.push({ start: snapped.start, end: snapped.end });
    const stockShort = economy.count < STROKE_MAX; // 쓰기 전 기준
    let spent = 0;
    for (const q of pieces) {
      const sn = snapStroke(q.start, q.end, roads.segments);
      if (!isCommittable(sn) || sn.cells < 1) continue;
      const seg = commitStroke(sn.start, sn);
      if (seg) {
        seg.group = strokeGroup;
        spent += seg.cells;
      }
    }
    if (spent > 0) {
      economy.spend(spent);
      saveMap();
    }
    if (finalOk) {
      if (snapped.overLimit && stockShort) {
        showFailToast(copyStockLeft()); // 끝점 회색 고리(flashOver)는 2026-12-03 사용자 요청으로 뺌
      }
    }
    if (strokeWasEmpty && roads.segments.length > 0) showAfterFirstHint();
    // tooShort (plain click) → quietly ignored.
  }
  endStroke();
  updateHoverMarker(p);
  cursors.refresh();
});

canvas.addEventListener("lostpointercapture", (e) => {
  if (e.pointerType === "mouse" && pan.active && !(e.buttons & PAN_BUTTONS)) {
    pan.onPointerUp(e);
    cursors.refresh();
  }
});

// 창이 포커스를 잃으면(Alt+Tab 등) 눌린 상태를 모두 푼다.
window.addEventListener("blur", () => {
  if (pan.active) pan.cancel();
  for (const id of [...touches.keys()]) touches.delete(id);
  if (gesture) endGesture();
  cursors.refresh();
});

canvas.addEventListener("pointercancel", (e) => {
  if (touches.delete(e.pointerId) && touches.size === 0) endGesture();
  pan.cancel();
  cancelEraseRect();
  drawing = false;
  endStroke();
  cursors.refresh();
});

function endStroke() {
  start = null;
  startInfo = null;
  lastSnapped = null;
  lastPointerWorld = null;
  lastStatus = "ok";
  roads.clearPreview();
  lockedPieces = [];
  strokeUsed = 0;
  roads.setLockedPreview([]);
  roads.setAttachMarkers([]);
  roads.setDots([]);
  grid.hide();
  if (countEl) countEl.hidden = true;
  document.body.classList.remove("is-drawing");
}

/** Recompute preview from start + last pointer (+ Shift lock). */
function updateStrokePreview() {
  if (!drawing || !start || !lastPointerWorld) return;
  // 방향을 바꿨으면 앞 조각을 확정하고 꺾인 지점부터 이어 그린다 (여러 번 가능)
  lastSnapped = snapStroke(start, lastPointerWorld, strokeSegs(), remainingCells());
  const status = lastSnapped.status;
  if (status !== lastStatus) {
    if (status === "overlap") {
      cursors.pulseDeny(motion.denyPulseMs);
      showFailToast(COPY_OVERLAP);
    } else if (status === "offGrid") {
      cursors.pulseDeny(motion.denyPulseMs);
      showFailToast(COPY_OFF_GRID);
    } else if (status === "overLimit" && economy.count < STROKE_MAX) {
      // 남은 도로가 모자랄 때만 알림. 한 획 3칸 한도는 게이지가 비는 것으로 충분.
      cursors.pulseDeny(motion.denyPulseMs);
      showFailToast(copyStockLeft());
    }
    lastStatus = status;
  }
  if (lastSnapped.length > CELL_L * 0.08) hideEmptyHint();
  roads.setPreview(start, lastSnapped);
  const sn = lastSnapped;
  const bad = sn.status === "overlap" || sn.status === "offGrid" || sn.status === "overLimit";
  const ticks = [];
  if (sn.cells >= 1) {
    for (let k = 0; k <= sn.cells; k++) {
      ticks.push({
        x: sn.start.x + ((sn.end.x - sn.start.x) * k) / sn.cells,
        z: sn.start.z + ((sn.end.z - sn.start.z) * k) / sn.cells,
      });
    }
  }
  // R3: 칸 점은 표시하지 않음 — 스냅 위치(끝 원)만 보인다.
  void ticks;
  // 2026-12-03 사용자: 그리는 도로 끝에는 과녁 표시를 띄우지 않는다 (시작점만)
  roads.setAttachMarkers([startInfo?.attached ? start : null, null], {
    denyEnd: bad,
  });
  if (countEl) {
    if (sn.cells >= 1) {
      renderStrokeGauge(strokeUsed + sn.cells);
      countEl.style.left = lastClient.x + "px";
      countEl.style.top = lastClient.y + "px";
      countEl.hidden = false;
    } else {
      countEl.hidden = true;
    }
  }
}

/** Not drawing: highlight where a stroke would attach. */
function updateHoverMarker(p) {
  if (!p || pan.active || activeTool !== "draw" || !roads.segments.length) {
    roads.setAttachMarkers([]);
    roads.setDots([]);
    return;
  }
  const hit = resolveStrokeStart(p, roads.segments);
  roads.setAttachMarkers(hit.attached ? [hit.start] : []);
}

/** R1 A7 commit flow (dev-b contract; tolerant while dev-b lands). */
function commitStroke(from, snapped, seed = (Math.random() * 4294967296) >>> 0) {
  // R4: 건물·차 배치를 시드 난수로 → 저장된 도시를 다시 열어도 같은 모습으로 복원
  return withSeed(seed, () => {
    const seg = roads.commit(from, snapped);
    if (!seg) return null;
    seg.seed = seed;
    const displaced = placer.displaceAlong ? placer.displaceAlong(seg) || [] : [];
    const carsBefore = cars.cars.length;
    const ret = cars.onRoadAdded(seg, roads);
    const newCars = Array.isArray(ret) ? ret : cars.cars.slice(carsBefore);
    const placed = placer.fillBesideSegment(seg) || [];
    history.pushStroke(seg, placed, newCars, displaced);
    if (!replaying) queueCameraHintAfterStroke();
    return seg;
  });
}

function withSeed(seed, fn) {
  const orig = Math.random;
  let a = seed >>> 0;
  Math.random = () => {
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
  try {
    return fn();
  } finally {
    Math.random = orig;
  }
}

/** 되돌리기/다시 실행: 같은 드래그로 만든 조각들은 한 번에. */
function stepHistory(op) {
  if (history.busy) return; // 애니메이션 중 연타는 무시 (스택 계산이 어긋나지 않게)
  // 2026-12-05 사용자: Z는 수정 모드에서 지운 것만 되살린다 (그린 도로는 되돌리지 않음).
  // Shift+Z는 되살린 것을 다시 지운다. 한 번 누르면 지우기 한 번 단위.
  if (op === "undo") {
    if (!history.undoStack.some((e) => e.erase)) return;
    history.undo();
  } else {
    if (!history.redoStack.length) return;
    history.redo();
  }
}

/** R4: 지금 도시(되돌리기 스택 순서 = 그린 순서)를 저장. */
function saveMap() {
  if (replaying) return;
  try {
    const strokes = history.undoStack
      .filter((e) => e.seg)
      .map(({ seg }) => [
        +seg.start.x.toFixed(4),
        +seg.start.z.toFixed(4),
        +seg.end.x.toFixed(4),
        +seg.end.z.toFixed(4),
        seg.seed >>> 0,
        seg.group || 0,
      ]);
    localStorage.setItem(MAP_KEY, JSON.stringify({ v: 1, strokes }));
  } catch {
    /* ignore */
  }
}

/** 저장된 도시를 같은 순서·같은 시드로 다시 그린다. 복원했으면 true. */
function restoreMap() {
  let data = null;
  try {
    data = JSON.parse(localStorage.getItem(MAP_KEY) || "null");
  } catch {
    data = null;
  }
  if (!data || !Array.isArray(data.strokes) || data.strokes.length === 0) return false;
  replaying = true;
  try {
    for (const [sx, sz, ex, ez, seed, group] of data.strokes) {
      const snapped = snapStroke({ x: sx, z: sz }, { x: ex, z: ez }, roads.segments);
      if (!isCommittable(snapped)) continue;
      const sg = commitStroke(snapped.start, snapped, seed >>> 0);
      if (sg && group) sg.group = group;
    }
  } catch (err) {
    console.error("[restore]", err);
  } finally {
    replaying = false;
  }
  if (!roads.segments.length) return false;
  // 복원한 도시 가운데로 카메라 이동
  let minX = Infinity, maxX = -Infinity, minZ = Infinity, maxZ = -Infinity;
  for (const sg of roads.segments) {
    for (const q of [sg.start, sg.end]) {
      minX = Math.min(minX, q.x); maxX = Math.max(maxX, q.x);
      minZ = Math.min(minZ, q.z); maxZ = Math.max(maxZ, q.z);
    }
  }
  lookAt.x = (minX + maxX) / 2;
  lookAt.z = (minZ + maxZ) / 2;
  applyLookAt();
  hideEmptyHint();
  return true;
}

/** Design B: empty-map + first-run camera hints (queue max 1). */
function wireHints() {
  if (emptyHint) {
    emptyHint.textContent = copy.emptyHint;
    emptyHint.hidden = true;
    emptyHint.classList.remove("is-in", "is-out");
  }
  if (cameraHint) {
    cameraHint.textContent = IS_COARSE ? COPY_CAMERA_TOUCH : copy.cameraHint;
    cameraHint.hidden = true;
    cameraHint.classList.remove("is-in", "is-out");
  }
}

function showEmptyHint() {
  if (!emptyHint) return;
  hideCameraHint(true);
  emptyHint.textContent = copy.emptyHint;
  emptyHint.hidden = false;
  emptyHint.classList.remove("is-out");
  void emptyHint.offsetWidth;
  emptyHint.classList.add("is-in");
}

function hideEmptyHint() {
  if (!emptyHint || emptyHint.hidden) return;
  if (emptyHint.classList.contains("is-out")) return;
  emptyHint.classList.remove("is-in");
  emptyHint.classList.add("is-out");
  const done = () => {
    emptyHint.hidden = true;
    emptyHint.classList.remove("is-out");
    emptyHint.removeEventListener("transitionend", done);
  };
  emptyHint.addEventListener("transitionend", done);
  setTimeout(done, motion.emptyHintOutMs + 40);
}

let afterFirstTimer = 0;
let cameraHintDelay = 0;
/** After the very first road: one-time hint (~3s) about continuing from road points. */
function showAfterFirstHint() {
  if (!emptyHint) return;
  cameraHintDelay = 3400;
  setTimeout(() => {
    if (roads.segments.length < 1) return;
    emptyHint.textContent = COPY_AFTER_FIRST;
    emptyHint.hidden = false;
    emptyHint.classList.remove("is-out");
    void emptyHint.offsetWidth;
    emptyHint.classList.add("is-in");
    clearTimeout(afterFirstTimer);
    afterFirstTimer = setTimeout(hideEmptyHint, 3000);
  }, motion.emptyHintOutMs + 60);
}

function queueCameraHintAfterStroke() {
  if (localStorage.getItem(CAMERA_HINT_KEY) === "1") return;
  if (cameraHintArmed) return;
  cameraHintArmed = true;
  // after empty-hint out
  setTimeout(() => {
    if (roads.segments.length < 1) return;
    if (localStorage.getItem(CAMERA_HINT_KEY) === "1") return;
    showCameraHint();
  }, motion.emptyHintOutMs + 60 + cameraHintDelay);
}

function showCameraHint() {
  if (!cameraHint || !emptyHint?.hidden) return;
  cameraHint.hidden = false;
  cameraHint.classList.remove("is-out");
  void cameraHint.offsetWidth;
  cameraHint.classList.add("is-in");
}

function dismissCameraHint() {
  if (!cameraHint || cameraHint.hidden) return;
  hideCameraHint(false);
  try {
    localStorage.setItem(CAMERA_HINT_KEY, "1");
  } catch {
    /* ignore quota */
  }
}

function hideCameraHint(immediate) {
  if (!cameraHint) return;
  if (immediate || cameraHint.hidden) {
    cameraHint.hidden = true;
    cameraHint.classList.remove("is-in", "is-out");
    return;
  }
  if (cameraHint.classList.contains("is-out")) return;
  cameraHint.classList.remove("is-in");
  cameraHint.classList.add("is-out");
  const done = () => {
    cameraHint.hidden = true;
    cameraHint.classList.remove("is-out");
    cameraHint.removeEventListener("transitionend", done);
  };
  cameraHint.addEventListener("transitionend", done);
  setTimeout(done, motion.emptyHintOutMs + 40);
}

/**
 * Deny edge pulse (R1: --color-deny via styles.css).
 * kind "snap" → 140ms snap-deny; otherwise general deny-pulse 180ms.
 */
function pulseDeny(kind = "general") {
  if (denyFlash) {
    denyFlash.classList.remove("is-pulse", "is-snap-deny");
    void denyFlash.offsetWidth;
    denyFlash.classList.add(kind === "snap" ? "is-snap-deny" : "is-pulse");
  }
  if (kind === "snap" || kind === "attach") roads.triggerSnapDeny();
  const ms =
    kind === "snap"
      ? motion.snapDenyMs || 140
      : motion.denyPulseMs || 180;
  toastUntil = performance.now() + ms;
  cursors.pulseDeny(ms);
}

/** R1 A5: one-line fail reason, auto-hides after ~1.5s. */
function showFailToast(text) {
  if (!toastEl || !text) return;
  clearTimeout(toastTimer);
  clearTimeout(toastHideTimer);
  toastEl.textContent = text;
  toastEl.hidden = false;
  toastEl.classList.remove("is-in");
  void toastEl.offsetWidth;
  toastEl.classList.add("is-in");
  toastTimer = setTimeout(hideFailToast, TOAST_MS);
}

function hideFailToast() {
  if (!toastEl) return;
  clearTimeout(toastTimer);
  toastEl.classList.remove("is-in");
  clearTimeout(toastHideTimer);
  toastHideTimer = setTimeout(() => {
    if (!toastEl.classList.contains("is-in")) toastEl.hidden = true;
  }, TOAST_OUT_MS);
}

function dismissToast() {
  toastUntil = 0;
  if (denyFlash) {
    denyFlash.classList.remove("is-pulse", "is-snap-deny");
  }
  if (toastEl) {
    clearTimeout(toastTimer);
    clearTimeout(toastHideTimer);
    toastEl.hidden = true;
    toastEl.classList.remove("is-in");
  }
}

function setActiveTool(tool) {
  activeTool = tool;
  cursors.refresh();
}

function wireHistoryKeys() {
  const gate = createShortcutGate({
    onClearSpace: () => {
      if (!spaceDown) return;
      spaceDown = false;
      cursors.refresh();
    },
  });
  gate.attach();

  // --focus-trap: off — never set inert / trap; Tab cycles freely.
  // --esc-order-with-toast: toast > menu > selection > tool
  const escCtl = createEscController({
    allows: (e) => gate.allows(e),
    hasToast: () => {
      if (performance.now() < toastUntil) return true;
      return !!(toastEl && !toastEl.hidden && toastEl.classList.contains("is-in"));
    },
    dismissToast,
    hasMenu: () => {
      const btn = document.getElementById("hud-menu");
      return !!(btn && btn.classList.contains("is-selected"));
    },
    closeMenu: () => {
      const btn = document.getElementById("hud-menu");
      if (btn) btn.classList.remove("is-selected");
    },
    hasSelection: () => selection != null,
    clearSelection: () => {
      selection = null;
    },
    getTool: () => activeTool,
    setTool: setActiveTool,
    defaultTool: escTokens.defaultTool,
  });
  escCtl.attach();

  window.addEventListener("keydown", (e) => {
    // Esc handled in capture by escCtl
    if (e.key === "Escape" || e.code === "Escape") return;
    // --shortcut-ime-block · --shortcut-when: map-no-text-focus
    if (!gate.allows(e)) return;
    // WASD 화면 이동 (한글 입력 상태에서도 되도록 e.code로 본다)
    if (WASD_CODES.has(e.code) && !e.metaKey && !e.ctrlKey && !e.altKey) {
      e.preventDefault();
      keysHeld.add(e.code);
      return;
    }
    // --shortcut-key-repeat: ignore
    if (gate.isRepeat(e)) return;

    if (e.code === "Space") {
      e.preventDefault();
      spaceDown = true;
      cursors.refresh();
      return;
    }
    // --shortcut-ignore-caps: compare lowercased
    const key = e.key.toLowerCase();
    const mod = e.metaKey || e.ctrlKey;
    // Design tokens: Z / Shift+Z (also Ctrl/Cmd+Z)
    if (key === "z" && !e.shiftKey && (mod || !e.altKey)) {
      e.preventDefault();
      stepHistory("undo");
    } else if ((key === "z" && e.shiftKey) || (mod && key === "y")) {
      e.preventDefault();
      stepHistory("redo");
    }
  });
  window.addEventListener("keyup", (e) => {
    keysHeld.delete(e.code);
    if (e.code !== "Space") return;
    // Always clear Space on keyup (even if IME just ended)
    spaceDown = false;
    cursors.refresh();
  });
}

/* ───── WASD 화면 이동 (2026-12-03 사용자: 부드럽게) ─────
 * 화면 기준 방향: W 위 · S 아래 · A 왼쪽 · D 오른쪽.
 * 누르면 서서히 빨라지고, 떼면 서서히 멈춘다. 속도는 확대 정도에 비례(멀리 보면 빠르게). */
const WASD_CODES = new Set(["KeyW", "KeyA", "KeyS", "KeyD"]);
const keysHeld = new Set();
const keyVel = { x: 0, z: 0 };
const KEY_PAN_SPEED = 2.4; // 초당 화면 높이의 절반(frustum) × 이 값 (2026-12-03: 1.1 너무 느림)
const KEY_PAN_ACCEL_MS = 110; // 반감기: 출발
const KEY_PAN_STOP_MS = 90; // 반감기: 멈춤
// 화면 위쪽 = 카메라가 바라보는 바닥 방향, 오른쪽 = 그와 수직
const SCREEN_UP = new THREE.Vector3(-camOffset.x, 0, -camOffset.z).normalize();
const SCREEN_RIGHT = new THREE.Vector3(-SCREEN_UP.z, 0, SCREEN_UP.x);
window.addEventListener("blur", () => keysHeld.clear());

function updateKeyPan(dt) {
  let ix = 0;
  let iy = 0;
  if (!drawing && gesture == null) {
    if (keysHeld.has("KeyW")) iy += 1;
    if (keysHeld.has("KeyS")) iy -= 1;
    if (keysHeld.has("KeyD")) ix += 1;
    if (keysHeld.has("KeyA")) ix -= 1;
  }
  const len = Math.hypot(ix, iy) || 1;
  const sp = frustum * KEY_PAN_SPEED;
  const tx = ((SCREEN_RIGHT.x * ix + SCREEN_UP.x * iy) / len) * sp;
  const tz = ((SCREEN_RIGHT.z * ix + SCREEN_UP.z * iy) / len) * sp;
  const moving = ix !== 0 || iy !== 0;
  // 확대·축소 직후엔 '커서 아래 지점 고정'(zoomPivot)이 한동안 화면을 붙잡아 키 이동이 걸렸다 → 키를 누르면 놓아 준다
  if (moving) zoomPivot = null;
  const hl = moving ? KEY_PAN_ACCEL_MS : KEY_PAN_STOP_MS;
  const k = Math.exp((-dt * 1000 * Math.LN2) / hl);
  keyVel.x = tx + (keyVel.x - tx) * k;
  keyVel.z = tz + (keyVel.z - tz) * k;
  if (Math.hypot(keyVel.x, keyVel.z) < frustum * 0.002) {
    keyVel.x = 0;
    keyVel.z = 0;
    return;
  }
  // 도시 밖으로 너무 멀리 나가지 않게 (마우스 이동과 같은 경계)
  // 경계 밖으로는 그쪽 방향 이동만 막는다 (이미 밖이면 안쪽으로 가는 건 허용)
  const wantX = lookAt.x + keyVel.x * dt;
  const wantZ = lookAt.z + keyVel.z * dt;
  const c = clampToView(wantX, wantZ);
  // 경계에 닿은 방향 속도는 버린다 (이미 밖이면 pan.update 가 천천히 들여보낸다)
  if (Math.abs(c.x - wantX) > 1e-6 || Math.abs(c.z - wantZ) > 1e-6) {
    const inside = clampToView(lookAt.x, lookAt.z);
    const wasOut = Math.abs(inside.x - lookAt.x) > 1e-6 || Math.abs(inside.z - lookAt.z) > 1e-6;
    if (!wasOut) {
      keyVel.x = (c.x - lookAt.x) / dt;
      keyVel.z = (c.z - lookAt.z) / dt;
    }
  }
  lookAt.x += keyVel.x * dt;
  lookAt.z += keyVel.z * dt;
  applyLookAt();
}

let prev = performance.now();
function frame(now) {
  const dt = Math.min(0.05, (now - prev) / 1000);
  prev = now;
  const prevF = frustum;
  frustum = damp(frustum, frustumTarget, motion.zoomHalfLifeMs, dt);
  // 지수 감속의 꼬리가 몇 초씩 남지 않도록, 거의 다 왔으면 바로 맞춘다.
  if (Math.abs(frustum - frustumTarget) < frustumTarget * 1e-3) frustum = frustumTarget;
  applyFrustum();
  if (zoomPivot && Math.abs(frustum - prevF) > 1e-8) {
    applyZoomPivot();
  } else if (zoomPivot && Math.abs(frustum - frustumTarget) < frustumTarget * 1e-3) {
    zoomPivot = null;
  }
  pan.update(dt);
  updateKeyPan(dt);
  economy.update(dt);
  // Undo can empty the map under a lingering hover marker.
  if (!drawing && roads.segments.length === 0) roads.setAttachMarkers([]);
  roads.update(dt);
  grid.update(dt);
  cars.update(dt, roads);
  updateShadows(lookAt.x, lookAt.z, camera.right, camera.top);
  renderer.render(scene, camera);
  requestAnimationFrame(frame);
}

/* ───── 수정 모드 (2026-12-05): 도크의 수정 버튼 → 화면 회색 → 사각형으로 도로 지우기 ───── */
let editMode = false;
/** { id, x0, y0, x1, y1, segs } — 화면 좌표(px) */
let eraseRect = null;
const SVG_NS = "http://www.w3.org/2000/svg";
const eraseBox = document.createElement("div");
eraseBox.className = "erase-box";
eraseBox.hidden = true;
const eraseMarks = document.createElementNS(SVG_NS, "svg");
eraseMarks.setAttribute("class", "erase-marks");
eraseMarks.setAttribute("aria-hidden", "true");
canvas.insertAdjacentElement("afterend", eraseMarks);
eraseMarks.insertAdjacentElement("afterend", eraseBox);

function setEditMode(on) {
  on = !!on;
  if (on === editMode) return;
  editMode = on;
  cancelEraseRect();
  if (on && drawing) {
    drawing = false;
    endStroke();
  }
  roads.setAttachMarkers([]);
  roads.setDots([]);
  document.body.classList.toggle("is-edit", on);
  window.dispatchEvent(new CustomEvent("bc:edit-state", { detail: { on } }));
  cursors.refresh();
}
window.addEventListener("bc:edit-toggle", () => setEditMode(!editMode));
// 다른 Esc 처리(토스트 닫기 등)보다 먼저 받는다 (capture)
window.addEventListener(
  "keydown",
  (e) => {
    if (!editMode || !(e.key === "Escape" || e.code === "Escape")) return;
    e.preventDefault();
    e.stopPropagation();
    setEditMode(false);
  },
  { capture: true }
);

function screenOf(p) {
  const rect = canvas.getBoundingClientRect();
  const v = new THREE.Vector3(p.x, 0, p.z).project(camera);
  return { x: rect.left + ((v.x + 1) / 2) * rect.width, y: rect.top + ((1 - v.y) / 2) * rect.height };
}

function segHitsRect(a, b, r) {
  const inside = (p) => p.x >= r.l && p.x <= r.r && p.y >= r.t && p.y <= r.b;
  if (inside(a) || inside(b)) return true;
  const cross = (p, q, u, v) => {
    const d = (q.x - p.x) * (v.y - u.y) - (q.y - p.y) * (v.x - u.x);
    if (Math.abs(d) < 1e-9) return false;
    const t = ((u.x - p.x) * (v.y - u.y) - (u.y - p.y) * (v.x - u.x)) / d;
    const s2 = ((u.x - p.x) * (q.y - p.y) - (u.y - p.y) * (q.x - p.x)) / d;
    return t >= 0 && t <= 1 && s2 >= 0 && s2 <= 1;
  };
  const c = [
    { x: r.l, y: r.t },
    { x: r.r, y: r.t },
    { x: r.r, y: r.b },
    { x: r.l, y: r.b },
  ];
  for (let i = 0; i < 4; i++) if (cross(a, b, c[i], c[(i + 1) % 4])) return true;
  return false;
}

function beginEraseRect(e) {
  eraseRect = { id: e.pointerId, x0: e.clientX, y0: e.clientY, x1: e.clientX, y1: e.clientY, segs: [] };
  try {
    canvas.setPointerCapture(e.pointerId);
  } catch {
    /* ignore */
  }
  updateEraseRect(e);
}

function updateEraseRect(e) {
  if (!eraseRect) return;
  eraseRect.x1 = e.clientX;
  eraseRect.y1 = e.clientY;
  const l = Math.min(eraseRect.x0, eraseRect.x1);
  const t = Math.min(eraseRect.y0, eraseRect.y1);
  const w = Math.abs(eraseRect.x1 - eraseRect.x0);
  const h = Math.abs(eraseRect.y1 - eraseRect.y0);
  eraseBox.hidden = w < 3 && h < 3;
  eraseBox.style.transform = `translate(${l}px, ${t}px)`;
  eraseBox.style.width = `${w}px`;
  eraseBox.style.height = `${h}px`;
  // 화면에 보이는 도로 모양 그대로 판정 (가장자리·둥근 끝에만 걸쳐도 잡힘)
  const r = { l, t, r: l + w, b: t + h };
  const hit = [];
  if (w >= 3 || h >= 3) {
    for (const seg of roads.segments) {
      if (polyHitsRect(segOutlinePx(seg), r)) hit.push(seg);
    }
  }
  eraseRect.segs = hit;
  drawEraseMarks(hit);
}

/**
 * 도로의 실제 바닥 모양(직사각형 + 양끝 둥근 이음)을 화면 좌표 다각형으로.
 * 바닥이 기울어 보이므로 끝의 원은 화면에서 납작한 타원이 된다 — 그대로 따라 그린다.
 */
function segOutlinePx(seg) {
  const r = T.ROAD_WIDTH / 2;
  const dx = seg.end.x - seg.start.x;
  const dz = seg.end.z - seg.start.z;
  const ang = Math.atan2(dz, dx);
  const pts = [];
  const STEPS = 12;
  // 끝(end) 쪽 반원 → 시작(start) 쪽 반원
  for (let i = 0; i <= STEPS; i++) {
    const a = ang - Math.PI / 2 + (Math.PI * i) / STEPS;
    pts.push(screenOf({ x: seg.end.x + Math.cos(a) * r, z: seg.end.z + Math.sin(a) * r }));
  }
  for (let i = 0; i <= STEPS; i++) {
    const a = ang + Math.PI / 2 + (Math.PI * i) / STEPS;
    pts.push(screenOf({ x: seg.start.x + Math.cos(a) * r, z: seg.start.z + Math.sin(a) * r }));
  }
  return pts;
}

function pointInPoly(p, poly) {
  let inside = false;
  for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
    const a = poly[i];
    const b = poly[j];
    if (a.y > p.y !== b.y > p.y && p.x < ((b.x - a.x) * (p.y - a.y)) / (b.y - a.y) + a.x) inside = !inside;
  }
  return inside;
}

/** 사각형이 도로 모양에 조금이라도 걸치나 */
function polyHitsRect(poly, r) {
  for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
    if (segHitsRect(poly[j], poly[i], r)) return true;
  }
  return pointInPoly({ x: r.l, y: r.t }, poly);
}

/** 지워질 도로를 화면 위에 빨갛게 (캔버스는 회색이라 이 층만 색이 있다) */
function drawEraseMarks(segs) {
  let html = "";
  for (const seg of segs) {
    const pts = segOutlinePx(seg);
    html += `<path d="M${pts.map((p) => `${p.x.toFixed(1)},${p.y.toFixed(1)}`).join("L")}Z"/>`;
  }
  eraseMarks.innerHTML = html;
}

function cancelEraseRect() {
  eraseRect = null;
  eraseBox.hidden = true;
  eraseMarks.innerHTML = "";
}

function finishEraseRect() {
  const segs = eraseRect ? eraseRect.segs.slice() : [];
  cancelEraseRect();
  if (segs.length) eraseSegments(segs);
}

/** 두 도로가 이어져 있나: 끝점이 상대 도로 위에 있거나(이음·T자), 서로 가로지름 */
function segsTouch(a, b) {
  const EPS = 0.12;
  const distToSeg = (p, s) => {
    const ax = s.end.x - s.start.x;
    const az = s.end.z - s.start.z;
    const len2 = ax * ax + az * az || 1e-8;
    let t = ((p.x - s.start.x) * ax + (p.z - s.start.z) * az) / len2;
    t = Math.max(0, Math.min(1, t));
    return Math.hypot(s.start.x + ax * t - p.x, s.start.z + az * t - p.z);
  };
  if (distToSeg(a.start, b) < EPS || distToSeg(a.end, b) < EPS) return true;
  if (distToSeg(b.start, a) < EPS || distToSeg(b.end, a) < EPS) return true;
  const toXY = (p) => ({ x: p.x, y: p.z });
  const p = toXY(a.start), q = toXY(a.end), u = toXY(b.start), v = toXY(b.end);
  const d = (q.x - p.x) * (v.y - u.y) - (q.y - p.y) * (v.x - u.x);
  if (Math.abs(d) < 1e-9) return false;
  const t = ((u.x - p.x) * (v.y - u.y) - (u.y - p.y) * (v.x - u.x)) / d;
  const s = ((u.x - p.x) * (q.y - p.y) - (u.y - p.y) * (q.x - p.x)) / d;
  return t >= 0 && t <= 1 && s >= 0 && s <= 1;
}

/** 지우고 남은 도로 중, 가장 큰 도로망과 끊긴 조각들 */
function orphansAfterErase(segs) {
  const gone = new Set(segs);
  const left = roads.segments.filter((s) => !gone.has(s));
  if (left.length < 2) return [];
  const seen = new Set();
  const groups = [];
  for (const s0 of left) {
    if (seen.has(s0)) continue;
    const g = [s0];
    seen.add(s0);
    for (let i = 0; i < g.length; i++) {
      for (const o of left) {
        if (!seen.has(o) && segsTouch(g[i], o)) {
          seen.add(o);
          g.push(o);
        }
      }
    }
    groups.push(g);
  }
  if (groups.length < 2) return [];
  const len = (g) => g.reduce((a, s) => a + Math.hypot(s.end.x - s.start.x, s.end.z - s.start.z), 0);
  groups.sort((a, b) => len(b) - len(a));
  return groups.slice(1).flat();
}

/**
 * 도로 지우기: 그 도로와 함께 생긴 건물·나무·차도 같이 사라지고, 쓴 칸은 돌려받는다.
 * 지운 도로는 Z로 되살린다 (되살릴 때 칸을 다시 쓴다). Shift+Z = 다시 지우기.
 */
async function eraseSegments(segs) {
  while (history.busy) await new Promise((r) => setTimeout(r, 30));
  // 2026-12-05 사용자: 지우고 나서 큰 도로망과 끊겨 혼자 떠 있는 조각도 같이 지운다
  segs = [...segs, ...orphansAfterErase(segs)];
  const entries = history.undoStack.filter((en) => en.seg && segs.includes(en.seg));
  if (!entries.length) return;
  history.busy = true;
  try {
    const cells = await history.eraseEntries(entries);
    if (cells > 0) economy.refund(cells);
    saveMap();
    if (!roads.segments.length) showEmptyHint?.();
  } catch (err) {
    console.error("[erase]", err);
  } finally {
    history.busy = false;
  }
}

requestAnimationFrame(frame);

